// The Workflow engine: walks a stream through Plan → Implement → Review →
// Fix findings → Validation → Create PR → Watch PR ⇄ Resolve PR Feedback.
import fs from 'node:fs';
import path from 'node:path';
import { state, getStream, updateStream, appendActivity, DEFAULT_STEPS, PREFETCH } from './store.js';
import { runGate, gateIsStale, addGateFeedback } from './gate.js';
import { runAgent, parseModel } from './harness.js';
import { exec, runTracked, killStream, isStreamBusy, shellFor, shellPath } from './proc.js';
import { APP_ROOT, expandHome } from './paths.js';
import { git, removeWorktree } from './git.js';
import { bus } from './events.js';
import * as github from './github.js';
import * as jira from './jira.js';
import { stopApp } from './launch.js';
import { discoverSkills } from './skills.js';
import { runCloud, isCloudActive, messageFromUser, cloudPhaseFor, chiefOfStaffBrief, huntInstructions, markHuntEmpty } from './cloudflow.js';

export const WORK_DIR = '.all-my-agents'; // per-worktree scratch dir (git-excluded)
const active = new Set();
const finishLater = new Set();

export const isActive = (id) => active.has(id) || isStreamBusy(id) || isCloudActive(id);

function log(streamId, entry) {
  return appendActivity(streamId, entry);
}

function stepIdx(id) {
  return state.workflow.steps.findIndex((s) => s.id === id);
}

function context(s) {
  const lines = [
    `Ticket ${s.ticket.key}: ${s.ticket.summary}`,
    s.ticket.url ? `Ticket link: ${s.ticket.url}` : null,
    s.ticket.description ? `Details: ${s.ticket.description}` : null,
    `You are working in a git worktree at ${s.worktreePath} on branch \`${s.branch}\` (base branch: \`${s.base}\`).`,
    s.ghRepo ? `GitHub repository: ${s.ghRepo}` : null,
    s.pr ? `Pull request: ${s.pr.url}` : null,
    s.guidance ? `Guidance from Damian, the delivery lead, after this ticket got stuck: ${s.guidance}` : null,
    `Keep notes and scratch files in ./${WORK_DIR}/ (it is git-ignored).`,
    s.worktreePath && fs.existsSync(path.join(s.worktreePath, WORK_DIR, 'TICKET.md'))
      ? `The full ticket (description and comments) is in ./${WORK_DIR}/TICKET.md: read it there rather than fetching it from ${{ jira: 'Jira', github: 'GitHub' }[s.ticket.type] || 'Jira or GitHub'}.`
      : null,
    'Do not poll or wait on Jira or GitHub (no `gh pr checks --watch`, no sleep loops): the workflow does all polling with scripts.',
  ];
  return lines.filter(Boolean).join('\n');
}

/** Context plus the chief-of-staff brief, for every agent step except the independent reviewers. */
function agentContext(s, stepId) {
  return stepId === 'review' || state.settings.chiefOfStaff === false ? context(s) : `${context(s)}\n\n${chiefOfStaffBrief()}`;
}

export function commitInstruction(s) {
  const c = state.workflow.commit || {};
  if (c.runs === 'skill' && c.skill) return `When you commit, use the /${c.skill} skill.`;
  if (c.runs === 'script' && c.script) return `When you commit, stage your changes and run \`${resolveScript(c.script, s)}\` to create the commit.`;
  return `Commit your changes with clear, conventional commit messages that reference ${s.ticket.key}. Never commit files in ./${WORK_DIR}/.`;
}

