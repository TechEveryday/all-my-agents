import { useEffect, useRef, useState } from 'react';
import { api, useApi, useEvent, timeAgo, clockTime } from '../api.js';
import { toast } from '../App.jsx';
import { Empty, Spinner, StatusBadge } from '../components/ui.jsx';
import { LaneChip } from './Streams.jsx';
import { PlusIcon, SendIcon, StopIcon, TrashIcon, ExternalIcon, CheckIcon } from '../components/Icons.jsx';

// The pipeline an idea moves through. Each stage names who does the work.
const PIPELINE = [
  { id: 'chat', label: 'Chat', who: 'Peter' },
  { id: 'vetted', label: 'Vetted', who: 'Peter' },
  { id: 'requirements', label: 'Requirements', who: 'Peter' },
  { id: 'spec', label: 'Spec', who: 'Tristan' },
  { id: 'approved', label: 'Approved', who: 'You' },
  { id: 'epic', label: 'Epic & tickets', who: 'Damian' },
  { id: 'engineering', label: 'Engineering', who: 'Engineers' },
];

function stageIndex(idea) {
  if (idea.stage === 'done') return PIPELINE.length;
  if (idea.stage === 'building') return 6;
  if (idea.epic) return 6;
  if (idea.stage === 'planning') return 5;
  if (idea.specApprovedAt) return 5;
  if (idea.spec) return 4;
  if (idea.requirements) return 3;
  if (idea.verdict) return 2;
  return 1;
}

const DECISION = {
  build: { label: 'Build it', tone: 'green' },
  refine: { label: 'Refine first', tone: 'amber' },
  drop: { label: 'Drop it', tone: 'red' },
};

const RUNNING_LABEL = {
  Chat: 'Peter is thinking…',
  Requirements: 'Peter is writing the requirements…',
  Spec: 'Tristan is reading the code and writing the spec…',
  Plan: 'Damian is planning the epic and tickets…',
};

export default function Peter({ tick, onOpenRail }) {
  const list = useApi('/ideas', [tick]);
  const repos = useApi('/repos', [tick]);
  const [selected, setSelected] = useState(() => {
    try { return localStorage.getItem('ama-idea') || null; } catch { return null; }
  });
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    try { selected ? localStorage.setItem('ama-idea', selected) : localStorage.removeItem('ama-idea'); } catch { /* storage unavailable */ }
  }, [selected]);

  useEvent('idea', (idea) =>
    list.setData((d) => {
      if (!d) return d;
      const exists = d.ideas.some((x) => x.id === idea.id);
      return { ideas: exists ? d.ideas.map((x) => (x.id === idea.id ? idea : x)) : [idea, ...d.ideas] };
    }),
  );
  useEvent('idea-removed', ({ id }) => {
    list.setData((d) => d && { ideas: d.ideas.filter((x) => x.id !== id) });
    setSelected((cur) => (cur === id ? null : cur));
  });

  const ideas = list.data?.ideas || [];
  const current = ideas.find((i) => i.id === selected) || (creating ? null : ideas[0]);

  return (
    <section className="peter">
      <aside className="card idea-list">
        <div className="idea-list-head">
          <h2>Ideas</h2>
          <button className="btn sm primary" onClick={() => { setCreating(true); setSelected(null); }}>
            <PlusIcon width={13} height={13} /> New idea
          </button>
        </div>
        {!list.data && <Spinner />}
        {list.data && ideas.length === 0 && <p className="muted small">No ideas yet. Start one and talk it through with Peter.</p>}
        {ideas.map((i) => (
          <button key={i.id} className={`idea-item ${current?.id === i.id && !creating ? 'active' : ''}`} onClick={() => { setCreating(false); setSelected(i.id); }}>
            <div className="idea-item-title">{i.title}</div>
            <div className="idea-item-meta">
              <span className="mono">{i.repo}</span>
              <IdeaStage idea={i} />
              {(i.running || i.busy) && <span className="pulse" />}
            </div>
            <div className="idea-item-time">{timeAgo(i.updatedAt)}</div>
          </button>
        ))}
      </aside>

      {creating || !current ? (
        <NewIdea repos={repos.data?.repos || []} onCreated={(i) => { setCreating(false); setSelected(i.id); }} />
      ) : (
        <IdeaView key={current.id} idea={current} onOpenRail={onOpenRail} />
      )}
    </section>
  );
}

