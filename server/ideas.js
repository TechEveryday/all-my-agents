// Ideas → shipped code:
//   1. Chat with Peter, the product manager, about an idea; he vets it (build / refine / drop).
//   2. Peter writes the epic's product requirements.
//   3. Tristan, the tech lead, writes a technical spec from the requirements and the codebase; you approve it.
//   4. On approval Damian, the delivery lead, plans the tickets, and code creates the epic and tickets
//      (GitHub issues, Jira, or local tasks).
//   5. The engineering team (normal streams, each in its own worktree) works the tickets,
//      respecting their dependencies.
// Peter, Tristan and Damian run on this machine, read-only, because their replies come back into the
// dashboard. Engineering streams run wherever Settings › Run agents in says (cloud by default).
import crypto from 'node:crypto';
import path from 'node:path';
import { state, save, appendActivity, readActivity, getStream, updateStream, LANES } from './store.js';
import { bus } from './events.js';
import { readOnlyWorktree, githubSlug } from './git.js';
import { expandHome } from './paths.js';
import { runAgent } from './harness.js';
import { isActive, stopStream, FINISHED } from './workflow.js';
import { claim, addOther } from './todos.js';
import * as github from './github.js';
import * as jira from './jira.js';

export const PETER = 'Peter';     // product manager
export const TRISTAN = 'Tristan'; // tech lead
export const DAMIAN = 'Damian';   // delivery lead
const STAGES = ['chatting', 'requirements', 'spec', 'approved', 'planning', 'building', 'done', 'dropped'];

const ideaStream = (id) => `idea-${id}`;
const now = () => new Date().toISOString();
const ideas = () => (state.ideas ||= []);
export const getIdea = (id) => ideas().find((i) => i.id === id);

function update(id, patch) {
  const idea = getIdea(id);
  if (!idea) return null;
  Object.assign(idea, patch, { updatedAt: now() });
  save();
  bus.emit('idea', publicIdea(idea));
  return idea;
}

const log = (id, entry) => appendActivity(ideaStream(id), entry);

export function publicIdea(i) {
  return { ...i, busy: isActive(ideaStream(i.id)), running: i.running || null };
}

function advisorModel() {
  const m = state.autopilot?.pm?.model || 'claude:opus';
  return m.startsWith('claude:') ? m : 'claude:opus';
}

/** Fresh read-only checkout for the advisors. */
async function checkout(idea) {
  const repoPath = path.join(expandHome(state.settings.reposRoot), idea.repo);
  const { wt, base } = await readOnlyWorktree({ repoPath, worktreesRoot: state.settings.worktreesRoot, name: 'advisors' });
  return { wt, base, repoPath };
}

// ---- prompts ------------------------------------------------------------------------
const VERDICT = '```verdict\n{"decision": "build" | "refine" | "drop", "confidence": 0.0-1.0, "summary": "one or two sentences", "risks": ["..."], "openQuestions": ["..."]}\n```';

function peterIntro(idea, wt) {
  return [
    `You are ${PETER}, the product manager for ${idea.ghRepo || idea.repo}. You are chatting with the engineer who owns the product, to think through a potential feature.`,
    'Be a real PM: ask sharp clarifying questions, bring in user value, the alternatives, scope, cost against value, risks and what success looks like. Be candid and push back on weak ideas; suggest a better version when you see one.',
    `Ground yourself in the actual product: you are in a read-only checkout of the repository at ${wt}. Read the code, README and docs when it helps. Never edit files, commit, or run commands that change anything.`,
    'Keep replies short and conversational (a few short paragraphs or bullets) unless you are asked for a document.',
    `Whenever you reach a view on whether the idea is worth building, or you are asked to vet it, end your reply with this block, filled in:\n${VERDICT}`,
  ].join('\n\n');
}

const VET = `Vet this idea now as a product decision: user value, fit with the product, cost and complexity against value, risks, and better alternatives. Give your recommendation, then end with the verdict block.`;

