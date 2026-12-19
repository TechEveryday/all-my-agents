// Damian, the delivery lead, owns an epic from its ticket plan to the close-out.
//
// Token budget: Damian is never a standing session and never polls. A plain-code watcher
// (`watch`, run every minute from buildTick) reads ticket and stream state and:
//   - writes routine status updates itself, from a template, only when something changed;
//   - wakes Damian only when it finds a NEW problem (a stuck, failed, closed or stalled
//     ticket), once per problem, and at most `maxCheckInsPerDay` times a day per epic.
// Damian also runs for the plan, its revisions, a check-in you ask for, and the close-out.
// He acts only through a fixed set of actions that this code carries out.
import { readActivity, getStream, updateStream, appendActivity } from './store.js';
import { bus } from './events.js';
import { isActive, stopStream, runWorkflow, FINISHED } from './workflow.js';
import { messageFromUser } from './cloudflow.js';
import * as github from './github.js';
import * as jira from './jira.js';
import { DAMIAN, PETER, TRISTAN, getIdea, update, log, advise, fileTicket, syncEpicTasks, streamDone, LANE_IDS } from './ideas.js';

export const DELIVERY_DEFAULTS = {
  statusEveryHours: 24, // routine status update (plain code, no agent)
  staleHours: 6, // an open ticket with no progress this long counts as stalled
  postUpdates: true, // post status updates as comments on the GitHub/Jira epic
  maxRetries: 2, // retries per ticket before Damian must escalate instead
  maxAdded: 8, // tickets Damian may add to an epic in total
  maxFollowUpRounds: 1, // close-out rounds that may file follow-up tickets
  maxCheckInsPerDay: 4, // automatic Damian runs per epic per day
};

const now = () => new Date().toISOString();
const hours = (iso) => (iso ? (Date.now() - Date.parse(iso)) / 3600e3 : Infinity);
export const deliveryConfig = (idea) => ({ ...DELIVERY_DEFAULTS, ...(idea.delivery?.settings || {}) });
const dstate = (idea) => idea.delivery || {};

function patchDelivery(id, patch) {
  const idea = getIdea(id);
  return update(id, { delivery: { ...dstate(idea), ...patch } });
}

/** Settings the user can change from the Epic tab. */
export function deliverySettingsPatch(idea, patch) {
  const next = {};
  for (const [k, v] of Object.entries(patch || {})) {
    if (!(k in DELIVERY_DEFAULTS)) continue;
    next[k] = typeof DELIVERY_DEFAULTS[k] === 'boolean' ? Boolean(v) : Math.max(0, Number(v) || 0);
  }
  return { ...dstate(idea), settings: { ...(idea.delivery?.settings || {}), ...next } };
}

// ---- the watcher: plain code, no tokens ----------------------------------------------------
function ticketStream(t) {
  return t.streamId ? getStream(t.streamId) : null;
}

/** Tickets that need a delivery lead's attention right now, from stream state alone. */
export function problems(idea) {
  const c = deliveryConfig(idea);
  const out = [];
  for (const [i, t] of idea.tickets.entries()) {
    if (t.dropped) continue;
    if (!t.streamId && t.error) { out.push({ i, key: t.key, kind: 'start-failed', why: `could not start: ${t.error}` }); continue; }
    const s = ticketStream(t);
    if (!s || streamDone(s)) continue;
    if (s.status === 'Closed') out.push({ i, key: t.key, kind: 'closed', why: 'its PR was closed without merging' });
    else if (['Needs attention', 'Stopped'].includes(s.status) && !isActive(s.id)) out.push({ i, key: t.key, kind: 'stuck', why: `${s.status}${s.statusDetail ? `: ${s.statusDetail}` : ''}` });
    else if (hours(s.updatedAt) > c.staleHours) {
      out.push({ i, key: t.key, kind: s.status === 'In Code review' ? 'review-stalled' : 'stalled', why: `${s.status === 'In Code review' ? 'waiting for review' : 'no progress'} for ${Math.floor(hours(s.updatedAt))}h` });
    }
  }
  return out;
}

