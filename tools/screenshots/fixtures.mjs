// Made-up demo data for README screenshots. Every /api call is answered from
// here, so no real tickets, PRs, paths or tokens ever appear in the images.

const now = Date.now();
const ago = (min) => new Date(now - min * 60 * 1000).toISOString();
const WT = '/Users/you/.all-my-agents/worktrees';

export const steps = [
  { id: 'plan', title: 'Plan', description: 'Create a plan to implement the claimed ticket.', runs: 'skill', skill: '', script: '', model: 'claude:opus', model2: '', effort: 'high', skip: false },
  { id: 'implement', title: 'Implement', description: 'Execute the plan and commit the work.', runs: 'skill', skill: '', script: '', model: 'claude:opus', model2: '', effort: 'high', skip: false },
  { id: 'review', title: 'Review', description: 'Local review of the branch by both Claude and Cursor.', runs: 'skill', skill: 'code-review', script: '', model: 'claude:opus', model2: 'cursor:auto', effort: 'high', skip: false },
  { id: 'fix', title: 'Fix findings', description: 'Validate each review finding, then fix the ones that hold up.', runs: 'skill', skill: '', script: '', model: 'claude:opus', model2: '', effort: 'medium', skip: false },
  { id: 'validate', title: 'Validation', description: 'Run the tests and make sure the branch builds as is.', runs: 'script', skill: '', script: 'npm test && npm run build', model: 'claude:sonnet', model2: '', effort: 'medium', skip: false },
  { id: 'create-pr', title: 'Create PR', description: 'Push the branch and open a pull request.', runs: 'script', skill: '', script: 'scripts/create-pr.sh', model: 'claude:sonnet', model2: '', effort: 'low', skip: false },
  { id: 'watch-pr', title: 'Watch PR', description: 'Poll the PR until every check is green and it can be merged.', runs: 'script', skill: '', script: 'scripts/watch-pr.sh', model: 'claude:sonnet', model2: '', effort: 'low', skip: false, scriptOnly: true },
  { id: 'pr-feedback', title: 'Resolve PR Feedback', description: 'Address feedback from pipeline jobs, bots and humans.', runs: 'skill', skill: '', script: '', model: 'claude:opus', model2: '', effort: 'high', skip: false },
];

