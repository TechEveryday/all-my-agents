// Jira Cloud REST client (basic auth with email + API token from .env).
import { env } from './env.js';

function config() {
  const base = env('JIRA_BASE_URL').replace(/\/+$/, '');
  const email = env('JIRA_EMAIL');
  const token = env('JIRA_API_TOKEN');
  if (!base || !email || !token) {
    throw new Error('Jira is not configured: set JIRA_BASE_URL, JIRA_EMAIL and JIRA_API_TOKEN in Settings > Plugins.');
  }
  return { base, auth: Buffer.from(`${email}:${token}`).toString('base64') };
}

export function jiraConfigured() {
  return Boolean(env('JIRA_BASE_URL') && env('JIRA_EMAIL') && env('JIRA_API_TOKEN'));
}

async function jira(pathname, { method = 'GET', body } = {}) {
  const { base, auth } = config();
  const res = await fetch(`${base}${pathname}`, {
    method,
    headers: {
      Authorization: `Basic ${auth}`,
      Accept: 'application/json',
      ...(body ? { 'Content-Type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  if (!res.ok) {
    const msg = data?.errorMessages?.join('; ') || (data?.errors && JSON.stringify(data.errors)) || text.slice(0, 200);
    const err = new Error(`Jira ${method} ${pathname.split('?')[0]} → ${res.status}: ${msg}`);
    err.status = res.status;
    throw err;
  }
  return data;
}

let myself = null;
export async function getMyself() {
  if (!myself) myself = await jira('/rest/api/3/myself');
  return myself;
}

export function defaultJql(projectKey) {
  const project = projectKey ? `project = "${projectKey}" AND ` : '';
  return `${project}statusCategory != Done AND (assignee is EMPTY OR assignee = currentUser()) ORDER BY Rank ASC`;
}

export async function searchIssues(jql) {
  const fields = 'summary,assignee,status,issuetype,priority,labels';
  const qs = new URLSearchParams({ jql, fields, maxResults: '100' });
  let data;
  try {
    data = await jira(`/rest/api/3/search/jql?${qs}`);
  } catch (err) {
    if (err.status !== 404) throw err;
    data = await jira(`/rest/api/3/search?${qs}`); // older Jira deployments
  }
  const { base } = config();
  return (data.issues || []).map((i) => ({
    key: i.key,
    summary: i.fields.summary,
    assignee: i.fields.assignee?.displayName || '',
    status: i.fields.status?.name || '',
    issueType: i.fields.issuetype?.name || '',
    priority: i.fields.priority?.name || '',
    labels: i.fields.labels || [],
    url: `${base}/browse/${i.key}`,
  }));
}

export async function assignToMe(key) {
  const me = await getMyself();
  await jira(`/rest/api/3/issue/${encodeURIComponent(key)}/assignee`, { method: 'PUT', body: { accountId: me.accountId } });
}

export async function isDone(key) {
  const issue = await jira(`/rest/api/3/issue/${encodeURIComponent(key)}?fields=status`);
  return issue.fields?.status?.statusCategory?.key === 'done';
}

/** Best effort: move the issue to the first transition named like "In Progress". */
export async function startProgress(key) {
  const { transitions = [] } = await jira(`/rest/api/3/issue/${encodeURIComponent(key)}/transitions`);
  const t = transitions.find((x) => /in progress/i.test(x.name) || /in progress/i.test(x.to?.name || ''));
  if (!t) return false;
  await jira(`/rest/api/3/issue/${encodeURIComponent(key)}/transitions`, { method: 'POST', body: { transition: { id: t.id } } });
  return true;
}

/** Plain text from an Atlassian Document Format node (Jira Cloud v3 descriptions and comments). */
export function adfToText(node) {
  if (!node) return '';
  if (typeof node === 'string') return node;
  const kids = (node.content || []).map(adfToText);
  switch (node.type) {
    case 'text': return node.text || '';
    case 'hardBreak': return '\n';
    case 'mention': return node.attrs?.text || '@someone';
    case 'emoji': return node.attrs?.text || node.attrs?.shortName || '';
    case 'inlineCard': case 'blockCard': return node.attrs?.url || '';
    case 'paragraph': case 'heading': return `${node.type === 'heading' ? '#'.repeat(node.attrs?.level || 2) + ' ' : ''}${kids.join('')}\n\n`;
    case 'codeBlock': return `\`\`\`\n${kids.join('')}\n\`\`\`\n\n`;
    case 'blockquote': return kids.join('').split('\n').map((l) => (l ? `> ${l}` : l)).join('\n');
    case 'bulletList': case 'orderedList':
      return kids.map((k, i) => `${node.type === 'orderedList' ? `${i + 1}.` : '-'} ${k.trim().replace(/\n/g, '\n  ')}`).join('\n') + '\n\n';
    case 'listItem': return kids.join('');
    case 'tableRow': return `| ${kids.map((k) => k.trim().replace(/\n+/g, ' ')).join(' | ')} |\n`;
    case 'table': return kids.join('') + '\n';
    case 'rule': return '---\n\n';
    default: return kids.join('');
  }
}

/** One issue with its description and latest comments, as plain text. */
export async function getIssue(key) {
  const fields = 'summary,description,status,issuetype,priority,assignee,reporter,labels,comment';
  const i = await jira(`/rest/api/3/issue/${encodeURIComponent(key)}?fields=${fields}`);
  const { base } = config();
  const f = i.fields || {};
  return {
    key: i.key,
    summary: f.summary || '',
    url: `${base}/browse/${i.key}`,
    type: f.issuetype?.name || '',
    status: f.status?.name || '',
    priority: f.priority?.name || '',
    assignee: f.assignee?.displayName || '',
    reporter: f.reporter?.displayName || '',
    labels: f.labels || [],
    description: adfToText(f.description).trim(),
    comments: (f.comment?.comments || []).slice(-30).map((c) => ({ author: c.author?.displayName || '', created: c.created, body: adfToText(c.body).trim() })),
  };
}