// A problem is "new" when this ticket hasn't been raised in this state before. Retries reset it.
const problemSig = (idea, p) => `${p.key}:${p.kind}:${idea.tickets[p.i]?.attempts || 0}`;

/** Called every minute for each epic being built. Never runs an agent unless something new broke. */
export function watch(idea) {
  const c = deliveryConfig(idea);
  const d = dstate(idea);
  const busy = idea.running || isActive(`idea-${idea.id}`);

  // 1. Routine status update, written by code, only when ticket states changed.
  const sig = statusSignature(idea);
  if (hours(d.lastStatusAt) >= c.statusEveryHours && sig !== d.lastStatusSig) {
    patchDelivery(idea.id, { lastStatusAt: now(), lastStatusSig: sig });
    postUpdate(idea.id, autoStatus(getIdea(idea.id)), { auto: true }).catch(() => {});
  }

  // 2. Wake Damian for new problems only.
  if (busy) return;
  const raised = new Set(d.raised || []);
  const fresh = problems(idea).filter((p) => !raised.has(problemSig(idea, p)));
  if (!fresh.length) return;
  const today = (d.checkIns || []).filter((t) => hours(t) < 24);
  if (today.length >= c.maxCheckInsPerDay) {
    // Out of automatic check-ins for today: tell the user instead of spending more tokens.
    patchDelivery(idea.id, { raised: [...raised, ...fresh.map((p) => problemSig(idea, p))] });
    escalate(idea.id, `Automatic check-ins are used up for today (${c.maxCheckInsPerDay}). Needs a look: ${fresh.map((p) => `${p.key} (${p.why})`).join('; ')}`);
    return;
  }
  checkIn(idea.id, { reason: `New problem${fresh.length > 1 ? 's' : ''}: ${fresh.map((p) => `${p.key} ${p.why}`).join('; ')}`, auto: true }).catch(() => {});
}

function statusSignature(idea) {
  return idea.tickets.map((t) => `${t.key}=${t.dropped ? 'dropped' : ticketStream(t)?.status || 'todo'}`).join('|');
}

/** A status update from ticket states alone: no agent involved. */
export function autoStatus(idea) {
  const rows = idea.tickets.filter((t) => !t.dropped).map((t) => ({ t, s: ticketStream(t) }));
  const done = rows.filter((r) => streamDone(r.s));
  const review = rows.filter((r) => r.s?.status === 'In Code review');
  const blocked = problems(idea).filter((p) => !['review-stalled'].includes(p.kind));
  const active = rows.filter((r) => r.s && !streamDone(r.s) && r.s.status !== 'In Code review' && !blocked.some((b) => b.key === r.t.key));
  const waiting = rows.filter((r) => !r.s);
  const line = (r) => `- ${r.t.key} ${r.t.title}${r.s?.pr?.url ? ` (${r.s.pr.url})` : ''}`;
  const health = blocked.length ? 'at-risk' : 'on-track';
  const parts = [
    `**${done.length} of ${rows.length} tickets done.**`,
    review.length && `**In code review**\n${review.map(line).join('\n')}`,
    active.length && `**In progress**\n${active.map(line).join('\n')}`,
    blocked.length && `**Needs attention**\n${blocked.map((b) => `- ${b.key}: ${b.why}`).join('\n')}`,
    waiting.length && `**Up next**\n${waiting.map(line).join('\n')}`,
  ].filter(Boolean);
  return { health, summary: `${done.length}/${rows.length} done, ${review.length} in review, ${blocked.length} need attention`, update: parts.join('\n\n') };
}

// ---- Damian's check-in ---------------------------------------------------------------------
function ticketTable(idea) {
  return idea.tickets
    .map((t, i) => {
      const s = ticketStream(t);
      const status = t.dropped ? `Dropped (${t.dropped.reason})` : s ? `${s.status}${s.stage ? ` · ${s.stage}` : ''}${s.statusDetail ? ` · ${s.statusDetail}` : ''}` : t.error ? `Could not start: ${t.error}` : 'Not started';
      return `${i}. ${t.key} [${t.lane}] ${t.title} | depends on: ${t.dependsOn.length ? t.dependsOn.join(', ') : '-'} | ${status}${s?.pr?.url ? ` | PR ${s.pr.url}` : ''} | retries: ${t.attempts || 0}${t.addedBy ? ` | added by ${t.addedBy}` : ''}`;
    })
    .join('\n');
}