export const DEFAULT_PROMPTS = {
  plan: () => `Create an implementation plan for this ticket. Read the ticket (above, and ./${WORK_DIR}/TICKET.md when it exists), explore the relevant code, and write a concise step-by-step plan to ./${WORK_DIR}/PLAN.md: files to change, approach, tests to add, and risks. Do not change any code yet. Finish with a short summary of the plan.`,
  implement: (s) => `Implement the plan in ./${WORK_DIR}/PLAN.md. Keep changes focused on the ticket, add or update tests, and follow the repo's conventions. ${commitInstruction(s)}`,
  review: (s, harness) => `Review the changes on this branch against origin/${s.base} (\`git diff origin/${s.base}...HEAD\`). Look for bugs, missing tests, security issues and risky changes. Write your findings as a numbered list (file:line, severity, explanation) to ./${WORK_DIR}/review-${harness}.md. Do not modify any code.`,
  fix: (s) => `Review findings for this branch are in ./${WORK_DIR}/review-*.md. For each finding, first decide whether it actually holds up by reading the code — reviewers can be wrong. Fix the findings that are valid, and record every finding with its verdict (fixed / dismissed + why) in ./${WORK_DIR}/FIXES.md. ${commitInstruction(s)}`,
  validate: (s) => `Validate this branch: find the project's test, lint, typecheck and build commands (package.json, Makefile, CI config) and run them. Fix failures caused by this branch. ${commitInstruction(s)} End your reply with exactly one line: \`VALIDATION: PASS\` or \`VALIDATION: FAIL\`.`,
  'create-pr': (s) => `Push branch \`${s.branch}\` and open a pull request against \`${s.base}\` with \`gh pr create\`. Title: "${s.ticket.key}: ${s.ticket.summary}". Summarize the change and link the ticket in the body.`,
  // No 'watch-pr' prompt: Watch PR is script-only, agents never poll a PR.
  'pr-feedback': (s) => `Pull request ${s.pr?.url || 'for this branch'} needs attention. A script has already collected all of its feedback into ./${WORK_DIR}/PR_FEEDBACK.md: failing checks with log excerpts, merge conflicts, unresolved review threads, reviews, and bot and human comments. Work from that file; do not re-fetch or poll the PR. If you need more of a failing job's log than the excerpt, run \`gh run view --job <id> --log-failed\` once for that job. Validate each piece of feedback, address the valid ones, and explain any you decline. ${commitInstruction(s)} Then push the branch. Do not wait for checks to re-run: Watch PR does that next.`,
};

export function resolveScript(cmd, s) {
  const [first, ...rest] = cmd.trim().split(/\s+/);
  const expanded = expandHome(first);
  let resolved = cmd;
  if (path.isAbsolute(expanded)) resolved = [shellPath(expanded), ...rest].join(' ');
  else if (s?.worktreePath && fs.existsSync(path.join(s.worktreePath, expanded))) resolved = cmd;
  else if (fs.existsSync(path.join(APP_ROOT, expanded))) resolved = [shellPath(path.join(APP_ROOT, expanded)), ...rest].join(' ');
  // Node scripts run on the server's own node, whatever the login shell's PATH has.
  if (/\.m?js$/.test(first)) resolved = `${shellPath(process.execPath)} ${resolved}`;
  return resolved;
}

function scriptEnv(s) {
  return {
    AMA_TICKET_KEY: s.ticket.key,
    AMA_TICKET_SUMMARY: s.ticket.summary,
    AMA_TICKET_URL: s.ticket.url || '',
    AMA_TICKET_TYPE: s.ticket.type || '',
    AMA_TICKET_DESCRIPTION: s.ticket.description || '',
    AMA_TICKET_ISSUE_REPO: s.ticket.issueRepo || '',
    AMA_TICKET_NUMBER: s.ticket.number ? String(s.ticket.number) : '',
    AMA_BRANCH: s.branch,
    AMA_BASE: s.base,
    AMA_WORKTREE: s.worktreePath,
    AMA_REPO_PATH: s.repoPath,
    AMA_GH_REPO: s.ghRepo || '',
    AMA_PR_NUMBER: s.pr?.number ? String(s.pr.number) : '',
    AMA_PR_URL: s.pr?.url || '',
    AMA_PR_TITLE: `${s.ticket.key}: ${s.ticket.summary}`,
  };
}

