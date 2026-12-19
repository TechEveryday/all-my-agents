import { useEffect, useState } from 'react';
import { api, useApi, useEvent, timeAgo } from '../api.js';
import { toast } from '../App.jsx';
import { Field, ModelSelect, Spinner, StatusBadge } from '../components/ui.jsx';
import { ExternalIcon } from '../components/Icons.jsx';

const LANE_BLURB = {
  bugs: 'Fixes bugs: ticket queue first, then hunts the code for real defects.',
  performance: 'Makes things faster and leaner: queue first, then hunts for measurable wins.',
  features: 'Builds features: queue and product-manager proposals first, then finds a small improvement itself.',
};

export default function Autopilot({ tick, streams, onOpenRail }) {
  const ap = useApi('/autopilot', [tick]);
  const repos = useApi('/repos', [tick]);
  const models = useApi('/models', [tick]);
  const [cfg, setCfg] = useState(null);
  useEffect(() => {
    if (ap.data) setCfg(ap.data.config);
  }, [ap.data]);
  // Lane counts follow stream changes.
  useEvent('stream', () => ap.reload());

  if (!cfg) return <section className="card"><Spinner /></section>;
  const status = ap.data.status;
  const byId = Object.fromEntries((streams.data?.streams || []).map((s) => [s.id, s]));

  const save = async (patch) => {
    setCfg((c) => ({ ...c, ...patch }));
    try {
      const r = await api('/autopilot', { method: 'PUT', body: patch });
      ap.setData(r);
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const saveLane = (lane, patch) => save({ lanes: { ...cfg.lanes, [lane]: { ...cfg.lanes[lane], ...patch } } });
  const savePm = (patch) => save({ pm: { ...cfg.pm, ...patch } });
  const toggleRepo = (name, on) => save({ repos: on ? [...cfg.repos, name] : cfg.repos.filter((r) => r !== name) });

  return (
    <div className="stack">
      <section className="card">
        <div className="card-head">
          <div className="card-title">
            <h2>Autopilot</h2>
            <span className="muted small">{status.busy} stream{status.busy === 1 ? '' : 's'} working · cap {cfg.maxParallel}</span>
          </div>
          <label className="switch">
            <input type="checkbox" checked={cfg.enabled} onChange={(e) => save({ enabled: e.target.checked })} />
            <span>{cfg.enabled ? 'On' : 'Off'}</span>
          </label>
        </div>
        <p className="muted small">
          Keeps a stream going in each lane, every one in its own branch and worktree, with its agent acting as chief of staff that delegates to parallel subagents.
          A product manager per repo files proposals as GitHub issues (label <code>ama-proposal</code>) that the lanes pick up.
        </p>
        <div className="grid-2">
          <Field label="Repos Autopilot works on" hint="Hunts and the product manager run in these. Queue tickets use their own repo.">
            <div className="repo-picks">
              {(repos.data?.repos || []).map((r) => (
                <label key={r.name} className="check inline">
                  <input type="checkbox" checked={cfg.repos.includes(r.name)} onChange={(e) => toggleRepo(r.name, e.target.checked)} /> {r.name}
                </label>
              ))}
              {!repos.data?.repos?.length && <span className="muted small">No repos found. Set the repos folder in Settings.</span>}
            </div>
          </Field>
          <Field label="Max parallel streams" hint="Streams in code review don't count: they're waiting on people.">
            <input type="number" min={1} max={50} value={cfg.maxParallel} onChange={(e) => setCfg({ ...cfg, maxParallel: e.target.value })} onBlur={() => save({ maxParallel: Number(cfg.maxParallel) })} />
          </Field>
        </div>
      </section>

      <div className="lane-grid">
        {Object.entries(status.lanes).map(([id, lane]) => {
          const l = cfg.lanes[id];
          return (
            <section key={id} className={`card lane lane-${id} ${l.enabled ? '' : 'off'}`}>
              <div className="card-head">
                <div className="card-title"><h2><span className={`lane-dot lane-${id}`} /> {lane.label}</h2></div>
                <label className="switch sm">
                  <input type="checkbox" checked={l.enabled} onChange={(e) => saveLane(id, { enabled: e.target.checked })} />
                </label>
              </div>
              <p className="muted small">{LANE_BLURB[id]}</p>
              <div className="lane-stats">
                <span><strong>{lane.active.length}</strong>/{l.target} working</span>
                <span><strong>{lane.inReview}</strong> in review</span>
                <span><strong>{lane.queued}</strong> queued</span>
              </div>
              <div className="lane-streams">
                {lane.active.map((sid) => byId[sid]).filter(Boolean).map((s) => (
                  <button key={s.id} className="lane-stream" onClick={() => onOpenRail(s.id)}>
                    <span className="key-link plain">{s.ticket.key}</span>
                    <span className="summary">{s.ticket.summary}</span>
                    <StatusBadge status={s.status} detail={s.statusDetail} />
                  </button>
                ))}
                {!lane.active.length && <span className="muted small">{cfg.enabled && l.enabled ? 'Waiting for a free slot or the next tick' : 'Idle'}</span>}
              </div>
              <div className="lane-controls">
                <label className="inline-field">Target
                  <input type="number" min={0} max={10} value={l.target} onChange={(e) => saveLane(id, { target: Number(e.target.value) })} />
                </label>
                <label className="check inline">
                  <input type="checkbox" checked={l.hunt} onChange={(e) => saveLane(id, { hunt: e.target.checked })} /> Hunt when the queue is empty
                </label>
              </div>
              {lane.lastSpawnAt && <div className="muted xsmall">Last started {timeAgo(lane.lastSpawnAt)}</div>}
            </section>
          );
        })}
      </div>

      <section className="card">
        <div className="card-head">
          <div className="card-title">
            <h2>Product manager</h2>
            <span className="muted small">Reviews each repo and files concrete proposals for the lanes</span>
          </div>
          <label className="switch">
            <input type="checkbox" checked={cfg.pm.enabled} onChange={(e) => savePm({ enabled: e.target.checked })} />
            <span>{cfg.pm.enabled ? 'On' : 'Off'}</span>
          </label>
        </div>
        <div className="grid-2">
          <Field label="Review every (hours)">
            <input type="number" min={1} value={cfg.pm.intervalHours} onChange={(e) => setCfg({ ...cfg, pm: { ...cfg.pm, intervalHours: e.target.value } })} onBlur={() => savePm({ intervalHours: Number(cfg.pm.intervalHours) })} />
          </Field>
          <Field label="Proposals per review">
            <input type="number" min={1} max={20} value={cfg.pm.maxProposals} onChange={(e) => setCfg({ ...cfg, pm: { ...cfg.pm, maxProposals: e.target.value } })} onBlur={() => savePm({ maxProposals: Number(cfg.pm.maxProposals) })} />
          </Field>
          <Field label="Model">
            <ModelSelect models={(models.data?.models || []).filter((m) => m.harness === 'claude')} value={cfg.pm.model} onChange={(model) => savePm({ model })} />
          </Field>
          <Field label="Effort">
            <select value={cfg.pm.effort} onChange={(e) => savePm({ effort: e.target.value })}>
              {['low', 'medium', 'high', 'xhigh', 'max'].map((x) => <option key={x} value={x}>{x}</option>)}
            </select>
          </Field>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead><tr><th>Repo</th><th>Status</th><th>Last review</th><th>Next</th><th className="col-actions" /></tr></thead>
            <tbody>
              {status.pm.map((p) => {
                const s = byId[p.streamId];
                return (
                  <tr key={p.repo} className="clickable" onClick={() => s && onOpenRail(s.id)}>
                    <td>{p.repo}</td>
                    <td>{s ? <><StatusBadge status={s.status} detail={s.statusDetail} /> <span className="muted small">{s.statusDetail}</span></> : <span className="muted small">Not run yet</span>}</td>
                    <td>
                      {p.lastRunAt ? timeAgo(p.lastRunAt) : '—'}
                      {p.url && <a className="muted small pr-link" href={p.url} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}> cloud session <ExternalIcon /></a>}
                    </td>
                    <td className="muted small">{p.nextRunAt ? (new Date(p.nextRunAt) <= new Date() ? 'due' : new Date(p.nextRunAt).toLocaleString()) : 'paused'}</td>
                    <td className="col-actions" onClick={(e) => e.stopPropagation()}>
                      <button className="btn sm" onClick={() => api('/autopilot/pm/run', { method: 'POST', body: { repo: p.repo } }).then(() => toast(`Product manager started for ${p.repo}`)).catch((e) => toast(e.message, 'error'))}>Run now</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!status.pm.length && <div className="empty">Pick the repos Autopilot works on above.</div>}
        </div>
      </section>
    </div>
  );
}
