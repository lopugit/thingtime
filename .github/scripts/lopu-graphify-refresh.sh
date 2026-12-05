#!/usr/bin/env bash
# Refresh one PR head's Graphify snapshot when it has none (no push credential).
#
#   lopu-graphify-refresh.sh <trusted-router.mjs> <source-checkout> <out-dir>
#   env: NUMBER, HEAD_SHA, GRAPHIFY_SOURCE (pipx spec; empty = use PATH)
#
# Writes <out-dir>/result.json ({number, head_sha, result, detail}) where
# result is current | absent | refreshed | error. For `refreshed`, detail is
# the derived commit and <out-dir> also holds derived.bundle (HEAD ^head) and
# paths (NUL-separated changed paths). Every outcome exits 0 so the publisher
# records it; only a usage error exits non-zero.

set -euo pipefail
[[ $# -eq 3 ]] || { echo "usage: $0 <router> <source> <out>" >&2; exit 64; }
router="$(cd -- "$(dirname -- "$1")" && pwd -P)/$(basename -- "$1")"
source_dir="$2"
out="$3"
[[ "${NUMBER:-}" =~ ^[0-9]+$ ]] || { echo "NUMBER must be a PR number" >&2; exit 64; }
[[ "${HEAD_SHA:-}" =~ ^[0-9a-f]{40}$ ]] || { echo "HEAD_SHA must be a commit SHA" >&2; exit 64; }
mkdir -p "$out"
out="$(cd -- "$out" && pwd -P)"

# Hooks, fsmonitor and user/system config never run against PR content.
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 GIT_CONFIG_COUNT=2 \
  GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null \
  GIT_CONFIG_KEY_1=core.fsmonitor GIT_CONFIG_VALUE_1=false
export PATH="$HOME/.local/bin:$PATH"

result() {
  jq -n --argjson number "$NUMBER" --arg head_sha "$HEAD_SHA" --arg result "$1" --arg detail "$2" \
    '{number:$number,head_sha:$head_sha,result:$result,detail:$detail}' >"$out/result.json"
  echo "PR #$NUMBER: $1 ($2)"
  exit 0
}

cd -- "$source_dir"
[[ "$(git rev-parse HEAD)" == "$HEAD_SHA" ]] || result error checkout-mismatch
[[ -f "$router" ]] || result error router-missing
[[ -d graphify-out/snapshots/v1 ]] || result absent 'no Graphify snapshot store on this branch'
if node "$router" run -- snapshot >/dev/null 2>&1; then result current 'snapshot already matches this head'; fi

if [[ -n "${GRAPHIFY_SOURCE:-}" ]]; then
  pipx install --pip-args=--no-input "$GRAPHIFY_SOURCE" >/dev/null 2>&1 || result error graphify-install
fi
log="$out/graphify.log"
if ! node "$router" run -- update . >"$log" 2>&1; then
  tail -n 20 "$log" | sed 's/^/  /'
  result error graphify-update
fi
node "$router" run -- snapshot >/dev/null 2>&1 || result error no-snapshot-after-update
rm -f "$log"

git add -A -- graphify-out
git diff --cached --quiet && result current 'update produced no tracked change'
git -c user.name='Lopu sync resolver' -c user.email='lopu-sync@example.invalid' commit -q \
  -m 'chore: refresh Graphify snapshot for this head' \
  -m "Lopu-Graphify-Refresh: run=${GITHUB_RUN_ID:-local} pr=$NUMBER head=$HEAD_SHA"
if ! git diff --quiet || ! git diff --cached --quiet; then result error dirty-worktree; fi
git diff --name-only -z "$HEAD_SHA" HEAD >"$out/paths"
git bundle create "$out/derived.bundle" HEAD "^$HEAD_SHA" >/dev/null 2>&1 || result error bundle
result refreshed "$(git rev-parse HEAD)"