function recentActivity(t) {
  if (!t.streamId) return '';
  return readActivity(t.streamId)
    .filter((e) => ['error', 'step', 'system', 'agent', 'log-err', 'user'].includes(e.kind))
    .slice(-14)
    .map((e) => `[${e.kind}${e.step ? ` ${e.step}` : ''}] ${String(e.text || '').replace(/\s+/g, ' ').slice(0, 400)}`)
    .join('\n');
}

const ACTIONS = (c) => `Actions you can take (the dashboard carries them out):
- {"type": "retry", "ticket": <index>, "guidance": "..."}: restart a stuck ticket's agent from where it stopped, with guidance on what went wrong and how to proceed. At most ${c.maxRetries} retries per ticket.
- {"type": "rescope", "ticket": <index>, "description": "..."}: rewrite a ticket that has not started yet.
- {"type": "add", "title": "...", "description": "markdown with acceptance criteria", "lane": "features" | "bugs" | "performance", "dependsOn": [indexes]}: add a ticket, for example to split one that is too big or to cover a gap.
- {"type": "drop", "ticket": <index>, "reason": "..."}: drop a ticket that is no longer needed or that your new tickets replace. Tickets that depend on it stop waiting for it.
- {"type": "escalate", "message": "..."}: ask the user for something only a person can do: a decision, a code review, access, a broken CI setup. Escalate rather than retry when another attempt will not help.`;

function checkInPrompt(idea, reason, note, hasSession) {
  const c = deliveryConfig(idea);
  const attention = problems(idea).map((p) => {
    const t = idea.tickets[p.i];
    return `### ${t.key} ${t.title} (${p.why})\n${recentActivity(t) || '(no activity yet)'}`;
  });
  return [
    `You are ${DAMIAN}, the delivery lead for epic ${idea.epic?.key} "${idea.epic?.title}" in ${idea.ghRepo || idea.repo}. Engineering agents work each ticket in its own branch and pull request. You own getting this epic shipped: unblock stuck work, keep the plan honest, and keep the user informed. You never edit code; you act only through the actions below. You are in a read-only checkout of the default branch if you need to look at the code.`,
    `Why you are checking in: ${reason}`,
    note ? `Note from the user: ${note}` : null,
    `## Tickets\n${ticketTable(idea)}`,
    attention.length ? `## Recent activity of tickets that need attention\n${attention.join('\n\n')}` : null,
    hasSession ? null : `## Requirements (by ${PETER})\n${idea.requirements}\n\n## Spec (by ${TRISTAN})\n${idea.spec}`,
    ACTIONS(c),
    'Do nothing when things are on track. Take few, decisive actions.',
    'Output only a JSON object in a ```json fence:\n```json\n{"health": "on-track" | "at-risk" | "off-track", "summary": "one sentence", "update": "short markdown status update for the epic: done, in progress, blocked, what happens next, risks", "actions": []}\n```',
  ].filter(Boolean).join('\n\n');
}

export function parseJson(text) {
  const m = String(text || '').match(/```json\s*([\s\S]*?)```/) || [null, text];
  return JSON.parse(m[1]);
}

const HEALTH = ['on-track', 'at-risk', 'off-track'];

