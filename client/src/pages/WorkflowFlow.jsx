// Visual view of the Workflow: a left-to-right flow diagram. Click a step to
// configure it in the panel underneath; toggle a step on or off right on its card.
import { useState } from 'react';
import { RunsSelect, SkillOrScript, StepModel, StepEffort } from '../components/StepControls.jsx';
import { Field } from '../components/ui.jsx';

const AGENT_STEPS = ['plan', 'implement', 'review', 'fix', 'validate'];

/** What a step runs, for the badge on its card. */
function runsLabel(s) {
  if (s.runs === 'script') return { kind: 'script', text: s.script || 'no script set' };
  if (s.skill) return { kind: 'skill', text: `/${s.skill}` };
  return { kind: 'prompt', text: 'built-in prompt' };
}

function modelLabel(models, value) {
  const m = models.find((x) => x.value === value);
  return m ? `${m.harnessLabel.replace(' Agent', '').replace('Claude Code', 'Claude')} · ${m.model}` : value || '—';
}

function Arrow({ label, dashed, vertical, up }) {
  return (
    <div className={`flow-arrow ${vertical ? 'vertical' : ''} ${up ? 'up' : ''} ${dashed ? 'dashed' : ''}`}>
      <span className="flow-arrow-line" />
      {label && <span className="flow-arrow-label">{label}</span>}
    </div>
  );
}

function Terminal({ children, tone }) {
  return <div className={`flow-terminal tone-${tone}`}>{children}</div>;
}

function StepNode({ step: s, index, models, selected, onSelect, onToggle, prefetch, inCloud }) {
  const runs = runsLabel(s);
  const isScript = s.runs === 'script';
  const reviewers = s.id === 'review' ? [s.model, s.model2].filter(Boolean) : null;
  return (
    <div
      className={`flow-node ${selected ? 'selected' : ''} ${s.skip ? 'skipped' : ''} kind-${runs.kind}`}
      role="button"
      tabIndex={0}
      onClick={onSelect}
      onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), onSelect())}
      aria-pressed={selected}
      aria-label={`${s.title}: ${s.skip ? 'skipped' : runs.text}. Click to configure.`}
    >
      <div className="flow-node-head">
        <span className="flow-num">{index + 1}</span>
        <span className="flow-title">{s.title}</span>
        <label className="flow-toggle" title={s.skip ? `Turn ${s.title} on` : `Skip ${s.title}`} onClick={(e) => e.stopPropagation()}>
          <input type="checkbox" checked={!s.skip} onChange={(e) => onToggle(!e.target.checked)} aria-label={`Run ${s.title}`} />
        </label>
      </div>
      <div className="flow-badges">
        <span className={`flow-kind kind-${runs.kind}`}>{runs.kind === 'prompt' ? 'agent' : runs.kind}</span>
        <span className="flow-runs mono" title={runs.text}>{runs.text}</span>
      </div>
      {!isScript && (
        reviewers && reviewers.length > 1 ? (
          <div className="flow-parallel" title="Reviewers run in parallel, each with fresh context">
            {reviewers.map((m) => <span key={m} className="flow-model">{modelLabel(models, m)}</span>)}
            <span className="muted xsmall">∥ in parallel</span>
          </div>
        ) : (
          <div className="flow-meta">
            {inCloud && s.id === 'review' ? <span className="flow-model">subagent reviewers</span> : <span className="flow-model">{modelLabel(models, s.model)}</span>}
            {s.effort && <span className="flow-effort">{s.effort}</span>}
          </div>
        )
      )}
      {prefetch && !isScript && (
        <div className="flow-prefetch" title="A script collects this step's input first, so the agent doesn't fetch it">
          ⤷ <code>{prefetch.replace('scripts/', '')}</code> runs first
        </div>
      )}
      {s.scriptOnly && <div className="muted xsmall flow-note">🔒 always a script</div>}
      {s.skip && <div className="flow-skipped-tag">skipped</div>}
    </div>
  );
}

