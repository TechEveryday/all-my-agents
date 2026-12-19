// Autopilot: keeps a standing stream of work going in each lane (bugs,
// performance, features), and runs a product-manager agent per repo that files
// improvement proposals as GitHub issues for the lanes to pick up.
// All the bookkeeping here is plain code; only the work itself is agents.
import fs from 'node:fs';
import path from 'node:path';
import { state, save, getStream, updateStream, appendActivity, LANES } from './store.js';
import { bus } from './events.js';
import { git, githubSlug, defaultBranch } from './git.js';
import { expandHome } from './paths.js';
import * as github from './github.js';
import { runAgent } from './harness.js';
import { createCloudSession } from './cloud.js';
import { listTodos, claim, createHuntStream, classifyLane, NeedsRepoError } from './todos.js';
import { isActive, excludeWorkDir, FINISHED } from './workflow.js';
import { chiefOfStaffBrief } from './cloudflow.js';
import { epicTicketRefs } from './ideas.js';

export const PROPOSAL_LABEL = 'ama-proposal';
const LANE_LABEL = { bugs: 'bug', performance: 'performance', features: 'feature' };
const SPAWN_GAP_MS = 5 * 60 * 1000; // at most one new stream per lane every 5 minutes

const runs = () => state.autopilot.runs;
const now = () => new Date().toISOString();

/** Streams that occupy a slot: not finished and not parked in code review. */
const occupying = (s) => s.kind !== 'pm' && !FINISHED.includes(s.status) && s.status !== 'In Code review';

function repoPath(name) {
  return path.join(expandHome(state.settings.reposRoot), name);
}

// ---- proposals filed by the product manager ---------------------------------
const proposalCache = new Map(); // repo -> { at, items }

async function proposalsFor(repoName) {
  const c = proposalCache.get(repoName);
  if (c && Date.now() - c.at < 5 * 60 * 1000) return c.items;
  const ghRepo = await githubSlug(repoPath(repoName));
  if (!ghRepo) return [];
  const issues = await github.listIssues(ghRepo, { labels: PROPOSAL_LABEL }).catch(() => []);
  const items = issues.map((i) => ({
    ...i,
    id: `autopilot:${repoName}:${i.key}`,
    key: `${repoName}${i.key}`,
    type: 'github',
    sourceId: `autopilot:${repoName}`,
    repo: repoName,
    src: { type: 'github', repo: ghRepo, localRepo: repoName },
    lane: classifyLane(i),
    proposal: true,
  }));
  proposalCache.set(repoName, { at: Date.now(), items });
  return items;
}

/** Everything open, as a bullet list, so hunters and the PM don't duplicate work. */
async function existingWork(repoName) {
  const lines = [];
  for (const s of state.streams.filter((x) => x.kind !== 'pm' && !FINISHED.includes(x.status))) {
    lines.push(`- [in progress${s.repoName === repoName ? '' : ` in ${s.repoName}`}] ${s.ticket.key}: ${s.ticket.summary}`);
  }
  const { items } = await listTodos().catch(() => ({ items: [] }));
  for (const i of items.slice(0, 60)) lines.push(`- [queued] ${i.key}: ${i.summary}`);
  for (const i of await proposalsFor(repoName)) lines.push(`- [proposed] ${i.key}: ${i.summary}`);
  return [...new Set(lines)].join('\n');
}

// ---- lanes -------------------------------------------------------------------
async function queueFor(lane) {
  const { items } = await listTodos().catch(() => ({ items: [] }));
  const claimed = new Set(state.streams.flatMap((s) => [s.ticket.id, s.ticket.url].filter(Boolean)));
  const proposals = (await Promise.all(state.autopilot.repos.map(proposalsFor))).flat();
  const skip = runs().skipItems || {};
  const epic = epicTicketRefs();
  // Human-filed tickets first, then the product manager's proposals.
  return [...items, ...proposals].filter(
    (i) => i.lane === lane && !skip[i.id] && !epic.has(i.url) && !epic.has(i.id) && !claimed.has(i.id) && !claimed.has(i.url) && (i.type === 'other' || !i.assignee),
  );
}