const REQUIREMENTS = [
  'Write the product requirements for this epic now, as a markdown document and nothing else (no preamble, no closing remarks).',
  'Use these sections: `# <Epic title>`, `## Problem`, `## Goals`, `## Non-goals`, `## Users and use cases`, `## Requirements` (numbered, each one testable), `## User experience`, `## Success metrics`, `## Risks and open questions`.',
  `Write it for ${TRISTAN} (the tech lead) and the engineers, who were not part of this conversation.`,
].join('\n');

function specPrompt(idea) {
  return [
    `You are ${TRISTAN}, the tech lead for ${idea.ghRepo || idea.repo}. ${PETER}, the product manager, wrote the requirements below. Write the technical spec for the epic below, grounded in this codebase.`,
    'You are in a read-only checkout at the current directory: explore it thoroughly before designing (use parallel subagents for different areas if that helps). Never edit files or commit.',
    'Output only the markdown spec, with these sections: `# Spec: <title>`, `## Summary`, `## Current state` (the relevant code today, with file paths), `## Proposed design` (components, data model, APIs, UI), `## Changes by area` (files and modules to touch), `## Testing strategy`, `## Rollout and migration`, `## Risks and alternatives`, `## Open questions`.',
    '---',
    idea.requirements,
  ].join('\n\n');
}

function planPrompt(idea) {
  return [
    `You are ${DAMIAN}, the delivery lead. ${TRISTAN}, the tech lead, wrote the spec below and the user approved it. Break the approved epic below into implementation tickets for a team of AI engineering agents. Each ticket is worked by its own agent in its own branch and pull request, many at once.`,
    'Rules: every ticket is small enough for one reviewable PR and can be merged on its own; maximize parallelism, and use dependsOn only where one ticket truly needs another merged first; each description gives context, what to change (with file paths from the spec), and an acceptance-criteria checklist. Include tests in the tickets that change behaviour.',
    'You are in a read-only checkout of the codebase; look at it if you need to. Never edit files.',
    'Output only a JSON object in a ```json fence:\n```json\n{"epic": {"title": "...", "summary": "two or three sentences"}, "tickets": [{"title": "...", "description": "markdown", "lane": "features" | "bugs" | "performance", "dependsOn": [0-based indexes of earlier tickets]}]}\n```',
    '---', idea.requirements, '---', idea.spec,
  ].join('\n\n');
}

// ---- parsing -------------------------------------------------------------------------
export function parseVerdict(text) {
  const m = String(text || '').match(/```verdict\s*([\s\S]*?)```/);
  if (!m) return null;
  try {
    const v = JSON.parse(m[1]);
    if (!['build', 'refine', 'drop'].includes(v.decision)) return null;
    return { decision: v.decision, confidence: Number(v.confidence) || null, summary: String(v.summary || ''), risks: [].concat(v.risks || []).map(String), openQuestions: [].concat(v.openQuestions || []).map(String), at: now() };
  } catch {
    return null;
  }
}

