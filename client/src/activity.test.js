import test from 'node:test';
import assert from 'node:assert/strict';
import { entryDateTime, entryIso, entryLabel, entryTime } from './activity.js';

// Pin the locale and zone so the expected strings hold on any machine.
const US_UTC = { locale: 'en-US', timeZone: 'UTC' };
const TS = '2026-12-19T11:52:46.920Z';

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
  assert.equal(entryLabel({ kind: '__proto__' }), '__proto__');
});

test('entryTime formats the clock time in the given zone', () => {
  assert.equal(entryTime(TS, US_UTC), '11:52:46 AM');
  assert.equal(entryTime(TS, { locale: 'en-US', timeZone: 'America/Los_Angeles' }), '03:52:46 AM');
  assert.equal(entryTime(TS, { locale: 'en-GB', timeZone: 'UTC' }), '11:52:46');
});

test('entryTime uses the viewer locale by default', () => {
  assert.notEqual(entryTime(TS), '');
});

test('timestamps can be epoch milliseconds or Date objects', () => {
  const ms = Date.parse(TS);
  assert.equal(entryTime(ms, US_UTC), '11:52:46 AM');
  assert.equal(entryTime(new Date(ms), US_UTC), '11:52:46 AM');
  assert.equal(entryIso(ms), TS);
});

test('entryDateTime gives the full date and time for the tooltip', () => {
  assert.equal(entryDateTime(TS, US_UTC), 'Dec 19, 2026, 11:52:46 AM');
});

test('entryIso returns the instant as an ISO string', () => {
  assert.equal(entryIso(TS), TS);
  assert.equal(entryIso('2026-12-19T12:52:46.920+01:00'), TS);
});

test('timestamps that are missing or invalid render as nothing', () => {
  for (const ts of [undefined, null, '', 'not a date', NaN]) {
    assert.equal(entryTime(ts), '');
    assert.equal(entryDateTime(ts), '');
    assert.equal(entryIso(ts), undefined);
  }
});