const cloudUrl = (id) => `https://claude.ai/code/session_01${id}`;
const streams = [
  {
    id: 's-bug-7c1f',
    ticket: { id: 'hunt:BUG-7c1f', key: 'BUG-7c1f', summary: 'Refund totals double-count partial captures', url: '', type: 'hunt' },
    repoName: 'payments-api', ghRepo: 'acme/payments-api', branch: 'feature/bugs-7c1f', base: 'main', worktreePath: `${WT}/payments-api/bug-7c1f`,
    stepIndex: 0, stage: 'Resolve PR Feedback', status: 'Running', statusDetail: 'Cloud session is addressing feedback', runtime: 'cloud', lane: 'bugs', autopilot: true,
    cloud: { phase: 'working', sessionId: 'session_01Bug7c1f', url: cloudUrl('Bug7c1f') }, pr: { number: 322, url: 'https://github.com/acme/payments-api/pull/322' },
    feedbackLoops: 1, updatedAt: ago(3),
  },
  {
    id: 's-perf-21aa',
    ticket: { id: 'hunt:PERF-21aa', key: 'PERF-21aa', summary: 'Performance hunt in web-app', url: '', type: 'hunt' },
    repoName: 'web-app', ghRepo: 'acme/web-app', branch: 'feature/performance-21aa', base: 'main', worktreePath: `${WT}/web-app/perf-21aa`,
    stepIndex: 0, stage: 'Cloud agent', status: 'Running', statusDetail: 'Working in a cloud session', runtime: 'cloud', lane: 'performance', autopilot: true,
    cloud: { phase: 'working', sessionId: 'session_01Perf21aa', url: cloudUrl('Perf21aa') }, updatedAt: ago(9),
  },
  {
    id: 's-63',
    ticket: { id: 'autopilot:web-app:#66', key: 'web-app#66', summary: 'Saved carts: restore on sign-in across devices', url: 'https://github.com/acme/web-app/issues/66', type: 'github' },
    repoName: 'web-app', ghRepo: 'acme/web-app', branch: 'feature/web-app-66-saved-carts', base: 'main', worktreePath: `${WT}/web-app/web-app-66`,
    stepIndex: 0, stage: 'Cloud agent', status: 'Running', statusDetail: 'Working in a cloud session', runtime: 'cloud', lane: 'features', autopilot: true,
    cloud: { phase: 'working', sessionId: 'session_01Web66', url: cloudUrl('Web66') }, updatedAt: ago(21),
  },
  {
    id: 's-398',
    ticket: { id: 'jira:PAY-398', key: 'PAY-398', summary: 'Retry payout webhooks with exponential backoff', url: 'https://example.atlassian.net/browse/PAY-398', type: 'jira' },
    repoName: 'payments-api', ghRepo: 'acme/payments-api', branch: 'feature/pay-398-retry-payout-webhooks', base: 'main',
    worktreePath: `${WT}/payments-api/pay-398`, stepIndex: 1, stage: 'Implement', status: 'Running', statusDetail: '', runtime: 'local', lane: 'features',
    costUsd: 2.14, costByStep: { Plan: 0.61, Implement: 1.53 }, model: 'claude:opus',
    app: { running: true, url: 'http://localhost:51873', command: 'npm run dev', port: 51873 }, updatedAt: ago(1),
  },
  {
    id: 's-401',
    ticket: { id: 'jira:PAY-401', key: 'PAY-401', summary: 'Show refund status on the order timeline', url: 'https://example.atlassian.net/browse/PAY-401', type: 'jira' },
    repoName: 'web-app', ghRepo: 'acme/web-app', branch: 'feature/pay-401-refund-status-timeline', base: 'main',
    worktreePath: `${WT}/web-app/pay-401`, stepIndex: 6, stage: 'Watch PR', status: 'In Code review', statusDetail: 'Checks green, waiting on review/merge', runtime: 'cloud', lane: 'features',
    cloud: { phase: 'review', sessionId: 'session_01Demo401', url: 'https://claude.ai/code/session_01Demo401' },
    pr: { number: 128, url: 'https://github.com/acme/web-app/pull/128' },
    costUsd: 4.87, costByStep: { Plan: 0.58, Implement: 2.31, Review: 0.97, 'Fix findings': 0.66, Validation: 0.35 }, updatedAt: ago(42),
  },
  {
    id: 's-57',
    ticket: { id: 'gh:web-app#57', key: 'web-app#57', summary: 'Date picker ignores the user locale', url: 'https://github.com/acme/web-app/issues/57', type: 'github' },
    repoName: 'web-app', ghRepo: 'acme/web-app', branch: 'feature/web-app-57-date-picker-locale', base: 'main',
    worktreePath: `${WT}/web-app/web-app-57`, stepIndex: 4, stage: 'Validation', status: 'Needs attention', statusDetail: 'Validation failed', runtime: 'local', lane: 'bugs',
    costUsd: 1.12, costByStep: { Plan: 0.31, Implement: 0.81 }, costUnknownRuns: 1, updatedAt: ago(18),
  },
  {
    id: 's-377',
    ticket: { id: 'jira:PAY-377', key: 'PAY-377', summary: 'Idempotency keys for card captures', url: 'https://example.atlassian.net/browse/PAY-377', type: 'jira' },
    repoName: 'payments-api', ghRepo: 'acme/payments-api', branch: 'feature/pay-377-idempotency-keys', base: 'main',
    worktreePath: `${WT}/payments-api/pay-377`, worktreeRemoved: true, stepIndex: 8, stage: 'Complete', status: 'Merged', statusDetail: '', lane: 'features',
    pr: { number: 311, url: 'https://github.com/acme/payments-api/pull/311' },
    costUsd: 6.02, costByStep: { Plan: 0.72, Implement: 2.94, Review: 1.08, 'Fix findings': 0.61, Validation: 0.22, 'Resolve PR Feedback': 0.45 }, updatedAt: ago(60 * 26),
  },
];

const pmStreams = ['payments-api', 'web-app'].map((repo, i) => ({
  id: `pm-${repo}`, kind: 'pm', ticket: { id: `pm:${repo}`, key: 'PM', summary: `Product manager · ${repo}`, type: 'pm' },
  repoName: repo, ghRepo: `acme/${repo}`, branch: 'ama-pm', stage: 'Product manager', status: 'Idle', runtime: 'cloud',
  statusDetail: `Cloud review started ${i ? '3h' : '7h'} ago`, cloud: { sessionId: `session_01Pm${i}`, url: cloudUrl(`Pm${i}`) }, updatedAt: ago(i ? 180 : 420),
}));
streams.push(...pmStreams);