export async function runScript(s, cmd, stepTitle) {
  const resolved = resolveScript(cmd, s);
  log(s.id, { kind: 'system', step: stepTitle, text: `$ ${resolved}` });
  const tail = [];
  const sh = shellFor(resolved);
  const res = await runTracked(sh.cmd, sh.args, {
    cwd: s.worktreePath,
    streamId: s.id,
    env: scriptEnv(s),
    onLine: (line, kind) => {
      if (!line.trim()) return;
      tail.push(line);
      if (tail.length > 50) tail.shift();
      log(s.id, { kind: kind === 'stderr' ? 'log-err' : 'log', step: stepTitle, text: line.slice(0, 2000) });
    },
  });
  if (res.error) log(s.id, { kind: 'error', step: stepTitle, text: res.error });
  log(s.id, { kind: res.code === 0 ? 'system' : 'error', step: stepTitle, text: `exit ${res.code}${res.killed ? ' (stopped)' : ''}` });
  return { ok: res.code === 0 && !res.killed, killed: res.killed, code: res.code, text: tail.join('\n') };
}

function skillPrompt(skillName, s, step, harness) {
  const skill = discoverSkills().find((k) => k.name === skillName);
  const ctx = agentContext(s, step.id);
  if (harness === 'claude') return `/${skillName} ${s.ticket.key}\n\n${ctx}\n\nStep: ${step.title} — ${step.description}`;
  const where = skill?.file ? ` (instructions: ${skill.file})` : '';
  return `Use the "${skillName}" skill${where} for this step.\n\n${ctx}\n\nStep: ${step.title} — ${step.description}`;
}

async function runAgentStep(s, step, modelValue, promptBuilder) {
  const { harness } = parseModel(modelValue);
  const prompt = step.runs === 'skill' && step.skill ? skillPrompt(step.skill, s, step, harness) : `${agentContext(s, step.id)}\n\n${promptBuilder(s, harness)}`;
  log(s.id, { kind: 'prompt', step: step.title, model: modelValue, text: prompt });
  const sessionKey = harness;
  const result = await runAgent({
    modelValue,
    effort: step.effort,
    prompt,
    cwd: s.worktreePath,
    // Review runs in a fresh session so reviewers aren't biased by the implementer.
    sessionId: step.id === 'review' ? undefined : s.sessions?.[sessionKey],
    streamId: s.id,
    onActivity: (e) => log(s.id, { ...e, step: step.title }),
  });
  addCost(s.id, step.title, result.cost);
  if (result.sessionId && step.id !== 'review') {
    updateStream(s.id, { sessions: { ...getStream(s.id).sessions, [sessionKey]: result.sessionId } });
  }
  return result;
}

async function executeStep(s, step) {
  // Script-only steps (polling) never fall back to an agent, whatever the saved config says.
  if (step.scriptOnly) return runScript(s, step.script || DEFAULT_STEPS.find((d) => d.id === step.id).script, step.title);
  if (step.runs === 'script' && step.script) return runScript(s, step.script, step.title);

  // Collect what the agent needs from Jira/GitHub with a script, so the agent doesn't fetch it.
  if (PREFETCH[step.id] && !(step.id === 'plan' && s.ticket.type === 'hunt')) {
    const pre = await runScript(s, PREFETCH[step.id], step.title);
    if (pre.killed) return pre;
    if (!pre.ok) {
      if (step.id !== 'plan') return { ...pre, ok: false };
      // The ticket's summary is still in the prompt; planning can go on without the details.
      log(s.id, { kind: 'error', step: step.title, text: 'Could not fetch the ticket details; planning from the summary only.' });
    }
    if (step.id === 'pr-feedback') addGateFeedback(getStream(s.id), path.join(s.worktreePath, WORK_DIR, 'PR_FEEDBACK.md'));
  }

  const builder = DEFAULT_PROMPTS[step.id] || (() => step.description);
  if (step.id === 'review' && step.model2) {
    const results = await Promise.all([step.model, step.model2].filter(Boolean).map((m) => runAgentStep(s, step, m, builder)));
    return { ok: results.some((r) => r.ok), killed: results.some((r) => r.killed) };
  }
  const result = await runAgentStep(s, step, step.model || state.settings.defaultModel, builder);
  if (step.id === 'validate' && /VALIDATION:\s*FAIL/i.test(result.text || '')) return { ...result, ok: false };
  return result;
}