/** The markdown document in an agent's reply: from its first H1, without wrapping fences. */
export function extractDoc(text) {
  let t = String(text || '').trim();
  const fenced = t.match(/```(?:markdown|md)?\s*\n([\s\S]*?)\n```\s*$/);
  if (fenced && /^#\s/m.test(fenced[1])) t = fenced[1];
  const h1 = t.search(/^#\s/m);
  return (h1 > 0 ? t.slice(h1) : t).trim();
}

export function parsePlan(text) {
  const m = String(text || '').match(/```json\s*([\s\S]*?)```/) || [null, text];
  const plan = JSON.parse(m[1]);
  if (!plan?.epic?.title || !Array.isArray(plan.tickets) || !plan.tickets.length) throw new Error('The plan has no epic or no tickets');
  plan.tickets = plan.tickets.map((t, i) => ({
    title: String(t.title || `Ticket ${i + 1}`).slice(0, 200),
    description: String(t.description || ''),
    lane: LANES[t.lane] ? t.lane : 'features',
    dependsOn: [].concat(t.dependsOn || []).map(Number).filter((d) => Number.isInteger(d) && d >= 0 && d < i),
  }));
  return plan;
}

// ---- running an advisor ------------------------------------------------------------------
async function advise(idea, { step, prompt, sessionKey, resume = true, showReply = true }) {
  const sid = ideaStream(idea.id);
  if (isActive(sid)) throw Object.assign(new Error('An agent is already working on this idea.'), { status: 409 });
  update(idea.id, { running: step });
  try {
    const { wt } = await checkout(idea);
    const session = resume ? idea.sessions?.[sessionKey] : undefined;
    const fullPrompt = sessionKey === 'peter' && !session ? `${peterIntro(idea, wt)}\n\n---\n\n${prompt}` : prompt;
    log(idea.id, { kind: 'prompt', step, text: fullPrompt });
    const result = await runAgent({
      modelValue: advisorModel(),
      effort: state.autopilot?.pm?.effort || 'high',
      prompt: fullPrompt,
      cwd: wt,
      sessionId: session,
      streamId: sid,
      readOnly: true,
      onActivity: (e) => {
        if (e.kind === 'agent' && !showReply) return; // documents go to their panel, not the chat
        log(idea.id, { ...e, step, who: sessionKey });
      },
    });
    const cur = getIdea(idea.id);
    if (result.sessionId) update(idea.id, { sessions: { ...cur.sessions, [sessionKey]: result.sessionId } });
    if (result.cost != null) update(idea.id, { costUsd: Math.round(((cur.costUsd || 0) + result.cost) * 10000) / 10000 });
    if (result.killed) throw new Error('Stopped');
    if (!result.ok) throw new Error(`${step} failed`);
    return result.text || '';
  } finally {
    update(idea.id, { running: null });
  }
}

function fail(idea, err) {
  log(idea.id, { kind: 'error', text: err.message });
  return null;
}

// ---- public actions ---------------------------------------------------------------------------
export async function createIdea({ repo, text }) {
  if (!repo) throw Object.assign(new Error('Pick the repo this idea is for'), { status: 400 });
  const repoPath = path.join(expandHome(state.settings.reposRoot), repo);
  const idea = {
    id: crypto.randomUUID().slice(0, 8),
    title: text ? text.split('\n')[0].slice(0, 80) : 'New idea',
    repo,
    ghRepo: await githubSlug(repoPath),
    stage: 'chatting',
    sessions: {},
    verdict: null,
    requirements: '',
    spec: '',
    specApprovedAt: null,
    target: defaultTarget(),
    parallel: 3,
    plan: null,
    epic: null,
    tickets: [],
    createdAt: now(),
    updatedAt: now(),
  };
  ideas().unshift(idea);
  save();
  bus.emit('idea', publicIdea(idea));
  if (text?.trim()) chat(idea.id, text).catch(() => {});
  return publicIdea(idea);
}

function defaultTarget() {
  const jiraSrc = state.sources.find((s) => s.type === 'jira' && s.project);
  return jiraSrc && jira.jiraConfigured() ? { type: 'jira', project: jiraSrc.project } : { type: 'github' };
}

export async function chat(id, text) {
  const idea = getIdea(id);
  if (!idea) throw Object.assign(new Error('Unknown idea'), { status: 404 });
  log(id, { kind: 'user', text });
  if (idea.title === 'New idea') update(id, { title: text.split('\n')[0].slice(0, 80) });
  try {
    const reply = await advise(idea, { step: 'Chat', prompt: text, sessionKey: 'peter' });
    const verdict = parseVerdict(reply);
    if (verdict) {
      update(id, { verdict });
      log(id, { kind: 'verdict', verdict });
    }
  } catch (err) {
    fail(idea, err);
  }
}

export const vet = (id) => chat(id, VET);

export async function writeRequirements(id) {
  const idea = getIdea(id);
  log(id, { kind: 'step', text: `${PETER} is writing the epic requirements…` });
  try {
    const doc = extractDoc(await advise(idea, { step: 'Requirements', prompt: REQUIREMENTS, sessionKey: 'peter', showReply: false }));
    const title = doc.match(/^#\s+(.+)$/m)?.[1]?.trim();
    update(id, { requirements: doc, stage: 'requirements', ...(title ? { title: title.slice(0, 100) } : {}) });
    log(id, { kind: 'step', text: `✓ Requirements ready${title ? `: ${title}` : ''}` });
  } catch (err) {
    fail(idea, err);
  }
}

export async function writeSpec(id, feedback) {
  const idea = getIdea(id);
  if (!idea.requirements.trim()) throw Object.assign(new Error('Write the requirements first'), { status: 400 });
  const revising = Boolean(feedback && idea.spec);
  log(id, { kind: 'step', text: revising ? `${TRISTAN} is revising the spec: ${feedback}` : `${TRISTAN} is writing the spec from the requirements and the codebase…` });
  const prompt = revising
    ? `Revise the spec with this feedback and output the full updated spec only (markdown, no preamble).\n\nFeedback: ${feedback}\n\nCurrent spec (it may include edits by the user):\n\n${idea.spec}\n\nCurrent requirements:\n\n${idea.requirements}`
    : specPrompt(idea);
  try {
    const doc = extractDoc(await advise(idea, { step: 'Spec', prompt, sessionKey: 'techLead', resume: revising, showReply: false }));
    update(id, { spec: doc, stage: 'spec', specApprovedAt: null });
    log(id, { kind: 'step', text: revising ? '✓ Spec revised' : '✓ Spec ready for your review' });
  } catch (err) {
    fail(idea, err);
  }
}

export function editIdea(id, patch) {
  const idea = getIdea(id);
  if (!idea) throw Object.assign(new Error('Unknown idea'), { status: 404 });
  const next = {};
  if (typeof patch.title === 'string' && patch.title.trim()) next.title = patch.title.trim().slice(0, 120);
  if (typeof patch.requirements === 'string') next.requirements = patch.requirements;
  if (typeof patch.spec === 'string') { next.spec = patch.spec; next.specApprovedAt = idea.stage === 'spec' ? null : idea.specApprovedAt; }
  if (patch.target?.type) next.target = { type: ['github', 'jira', 'local'].includes(patch.target.type) ? patch.target.type : 'github', project: patch.target.project || '' };
  if (patch.parallel != null) next.parallel = Math.max(1, Math.min(10, Number(patch.parallel) || 3));
  if (patch.stage === 'dropped' || (patch.stage === 'chatting' && idea.stage === 'dropped')) next.stage = patch.stage;
  return publicIdea(update(id, next));
}

/** You approve the spec: Damian plans the tickets, then code files the epic and tickets. */
export async function approveSpec(id) {
  const idea = getIdea(id);
  if (!idea.spec.trim()) throw Object.assign(new Error('There is no spec to approve'), { status: 400 });
  if (idea.epic) throw Object.assign(new Error('The epic was already created'), { status: 409 });
  update(id, { stage: 'planning', specApprovedAt: now() });
  log(id, { kind: 'step', text: `✓ Spec approved → ${DAMIAN} is planning the epic and tickets…` });
  try {
    const plan = parsePlan(await advise(getIdea(id), { step: 'Plan', prompt: planPrompt(getIdea(id)), sessionKey: 'delivery', resume: false, showReply: false }));
    update(id, { plan });
    log(id, { kind: 'step', text: `Plan: "${plan.epic.title}" with ${plan.tickets.length} ticket(s)` });
    await fileEpic(id);
  } catch (err) {
    update(id, { stage: 'spec' });
    fail(getIdea(id), err);
  }
}

/** Plain code: create the epic and its tickets where the idea's target says. */
async function fileEpic(id) {
  const idea = getIdea(id);
  const { plan, target } = idea;
  const epicBody = [plan.epic.summary, '## Requirements', idea.requirements, '## Technical spec', idea.spec].join('\n\n').slice(0, 60000);
  const created = [];
  let epic;

  if (target.type === 'github') {
    if (!idea.ghRepo) throw new Error(`${idea.repo} has no GitHub remote; pick Jira or local tasks instead`);
    await github.ensureLabel(idea.ghRepo, 'epic', '3e4b9e');
    await github.ensureLabel(idea.ghRepo, 'ama-epic', '6f42c1');
    for (const l of ['bug', 'performance', 'feature']) await github.ensureLabel(idea.ghRepo, l).catch(() => {});
    epic = await github.createIssue(idea.ghRepo, { title: plan.epic.title, body: epicBody, labels: ['epic'] });
    for (const [i, t] of plan.tickets.entries()) {
      const deps = t.dependsOn.map((d) => created[d] && `${created[d].key} ${created[d].title}`).filter(Boolean);
      const body = [t.description, `---\nPart of epic ${epic.key}.${deps.length ? ` Depends on: ${deps.join(', ')}.` : ''}`].join('\n\n');
      const label = { bugs: 'bug', performance: 'performance', features: 'feature' }[t.lane];
      const issue = await github.createIssue(idea.ghRepo, { title: t.title, body, labels: ['ama-epic', label] });
      created.push({ ...t, ...issue, index: i });
    }
    const tasks = created.map((t) => `- [ ] ${t.key} ${t.title}`).join('\n');
    await github.updateIssueBody(idea.ghRepo, epic.number, `${epicBody.slice(0, 55000)}\n\n## Tickets\n\n${tasks}`);
  } else if (target.type === 'jira') {
    if (!target.project) throw new Error('Pick the Jira project for the epic');
    epic = await jira.createIssue({ project: target.project, summary: plan.epic.title, description: epicBody, types: ['Epic'] });
    for (const [i, t] of plan.tickets.entries()) {
      const deps = t.dependsOn.map((d) => created[d]?.key).filter(Boolean);
      const description = `${t.description}\n\nPart of epic ${epic.key}.${deps.length ? ` Depends on: ${deps.join(', ')}.` : ''}`;
      const issue = await jira.createIssue({ project: target.project, summary: t.title, description, types: [t.lane === 'bugs' ? 'Bug' : 'Story', 'Task'], parent: epic.key });
      created.push({ ...t, ...issue, index: i });
    }
  } else {
    epic = { key: `EPIC-${idea.id}`, url: '' };
    for (const [i, t] of plan.tickets.entries()) {
      const deps = t.dependsOn.map((d) => created[d]?.key).filter(Boolean);
      const todo = addOther({ summary: t.title, description: `${t.description}\n\nPart of ${plan.epic.title}.${deps.length ? ` Depends on: ${deps.join(', ')}.` : ''}`, repo: idea.repo });
      todo.lane = t.lane;
      created.push({ ...t, key: todo.key, url: '', todoId: todo.id, index: i });
    }
  }

  update(id, { epic: { ...epic, title: plan.epic.title }, tickets: created.map((t) => ({ ...t, streamId: null })), stage: 'building' });
  log(id, { kind: 'step', text: `✓ Created epic ${epic.key} and ${created.length} ticket(s) → engineering picks them up` });
  buildTick().catch(() => {});
}

// ---- engineering: claim ready tickets -----------------------------------------------------------
function queueItem(idea, t) {
  const base = { summary: t.title, description: t.description, lane: t.lane, epicId: idea.id, repo: idea.repo };
  if (idea.target.type === 'github') {
    return { ...base, id: `epic:${idea.id}:${t.key}`, key: `${idea.repo}${t.key}`, url: t.url, type: 'github', number: t.number, sourceId: `epic:${idea.id}`, src: { type: 'github', repo: idea.ghRepo, localRepo: idea.repo } };
  }
  if (idea.target.type === 'jira') {
    return { ...base, id: `epic:${idea.id}:${t.key}`, key: t.key, url: t.url, type: 'jira', sourceId: `epic:${idea.id}`, src: { type: 'jira', localRepo: idea.repo } };
  }
  const todo = state.otherTodos.find((x) => x.id === t.todoId) || {};
  return { ...todo, ...base, id: t.todoId, key: t.key, type: 'other', sourceId: 'other' };
}

const streamDone = (s) => s && ['Merged', 'Done'].includes(s.status);
const streamOpen = (s) => s && !FINISHED.includes(s.status);

let building = false;
/** For each epic being built, claim the tickets whose dependencies have merged, a few at a time. */
export async function buildTick() {
  if (building) return;
  building = true;
  try {
    for (const idea of ideas().filter((i) => i.stage === 'building')) {
      const streams = idea.tickets.map((t) => (t.streamId ? getStream(t.streamId) : null));
      if (idea.tickets.length && streams.every(streamDone)) {
        update(idea.id, { stage: 'done' });
        log(idea.id, { kind: 'step', text: `✓ Every ticket of ${idea.epic?.key} is done` });
        continue;
      }
      let running = streams.filter(streamOpen).length;
      for (const [i, t] of idea.tickets.entries()) {
        if (running >= (idea.parallel || 3)) break;
        if (t.streamId) continue;
        if (!t.dependsOn.every((d) => streamDone(streams[d]))) continue;
        const item = queueItem(idea, t);
        // Someone claimed it by hand already: adopt that stream.
        const existing = state.streams.find((s) => s.ticket.id === item.id || (t.url && s.ticket.url === t.url));
        if (existing) {
          idea.tickets[i] = { ...t, streamId: existing.id };
          if (streamOpen(existing)) running++;
          continue;
        }
        try {
          const stream = await claim(item, { repo: idea.repo });
          idea.tickets[i] = { ...t, streamId: stream.id };
          updateStream(stream.id, { epic: { id: idea.id, key: idea.epic?.key, title: idea.epic?.title } });
          appendActivity(stream.id, { kind: 'system', step: 'Claim', text: `Picked up for epic ${idea.epic?.key}: ${idea.epic?.title}` });
          log(idea.id, { kind: 'step', text: `▶ Engineering started ${t.key} ${t.title}` });
          running++;
        } catch (err) {
          log(idea.id, { kind: 'error', text: `Could not start ${t.key}: ${err.message}` });
          idea.tickets[i] = { ...t, error: err.message };
        }
      }
      update(idea.id, { tickets: [...idea.tickets] });
    }
  } finally {
    building = false;
  }
}

/** Tickets that belong to an epic: Autopilot's lanes leave these to the epic's own runner. */
export function epicTicketRefs() {
  const refs = new Set();
  for (const i of ideas()) for (const t of i.tickets || []) [t.url, t.todoId].filter(Boolean).forEach((r) => refs.add(r));
  return refs;
}

/** After a restart nothing is running: clear stale flags, and put an interrupted plan back to review. */
export function resetAfterRestart() {
  let changed = false;
  for (const i of ideas()) {
    if (i.running) { i.running = null; changed = true; }
    if (i.stage === 'planning' && !i.epic) { i.stage = 'spec'; changed = true; }
  }
  if (changed) save();
}

export function listIdeas() {
  return ideas().map(publicIdea);
}

export function ideaDetail(id) {
  const idea = getIdea(id);
  if (!idea) throw Object.assign(new Error('Unknown idea'), { status: 404 });
  return {
    idea: publicIdea(idea),
    messages: readActivity(ideaStream(id)),
    streams: idea.tickets.map((t) => (t.streamId ? getStream(t.streamId) : null)).filter(Boolean).map((s) => ({ id: s.id, status: s.status, stage: s.stage, pr: s.pr, key: s.ticket.key })),
  };
}

export function stopIdea(id) {
  return stopStream(ideaStream(id));
}

export function removeIdea(id) {
  stopIdea(id);
  state.ideas = ideas().filter((i) => i.id !== id);
  save();
  bus.emit('idea-removed', { id });
}

export { STAGES };
