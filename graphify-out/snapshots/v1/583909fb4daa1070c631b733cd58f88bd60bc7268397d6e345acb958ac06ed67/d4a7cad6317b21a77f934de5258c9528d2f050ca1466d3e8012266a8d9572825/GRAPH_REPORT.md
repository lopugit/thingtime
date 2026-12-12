# Graph Report - controller  (2026-12-12)

## Corpus Check
- 144 files · ~333,403 words
- Verdict: corpus is large enough that graph structure adds value.
- Unclassified: 5 file(s) not represented in the graph (top: (none) 4, .jq 1)

## Summary
- 1790 nodes · 4391 edges · 88 communities (81 shown, 7 thin omitted)
- Extraction: 99% EXTRACTED · 1% INFERRED · 0% AMBIGUOUS · INFERRED: 61 edges (avg confidence: 0.85)
- Token cost: 0 input · 0 output

## Graph Freshness
- Built from commit: `baf79632`
- Run `git rev-parse HEAD` and compare to check if the graph is stale.
- Run `graphify update .` after code changes (no API cost).

## Community Hubs (Navigation)
- promote-features-to-main.mjs
- deploy-admin-pr-previews.mjs
- deploy-develop-pr-preview.mjs
- graphify-cas.mjs
- NativeCompileBoundaryTests
- preview-fallback.mjs
- preview-maintenance.test.mjs
- reconcile
- lopu-model-waterfall.mjs
- promotion-pr-changelog.mjs
- build-all-branch.mjs
- deploy-vercel-prebuilt.mjs
- lopu-cooperative-review.mjs
- resolve-pr-conflicts-routing-contract.mjs
- lopu-pr-status.mjs
- workflow-control-plane-contract.mjs
- extract-vercel-prebuilt.py
- Control-plane changelog
- ref_node_fs
- refresh-promotion-graphify.sh
- native-compile-ci.py
- codeql-open-pr-backfill.mjs
- main
- pilot-deployment-plan.mjs
- codeql-upload-recovery.test.mjs
- storage-release-gate.mjs
- lopu-pr-lifecycle.test.mjs
- ref_node_crypto
- preview-environment-refresh.test.mjs
- ref_node_url
- promotion-worker-contract.sh
- Control-plane regression checklist
- control-plane-events.test.mjs
- feature-stack-waterfall.test.mjs
- supervise
- environment-gateway-policy.mjs
- gh-budget-deferral.test.mjs
- prepare-round.sh
- promotion-worker.sh
- preview-labels.mjs
- promotion-worker-routing-contract.mjs
- `github-actions` — the CI control plane
- ref_node_path
- Thingtime AI instructions
- Thingtime AI instructions
- ref_node_child_process
- stage-graphify-snapshots.mjs
- Prebuilt-only deployments (2026-10-23)
- CHANGELOG.md
- codeql-polling.test.mjs
- cleanup
- Protected unsigned native compilation
- assignAliasVerified
- codeql-quota-diagnostics.test.mjs
- preview-recovery.test.mjs
- start.sh
- verify-promotion-source-authority.sh
- PR #1294 — Remove orphan Vercel previews and reject pre-gateway source
- PR #609 — Restore Lopu and preview admission
- Prebuilt-only Vercel deployments
- lopu-graphify-refresh.sh
- PR #506 — Auto-merge resolved main to develop sync PR
- PR #603 — Admin preview publisher controller
- PR #634: Lopu comment admission and idempotent preview writes
- PR #637: Safe cooperative handover for Lopu reviews
- PR #643 — Missing-build page for unassigned PR preview URLs
- vercel.json
- lopu-update-outdated.test.mjs
- PR #492 — Load Lopu credentials from the Thingtime vault
- PR #534 — Feature Stack progress heartbeat controller
- PR #642: Discoverable preview status and missed-build repair
- Working on it
- [Unreleased]
- rebase-ownership-routing-contract.sh
- resolve-canonical-instruction-type-conflicts.sh
- PR 1499: Protected deployment checks and reviewed preview retirement
- 1225-codex-gateway-publisher-policy-publish-controlled-environment-gateway-owners.md
- 781-codex-stack-progress-chat-controller-answer-feature-stack-status-questions.md
- codex-gateway-alias-propagation-standard-preview-target.md
- lopu-stuck-run-sweeper.mjs
- electron-release-gates.test.mjs
- lopu-graphify-publish.sh
- rebase-index-fingerprint.test.mjs
- gh-budget.sh
- pr-files-inventory.sh
- rebase-related-edits.test.mjs
- build-all-branch-handoff.test.mjs

