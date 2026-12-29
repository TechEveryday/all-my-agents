# all-my-agents

A dashboard for the whole life of a ticket. Pull work from Jira or GitHub issues, claim it, and let agents (Claude
Code, Cursor Agent, Codex) carry it from plan to merged PR. Every task gets its own branch and git worktree, so many
run in parallel. Each stream's agent is a **chief of staff** that hands work to parallel subagents. By default it runs
as a **Claude Code cloud session**, not on your machine. With **Autopilot** on, Bugs, Performance and Features lanes
keep work moving without you, and a **product manager** agent keeps proposing what to build next. Chat with
**Peter**, the PM, to turn your own idea into vetted requirements, a spec, an epic and tickets that the engineering
agents then build.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/agent-activity-dark.png">
  <img alt="My Work with the Agent Activity rail open for an Autopilot bug stream: the cloud session link, the PR it opened, the Watch PR failure and the feedback sent back to the session" src="docs/screenshots/agent-activity-light.png">
</picture>

## What it does

- **Parallel by default.** Each claimed ticket, Autopilot hunt or PR fix gets its own branch and worktree, and its
  own agent.
- **Chief-of-staff agents.** Every stream's agent owns its task. It splits the work across as many parallel
  subagents as help, each one that edits code in its own git worktree, then merges and reviews the result.
- **Cloud sessions.** With the default runtime, each stream is one `claude --cloud` session. Your machine only
  keeps track of the work and runs scripts.
- **Autopilot.** Bugs, Performance and Features lanes each keep a target number of streams working. They take
  tickets from your queue first, then the product manager's proposals, then hunt the code themselves.
- **Product manager.** One agent per repo reviews the system on a schedule and files concrete proposals as
  GitHub issues.
- **Peter, from idea to epic.** Talk an idea through with Peter, the PM. He vets it (build, refine or drop) and
  writes the epic's requirements. Tristan, the tech lead, writes a spec from those requirements and the code.
- **Damian, the delivery lead.** He turns the approved spec into a ticket plan for you to review, then owns the
  epic until it ships: he unblocks stuck tickets, keeps the plan honest, posts status updates on the epic, and checks
  the shipped work against Peter's requirements. A script watches the tickets; Damian only runs when it finds a new
  problem, so he never sits polling on your tokens.
- **Agents never poll.** Watching PRs, checking Jira and GitHub, and collecting feedback are all scripts or plain
  server code. Agents get what they need in files.
- **A configurable workflow.** Plan → Implement → Review → Fix findings → Validation → Create PR → Watch PR ⇄
  Resolve PR Feedback. Each step is a skill or a script on the model and effort you pick, edited in a visual flow
  diagram or a table.

## Screenshots

### My Work
The To Do queue (Jira, GitHub issues and your own tasks) sits above the In-Progress streams. Lane chips mark bugs,
performance and features. `auto` marks work Autopilot picked up, and `PM` marks the product manager's proposals.
Each stream shows its stage, status, cost (or `cloud`), a link to its cloud session and PR, its branch, and its
worktree path with copy and open buttons.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/my-work-dark.png">
  <img alt="My Work tab: To Do queue with lane chips above the In-Progress streams, three of them Autopilot streams running in cloud sessions" src="docs/screenshots/my-work-light.png">
</picture>

### Peter (PM)
Chat with Peter about an idea. He reads the code, asks the hard questions and gives a verdict card. The stepper shows
where the idea stands and who has it next. The document panel holds the verdict, the requirements and the spec
(both editable). From there you revise the spec with feedback, or approve it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/peter-dark.png">
  <img alt="Peter tab: the ideas list, a chat with Peter ending in a Build it verdict, and Tristan's spec waiting for approval" src="docs/screenshots/peter-light.png">
</picture>