function Editor({ selected, draft, skills, models, updateStep, updateCommit, runtime }) {
  if (!selected) return <div className="flow-editor empty">Click a step to configure it.</div>;
  if (selected === 'commit') {
    const c = draft.commit;
    return (
      <div className="flow-editor">
        <div className="flow-editor-head">
          <h3>Commit</h3>
          <span className="muted small">Not a step: how every committing step (Implement, Fix findings, Validation, Resolve PR Feedback) commits.</span>
        </div>
        <div className="flow-editor-grid">
          <Field label="Runs"><RunsSelect value={c.runs} onChange={(runs) => updateCommit({ runs })} /></Field>
          <Field label={c.runs === 'script' ? 'Script' : 'Skill'}>
            <SkillOrScript item={c} skills={skills} defaultLabel="Default (agent writes a conventional commit)" onChange={updateCommit} />
          </Field>
        </div>
      </div>
    );
  }
  const s = draft.steps.find((x) => x.id === selected);
  if (!s) return null;
  const patch = (p) => updateStep(s.id, p);
  const cloudNote = runtime !== 'local' && AGENT_STEPS.includes(s.id)
    ? 'Runs inside the cloud session: the chief of staff follows this step\'s skill or script, and its model and effort set the session\'s.'
    : runtime !== 'local' && ['create-pr', 'watch-pr'].includes(s.id) ? 'Runs here as a script, even with cloud sessions.' : null;
  return (
    <div className="flow-editor">
      <div className="flow-editor-head">
        <h3>{s.title}</h3>
        <span className="muted small">{s.description}</span>
      </div>
      <div className="flow-editor-grid">
        <Field label="Runs" hint={s.scriptOnly ? 'Polling always runs as a script, never as an agent' : undefined}>
          <RunsSelect value={s.runs} scriptOnly={s.scriptOnly} onChange={(runs) => patch({ runs })} />
        </Field>
        <Field label={s.runs === 'script' ? 'Script' : 'Skill'}>
          <SkillOrScript item={s} skills={skills} onChange={patch} />
        </Field>
        <Field label={s.id === 'review' ? 'Reviewers' : 'Model'}><StepModel step={s} models={models} onChange={patch} /></Field>
        <Field label="Effort"><StepEffort step={s} models={models} onChange={patch} /></Field>
        <label className="check inline flow-editor-skip">
          <input type="checkbox" checked={s.skip} onChange={(e) => patch({ skip: e.target.checked })} /> Skip this step
        </label>
      </div>
      {(draft.prefetch?.[s.id] && s.runs !== 'script') || cloudNote ? (
        <ul className="notes flow-editor-notes">
          {draft.prefetch?.[s.id] && s.runs !== 'script' && <li>Before the agent runs, <code>{draft.prefetch[s.id]}</code> collects its input.</li>}
          {cloudNote && <li>{cloudNote}</li>}
        </ul>
      ) : null}
    </div>
  );
}

export default function WorkflowFlow({ draft, skills, models, updateStep, updateCommit, runtime, chiefOfStaff }) {
  const [selected, setSelected] = useState(null);
  const byId = Object.fromEntries(draft.steps.map((s) => [s.id, s]));
  const index = Object.fromEntries(draft.steps.map((s, i) => [s.id, i]));
  const cloud = runtime !== 'local';
  const select = (id) => setSelected((cur) => (cur === id ? null : id));

  const node = (id) => byId[id] && (
    <StepNode
      key={id}
      step={byId[id]}
      index={index[id]}
      models={models}
      selected={selected === id}
      onSelect={() => select(id)}
      onToggle={(skip) => updateStep(id, { skip })}
      prefetch={draft.prefetch?.[id]}
      inCloud={cloud}
    />
  );
  const agentSteps = AGENT_STEPS.filter((id) => byId[id]);
  const commit = draft.commit;
  const commitText = commit.runs === 'script' ? commit.script || 'no script' : commit.skill ? `/${commit.skill}` : 'conventional commits';
  const feedback = byId['pr-feedback'];
  const watch = byId['watch-pr'];

  return (
    <div className="flow-wrap">
      <div className="flow-canvas">
        <div className="flow-row">
          <div className="flow-offset"><Terminal tone="gray">Ticket claimed<br /><span className="xsmall">new branch + worktree</span></Terminal></div>
          <Arrow />

          <div className={`flow-group ${cloud ? 'cloud' : 'local'}`}>
            <div className="flow-group-head">
              {cloud ? '☁ One cloud session' : '💻 This machine · one agent run per step'}
              {chiefOfStaff && <span className="flow-group-tag" title="The agent owns the task and delegates to parallel subagents, each editing in its own worktree">chief of staff · parallel subagents</span>}
            </div>
            <div className="flow-row">
              {agentSteps.map((id, i) => (
                <div key={id} className="flow-cell">
                  {i > 0 && <Arrow dashed={byId[agentSteps[i - 1]].skip} />}
                  {node(id)}
                </div>
              ))}
            </div>
            <button type="button" className={`flow-commit ${selected === 'commit' ? 'selected' : ''}`} onClick={() => select('commit')} title="How every committing step commits">
              Commits: <span className="mono">{commitText}</span>
            </button>
          </div>

        </div>

        <div className="flow-down">
          <Arrow vertical label={cloud ? '[ama:done] commit, then scripts here' : 'agent steps done'} />
        </div>

        <div className="flow-row flow-row-2">
          {node('create-pr')}
          <Arrow />
          <div className="flow-loop">
            {node('watch-pr')}
            {feedback && (
              <>
                <div className="flow-loop-arrows">
                  <Arrow vertical label="not green" dashed={feedback.skip} />
                  <Arrow vertical up label={cloud ? 'sent to session' : 're-watch'} dashed={feedback.skip} />
                </div>
                {node('pr-feedback')}
              </>
            )}
          </div>
          <Arrow label="green" dashed={watch?.skip} />
          <div><Terminal tone="purple">In Code review<br /><span className="xsmall">waits on people · merge cleans up</span></Terminal></div>
        </div>
      </div>
      <Editor selected={selected} draft={draft} skills={skills} models={models} updateStep={updateStep} updateCommit={updateCommit} runtime={runtime} />
    </div>
  );
}