## God Nodes (most connected - your core abstractions)
1. `runPromotion()` - 64 edges
2. `runSelfTest()` - 54 edges
3. `selfTest()` - 53 edges
4. `NativeCompileBoundaryTests` - 48 edges
5. `reconcile()` - 40 edges
6. `deploy()` - 37 edges
7. `main()` - 30 edges
8. `prepareBuildPlan()` - 29 edges
9. `publish()` - 29 edges
10. `failureDetail()` - 28 edges

## Surprising Connections (you probably didn't know these)
- `Lopu keeps every PR's Graphify snapshot current (2026-12-04)` --references--> `select()`  [INFERRED]
  .github/TESTING.md → .github/scripts/lopu-graphify-freshness.mjs
- `Lopu keeps every PR's Graphify snapshot current (2026-12-04)` --references--> `refresh()`  [INFERRED]
  .github/TESTING.md → .github/scripts/lopu-graphify-freshness.test.mjs
- `profiles()` --indirect_call--> `route()`  [INFERRED]
  .github/scripts/deployment-profiles.mjs → .github/scripts/resolve-pr-conflicts-routing-contract.mjs
- `classify()` --calls--> `classifyClaudeCredentialFailure()`  [EXTRACTED]
  .github/scripts/lopu-model-waterfall.mjs → .github/scripts/classify-claude-credential-failure.mjs
- `publishAdminStatus()` --calls--> `syncPreviewLabels()`  [EXTRACTED]
  .github/scripts/deploy-admin-pr-previews.mjs → .github/scripts/preview-labels.mjs

## Import Cycles
- None detected.

## Communities (88 total, 7 thin omitted)

### Community 0 - "promote-features-to-main.mjs"
Cohesion: 0.05
Nodes (130): applyPicks(), attestationMatches(), botCommentsByLatestEvent(), buildPromotionDispatchRequest(), buildPromotionPlanContext(), cancelPromotionRetirement(), CFG, checkoutRemoteBranch() (+122 more)

### Community 1 - "deploy-admin-pr-previews.mjs"
Cohesion: 0.05
Nodes (90): ACTIVE_STATES, assertCurrentPullRequest(), assertPrebuiltOutput(), assignAlias(), boundedInteger(), cleanupDeploymentIssue(), cleanupEnvironment(), commentBody() (+82 more)

### Community 2 - "deploy-develop-pr-preview.mjs"
Cohesion: 0.07
Nodes (62): ACTIVE_STATES, assertCustomDevelopEnvironment(), assertNoProtectedAlias(), assertPrebuiltOutput(), assertPreviewMaster(), assertVercelConfiguration(), choosePreferredDeployment(), chooseStableDevelopDeployment() (+54 more)

### Community 3 - "graphify-cas.mjs"
Cohesion: 0.09
Nodes (60): activateSnapshot(), artifactHash(), baselineNodeCount(), compareSnapshotQuality(), computeSourceFingerprint(), copyPortableFiles(), DEFAULT_SNAPSHOT_RETENTION, dropNestedRepositories() (+52 more)

### Community 5 - "preview-fallback.mjs"
Cohesion: 0.08
Nodes (31): assertWildcardFallbackRuntimes(), verifyWildcardFallbackRuntime(), abortable(), createGithubMaintenanceRead(), endpointClass(), failure(), integer(), providerFailure() (+23 more)

### Community 6 - "preview-maintenance.test.mjs"
Cohesion: 0.11
Nodes (39): assertPreviewGatewaySource(), code(), gatewaySourceIssue(), gatewaySourcePaths, leasedSources(), sources(), ancestor(), assertMaintenanceHead() (+31 more)

### Community 7 - "reconcile"
Cohesion: 0.20
Nodes (28): cleanupClosedPrResources(), cleanupDeployments(), cleanupPrResources(), createGithubDeployment(), dashboardUrl(), deploy(), deploymentComment(), deploymentUrl() (+20 more)

### Community 8 - "lopu-model-waterfall.mjs"
Cohesion: 0.15
Nodes (31): models, exportBundle(), fetchBundle(), legacyCredentials(), main(), required(), safeCache(), validate() (+23 more)

