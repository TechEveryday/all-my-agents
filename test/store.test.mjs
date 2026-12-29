import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tmp, write } from './helpers.mjs';

const run = (dir, code) => spawnSync(process.execPath, ['--input-type=module', '-e', `const m = await import('./server/store.js'); ${code}`], { encoding: 'utf8', env: { ...process.env, AMA_DATA_DIR: dir } });

test('saves in one step and keeps the last good copy', () => {
  const dir = path.join(tmp, 'store');
  assert.equal(run(dir, 'm.state.otherSeq = 1; m.flush();').status, 0);
  assert.equal(run(dir, 'm.state.otherSeq = 2; m.save();').status, 0);
  const seq = (f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).otherSeq;
  assert.equal(seq('state.json'), 2);
  assert.equal(seq('state.json.bak'), 1);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['state.json', 'state.json.bak']);
});

test('an unreadable state file stops the server and is left alone', () => {
  const dir = path.join(tmp, 'broken');
  write(dir, 'state.json', '{"streams": [');
  const r = run(dir, 'm.flush();');
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Could not read/);
  assert.equal(fs.readFileSync(path.join(dir, 'state.json'), 'utf8'), '{"streams": [');
});
