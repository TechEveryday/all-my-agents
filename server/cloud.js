// Claude Code cloud sessions, driven through the `claude` CLI:
//   claude --cloud "<task>" [--on-branch <b>]   creates a session from the cwd's GitHub remote
//   claude -p --cloud <session-id> (stdin)      queues a follow-up message into that session
// Current CLIs only create a session from an interactive terminal, so creation runs in a hidden
// pseudo-terminal (see runInTerminal), reads the session link from the screen, then closes it;
// the session keeps running in the cloud. Messages to an existing session need no terminal.
// Older CLIs call the flag `--remote` (now a deprecated alias of `--cloud`), so the flag is picked
// from what the installed CLI accepts.
// The CLI needs a claude.ai login (`claude auth login`). Nothing here waits on or
// polls a session: completion is detected from the branch with git (see cloudflow.js).
import path from 'node:path';
import { runTracked, runInTerminal, killChild, exec } from './proc.js';
import { binFor, parseModel } from './harness.js';
import { git } from './git.js';

const SESSION_URL = /https:\/\/claude\.ai\/code\/(session_[A-Za-z0-9_-]+|cse_[A-Za-z0-9_-]+)/;
const SESSION_ID = /\b((?:session|cse)_[A-Za-z0-9]{8,})\b/;
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;

/** Pull a cloud session id and URL out of CLI output. */
export function parseSession(text) {
  const clean = String(text || '').replace(ANSI, '');
  const url = clean.match(SESSION_URL);
  if (url) return { sessionId: url[1], url: url[0].replace(/[).,]+$/, '') };
  const id = clean.match(SESSION_ID);
  return id ? { sessionId: id[1], url: `https://claude.ai/code/${id[1]}` } : null;
}

