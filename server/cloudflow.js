// Cloud runtime: each stream's agent is one Claude Code cloud session, the
// stream's "chief of staff". It runs Plan → Implement → Review → Fix →
// Validation itself (delegating to parallel subagents), pushes to the stream's
// branch, and signals completion with an empty `[ama:done] <title>` commit.
// Everything around it is scripts and git, run locally: detecting completion,
// opening the PR, watching it, and collecting feedback that is sent back to the
// session as a follow-up message.
import fs from 'node:fs';
import path from 'node:path';
import { state, getStream, updateStream, appendActivity, LANES, DEFAULT_STEPS, PREFETCH } from './store.js';
import { git } from './git.js';
import { createCloudSession, messageCloudSession } from './cloud.js';
import { runGate, addGateFeedback } from './gate.js';
import { runScript, detectPr, notify, commitInstruction, finishStream, WORK_DIR, DEFAULT_PROMPTS, NO_CHECKS, gateAfterWatch, reviewDetail, stopAtGate, stillFailing, forgetGate } from './workflow.js';

const active = new Set();
export const isCloudActive = (id) => active.has(id);

const DONE = /\[ama:done\]\s*(.*)/i;
const NOTHING = /\[ama:nothing\]\s*(.*)/i;
const IN_SESSION_STEPS = ['plan', 'implement', 'review', 'fix', 'validate'];

const log = (id, entry) => appendActivity(id, entry);
const step = (id) => state.workflow.steps.find((x) => x.id === id);
const setCloud = (id, patch) => updateStream(id, { cloud: { ...getStream(id).cloud, ...patch } });

function scriptFor(id) {
  const st = step(id);
  return st?.runs === 'script' && st.script ? st.script : DEFAULT_STEPS.find((d) => d.id === id).script;
}

/** How the chief of staff should run one workflow step inside its session. */
function stepInstruction(s, st) {
  if (st.runs === 'script' && st.script) return `Run \`${st.script}\` from the repository root (it must exit 0).`;
  if (st.runs === 'skill' && st.skill) return `Use the /${st.skill} skill if it is available in this session; otherwise do this: ${st.description}`;
  if (st.id === 'review') return 'Have at least two independent subagents with fresh context review the branch (one for correctness and edge cases, one for security, tests and risky changes). ' + DEFAULT_PROMPTS.review(s, 'subagents');
  if (st.id === 'validate') return 'Find and run the project\'s test, lint, typecheck and build commands. Fix failures caused by this branch. If something still fails after a reasonable effort, say why in the final commit message body.';
  return (DEFAULT_PROMPTS[st.id] || (() => st.description))(s, 'claude');
}

function ticketDetails(s) {
  const file = s.worktreePath && path.join(s.worktreePath, WORK_DIR, 'TICKET.md');
  if (file && fs.existsSync(file)) return fs.readFileSync(file, 'utf8').slice(0, 30000);
  return [`# ${s.ticket.key}: ${s.ticket.summary}`, s.ticket.url ? `Link: ${s.ticket.url}` : '', s.ticket.description || ''].filter(Boolean).join('\n\n');
}

export function huntInstructions(s) {
  const lane = LANES[s.lane] || LANES.features;
  const what = {
    bugs: 'one real bug: something that is wrong today (crash, incorrect result, data loss, broken edge case, security hole). Prefer user impact and certainty; confirm it by reading the code and, where you can, with a failing test.',
    performance: 'one measurable performance or efficiency improvement (algorithmic complexity, N+1 queries, redundant work, oversized bundles, slow startup, needless re-renders, memory growth). Say how you measured it before and after.',
    features: 'one small, high-value feature or UX improvement that fits the product\'s direction, can be built and reviewed in one pull request, and does not need a product decision from a human.',
  }[s.lane] || 'one worthwhile improvement.';
  return [
    `## Discover (do this first)`,
    `This stream has no ticket yet: you are the ${lane.label} lane. Explore the codebase (use parallel subagents for different areas) and pick ${what}`,
    `Do not pick anything already being worked on:`,
    s.existingWork || '- (no other open work)',
    `Write what you found to ./${WORK_DIR}/TICKET.md (title, problem, evidence, proposed fix), then carry on with the workflow below for it.`,
    `If you find nothing worth a pull request, stop: push an empty commit \`git commit --allow-empty -m "[ama:nothing] <one-line reason>"\` to \`${s.branch}\` and end.`,
  ].join('\n');
}

