// Claude Code cloud sessions, driven through the `claude` CLI:
//   claude --cloud "<task>"                  creates a session from the cwd's GitHub remote at its current branch
//   claude -p --cloud <session-id> (stdin)   queues a follow-up message into that session
// The CLI needs a claude.ai login (`claude auth login`). Nothing here waits on or
// polls a session: completion is detected from the branch with git (see cloudflow.js).
import { runTracked, killChild } from './proc.js';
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

/**
 * Create a cloud session for the repo checked out at `cwd` (its branch must be
 * pushed). Resolves { ok, sessionId, url, error }.
 */
export async function createCloudSession({ cwd, prompt, title, modelValue, effort, streamId, onLine }) {
  const { model } = parseModel(modelValue || 'claude:opus');
  const attempt = async (withOptions) => {
    const args = ['--cloud', prompt];
    if (title) args.push('--name', title.slice(0, 80));
    if (withOptions && model) args.push('--model', model);
    if (withOptions && effort) args.push('--effort', effort);
    const lines = [];
    let found = null;
    let child = null;
    // The CLI prints the session link and returns; if it ever stays attached, stop it once we have the link.
    const timer = setTimeout(() => child && killChild(child), 3 * 60 * 1000);
    const res = await runTracked(binFor('claude'), args, {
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

  let r = await attempt(true);
  if (!r.found && r.res.code !== 0 && /unknown option|--model|--effort/i.test(r.output)) r = await attempt(false);
  if (r.found) return { ok: true, ...r.found };
  const why = r.res.error || r.output.replace(ANSI, '').trim().split('\n').slice(-5).join('\n') || `exit ${r.res.code}`;
  return { ok: false, error: `Could not create a cloud session: ${why}` };
}

/** Queue a follow-up message into an existing cloud session. Resolves { ok, url, error }. */
export async function messageCloudSession({ sessionId, text, cwd, streamId }) {
  const lines = [];
  const res = await runTracked(binFor('claude'), ['-p', '--cloud', sessionId, '--output-format', 'json'], {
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
  return { ok: false, error: `Could not message cloud session ${sessionId}: ${res.error || out.slice(-500) || `exit ${res.code}`}` };
}