### Community 9 - "promotion-pr-changelog.mjs"
Cohesion: 0.13
Nodes (38): associatedPr(), bodyFile(), buildComment(), buildSection(), CFG, computeDelta(), computeMissingLabels(), contentIndex (+30 more)

### Community 10 - "build-all-branch.mjs"
Cohesion: 0.14
Nodes (45): assertAllBranchWorkflowContract(), BASE_BRANCHES, buildMode(), checkMode(), completeRefspecs, countLeadingFailureMarkers(), decideDoctorAdmission(), doctorAdmitMode() (+37 more)

### Community 11 - "deploy-vercel-prebuilt.mjs"
Cohesion: 0.17
Nodes (32): assertGatewaySource(), assertPreviewOpen(), compatibilityAliasCandidates(), context(), deploymentArgs(), deploymentIssue(), exec, existing() (+24 more)

### Community 12 - "lopu-cooperative-review.mjs"
Cohesion: 0.10
Nodes (31): checkpoint(), completedReport(), continuationNumbers(), finalize(), git(), HANDOVER_INSTRUCTIONS, initialize(), numbers() (+23 more)

### Community 13 - "resolve-pr-conflicts-routing-contract.mjs"
Cohesion: 0.12
Nodes (27): aiRuntimeSourceFiles(), assertAdminLoader(), assertAdminModelRouting(), assertCapturedStdoutStaysClean(), assertRoute(), assertWorkflowSource(), CALLS_HELPER(), decodeBatch() (+19 more)

### Community 14 - "lopu-pr-status.mjs"
Cohesion: 0.17
Nodes (25): argument(), branchCode(), classifyInventory(), count(), dateParts(), desiredFactLabels(), escapeHtml(), FACT_LABEL_ORDER (+17 more)

### Community 15 - "workflow-control-plane-contract.mjs"
Cohesion: 0.13
Nodes (26): acceptsBotRoutingProof(), actions, AI_RUNTIME_YAML, appReentryDisposition(), assertAdminLoader(), assertAdminModelRouting(), assertAdminWaterfallGrammar(), assertBareControlPlaneTree() (+18 more)

### Community 16 - "extract-vercel-prebuilt.py"
Cohesion: 0.14
Nodes (5): extract_archive(), main(), _member_path(), self_test(), _validate_link()

### Community 17 - "Control-plane changelog"
Cohesion: 0.08
Nodes (26): 2026-09-05 — Cooperative review handover and preview recovery, 2026-09-05 — Desktop and Recovery cloud release repair, 2026-09-05 — Signed Commander releases and Recovery pairing, 2026-09-05 — Visible previews and conflict detector recovery, 2026-10-18 — Correct reusable workflow context, 2026-10-18 — Diagnose OpenAI preflight failures safely, 2026-10-18 — Execute the saved admin AI waterfall, 2026-10-23 — Build every Vercel deployment on GitHub Actions (+18 more)

### Community 18 - "ref_node_fs"
Cohesion: 0.09
Nodes (14): CAPACITY_PATTERNS, classifyClaudeCredentialFailure(), collectStrings(), CREDENTIAL_PATTERNS, main(), selfTest(), allowed, workflow (+6 more)

### Community 19 - "refresh-promotion-graphify.sh"
Cohesion: 0.14
Nodes (24): assert_control_metadata_unchanged(), assert_tool_boundary(), current_grafts_state(), current_refs_hash(), emit(), fail(), GIT_ATTR_NOSYSTEM, GIT_CONFIG_COUNT (+16 more)

### Community 20 - "native-compile-ci.py"
Cohesion: 0.12
Nodes (11): acquire_cleanup_lock(), arm_native(), drop_identity(), extract_candidate(), kernel_groups(), main(), native_deadline(), preflight_failure() (+3 more)

### Community 21 - "codeql-open-pr-backfill.mjs"
Cohesion: 0.21
Nodes (23): ACTIVE_RUN_STATUSES, activePrHeadKeys(), analysisKey(), analysisSnapshotForPullRequest(), commandFailureText(), completeAnalysisKeys(), dispatchAnalysisWithInput(), flattenSlurp() (+15 more)

### Community 22 - "main"
Cohesion: 0.15
Nodes (26): admitMaintenanceRecovery(), assertCurrentPullRequest(), assertPreviewBundle(), assertRepositoryDispatchSource(), assertTrustedPrincipal(), assertTrustedPullRequest(), assertTrustedPullRequestStack(), boundedInteger() (+18 more)

