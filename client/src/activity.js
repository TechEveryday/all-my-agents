// Pure helpers for rendering Agent Activity entries (no React, so node --test can load them).

const LABELS = {
  agent: 'Agent',
  tool: 'Tool',
  log: 'Output',
  'log-err': 'stderr',
  system: 'System',
  error: 'Error',
  user: 'You',
};

/** Header label for an entry's box: the model for agent replies, otherwise a name for its kind. */
export function entryLabel(e) {
  if (e?.kind === 'agent' && e.model) return e.model;
  const kind = e?.kind;
  if (kind && Object.prototype.hasOwnProperty.call(LABELS, kind)) return LABELS[kind];
  return kind ? String(kind) : 'Activity';
}

function toDate(ts) {
  if (ts === undefined || ts === null || ts === '') return null;
  const d = new Date(ts);
  return Number.isNaN(d.getTime()) ? null : d;
}

// `locale` and `timeZone` default to the viewer's; tests pin them so results do not depend on the machine.

/** Local clock time (HH:MM:SS) for an entry, or '' when its timestamp is missing or invalid. */
export function entryTime(ts, { locale = [], timeZone } = {}) {
  const d = toDate(ts);
  return d ? d.toLocaleTimeString(locale, { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone }) : '';
}

/** Full local date and time, for the timestamp's tooltip. */
export function entryDateTime(ts, { locale = [], timeZone } = {}) {
  const d = toDate(ts);
  return d ? d.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'medium', timeZone }) : '';
}

/** ISO string for <time dateTime>, or undefined so React leaves the attribute off. */
export function entryIso(ts) {
  const d = toDate(ts);
  return d ? d.toISOString() : undefined;
}