const t = (min, entry) => ({ ts: ago(min), ...entry });
const activity = {
  's-bug-7c1f': [
    t(95, { kind: 'step', step: 'Claim', text: 'Autopilot: Bugs lane hunting in payments-api' }),
    t(95, { kind: 'system', step: 'Claim', text: 'git worktree add -b feature/bugs-7c1f …/payments-api/bug-7c1f origin/main' }),
    t(95, { kind: 'system', step: 'Claim', text: 'git push -u origin feature/bugs-7c1f' }),
    t(94, { kind: 'step', step: 'Cloud agent', text: '▶ Cloud agent (chief of staff)' }),
    t(94, { kind: 'system', step: 'Cloud agent', text: '$ claude --cloud … (feature/bugs-7c1f)' }),
    t(94, { kind: 'step', step: 'Cloud agent', text: `☁ Cloud session started: ${cloudUrl('Bug7c1f')}` }),
    t(41, { kind: 'step', step: 'Cloud agent', text: '✓ Cloud session finished (9e41c2a)' }),
    t(41, { kind: 'step', step: 'Create PR', text: '▶ Create PR' }),
    t(41, { kind: 'system', step: 'Create PR', text: '$ scripts/create-pr.sh' }),
    t(40, { kind: 'step', step: 'Create PR', text: 'Pull request #322: https://github.com/acme/payments-api/pull/322' }),
    t(40, { kind: 'step', step: 'Watch PR', text: '▶ Watch PR' }),
    t(40, { kind: 'system', step: 'Watch PR', text: '$ scripts/watch-pr.sh' }),
    t(31, { kind: 'log', step: 'Watch PR', text: 'state=OPEN mergeable=MERGEABLE mergeState=UNSTABLE review=NONE pending=0 failing=integration-tests' }),
    t(31, { kind: 'error', step: 'Watch PR', text: 'exit 1' }),
    t(31, { kind: 'step', step: 'Resolve PR Feedback', text: '▶ Resolve PR Feedback (attempt 1)' }),
    t(31, { kind: 'system', step: 'Resolve PR Feedback', text: '$ scripts/fetch-pr-feedback.sh' }),
    t(30, { kind: 'log', step: 'Resolve PR Feedback', text: 'Wrote .all-my-agents/PR_FEEDBACK.md (1 failing check, 2 unresolved review threads)' }),
    t(30, { kind: 'step', step: 'Resolve PR Feedback', text: `☁ Feedback sent to ${cloudUrl('Bug7c1f')}` }),
    t(12, { kind: 'user', step: 'Chat', model: 'cloud', text: 'Also add a regression test for a capture that is refunded twice.' }),
    t(12, { kind: 'system', step: 'Chat', text: `☁ Sent to ${cloudUrl('Bug7c1f')}` }),
    t(3, { kind: 'system', step: 'Cloud agent', text: 'Cloud session pushed 4b07d19' }),
  ],
  's-398': [
    t(14, { kind: 'step', step: 'Claim', text: 'Claiming PAY-398: Retry payout webhooks with exponential backoff' }),
    t(14, { kind: 'system', step: 'Claim', text: 'git worktree add -b feature/pay-398-retry-payout-webhooks …/payments-api/pay-398 origin/main' }),
    t(14, { kind: 'system', step: 'Claim', text: 'Assigned PAY-398 to you in Jira · Moved PAY-398 to In Progress' }),
    t(13, { kind: 'step', step: 'Plan', text: '▶ Plan' }),
    t(13, { kind: 'system', step: 'Plan', text: 'Running Claude Code (opus, high)' }),
    t(13, { kind: 'tool', step: 'Plan', text: 'Grep: deliverPayoutWebhook' }),
    t(12, { kind: 'tool', step: 'Plan', text: 'Read: src/webhooks/payouts.ts' }),
    t(12, { kind: 'tool', step: 'Plan', text: 'Write: .all-my-agents/PLAN.md' }),
    t(11, { kind: 'agent', step: 'Plan', model: 'claude:opus', text: 'Plan written to .all-my-agents/PLAN.md:\n1. Wrap deliverPayoutWebhook in a retry helper (5 attempts, 2ˣ backoff with jitter, max 5 min).\n2. Retry only on network errors and 5xx; 4xx goes straight to the dead-letter table.\n3. Persist attempt count on webhook_deliveries so restarts resume.\n4. Tests for the backoff schedule and the 4xx short-circuit.' }),
    t(11, { kind: 'system', step: 'Plan', text: 'Agent finished · 94s · $0.61' }),
    t(11, { kind: 'step', step: 'Plan', text: '✓ Plan done' }),
    t(10, { kind: 'step', step: 'Implement', text: '▶ Implement' }),
    t(10, { kind: 'system', step: 'Implement', text: 'Running Claude Code (opus, high) · resumed session' }),
    t(9, { kind: 'tool', step: 'Implement', text: 'Edit: src/webhooks/retry.ts' }),
    t(8, { kind: 'tool', step: 'Implement', text: 'Edit: src/webhooks/payouts.ts' }),
    t(7, { kind: 'tool', step: 'Implement', text: 'Bash: npx prisma migrate dev --name webhook_attempts' }),
    t(6, { kind: 'step', step: 'App', text: '$ npm run dev  (PORT=51873)' }),
    t(6, { kind: 'system', step: 'App', text: 'App is up at http://localhost:51873' }),
    t(4, { kind: 'user', step: 'Chat', model: 'claude:opus', text: 'Make sure the dead-letter rows include the last response body.' }),
    t(4, { kind: 'agent', step: 'Implement', model: 'claude:opus', text: 'Good call — I added last_response_body (truncated to 4 KB) to webhook_dead_letters and a test that asserts it is stored for a 422.' }),
    t(2, { kind: 'tool', step: 'Implement', text: 'Bash: npm test -- webhooks' }),
    t(1, { kind: 'agent', step: 'Implement', model: 'claude:opus', text: '18 tests pass. Committing: "PAY-398: retry payout webhooks with exponential backoff".' }),
  ],
};

