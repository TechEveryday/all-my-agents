// The gate: what stands between "the agent says it's done" and In Code review.
// It runs here, outside the agent's session, against the exact commit on origin:
//   - an optional command per repo (its tests), in a throwaway worktree of that commit
//   - a list of protected files (tests, CI config) the branch changed, shown to the reviewer
//   - whether any CI ran on the PR at all
// The result belongs to that commit: a new push cancels it, including an "accept anyway".
import fs from 'node:fs';
import path from 'node:path';
import { state, save, getStream, updateStream, appendActivity } from './store.js';
import { git } from './git.js';
import { expandHome } from './paths.js';
import { runTracked, shellFor, killChild } from './proc.js';

const TITLE = 'Gate';
const TAIL_LINES = 120;

/** Existing files matching these are flagged when a branch edits, renames or deletes them. New files are fine. */
export const DEFAULT_PROTECTED = [
  '**/test/**', '**/tests/**', '**/__tests__/**', '**/*.test.*', '**/*.spec.*', '**/test_*.py', '**/*_test.*',
  '.github/workflows/**',
];

const log = (id, entry) => appendActivity(id, { step: TITLE, ...entry });

// ---- configuration, per repo ---------------------------------------------------
export function gateConfig(repoName) {
  const g = state.gates?.[repoName] || {};
  return {
    command: g.command || '',
    image: g.image || '',
    timeoutMinutes: g.timeoutMinutes || 30,
    protectedPaths: Array.isArray(g.protectedPaths) ? g.protectedPaths : DEFAULT_PROTECTED,
  };
}

export function updateGate(repoName, patch = {}) {
  if (!repoName) throw Object.assign(new Error('Pick a repo'), { status: 400 });
  const next = gateConfig(repoName);
  if ('command' in patch) next.command = String(patch.command || '').trim();
  if ('image' in patch) next.image = String(patch.image || '').trim();
  if (next.image.startsWith('-')) throw Object.assign(new Error('Enter a Docker image name'), { status: 400 });
  if (patch.timeoutMinutes != null) next.timeoutMinutes = Math.max(1, Math.min(240, Number(patch.timeoutMinutes) || 30));
  if (Array.isArray(patch.protectedPaths)) next.protectedPaths = patch.protectedPaths.map((p) => String(p).trim()).filter(Boolean);
  state.gates = { ...state.gates, [repoName]: next };
  save();
  return next;
}

// ---- protected files -------------------------------------------------------------
/** A path glob as a RegExp: ** crosses folders, * and ? stay inside one. */
export function globToRegExp(glob) {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    if (glob.startsWith('**/', i)) { out += '(?:.*/)?'; i += 2; }
    else if (glob.startsWith('**', i)) { out += '.*'; i += 1; }
    else if (glob[i] === '*') out += '[^/]*';
    else if (glob[i] === '?') out += '[^/]';
    else out += glob[i].replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp(`^${out}$`);
}

/** Protected files that existed on the base and that the branch edited, renamed or deleted. */
export async function changedProtectedFiles(cwd, base, sha, globs) {
  const r = await git(cwd, ['diff', '--name-status', '-z', '-M', `origin/${base}...${sha}`]);
  if (!r.ok) throw new Error(`Could not compare the branch with origin/${base}: ${r.stderr.trim()}`);
  const patterns = globs.map(globToRegExp);
  const parts = r.stdout.split('\0').filter(Boolean);
  const hits = [];
  for (let i = 0; i < parts.length;) {
    const status = parts[i++][0];
    const file = parts[i++]; // for a rename or copy, the old path
    if (status === 'R' || status === 'C') i++;
    if (status === 'A' || status === 'C') continue;
    if (patterns.some((p) => p.test(file))) hits.push(file);
  }
  return hits;
}

// ---- the command -------------------------------------------------------------------
/** This process's environment without its credentials: the command runs code an agent wrote. */
function withoutSecrets() {
  const secret = /TOKEN|SECRET|PASSWORD|PASSWD|CREDENTIAL|_KEY$|^SSH_AUTH_SOCK$/i;
  return Object.fromEntries(Object.keys(process.env).filter((k) => secret.test(k)).map((k) => [k, undefined]));
}

/** What to start for a gate command: a shell here, or a container that only sees the checkout. */
export function gateProcess({ command, image }, dir) {
  if (!image) return shellFor(command);
  const user = process.getuid ? ['--user', `${process.getuid()}:${process.getgid()}`] : [];
  return { cmd: 'docker', args: ['run', '--rm', '--init', ...user, '-e', 'HOME=/tmp', '-e', 'CI=true', '-v', `${dir}:/work`, '-w', '/work', image, 'sh', '-c', command] };
}