async function claimForLane(lane, item) {
  try {
    return await claim({ ...item, autopilot: true });
  } catch (err) {
    if (err instanceof NeedsRepoError && state.autopilot.repos.length === 1) return claim({ ...item, autopilot: true }, { repo: state.autopilot.repos[0] });
    runs().skipItems = { ...runs().skipItems, [item.id]: err.message };
    throw err;
  }
}

function huntRepo(lane) {
  const repos = state.autopilot.repos.filter((r) => fs.existsSync(path.join(repoPath(r), '.git')));
  const key = `lane:${lane}`;
  const start = (runs()[key]?.rr || 0) % Math.max(repos.length, 1);
  for (let i = 0; i < repos.length; i++) {
    const repo = repos[(start + i) % repos.length];
    const until = runs()[`hunt:${lane}:${repo}`]?.emptyUntil;
    if (until && new Date(until) > new Date()) continue;
    runs()[key] = { ...runs()[key], rr: start + i + 1 };
    return repo;
  }
  return null;
}

let ticking = false;
/** Fill every lane up to its target, within the global parallel cap. */
export async function tick() {
  const ap = state.autopilot;
  if (!ap.enabled || ticking) return;
  ticking = true;
  try {
    for (const lane of Object.keys(LANES)) {
      const cfg = ap.lanes[lane];
      if (!cfg?.enabled) continue;
      const busy = state.streams.filter(occupying);
      if (busy.length >= (ap.maxParallel || 6)) break;
      if (busy.filter((s) => s.lane === lane).length >= (cfg.target ?? 1)) continue;
      const last = runs()[`lane:${lane}`]?.lastSpawnAt;
      if (last && Date.now() - new Date(last).getTime() < SPAWN_GAP_MS) continue;

      let stream = null;
      for (const item of await queueFor(lane)) {
        try {
          stream = await claimForLane(lane, item);
          appendActivity(stream.id, { kind: 'system', step: 'Claim', text: `Picked up by Autopilot for the ${LANES[lane].label} lane` });
          break;
        } catch (err) {
          bus.emit('notice', { title: 'Autopilot skipped a ticket', text: `${item.key}: ${err.message}` });
        }
      }
      if (!stream && cfg.hunt) {
        const repo = huntRepo(lane);
        if (repo) stream = await createHuntStream(lane, repo, await existingWork(repo));
      }
      if (stream) runs()[`lane:${lane}`] = { ...runs()[`lane:${lane}`], lastSpawnAt: now(), lastStreamId: stream.id };
    }
    await productManagers();
  } catch (err) {
    console.error('[autopilot]', err.message);
  } finally {
    save();
    ticking = false;
  }
}

// ---- product manager -----------------------------------------------------------
function pmBrief(s, existing) {
  const { maxProposals } = state.autopilot.pm;
  const repo = s.ghRepo;
  const label = (lane) => LANE_LABEL[lane];
  return [
    `# You are the product manager for ${repo}`,
    'Your job is to keep finding ways to make this system better. Study the product as it is today: the code, README and docs, tests, recent history (`git log`), and the work already planned below. Think about users, reliability, speed and maintainability.',
    `Then file up to ${maxProposals} new proposals as GitHub issues, spread across the three lanes where it makes sense: bugs (something is wrong today), performance (measurably faster or leaner), and features (new value for users). Each proposal must be concrete, independent, small enough for one pull request, and not a duplicate of anything below.`,
    '## Already planned or in progress (do not duplicate)',
    existing || '- (nothing)',
    state.settings.chiefOfStaff !== false ? chiefOfStaffBrief().replace('this task', 'this review') : '',
    '## How to file a proposal',
    `Use the REST API (not \`gh issue\`). Make sure the labels exist first (an "already exists" error is fine):\n\`gh api repos/${repo}/labels -f name=${PROPOSAL_LABEL} -f color=6f42c1\`, and the same for \`${label('bugs')}\`, \`${label('performance')}\` and \`${label('features')}\`.`,
    `Then for each proposal:\n\`gh api repos/${repo}/issues -f title="<title>" -f body="<body>" -f "labels[]=${PROPOSAL_LABEL}" -f "labels[]=<${label('bugs')}|${label('performance')}|${label('features')}>"\``,
    'The body has: **Problem** (with evidence: file paths, numbers), **Proposal**, **Acceptance criteria** (a checklist), and **Priority** (high / medium / low) with one line of why.',
    'Do not change code, push, or open pull requests. Finish with a one-paragraph summary of what you filed and why.',
  ].filter(Boolean).join('\n\n');
}