/** Terminal output as plain text: cursor moves become spaces or line breaks, other escapes go. */
export function screenText(raw) {
  return String(raw || '')
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '') // OSC (titles, hyperlinks)
    .replace(/\x1b\[(\d*)C/g, (_, n) => ' '.repeat(Math.min(Number(n || 1), 200)))
    .replace(/(\S)\x1b\[\d*G/g, '$1 ') // jump to a column after text: a gap
    .replace(/\x1b\[\d*(?:;\d*)?[Hf]|\x1b\[\d*[ABEF]/g, '\n')
    .replace(/\x1b\[[0-9;?<>=]*[A-Za-z~]/g, '')
    .replace(/\x1b[()][A-Za-z0-9]|\x1b[=>78M]/g, '')
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '')
    .replace(/\r\n?/g, '\n');
}

const FLAGS = ['--cloud', '--remote'];
const flagByBin = new Map(); // claude binary -> the cloud flag it accepts

/** The cloud flags to try, best first: the one that worked last, else what `claude --help` lists. */
async function flagOrder(bin) {
  const known = flagByBin.get(bin);
  if (known) return [known];
  const r = await exec(bin, ['--help'], { timeout: 20000 });
  const help = `${r.stdout}\n${r.stderr}`;
  const listed = FLAGS.filter((f) => new RegExp(`${f}\\b`).test(help));
  return [...listed, ...FLAGS.filter((f) => !listed.includes(f))];
}

/** Which option the CLI rejected, from "error: unknown option '--x'". */
const rejected = (output) => String(output).match(/unknown option ['"]?(--[\w-]+)/i)?.[1] || null;

const UPDATE_HINT = 'Your Claude Code CLI has no cloud sessions (neither --cloud nor its older name --remote). Update it with `claude update` (or reinstall), sign in with `claude auth login`, then try again. Or switch Settings › Run agents in to This machine.';

/** The main checkout a worktree belongs to (the folder holding the shared .git), or null. */
async function mainCheckout(cwd) {
  const r = await git(cwd, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  const dir = r.ok ? r.stdout.trim() : '';
  return dir && path.basename(dir) === '.git' ? path.dirname(dir) : null;
}

// What the CLI's screen can say instead of a session link. Matched with whitespace removed,
// because a terminal UI often draws spaces as cursor moves.
const BLOCKERS = [
  { re: /trustthisfolder\?/i, why: (dir) => `Claude Code has not been told to trust ${dir}, and asks before it starts there. Open a terminal in that folder, run \`claude\`, choose "Yes, I trust this folder", exit, then Retry.` },
  { re: /needaclaude\.aisign-in|run\/logintosignin|pleaserun\/login|notloggedin/i, why: () => 'Cloud sessions need a claude.ai sign-in, and the Claude Code CLI on this computer has none. Run `claude auth login` (or `claude`, then /login), then Retry.' },
  { re: /let'sgetstarted|choosethetextstyle/i, why: () => 'The Claude Code CLI has not been set up on this computer yet. Run `claude` once in a terminal and finish its first-run questions and sign-in, then Retry.' },
];

const squash = (t) => t.replace(/\s+/g, '');

/**
 * Create a cloud session for the repo checked out at `cwd`, working on `branch` (which must be on
 * origin). Resolves { ok, sessionId, url, error }.
 */
export async function createCloudSession({ cwd, branch, prompt, title, modelValue, effort, streamId, onLine }) {
  const bin = binFor('claude');
  const { model } = parseModel(modelValue || 'claude:opus');
  // Start from the main checkout and name the branch: a fresh worktree folder would make the CLI
  // ask whether to trust it, every time. CLIs without --on-branch start from the worktree instead.
  const home = branch ? await mainCheckout(cwd) : null;
  const places = home ? [{ dir: home, extra: ['--on-branch', branch] }, { dir: cwd, extra: [] }] : [{ dir: cwd, extra: [] }];

  const attempt = async (flag, place, withOptions) => {
    const args = [flag, prompt, ...place.extra];
    if (withOptions && title) args.push('--name', title.slice(0, 80));
    if (withOptions && model) args.push('--model', model);
    if (withOptions && effort) args.push('--effort', effort);
    let raw = '';
    let found = null;
    let blocker = null;
    let handle = null;
    let settle = null;
    const logged = new Set();
    let timedOut = false;
    const stop = () => handle && killChild(handle);
    const timer = setTimeout(() => { timedOut = true; stop(); }, 3 * 60 * 1000);
    const res = await runInTerminal(bin, args, {
      cwd: place.dir,
      streamId,
      env: { CLAUDECODE: undefined, CLAUDE_CODE_ENTRYPOINT: undefined }, // not a session nested in another
      onSpawn: (h) => { handle = h; },
      onData: (data) => {
        raw = (raw + data).slice(-200000);
        const text = screenText(raw);
        for (const line of screenText(data).split('\n')) {
          const l = line.replace(/\s+/g, ' ').trim();
          if (l.length > 3 && /error|session|cloud|trust|sign|login|creat|unknown|branch/i.test(l) && !logged.has(l) && logged.size < 40) {
            logged.add(l);
            onLine?.(l.slice(0, 2000));
          }
        }
        if (!found) {
          found = parseSession(raw) || parseSession(text);
          // The session lives on in the cloud; give the CLI a moment to hand over the task, then close it.
          if (found) settle = setTimeout(stop, 8000);
        }
        if (!found && !blocker) {
          const flat = squash(text);
          const hit = BLOCKERS.find((b) => b.re.test(flat));
          if (hit) { blocker = hit.why(place.dir); stop(); }
        }
      },
    });
    clearTimeout(timer);
    clearTimeout(settle);
    const output = screenText(raw);
    return { found, blocker, res, output, timedOut };
  };

  let r;
  outer: for (const flag of await flagOrder(bin)) {
    for (const place of places) {
      r = await attempt(flag, place, true);
      let bad = !r.found && !r.blocker && rejected(r.output);
      // An older CLI may not know --name, --model or --effort: retry without them.
      if (bad && !FLAGS.includes(bad) && bad !== '--on-branch') {
        r = await attempt(flag, place, false);
        bad = !r.found && !r.blocker && rejected(r.output);
      }
      if (bad === '--on-branch') continue; // start from the worktree instead
      if (bad && FLAGS.includes(bad)) continue outer; // this CLI calls the flag something else
      if (r.found || !bad) flagByBin.set(bin, flag);
      break outer;
    }
  }
  if (r.found) return { ok: true, ...r.found };
  if (r.blocker) return { ok: false, error: `Could not create a cloud session: ${r.blocker}` };
  if (FLAGS.includes(rejected(r.output))) return { ok: false, error: `Could not create a cloud session: ${UPDATE_HINT}` };
  const lines = r.output.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const errLines = lines.filter((l) => /error/i.test(l));
  const why = r.res.error || (errLines.length ? errLines.slice(-3) : lines.slice(-5)).join('\n') || (r.timedOut ? 'the CLI showed no session link within 3 minutes' : r.res.killed ? 'stopped' : `exit ${r.res.code}`);
  return { ok: false, error: `Could not create a cloud session: ${why}` };
}

/** Queue a follow-up message into an existing cloud session. Resolves { ok, url, error }. */
export async function messageCloudSession({ sessionId, text, cwd, streamId }) {
  const bin = binFor('claude');
  const [flag] = await flagOrder(bin);
  const lines = [];
  const res = await runTracked(bin, ['-p', flag, sessionId, '--output-format', 'json'], {
    cwd,
    streamId,
    input: text,
    env: { FORCE_COLOR: '0', NO_COLOR: '1' },
    onLine: (line) => line.trim() && lines.push(line),
  });
  const out = lines.join('\n');
  try {
    const json = JSON.parse(out.slice(out.indexOf('{')));
    if (json.ok !== false) return { ok: true, url: json.url };
  } catch { /* plain-text output */ }
  if (res.code === 0) return { ok: true, url: parseSession(out)?.url };
  if (FLAGS.includes(rejected(out))) return { ok: false, error: `Could not message cloud session ${sessionId}: ${UPDATE_HINT}` };
  return { ok: false, error: `Could not message cloud session ${sessionId}: ${res.error || out.slice(-500) || `exit ${res.code}`}` };
}
