#!/usr/bin/env node
// Prefetch for the Plan step: write the ticket (description + comments) to
// ./.all-my-agents/TICKET.md so the agent reads a file instead of querying
// Jira or GitHub itself. Uses the app's own Jira/GitHub clients and .env.
// Env (set by All My Agents): AMA_TICKET_TYPE, AMA_TICKET_KEY, AMA_TICKET_SUMMARY,
//   AMA_TICKET_URL, AMA_TICKET_DESCRIPTION, AMA_TICKET_ISSUE_REPO, AMA_TICKET_NUMBER, AMA_WORKTREE
import fs from 'node:fs';
import path from 'node:path';
import * as jira from '../server/jira.js';
import * as github from '../server/github.js';

const e = process.env;
const worktree = e.AMA_WORKTREE || process.cwd();
const out = path.join(worktree, '.all-my-agents', 'TICKET.md');

async function load() {
  if (e.AMA_TICKET_TYPE === 'jira') return jira.getIssue(e.AMA_TICKET_KEY);
  if (e.AMA_TICKET_TYPE === 'github' && e.AMA_TICKET_ISSUE_REPO && e.AMA_TICKET_NUMBER) return github.getIssue(e.AMA_TICKET_ISSUE_REPO, e.AMA_TICKET_NUMBER);
  // "Other" tasks and PR streams: everything known is already in the stream.
  return { key: e.AMA_TICKET_KEY, summary: e.AMA_TICKET_SUMMARY, url: e.AMA_TICKET_URL, description: e.AMA_TICKET_DESCRIPTION || '', comments: [] };
}

function render(t) {
  const meta = [
    ['Link', t.url], ['Type', t.type], ['Status', t.status], ['Priority', t.priority],
    ['Assignee', t.assignee], ['Reporter', t.reporter], ['Labels', t.labels?.join(', ')],
  ].filter(([, v]) => v).map(([k, v]) => `- **${k}:** ${v}`);
  const comments = (t.comments || []).map((c) => `### ${c.author || 'unknown'}${c.created ? ` (${c.created.slice(0, 10)})` : ''}\n\n${c.body}`);
  return [
    `# ${t.key}: ${t.summary}`,
    meta.join('\n'),
    `## Description\n\n${t.description || '_No description._'}`,
    comments.length ? `## Comments\n\n${comments.join('\n\n')}` : '',
    `_Fetched by scripts/fetch-ticket.mjs at ${new Date().toISOString()}._`,
  ].filter(Boolean).join('\n\n') + '\n';
}

try {
  const ticket = await load();
  fs.mkdirSync(path.dirname(out), { recursive: true });
  fs.writeFileSync(out, render(ticket));
  console.log(`Wrote ${out} (${ticket.description ? 'with' : 'no'} description, ${ticket.comments?.length || 0} comment(s))`);
} catch (err) {
  console.error(`Could not fetch ${e.AMA_TICKET_KEY}: ${err.message}`);
  process.exit(1);
}