function pmStream(repoName) {
  const id = `pm-${repoName}`;
  let s = getStream(id);
  if (!s) {
    s = {
      id,
      kind: 'pm',
      ticket: { id: `pm:${repoName}`, key: 'PM', summary: `Product manager · ${repoName}`, url: '', type: 'pm' },
      repoPath: repoPath(repoName),
      repoName,
      ghRepo: null,
      branch: 'ama-pm',
      base: '',
      worktreePath: '',
      stage: 'Product manager',
      status: 'Idle',
      statusDetail: '',
      sessions: {},
      model: state.autopilot.pm.model,
      createdAt: now(),
      updatedAt: now(),
    };
    state.streams.push(s);
    save();
    bus.emit('stream', s);
  }
  return s;
}

/** The PM's own worktree, reset to the latest base branch before each run (it never commits). */
async function pmWorktree(s) {
  const base = await defaultBranch(s.repoPath);
  await git(s.repoPath, ['fetch', 'origin', '--prune'], { timeout: 180000 });
  const wt = path.join(expandHome(state.settings.worktreesRoot), s.repoName, '_product-manager');
  if (!fs.existsSync(wt)) {
    fs.mkdirSync(path.dirname(wt), { recursive: true });
    const add = await git(s.repoPath, ['worktree', 'add', '-B', 'ama-pm', wt, `origin/${base}`]);
    if (!add.ok) throw new Error(`git worktree add failed: ${add.stderr.trim()}`);
  } else {
    await git(wt, ['reset', '--hard']);
    await git(wt, ['clean', '-fd']);
    const co = await git(wt, ['checkout', '-B', 'ama-pm', `origin/${base}`]);
    if (!co.ok) throw new Error(`Could not refresh ${wt}: ${co.stderr.trim()}`);
  }
  await excludeWorkDir(wt);
  return { wt, base };
}

export async function runProductManager(repoName) {
  const s = pmStream(repoName);
  if (isActive(s.id)) throw new Error('The product manager is already running for this repo.');
  const log = (entry) => appendActivity(s.id, { step: 'Product manager', ...entry });
  const key = `pm:${repoName}`;
  runs()[key] = { ...runs()[key], lastRunAt: now() };
  save();
  try {
    updateStream(s.id, { status: 'Running', statusDetail: 'Preparing', runtime: state.settings.agentRuntime === 'local' ? 'local' : 'cloud' });
    log({ kind: 'step', text: '▶ Product manager review' });
    const ghRepo = await githubSlug(s.repoPath);
    if (!ghRepo) throw new Error(`${repoName} has no GitHub remote: the product manager files its proposals as GitHub issues.`);
    const { wt, base } = await pmWorktree(s);
    updateStream(s.id, { worktreePath: wt, base, ghRepo, worktreeRemoved: false });
    const prompt = pmBrief(getStream(s.id), await existingWork(repoName));
    const { model, effort } = state.autopilot.pm;
    log({ kind: 'prompt', model, text: prompt });

    if (getStream(s.id).runtime === 'cloud') {
      const res = await createCloudSession({ cwd: wt, branch: base, prompt, title: `Product manager · ${repoName}`, modelValue: model, effort, streamId: s.id, onLine: (text) => log({ kind: 'log', text }) });
      if (!res.ok) throw new Error(res.error);
      updateStream(s.id, { status: 'Idle', statusDetail: `Cloud review started ${new Date().toLocaleString()}`, cloud: { sessionId: res.sessionId, url: res.url, startedAt: now() } });
      runs()[key] = { ...runs()[key], url: res.url };
      log({ kind: 'step', text: `☁ Product manager running in a cloud session: ${res.url}` });
    } else {
      updateStream(s.id, { statusDetail: 'Reviewing the system' });
      const result = await runAgent({ modelValue: model, effort, prompt, cwd: wt, streamId: s.id, onActivity: (e) => log(e) });
      updateStream(s.id, { status: 'Idle', statusDetail: result.ok ? `Last review ${new Date().toLocaleString()}` : 'Last review failed' });
      log({ kind: 'step', text: result.ok ? '✓ Product manager review done' : '✗ Product manager review failed' });
    }
    proposalCache.delete(repoName);
  } catch (err) {
    log({ kind: 'error', text: err.message });
    updateStream(s.id, { status: 'Idle', statusDetail: err.message.slice(0, 120) });
  } finally {
    save();
  }
}

