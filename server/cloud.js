// Claude Code cloud sessions, driven through the `claude` CLI:
//   claude --cloud "<task>"                  creates a session from the cwd's GitHub remote at its current branch
//   claude -p --cloud <session-id> (stdin)   queues a follow-up message into that session
// Older CLIs call the flag `--remote` (now a deprecated alias of `--cloud`), so the flag is picked
// from what the installed CLI accepts.
// The CLI needs a claude.ai login (`claude auth login`). Nothing here waits on or
// polls a session: completion is detected from the branch with git (see cloudflow.js).
import { runTracked, killChild, exec } from './proc.js';
import { binFor, parseModel } from './harness.js';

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

/**
 * Create a cloud session for the repo checked out at `cwd` (its branch must be
 * pushed). Resolves { ok, sessionId, url, error }.
 */
export async function createCloudSession({ cwd, prompt, title, modelValue, effort, streamId, onLine }) {
  const bin = binFor('claude');
  const { model } = parseModel(modelValue || 'claude:opus');
  const attempt = async (flag, withOptions) => {
    const args = [flag, prompt];
    if (withOptions && title) args.push('--name', title.slice(0, 80));
    if (withOptions && model) args.push('--model', model);
    if (withOptions && effort) args.push('--effort', effort);
    const lines = [];
    let found = null;
    let child = null;
    // The CLI prints the session link and returns; if it ever stays attached, stop it once we have the link.
    const timer = setTimeout(() => child && killChild(child), 3 * 60 * 1000);
    const res = await runTracked(bin, args, {
      cwd,
      streamId,
      env: { FORCE_COLOR: '0', NO_COLOR: '1' },
      onSpawn: (c) => { child = c; },
      onLine: (line) => {
        if (!line.trim()) return;
        lines.push(line);
        onLine?.(line.replace(ANSI, '').slice(0, 2000));
        if (!found) {
          found = parseSession(line);
          if (found) setTimeout(() => child && killChild(child), 3000);
        }
      },
    });
    clearTimeout(timer);
    found ||= parseSession(lines.join('\n'));
    return { found, res, output: lines.join('\n') };
  };

  let r;
  for (const flag of await flagOrder(bin)) {
    r = await attempt(flag, true);
    let bad = !r.found && rejected(r.output);
    // An older CLI may not know --name, --model or --effort: retry without them.
    if (bad && !FLAGS.includes(bad)) {
      r = await attempt(flag, false);
      bad = !r.found && rejected(r.output);
    }
    if (bad && FLAGS.includes(bad)) continue; // this CLI calls the flag something else
    if (r.found || !bad) flagByBin.set(bin, flag);
    break;
  }
  if (r.found) return { ok: true, ...r.found };
  if (FLAGS.includes(rejected(r.output))) return { ok: false, error: `Could not create a cloud session: ${UPDATE_HINT}` };
  const why = r.res.error || r.output.replace(ANSI, '').trim().split('\n').slice(-5).join('\n') || `exit ${r.res.code}`;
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