### Community 23 - "pilot-deployment-plan.mjs"
Cohesion: 0.14
Nodes (22): assertPilotPrAdmission(), assertPilotPrincipal(), assertPilotSource(), dispatchActions, github(), pilotDispatchIssue(), pilotLaneFor(), pilotPlan() (+14 more)

### Community 24 - "codeql-upload-recovery.test.mjs"
Cohesion: 0.14
Nodes (9): helper, observedBuiltinTokenQuota, program, sha, workflow, assertPrReleaseContract(), count(), here (+1 more)

### Community 25 - "storage-release-gate.mjs"
Cohesion: 0.14
Nodes (33): checkRuntimeLogs(), checkStorageManifest(), checkStorageReadiness(), exec, failure(), logLimit, monitor(), MONITOR_RETRY_DELAY_MS (+25 more)

### Community 26 - "lopu-pr-lifecycle.test.mjs"
Cohesion: 0.18
Nodes (17): approved(), eligible(), identity(), managed(), pauses, redundant(), selectPulls(), settle() (+9 more)

### Community 27 - "ref_node_crypto"
Cohesion: 0.15
Nodes (21): applyOutputPolicy(), visit(), verifyAlias(), legacyEnabled(), matchesTarget(), origin, profiles(), requireOperation() (+13 more)

### Community 28 - "preview-environment-refresh.test.mjs"
Cohesion: 0.21
Nodes (17): executeRefreshPublisher(), fail(), reconcilePublicationRetention(), refreshAutomationCredential(), refreshRequest(), refreshRetentionCanBeSkipped(), binding(), config (+9 more)

### Community 29 - "ref_node_url"
Cohesion: 0.08
Nodes (39): BudgetExhausted, chooseTargets(), CONTEXT, derivedPathsAllowed(), eligiblePr(), github(), latestState(), listOpenPrs() (+31 more)

### Community 30 - "promotion-worker-contract.sh"
Cohesion: 0.14
Nodes (17): BASE_REF, BASE_SHA, compute_plan_hash(), GITHUB_OUTPUT, PLAN_HASH, PROMOTION_BRANCH, reject_lineage_mismatch(), require_lineage_replay() (+9 more)

### Community 31 - "Control-plane regression checklist"
Cohesion: 0.10
Nodes (21): Behind-only PRs update through GitHub (2026-12-02), CodeQL quota diagnostics (2026-11-14), Configured cross-provider waterfall, Conflict-detector changed-file cache (2026-11-25), Control-plane regression checklist, Cooperative review handover, Durable CodeQL SARIF upload (2026-11-14), Event feedback and CI cancellation (+13 more)

### Community 32 - "control-plane-events.test.mjs"
Cohesion: 0.16
Nodes (8): ci, filesHelper, workflow, classifyConversation(), classifyQueuedConversation(), hasAutomationMarker(), previewSummaryBody(), publishPreviewSummary()

### Community 33 - "feature-stack-waterfall.test.mjs"
Cohesion: 0.32
Nodes (14): canonicalFeatureStackPlan(), decodeFeatureStackPlan(), exactKeys(), featureStackId(), git(), selfTest(), validateWaterfall(), verifyFeatureStackHistory() (+6 more)

### Community 34 - "supervise"
Cohesion: 0.17
Nodes (14): admit_runner(), build_environment(), firewall_rules(), phase(), require_hosted_runner(), run(), supervise(), as_build() (+6 more)

### Community 35 - "environment-gateway-policy.mjs"
Cohesion: 0.47
Nodes (7): gatewayDeploymentIssue(), gatewayMetadata(), gatewayPolicyVersion, gatewayPublisherEnvironment(), gatewayRuntimeArgs(), gatewayRuntimeEnvironment(), gatewaySecretConfigured()

### Community 36 - "gh-budget-deferral.test.mjs"
Cohesion: 0.05
Nodes (33): ci, denied, execute(), handoffEnv, handoffRoutes(), helper, noContent, ok() (+25 more)

### Community 37 - "prepare-round.sh"
Cohesion: 0.28
Nodes (14): assert_safe_regular_text_conflict(), clear_scratch(), emit(), emit_paths(), has_coherent_zdiff3_markers(), hash_index_entries(), hash_rebase_state(), rebase_in_progress() (+6 more)

### Community 38 - "promotion-worker.sh"
Cohesion: 0.37
Nodes (13): classify_source_lineage(), emit(), emit_paths(), fail(), prepare(), require_environment(), require_reservation(), secure_git_environment() (+5 more)