/** Run Damian once: he reviews the epic and acts. */
export async function checkIn(id, { reason = 'You asked for a check-in', note, auto = false } = {}) {
  const idea = getIdea(id);
  if (!idea?.epic) throw Object.assign(new Error('There is no epic to check on yet'), { status: 400 });
  const d = dstate(idea);
  patchDelivery(id, {
    raised: [...new Set([...(d.raised || []), ...problems(idea).map((p) => problemSig(idea, p))])],
    checkIns: [...(d.checkIns || []).filter((t) => hours(t) < 24), ...(auto ? [now()] : [])],
  });
  log(id, { kind: 'step', text: `${DAMIAN} is checking in: ${reason}` });
  try {
    const cur = getIdea(id);
    const reply = await advise(cur, { step: 'Check-in', prompt: checkInPrompt(cur, reason, note, Boolean(cur.sessions?.delivery)), sessionKey: 'delivery', showReply: false });
    const r = parseJson(reply);
    const results = await applyActions(id, Array.isArray(r.actions) ? r.actions : []);
    await postUpdate(id, { health: HEALTH.includes(r.health) ? r.health : 'at-risk', summary: String(r.summary || ''), update: String(r.update || ''), actions: results });
  } catch (err) {
    log(id, { kind: 'error', text: `${DAMIAN}'s check-in failed: ${err.message}` });
  }
}

async function applyActions(id, actions) {
  const results = [];
  for (const a of actions.slice(0, 12)) {
    const idea = getIdea(id);
    const t = Number.isInteger(a.ticket) ? idea.tickets[a.ticket] : null;
    let text;
    try {
      if (a.type === 'retry') text = await retryTicket(idea, a.ticket, String(a.guidance || ''));
      else if (a.type === 'rescope') text = await rescopeTicket(idea, a.ticket, String(a.description || ''));
      else if (a.type === 'add') text = await addTicket(idea, a);
      else if (a.type === 'drop') text = await dropTicket(idea, a.ticket, String(a.reason || 'No longer needed'));
      else if (a.type === 'escalate') text = escalate(id, String(a.message || ''));
      else continue;
      results.push(`✓ ${text}`);
    } catch (err) {
      results.push(`✗ ${a.type}${t ? ` ${t.key}` : ''}: ${err.message}`);
      if (a.type === 'retry' && /retried/.test(err.message)) escalate(id, `${t?.key} is still stuck after ${t?.attempts} retries: ${a.guidance || ''}`);
    }
    log(id, { kind: 'step', text: `${DAMIAN}: ${results.at(-1).slice(2)}` });
  }
  if (results.length) await syncEpicTasks(id).catch(() => {});
  return results;
}

function setTicket(id, i, patch) {
  const idea = getIdea(id);
  const tickets = [...idea.tickets];
  tickets[i] = { ...tickets[i], ...patch };
  update(id, { tickets });
  return tickets[i];
}

async function retryTicket(idea, i, guidance) {
  const t = idea.tickets[i];
  if (!t || t.dropped) throw new Error('no such ticket');
  const c = deliveryConfig(idea);
  if ((t.attempts || 0) >= c.maxRetries) throw new Error(`already retried ${t.attempts} times`);
  const s = ticketStream(t);
  if (!s) {
    setTicket(idea.id, i, { error: null, attempts: (t.attempts || 0) + 1, guidance });
    return `retry ${t.key}: it will be started again`;
  }
  if (isActive(s.id) && s.runtime !== 'cloud') throw new Error('its agent is still running');
  if (FINISHED.includes(s.status)) throw new Error(`it is ${s.status}`);
  setTicket(idea.id, i, { attempts: (t.attempts || 0) + 1 });
  updateStream(s.id, { guidance, status: 'Running', statusDetail: `Retrying with guidance from ${DAMIAN}` });
  if (s.runtime === 'cloud' && s.cloud?.sessionId) {
    await messageFromUser(s.id, `Guidance from ${DAMIAN}, the delivery lead: ${guidance}\n\nPick up from where you stopped and finish the ticket the same way as before.`);
  } else {
    appendActivity(s.id, { kind: 'user', model: DAMIAN, text: `${DAMIAN} (delivery lead): ${guidance}` });
    runWorkflow(s.id).catch((err) => appendActivity(s.id, { kind: 'error', text: err.message }));
  }
  return `retry ${t.key}: ${guidance}`;
}

