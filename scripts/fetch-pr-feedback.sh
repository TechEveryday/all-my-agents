#!/usr/bin/env bash
# Prefetch for "Resolve PR Feedback": collect everything the agent must address
# into ./.all-my-agents/PR_FEEDBACK.md, so the agent reads a file instead of
# polling GitHub itself: failing checks (with the tail of their logs), merge
# conflicts, unresolved review threads, review verdicts and PR comments.
# Env (set by All My Agents): AMA_BRANCH, AMA_GH_REPO, AMA_PR_NUMBER, AMA_WORKTREE
# Optional: FEEDBACK_LOG_LINES (lines of failed log per job, default 120)
set -uo pipefail

command -v gh >/dev/null 2>&1 || {
  echo "GitHub CLI (gh) was not found. Install it from https://cli.github.com (Windows: winget install --id GitHub.cli), run 'gh auth login', then Retry." >&2
  exit 127
}

branch="${AMA_BRANCH:-$(git branch --show-current)}"
worktree="${AMA_WORKTREE:-$(pwd)}"
log_lines="${FEEDBACK_LOG_LINES:-120}"
out="$worktree/.all-my-agents/PR_FEEDBACK.md"
mkdir -p "$(dirname "$out")"

if ! pr=$(gh pr view "${AMA_PR_NUMBER:-$branch}" --json number,url,title,state,mergeable,mergeStateStatus,reviewDecision,headRepository,headRepositoryOwner 2>&1); then
  echo "Could not read the PR for $branch: $pr" >&2
  exit 1
fi
number=$(jq -r .number <<<"$pr")
repo="${AMA_GH_REPO:-$(jq -r '"\(.headRepositoryOwner.login)/\(.headRepository.name)"' <<<"$pr")}"
owner="${repo%%/*}"; name="${repo#*/}"

{
  echo "# Feedback for PR #$number: $(jq -r .title <<<"$pr")"
  echo
  echo "- **Link:** $(jq -r .url <<<"$pr")"
  echo "- **State:** $(jq -r .state <<<"$pr"), mergeable=$(jq -r .mergeable <<<"$pr"), mergeState=$(jq -r .mergeStateStatus <<<"$pr"), review=$(jq -r '.reviewDecision // "NONE"' <<<"$pr")"
  echo
  if [[ "$(jq -r .mergeable <<<"$pr")" == "CONFLICTING" ]]; then
    echo "## Merge conflicts"
    echo
    echo "The branch conflicts with its base. Merge or rebase onto the latest base branch and resolve the conflicts."
    echo
  fi

  echo "## Checks"
  echo
  checks=$(gh pr checks "$number" --json name,state,bucket,link,workflow 2>/dev/null || echo '[]')
  [[ -z "$checks" ]] && checks='[]'
  failing=$(jq -c '[.[] | select(.bucket == "fail" or .bucket == "cancel")]' <<<"$checks")
  if [[ "$(jq length <<<"$failing")" == "0" ]]; then
    echo "No failing checks ($(jq length <<<"$checks") total, $(jq '[.[] | select(.bucket == "pending")] | length' <<<"$checks") pending)."
    echo
  else
    while IFS= read -r c; do
      cname=$(jq -r '.name' <<<"$c"); link=$(jq -r '.link // ""' <<<"$c")
      echo "### ✗ $cname ($(jq -r '.state' <<<"$c"))"
      echo
      [[ -n "$link" ]] && echo "$link" && echo
      job=$(sed -nE 's#.*/actions/runs/[0-9]+/job/([0-9]+).*#\1#p' <<<"$link")
      if [[ -n "$job" ]] && logs=$(gh run view --job "$job" --log-failed 2>/dev/null) && [[ -n "$logs" ]]; then
        echo '```'
        tail -n "$log_lines" <<<"$logs" | cut -c1-400
        echo '```'
        echo
      fi
    done < <(jq -c '.[]' <<<"$failing")
  fi

  echo "## Unresolved review threads"
  echo
  threads=$(gh api graphql -F owner="$owner" -F name="$name" -F number="$number" -f query='
    query($owner: String!, $name: String!, $number: Int!) {
      repository(owner: $owner, name: $name) { pullRequest(number: $number) {
        reviewThreads(first: 100) { nodes { isResolved isOutdated path line
          comments(first: 30) { nodes { author { login } body url } } } }
      } }
    }' 2>/dev/null)
  if [[ -n "$threads" ]]; then
    open_threads=$(jq -c '[.data.repository.pullRequest.reviewThreads.nodes[] | select(.isResolved | not)]' <<<"$threads")
    if [[ "$(jq length <<<"$open_threads")" == "0" ]]; then
      echo "None."
      echo
    else
      jq -r '.[] | "### \(.path)\(if .line then ":\(.line)" else "" end)\(if .isOutdated then " (outdated)" else "" end)\n\n\(.comments.nodes | map("**@\(.author.login // "ghost")**: \(.body)\n\(.url)") | join("\n\n"))\n"' <<<"$open_threads"
    fi
  else
    # GraphQL unavailable: fall back to every inline comment.
    gh api "repos/$repo/pulls/$number/comments?per_page=100" 2>/dev/null \
      | jq -r '.[] | "### \(.path):\(.line // .original_line // "?")\n\n**@\(.user.login)**: \(.body)\n\(.html_url)\n"' || echo "Could not load review comments."
  fi

  echo "## Reviews"
  echo
  gh api "repos/$repo/pulls/$number/reviews?per_page=100" 2>/dev/null \
    | jq -r '[.[] | select((.body // "") != "" or .state == "CHANGES_REQUESTED")] | if length == 0 then "None.\n" else (.[] | "### @\(.user.login): \(.state)\n\n\(.body // "")\n") end' \
    || echo "Could not load reviews."

  echo "## PR comments (bots and humans)"
  echo
  gh api "repos/$repo/issues/$number/comments?per_page=100" 2>/dev/null \
    | jq -r 'if length == 0 then "None.\n" else (.[-30:][] | "### @\(.user.login) (\(.created_at[0:10]))\n\n\(.body)\n") end' \
    || echo "Could not load PR comments."

  echo "_Collected by scripts/fetch-pr-feedback.sh at $(date -u +%Y-%m-%dT%H:%M:%SZ)._"
} > "$out"

echo "Wrote $out ($(wc -l < "$out") lines)"
