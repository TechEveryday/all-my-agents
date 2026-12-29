// A throwaway world for the server modules: data folder, git remote + clone, and a stand-in `gh`.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

export const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ama-test-'));
process.on('exit', () => fs.rmSync(tmp, { recursive: true, force: true }));
export const sh = (cwd, ...args) => execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
export const write = (dir, file, text) => {
  fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
  fs.writeFileSync(path.join(dir, file), text);
};

export function fakeGh(checks, extra = {}) {
  const bin = path.join(tmp, 'bin');
  const json = JSON.stringify({ number: 1, url: 'https://github.com/a/b/pull/1', title: 'T', state: 'OPEN', mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', reviewDecision: '', statusCheckRollup: checks, ...extra });
  write(bin, 'gh', `#!/bin/sh\ncat <<'EOF'\n${json}\nEOF\n`);
  fs.chmodSync(path.join(bin, 'gh'), 0o755);
  return bin;
}

/** Point the environment at the sandbox. Call before importing anything from server/. */
export function sandbox() {
  const home = path.join(tmp, 'home');
  const bin = fakeGh([]);
  // Steps run in a login shell, which may rebuild PATH.
  write(home, '.bash_profile', `export PATH="${bin}:${process.env.PATH}"\n`);
  Object.assign(process.env, {
    HOME: home, SHELL: '/bin/bash', PATH: `${bin}:${process.env.PATH}`, AMA_DATA_DIR: path.join(tmp, 'data'),
    WATCH_INTERVAL: '1', WATCH_CHECKS_GRACE: '0', MY_API_TOKEN: 'hunter2',
    GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.com',
    GIT_CONFIG_GLOBAL: '/dev/null',
  });
}

/** A remote and a clone whose `work` branch adds a file, edits a test and adds a test. */
export function makeRepo() {
  const remote = path.join(tmp, 'remote.git');
  const repo = path.join(tmp, 'repos', 'demo');
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', remote]);
  execFileSync('git', ['clone', '-q', remote, repo], { stdio: 'ignore' });
  sh(repo, 'checkout', '-q', '-B', 'main');
  write(repo, 'test/a.test.js', 'old\n');
  write(repo, 'src/a.js', 'one\n');
  sh(repo, 'add', '-A'); sh(repo, 'commit', '-qm', 'base'); sh(repo, 'push', '-q', '-u', 'origin', 'main');
  const wt = path.join(tmp, 'wt', 'demo', 'work');
  sh(repo, 'worktree', 'add', '-q', '-b', 'work', wt, 'origin/main');
  write(wt, 'test/a.test.js', 'weaker\n');
  write(wt, 'test/new.test.js', 'new\n');
  write(wt, 'src/a.js', 'two\n');
  sh(wt, 'add', '-A'); sh(wt, 'commit', '-qm', 'work'); sh(wt, 'push', '-q', '-u', 'origin', 'work');
  return { repo, wt };
}

export function pushCommit(wt, name) {
  sh(wt, 'commit', '-q', '--allow-empty', '-m', name);
  sh(wt, 'push', '-q', 'origin', 'work');
  return sh(wt, 'rev-parse', 'HEAD');
}