export async function detectPr(s) {
  const v = await exec('gh', ['pr', 'view', s.branch, '--json', 'number,url'], { cwd: s.worktreePath });
  if (!v.ok) return null;
  try { return JSON.parse(v.stdout); } catch { return null; }
}

export function notify(s, text) {
  bus.emit('notice', { streamId: s.id, title: `${s.ticket.key} needs attention`, text });
}

/** watch-pr.sh's exit code for "mergeable, but no check ran". */
export const NO_CHECKS = 3;

/** The gate, once Watch PR has nothing left to wait for. A PR merged meanwhile has nothing left to gate. */
export async function gateAfterWatch(streamId, result) {
  if (/PR is merged\./.test(result.text || '')) return 'review'; // pollStreams() finishes it
  return runGate(streamId, { noCi: result.code === NO_CHECKS });
}

/** One line on what backs a PR that reached In Code review. */
export function reviewDetail(s) {
  const g = s.gate || {};
  const proof = g.accepted ? 'Accepted by you' : g.command === 'passed' ? (g.noCi ? 'No CI, gate command passed' : 'Checks and gate command green') : 'Checks green';
  return `${g.watched === false && !g.accepted ? (g.command === 'passed' ? 'Gate command passed, CI not watched' : 'CI not watched') : proof}, waiting on review/merge`;
}

/** Leave a stream where the gate stopped it. */
export function stopAtGate(streamId, verdict) {
  const s = getStream(streamId);
  if (verdict === 'killed' || s.stopRequested) {
    updateStream(streamId, { status: 'Stopped', statusDetail: 'Stopped during the gate' });
    return;
  }
  const reason = s.gate.reason;
  updateStream(streamId, { status: 'Needs attention', statusDetail: reason.slice(0, 120), gate: { ...s.gate, needsYou: true } });
  notify(s, reason);
}

/** The feedback attempts are used up. When it's the gate command that keeps failing, you can still accept the commit. */
export function stillFailing(streamId) {
  const s = getStream(streamId);
  if (s.gate?.command === 'failed') return stopAtGate(streamId, 'feedback');
  updateStream(streamId, { status: 'Needs attention', statusDetail: 'PR checks/feedback still failing' });
  notify(s, 'PR checks or feedback are still failing.');
}

/** Before watching again: an old verdict says nothing about what comes next, unless you accepted that commit. */
export function forgetGate(streamId) {
  const g = getStream(streamId)?.gate;
  if (g && !g.accepted) updateStream(streamId, { gate: null });
}

/** The PR in review got new commits, so what was checked is no longer what would be merged: check again. */
export function recheck(streamId) {
  const s = getStream(streamId);
  const watch = stepIdx('watch-pr');
  log(streamId, { kind: 'step', text: '↻ New commits on the PR: checking it again' });
  updateStream(streamId, s.runtime === 'cloud'
    ? { cloud: { ...s.cloud, phase: 'watch' }, feedbackLoops: 0 }
    : { stepIndex: state.workflow.steps[watch].skip ? state.workflow.steps.length : watch, feedbackLoops: 0 });
  return runWorkflow(streamId);
}

