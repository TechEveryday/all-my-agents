// Process helpers. Every long-running child (agents, scripts) is registered so
// the header's stop button can kill them all at once.
import { spawn, execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { EventEmitter } from 'node:events';
import path from 'node:path';

const running = new Map(); // child -> { streamId }
export const IS_WIN = process.platform === 'win32';

// ---- Windows: paths and commands Node can actually start ------------------------------------
/**
 * On Windows, turn a Git Bash / MSYS / Cygwin path (/c/Users/me/x, /cygdrive/c/x) into a native one
 * (C:\Users\me\x), and find the real file when the extension is missing (claude → claude.exe).
 * Elsewhere, returns the path unchanged.
 */
export function nativePath(p) {
  if (!IS_WIN || !p) return p;
  let out = String(p).trim();
  const m = out.match(/^\/(?:cygdrive\/|mnt\/)?([a-zA-Z])(\/.*)?$/);
  if (m) out = `${m[1].toUpperCase()}:${(m[2] || '\\').replace(/\//g, '\\')}`;
  if (!/[\\/]/.test(out)) return out; // a bare name: let PATH lookup handle it
  if (path.extname(out) === '' || !fs.existsSync(out)) {
    for (const ext of ['.exe', '.cmd', '.bat']) if (fs.existsSync(out + ext)) return out + ext;
  }
  return out;
}

/**
 * A command and its arguments as Windows can start them. Node refuses to start .cmd/.bat files
 * directly, so an npm shim (claude.cmd) is run as `node <the script it wraps>`.
 */
export function resolveCommand(cmd, args = []) {
  if (!IS_WIN) return { cmd, args };
  const c = nativePath(cmd);
  if (/\.(cmd|bat)$/i.test(c)) {
    try {
      const text = fs.readFileSync(c, 'utf8');
      const js = text.match(/"%(?:~)?dp0%?\\?([^"]+?\.(?:c|m)?js)"/i)?.[1];
      if (js) return { cmd: process.execPath, args: [path.join(path.dirname(c), js), ...args] };
    } catch { /* fall through */ }
    throw new Error(`${c} is a .cmd launcher that Windows won't let Node start directly. In Settings › Agent harnesses, point it at the .exe instead.`);
  }
  return { cmd: c, args };
}

/** A path as one word on a shell command line (forward slashes for Git Bash on Windows). */
export function shellPath(p) {
  const out = IS_WIN && gitBash() ? String(p).replace(/\\/g, '/') : String(p);
  return /[\s"'$`\\()&;|<>]/.test(out) ? JSON.stringify(out) : out;
}

let pathRefreshedAt = 0;
/**
 * Windows: pick up programs installed after the dashboard started (a running process keeps the PATH
 * it started with), by merging in the machine and user PATH from the registry, plus the usual
 * install folders of tools the scripts use (GitHub CLI, winget, scoop, chocolatey). At most every 30s.
 */
export function refreshWindowsPath() {
  if (!IS_WIN || Date.now() - pathRefreshedAt < 30000) return;
  pathRefreshedAt = Date.now();
  const env = process.env;
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') || 'Path';
  const have = String(env[key] || '').split(';').filter(Boolean);
  const norm = (p) => p.toLowerCase().replace(/[\\/]+$/, '');
  const seen = new Set(have.map(norm));
  const extra = [];
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "[Environment]::GetEnvironmentVariable('Path','Machine') + ';' + [Environment]::GetEnvironmentVariable('Path','User')"],
    { encoding: 'utf8', windowsHide: true, timeout: 15000 });
    extra.push(...out.trim().split(';'));
  } catch { /* keep what we have */ }
  const join = (root, ...parts) => (root ? path.join(root, ...parts) : null);
  extra.push(
    join(env.ProgramFiles, 'GitHub CLI'), join(env['ProgramFiles(x86)'], 'GitHub CLI'),
    join(env.LOCALAPPDATA, 'Programs', 'GitHub CLI'), join(env.LOCALAPPDATA, 'Microsoft', 'WinGet', 'Links'),
    join(env.USERPROFILE, 'scoop', 'shims'), join(env.ProgramData, 'chocolatey', 'bin'),
  );
  for (const raw of extra) {
    const p = raw && raw.trim().replace(/%([^%]+)%/g, (m, v) => env[v] ?? m);
    if (!p || seen.has(norm(p)) || !fs.existsSync(p)) continue;
    seen.add(norm(p));
    have.push(p);
  }
  env[key] = have.join(';');
}