### Community 39 - "preview-labels.mjs"
Cohesion: 0.24
Nodes (11): colors, ensureLabel(), hasPreviewLabels(), lanes, prefix(), previewBuildTime(), previewBuiltLabel(), syncOnce() (+3 more)

### Community 40 - "promotion-worker-routing-contract.mjs"
Cohesion: 0.14
Nodes (13): action, allBranchWorkflow, developPromotionWorkflow, featurePromotionWorkflow, featureStackMergeIf, featureStackMergeJob, graphify, lopuAgent (+5 more)

### Community 41 - "`github-actions` — the CI control plane"
Cohesion: 0.14
Nodes (14): Commander signed releases, Desktop and Recovery release pipeline, Environment gateways for future product builds, Fork setup: Vercel develop previews, `github-actions` — the CI control plane, Known trade-off, Lopu principal repository manager, macOS signing and build identity (+6 more)

### Community 42 - "ref_node_path"
Cohesion: 0.16
Nodes (17): answerCommand(), answerQuestion(), CHAT_SYSTEM_PROMPT, safeRunContext(), serveRunChat(), githubJobs(), githubStackPullRequests(), postProgress() (+9 more)

### Community 43 - "Thingtime AI instructions"
Cohesion: 0.17
Nodes (11): Browser and UI validation, Canonical instruction file, Data and API conventions, Delivery messaging, Fundamentals (read first), GitHub push and PR publishing, graphify, iOS development and releases (+3 more)

### Community 44 - "Thingtime AI instructions"
Cohesion: 0.17
Nodes (11): Browser and UI validation, Canonical instruction file, Data and API conventions, Delivery messaging, Fundamentals (read first), GitHub push and PR publishing, graphify, iOS development and releases (+3 more)

### Community 45 - "ref_node_child_process"
Cohesion: 0.17
Nodes (8): EXHAUSTED, workflow, checkDisposition(), publishMerge(), baseSha, fixture(), head, success

### Community 46 - "stage-graphify-snapshots.mjs"
Cohesion: 0.36
Nodes (11): addExisting(), filesUnder(), git(), LEGACY_ROOT, missingFromWorktree(), PORTABLE, removeFromIndex(), restoreTrackedFromHead() (+3 more)

### Community 47 - "Prebuilt-only deployments (2026-10-23)"
Cohesion: 0.17
Nodes (12): Environment gateway publication, Existing workflow preflight verification, Maintenance provenance HTTP reads, Native control continuity and bounded bootstrap, Passive preview publication stage timing, Prebuilt artifact acceptance, Prebuilt-only deployments (2026-10-23), Preview receipt runner context (2026-10-26) (+4 more)

### Community 48 - "CHANGELOG.md"
Cohesion: 0.14
Nodes (11): 2026-11-14 — Align retained artifact download authority, 2026-11-14 — Bound refresh receipt compatibility and retention work, 2026-11-14 — Fresh preview runtime environment publication, 2026-11-21 — Database-managed deployment targets and daily job dispatch, 2026-11-25 — All-branch rebuild leaves Lopu's agent fleet, 2026-11-25 — Parallel environment publishing, 2026-12-02 — Behind-only PRs update through GitHub, 2026-12-04 — Lopu keeps every PR's Graphify snapshot current (+3 more)

### Community 49 - "codeql-polling.test.mjs"
Cohesion: 0.24
Nodes (7): analysis(), defaultJobs, execute(), iso(), sha, shellStep(), workflow

### Community 50 - "cleanup"
Cohesion: 0.22
Nodes (7): cleanup(), command(), detach_watchdog_io(), process_inventory(), publish_watchdog_evidence(), record_remaining(), start_watchdog()

### Community 51 - "Protected unsigned native compilation"
Cohesion: 0.25
Nodes (6): Admission and entry point, Darwin credential verification and trusted failures, Enforced network policy and cleanup, Protected unsigned native compilation, Trust boundary, Validation and acceptance

### Community 52 - "assignAliasVerified"
Cohesion: 0.20
Nodes (13): assignAliasVerified(), deploymentDetail(), deploymentListParams(), getOwnedAlias(), getStableDevelopAliasBinding(), listDeploymentSummaries(), listStableDevelopDeployments(), listWorkflowDeployments() (+5 more)