/** Drive a stream forward from its current step until it waits, fails or is stopped. */
export async function runWorkflow(streamId) {
  const first = getStream(streamId);
  if (!first || first.kind === 'pm') return;
  if (first.runtime === 'cloud') return runCloud(streamId);
  if (active.has(streamId)) return;
  active.add(streamId);
  updateStream(streamId, { stopRequested: false });
  try {
    for (;;) {
      const s = getStream(streamId);
      if (!s || s.stopRequested) break;
      const steps = state.workflow.steps;

      if (s.stepIndex >= steps.length) {
        if (s.pr) {
          const verdict = await runGate(streamId, { watched: false });
          if (verdict !== 'review') {
            stopAtGate(streamId, verdict);
            break;
          }
          updateStream(streamId, { status: 'In Code review', stage: 'Watch PR', statusDetail: reviewDetail(getStream(streamId)) });
          log(streamId, { kind: 'step', text: 'Workflow complete → In Code review' });
        } else {
          log(streamId, { kind: 'step', text: 'Workflow complete → Done' });
          finishLater.add(streamId);
        }
        break;
      }

      if (s.ticket.type === 'hunt' && !s.ticket.discovered) {
        const found = await discoverLocally(s);
        if (found === 'stop') break;
        if (found === 'nothing') {
          finishLater.add(streamId);
          break;
        }
        continue;
      }

      const step = steps[s.stepIndex];
      const watchSkipped = steps[stepIdx('watch-pr')]?.skip;
      if (step.skip || s.skipSteps?.includes(step.id) || (step.id === 'pr-feedback' && watchSkipped && !s.forceFeedback)) {
        log(streamId, { kind: 'step', step: step.title, text: `Skipped ${step.title}` });
        updateStream(streamId, { stepIndex: s.stepIndex + 1 });
        continue;
      }

      updateStream(streamId, { stage: step.title, status: 'Running', statusDetail: '' });
      log(streamId, { kind: 'step', step: step.title, text: `▶ ${step.title}` });

      if (step.id === 'watch-pr') forgetGate(streamId);
      let result;
      try {
        result = await executeStep(getStream(streamId), step);
      } catch (err) {
        result = { ok: false, error: err.message };
        log(streamId, { kind: 'error', step: step.title, text: err.message });
      }

      const now = getStream(streamId);
      if (!now) break;
      if (result.killed || now.stopRequested) {
        updateStream(streamId, { status: 'Stopped', statusDetail: `Stopped during ${step.title}` });
        log(streamId, { kind: 'step', step: step.title, text: `■ Stopped during ${step.title}` });
        break;
      }

      if (step.id === 'create-pr' && result.ok) {
        const pr = await detectPr(now);
        if (pr) {
          updateStream(streamId, { pr });
          log(streamId, { kind: 'step', step: step.title, text: `Pull request #${pr.number}: ${pr.url}` });
        }
      }

      if (step.id === 'watch-pr') {
        if (result.ok || result.code === NO_CHECKS) {
          const verdict = await gateAfterWatch(streamId, result);
          if (verdict === 'review') {
            updateStream(streamId, { status: 'In Code review', statusDetail: reviewDetail(getStream(streamId)), feedbackLoops: 0 });
            log(streamId, { kind: 'step', step: step.title, text: '✓ PR passed its checks and is mergeable → In Code review' });
            break;
          }
          if (verdict !== 'feedback') {
            stopAtGate(streamId, verdict);
            break;
          }
        }
        const fb = steps[stepIdx('pr-feedback')];
        const loops = now.feedbackLoops || 0;
        if (!fb.skip && loops < (state.settings.maxFeedbackLoops || 3)) {
          updateStream(streamId, { feedbackLoops: loops + 1, stepIndex: stepIdx('pr-feedback') });
          log(streamId, { kind: 'step', step: step.title, text: `PR not ready → Resolve PR Feedback (attempt ${loops + 1})` });
          continue;
        }
        stillFailing(streamId);
        break;
      }

      if (!result.ok) {
        updateStream(streamId, { status: 'Needs attention', statusDetail: `${step.title} failed` });
        log(streamId, { kind: 'step', step: step.title, text: `✗ ${step.title} failed — retry, skip, or prompt the agent` });
        notify(now, `${step.title} failed.`);
        break;
      }

      log(streamId, { kind: 'step', step: step.title, text: `✓ ${step.title} done` });
      if (step.id === 'pr-feedback') {
        updateStream(streamId, { stepIndex: stepIdx('watch-pr'), forceFeedback: false });
        if (steps[stepIdx('watch-pr')].skip) {
          updateStream(streamId, { stepIndex: steps.length }); // nothing left but the gate
        }
        continue;
      }
      updateStream(streamId, { stepIndex: now.stepIndex + 1 });
    }
  } finally {
    active.delete(streamId);
    const s = getStream(streamId);
    if (finishLater.delete(streamId)) await finishStream(streamId, 'Done');
    else if (s?.status === 'Running') updateStream(streamId, { status: 'Stopped' });
  }
}