let bashCache;
/** Git Bash on Windows (never WSL's System32\bash.exe), or null. */
function gitBash() {
  if (bashCache !== undefined) return bashCache;
  const env = process.env;
  const roots = [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs')].filter(Boolean);
  const candidates = roots.map((r) => path.join(r, 'Git', 'bin', 'bash.exe'));
  try {
    const git = execFileSync('where', ['git'], { encoding: 'utf8', windowsHide: true }).split(/\r?\n/).find(Boolean);
    if (git) candidates.unshift(path.join(path.dirname(git), '..', 'bin', 'bash.exe'));
  } catch { /* git not on PATH */ }
  bashCache = candidates.find((c) => fs.existsSync(c)) || null;
  return bashCache;
}

/**
 * How to run a shell command line: a login shell, so PATH additions (nvm, homebrew) are visible.
 * On Windows that's Git Bash when it's installed (scripts are bash), otherwise cmd.exe.
 */
export function shellFor(commandLine) {
  refreshWindowsPath();
  if (!IS_WIN) return { cmd: process.env.SHELL || '/bin/zsh', args: ['-lc', commandLine] };
  const bash = gitBash();
  return bash ? { cmd: bash, args: ['-lc', commandLine] } : { cmd: 'cmd.exe', args: ['/d', '/s', '/c', commandLine] };
}

export function exec(cmd, args, opts = {}) {
  let resolved;
  try {
    resolved = resolveCommand(cmd, args);
  } catch (err) {
    return Promise.resolve({ ok: false, code: 127, stdout: '', stderr: err.message, error: err });
  }
  ({ cmd, args } = resolved);
  return new Promise((resolve) => {
    execFile(cmd, args, { maxBuffer: 20 * 1024 * 1024, timeout: opts.timeout ?? 120000, windowsHide: true, ...opts }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err ? (typeof err.code === 'number' ? err.code : 1) : 0, stdout: String(stdout || ''), stderr: String(stderr || ''), error: err });
    });
  });
}

/** Run a tracked child, streaming each output line to onLine. */
export function runTracked(cmd, args, { cwd, env, streamId, onLine, input, onSpawn } = {}) {
  return new Promise((resolve) => {
    let child;
    try {
      ({ cmd, args } = resolveCommand(cmd, args));
      // Own process group on Unix, so a stop kills everything it started. On Windows a detached
      // child gets its own console window, so stay attached and kill the tree with taskkill.
      child = spawn(cmd, args, { cwd, env: { ...process.env, ...env }, detached: !IS_WIN, windowsHide: true });
    } catch (err) {
      resolve({ code: 127, killed: false, error: err.message });
      return;
    }
    running.set(child, { streamId });
    onSpawn?.(child);
    const pipe = (stream, kind) => {
      let buf = '';
      stream.on('data', (chunk) => {
        buf += chunk.toString();
        let idx;
        while ((idx = buf.indexOf('\n')) !== -1) {
          const line = buf.slice(0, idx);
          buf = buf.slice(idx + 1);
          onLine?.(line, kind);
        }
      });
      stream.on('end', () => {
        if (buf) onLine?.(buf, kind);
      });
    };
    pipe(child.stdout, 'stdout');
    pipe(child.stderr, 'stderr');
    if (input) child.stdin.end(input);
    else child.stdin.end();
    child.on('error', (err) => {
      running.delete(child);
      resolve({ code: 127, killed: false, error: err.message });
    });
    child.on('close', (code, signal) => {
      const wasKilled = running.get(child)?.killed || Boolean(signal);
      running.delete(child);
      resolve({ code: code ?? 1, killed: wasKilled });
    });
  });
}

/** Stop a tracked child and everything it started (its process group). */
export function killChild(child) {
  return kill(child);
}

function kill(child) {
  const meta = running.get(child);
  if (meta) meta.killed = true;
  if (typeof child.kill === 'function' && !(child instanceof EventEmitter)) child.kill(); // a terminal handle
  else killTree(child);
}

