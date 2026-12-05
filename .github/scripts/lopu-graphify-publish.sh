#!/usr/bin/env bash
# Publish the refresh results for each selected PR head (never runs PR code).
#
#   lopu-graphify-publish.sh <results-dir>
#   env: TARGETS (select's JSON), REPO, GH_TOKEN (read), PUSH_TOKEN
#        (CONFLICT_RESOLVER_PAT: its push starts the PR's required checks)
#   test seams: LOPU_GRAPHIFY_REMOTE (default https://github.com/$REPO.git),
#               LOPU_GRAPHIFY_STATUS (status command; default the .mjs CLI)
#
# A `refreshed` result is pushed only if the bundle's commit is a single-parent
# child of the selected head, changes nothing outside graphify-out/, and the
# branch still points at that head (checked, then enforced by the lease).

set -euo pipefail
[[ $# -eq 1 ]] || { echo "usage: $0 <results-dir>" >&2; exit 64; }
results="$1"
here="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"
remote="${LOPU_GRAPHIFY_REMOTE:-https://github.com/${REPO:?REPO is required}.git}"
status_cmd="${LOPU_GRAPHIFY_STATUS:-node $here/lopu-graphify-freshness.mjs status}"
export GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1

status() { $status_cmd "$@" || echo "::warning::Could not record the Lopu Graphify status on $1."; }
paths_ok() { node "$here/lopu-graphify-freshness.mjs" check-paths "$1"; }
auth() { printf 'AUTHORIZATION: basic %s' "$(printf 'x-access-token:%s' "$1" | base64 -w0)"; }
# Reads use this run's read-only token; only the push uses the PAT.
read_auth="$(auth "${GH_TOKEN:-}")"
push_auth="$(auth "${PUSH_TOKEN:-}")"
git_read() { git -c "http.https://github.com/.extraheader=$read_auth" "$@"; }
[[ -n "${PUSH_TOKEN:-}" ]] || echo '::warning::CONFLICT_RESOLVER_PAT is unavailable; refreshed snapshots cannot be pushed.'

while IFS= read -r encoded; do
  target="$(base64 --decode <<<"$encoded")"
  number="$(jq -r .number <<<"$target")"
  ref="$(jq -r .head_ref <<<"$target")"
  head="$(jq -r .head_sha <<<"$target")"
  [[ "$number" =~ ^[0-9]+$ && "$head" =~ ^[0-9a-f]{40}$ && -n "$ref" ]] || { echo "::warning::Skipping a malformed target."; continue; }
  dir="$results/lopu-graphify-$number"
  if [[ ! -f "$dir/result.json" || "$(jq -r .head_sha "$dir/result.json")" != "$head" ]]; then
    status "$head" error 'Lopu could not finish the Graphify check for this head'; continue
  fi
  result="$(jq -r .result "$dir/result.json")"
  detail="$(jq -r .detail "$dir/result.json")"
  case "$result" in
    current) status "$head" success 'Graphify snapshot is current for this head'; continue ;;
    absent) status "$head" success 'This branch keeps no Graphify snapshot store'; continue ;;
    refreshed) ;;
    *) status "$head" error "Graphify refresh failed: $(tr -cd 'a-z-' <<<"$detail")"; continue ;;
  esac
  [[ "$detail" =~ ^[0-9a-f]{40}$ ]] || { status "$head" error 'Graphify refresh returned no commit'; continue; }
  derived="$detail"
  [[ -n "${PUSH_TOKEN:-}" ]] || { status "$head" error 'Lopu has no push credential for Graphify refreshes'; continue; }
  paths_ok "$dir/paths" || { status "$head" error 'Derived commit touched a path outside graphify-out/'; continue; }

  work="$(mktemp -d)"
  git -C "$work" init -q
  git -C "$work" remote add origin "$remote"
  # Trees only (a promisor partial clone): the checks read names, and the
  # push sends just the new objects the bundle carries.
  git -C "$work" config extensions.partialClone origin
  git -C "$work" config remote.origin.promisor true
  git -C "$work" config remote.origin.partialCloneFilter blob:none
  if ! git_read -C "$work" fetch -q --filter=blob:none --depth=1 origin "$head" \
      || ! git -C "$work" fetch -q "$dir/derived.bundle" "+HEAD:refs/lopu/derived"; then
    status "$head" error 'Lopu could not load the derived Graphify commit'; rm -rf "$work"; continue
  fi
  if [[ "$(git -C "$work" rev-parse refs/lopu/derived)" != "$derived" \
        || "$(git -C "$work" rev-list --parents -n 1 "$derived")" != "$derived $head" ]]; then
    status "$head" error 'Derived commit is not a single child of this head'; rm -rf "$work"; continue
  fi
  git -C "$work" diff --name-only -z "$head" "$derived" >"$work/.lopu-paths"
  if ! paths_ok "$work/.lopu-paths"; then
    status "$head" error 'Derived commit touched a path outside graphify-out/'; rm -rf "$work"; continue
  fi
  current="$(git_read -C "$work" ls-remote origin "refs/heads/$ref" | awk '{print $1}')"
  if [[ "$current" != "$head" ]]; then
    echo "::notice::PR #$number moved during the refresh; its newer head gets its own check."
    rm -rf "$work"; continue
  fi
  if GIT_CONFIG_COUNT=2 GIT_CONFIG_KEY_0=core.hooksPath GIT_CONFIG_VALUE_0=/dev/null \
      GIT_CONFIG_KEY_1=http.https://github.com/.extraheader GIT_CONFIG_VALUE_1="$push_auth" \
      git -C "$work" push -q --force-with-lease="refs/heads/$ref:$head" origin "$derived:refs/heads/$ref"; then
    status "$derived" success 'Lopu refreshed the Graphify snapshot for this head'
    status "$head" success "Refreshed in ${derived:0:7}"
    echo "PR #$number: pushed ${derived:0:7} (graphify-out only)."
  else
    echo "::warning::PR #$number: the lease refused the push (the branch moved); the newer head gets its own check."
  fi
  rm -rf "$work"
done < <(jq -r '.[] | @base64' <<<"${TARGETS:-[]}")
unset push_auth read_auth PUSH_TOKEN
