# Running several software factories from one place

What the research says about harnessing AI agents, and how to turn All My Agents into the one place you run several
factories. Written December 2026.

**"Factory" here means a software factory:** one product (one or more repos) with its own backlog, agents, rules,
quality gate and budget. If you meant something else, such as content or physical production, the evidence on
attention and verification still applies, but the build plan would change.

## The short version

1. **You are the bottleneck, not the agents.** Before adding agents, limit how much work can wait on you, and put
   every decision you owe, across all factories, in one ranked inbox.
2. **"Done" must be proven outside the agent.** Today a cloud agent declares its own work done, and a PR with no CI
   counts as green. Running more factories on that multiplies unchecked work.
3. **Then add the factory layer.** The app has one global Autopilot with a list of repos. Make `factory` a real
   object with its own lanes, workflow, limits, budget, gate and pause switch.
4. **More subagents per ticket is a weak lever.** Spend on verification and parallel *independent* tickets instead.

## What the research says

These are mostly arXiv preprints. I read the abstract of each paper below and the passages behind the figures
quoted, not every paper cover to cover.

### 1. Human attention is the scarce resource

| Study | Finding | Strength |
|---|---|---|
| [Getting a Grip](https://arxiv.org/abs/2611.00689), Univ. of Passau and IT:U Austria | Four weeks, up to 19 agents and 2 people. Agents answered in about a minute. 45 release chains spent 148 hours waiting on the human-run coordinator; the deploy step itself took a median of 8 minutes. | One team, field study |
| [ParallelPilot](https://arxiv.org/abs/2609.33113), Microsoft Research and Columbia | A planning view, run log and ambient dashboard raised ticket throughput 63% and peak agents supervised from 2.3 to 3.3. Perceived control did not significantly improve. | Controlled, but N=16 and short tasks |
| [Looks Fine to Me](https://arxiv.org/abs/2610.27801), NUS and MIT Media Lab | People caught only about 40% of silent defects in agent code. In 79% of the misses with a valid rating, they rated their confidence 4 or 5 out of 5. | Controlled, N=36 |

**So:** a dashboard helps, but it lets you supervise about one more agent, not ten. Asking you to "just review it" is
not a quality gate.

### 2. Speed fades, and quality debt stays

| Study | Finding | Strength |
|---|---|---|
| [Speed at the Cost of Quality](https://arxiv.org/abs/2511.04427), Carnegie Mellon | 806 repos that adopted Cursor. Velocity rose significantly only in the first two months. Static-analysis warnings rose 30% and code complexity 42%, and stayed up; that debt then slowed the projects. | Quasi-experimental, open source |
| [AI IDEs or Autonomous Agents?](https://arxiv.org/abs/2601.13597), Carnegie Mellon | With autonomous agents, warnings rose about 18% and cognitive complexity about 39%. | Same method |
| [When AI Teammates Meet Code Review](https://arxiv.org/abs/2602.19441), Idaho State | Of 33,596 agent PRs, 71.5% merged. Reviewer engagement had the strongest link to merging; large changes and force pushes were linked to not merging. | Correlation only |

**So:** track quality per factory over time, keep PRs small, and don't count PRs opened as output.

### 3. More agents help only on work that splits cleanly

| Study | Finding | Strength |
|---|---|---|
| [Towards a Science of Scaling Agent Systems](https://arxiv.org/abs/2512.08296), Google and MIT | From +81% on work that splits up to -70% on sequential planning. Independent agents amplified errors 17.2x, against 4.4x with a central coordinator that checks. Adding agents tended to hurt once a single agent already passed about 45%. | 260 configurations; the model explains about 37% of variance |
| [When Are Parallel Subagents Effective for Coding?](https://arxiv.org/abs/2611.33893), Univ. of Illinois | Parallel subagents added 1 to 5 points at 2.6 to 3.8x the cost. At equal cost, a single agent did as well or better. With one model, a one-sentence "check yourself first" prompt recovered most of the gain. | Controlled benchmark |
| [Why Do Multi-Agent LLM Systems Fail?](https://arxiv.org/abs/2503.13657), UC Berkeley-led | Failures: 42% system design, 37% agents misaligned with each other, 21% verification. Adding a check against the high-level goal raised one system's success by 15.6%. | 1,600+ traces, older models |

**So:** the chief-of-staff shape (one coordinator that checks) is the right one. Telling every stream to use "as many
parallel subagents as help" is probably expensive. Make it a per-factory setting and measure it.

### 4. The harness matters, and it can improve itself with care

| Study | Finding | Strength |
|---|---|---|
| [Meta-Harness](https://arxiv.org/abs/2603.28052), Stanford and MIT | An agent that improves harness code reached 50.0% median accuracy with raw run traces, against about 35% with only scores or summaries. | Benchmark |
| [Agentic Harness Engineering](https://arxiv.org/abs/2604.25850), Fudan and Peking | Ten rounds took a benchmark from 69.7% to 77.0%. Gains came from tools, middleware and memory, not the system prompt. It foresaw only 11% of the regressions its edits caused. | Benchmark |
| [Beyond the Model](https://arxiv.org/abs/2609.32459), Nanjing Univ. of Science and Technology, TU Munich, Nanjing Univ. | Structured tools and task-specific subagents helped most reliably. General-purpose subagents could hurt. | Benchmark, open-weight models |
| [An Empirical Study of Harness Design](https://arxiv.org/abs/2609.20804), UMass Amherst, Emory, UNC Charlotte | For strong models, planning mainly saves cost and barely changes accuracy. | 176 settings |

**So:** keep the full activity logs, which you already do. Let the tool *propose* workflow changes, and apply them only
after a trial and with your approval.

### 5. The closest match to what you want

[Beyond the Agent Harness](https://arxiv.org/abs/2611.06946) (Lei Hua, PhD, independent researcher; not a university
paper) describes one operator running six projects through one pipeline. It calls the layer above the agents a
*factory harness*: scheduling and locks, state across runs, verification the agent cannot reach, failure
classification, retry budgets, environment preflight, and human intervention points. Lessons reported: agents edited
tests to pass, so test files became protected; two schedulers fought over the same machines, so they got a shared
lock; after a restart, status should read "unknown", never "success".

[Loop Engineering](https://arxiv.org/abs/2611.18571) (MewDesign, a company) adds one more rule: tie approval and
evidence to an exact commit, so a new push cancels both.

Both are small, self-reported cases. Treat them as good checklists, not proof.

## Where All My Agents stands

**Already in line with the research**
- Isolated worktrees and branches per ticket, and polling done by scripts.
- One coordinator per stream, and reviewers in fresh sessions with the local runtime.
- Bounded retries (`maxFeedbackLoops`, Damian's limits), and full activity logs per stream.

**Gaps that block running several factories** (as found; Phase 1 closes the first, second and fourth)

| Gap | Where | Why it matters |
|---|---|---|
| **A PR with no checks passes as green.** I confirmed it with a stubbed `gh`: an empty check list exits 0, "All checks green". This also hits PRs whose CI hasn't registered yet. | `scripts/watch-pr.sh` | Unverified work reaches you labelled verified |
| **Cloud agents certify themselves.** An `[ama:done]` commit moves the stream to Create PR. Nothing re-runs the tests outside the agent or notices edited tests. | `server/cloudflow.js`, `pollCloud` | The failure the case study and the oversight study warn about |
| **No limit on work waiting for you.** Streams in code review don't count toward any cap, so Autopilot keeps starting more. | `server/autopilot.js`, `occupying` | The review queue can grow without bound |
| **A crash can wipe state.** `state.json` is overwritten in place, and an unreadable file means "starting fresh". | `server/store.js`, `save` and `load` | One bad write loses every factory |
| **One global Autopilot.** One switch, one set of lane targets, one cap. Lanes fill in a fixed order, so once the cap is hit the later lanes wait. Queue order, not priority, decides which repo gets the slot. | `server/autopilot.js`, `tick` | One busy repo starves the rest |
| **One global workflow.** Steps, models and skills are the same for every repo. | `state.workflow` | A mobile app and an API need different gates |
| **No budgets, and cloud cost is not recorded.** | `addCost` in `server/workflow.js` | You can't cap or compare factories on the default runtime |

## The design: a factory layer

```
You ── one inbox, one portfolio view
 │
Factory layer (this app): schedule · limits · gate · budgets · learning
 ├── Factory A   repos, sources, lanes, workflow, gate, budget, pause
 ├── Factory B   …
 └── Factory C   …
      │
Agent harnesses: Claude Code · Cursor · Codex   (kept as they are)
```

```js
factory = {
  id, name, repos: [], sources: [], paused: false, weight: 1,
  lanes: { bugs, performance, features }, pm: {},
  workflow: null,                      // null = use the shared workflow
  limits: { maxParallel: 3, maxInReview: 4 },
  budget: { sessionsPerDay: 10, usdPerDay: null },   // usd applies to local runs only
  gate:   { command: 'npm test', protectedPaths: ['test/**', '.github/**'], requireChecks: true },
  delegation: 'auto',                  // 'single' | 'auto' | 'parallel'
}
```

A repo belongs to exactly one factory. Every stream, idea and epic gets a `factoryId`. The default numbers are
starting guesses, not values from the research.

## Build plan, in order

**Phase 1: make "done" trustworthy.** *Built (see "The gate" in the README).* One change from the first draft: edited
test files are flagged for the reviewer, not blocked, because many honest changes touch tests.
- Watch PR stops treating "no checks" as green: it waits for checks to appear, then flags "No CI" for attention.
- State is written to a temp file and renamed, with a backup. An unreadable file stops the server.
- A gate script runs your test command on the exact commit, outside the agent's session, and flags protected files
  the branch changed. A new commit cancels the result. The command is optional and can run in a Docker container,
  because it runs agent-written code.
- *Done when:* a PR with no CI, a failing gate, or an edited test cannot reach In Code review unflagged.

**Phase 2: factories.**
- Add `state.factories` and move today's Autopilot settings into one factory, so nothing changes on upgrade.
- Add a scheduler that shares slots by weight across factories, and stops starting work in a factory when its review
  queue is full, its budget is spent, or it is paused.
- Look up the workflow by stream instead of globally.
- *Done when:* two factories run side by side, and pausing or filling one leaves the other working.

**Phase 3: one place for you.**
- **Inbox:** every decision you owe across factories (review, failed gate, stuck ticket, plan to approve), ranked by
  what it blocks and how long it has waited. Each item shows the evidence: gate result, protected files touched,
  change size.
- **Portfolio page:** one row per factory with running, waiting on you, merged this week, failure rate, spend, and a
  pause switch. A factory filter on every other tab.
- **Factory templates:** create a new one from an existing one.
- *Done when:* you can start your day on one page and know what needs you in every factory.

**Phase 4: factories that learn.**
- Per-factory scorecard: time waiting on you, first-pass gate rate, feedback loops per PR, reverts, and lint and
  complexity trend.
- Classify each failure (agent, workflow, environment, unclear ticket). A repeated one becomes a proposed rule.
- Try workflow changes in one factory first. Check for regressions, then approve them for the others.

**Leave out for now:** auto-merge, agents that message each other across factories, and automatic prompt rewriting.
The evidence above argues against each until Phase 1 and the scorecard exist.

## What this evidence can't tell you
- No study here measures one person running several factories over months. The nearest is a single self-reported case.
- The merge-rate and quality studies cover public open-source repos and mostly 2024 to 2025 tools.
- Model quality moves fast. The Illinois study already saw the subagent gain shrink between model versions, so
  re-measure on your own work instead of trusting these numbers for long.