Once you approve the spec, Damian drafts the ticket plan. Nothing is filed until you approve it. You can rename,
re-lane or remove tickets, change what each one needs, add your own, or send the plan back to him with feedback.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/damian-plan-dark.png">
  <img alt="Damian's ticket plan under review: five editable tickets with lanes and dependencies, Revise with feedback and Approve plan" src="docs/screenshots/damian-plan-light.png">
</picture>

After the epic and tickets are filed, the Epic & tickets tab tracks each ticket's stream and PR, plus Damian's latest
status update and what he did about it. When he needs something only you can do, such as a review, a decision or a
CI fix, he says so in the chat and in a notification.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/peter-epic-dark.png">
  <img alt="An approved idea's Epic and tickets tab: Jira epic PAY-640 with a progress bar and five tickets, some merged, one in code review, one running" src="docs/screenshots/peter-epic-light.png">
</picture>

### Autopilot
Turn it on, pick the repos it works on, and set each lane's target and the cap on parallel streams. Each lane card
shows what it's working on right now. The product manager table shows each repo's last and next review, with a link
to its cloud session.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/autopilot-dark.png">
  <img alt="Autopilot tab: Bugs, Performance and Features lane cards with their running streams, and the product manager table" src="docs/screenshots/autopilot-light.png">
</picture>

### Workflow: visual view
The steps every stream runs, drawn as a flow. Agent steps sit inside one cloud session box (or "this machine" with
the local runtime), and Review shows its two reviewers running in parallel. Watch PR loops with Resolve PR Feedback
until the PR is green, and the scripts that collect a step's input are shown on its card. Click any step, or the
Commits chip, to configure it in the panel underneath. Use the switch on a card to skip that step.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/workflow-dark.png">
  <img alt="Workflow tab, visual view: a flow diagram from Ticket claimed through the cloud session steps to Create PR, Watch PR with its feedback loop, and In Code review, with the Review step's settings open below" src="docs/screenshots/workflow-light.png">
</picture>

<details>
<summary><strong>Workflow: table view</strong></summary>

The same settings as a table, plus the Commit row. Switch with the Visual / Table toggle; your choice is remembered.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/workflow-table-dark.png">
  <img alt="Workflow tab, table view listing Plan through Resolve PR Feedback" src="docs/screenshots/workflow-table-light.png">
</picture>
</details>

### Stream actions
Launch the app at the ticket's branch, stop agents, skip Validation, or advance to any step when work happened
outside the tool.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/actions-menu-dark.png">
  <img alt="A stream's Actions menu with Advance to expanded" src="docs/screenshots/actions-menu-light.png">
</picture>

### Pull Requests
Your open PRs and the ones waiting on your review, with Approve, Merge and Fix it.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/pull-requests-dark.png">
  <img alt="Pull Requests tab with readiness dots and actions" src="docs/screenshots/pull-requests-light.png">
</picture>

<details>
<summary><strong>Settings</strong></summary>

Folders, where agents run (cloud sessions or this machine), chief of staff, automation toggles, <code>.env</code>
values, agent harnesses and discovered skills.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/screenshots/settings-dark.png">
  <img alt="Settings tab: Workplace, Environment, Agent harnesses, Skills and plugins" src="docs/screenshots/settings-light.png">
</picture>
</details>

Screenshots use demo data. Regenerate them with `npm run screenshots`. It needs Google Chrome, or set `CHROME_PATH`
(see `tools/screenshots/`).

## Run it