function IdeaStage({ idea }) {
  if (idea.stage === 'dropped') return <span className="badge tone-gray">Dropped</span>;
  if (idea.stage === 'done') return <span className="badge tone-green">Shipped</span>;
  if (idea.stage === 'building' || idea.epic) return <span className="badge tone-blue">Engineering</span>;
  if (idea.stage === 'planning') return <span className="badge tone-purple">Planning tickets</span>;
  if (idea.spec) return <span className="badge tone-amber">Spec review</span>;
  if (idea.requirements) return <span className="badge tone-purple">Requirements</span>;
  if (idea.verdict) return <span className="badge tone-purple">Vetted</span>;
  return <span className="badge tone-gray">Chatting</span>;
}

// ---- new idea ---------------------------------------------------------------------
function NewIdea({ repos, onCreated }) {
  const [repo, setRepo] = useState('');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!repo && repos.length) setRepo(repos[0].name);
  }, [repos, repo]);

  const start = async () => {
    setBusy(true);
    try {
      onCreated(await api('/ideas', { method: 'POST', body: { repo, text } }));
    } catch (err) {
      toast(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card new-idea">
      <div className="peter-hello">
        <div className="peter-avatar">P</div>
        <div>
          <h2>Talk an idea through with Peter</h2>
          <p className="muted">
            Peter is your product manager. He reads the codebase, asks the hard questions and tells you honestly whether
            an idea is worth building. When it is, he writes the requirements; Tristan, the tech lead, turns them into a spec; once you
            approve it, Damian, the delivery lead, files the epic and tickets and the engineering agents build it.
          </p>
        </div>
      </div>
      <label className="field">
        <span className="field-label">Repo</span>
        <select value={repo} onChange={(e) => setRepo(e.target.value)}>
          {repos.map((r) => <option key={r.name} value={r.name}>{r.name}</option>)}
        </select>
      </label>
      <label className="field">
        <span className="field-label">What are you thinking about?</span>
        <textarea
          rows={5}
          value={text}
          placeholder="e.g. Users keep losing track of which agent is blocked. What if the dashboard grouped streams by what they're waiting on?"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && text.trim() && repo) start(); }}
        />
      </label>
      <div className="row-end">
        <button className="btn primary" disabled={busy || !repo || !text.trim()} onClick={start}>
          <SendIcon width={14} height={14} /> Start chatting with Peter
        </button>
      </div>
    </div>
  );
}