### Community 53 - "codeql-quota-diagnostics.test.mjs"
Cohesion: 0.32
Nodes (7): execute(), names, sample, shell(), step(), unknown, workflow

### Community 54 - "preview-recovery.test.mjs"
Cohesion: 0.39
Nodes (6): previewWorkActive(), reconcilePreviewInventory(), recoveryAttempt(), recoverySourceIssue(), now, source

### Community 55 - "start.sh"
Cohesion: 0.46
Nodes (7): emit(), emit_paths(), rebase_in_progress(), secure_git_environment(), start.sh script, usage(), write_conflicts()

### Community 56 - "verify-promotion-source-authority.sh"
Cohesion: 0.33
Nodes (6): fail(), GIT_ATTR_NOSYSTEM, GIT_CONFIG_GLOBAL, GIT_CONFIG_NOSYSTEM, GIT_CONFIG_SYSTEM, verify-promotion-source-authority.sh script

### Community 57 - "PR #1294 — Remove orphan Vercel previews and reject pre-gateway source"
Cohesion: 0.29
Nodes (6): Activation and remaining acceptance, Delivered controller behavior, Parent-reported one-time operational cleanup, PR #1294 — Remove orphan Vercel previews and reject pre-gateway source, Saved retention policy, Verification and evidence boundaries

### Community 58 - "PR #609 — Restore Lopu and preview admission"
Cohesion: 0.29
Nodes (6): Follow-up acceptance repair, Live diagnosis, Outcome, PR #609 — Restore Lopu and preview admission, Security boundary, Validation

### Community 59 - "Prebuilt-only Vercel deployments"
Cohesion: 0.29
Nodes (7): Clean native release test prerequisites, Parallel Vercel deployments, Prebuilt-only Vercel deployments, Preview publication diagnostics — 14 November 2026, Refresh a retained preview runtime environment, Reviewed retained-source preview maintenance, Verified PR alias promotion

### Community 60 - "lopu-graphify-refresh.sh"
Cohesion: 0.20
Nodes (10): GIT_CONFIG_COUNT, GIT_CONFIG_GLOBAL, GIT_CONFIG_KEY_0, GIT_CONFIG_KEY_1, GIT_CONFIG_NOSYSTEM, GIT_CONFIG_VALUE_0, GIT_CONFIG_VALUE_1, PATH (+2 more)

### Community 61 - "PR #506 — Auto-merge resolved main to develop sync PR"
Cohesion: 0.33
Nodes (5): Operational proof gate, PR #506 — Auto-merge resolved main to develop sync PR, Problem, Resolution, Validation

### Community 62 - "PR #603 — Admin preview publisher controller"
Cohesion: 0.33
Nodes (5): Compatibility fix, Outcome, PR #603 — Admin preview publisher controller, Security boundary, Validation

### Community 63 - "PR #634: Lopu comment admission and idempotent preview writes"
Cohesion: 0.33
Nodes (5): Behavior, Evidence and scope, PR #634: Lopu comment admission and idempotent preview writes, Rollout, Validation

### Community 64 - "PR #637: Safe cooperative handover for Lopu reviews"
Cohesion: 0.33
Nodes (5): PR #611 recovery, PR #637: Safe cooperative handover for Lopu reviews, Protocol, Scope and evidence, Validation

### Community 65 - "PR #643 — Missing-build page for unassigned PR preview URLs"
Cohesion: 0.33
Nodes (5): Cause and scope, PR #643 — Missing-build page for unassigned PR preview URLs, Protected rollout, Root response decision, Verification before merge

### Community 66 - "vercel.json"
Cohesion: 0.33
Nodes (5): framework, git, deploymentEnabled, ignoreCommand, $schema

### Community 67 - "lopu-update-outdated.test.mjs"
Cohesion: 0.29
Nodes (6): fastPathCandidate(), PAUSE_LABELS, rateLimited(), stillOwned(), headSha, updateOutdatedBranches()

### Community 68 - "PR #492 — Load Lopu credentials from the Thingtime vault"
Cohesion: 0.40
Nodes (4): PR #492 — Load Lopu credentials from the Thingtime vault, Safety and regression focus, Scope, Validation log

### Community 69 - "PR #534 — Feature Stack progress heartbeat controller"
Cohesion: 0.40
Nodes (4): Outcome, PR #534 — Feature Stack progress heartbeat controller, Safety and cost, Validation

