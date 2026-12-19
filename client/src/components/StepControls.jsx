// Controls shared by the Workflow tab's table and visual views.
import { ModelSelect } from './ui.jsx';

export function RunsSelect({ value, onChange, scriptOnly = false }) {
  if (scriptOnly) {
    return (
      <select value="script" disabled title="Polling always runs as a script, never as an agent">
        <option value="script">Script</option>
      </select>
    );
  }
  return (
    <select value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="skill">Skill</option>
      <option value="script">Script</option>
    </select>
  );
}

export function SkillOrScript({ item, skills, onChange, defaultLabel = 'Default (built-in prompt)' }) {
  if (item.runs === 'script') {
    return (
      <input
        className="mono"
        list="script-list"
        value={item.script || ''}
        placeholder="scripts/my-step.sh or npm test"
        onChange={(e) => onChange({ script: e.target.value })}
      />
    );
  }
  const known = skills.some((s) => s.name === item.skill);
  return (
    <select value={item.skill || ''} onChange={(e) => onChange({ skill: e.target.value })}>
      <option value="">{defaultLabel}</option>
      {item.skill && !known && <option value={item.skill}>{item.skill} (not enabled)</option>}
      {groupBySource(skills).map(([source, list]) => (
        <optgroup key={source} label={source}>
          {list.map((s) => (
            <option key={s.name} value={s.name} title={s.description}>{s.name}</option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

function groupBySource(skills) {
  const g = {};
  for (const s of skills) (g[s.source] ||= []).push(s);
  return Object.entries(g);
}

/** Efforts the chosen model's harness supports. */
export function effortsFor(models, value) {
  return models.find((m) => m.value === value)?.efforts ?? ['low', 'medium', 'high', 'xhigh', 'max'];
}

/** Model (+ second reviewer) picker for one step; a dash when the step is a script. */
export function StepModel({ step: s, models, onChange }) {
  if (s.runs === 'script' && s.script) return <span className="muted small">—</span>;
  return (
    <div className="stack-xs">
      <ModelSelect models={models} value={s.model} onChange={(model) => onChange({ model })} />
      {s.id === 'review' && (
        <>
          <ModelSelect models={models} value={s.model2} allowEmpty onChange={(model2) => onChange({ model2 })} />
          <span className="muted xsmall">Second reviewer runs in parallel</span>
        </>
      )}
    </div>
  );
}

export function StepEffort({ step: s, models, onChange }) {
  if (s.runs === 'script' && s.script) return <span className="muted small">—</span>;
  const efforts = effortsFor(models, s.model);
  if (!efforts.length) return <span className="muted small" title="This harness doesn't expose an effort setting">n/a</span>;
  return (
    <select value={s.effort} onChange={(e) => onChange({ effort: e.target.value })}>
      {efforts.map((x) => <option key={x} value={x}>{x}</option>)}
    </select>
  );
}
