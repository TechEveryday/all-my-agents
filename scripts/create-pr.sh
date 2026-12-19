#!/usr/bin/env bash
# Workflow step "Create PR": push the branch and open a pull request.
# Env (set by All My Agents): AMA_BRANCH, AMA_BASE, AMA_PR_TITLE, AMA_TICKET_KEY, AMA_TICKET_URL
set -euo pipefail

command -v gh >/dev/null 2>&1 || {
  echo "GitHub CLI (gh) was not found. Install it from https://cli.github.com (Windows: winget install --id GitHub.cli), run 'gh auth login', then Retry." >&2
  exit 127
}

branch="${AMA_BRANCH:-$(git branch --show-current)}"
base="${AMA_BASE:-main}"
title="${AMA_PR_TITLE:-$(git log -1 --pretty=%s)}"

echo "Pushing $branch"
git push -u origin "$branch"

if existing=$(gh pr view "$branch" --json url -q .url 2>/dev/null); then
  echo "PR already exists: $existing"
  exit 0
fi

commits=$(git log --pretty='- %s' "origin/$base..HEAD" 2>/dev/null || true)
body="## Summary
${AMA_TICKET_URL:+Ticket: [$AMA_TICKET_KEY]($AMA_TICKET_URL)}

## Changes
${commits:-_No commits listed_}

_Opened by All My Agents._"

gh pr create --base "$base" --head "$branch" --title "$title" --body "$body"
