// Tests for editing Other tasks in the To Do queue. Run with `npm test`.
import { test, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Keep state out of the real ./data before the store loads.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ama-todos-test-'));
process.env.AMA_DATA_DIR = dataDir;

const { state } = await import('./store.js');
const { bus } = await import('./events.js');
const { addOther, updateOther, listTodos } = await import('./todos.js');

beforeEach(() => {
  state.otherTodos = [];
  state.streams = [];
  state.sources = [];
});

after(async () => {
  await new Promise((r) => setTimeout(r, 300)); // let the debounced save() land before cleaning up
  fs.rmSync(dataDir, { recursive: true, force: true });
});

test('updates summary, notes and repository', () => {
  const t = addOther({ summary: 'Old', description: 'old notes', repo: 'web-app' });
  const out = updateOther(t.id, { summary: '  New summary  ', description: 'new notes', repo: 'api' });
  assert.equal(out.summary, 'New summary');
  assert.equal(out.description, 'new notes');
  assert.equal(out.repo, 'api');
  assert.ok(out.updatedAt);
  assert.equal(state.otherTodos[0].summary, 'New summary');
});

test('leaves fields that are not sent unchanged', () => {
  const t = addOther({ summary: 'Keep me', description: 'notes', repo: 'web-app' });
  updateOther(t.id, { description: '' });
  assert.equal(t.summary, 'Keep me');
  assert.equal(t.description, '');
  assert.equal(t.repo, 'web-app');
});

test('ignores fields that are not editable', () => {
  const t = addOther({ summary: 'Task' });
  const { id, key, createdAt } = t;
  updateOther(t.id, { id: 'other:evil', key: 'OTHER-999', createdAt: 'x', done: true, summary: 'Renamed' });
  assert.equal(t.id, id);
  assert.equal(t.key, key);
  assert.equal(t.createdAt, createdAt);
  assert.equal(t.done, undefined);
  assert.equal(t.summary, 'Renamed');
});

test('rejects an empty summary', () => {
  const t = addOther({ summary: 'Task' });
  assert.throws(() => updateOther(t.id, { summary: '   ' }), (err) => err.status === 400);
  assert.equal(t.summary, 'Task');
});

test('rejects non-text values', () => {
  const t = addOther({ summary: 'Task' });
  assert.throws(() => updateOther(t.id, { description: { $set: 1 } }), (err) => err.status === 400);
  assert.throws(() => updateOther(t.id, { repo: 42 }), (err) => err.status === 400);
  assert.throws(() => updateOther(t.id, { summary: null }), (err) => err.status === 400);
  assert.equal(t.description, '');
  assert.equal(t.repo, '');
});

test('404s for an unknown task', () => {
  assert.throws(() => updateOther('other:missing', { summary: 'x' }), (err) => err.status === 404);
});

test('refuses to edit a claimed or finished task', () => {
  const claimed = addOther({ summary: 'Claimed' });
  state.streams.push({ id: 's1', ticket: { id: claimed.id } });
  assert.throws(() => updateOther(claimed.id, { summary: 'x' }), (err) => err.status === 409);
  assert.equal(claimed.summary, 'Claimed');

  const done = addOther({ summary: 'Done' });
  done.done = true;
  assert.throws(() => updateOther(done.id, { summary: 'x' }), (err) => err.status === 409);
});

test('emits todos-changed and the queue shows the edit', async () => {
  const t = addOther({ summary: 'Before' });
  let emitted = 0;
  const onChange = () => emitted++;
  bus.on('todos-changed', onChange);
  try {
    updateOther(t.id, { summary: 'After' });
  } finally {
    bus.off('todos-changed', onChange);
  }
  assert.equal(emitted, 1);
  const { items } = await listTodos();
  assert.equal(items.find((i) => i.id === t.id).summary, 'After');
});
