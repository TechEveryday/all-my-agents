import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fakeGh } from './helpers.mjs';

function watch(checks, env = {}, extra) {
  const bin = fakeGh(checks, extra);
  const r = spawnSync('bash', ['scripts/watch-pr.sh'], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, AMA_BRANCH: 'x', WATCH_INTERVAL: '1', WATCH_CHECKS_GRACE: '0', ...env } });
  return r.status;
}
const check = (conclusion) => ({ name: 'ci', status: 'COMPLETED', conclusion });

test('a check that succeeded is green', () => assert.equal(watch([check('SUCCESS'), check('SKIPPED')]), 0));
test('a commit status that succeeded is green', () => assert.equal(watch([{ context: 'ci', state: 'SUCCESS' }]), 0));
test('a failing check needs feedback', () => assert.equal(watch([check('SUCCESS'), check('FAILURE')]), 1));
test('no checks is not green', () => assert.equal(watch([]), 3));
test('only skipped checks is not green', () => assert.equal(watch([check('SKIPPED')]), 3));
test('a merged PR is done, checks or not', () => assert.equal(watch([], {}, { state: 'MERGED' }), 0));
test('no checks yet: waits for the grace period', () => {
  const t = Date.now();
  assert.equal(watch([], { WATCH_CHECKS_GRACE: '2' }), 3);
  assert.ok(Date.now() - t >= 1900);
});
