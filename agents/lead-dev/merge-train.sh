#!/bin/bash
# Merge pull request heads into the current branch, in the order given.
# Usage: merge-train.sh <pr>:<branch> ...   Run it in the train's own worktree.
# It resolves conflicts only inside graphify-out, by keeping the current side.
# On any other conflict it stops: resolve it, commit, and run it again.
G="git -c core.hooksPath=/dev/null -c gc.auto=0"
LOG=$(mktemp)
for p in "$@"; do
  n=${p%%:*}; b=${p#*:}; h=$(git rev-parse --verify "origin/$b") || exit 2
  if git merge-base --is-ancestor "$h" HEAD; then echo "#$n $h already contained"; continue; fi
  $G merge --no-ff -m "Merge PR #$n ($b) into the merge train" "origin/$b" >"$LOG" 2>&1
  if [ -n "$(git ls-files -u)" ]; then
    git ls-files -u -- graphify-out | cut -f2 | sort -u | while IFS= read -r f; do
      if git checkout -q --ours -- "$f" 2>/dev/null; then git add -- "$f"
      else git rm -q --cached --ignore-unmatch -- "$f"; rm -f -- "$f"; fi
    done
    left=$(git diff --name-only --diff-filter=U)
    if [ -n "$left" ]; then echo "#$n CONFLICT:"; echo "$left"; exit 1; fi
    $G commit -q --no-edit || exit 2
  fi
  if git merge-base --is-ancestor "$h" HEAD; then echo "#$n $h merged"
  else echo "#$n NOT MERGED:"; tail -5 "$LOG"; exit 3; fi
done