async function rescopeTicket(idea, i, description) {
  const t = idea.tickets[i];
  if (!t || t.dropped) throw new Error('no such ticket');
  if (t.streamId) throw new Error('it has already started');
  if (!description.trim()) throw new Error('empty description');
  const footer = `\n\n---\nPart of epic ${idea.epic.key}. Rescoped by ${DAMIAN}, the delivery lead.`;
  if (idea.target.type === 'github' && t.number) await github.updateIssueBody(idea.ghRepo, t.number, description + footer);
  else if (idea.target.type === 'jira') await jira.updateDescription(t.key, description + footer);
  setTicket(idea.id, i, { description });
  return `rescope ${t.key}`;
}

async function addTicket(idea, a, extra = {}) {
  const c = deliveryConfig(idea);
  const added = idea.tickets.filter((t) => t.addedBy).length;
  if (added >= c.maxAdded) throw new Error(`already added ${added} tickets (limit ${c.maxAdded})`);
  const t = {
    title: String(a.title || 'New ticket').slice(0, 200),
    description: String(a.description || ''),
    lane: LANE_IDS.includes(a.lane) ? a.lane : 'features',
    dependsOn: [].concat(a.dependsOn || []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d < idea.tickets.length),
  };
  const norm = (x) => x.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const dup = idea.tickets.find((x) => !x.dropped && norm(x.title) === norm(t.title));
  if (dup) throw new Error(`${dup.key} already covers “${t.title}”`);
  const filed = await fileTicket(idea, idea.epic, t, idea.tickets);
  update(idea.id, { tickets: [...getIdea(idea.id).tickets, { ...filed, addedBy: DAMIAN, ...extra }] });
  return `add ${filed.key} ${t.title}`;
}

async function dropTicket(idea, i, reason) {
  const t = idea.tickets[i];
  if (!t || t.dropped) throw new Error('no such ticket');
  const s = ticketStream(t);
  if (streamDone(s)) throw new Error('it is already done');
  if (s && isActive(s.id)) stopStream(s.id);
  const note = `Dropped by ${DAMIAN}, the delivery lead: ${reason}`;
  if (idea.target.type === 'github' && t.number) {
    await github.addComment(idea.ghRepo, t.number, note).catch(() => {});
    await github.closeIssue(idea.ghRepo, t.number).catch(() => {});
  } else if (idea.target.type === 'jira') {
    await jira.addComment(t.key, note).catch(() => {});
  }
  if (s) appendActivity(s.id, { kind: 'step', text: note });
  setTicket(idea.id, i, { dropped: { reason, at: now() } });
  return `drop ${t.key}: ${reason}`;
}

function escalate(id, message) {
  const idea = getIdea(id);
  log(id, { kind: 'escalation', text: message });
  bus.emit('notice', { title: `${DAMIAN} needs you on “${idea.title}”`, text: message });
  return `escalate: ${message}`;
}

/** Record a status update, and post it on the epic when that's turned on. */
async function postUpdate(id, { health, summary, update: body, actions = [] }, { auto = false } = {}) {
  const idea = getIdea(id);
  const entry = { at: now(), health, summary, update: body, actions, by: auto ? 'auto' : DAMIAN };
  patchDelivery(id, { health, updates: [entry, ...(dstate(idea).updates || [])].slice(0, 30) });
  log(id, { kind: 'status', ...entry });
  if (!deliveryConfig(idea).postUpdates || !idea.epic) return;
  const label = { 'on-track': '🟢 On track', 'at-risk': '🟡 At risk', 'off-track': '🔴 Off track' }[health] || health;
  const who = auto ? 'Status update' : `Update from ${DAMIAN}, delivery lead`;
  const text = [`**${who}: ${label}**`, summary, body, actions.length ? `Actions:\n${actions.map((a) => `- ${a}`).join('\n')}` : null, '_Posted by All My Agents_'].filter(Boolean).join('\n\n');
  try {
    if (idea.target.type === 'github' && idea.epic.number) await github.addComment(idea.ghRepo, idea.epic.number, text);
    else if (idea.target.type === 'jira') await jira.addComment(idea.epic.key, text);
  } catch (err) {
    log(id, { kind: 'error', text: `Could not post the update on ${idea.epic.key}: ${err.message}` });
  }
}

