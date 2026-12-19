import test from 'node:test';
import assert from 'node:assert/strict';
import { entryDateTime, entryIso, entryLabel, entryTime } from './activity.js';

test('entryLabel names agent replies by model and other entries by kind', () => {
  assert.equal(entryLabel({ kind: 'agent', model: 'claude:opus' }), 'claude:opus');
  assert.equal(entryLabel({ kind: 'agent' }), 'Agent');
  assert.equal(entryLabel({ kind: 'tool' }), 'Tool');
  assert.equal(entryLabel({ kind: 'log' }), 'Output');
  assert.equal(entryLabel({ kind: 'log-err' }), 'stderr');
  assert.equal(entryLabel({ kind: 'system' }), 'System');
  assert.equal(entryLabel({ kind: 'error' }), 'Error');
  assert.equal(entryLabel({ kind: 'user' }), 'You');
});

test('entryLabel falls back to the raw kind, then to a generic label', () => {
  assert.equal(entryLabel({ kind: 'verdict' }), 'verdict');
  assert.equal(entryLabel({}), 'Activity');
  assert.equal(entryLabel(null), 'Activity');
  // Inherited object keys are not labels.
  assert.equal(entryLabel({ kind: 'toString' }), 'toString');
});

test('entryTime formats a valid timestamp as a clock time', () => {
  const t = entryTime('2026-12-19T11:52:46.920Z');
  assert.match(t, /\d{1,2}\D\d{2}\D\d{2}/);
});

test('timestamps that are missing or invalid render as nothing', () => {
  for (const ts of [undefined, null, '', 'not a date']) {
    assert.equal(entryTime(ts), '');
    assert.equal(entryDateTime(ts), '');
    assert.equal(entryIso(ts), undefined);
  }
});

test('entryIso and entryDateTime describe the same instant', () => {
  const ts = '2026-12-19T11:52:46.920Z';
  assert.equal(entryIso(ts), ts);
  assert.match(entryDateTime(ts), /2026/);
});