export function chiefOfStaffBrief() {
  return [
    '## You are the chief of staff',
    'You own this task end to end and have full authority to delegate. Split the work into independent pieces and hand them to as many subagents as help, running in parallel (research, separate areas of the code, tests, reviews). Give each a self-contained brief.',
    'Any subagent that edits files works in its own git worktree (Agent tool with isolation "worktree"), so parallel edits never collide; you merge their work into this branch, resolve conflicts, and are responsible for one coherent, reviewed change.',
  ].join('\n');
}

export function buildBrief(s) {
  const steps = state.workflow.steps.filter((x) => IN_SESSION_STEPS.includes(x.id) && !x.skip && !s.skipSteps?.includes(x.id));
  const title = s.ticket.type === 'hunt' ? `${s.ticket.key}: <short title of what you fixed>` : `${s.ticket.key}: ${s.ticket.summary}`;
  return [
    s.ticket.type === 'hunt' ? `# ${LANES[s.lane]?.label || 'Autopilot'} lane: ${s.ticket.key}` : ticketDetails(s),
    '## Where to work',
    `Repository ${s.ghRepo || s.repoName}, branch \`${s.branch}\` (base \`${s.base}\`). Work only on \`${s.branch}\`: commit to it and push to \`origin ${s.branch}\` (you have explicit permission to push this branch; do not create or push any other branch). Do not open a pull request: the dashboard opens it from the branch.`,
    `Keep notes and scratch files in ./${WORK_DIR}/ and never commit them (run \`echo "${WORK_DIR}/" >> .git/info/exclude\` first).`,
    'Do not poll or wait on CI, Jira or GitHub: the dashboard watches the pull request with scripts and will message you with any feedback.',
    state.settings.chiefOfStaff !== false ? chiefOfStaffBrief() : '',
    s.ticket.type === 'hunt' ? huntInstructions(s) : '',
    '## Workflow',
    steps.map((st, i) => `${i + 1}. **${st.title}**: ${stepInstruction(s, st)}`).join('\n'),
    `## Commits\n${commitInstruction(s)}`,
    '## When you are done',
    `Push everything to \`${s.branch}\`, then push one final empty commit: \`git commit --allow-empty -m "[ama:done] ${title}" && git push origin ${s.branch}\`. That commit is how the dashboard knows you are finished; it then opens and watches the pull request.`,
  ].filter(Boolean).join('\n\n');
}

/** Ref of the branch on origin, without fetching objects. */
async function remoteHead(s) {
  const r = await git(s.worktreePath, ['ls-remote', 'origin', `refs/heads/${s.branch}`], { timeout: 60000 });
  return r.ok ? r.stdout.trim().split(/\s+/)[0] || '' : '';
}

/** Fetch the branch and fast-forward the local worktree to it. */
async function syncWorktree(s) {
  await git(s.worktreePath, ['fetch', 'origin', `+refs/heads/${s.branch}:refs/remotes/origin/${s.branch}`], { timeout: 180000 });
  const ff = await git(s.worktreePath, ['merge', '--ff-only', `origin/${s.branch}`]);
  if (!ff.ok) throw new Error(`Could not fast-forward ${s.worktreePath} to origin/${s.branch}: ${ff.stderr.trim()}`);
}

