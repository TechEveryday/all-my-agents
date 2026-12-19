import { test } from 'node:test';
import assert from 'node:assert/strict';
import { collapseKey, defaultStorage, readCollapsed, writeCollapsed } from './collapse.js';

function memoryStorage() {
  const data = new Map();
  return {
    data,
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
}

const throwing = {
  getItem() { throw new Error('SecurityError'); },
  setItem() { throw new Error('QuotaExceededError'); },
};

test('keys are namespaced per section id', () => {
  assert.equal(collapseKey('work.todo'), 'ama-collapsed:work.todo');
  assert.notEqual(collapseKey('a'), collapseKey('b'));
});

test('falls back to the default when nothing is stored', () => {
  const s = memoryStorage();
  assert.equal(readCollapsed(s, 'work.todo'), false);
  assert.equal(readCollapsed(s, 'work.todo', true), true);
});

test('round-trips collapsed and expanded', () => {
  const s = memoryStorage();
  writeCollapsed(s, 'work.todo', true);
  assert.equal(readCollapsed(s, 'work.todo'), true);
  writeCollapsed(s, 'work.todo', false);
  assert.equal(readCollapsed(s, 'work.todo'), false);
});

test('an explicit expand overrides a collapsed default', () => {
  const s = memoryStorage();
  writeCollapsed(s, 'workflow.notes', false);
  assert.equal(readCollapsed(s, 'workflow.notes', true), false);
});

test('sections are independent', () => {
  const s = memoryStorage();
  writeCollapsed(s, 'autopilot.lane.bugs', true);
  assert.equal(readCollapsed(s, 'autopilot.lane.bugs'), true);
  assert.equal(readCollapsed(s, 'autopilot.lane.features'), false);
});

test('unknown stored values fall back to the default', () => {
  const s = memoryStorage();
  s.setItem(collapseKey('x'), 'garbage');
  assert.equal(readCollapsed(s, 'x'), false);
  assert.equal(readCollapsed(s, 'x', true), true);
});

test('missing or failing storage never throws', () => {
  assert.equal(readCollapsed(null, 'x', true), true);
  assert.equal(readCollapsed(undefined, 'x'), false);
  assert.equal(readCollapsed(throwing, 'x', true), true);
  assert.doesNotThrow(() => writeCollapsed(null, 'x', true));
  assert.doesNotThrow(() => writeCollapsed(throwing, 'x', true));
});

test('defaultStorage is null outside a browser', () => {
  assert.equal(defaultStorage(), null);
});