### Community 70 - "PR #642: Discoverable preview status and missed-build repair"
Cohesion: 0.40
Nodes (4): Changes, Evidence and cause, PR #642: Discoverable preview status and missed-build repair, Validation and rollout

### Community 71 - "Working on it"
Cohesion: 0.40
Nodes (5): Discoverable preview status and recovery, Missing-build wildcard page, Orphan deployment cleanup (2026-10-30), Protected deployment checks and reviewed retirement, Working on it

### Community 72 - "[Unreleased]"
Cohesion: 0.50
Nodes (4): Added, Changed, Fixed, [Unreleased]

### Community 73 - "rebase-ownership-routing-contract.sh"
Cohesion: 0.83
Nodes (3): assert_owner(), assert_stack(), rebase-ownership-routing-contract.sh script

### Community 74 - "resolve-canonical-instruction-type-conflicts.sh"
Cohesion: 0.83
Nodes (3): resolve-canonical-instruction-type-conflicts.sh script, stage_record(), tree_record()

### Community 75 - "PR 1499: Protected deployment checks and reviewed preview retirement"
Cohesion: 0.50
Nodes (3): PR 1499: Protected deployment checks and reviewed preview retirement, Result, Verification and limits

### Community 80 - "lopu-stuck-run-sweeper.mjs"
Cohesion: 0.18
Nodes (17): BudgetExhausted, decideRun(), FAILURE_STREAK, FLEET_WORKFLOWS, FORCE_GRACE_MS, github(), isFleetRun(), JOB_LIMIT_MS (+9 more)

### Community 81 - "electron-release-gates.test.mjs"
Cohesion: 0.40
Nodes (5): allowed(), evaluate, expression, main, workflow

### Community 82 - "lopu-graphify-publish.sh"
Cohesion: 0.39
Nodes (7): auth(), GIT_CONFIG_GLOBAL, GIT_CONFIG_NOSYSTEM, git_read(), paths_ok(), lopu-graphify-publish.sh script, status()

### Community 83 - "rebase-index-fingerprint.test.mjs"
Cohesion: 0.80
Nodes (4): rawIndexHash(), runGit(), semanticIndexHash(), sha256()

### Community 87 - "rebase-related-edits.test.mjs"
Cohesion: 0.28
Nodes (14): actionPath, copyTrustedTree(), extractVerifierScript(), filesUnder(), hashNamedFiles(), hashRebaseState(), hashTrustedTree(), makeStoppedRebase() (+6 more)

### Community 88 - "build-all-branch-handoff.test.mjs"
Cohesion: 0.27
Nodes (7): clone(), commitFiles(), fixture(), git(), isolatedGit, SCRIPT, sh()

## Knowledge Gaps
- **38 isolated node(s):** `GIT_CONFIG_GLOBAL`, `GIT_CONFIG_NOSYSTEM`, `GIT_CONFIG_GLOBAL`, `GIT_CONFIG_NOSYSTEM`, `GIT_CONFIG_COUNT` (+33 more)
  These have ≤1 connection - possible missing edges or undocumented components. (Counts symbols only; 578 node(s) total have ≤1 connection when file, concept and rationale nodes are included.)
- **7 thin communities (<3 nodes) omitted from report** — run `graphify query` to explore isolated nodes.

## Suggested Questions
_Questions this graph is uniquely positioned to answer:_

- **Why does `Control-plane regression checklist` connect `Control-plane regression checklist` to `Protected unsigned native compilation`, `ref_node_url`?**
  _High betweenness centrality (0.127) - this node is a cross-community bridge._
- **What connects `GIT_CONFIG_GLOBAL`, `GIT_CONFIG_NOSYSTEM`, `GIT_CONFIG_GLOBAL` to the rest of the system?**
  _38 weakly-connected nodes found - possible documentation gaps or missing edges._
- **Should `promote-features-to-main.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.05194805194805195 - nodes in this community are weakly interconnected._
- **Why does `Lopu keeps every PR's Graphify snapshot current (2026-12-04)` connect `ref_node_url` to `Control-plane regression checklist`?**
  _High betweenness centrality (0.126) - this node is a cross-community bridge._
- **Should `deploy-admin-pr-previews.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.05358182877111241 - nodes in this community are weakly interconnected._
- **Should `deploy-develop-pr-preview.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.075 - nodes in this community are weakly interconnected._
- **Should `graphify-cas.mjs` be split into smaller, more focused modules?**
  _Cohesion score 0.08735733099209833 - nodes in this community are weakly interconnected._