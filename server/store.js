// Persistent app state (settings, sources, workflow, streams) in data/state.json.
// Per-stream agent activity is appended to data/activity/<streamId>.jsonl.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { DATA_DIR, ACTIVITY_DIR } from './paths.js';
import { bus } from './events.js';

const STATE_PATH = path.join(DATA_DIR, 'state.json');
const BACKUP_PATH = `${STATE_PATH}.bak`;
const BACKUP_EVERY_MS = 60 * 60 * 1000;

export const DEFAULT_STEPS = [
  { id: 'plan', title: 'Plan', description: 'Create a plan to implement the claimed ticket.', runs: 'skill', model: 'claude:opus', effort: 'high' },
  { id: 'implement', title: 'Implement', description: 'Execute the plan and commit the work.', runs: 'skill', model: 'claude:opus', effort: 'high' },
  { id: 'review', title: 'Review', description: 'Local review of the branch by both Claude and Cursor.', runs: 'skill', model: 'claude:opus', model2: 'cursor:auto', effort: 'high' },
  { id: 'fix', title: 'Fix findings', description: 'Validate each review finding, then fix the ones that hold up.', runs: 'skill', model: 'claude:opus', effort: 'medium' },
  { id: 'validate', title: 'Validation', description: 'Run the tests and make sure the branch builds as is.', runs: 'skill', model: 'claude:sonnet', effort: 'medium' },
  { id: 'create-pr', title: 'Create PR', description: 'Push the branch and open a pull request.', runs: 'script', script: 'scripts/create-pr.sh', model: 'claude:sonnet', effort: 'low' },
  // Polling is never done by an agent: Watch PR always runs a script.
  { id: 'watch-pr', title: 'Watch PR', description: 'Poll the PR until every check is green and it can be merged.', runs: 'script', script: 'scripts/watch-pr.sh', model: 'claude:sonnet', effort: 'low', scriptOnly: true },
  { id: 'pr-feedback', title: 'Resolve PR Feedback', description: 'Address feedback from pipeline jobs, bots and humans (collected by a script first).', runs: 'skill', model: 'claude:opus', effort: 'high' },
].map((s) => ({ skill: '', script: '', model2: '', skip: false, scriptOnly: false, ...s }));

/**
 * Scripts that collect data for an agent step before it runs, so agents never
 * fetch from or poll Jira/GitHub themselves. They write into the worktree's
 * scratch dir (./.all-my-agents/).
 */
export const PREFETCH = {
  plan: 'scripts/fetch-ticket.mjs',
  'pr-feedback': 'scripts/fetch-pr-feedback.sh',
};

/** Apply the rules saved config can't override (e.g. script-only steps). */
export function normalizeStep(step) {
  const d = DEFAULT_STEPS.find((x) => x.id === step.id);
  if (!d) return step;
  const out = { ...step, title: d.title, description: d.description, scriptOnly: d.scriptOnly };
  if (d.scriptOnly) {
    out.runs = 'script';
    if (!out.script?.trim()) out.script = d.script;
  }
  return out;
}

export const LANES = {
  bugs: { label: 'Bugs', keyPrefix: 'BUG', noun: 'bug' },
  performance: { label: 'Performance', keyPrefix: 'PERF', noun: 'performance improvement' },
  features: { label: 'Features', keyPrefix: 'FEAT', noun: 'feature' },
};

function defaultAutopilot() {
  return {
    enabled: false,
    repos: [], // repo folder names under the repos folder that hunts and the product manager work on
    maxParallel: 6, // cap on streams actively working (not in code review), across lanes
    lanes: Object.fromEntries(Object.keys(LANES).map((id) => [id, { enabled: true, target: 1, hunt: true }])),
    pm: { enabled: true, intervalHours: 12, maxProposals: 5, model: 'claude:opus', effort: 'high' },
    runs: {}, // bookkeeping: hunt cooldowns, last spawn per lane, PM runs per repo
  };
}