async function productManagers() {
  const pm = state.autopilot.pm;
  if (!pm.enabled) return;
  for (const repo of state.autopilot.repos) {
    const last = runs()[`pm:${repo}`]?.lastRunAt;
    const due = !last || Date.now() - new Date(last).getTime() > (pm.intervalHours || 12) * 3.6e6;
    if (due && !isActive(`pm-${repo}`)) await runProductManager(repo);
  }
}

// ---- status for the UI -----------------------------------------------------------
export async function autopilotStatus() {
  const ap = state.autopilot;
  const busy = state.streams.filter(occupying);
  const lanes = {};
  for (const lane of Object.keys(LANES)) {
    lanes[lane] = {
      ...LANES[lane],
      active: busy.filter((s) => s.lane === lane).map((s) => s.id),
      inReview: state.streams.filter((s) => s.lane === lane && s.status === 'In Code review').length,
      queued: (await queueFor(lane).catch(() => [])).length,
      lastSpawnAt: runs()[`lane:${lane}`]?.lastSpawnAt || null,
    };
  }
  const pm = ap.repos.map((repo) => {
    const r = runs()[`pm:${repo}`] || {};
    const nextAt = r.lastRunAt ? new Date(new Date(r.lastRunAt).getTime() + (ap.pm.intervalHours || 12) * 3.6e6).toISOString() : null;
    return { repo, streamId: `pm-${repo}`, lastRunAt: r.lastRunAt || null, nextRunAt: ap.enabled && ap.pm.enabled ? nextAt || now() : null, url: r.url || null };
  });
  return { config: { ...ap, runs: undefined }, status: { busy: busy.length, lanes, pm } };
}

export function updateAutopilot(patch = {}) {
  const ap = state.autopilot;
  if ('enabled' in patch) ap.enabled = Boolean(patch.enabled);
  if (Array.isArray(patch.repos)) ap.repos = patch.repos.map(String).filter(Boolean);
  if (patch.maxParallel != null) ap.maxParallel = Math.max(1, Math.min(50, Number(patch.maxParallel) || 6));
  for (const lane of Object.keys(LANES)) {
    const l = patch.lanes?.[lane];
    if (!l) continue;
    ap.lanes[lane] = {
      enabled: 'enabled' in l ? Boolean(l.enabled) : ap.lanes[lane].enabled,
      hunt: 'hunt' in l ? Boolean(l.hunt) : ap.lanes[lane].hunt,
      target: l.target != null ? Math.max(0, Math.min(10, Number(l.target) || 0)) : ap.lanes[lane].target,
    };
  }
  if (patch.pm) {
    const p = patch.pm;
    ap.pm = {
      ...ap.pm,
      ...('enabled' in p ? { enabled: Boolean(p.enabled) } : {}),
      ...(p.intervalHours != null ? { intervalHours: Math.max(1, Number(p.intervalHours) || 12) } : {}),
      ...(p.maxProposals != null ? { maxProposals: Math.max(1, Math.min(20, Number(p.maxProposals) || 5)) } : {}),
      ...(p.model ? { model: String(p.model) } : {}),
      ...(p.effort ? { effort: String(p.effort) } : {}),
    };
  }
  save();
  return ap;
}