/**
 * Local runtime, autopilot hunts: before Plan, an agent picks the bug /
 * optimization / feature to work on and writes it to TICKET.md.
 */
async function discoverLocally(s) {
  const title = 'Discover';
  updateStream(s.id, { stage: title, status: 'Running', statusDetail: '' });
  log(s.id, { kind: 'step', step: title, text: `▶ ${title}` });
  const prompt = [
    agentContext(s, 'discover'),
    huntInstructions(s).replace(/carry on with the workflow below for it\./, 'stop.'),
    `When you have written ./${WORK_DIR}/TICKET.md, end your reply with one line: \`TITLE: <short title>\`. If you found nothing, end with \`NOTHING: <reason>\` instead (no commit needed).`,
  ].join('\n\n');
  log(s.id, { kind: 'prompt', step: title, model: s.model, text: prompt });
  const plan = state.workflow.steps.find((x) => x.id === 'plan');
  const result = await runAgent({
    modelValue: plan?.model || s.model, effort: plan?.effort, prompt, cwd: s.worktreePath, streamId: s.id,
    onActivity: (e) => log(s.id, { ...e, step: title }),
  });
  addCost(s.id, title, result.cost);
  if (result.killed || getStream(s.id)?.stopRequested) return 'stop';
  const text = result.text || '';
  const nothing = text.match(/NOTHING:\s*(.*)/);
  if (nothing) {
    log(s.id, { kind: 'step', step: title, text: `Nothing worth a PR: ${nothing[1].trim()}` });
    markHuntEmpty(s);
    return 'nothing';
  }
  const t = text.match(/TITLE:\s*(.+)/);
  const file = path.join(s.worktreePath, WORK_DIR, 'TICKET.md');
  if (!result.ok || (!t && !fs.existsSync(file))) {
    updateStream(s.id, { status: 'Needs attention', statusDetail: 'Discover failed' });
    notify(s, 'Discover failed.');
    return 'stop';
  }
  const summary = (t?.[1] || fs.readFileSync(file, 'utf8').split('\n')[0].replace(/^#+\s*/, '')).trim().slice(0, 120);
  updateStream(s.id, { ticket: { ...s.ticket, summary, discovered: true } });
  log(s.id, { kind: 'step', step: title, text: `✓ Found: ${summary}` });
  return 'found';
}

export function stopStream(streamId) {
  updateStream(streamId, { stopRequested: true });
  return killStream(streamId);
}

/** Free-form prompt from the Agent Activity drawer. */
export async function promptStream(streamId, text, modelValue) {
  const s = getStream(streamId);
  if (!s) throw new Error('Unknown stream');
  if (s.runtime === 'cloud' || s.kind === 'pm' && s.cloud?.sessionId) return messageFromUser(streamId, text);
  if (isActive(streamId)) throw new Error('An agent is already running for this stream. Stop it first or wait.');
  const { harness } = parseModel(modelValue);
  const prev = { status: s.status, statusDetail: s.statusDetail };
  updateStream(streamId, { status: 'Running', statusDetail: 'Responding to your prompt', model: modelValue });
  log(streamId, { kind: 'user', model: modelValue, text });
  active.add(streamId);
  try {
    const result = await runAgent({
      modelValue,
      effort: s.effort || undefined,
      prompt: s.sessions?.[harness] ? text : `${context(s)}\n\n${text}`,
      cwd: s.worktreePath,
      sessionId: s.sessions?.[harness],
      streamId,
      onActivity: (e) => log(streamId, { ...e, step: 'Chat' }),
    });
    addCost(streamId, 'Chat', result.cost);
    if (result.sessionId) updateStream(streamId, { sessions: { ...getStream(streamId).sessions, [harness]: result.sessionId } });
  } finally {
    active.delete(streamId);
    updateStream(streamId, prev.status === 'Running' ? { status: 'Stopped' } : prev);
  }
}

/** Ensure ./.all-my-agents is ignored in every worktree of this repo. */
export async function excludeWorkDir(worktreePath) {
  const r = await git(worktreePath, ['rev-parse', '--git-common-dir']);
  if (!r.ok) return;
  const common = path.resolve(worktreePath, r.stdout.trim());
  const file = path.join(common, 'info', 'exclude');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const cur = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  if (!cur.split('\n').includes(`${WORK_DIR}/`)) fs.appendFileSync(file, `${cur.endsWith('\n') || !cur ? '' : '\n'}${WORK_DIR}/\n`);
  fs.mkdirSync(path.join(worktreePath, WORK_DIR), { recursive: true });
}

const round = (n) => Math.round(n * 10000) / 10000;

/** Add one agent run's cost to the stream's running total. `cost` is null when the harness doesn't report it. */
function addCost(streamId, stepTitle, cost) {
  const s = getStream(streamId);
  if (!s) return;
  if (cost == null) {
    updateStream(streamId, { costUnknownRuns: (s.costUnknownRuns || 0) + 1 });
    return;
  }
  const byStep = { ...(s.costByStep || {}) };
  byStep[stepTitle] = round((byStep[stepTitle] || 0) + cost);
  updateStream(streamId, { costUsd: round((s.costUsd || 0) + cost), costByStep: byStep });
}

export const FINISHED = ['Merged', 'Closed', 'Done'];

/**
 * Delete a stream's worktree, unless it holds work that exists nowhere else
 * (uncommitted changes, or commits that were never pushed).
 */
export async function cleanupWorktree(streamId, { merged = false } = {}) {
  const s = getStream(streamId);
  if (!s?.worktreePath || s.worktreeRemoved) return { ok: true, skipped: true };
  if (!fs.existsSync(s.worktreePath)) {
    updateStream(streamId, { worktreeRemoved: true });
    return { ok: true };
  }
  const dirty = await git(s.worktreePath, ['status', '--porcelain']);
  const unpushed = await git(s.worktreePath, ['rev-list', '--count', 'HEAD', '--not', '--remotes']);
  const reasons = [];
  if (dirty.ok && dirty.stdout.trim()) reasons.push('uncommitted changes');
  // After a merge the commits live in the base branch, even if the PR branch was deleted remotely.
  if (!merged && unpushed.ok && Number(unpushed.stdout.trim()) > 0) reasons.push(`${unpushed.stdout.trim()} unpushed commit(s)`);
  if (reasons.length) {
    const text = `Kept worktree ${s.worktreePath}: it has ${reasons.join(' and ')}. Push or discard them, then use Remove worktree.`;
    log(streamId, { kind: 'error', text });
    updateStream(streamId, { statusDetail: 'Worktree kept: unsaved work' });
    return { ok: false, error: text };
  }
  const r = await removeWorktree(s.repoPath, s.worktreePath);
  await git(s.repoPath, ['worktree', 'prune']);
  if (!r.ok) {
    log(streamId, { kind: 'error', text: `Could not remove worktree: ${r.stderr.trim()}` });
    return { ok: false, error: r.stderr.trim() };
  }
  updateStream(streamId, { worktreeRemoved: true, statusDetail: '' });
  log(streamId, { kind: 'system', text: `Deleted worktree ${s.worktreePath} (branch ${s.branch} is kept)` });
  return { ok: true };
}

/** Move a stream to a finished status, stopping its agents and deleting its worktree. */
export async function finishStream(streamId, status, note) {
  const s = getStream(streamId);
  if (!s) return;
  if (isActive(streamId)) {
    stopStream(streamId);
    await new Promise((r) => setTimeout(r, 1500));
  }
  stopApp(streamId);
  updateStream(streamId, { status, stage: 'Complete', statusDetail: '' });
  log(streamId, { kind: 'step', text: note || `→ ${status}` });
  if (s.ticket.type === 'other') {
    const t = state.otherTodos.find((x) => x.id === s.ticket.id);
    if (t) t.done = true;
  }
  if (status !== 'Closed' && state.settings.deleteWorktreeOnDone !== false) await cleanupWorktree(streamId, { merged: status === 'Merged' });
}

async function ticketDone(s) {
  if (s.ticket.type === 'jira') return jira.isDone(s.ticket.key);
  if (s.ticket.type === 'github' && s.ticket.issueRepo && s.ticket.number) return github.isIssueClosed(s.ticket.issueRepo, s.ticket.number);
  return false;
}

/** Background: notice merged PRs and tickets marked done elsewhere. */
export async function pollStreams() {
  for (const s of state.streams.filter((x) => x.kind !== 'pm' && !FINISHED.includes(x.status) && x.worktreePath)) {
    try {
      if (s.pr && s.ghRepo) {
        const pr = await github.getPullRequest(s.ghRepo, s.pr.number);
        if (pr.merged) {
          await finishStream(s.id, 'Merged', '✓ PR merged');
          continue;
        }
        if (pr.state === 'CLOSED') {
          await finishStream(s.id, 'Closed', 'PR closed without merging');
          continue;
        }
        if (s.status === 'In Code review' && !isActive(s.id) && gateIsStale(s, pr.head)) recheck(s.id);
      }
      if (await ticketDone(s)) await finishStream(s.id, 'Done', `✓ ${s.ticket.key} was marked done`);
    } catch { /* offline or no auth; try again later */ }
  }
}

/** Stop a stream's agents and wait (up to 10s) until nothing is running for it. */
async function stopAndWait(streamId) {
  if (!isActive(streamId)) return;
  stopStream(streamId);
  for (let i = 0; i < 40 && isActive(streamId); i++) await new Promise((r) => setTimeout(r, 250));
}

/**
 * Jump to `stepId` and run from there — for work that happened outside this
 * tool. Anything running is stopped first.
 */
export async function advanceTo(streamId, stepId) {
  const s = getStream(streamId);
  if (!s) throw new Error('Unknown stream');
  if (!s.worktreePath || s.worktreeRemoved) throw new Error('This stream has no worktree');
  const idx = stepIdx(stepId);
  if (idx < 0) throw new Error(`Unknown step ${stepId}`);
  await stopAndWait(streamId);
  const steps = state.workflow.steps;
  if (s.runtime === 'cloud') {
    const phase = cloudPhaseFor(stepId);
    if (phase !== 'start' && phase !== 'create-pr' && !s.pr) {
      const pr = await detectPr(s);
      if (pr) updateStream(streamId, { pr });
    }
    updateStream(streamId, { cloud: { ...s.cloud, phase }, feedbackLoops: 0, statusDetail: '' });
    log(streamId, { kind: 'step', text: `⏭ Advanced to ${steps[idx].title} (manually)${phase === 'start' ? ': starting a new cloud session' : ''}` });
    runWorkflow(streamId);
    return;
  }
  const patch = { stepIndex: idx, feedbackLoops: 0, forceFeedback: stepId === 'pr-feedback', statusDetail: '' };
  // Advancing past Create PR: pick up a PR that was opened by hand.
  if (!s.pr && idx > stepIdx('create-pr')) {
    const pr = await detectPr(s);
    if (pr) patch.pr = pr;
  }
  updateStream(streamId, patch);
  log(streamId, { kind: 'step', text: `⏭ Advanced to ${steps[idx].title} (manually)` });
  runWorkflow(streamId);
}

/** Skip (or un-skip) one step for this stream only. Skipping the running step moves on. */
export async function setStepSkipped(streamId, stepId, skipped) {
  const s = getStream(streamId);
  if (!s) throw new Error('Unknown stream');
  const idx = stepIdx(stepId);
  if (idx < 0) throw new Error(`Unknown step ${stepId}`);
  const set = new Set(s.skipSteps || []);
  skipped ? set.add(stepId) : set.delete(stepId);
  updateStream(streamId, { skipSteps: [...set] });
  log(streamId, { kind: 'step', text: `${skipped ? 'Will skip' : 'Will run'} ${state.workflow.steps[idx].title} for this ticket` });
  if (skipped && s.runtime !== 'cloud' && s.stepIndex === idx && isActive(streamId)) {
    await stopAndWait(streamId);
    updateStream(streamId, { stepIndex: idx + 1 });
    runWorkflow(streamId);
  }
}
