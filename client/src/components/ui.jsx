import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { ChevronIcon, XIcon } from './Icons.jsx';
import { defaultStorage, readCollapsed, writeCollapsed } from '../collapse.js';

/**
 * Collapsed state for the section `id`, remembered across reloads. Returns [collapsed, toggle, setCollapsed].
 * `id` must be stable for the component's lifetime (give a component a `key` if its id can change).
 */
export function useCollapsed(id, defaultCollapsed = false) {
  const [collapsed, setState] = useState(() => readCollapsed(defaultStorage(), id, defaultCollapsed));
  // Only an explicit change is stored, so a section nobody touched keeps following its default.
  const touched = useRef(false);
  useEffect(() => {
    if (touched.current) writeCollapsed(defaultStorage(), id, collapsed);
  }, [id, collapsed]);
  const setCollapsed = useCallback((next) => {
    touched.current = true;
    setState((c) => (typeof next === 'function' ? next(c) : Boolean(next)));
  }, []);
  const toggle = useCallback(() => setCollapsed((c) => !c), [setCollapsed]);
  return [collapsed, toggle, setCollapsed];
}

/**
 * The clickable part of a collapsible section's heading. Put it inside the heading element, around the title text only.
 * `aria-expanded` carries the state; pass `label` only when the title alone doesn't say what the toggle hides.
 */
export function CollapseToggle({ collapsed, onToggle, controls, label, children, className = '' }) {
  return (
    <button
      type="button"
      className={`collapse-toggle ${className}`}
      aria-expanded={!collapsed}
      aria-controls={controls}
      aria-label={label}
      onClick={onToggle}
    >
      <ChevronIcon className={`collapse-chevron ${collapsed ? '' : 'open'}`} width={16} height={16} />
      {children}
    </button>
  );
}

/**
 * A card with a heading that collapses its body. `meta` (counts, spinners, errors) and `actions` (switches, buttons) stay
 * visible when collapsed. The body stays mounted, only hidden, so drafts and filters inside it survive a collapse.
 * `onToggle(collapsed)` is called when the person collapses or expands it.
 */
export function Section({ id, title, meta, actions, className = 'card', defaultCollapsed = false, onToggle, children }) {
  const [collapsed, , setCollapsed] = useCollapsed(id, defaultCollapsed);
  const bodyId = `section-${useId()}`;
  const toggle = () => {
    setCollapsed(!collapsed);
    onToggle?.(!collapsed);
  };
  return (
    <section className={`${className} collapsible ${collapsed ? 'collapsed' : ''}`}>
      <div className="card-head">
        <div className="card-title">
          <h2>
            <CollapseToggle collapsed={collapsed} onToggle={toggle} controls={bodyId}>{title}</CollapseToggle>
          </h2>
          {meta}
        </div>
        {actions}
      </div>
      <div id={bodyId} className="collapsible-body" hidden={collapsed}>
        {children}
      </div>
    </section>
  );
}

export function Modal({ title, onClose, children, footer, wide }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'modal-wide' : ''}`} role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><XIcon /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  );
}

export function Tabs({ tabs, value, onChange, onRename, size }) {
  const [editing, setEditing] = useState(null);
  const [draft, setDraft] = useState('');
  const inputRef = useRef(null);
  useEffect(() => {
    inputRef.current?.select();
  }, [editing]);
  const commit = () => {
    if (draft.trim() && editing) onRename?.(editing, draft.trim());
    setEditing(null);
  };
  return (
    <div className={`tabs ${size === 'sm' ? 'tabs-sm' : ''}`} role="tablist">
      {tabs.map((t) =>
        editing === t.id ? (
          <input
            key={t.id}
            ref={inputRef}
            className="tab-rename"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit();
              if (e.key === 'Escape') setEditing(null);
            }}
            style={{ width: `${Math.max(draft.length, 4) + 2}ch` }}
          />
        ) : (
          <button
            key={t.id}
            role="tab"
            aria-selected={value === t.id}
            className={`tab ${value === t.id ? 'active' : ''}`}
            onClick={() => onChange(t.id)}
            onDoubleClick={() => {
              if (!onRename) return;
              setDraft(t.label);
              setEditing(t.id);
            }}
            title={onRename ? 'Double-click to rename' : undefined}
          >
            {t.label}
            {t.count != null && <span className="tab-count">{t.count}</span>}
          </button>
        ),
      )}
    </div>
  );
}

const STATUS_TONE = {
  Running: 'blue',
  Queued: 'gray',
  'Needs attention': 'red',
  Stopped: 'gray',
  Idle: 'gray',
  'In Code review': 'purple',
  Merged: 'green',
  Done: 'green',
  Closed: 'gray',
};

export function StatusBadge({ status, detail }) {
  return (
    <span className={`badge tone-${STATUS_TONE[status] || 'gray'}`} title={detail || status}>
      {status === 'Running' && <span className="pulse" />}
      {status}
    </span>
  );
}

export function Empty({ children }) {
  return <div className="empty">{children}</div>;
}

export function Spinner() {
  return <span className="spinner" aria-label="Loading" />;
}

export function ModelSelect({ models, value, onChange, allowEmpty, className }) {
  const groups = {};
  for (const m of models || []) (groups[m.harnessLabel] ||= []).push(m);
  const known = (models || []).some((m) => m.value === value);
  return (
    <select className={className} value={value || ''} onChange={(e) => onChange(e.target.value)}>
      {allowEmpty && <option value="">— none —</option>}
      {value && !known && <option value={value}>{value} (unavailable)</option>}
      {Object.entries(groups).map(([label, list]) => (
        <optgroup key={label} label={label}>
          {list.map((m) => (
            <option key={m.value} value={m.value}>{m.model}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
