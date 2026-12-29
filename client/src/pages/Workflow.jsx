import { useEffect, useRef, useState } from 'react';
import { api, useApi } from '../api.js';
import { toast } from '../App.jsx';
import { Spinner, Tabs } from '../components/ui.jsx';
import { RunsSelect, SkillOrScript, StepModel, StepEffort } from '../components/StepControls.jsx';
import WorkflowFlow from './WorkflowFlow.jsx';

const VIEWS = [
  { id: 'visual', label: 'Visual' },
  { id: 'table', label: 'Table' },
];

export default function Workflow({ tick }) {
  const wf = useApi('/workflow', [tick]);
  const models = useApi('/models', [tick]);
  const skills = useApi('/skills', [tick]);
  const scripts = useApi('/scripts', [tick]);
  const settings = useApi('/settings', [tick]);
  const [draft, setDraft] = useState(null);
  const [saved, setSaved] = useState('');
  const [view, setView] = useState(() => {
    try { return localStorage.getItem('ama-workflow-view') || 'visual'; } catch { return 'visual'; }
  });
  const timer = useRef(null);

  useEffect(() => {
    if (wf.data) setDraft(wf.data);
  }, [wf.data]);
  useEffect(() => {
    try { localStorage.setItem('ama-workflow-view', view); } catch { /* storage unavailable */ }
  }, [view]);

  const persist = (next) => {
    setDraft(next);
    setSaved('saving');
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      try {
        await api('/workflow', { method: 'PUT', body: next });
        setSaved('saved');
      } catch (err) {
        setSaved('');
        toast(err.message, 'error');
      }
    }, 400);
  };

  const updateStep = (id, patch) => persist({ ...draft, steps: draft.steps.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
  const updateCommit = (patch) => persist({ ...draft, commit: { ...draft.commit, ...patch } });
  const enabledSkills = (skills.data?.skills || []).filter((s) => s.enabled);
  const modelList = models.data?.models || [];

  if (!draft) return <section className="card"><Spinner /></section>;
  const shared = { draft, skills: enabledSkills, models: modelList, updateStep, updateCommit };

  return (
    <div className="stack">
      <section className="card">
        <div className="card-head">
          <div className="card-title">
            <h2>Workflow</h2>
            <span className="muted small">Runs for every claimed ticket, in its own worktree.</span>
          </div>
          <div className="card-actions">
            <span className={`save-state ${saved}`}>{saved === 'saving' ? 'Saving…' : saved === 'saved' ? 'All changes saved' : ''}</span>
            <Tabs tabs={VIEWS} value={view} onChange={setView} size="sm" />
          </div>
        </div>
        <datalist id="script-list">{(scripts.data?.scripts || []).map((s) => <option key={s} value={s} />)}</datalist>
        {view === 'visual' ? (
          <WorkflowFlow {...shared} runtime={settings.data?.agentRuntime || 'cloud'} chiefOfStaff={settings.data?.chiefOfStaff !== false} />
        ) : (
          <TableView {...shared} />
        )}
      </section>

      {view === 'table' && (
        <section className="card">
          <div className="card-head">
            <div className="card-title">
              <h2>Commit</h2>
              <span className="muted small">Not a step — used by every step that commits (Implement, Fix findings, Validation, Resolve PR Feedback).</span>
            </div>
          </div>
          <div className="commit-row">
            <RunsSelect value={draft.commit.runs} onChange={(runs) => updateCommit({ runs })} />
            <SkillOrScript item={draft.commit} skills={enabledSkills} defaultLabel="Default (agent writes a conventional commit)" onChange={updateCommit} />
          </div>
        </section>
      )}

      <section className="card subtle">
        <h3>How steps run</h3>
        <ul className="notes">
          <li><strong>Skill</strong> — the step's model is prompted with the selected skill (or a built-in prompt when set to Default) plus the ticket, branch and worktree.</li>
          <li><strong>Script</strong> — a command run in the worktree with <code>AMA_TICKET_KEY</code>, <code>AMA_BRANCH</code>, <code>AMA_BASE</code>, <code>AMA_WORKTREE</code>, <code>AMA_PR_URL</code> and friends set. Exit code 0 means success.</li>
          <li><strong>Cloud sessions</strong> — with that runtime, Plan through Validation run inside one cloud session whose agent is the chief of staff; Create PR, Watch PR and feedback collection run here as scripts.</li>
          <li><strong>Agents never poll.</strong> Watch PR is always a script, and the data an agent needs from Jira or GitHub is collected by a script first: <code>scripts/fetch-ticket.mjs</code> writes <code>.all-my-agents/TICKET.md</code> before Plan, and <code>scripts/fetch-pr-feedback.sh</code> writes <code>.all-my-agents/PR_FEEDBACK.md</code> before Resolve PR Feedback.</li>
          <li><strong>Watch PR</strong> exits non-zero when checks fail or changes are requested; the stream then runs <strong>Resolve PR Feedback</strong> and watches again (up to the limit in Settings). When it is green, the <strong>Gate</strong> (Settings) checks that exact commit outside the agent, and the stream moves to <strong>In Code review</strong>. If no CI ran and no gate command passed, it waits for you instead.</li>
        </ul>
      </section>
    </div>
  );
}

function TableView({ draft, skills, models, updateStep }) {
  return (
    <div className="table-wrap">
      <table className="table workflow-table">
        <thead>
          <tr>
            <th className="col-num">#</th>
            <th>Step</th>
            <th className="col-runs">Runs</th>
            <th className="col-skill">Skill / Script</th>
            <th className="col-model">Model</th>
            <th className="col-effort">Effort</th>
            <th className="col-skip">Skip</th>
          </tr>
        </thead>
        <tbody>
          {draft.steps.map((s, i) => (
            <tr key={s.id} className={s.skip ? 'skipped' : ''}>
              <td className="col-num">{i + 1}</td>
              <td>
                <div className="step-title">{s.title}</div>
                <div className="muted small">{s.description}</div>
                {draft.prefetch?.[s.id] && s.runs !== 'script' && (
                  <div className="muted xsmall">Before the agent runs: <code>{draft.prefetch[s.id]}</code></div>
                )}
              </td>
              <td className="col-runs">
                <RunsSelect value={s.runs} scriptOnly={s.scriptOnly} onChange={(runs) => updateStep(s.id, { runs })} />
              </td>
              <td className="col-skill">
                <SkillOrScript item={s} skills={skills} onChange={(patch) => updateStep(s.id, patch)} />
              </td>
              <td className="col-model"><StepModel step={s} models={models} onChange={(patch) => updateStep(s.id, patch)} /></td>
              <td className="col-effort"><StepEffort step={s} models={models} onChange={(patch) => updateStep(s.id, patch)} /></td>
              <td className="col-skip">
                <input type="checkbox" checked={s.skip} onChange={(e) => updateStep(s.id, { skip: e.target.checked })} aria-label={`Skip ${s.title}`} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