async function startSession(s, prompt, title) {
  log(s.id, { kind: 'prompt', step: 'Cloud agent', model: s.model, text: prompt });
  log(s.id, { kind: 'system', step: 'Cloud agent', text: `$ claude --cloud … --on-branch ${s.branch}` });
  const res = await createCloudSession({
    cwd: s.worktreePath,
    branch: s.branch,
    prompt,
    title,
    modelValue: step('implement')?.model || s.model,
    effort: step('implement')?.effort,
    streamId: s.id,
    onLine: (line) => log(s.id, { kind: 'log', step: 'Cloud agent', text: line }),
  });
  if (!res.ok) throw new Error(res.error);
  return res;
}

const go = (id, phase, extra = {}) => setCloud(id, { phase, ...extra });

/** Drive a cloud stream through its local phases until it waits on the cloud session or finishes. */
export async function runCloud(streamId) {
  if (active.has(streamId)) return;
  active.add(streamId);
  updateStream(streamId, { stopRequested: false });
  try {
    for (;;) {
      const s = getStream(streamId);
      if (!s || s.stopRequested) break;
      const phase = s.cloud?.phase || 'start';

      if (phase === 'start') {
        updateStream(streamId, { stage: 'Cloud agent', status: 'Running', statusDetail: 'Starting a cloud session' });
        log(streamId, { kind: 'step', step: 'Cloud agent', text: '▶ Cloud agent (chief of staff)' });
        const head = await remoteHead(s);
        if (!head) throw new Error(`Branch ${s.branch} is not on origin; the cloud session clones it from GitHub. Push it, then Retry.`);
        if (s.ticket.type !== 'hunt' && PREFETCH.plan) await runScript(s, PREFETCH.plan, 'Cloud agent');
        const res = await startSession(getStream(streamId), buildBrief(getStream(streamId)), `${s.ticket.key}: ${s.ticket.summary}`);
        go(streamId, 'working', { sessionId: res.sessionId, url: res.url, startedAt: new Date().toISOString(), requestedAt: new Date().toISOString(), requestHead: head });
        updateStream(streamId, { statusDetail: 'Working in a cloud session' });
        log(streamId, { kind: 'step', step: 'Cloud agent', text: `☁ Cloud session started: ${res.url}` });
        break; // pollCloud() picks it up when the [ama:done] commit lands
      }

      if (phase === 'working') {
        updateStream(streamId, { status: 'Running', stage: 'Cloud agent', statusDetail: 'Working in a cloud session' });
        break;
      }

      if (phase === 'create-pr') {
        updateStream(streamId, { stage: 'Create PR', status: 'Running', statusDetail: '' });
        log(streamId, { kind: 'step', step: 'Create PR', text: '▶ Create PR' });
        await syncWorktree(s);
        let pr = await detectPr(s);
        if (!pr) {
          const r = await runScript(getStream(streamId), scriptFor('create-pr'), 'Create PR');
          if (r.killed) break;
          pr = r.ok ? await detectPr(s) : null;
          if (!pr) throw new Error('Create PR failed');
        }
        updateStream(streamId, { pr });
        log(streamId, { kind: 'step', step: 'Create PR', text: `Pull request #${pr.number}: ${pr.url}` });
        go(streamId, 'watch');
        continue;
      }

      if (phase === 'watch') {
        if (step('watch-pr')?.skip) {
          const verdict = await runGate(streamId, { watched: false });
          if (verdict !== 'review') {
            stopAtGate(streamId, verdict);
            break;
          }
          go(streamId, 'review');
          updateStream(streamId, { status: 'In Code review', stage: 'Watch PR', statusDetail: reviewDetail(getStream(streamId)) });
          break;
        }
        updateStream(streamId, { stage: 'Watch PR', status: 'Running', statusDetail: '' });
        log(streamId, { kind: 'step', step: 'Watch PR', text: '▶ Watch PR' });
        forgetGate(streamId);
        const r = await runScript(s, scriptFor('watch-pr'), 'Watch PR');
        if (r.killed || getStream(streamId).stopRequested) break;
        if (r.ok || r.code === NO_CHECKS) {
          const verdict = await gateAfterWatch(streamId, r);
          if (verdict === 'review') {
            go(streamId, 'review');
            updateStream(streamId, { status: 'In Code review', statusDetail: reviewDetail(getStream(streamId)), feedbackLoops: 0 });
            log(streamId, { kind: 'step', step: 'Watch PR', text: '✓ PR passed its checks and is mergeable → In Code review' });
            break;
          }
          if (verdict !== 'feedback') {
            stopAtGate(streamId, verdict);
            break;
          }
        }
        const loops = s.feedbackLoops || 0;
        if (step('pr-feedback')?.skip || loops >= (state.settings.maxFeedbackLoops || 3)) {
          stillFailing(streamId);
          break;
        }
        updateStream(streamId, { feedbackLoops: loops + 1 });
        go(streamId, 'feedback');
        continue;
      }

      if (phase === 'feedback') {
        updateStream(streamId, { stage: 'Resolve PR Feedback', status: 'Running', statusDetail: 'Collecting feedback' });
        log(streamId, { kind: 'step', step: 'Resolve PR Feedback', text: `▶ Resolve PR Feedback (attempt ${s.feedbackLoops || 1})` });
        const r = await runScript(s, PREFETCH['pr-feedback'], 'Resolve PR Feedback');
        if (r.killed) break;
        if (!r.ok) throw new Error('Could not collect the PR feedback');
        const file = path.join(s.worktreePath, WORK_DIR, 'PR_FEEDBACK.md');
        addGateFeedback(s, file);
        const feedback = fs.readFileSync(file, 'utf8').slice(0, 40000);
        const head = await remoteHead(s);
        const message = [
          `Pull request ${s.pr?.url} needs attention. A script collected all of its feedback below (failing checks with log excerpts, conflicts, unresolved review threads, reviews and comments).`,
          'Validate each item, fix the valid ones (delegate to parallel subagents where useful), and explain any you decline in a short reply on the PR or in your final commit message.',
          `${commitInstruction(s)} Push to \`${s.branch}\`, then push an empty \`[ama:done] feedback addressed\` commit. Do not wait for CI: the dashboard watches it.`,
          '', feedback,
        ].join('\n');
        log(streamId, { kind: 'prompt', step: 'Resolve PR Feedback', text: message });
        let sent = s.cloud?.sessionId ? await messageCloudSession({ sessionId: s.cloud.sessionId, text: message, cwd: s.worktreePath, streamId }) : { ok: false };
        if (!sent.ok) {
          if (sent.error) log(streamId, { kind: 'error', step: 'Resolve PR Feedback', text: `${sent.error} — starting a new cloud session instead` });
          const res = await startSession(s, [message, '', `Work on branch \`${s.branch}\` of ${s.ghRepo || s.repoName}.`, state.settings.chiefOfStaff !== false ? chiefOfStaffBrief() : ''].join('\n\n'), `${s.ticket.key}: PR feedback`);
          setCloud(streamId, { sessionId: res.sessionId, url: res.url });
          sent = { ok: true, url: res.url };
        }
        go(streamId, 'working', { requestedAt: new Date().toISOString(), requestHead: head });
        updateStream(streamId, { stage: 'Resolve PR Feedback', statusDetail: 'Cloud session is addressing feedback' });
        log(streamId, { kind: 'step', step: 'Resolve PR Feedback', text: `☁ Feedback sent to ${sent.url || getStream(streamId).cloud.url}` });
        break;
      }

      break; // 'review' / 'done': nothing to drive
    }
  } catch (err) {
    log(streamId, { kind: 'error', text: err.message });
    updateStream(streamId, { status: 'Needs attention', statusDetail: err.message.slice(0, 120) });
    notify(getStream(streamId), err.message);
  } finally {
    active.delete(streamId);
    const s = getStream(streamId);
    if (s?.stopRequested && s.status === 'Running') {
      updateStream(streamId, { status: 'Stopped', statusDetail: 'Stopped locally' });
      if (s.cloud?.url) log(streamId, { kind: 'system', text: `The cloud session keeps running until it finishes; stop it at ${s.cloud.url} if needed.` });
    }
  }
}