const todos = [
  { id: 'jira:PAY-412', sourceId: 'jira', type: 'jira', key: 'PAY-412', summary: 'Export settlements as CSV from the admin dashboard', assignee: '', status: 'To Do' },
  { id: 'jira:PAY-415', sourceId: 'jira', type: 'jira', key: 'PAY-415', summary: 'Rate-limit the public quotes endpoint', assignee: '', status: 'To Do' },
  { id: 'jira:PAY-409', sourceId: 'jira', type: 'jira', key: 'PAY-409', summary: 'Flaky test: ledger reconciliation at month end', assignee: 'Sam Rivera', status: 'In Progress' },
  { id: 'gh:web-app#61', sourceId: 'gh-web', type: 'github', key: 'web-app#61', summary: 'Dark mode contrast on disabled buttons', assignee: '' },
  { id: 'gh:web-app#63', sourceId: 'gh-web', type: 'github', key: 'web-app#63', summary: 'Keyboard focus is lost after closing the cart drawer', assignee: '' },
  { id: 'gh:web-app#68', sourceId: 'gh-web', type: 'github', key: 'web-app#68', summary: 'Lazy-load the order history charts', assignee: '', lane: 'performance', proposal: true },
  { id: 'other:1', sourceId: 'other', type: 'other', key: 'OTHER-3', summary: 'Bump Node to 22 in CI images', assignee: 'you', repo: 'web-app' },
].map((i) => ({ lane: /test|flaky|lost|contrast/i.test(i.summary) ? 'bugs' : /rate-limit|lazy/i.test(i.summary) ? 'performance' : 'features', ...i, url: i.type === 'jira' ? `https://example.atlassian.net/browse/${i.key}` : i.type === 'github' ? `https://github.com/acme/web-app/issues/${i.key.split('#')[1]}` : '' }));

const pr = (o) => ({ isDraft: false, base: 'main', checks: 'SUCCESS', reviewDecision: null, mergeable: 'MERGEABLE', mergeState: 'CLEAN', ...o, id: `${o.repo}#${o.number}`, url: `https://github.com/${o.repo}/pull/${o.number}` });
const prs = {
  mine: [
    pr({ repo: 'acme/web-app', number: 128, title: 'PAY-401: Show refund status on the order timeline', branch: 'feature/pay-401-refund-status-timeline', author: 'you', updatedAt: ago(42), reviewDecision: 'REVIEW_REQUIRED', mergeState: 'BLOCKED' }),
    pr({ repo: 'acme/payments-api', number: 315, title: 'PAY-390: Move FX rates to the pricing service', branch: 'feature/pay-390-fx-rates', author: 'you', updatedAt: ago(60 * 3), reviewDecision: 'APPROVED' }),
    pr({ repo: 'acme/payments-api', number: 309, title: 'PAY-366: Drop the legacy v1 refunds route', branch: 'feature/pay-366-drop-v1-refunds', author: 'you', updatedAt: ago(60 * 27), mergeable: 'CONFLICTING', mergeState: 'DIRTY' }),
  ],
  reviewRequested: [
    pr({ repo: 'acme/web-app', number: 131, title: 'Checkout: remember the last used payment method', branch: 'sam/remember-payment-method', author: 'sam-rivera', updatedAt: ago(25), checks: 'PENDING', mergeState: 'BLOCKED' }),
    pr({ repo: 'acme/payments-api', number: 318, title: 'Chargebacks: notify the merchant webhook', branch: 'lee/chargeback-webhook', author: 'lee-park', updatedAt: ago(60 * 5), checks: 'FAILURE', mergeState: 'UNSTABLE' }),
  ],
};

const models = [
  ...['fable', 'opus', 'sonnet', 'haiku'].map((m) => ({ value: `claude:${m}`, harness: 'claude', harnessLabel: 'Claude Code', model: m, efforts: ['low', 'medium', 'high', 'xhigh', 'max'] })),
  ...['auto', 'gpt-5', 'sonnet-4.5'].map((m) => ({ value: `cursor:${m}`, harness: 'cursor', harnessLabel: 'Cursor Agent', model: m, efforts: [] })),
];