function defaults() {
  return {
    settings: {
      reposRoot: path.join(os.homedir(), 'repos'),
      worktreesRoot: path.join(os.homedir(), '.all-my-agents', 'worktrees'),
      branchPrefix: '',
      autoPickup: false,
      deleteWorktreeOnDone: true,
      notifyAttention: true,
      permissionMode: 'auto',
      mergeMethod: 'squash',
      maxFeedbackLoops: 3,
      defaultModel: 'claude:opus',
      // 'cloud': each ticket's agent runs as a Claude Code cloud session (claude --cloud);
      // 'local': agents run headless on this machine, step by step.
      agentRuntime: 'cloud',
      cloudTimeoutHours: 6,
      chiefOfStaff: true,
    },
    autopilot: defaultAutopilot(),
    harnesses: {
      claude: { enabled: true, path: '', customModels: [] },
      cursor: { enabled: true, path: '', customModels: [] },
      codex: { enabled: false, path: '', customModels: [] },
    },
    skills: { enabled: {}, custom: [] },
    sources: [],
    otherTodos: [],
    gates: {}, // repo folder name -> what its PRs must pass before In Code review (see gate.js)
    launchCommands: {}, // repo folder name -> command used by Launch app
    otherSeq: 0,
    tabNames: { all: 'All', other: 'Other' },
    workflow: { steps: DEFAULT_STEPS, commit: { runs: 'skill', skill: '', script: '' } },
    streams: [],
  };
}

function load() {
  const base = defaults();
  if (!fs.existsSync(STATE_PATH)) return base;
  try {
    const saved = JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
    return {
      ...base,
      ...saved,
      settings: { ...base.settings, ...saved.settings },
      harnesses: { ...base.harnesses, ...saved.harnesses },
      skills: { ...base.skills, ...saved.skills },
      tabNames: { ...base.tabNames, ...saved.tabNames },
      autopilot: {
        ...base.autopilot,
        ...saved.autopilot,
        lanes: Object.fromEntries(Object.keys(LANES).map((id) => [id, { ...base.autopilot.lanes[id], ...saved.autopilot?.lanes?.[id] }])),
        pm: { ...base.autopilot.pm, ...saved.autopilot?.pm },
        runs: { ...saved.autopilot?.runs },
      },
      workflow: {
        ...base.workflow,
        ...saved.workflow,
        // Keep saved step order/config, but make sure every default step exists.
        steps: DEFAULT_STEPS.map((d) => normalizeStep({ ...d, ...(saved.workflow?.steps || []).find((s) => s.id === d.id) })),
      },
    };
  } catch (err) {
    // Starting fresh would overwrite every stream and setting on the next save, so stop instead.
    console.error(`[store] Could not read ${STATE_PATH}: ${err.message}\nNothing was changed. ${fs.existsSync(BACKUP_PATH) ? `The last good copy is ${BACKUP_PATH}: copy it over state.json, then start again.` : 'Fix the file, or move it away to start fresh.'}`);
    process.exit(1);
  }
}

export const state = load();

// The file on disk parsed, so it's worth keeping as the last good copy.
let lastBackup = 0;
function backup() {
  if (!fs.existsSync(STATE_PATH) || Date.now() - lastBackup < BACKUP_EVERY_MS) return;
  fs.copyFileSync(STATE_PATH, `${BACKUP_PATH}.tmp`);
  fs.renameSync(`${BACKUP_PATH}.tmp`, BACKUP_PATH);
  lastBackup = Date.now();
}

/** Write state.json now. The old file stays whole until the new one is complete on disk. */
export function flush() {
  clearTimeout(timer);
  timer = null;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  backup();
  const tmp = `${STATE_PATH}.tmp`;
  const fd = fs.openSync(tmp, 'w');
  try {
    fs.writeFileSync(fd, JSON.stringify(state, null, 2));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, STATE_PATH);
}

let timer = null;
export function save(delay = 150) {
  clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      flush();
    } catch (err) {
      // Disk full, or a virus scanner holding the file on Windows: keep running and try again.
      console.error('[store] could not save state.json, retrying:', err.message);
      save(5000);
    }
  }, delay);
}

// ---- streams -------------------------------------------------------------

export function getStream(id) {
  return state.streams.find((s) => s.id === id);
}

export function updateStream(id, patch) {
  const s = getStream(id);
  if (!s) return null;
  Object.assign(s, patch, { updatedAt: new Date().toISOString() });
  save();
  bus.emit('stream', s);
  return s;
}

export function appendActivity(streamId, entry) {
  const full = { ts: new Date().toISOString(), ...entry };
  fs.mkdirSync(ACTIVITY_DIR, { recursive: true });
  fs.appendFileSync(path.join(ACTIVITY_DIR, `${streamId}.jsonl`), JSON.stringify(full) + '\n');
  bus.emit('activity', { streamId, entry: full });
  return full;
}

export function readActivity(streamId) {
  const file = path.join(ACTIVITY_DIR, `${streamId}.jsonl`);
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => {
      try { return JSON.parse(l); } catch { return null; }
    })
    .filter(Boolean);
}