async function runCommand(s, cfg, sha) {
  const dir = path.join(expandHome(state.settings.worktreesRoot), s.repoName, `_gate-${s.id.slice(0, 8)}`);
  const remove = async () => {
    await git(s.repoPath, ['worktree', 'remove', '--force', dir]);
    fs.rmSync(dir, { recursive: true, force: true });
    await git(s.repoPath, ['worktree', 'prune']);
  };
  await remove(); // left over from a crash
  try {
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    const add = await git(s.repoPath, ['worktree', 'add', '--detach', dir, sha]);
    if (!add.ok) throw new Error(`Could not check out ${sha.slice(0, 7)}: ${add.stderr.trim()}`);
    log(s.id, { kind: 'system', text: `$ ${cfg.command}  (on ${sha.slice(0, 7)}${cfg.image ? `, in ${cfg.image}` : ''})` });
    const p = gateProcess(cfg, dir);
    const tail = [];
    let timer;
    let timedOut = false;
    const res = await runTracked(p.cmd, p.args, {
      cwd: dir,
      streamId: s.id,
      env: { ...withoutSecrets(), CI: 'true', FORCE_COLOR: '0' },
      onSpawn: (child) => { timer = setTimeout(() => { timedOut = true; killChild(child); }, cfg.timeoutMinutes * 60 * 1000); },
      onLine: (line, kind) => {
        if (!line.trim()) return;
        tail.push(line.slice(0, 400));
        if (tail.length > TAIL_LINES) tail.shift();
        log(s.id, { kind: kind === 'stderr' ? 'log-err' : 'log', text: line.slice(0, 2000) });
      },
    });
    clearTimeout(timer);
    if (timedOut) return { result: 'error', reason: `The gate command ran longer than ${cfg.timeoutMinutes} minutes` };
    if (res.killed) return { result: 'killed' };
    if (res.error) return { result: 'error', reason: `The gate command could not start: ${res.error}` };
    if (cfg.image && res.code === 125) return { result: 'error', reason: `Docker could not run ${cfg.image}` };
    return res.code === 0 ? { result: 'passed' } : { result: 'failed', reason: `The gate command failed (exit ${res.code})`, output: tail.join('\n').slice(-12000) };
  } finally {
    await remove();
  }
}

// ---- the decision --------------------------------------------------------------------
/** Head of the stream's branch on origin, fetched along with its base. Throws when it can't be read. */
async function fetchHead(s) {
  const refs = [...new Set([s.branch, s.base])].map((b) => `+refs/heads/${b}:refs/remotes/origin/${b}`);
  const f = await git(s.repoPath, ['fetch', 'origin', ...refs], { timeout: 180000 });
  if (!f.ok) throw new Error(`Could not fetch ${s.branch}: ${f.stderr.trim()}`);
  const r = await git(s.repoPath, ['rev-parse', '--verify', `refs/remotes/origin/${s.branch}`]);
  if (!r.ok) throw new Error(`${s.branch} is not on origin`);
  return r.stdout.trim();
}

/**
 * Judge a stream's PR before it may enter In Code review, and record the result on `stream.gate`.
 * Resolves to:
 *   'review'    good to go (or a person accepted this exact commit)
 *   'feedback'  the command failed: the agent should fix it
 *   'attention' a person has to look (no CI ran, or the gate itself could not run)
 *   'killed'    stopped
 */
export async function runGate(streamId, { noCi = false, watched = true } = {}) {
  const s = getStream(streamId);
  const cfg = gateConfig(s.repoName);
  const previous = s.gate;
  const gate = { sha: '', at: new Date().toISOString(), command: null, noCi, watched, protectedFiles: [], reason: '', accepted: false };
  const settle = (outcome, reason = '') => {
    updateStream(streamId, { gate: { ...gate, reason, needsYou: outcome === 'attention' } });
    if (reason) log(streamId, { kind: 'error', text: reason });
    return outcome;
  };
  updateStream(streamId, { statusDetail: 'Checking the work outside the agent' });
  try {
    gate.sha = await fetchHead(s);
    gate.protectedFiles = await changedProtectedFiles(s.repoPath, s.base, gate.sha, cfg.protectedPaths);
    if (gate.protectedFiles.length) log(streamId, { kind: 'system', text: `⚑ Changes protected files, look at these when you review:\n${gate.protectedFiles.map((f) => `- ${f}`).join('\n')}` });

    if (previous?.accepted && previous.sha === gate.sha) {
      gate.accepted = true;
      gate.command = previous.command;
      return settle('review');
    }
    if (cfg.command) {
      const r = await runCommand(s, cfg, gate.sha);
      if (r.result === 'killed') return 'killed';
      gate.command = r.result;
      gate.output = r.output;
      if (r.result === 'error') return settle('attention', r.reason);
      if (r.result === 'failed') return settle('feedback', r.reason);
      log(streamId, { kind: 'step', text: `✓ Gate command passed on ${gate.sha.slice(0, 7)}` });
    } else if (noCi) {
      return settle('attention', 'No CI ran on this PR, so nothing outside the agent has tested it');
    }
    return settle('review');
  } catch (err) {
    return settle('attention', err.message);
  }
}

/** A person accepts the flagged commit as it is. Refused when the branch has moved since. */
export async function acceptGate(streamId) {
  const s = getStream(streamId);
  const fail = (msg) => { throw Object.assign(new Error(msg), { status: 409 }); };
  if (!s?.gate?.needsYou || !s.gate.sha || s.status !== 'Needs attention') fail('There is nothing to accept on this stream');
  const head = await fetchHead(s);
  if (head !== s.gate.sha) fail('The branch has new commits since this was flagged. Retry Watch PR to check them.');
  updateStream(streamId, { gate: { ...s.gate, accepted: true, needsYou: false } });
  log(streamId, { kind: 'step', text: `✓ You accepted ${head.slice(0, 7)} as it is` });
}

/** Has the PR moved past the commit the gate judged? */
export const gateIsStale = (s, head) => Boolean(s.gate?.sha && head && s.gate.sha !== head);

/** Put a failed gate command at the top of PR_FEEDBACK.md, so the agent fixes that too. */
export function addGateFeedback(s, file) {
  if (s.gate?.command !== 'failed' || !fs.existsSync(file)) return;
  const text = [
    '# Gate command failed',
    `The dashboard ran \`${gateConfig(s.repoName).command}\` on ${s.gate.sha.slice(0, 7)}, outside your session, and it failed. Fix the cause. Do not weaken, skip or delete tests to make it pass.`,
    `\`\`\`\n${s.gate.output || '(no output)'}\n\`\`\``,
  ].join('\n\n');
  fs.writeFileSync(file, `${text}\n\n${fs.readFileSync(file, 'utf8')}`);
}