const skills = [
  { name: 'code-review', description: 'Review the current diff for correctness bugs and risky changes.', source: 'Claude skills', installed: true, enabled: true },
  { name: 'commit', description: 'Write a conventional commit for the staged changes.', source: 'Claude skills', installed: true, enabled: true },
  { name: 'security-review', description: 'Complete a security review of the pending changes on the current branch.', source: 'Claude skills', installed: true, enabled: true },
  { name: 'testing:run-tests', description: 'Find and run the project test suite, then summarize failures.', source: 'Plugin · testing', installed: true, enabled: true },
  { name: 'pr-feedback', description: 'Gather CI failures and review comments on a PR and address them.', source: 'Repo · web-app', installed: true, enabled: true },
  { name: 'frontend-design', description: 'Design guidance for building polished UI components.', source: 'Marketplace · claude-plugins-official', installed: false, enabled: false },
];

const envFields = [
  { key: 'JIRA_BASE_URL', label: 'Jira base URL', group: 'Jira', value: 'https://example.atlassian.net', isSet: true },
  { key: 'JIRA_EMAIL', label: 'Jira email', group: 'Jira', value: 'you@example.com', isSet: true },
  { key: 'JIRA_USERNAME', label: 'Jira username', group: 'Jira', placeholder: 'Display name (optional)', value: '', isSet: false },
  { key: 'JIRA_API_TOKEN', label: 'Jira API token', group: 'Jira', secret: true, value: '', isSet: true },
  { key: 'GITHUB_USERNAME', label: 'GitHub username', group: 'GitHub', value: 'you', isSet: true },
  { key: 'GITHUB_EMAIL', label: 'GitHub email', group: 'GitHub', value: 'you@users.noreply.github.com', isSet: true },
  { key: 'GITHUB_TOKEN', label: 'GitHub token', group: 'GitHub', secret: true, value: '', isSet: false, hint: 'Optional: falls back to `gh auth token`' },
];

const lane = (active, inReview, queued, min) => ({ active, inReview, queued, lastSpawnAt: ago(min) });
const autopilot = {
  config: {
    enabled: true, repos: ['payments-api', 'web-app'], maxParallel: 6,
    lanes: { bugs: { enabled: true, target: 1, hunt: true }, performance: { enabled: true, target: 1, hunt: true }, features: { enabled: true, target: 2, hunt: true } },
    pm: { enabled: true, intervalHours: 12, maxProposals: 5, model: 'claude:opus', effort: 'high' },
  },
  status: {
    busy: 5,
    lanes: {
      bugs: { label: 'Bugs', ...lane(['s-bug-7c1f', 's-57'], 0, 3, 95) },
      performance: { label: 'Performance', ...lane(['s-perf-21aa'], 0, 2, 9) },
      features: { label: 'Features', ...lane(['s-63', 's-398'], 1, 2, 21) },
    },
    pm: [
      { repo: 'payments-api', streamId: 'pm-payments-api', lastRunAt: ago(420), nextRunAt: new Date(now + 5 * 3600e3).toISOString(), url: cloudUrl('Pm0') },
      { repo: 'web-app', streamId: 'pm-web-app', lastRunAt: ago(180), nextRunAt: new Date(now + 9 * 3600e3).toISOString(), url: cloudUrl('Pm1') },
    ],
  },
};