// ---- one idea ---------------------------------------------------------------------
function IdeaView({ idea, onOpenRail }) {
  const detail = useApi(`/ideas/${idea.id}`, [idea.id]);
  const [messages, setMessages] = useState([]);
  useEffect(() => {
    if (detail.data) setMessages(detail.data.messages);
  }, [detail.data]);
  useEvent('activity', ({ streamId, entry }) => {
    if (streamId === `idea-${idea.id}`) setMessages((m) => [...m, entry]);
  });
  // Ticket stream statuses follow the streams.
  useEvent('stream', (s) => {
    if (s.epic?.id === idea.id || idea.tickets?.some((t) => t.streamId === s.id)) detail.reload();
  });
  const prevTickets = useRef(idea.tickets?.length);
  useEffect(() => {
    if (prevTickets.current !== idea.tickets?.length) detail.reload();
    prevTickets.current = idea.tickets?.length;
  }, [idea.tickets?.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const working = Boolean(idea.running || idea.busy);
  const act = async (path, body) => {
    try {
      await api(`/ideas/${idea.id}/${path}`, { method: 'POST', body });
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const edit = async (patch) => {
    try {
      await api(`/ideas/${idea.id}`, { method: 'PUT', body: patch });
    } catch (err) {
      toast(err.message, 'error');
    }
  };
  const remove = async () => {
    if (!window.confirm(`Delete “${idea.title}”? Its epic and tickets, if any, are left alone.`)) return;
    await api(`/ideas/${idea.id}`, { method: 'DELETE' }).catch((e) => toast(e.message, 'error'));
  };

  return (
    <div className="idea-view">
      <div className="card idea-head">
        <div className="idea-head-top">
          <div>
            <div className="eyebrow">{idea.ghRepo || idea.repo}{idea.costUsd ? ` · $${idea.costUsd.toFixed(2)}` : ''}</div>
            <h2>{idea.title}</h2>
          </div>
          <div className="idea-head-actions">
            {idea.stage === 'dropped'
              ? <button className="btn sm" onClick={() => edit({ stage: 'chatting' })}>Revive</button>
              : !idea.epic && <button className="btn sm ghost" onClick={() => edit({ stage: 'dropped' })}>Drop idea</button>}
            <button className="btn sm ghost" onClick={remove} title="Delete idea"><TrashIcon width={14} height={14} /></button>
          </div>
        </div>
        <Stepper idea={idea} />
      </div>

      <div className="idea-body">
        <Chat idea={idea} messages={messages} working={working} act={act} />
        <Documents idea={idea} streams={detail.data?.streams || []} working={working} act={act} edit={edit} onOpenRail={onOpenRail} />
      </div>
    </div>
  );
}

function Stepper({ idea }) {
  const at = stageIndex(idea);
  return (
    <ol className="stepper">
      {PIPELINE.map((s, i) => {
        const state = i < at ? 'done' : i === at ? 'current' : 'todo';
        return (
          <li key={s.id} className={`step-${state}`}>
            <span className="step-dot">{state === 'done' ? <CheckIcon width={11} height={11} /> : i + 1}</span>
            <span className="step-text">
              <span className="step-label">{s.label}</span>
              <span className="step-who">{s.who}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}

// ---- chat -------------------------------------------------------------------------
const stripVerdict = (text) => (text || '').replace(/```verdict[\s\S]*?```/g, '').trim();

function Chat({ idea, messages, working, act }) {
  const [text, setText] = useState('');
  const [showTools, setShowTools] = useState(false);
  const feed = useRef(null);
  useEffect(() => {
    feed.current?.scrollTo({ top: feed.current.scrollHeight });
  }, [messages.length, working]);

  const send = () => {
    if (!text.trim()) return;
    act('chat', { text: text.trim() });
    setText('');
  };
  const visible = messages.filter((e) => {
    if (e.kind === 'prompt' || e.kind === 'log' || e.kind === 'log-err' || e.kind === 'system') return false;
    if (e.kind === 'tool') return showTools;
    return true;
  });
  const tools = messages.filter((e) => e.kind === 'tool').length;
  const canRequirements = idea.verdict && !idea.epic;

  return (
    <div className="card chat">
      <div className="chat-head">
        <div className="peter-avatar sm">P</div>
        <div className="chat-title">
          <strong>Peter</strong>
          <span className="muted small">Product manager · reads the code, never changes it</span>
        </div>
        {tools > 0 && (
          <label className="toggle-chip chip">
            <input type="checkbox" checked={showTools} onChange={(e) => setShowTools(e.target.checked)} /> {tools} code look-ups
          </label>
        )}
      </div>
      <div className="feed chat-feed" ref={feed}>
        {visible.length === 0 && !working && <Empty>Say hello to Peter and describe what you have in mind.</Empty>}
        {visible.map((e, i) => <ChatEntry key={i} e={e} />)}
        {working && (
          <div className="entry entry-thinking">
            <Spinner /> {RUNNING_LABEL[idea.running] || 'Working…'}
          </div>
        )}
      </div>
      <div className="composer">
        <textarea
          rows={2}
          value={text}
          placeholder={working ? 'Peter is busy; you can type your next message…' : 'Message Peter'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !working) { e.preventDefault(); send(); } }}
        />
        <div className="composer-bar">
          <button className="btn sm" disabled={working || !messages.length} onClick={() => act('vet')}>Vet this idea</button>
          <button className="btn sm" disabled={working || !canRequirements} onClick={() => act('requirements')}
            title={idea.verdict ? 'Peter writes the epic requirements from your conversation' : 'Have Peter vet the idea first'}>
            {idea.requirements ? 'Rewrite requirements' : 'Write requirements'}
          </button>
          <span style={{ flex: 1 }} />
          {working && (
            <button className="btn sm danger-soft" onClick={() => api(`/ideas/${idea.id}/stop`, { method: 'POST' })}>
              <StopIcon width={13} height={13} /> Stop
            </button>
          )}
          <button className="btn sm primary" onClick={send} disabled={working || !text.trim()}>
            <SendIcon width={13} height={13} /> Send
          </button>
        </div>
      </div>
    </div>
  );
}

function ChatEntry({ e }) {
  if (e.kind === 'user') {
    return (
      <div className="entry entry-user">
        <div className="bubble">{e.text}</div>
        <time>{clockTime(e.ts)}</time>
      </div>
    );
  }
  if (e.kind === 'verdict') return <VerdictCard verdict={e.verdict} />;
  if (e.kind === 'step') {
    return (
      <div className="entry entry-step">
        <span>{e.text}</span>
        <time>{clockTime(e.ts)}</time>
      </div>
    );
  }
  if (e.kind === 'agent') {
    const text = stripVerdict(e.text);
    if (!text) return null;
    return (
      <div className="entry entry-peter">
        <div className="peter-avatar xs">P</div>
        <div className="bubble"><Markdown text={text} /></div>
      </div>
    );
  }
  return (
    <div className={`entry entry-${e.kind}`}>
      <div className="entry-text">{e.text}</div>
    </div>
  );
}

function VerdictCard({ verdict, large }) {
  if (!verdict) return null;
  const d = DECISION[verdict.decision] || DECISION.refine;
  return (
    <div className={`verdict verdict-${d.tone} ${large ? 'large' : ''}`}>
      <div className="verdict-head">
        <span className={`badge tone-${d.tone}`}>{d.label}</span>
        {verdict.confidence != null && <span className="muted small">{Math.round(verdict.confidence * 100)}% confident</span>}
      </div>
      <p>{verdict.summary}</p>
      {verdict.risks?.length > 0 && (
        <>
          <div className="verdict-sub">Risks</div>
          <ul>{verdict.risks.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </>
      )}
      {verdict.openQuestions?.length > 0 && (
        <>
          <div className="verdict-sub">Open questions</div>
          <ul>{verdict.openQuestions.map((r, i) => <li key={i}>{r}</li>)}</ul>
        </>
      )}
    </div>
  );
}

// ---- documents --------------------------------------------------------------------
function Documents({ idea, streams, working, act, edit, onOpenRail }) {
  const auto = idea.epic ? 'epic' : idea.spec ? 'spec' : idea.requirements ? 'requirements' : 'verdict';
  const [tab, setTab] = useState(auto);
  const last = useRef(auto);
  useEffect(() => {
    // Move to the newest document as the pipeline advances.
    if (auto !== last.current) setTab(auto);
    last.current = auto;
  }, [auto]);

  const tabs = [
    { id: 'verdict', label: 'Verdict', ready: Boolean(idea.verdict) },
    { id: 'requirements', label: 'Requirements', ready: Boolean(idea.requirements) },
    { id: 'spec', label: 'Spec', ready: Boolean(idea.spec) },
    { id: 'epic', label: 'Epic & tickets', ready: Boolean(idea.epic) },
  ];

  return (
    <div className="card docs">
      <div className="doc-tabs">
        {tabs.map((t) => (
          <button key={t.id} className={`doc-tab ${tab === t.id ? 'active' : ''} ${t.ready ? 'ready' : ''}`} onClick={() => setTab(t.id)}>
            {t.ready && <span className="doc-dot" />} {t.label}
          </button>
        ))}
      </div>
      <div className="doc-body">
        {tab === 'verdict' && (idea.verdict
          ? <VerdictCard verdict={idea.verdict} large />
          : <Empty>Chat with Peter, then ask him to vet the idea. His recommendation shows up here.</Empty>)}
        {tab === 'requirements' && (
          <Doc
            text={idea.requirements}
            empty="Once Peter has vetted the idea, ask him to write the requirements for the epic."
            locked={Boolean(idea.epic)}
            onSave={(requirements) => edit({ requirements })}
            footer={idea.requirements && !idea.epic && (
              <button className="btn primary" disabled={working} onClick={() => act('spec', {})}>
                {idea.spec ? 'Rewrite spec from requirements' : 'Create spec from requirements + code'}
              </button>
            )}
          />
        )}
        {tab === 'spec' && <SpecTab idea={idea} working={working} act={act} edit={edit} />}
        {tab === 'epic' && <EpicTab idea={idea} streams={streams} edit={edit} onOpenRail={onOpenRail} />}
      </div>
    </div>
  );
}

function Doc({ text, empty, onSave, footer, locked }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  useEffect(() => { if (!editing) setDraft(text); }, [text, editing]);
  if (!text) return <Empty>{empty}</Empty>;
  return (
    <>
      <div className="doc-toolbar">
        {editing ? (
          <>
            <button className="btn sm" onClick={() => setEditing(false)}>Cancel</button>
            <button className="btn sm primary" onClick={() => { onSave(draft); setEditing(false); }}>Save</button>
          </>
        ) : (
          !locked && <button className="btn sm" onClick={() => setEditing(true)}>Edit</button>
        )}
      </div>
      {editing
        ? <textarea className="doc-editor" value={draft} onChange={(e) => setDraft(e.target.value)} />
        : <div className="doc-md"><Markdown text={text} /></div>}
      {footer && !editing && <div className="doc-footer">{footer}</div>}
    </>
  );
}

function SpecTab({ idea, working, act, edit }) {
  const [feedback, setFeedback] = useState('');
  const approved = Boolean(idea.specApprovedAt);
  return (
    <>
      {approved && <div className="approved-note"><CheckIcon width={13} height={13} /> Approved {timeAgo(idea.specApprovedAt)}</div>}
      <Doc
        text={idea.spec}
        empty="When the requirements are ready, Tristan, the tech lead, reads the codebase and writes a technical spec here for you to review."
        locked={Boolean(idea.epic) || idea.stage === 'planning'}
        onSave={(spec) => edit({ spec })}
        footer={!idea.epic && idea.stage !== 'planning' && (
          <div className="spec-review">
            <div className="spec-revise">
              <input value={feedback} placeholder="Feedback for Tristan, e.g. ‘reuse the existing SSE bus instead of polling’" onChange={(e) => setFeedback(e.target.value)} />
              <button className="btn" disabled={working || !feedback.trim()} onClick={() => { act('spec', { feedback }); setFeedback(''); }}>Revise</button>
            </div>
            <div className="spec-approve">
              <span className="muted small">
                Approving hands the spec to Damian, the delivery lead, who files the epic and tickets in {targetLabel(idea.target)}. Engineering then picks them up.
              </span>
              <button className="btn success" disabled={working} onClick={() => act('approve')}>
                <CheckIcon width={14} height={14} /> Approve spec
              </button>
            </div>
          </div>
        )}
      />
    </>
  );
}

function targetLabel(t) {
  if (t?.type === 'jira') return `Jira (${t.project || 'no project'})`;
  if (t?.type === 'local') return 'local tasks';
  return 'GitHub issues';
}

function EpicTab({ idea, streams, edit, onOpenRail }) {
  const sources = useApi('/sources');
  const jiraProjects = [...new Set((sources.data?.sources || []).filter((s) => s.type === 'jira' && s.project).map((s) => s.project))];
  const byId = Object.fromEntries(streams.map((s) => [s.id, s]));
  const t = idea.target || { type: 'github' };

  return (
    <div className="epic">
      <div className="epic-settings">
        <label className="field">
          <span className="field-label">File the epic in</span>
          <select value={t.type} disabled={Boolean(idea.epic)} onChange={(e) => edit({ target: { type: e.target.value, project: e.target.value === 'jira' ? jiraProjects[0] || '' : '' } })}>
            <option value="github">GitHub issues{idea.ghRepo ? ` (${idea.ghRepo})` : ''}</option>
            <option value="jira" disabled={!sources.data?.jiraConfigured}>Jira{sources.data?.jiraConfigured ? '' : ' (not configured)'}</option>
            <option value="local">Local tasks</option>
          </select>
        </label>
        {t.type === 'jira' && (
          <label className="field">
            <span className="field-label">Jira project</span>
            <input list="jira-projects" value={t.project || ''} disabled={Boolean(idea.epic)} onChange={(e) => edit({ target: { ...t, project: e.target.value.toUpperCase() } })} />
            <datalist id="jira-projects">{jiraProjects.map((p) => <option key={p} value={p} />)}</datalist>
          </label>
        )}
        <label className="field">
          <span className="field-label">Tickets in flight at once</span>
          <input type="number" min={1} max={10} value={idea.parallel || 3} onChange={(e) => edit({ parallel: e.target.value })} />
        </label>
      </div>

      {!idea.epic && idea.stage !== 'planning' && (
        <Empty>
          {idea.spec
            ? 'Approve the spec and Damian, the delivery lead, breaks it into tickets and files them here.'
            : 'The epic and its tickets are created once the spec is approved.'}
        </Empty>
      )}
      {idea.stage === 'planning' && !idea.epic && <div className="entry entry-thinking"><Spinner /> Damian is planning the tickets…</div>}

      {idea.epic && (
        <>
          <div className="epic-card">
            <div className="eyebrow">Epic</div>
            <div className="epic-title">
              {idea.epic.url
                ? <a href={idea.epic.url} target="_blank" rel="noreferrer"><span className="mono">{idea.epic.key}</span> {idea.epic.title} <ExternalIcon width={12} height={12} /></a>
                : <span>{idea.epic.title}</span>}
            </div>
            {idea.plan?.epic?.summary && <p className="muted small">{idea.plan.epic.summary}</p>}
            <div className="epic-progress">
              <Progress tickets={idea.tickets} byId={byId} />
            </div>
          </div>
          <table className="table epic-tickets">
            <thead>
              <tr><th>Ticket</th><th>Lane</th><th>Needs</th><th>Status</th></tr>
            </thead>
            <tbody>
              {idea.tickets.map((tk, i) => {
                const s = tk.streamId ? byId[tk.streamId] : null;
                return (
                  <tr key={i}>
                    <td>
                      {tk.url ? <a className="mono" href={tk.url} target="_blank" rel="noreferrer">{tk.key}</a> : <span className="mono muted">{tk.key || `#${i + 1}`}</span>}{' '}
                      {tk.title}
                    </td>
                    <td><LaneChip lane={tk.lane} /></td>
                    <td className="muted small">{tk.dependsOn?.length ? tk.dependsOn.map((d) => idea.tickets[d]?.key || `#${d + 1}`).join(', ') : '—'}</td>
                    <td>
                      {s ? (
                        <button className="linkish" onClick={() => onOpenRail?.(s.id)} title="Open agent activity">
                          <StatusBadge status={s.status} detail={s.stage} />
                        </button>
                      ) : (
                        <span className="badge tone-gray">{tk.dependsOn?.length ? 'Waiting on deps' : 'Queued'}</span>
                      )}
                      {s?.pr?.url && <a className="small" href={s.pr.url} target="_blank" rel="noreferrer"> PR #{s.pr.number}</a>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {idea.stage === 'building' && <p className="muted small">Engineering agents pick up tickets as their dependencies merge, {idea.parallel || 3} at a time, each in its own worktree.</p>}
          {idea.stage === 'done' && <p className="small"><strong>Shipped.</strong> Every ticket in this epic is merged or done.</p>}
        </>
      )}
    </div>
  );
}

function Progress({ tickets, byId }) {
  const total = tickets.length || 1;
  const done = tickets.filter((t) => ['Merged', 'Done'].includes(byId[t.streamId]?.status)).length;
  const active = tickets.filter((t) => t.streamId && !['Merged', 'Done', 'Closed'].includes(byId[t.streamId]?.status)).length;
  return (
    <>
      <div className="progress-bar">
        <span className="progress-done" style={{ width: `${(done / total) * 100}%` }} />
        <span className="progress-active" style={{ width: `${(active / total) * 100}%` }} />
      </div>
      <span className="muted small">{done} of {tickets.length} done · {active} in progress</span>
    </>
  );
}

// ---- tiny markdown: headings, lists, code fences, bold, inline code -----------------------
function inline(text) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/g);
  return parts.map((p, i) => {
    if (p.startsWith('`') && p.endsWith('`') && p.length > 1) return <code key={i}>{p.slice(1, -1)}</code>;
    if (p.startsWith('**') && p.endsWith('**') && p.length > 3) return <strong key={i}>{p.slice(2, -2)}</strong>;
    if (p.startsWith('*') && p.endsWith('*') && p.length > 2) return <em key={i}>{p.slice(1, -1)}</em>;
    return p;
  });
}

export function Markdown({ text }) {
  const lines = (text || '').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (line.startsWith('```')) {
      const body = [];
      i++;
      while (i < lines.length && !lines[i].startsWith('```')) body.push(lines[i++]);
      i++;
      out.push(<pre key={out.length}><code>{body.join('\n')}</code></pre>);
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) {
      const Tag = `h${Math.min(h[1].length + 2, 6)}`;
      out.push(<Tag key={out.length}>{inline(h[2])}</Tag>);
      i++;
      continue;
    }
    if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
      const ordered = /^\s*\d+\./.test(line);
      const items = [];
      while (i < lines.length && /^\s*([-*]|\d+\.)\s+/.test(lines[i])) {
        items.push(lines[i].replace(/^\s*([-*]|\d+\.)\s+/, '').replace(/^\[( |x)\]\s*/i, (m) => (m.includes('x') || m.includes('X') ? '☑ ' : '☐ ')));
        i++;
      }
      const L = ordered ? 'ol' : 'ul';
      out.push(<L key={out.length}>{items.map((it, j) => <li key={j}>{inline(it)}</li>)}</L>);
      continue;
    }
    if (!line.trim()) { i++; continue; }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,4}\s|```|\s*([-*]|\d+\.)\s)/.test(lines[i])) para.push(lines[i++]);
    out.push(<p key={out.length}>{inline(para.join(' '))}</p>);
  }
  return <>{out}</>;
}