// ---- close-out -----------------------------------------------------------------------------
function closeoutPrompt(idea, hasSession) {
  return [
    `You are ${DAMIAN}, the delivery lead. Every ticket of epic ${idea.epic?.key} "${idea.epic?.title}" is merged or dropped. Close it out: check the shipped work against ${PETER}'s requirements.`,
    'You are in a fresh read-only checkout of the default branch, which now includes the merged work. Read the code and tests to verify each numbered requirement; do not take the tickets\' word for it. Never edit files.',
    `## Tickets\n${ticketTable(idea)}`,
    `## Requirements (by ${PETER})\n${idea.requirements}`,
    hasSession ? null : `## Spec (by ${TRISTAN})\n${idea.spec}`,
    'For every gap that matters, propose a follow-up ticket (small, one PR, with acceptance criteria). Leave followUps empty when the epic does what the requirements ask.',
    'Output only a JSON object in a ```json fence:\n```json\n{"summary": "two or three sentences on what shipped", "requirements": [{"requirement": "short restatement", "status": "met" | "partial" | "missing", "evidence": "file paths, tests, or what is missing"}], "followUps": [{"title": "...", "description": "...", "lane": "features" | "bugs" | "performance"}]}\n```',
  ].filter(Boolean).join('\n\n');
}

let closing = new Set();
export async function closeOut(id) {
  if (closing.has(id)) return;
  closing.add(id);
  try {
    update(id, { stage: 'closing' });
    patchDelivery(id, { closeoutError: null });
    log(id, { kind: 'step', text: `${DAMIAN} is checking the shipped work against ${PETER}'s requirements…` });
    const cur = getIdea(id);
    const r = parseJson(await advise(cur, { step: 'Close-out', prompt: closeoutPrompt(cur, Boolean(cur.sessions?.delivery)), sessionKey: 'delivery', showReply: false }));
    const reqs = (Array.isArray(r.requirements) ? r.requirements : []).map((x) => ({
      requirement: String(x.requirement || ''),
      status: ['met', 'partial', 'missing'].includes(x.status) ? x.status : 'partial',
      evidence: String(x.evidence || ''),
    }));
    const followUps = (Array.isArray(r.followUps) ? r.followUps : []).filter((f) => f?.title);
    const c = deliveryConfig(cur);
    const rounds = dstate(cur).followUpRounds || 0;
    const report = { at: now(), summary: String(r.summary || ''), requirements: reqs, followUps, round: rounds + 1 };
    const met = reqs.filter((x) => x.status === 'met').length;

    if (followUps.length && rounds < c.maxFollowUpRounds) {
      const filed = [];
      for (const f of followUps) {
        try { filed.push(await addTicket(getIdea(id), f, { followUp: true })); } catch (err) { log(id, { kind: 'error', text: `Could not file follow-up “${f.title}”: ${err.message}` }); }
      }
      patchDelivery(id, { closeout: report, followUpRounds: rounds + 1 });
      update(id, { stage: 'building' });
      await syncEpicTasks(id).catch(() => {});
      await postUpdate(id, { health: 'at-risk', summary: `Close-out: ${met} of ${reqs.length} requirements met; filed ${filed.length} follow-up ticket(s).`, update: report.summary, actions: filed.map((f) => `✓ ${f}`) });
    } else {
      patchDelivery(id, { closeout: report });
      update(id, { stage: 'done' });
      await syncEpicTasks(id).catch(() => {});
      const open = followUps.length ? ` ${followUps.length} suggested follow-up(s) were not filed (follow-up rounds used up).` : '';
      await postUpdate(id, { health: met === reqs.length ? 'on-track' : 'at-risk', summary: `Shipped. ${met} of ${reqs.length} requirements met.${open}`, update: report.summary });
      log(id, { kind: 'step', text: `✓ Epic ${getIdea(id).epic?.key} closed out` });
    }
  } catch (err) {
    patchDelivery(id, { closeoutError: err.message });
    log(id, { kind: 'error', text: `Close-out failed: ${err.message}` });
  } finally {
    closing.delete(id);
  }
}

export function resetDeliveryAfterRestart() {
  closing = new Set();
}