// ---- Peter (PM) ----
const verdict = { decision: 'build', confidence: 0.8, summary: 'Real, frequent pain for anyone running more than a handful of agents, and cheap to build on the stream state we already keep. Ship a small first version.', risks: ['A noisy inbox if every pause counts as blocked', 'Overlaps with the Needs attention status'], openQuestions: ['Should a stream waiting on CI count as blocked?'] };
const requirements = `# Blocked-agent inbox

## Problem
With a dozen agents running, it is hard to see which ones are waiting on you, and on what. People scan every row and still miss the stream that has been stuck on a review for hours.

## Goals
- See every stream that needs you in one place, oldest first.
- Know in one glance what each one is waiting on.

## Non-goals
- Changing how agents run or retry.

## Requirements
1. My Work shows an Inbox above the streams with every stream waiting on a person.
2. Each inbox row says what it waits on: review, CI, an answer, or a merge conflict.
3. Rows are sorted by how long they have waited, oldest first.
4. Clicking a row opens that stream's Agent Activity rail.

## Success metrics
- Median time a stream waits on a person drops by half.`;
const spec = `# Spec: Blocked-agent inbox

## Summary
Derive a \`waitingOn\` reason for every stream on the server and render an Inbox panel at the top of My Work, fed by the existing SSE \`stream\` events.

## Current state
- \`server/workflow.js\` sets \`status\` and \`statusDetail\` as steps run; "Needs attention" covers every kind of wait.
- \`client/src/pages/MyWork.jsx\` renders streams grouped by status; there is no notion of *why* a stream waits.

## Proposed design
- **Server:** add \`waitingOn: 'review' | 'ci' | 'answer' | 'conflict' | null\` and \`waitingSince\`, set in \`setStatus()\` from the step that stopped.
- **Client:** new \`Inbox.jsx\` above the stream table, sorted by \`waitingSince\`. Rows open the rail via \`onOpenRail\`.

## Changes by area
1. \`server/workflow.js\`: compute \`waitingOn\` in \`setStatus()\`.
2. \`server/store.js\`: migrate existing streams (\`waitingOn: null\`).
3. \`client/src/pages/Inbox.jsx\` (new) and \`MyWork.jsx\`.

## Testing strategy
- Unit tests for the \`waitingOn\` mapping of each step result.
- Screenshot fixture with one stream of each kind.`;
const ideaChat = [
  t(48, { kind: 'user', text: 'With a dozen agents going I keep missing the ones that are stuck waiting on me. What if My Work had an inbox of blocked agents?' }),
  t(47, { kind: 'tool', text: 'Read: client/src/pages/MyWork.jsx' }),
  t(47, { kind: 'agent', text: 'I like it. Today **Needs attention** lumps together "waiting on your review", "CI is red" and "the agent has a question", so you have to open each one to find out.\n\nTwo questions before I vet it:\n- Is this mostly about *finding* blocked streams, or about knowing *what* to do with each one?\n- Should a stream that is just waiting on CI count? That one does not need you yet.' }),
  t(44, { kind: 'user', text: 'Both, but mostly knowing what each one needs. CI only counts when it failed.' }),
  t(43, { kind: 'user', text: 'Vet this idea now as a product decision: user value, fit with the product, cost and complexity against value, risks, and better alternatives. Give your recommendation, then end with the verdict block.' }),
  t(42, { kind: 'agent', text: 'Worth building. It answers the question you ask most often ("what needs me?") with data we already have, and the first version is one server field plus one panel.\n\nThe better version of the idea: make the *reason* the headline, not the status. That is what saves the clicks.' }),
  t(42, { kind: 'verdict', verdict }),
  t(40, { kind: 'step', text: '✓ Requirements ready: Blocked-agent inbox' }),
  t(31, { kind: 'step', text: '✓ Spec ready for your review' }),
];
const epicIdea = {
  id: 'b81f', title: 'Per-repo cost budgets', repo: 'payments-api', ghRepo: 'acme/payments-api', stage: 'building', verdict: { ...verdict, summary: 'Prevents surprise bills.' },
  requirements: '# Per-repo cost budgets', spec: '# Spec: Per-repo cost budgets', specApprovedAt: ago(300), target: { type: 'jira', project: 'PAY' }, parallel: 3,
  plan: { epic: { title: 'Per-repo cost budgets', summary: 'Let each repo set a monthly agent budget; warn at 80% and pause new streams at 100%.' } },
  epic: { key: 'PAY-640', url: 'https://acme.atlassian.net/browse/PAY-640', title: 'Per-repo cost budgets' },
  tickets: [
    { key: 'PAY-641', url: 'https://acme.atlassian.net/browse/PAY-641', title: 'Track spend per repo and month', lane: 'features', dependsOn: [], streamId: 'e1' },
    { key: 'PAY-642', url: 'https://acme.atlassian.net/browse/PAY-642', title: 'Budget settings in Autopilot', lane: 'features', dependsOn: [0], streamId: 'e2' },
    { key: 'PAY-643', url: 'https://acme.atlassian.net/browse/PAY-643', title: 'Pause new streams at 100% of budget', lane: 'features', dependsOn: [0], streamId: 'e3', attempts: 1 },
    { key: 'PAY-644', url: 'https://acme.atlassian.net/browse/PAY-644', title: 'Cache the cost roll-up instead of recomputing per request', lane: 'performance', dependsOn: [], streamId: 'e4' },
    { key: 'PAY-645', url: 'https://acme.atlassian.net/browse/PAY-645', title: 'Warn at 80% with a toast and a notification', lane: 'features', dependsOn: [1, 2] },
    { key: 'PAY-646', url: 'https://acme.atlassian.net/browse/PAY-646', title: 'Seed the budget table in the test fixtures', lane: 'bugs', dependsOn: [], streamId: 'e5', addedBy: 'Damian' },
  ],
  delivery: {
    health: 'at-risk',
    updates: [
      {
        at: ago(14), health: 'at-risk', by: 'Damian',
        summary: 'PAY-643 failed validation twice on a missing fixture; the rest is on track.',
        update: '**Done:** PAY-641, PAY-644.\n\n**In review:** PAY-642 (PR #318) has waited 7h for a reviewer.\n\n**Blocked:** PAY-643 fails because the test DB has no budget rows. I split that out as PAY-646 and retried PAY-643 with guidance.\n\n**Next:** PAY-645 starts when PAY-642 and PAY-643 merge.',
        actions: ['✓ add PAY-646 Seed the budget table in the test fixtures', '✓ retry PAY-643: Wait for PAY-646, then rerun validation against the seeded fixtures.', '✓ escalate: PR #318 has waited 7h for a review. Can you review it?'],
      },
      { at: ago(300), health: 'on-track', by: 'auto', summary: '1/5 done, 0 in review, 0 need attention', update: '' },
    ],
  },
  costUsd: 3.12, createdAt: ago(600), updatedAt: ago(12), sessions: {},
};
const ideas = [
  { id: 'a42c', title: 'Blocked-agent inbox', repo: 'web-app', ghRepo: 'acme/web-app', stage: 'spec', verdict, requirements, spec, specApprovedAt: null, target: { type: 'github' }, parallel: 3, plan: null, epic: null, tickets: [], costUsd: 1.46, createdAt: ago(50), updatedAt: ago(31), sessions: {} },
  epicIdea,
  {
    id: 'e9a1', title: 'Saved views for My Work', repo: 'web-app', ghRepo: 'acme/web-app', stage: 'plan-review', verdict, requirements: '# Saved views', spec: '# Spec: Saved views', specApprovedAt: ago(20), target: { type: 'github' }, parallel: 3,
    plan: {
      epic: { title: 'Saved views for My Work', summary: 'Save a filter and sort of My Work as a named view, switch views from a menu, and share them through a link.' },
      tickets: [
        { title: 'Store named views in state with a migration', description: 'Add `views` to state.json…', lane: 'features', dependsOn: [] },
        { title: 'Views API: list, create, rename, delete', description: '', lane: 'features', dependsOn: [0] },
        { title: 'View switcher menu in My Work', description: '', lane: 'features', dependsOn: [1] },
        { title: 'Share a view through a URL hash', description: '', lane: 'features', dependsOn: [2] },
        { title: 'Memoize the filtered stream list', description: '', lane: 'performance', dependsOn: [] },
      ],
    },
    epic: null, tickets: [], costUsd: 2.08, createdAt: ago(200), updatedAt: ago(18), sessions: {},
  },
  { id: 'c03d', title: 'Slack digest of merged PRs', repo: 'web-app', stage: 'chatting', verdict: null, requirements: '', spec: '', tickets: [], createdAt: ago(1500), updatedAt: ago(1400), target: { type: 'github' } },
  { id: 'd77e', title: 'Rewrite the dashboard in Svelte', repo: 'web-app', stage: 'dropped', verdict: { ...verdict, decision: 'drop' }, requirements: '', spec: '', tickets: [], createdAt: ago(4000), updatedAt: ago(3900), target: { type: 'github' } },
];
const ideaDetail = {
  e9a1: { idea: ideas[2], messages: [t(19, { kind: 'step', text: "✓ Damian's plan is ready for your review: \"Saved views for My Work\" with 5 ticket(s)" })], streams: [] },
  a42c: { idea: ideas[0], messages: ideaChat, streams: [] },
  b81f: {
    idea: epicIdea,
    messages: [
      t(640, { kind: 'user', text: 'Autopilot is great but I have no idea what it costs per repo until the bill arrives.' }),
      t(639, { kind: 'agent', text: 'That is a trust problem as much as a cost one: if you cannot predict spend you will turn Autopilot off. A monthly budget per repo with a warning and a hard stop would fix both.' }),
      t(600, { kind: 'verdict', verdict: epicIdea.verdict }),
      t(560, { kind: 'step', text: '✓ Requirements ready: Per-repo cost budgets' }),
      t(420, { kind: 'step', text: '✓ Spec revised' }),
      t(300, { kind: 'step', text: '✓ Spec approved → Damian is planning the epic and tickets…' }),
      t(297, { kind: 'step', text: '✓ Created epic PAY-640 and 5 ticket(s) → engineering picks them up' }),
      t(296, { kind: 'step', text: '▶ Engineering started PAY-641 Track spend per repo and month' }),
      t(296, { kind: 'step', text: '▶ Engineering started PAY-644 Cache the cost roll-up instead of recomputing per request' }),
      t(120, { kind: 'step', text: '▶ Engineering started PAY-642 Budget settings in Autopilot' }),
      t(118, { kind: 'step', text: '▶ Engineering started PAY-643 Pause new streams at 100% of budget' }),
      t(15, { kind: 'step', text: 'Damian is checking in: New problem: PAY-643 Needs attention: Validation failed' }),
      t(14, { kind: 'step', text: 'Damian: add PAY-646 Seed the budget table in the test fixtures' }),
      t(14, { kind: 'step', text: 'Damian: retry PAY-643: Wait for PAY-646, then rerun validation against the seeded fixtures.' }),
      t(14, { kind: 'escalation', text: 'PR #318 has waited 7h for a review. Can you review it?' }),
    ],
    streams: [
      { id: 'e1', status: 'Merged', key: 'PAY-641', pr: { number: 311, url: 'https://github.com/acme/payments-api/pull/311' } },
      { id: 'e2', status: 'In Code review', key: 'PAY-642', pr: { number: 318, url: 'https://github.com/acme/payments-api/pull/318' } },
      { id: 'e3', status: 'Running', stage: 'Implement', key: 'PAY-643' },
      { id: 'e4', status: 'Merged', key: 'PAY-644', pr: { number: 314, url: 'https://github.com/acme/payments-api/pull/314' } },
      { id: 'e5', status: 'Running', stage: 'Implement', key: 'PAY-646' },
    ],
    deliveryDefaults: { statusEveryHours: 24, staleHours: 6, postUpdates: true, maxRetries: 2, maxAdded: 8, maxFollowUpRounds: 1, maxCheckInsPerDay: 4 },
  },
};