/** Kill a child and everything it started. */
export function killTree(child) {
  if (IS_WIN) {
    execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {});
    return;
  }
  try {
    process.kill(-child.pid, 'SIGTERM'); // whole process group
  } catch {
    try { child.kill('SIGTERM'); } catch { /* already gone */ }
  }
}

export function killStream(streamId) {
  let n = 0;
  for (const [child, meta] of running) if (meta.streamId === streamId) { kill(child); n++; }
  return n;
}

export function killAll() {
  let n = 0;
  for (const child of running.keys()) { kill(child); n++; }
  return n;
}

export function isStreamBusy(streamId) {
  for (const meta of running.values()) if (meta.streamId === streamId) return true;
  return false;
}

// ---- Pseudo-terminal: for CLI commands that refuse to run without an interactive terminal ----
let ptyModule; // undefined: not tried yet; null: unavailable
async function loadPty() {
  if (ptyModule === undefined) {
    try { ptyModule = (await import('node-pty')).default; } catch { ptyModule = null; }
  }
  return ptyModule;
}

const shQuote = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

/**
 * Run a command inside a hidden pseudo-terminal, so it sees an interactive terminal. Uses node-pty
 * (prebuilt for Windows and macOS), or `script` on Linux and macOS when node-pty is missing.
 * Raw terminal output goes to onData; onSpawn gets { pid, write(text) }. Resolves { code, killed, error }.
 */
export async function runInTerminal(cmd, args, { cwd, env, streamId, onData, onSpawn, cols = 220, rows = 50 } = {}) {
  ({ cmd, args } = resolveCommand(cmd, args));
  const fullEnv = { ...process.env, ...env, TERM: process.env.TERM || 'xterm-256color' };
  for (const k of Object.keys(fullEnv)) if (fullEnv[k] === undefined) delete fullEnv[k];
  const pty = await loadPty();
  if (pty) {
    return new Promise((resolve) => {
      let p;
      try {
        p = pty.spawn(cmd, args, { name: 'xterm-256color', cols, rows, cwd, env: fullEnv });
      } catch (err) {
        resolve({ code: 127, killed: false, error: err.message });
        return;
      }
      const handle = { pid: p.pid, write: (t) => p.write(t), kill: () => { killTree({ pid: p.pid, kill: () => {} }); try { p.kill(); } catch { /* gone */ } } };
      running.set(handle, { streamId });
      onSpawn?.(handle);
      p.onData((d) => onData?.(d));
      p.onExit(({ exitCode }) => {
        const killed = Boolean(running.get(handle)?.killed);
        running.delete(handle);
        resolve({ code: exitCode ?? 1, killed });
      });
    });
  }
  if (IS_WIN) {
    return { code: 127, killed: false, error: 'This step needs a terminal emulator library (node-pty) that is not installed. Run `npm install` in the all-my-agents folder, then restart the dashboard.' };
  }
  // `script` gives the command a real terminal; its own stdout is a pipe we can read.
  const line = [cmd, ...args].map(shQuote).join(' ');
  const scriptArgs = process.platform === 'darwin' ? ['-q', '/dev/null', cmd, ...args] : ['-qfec', line, '/dev/null'];
  return new Promise((resolve) => {
    let child;
    try {
      child = spawn('script', scriptArgs, { cwd, env: { ...fullEnv, COLUMNS: String(cols), LINES: String(rows) }, detached: true });
    } catch (err) {
      resolve({ code: 127, killed: false, error: err.message });
      return;
    }
    const handle = { pid: child.pid, write: (t) => child.stdin.write(t), kill: () => killTree(child) };
    running.set(handle, { streamId });
    onSpawn?.(handle);
    child.stdout.on('data', (d) => onData?.(d.toString()));
    child.stderr.on('data', (d) => onData?.(d.toString()));
    child.on('error', (err) => {
      running.delete(handle);
      resolve({ code: 127, killed: false, error: err.message });
    });
    child.on('close', (code, signal) => {
      const killed = Boolean(running.get(handle)?.killed) || Boolean(signal);
      running.delete(handle);
      resolve({ code: code ?? 1, killed });
    });
  });
}