/**
 * Background: for each stream waiting on its cloud session, look at the head
 * of its branch on origin (git, no agent) for the [ama:done] / [ama:nothing] commit.
 */
export async function pollCloud() {
  const waiting = state.streams.filter((s) => s.runtime === 'cloud' && s.cloud?.phase === 'working' && !s.stopRequested && s.worktreePath && !s.worktreeRemoved);
  for (const s of waiting) {
    if (active.has(s.id)) continue;
    try {
      const head = await remoteHead(s);
      if (!head || head === s.cloud.requestHead || head === s.cloud.lastSeenHead) {
        const hours = (Date.now() - new Date(s.cloud.requestedAt).getTime()) / 3.6e6;
        if (hours > (state.settings.cloudTimeoutHours || 6) && s.status !== 'Needs attention') {
          updateStream(s.id, { status: 'Needs attention', statusDetail: `No word from the cloud session in ${Math.round(hours)}h` });
          notify(s, `The cloud session hasn't finished after ${Math.round(hours)}h: ${s.cloud.url}`);
        }
        continue;
      }
      setCloud(s.id, { lastSeenHead: head });
      await git(s.worktreePath, ['fetch', 'origin', `+refs/heads/${s.branch}:refs/remotes/origin/${s.branch}`], { timeout: 180000 });
      const msg = (await git(s.worktreePath, ['log', '-1', '--format=%B', `origin/${s.branch}`])).stdout;
      const nothing = msg.match(NOTHING);
      const done = msg.match(DONE);
      if (nothing) {
        log(s.id, { kind: 'step', text: `☁ Cloud session found nothing to do: ${nothing[1].trim() || 'no reason given'}` });
        markHuntEmpty(s);
        go(s.id, 'done');
        await finishStream(s.id, 'Done', '→ Done (nothing worth a PR)');
        continue;
      }
      if (!done) {
        updateStream(s.id, { statusDetail: `Cloud session pushed ${head.slice(0, 7)}` });
        continue;
      }
      log(s.id, { kind: 'step', step: 'Cloud agent', text: `✓ Cloud session finished (${head.slice(0, 7)})` });
      const title = done[1].trim();
      if (s.ticket.type === 'hunt' && title && !/feedback addressed/i.test(title)) {
        const summary = title.replace(new RegExp(`^${s.ticket.key}:\\s*`), '');
        updateStream(s.id, { ticket: { ...s.ticket, summary } });
      }
      go(s.id, s.pr ? 'watch' : 'create-pr');
      runCloud(s.id);
    } catch (err) {
      log(s.id, { kind: 'error', text: `Checking the cloud session's branch failed: ${err.message}` });
    }
  }
}

export function markHuntEmpty(s) {
  if (s.ticket.type !== 'hunt') return;
  const key = `hunt:${s.lane}:${s.repoName}`;
  const runs = state.autopilot.runs;
  runs[key] = { ...runs[key], emptyUntil: new Date(Date.now() + 12 * 3.6e6).toISOString() };
}

/** Send a chat message from Agent Activity to the stream's cloud session. */
export async function messageFromUser(streamId, text) {
  const s = getStream(streamId);
  if (!s.cloud?.sessionId) throw new Error('This stream has no cloud session yet.');
  log(streamId, { kind: 'user', model: 'cloud', text });
  const r = await messageCloudSession({ sessionId: s.cloud.sessionId, text, cwd: s.worktreePath, streamId });
  if (!r.ok) throw new Error(r.error);
  log(streamId, { kind: 'system', text: `☁ Sent to ${r.url || s.cloud.url}` });
}

/** Map "Advance to…" onto cloud phases. */
export function cloudPhaseFor(stepId) {
  if (stepId === 'create-pr') return 'create-pr';
  if (stepId === 'watch-pr') return 'watch';
  if (stepId === 'pr-feedback') return 'feedback';
  return 'start';
}
