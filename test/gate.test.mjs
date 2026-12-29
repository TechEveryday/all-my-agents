import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { sandbox, makeRepo, pushCommit, fakeGh, sh, write, tmp } from './helpers.mjs';

sandbox();
const { repo, wt } = makeRepo();
const { state, getStream } = await import('../server/store.js');
const { runGate, acceptGate, updateGate, gateIsStale, globToRegExp, gateProcess, addGateFeedback } = await import('../server/gate.js');
const { runWorkflow, recheck, stopStream } = await import('../server/workflow.js');
state.settings.worktreesRoot = path.join(tmp, 'wt');
const step = (id) => state.workflow.steps.find((s) => s.id === id);
const watchIdx = state.workflow.steps.findIndex((s) => s.id === 'watch-pr');
const GREEN = [{ name: 'ci', status: 'COMPLETED', conclusion: 'SUCCESS' }];

let s;
beforeEach(() => {
  s = {
    id: 'stream-1234', ticket: { key: 'T-1', summary: 'x', type: 'other', id: 'o' }, repoName: 'demo', repoPath: repo, worktreePath: wt,
    branch: 'work', base: 'main', pr: { number: 1, url: 'https://github.com/a/b/pull/1' }, stepIndex: watchIdx, status: 'Queued',
  };
  state.streams = [s];
  state.gates = {};
  step('pr-feedback').skip = true; // no agents in tests
  step('watch-pr').skip = false;
  fakeGh(GREEN);
});
const noLeftovers = () => assert.ok(!fs.readdirSync(path.join(tmp, 'wt', 'demo')).some((d) => d.startsWith('_gate')));

test('globs', () => {
  const m = (g, f) => globToRegExp(g).test(f);
  assert.ok(m('**/test/**', 'test/a.js') && m('**/test/**', 'x/y/test/b/c.js') && !m('**/test/**', 'latest/a.js'));
  assert.ok(m('**/*.test.*', 'a.test.js') && !m('**/*.test.*', 'atest.js'));
  assert.ok(m('src/*.js', 'src/a.js') && !m('src/*.js', 'src/b/a.js'));
});

test('green PR reaches review, with edited (not added) tests flagged', async () => {
  await runWorkflow(s.id);
  assert.equal(s.status, 'In Code review');
  assert.deepEqual(s.gate.protectedFiles, ['test/a.test.js']);
  assert.equal(s.gate.sha, sh(wt, 'rev-parse', 'HEAD'));
});

for (const runtime of ['local', 'cloud']) {
  test(`no CI holds the PR for a person (${runtime})`, async () => {
    fakeGh([]);
    Object.assign(s, { runtime, cloud: { phase: 'watch' } });
    await runWorkflow(s.id);
    assert.equal(s.status, 'Needs attention');
    assert.match(s.statusDetail, /No CI/);
    assert.equal(s.gate.needsYou, true);
  });
}

test('no CI is fine when the gate command passes', async () => {
  fakeGh([]);
  updateGate('demo', { command: 'grep -q two src/a.js' });
  await runWorkflow(s.id);
  assert.equal(s.status, 'In Code review');
  assert.match(s.statusDetail, /No CI, gate command passed/);
  noLeftovers();
});

test('a failing gate command never reaches review, even with green CI', async () => {
  updateGate('demo', { command: 'echo boom; exit 4' });
  await runWorkflow(s.id);
  assert.equal(s.status, 'Needs attention');
  assert.match(s.statusDetail, /exit 4/);
  const file = path.join(tmp, 'FEEDBACK.md');
  write(tmp, 'FEEDBACK.md', '# Feedback for PR');
  addGateFeedback(s, file);
  assert.match(fs.readFileSync(file, 'utf8'), /Gate command failed[\s\S]*boom[\s\S]*# Feedback for PR/);
  noLeftovers();
});

test('a PR merged while watching raises no alarm, even with its branch gone', async () => {
  fakeGh([], { state: 'MERGED' });
  s.branch = 'deleted';
  await runWorkflow(s.id);
  assert.equal(s.status, 'In Code review');
});

test('skipping Watch PR does not skip the gate', async () => {
  step('watch-pr').skip = true;
  updateGate('demo', { command: 'false' });
  await runWorkflow(s.id);
  assert.equal(s.status, 'Needs attention');
  updateGate('demo', { command: '' });
  await runWorkflow(s.id);
  assert.match(s.statusDetail, /^CI not watched/);
});

test('the command runs on the pushed commit, without credentials', async () => {
  write(wt, 'unpushed.txt', 'x');
  updateGate('demo', { command: 'test ! -e unpushed.txt && test -z "$MY_API_TOKEN" && test "$CI" = true' });
  assert.equal(await runGate(s.id), 'review');
  fs.rmSync(path.join(wt, 'unpushed.txt'));
});

test('accepting is tied to the commit', async () => {
  fakeGh([]);
  await runWorkflow(s.id);
  await acceptGate(s.id);
  await runWorkflow(s.id); // same commit: your answer stands
  assert.equal(s.status, 'In Code review');
  assert.equal(s.gate.accepted, true);

  const head = pushCommit(wt, 'more');
  assert.ok(gateIsStale(s, head));
  await recheck(s.id);
  assert.equal(s.status, 'Needs attention');
  assert.equal(s.gate.accepted, false);

  pushCommit(wt, 'and more');
  await assert.rejects(acceptGate(s.id), /new commits/);
});

test('stopping the stream stops the gate command', async () => {
  updateGate('demo', { command: 'sleep 30' });
  const done = runWorkflow(s.id);
  const gateDir = path.join(tmp, 'wt', 'demo', '_gate-stream-1');
  for (let i = 0; i < 100 && !fs.existsSync(gateDir); i++) await new Promise((r) => setTimeout(r, 50));
  await new Promise((r) => setTimeout(r, 300));
  stopStream(s.id);
  await done;
  assert.equal(getStream(s.id).status, 'Stopped');
  noLeftovers();
});

test('an image runs the command in a container that only sees the checkout', () => {
  const p = gateProcess({ command: 'npm test', image: 'node:22' }, '/x');
  assert.equal(p.cmd, 'docker');
  assert.deepEqual(p.args.filter((a, i) => p.args[i - 1] === '-v'), ['/x:/work']);
  assert.deepEqual(p.args.slice(-4), ['node:22', 'sh', '-c', 'npm test']);
  assert.throws(() => updateGate('demo', { image: '--privileged' }), /image name/);
});