/** Response body for an /api path, or undefined for unknown routes. */
export function fixture(pathname) {
  const m = pathname.match(/^\/api\/streams\/([^/]+)\/activity$/);
  if (m) return { activity: activity[m[1]] || [] };
  const idea = pathname.match(/^\/api\/ideas\/([^/]+)$/);
  if (idea) return ideaDetail[idea[1]];
  return {
    '/api/meta': { platform: 'darwin', commit: { sha: '6676db6f2c1e', short: '6676db6', dirty: false }, github: { login: 'you', url: 'https://github.com' } },
    '/api/settings': { reposRoot: '/Users/you/repos', worktreesRoot: '/Users/you/.all-my-agents/worktrees', branchPrefix: 'feature/', autoPickup: true, deleteWorktreeOnDone: true, notifyAttention: true, permissionMode: 'auto', mergeMethod: 'squash', maxFeedbackLoops: 3, defaultModel: 'claude:opus', agentRuntime: 'cloud', cloudTimeoutHours: 6, chiefOfStaff: true },
    '/api/autopilot': autopilot,
    '/api/ideas': { ideas },
    '/api/streams': { streams },
    '/api/models': { models },
    '/api/workflow': { steps, commit: { runs: 'skill', skill: 'commit', script: '' }, prefetch: { plan: 'scripts/fetch-ticket.mjs', 'pr-feedback': 'scripts/fetch-pr-feedback.sh' } },
    '/api/sources': { sources: [{ id: 'jira', type: 'jira', label: 'Jira', project: 'PAY' }, { id: 'gh-web', type: 'github', label: 'GH - web-app', repo: 'acme/web-app' }], tabNames: { all: 'All', other: 'Other' }, jiraConfigured: true },
    '/api/todos': { items: todos, errors: [] },
    '/api/repos': { repos: ['payments-api', 'web-app', 'mobile-app', 'infra'].map((name) => ({ name, path: `/Users/you/repos/${name}` })) },
    '/api/gates': {
      gates: Object.fromEntries(['payments-api', 'web-app', 'mobile-app', 'infra'].map((name) => [name, {
        command: name === 'payments-api' ? 'npm ci && npm test' : '', image: name === 'payments-api' ? 'node:22' : '', timeoutMinutes: 30, protectedPaths: ['**/test/**', '**/*.test.*', '.github/workflows/**'],
      }])),
    },
    '/api/prs': prs,
    '/api/scripts': { scripts: ['scripts/create-pr.sh', 'scripts/fetch-pr-feedback.sh', 'scripts/fetch-ticket.mjs', 'scripts/watch-pr.sh'] },
    '/api/skills': { skills },
    '/api/env': { fields: envFields },
    '/api/harnesses': {
      harnesses: [
        { id: 'claude', label: 'Claude Code', enabled: true, installed: true, path: '/Users/you/.local/bin/claude', version: '2.1.318 (Claude Code)', customModels: [] },
        { id: 'cursor', label: 'Cursor Agent', enabled: true, installed: true, path: '/Users/you/.local/bin/cursor-agent', version: '2026.01.28', customModels: ['sonnet-4.5'] },
        { id: 'codex', label: 'Codex', enabled: false, installed: false, path: '', version: '', customModels: [] },
      ],
    },
  }[pathname];
}