Requires Node 20+ (`nvm use`), git, and the [`gh` CLI](https://cli.github.com/) (used by the PR scripts). For cloud
sessions you also need the [Claude Code](https://code.claude.com) CLI signed in with a claude.ai account
(`claude auth login`), and the Claude GitHub app installed on your repos. Run `claude` once in each local repo
you add and answer "Yes, I trust this folder": the dashboard starts cloud sessions from there and can't answer that
prompt for you.

```bash
npm install
npm run dev        # http://localhost:4317, server restarts on change, UI hot-reloads
npm start          # production build + server
```

The server binds to `127.0.0.1` only, because it holds your tokens and starts agents for you.

**Windows:** install [Git for Windows](https://git-scm.com/download/win). Its Git Bash runs the workflow scripts.
The app finds `claude.exe` (or an npm-installed `claude.cmd`) through Windows itself, so it doesn't matter whether
you start it from PowerShell, cmd or Git Bash. A `/c/Users/...` path saved by an older version is converted
automatically.

## Configure

1. **Settings › Workplace**: choose your repos folder (where your projects are cloned) and a worktrees folder (both
   have **Choose folder** buttons that open your machine's folder picker), and
   **Run agents in**: *Cloud sessions* (default) or *This machine*. Leave **Agents act as chief of staff** on so
   agents delegate to parallel subagents.
2. **Settings › Plugins › Environment**: fill in your Jira and GitHub values. They are written to `.env`
   (git-ignored, see `.env.example`). `GITHUB_TOKEN` is optional once `gh auth login` is done.
3. **Settings › Plugins › Agent harnesses**: auto-detects `claude`, `cursor-agent` and `codex`.
4. **Settings › Plugins › Skills & plugins**: lists skills found in `~/.claude`, `~/.cursor`, `~/.codex`,
   installed Claude plugins and marketplaces, and each repo's `.claude/skills`. Enabled skills fill the Workflow
   step pickers.
5. **My Work › To Do › ⚙**: add Jira boards (project or JQL) and GitHub repos. Each one becomes a tab;
   double-click any tab to rename it.
   - For **Repository**, paste the repo's URL straight from your browser (`https://github.com/owner/name`, even a
     link to an issue or a branch) or type `owner/name`. SSH remotes work too.
   - For **Local repo**, click **Browse…** to pick your clone in Finder, Explorer or your Linux desktop's folder
     dialog (zenity or kdialog). If **Repository** is still empty, it's filled in from the clone's GitHub remote.
     You can also leave **Local repo** empty to use the folder with the repo's name in your repos folder.
6. **Autopilot** (optional, off by default): pick the repos it works on, set the lane targets and the parallel cap,
   and turn it on.

## How it works

### A stream
- **Claim** assigns the ticket to you (Jira or GitHub), fetches the repo, creates
  `<branch prefix><key>-<summary>` off `origin/<default>`, adds a worktree under `<worktrees>/<repo>/<key>`,
  pushes the branch, and starts the workflow. Autopilot hunts and **Fix it** get their own branch and worktree the
  same way.
- **Workflow** steps run in order: Plan → Implement → Review (two reviewers in parallel) → Fix findings →
  Validation → Create PR → Watch PR ⇄ Resolve PR Feedback. Each step runs a skill (or a built-in prompt) on the
  chosen model and effort, or a script. Scripts get `AMA_TICKET_KEY`, `AMA_BRANCH`, `AMA_BASE`, `AMA_WORKTREE`,
  `AMA_REPO_PATH`, `AMA_GH_REPO`, `AMA_PR_NUMBER`, `AMA_PR_URL` and more. The **Commit** setting tells every
  committing step which skill or script to use.
- Once Watch PR is green, the **gate** checks the PR's exact commit from outside the agent (see below). Then the
  stream moves to **In Code review** and waits on people. When the PR merges or the
  ticket is marked done (in Jira/GitHub or from the menu), the worktree is deleted. A worktree with uncommitted or
  unpushed work is kept and flagged instead. The branch always stays.

### The gate
An agent saying it's done isn't proof. Before a stream reaches In Code review, the dashboard checks the commit itself:
- **CI must have run.** If no check ran and succeeded within 2 minutes (`WATCH_CHECKS_GRACE`), the stream is held as
  **Needs attention**, unless a gate command passes on it. For a repo with no CI, set a gate command.
- **Gate command** (optional, per repo, in **Settings › Gate**): runs your tests in a throwaway checkout of that
  commit. A failure goes back to the agent like a failing check. Set a **Docker image** to run it in a container that
  only sees the checkout. Without one it runs agent-written code on your machine with your user's access; environment
  variables that look like credentials are removed, but files in your home folder stay readable.
- **Protected files**: if the branch edits, renames or deletes existing tests or CI workflows, the stream and its row in
  Pull Requests show a flag that lists them. This never blocks, because many honest changes touch tests.
- **⋯ › Accept as it is** lets you pass a held commit anyway.
- The result belongs to one commit. New commits on a PR in review cancel it, including your acceptance, and Watch PR
  runs again (which can send failures back to the agent).

### Cloud sessions (default runtime)
- The stream's branch is pushed, and `claude --cloud "<brief>" --on-branch <branch>` starts one cloud session from
  your local repo. The CLI only creates sessions in an interactive terminal, so the dashboard runs it in a hidden
  one (`node-pty`, installed by `npm install`), reads the session link, and closes it. That session is the
  stream's **chief of staff**. Its brief holds the ticket, which is fetched by a script first, and the Plan through
  Validation steps with your skills. It runs them itself, delegates to parallel subagents, and pushes to the branch.
- When it's finished it pushes an empty `[ama:done] <title>` commit (`[ama:nothing] <reason>` when a hunt finds
  nothing worth a PR). The dashboard checks for it with `git ls-remote` every 90 seconds. If none arrives within
  the timeout (6h by default), the stream is flagged for your attention.
- Then scripts run on your machine: Create PR, Watch PR, and `fetch-pr-feedback.sh`. Feedback goes back into the same
  session with `claude -p --cloud <id>`, and the loop repeats until the PR is green.
- In Agent Activity, the stream links to its cloud session, and the prompt box sends messages into it.

With **This machine**, each step is a separate headless agent run in the worktree, and Review runs two models side
by side.

### Autopilot
- **Lanes.** Bugs, Performance and Features each keep their target number of streams working (1 by default), up
  to a cap on parallel streams (6). Streams in code review don't count toward either. Autopilot checks every minute
  and starts at most one stream per lane every 5 minutes.
- **Where lanes get work:**
  1. Unassigned tickets from your queue. Jira issue types and GitHub labels decide the lane.
  2. The product manager's proposals.
  3. A **hunt**: a new stream whose agent finds one real bug, a measurable optimization, or a small feature in the
     repo, then carries it through the workflow. A hunt that finds nothing puts that lane on a 12-hour cooldown
     for that repo.
- **Product manager.** One agent per Autopilot repo, every 12 hours by default, in its own worktree. It reviews the
  code, docs, history and the work already planned, then files up to 5 proposals as GitHub issues labelled
  `ama-proposal` plus `bug`, `performance` or `feature`. Each proposal has a problem, a proposal, acceptance criteria
  and a priority.

### Peter: idea → requirements → spec → epic → engineering
1. **Chat and vet.** Each idea is a conversation with Peter, one resumed Claude session. He grounds himself in a
   fresh read-only checkout of the repo's default branch. **Vet this idea** asks for a decision. Peter's verdict is a
   structured block (`build` / `refine` / `drop`, confidence, risks, open questions) that the dashboard renders as a
   card.
2. **Requirements.** Peter writes the epic's product requirements: problem, goals, non-goals, users, numbered
   testable requirements, UX, success metrics and risks. You can edit them.
3. **Spec.** Tristan, the tech lead, explores the codebase and writes a technical spec: current state with file paths,
   proposed design, changes by area, testing, rollout and risks. Revise it with feedback (the same session revises
   it) or edit it by hand.
4. **Plan.** When you approve the spec, Damian, the delivery lead, breaks it into small, independently mergeable
   tickets with lanes and dependencies. You review the plan: edit it, revise it with feedback, or go back to the
   spec.
5. **File.** When you approve the plan, plain server code files the epic and tickets. On **GitHub** that means an
   `epic` issue with a task list that stays in step with the tickets, plus tickets labelled `ama-epic` and their
   lane. On **Jira** it means an Epic with Bug/Story/Task children. Otherwise they become **local tasks**.
6. **Engineering.** Every minute the server claims tickets whose dependencies are merged or dropped, up to the
   idea's *tickets in flight* setting. Each becomes a normal stream in its own worktree on your runtime (cloud by
   default). Autopilot lanes leave epic tickets alone.
7. **Delivery.** A watcher in plain code (no agent, no tokens) runs every minute:
   - It writes routine **status updates** itself from the ticket states, at most every 24h and only when something
     changed, and posts them on the epic.
   - It wakes **Damian** only for a **new** problem: a ticket that needs attention, failed to start, had its PR
     closed, or has stalled (6h by default). Each problem wakes him once, and at most 4 times a day per epic. Past
     the cap, the watcher notifies you instead.
   - Damian acts through a fixed set of actions that the server carries out:
     - **retry** a stuck ticket with guidance for its agent (2 retries per ticket)
     - **rescope** a ticket that hasn't started
     - **add** a ticket, for example to split one that's too big
     - **drop** a ticket that's no longer needed
     - **escalate** to you what only a person can do
   - He then posts a status update with a health rating (on track, at risk or off track).
   - You can also ask him to check in, with a note.
8. **Close-out.** When every ticket is merged or dropped, Damian reads the default branch with the merged work and
   checks each requirement (met, partial or missing). He files follow-up tickets for real gaps (one round by
   default), and closes the epic with a report when it's done.

All of Damian's limits can be changed per epic under *Damian's settings*.

Peter, Tristan and Damian run on this machine with `--disallowedTools Edit Write NotebookEdit`, because their replies have
to come back into the dashboard. They never change code. They use the product manager's model from Autopilot
settings.

### Agents never poll
Everything that polls or fetches from Jira and GitHub is a script or server code:
- Damian's epic watcher reads ticket and stream state in code and only starts Damian for new problems.
- **Watch PR** always runs a script (`scripts/watch-pr.sh` by default) and can't be switched to an agent.
- The background checks for merged PRs, finished tickets and cloud completion call the APIs or git directly.
- `scripts/fetch-ticket.mjs` writes the ticket's description and comments to `.all-my-agents/TICKET.md` before
  Plan.
- `scripts/fetch-pr-feedback.sh` writes failing checks (with log excerpts), conflicts, unresolved review threads,
  reviews and comments to `.all-my-agents/PR_FEEDBACK.md` before Resolve PR Feedback.

### Around the dashboard
- Each stream row shows its running agent **cost**. Hover for a per-step breakdown; a `+` means some runs didn't
  report a cost, and `cloud` means the stream runs in a cloud session. The row also has a copy button for the branch,
  and the worktree path with copy-as macOS / Git Bash / Windows buttons plus open in Finder or Explorer.
- The row's **⋯ Actions** menu: Agent Activity, **Launch app** (runs the repo's dev command in the worktree on a
  free `PORT`), Stop agents, Retry/Skip the current step, **Skip Validation**, **Advance to…** any step (for work
  done outside the tool; it picks up an existing PR too), Mark done, and Remove.
- **Pull Requests** lists your open PRs and PRs waiting on your review, with Approve, Merge (when mergeable) and
  **Fix it**, which runs Resolve PR Feedback on that PR's branch.
- The header's **✕** kills every agent and script running on this machine, and **↻** refetches everything.

State lives in `data/` (git-ignored; move it with `AMA_DATA_DIR`): `state.json` plus one `activity/<stream>.jsonl` log
per stream. `state.json` is replaced in one step, so a crash can't leave half a file, and `state.json.bak` is a copy at
most about an hour behind the last save. If `state.json` can't be read, the server stops and tells you how to restore it.

Run the tests with `npm test`.
