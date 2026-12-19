// Remembers which sections are collapsed, one localStorage key per section id.
// Plain JS (no JSX) so it can be unit tested with `node --test`.

const PREFIX = 'ama-collapsed:';

export const collapseKey = (id) => `${PREFIX}${id}`;

/** The browser's localStorage, or null when it is unavailable (private mode, blocked site data, no window). */
export function defaultStorage() {
  try {
    return typeof window !== 'undefined' && window.localStorage ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Whether the section `id` was left collapsed. Falls back to `fallback` when nothing is stored or storage fails. */
export function readCollapsed(storage, id, fallback = false) {
  try {
    const v = storage?.getItem(collapseKey(id));
    if (v === '1') return true;
    if (v === '0') return false;
    return fallback;
  } catch {
    return fallback;
  }
}

/** Stores the section's state. Storage errors are ignored: collapsing still works, it just isn't remembered. */
export function writeCollapsed(storage, id, collapsed) {
  try {
    storage?.setItem(collapseKey(id), collapsed ? '1' : '0');
  } catch {
    /* storage unavailable */
  }
}
