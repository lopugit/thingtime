# Thingtime plans

[App permissions and outside requests](app-permissions-and-outside-requests.md) — one request step for outside addresses on client and server, a prompt with tick boxes per address, key, data rule and Action, providers as saved Actions instead of server code, and a code step that runs an Action's own program apart from the server (approved 2027-01-02; the code step proposed the same day).

[Run grants, per-item sharing and roles](run-grants-and-item-sharing.md) — a separate run tick per Action, owner-approved scope, groups as roles, per-item sharing, and private app data for visitors (proposed, 2026-12-23).

[Live link](live-link.md) — Macs and open device pages hear about changes over one idle Cloudflare socket instead of polling Vercel (active, 2026-12-23).

[Event-driven due work](event-driven-due-work.md) — reminders, recordings, storage repair and required migrations run when due (events, request piggyback, one exact Cloudflare alarm, hourly backup) instead of on polling crons (active, 2026-12-13).

[Cloudflare Workers migration](cloudflare-workers-migration.md) — run the API on CPU-billed Workers beside Vercel with a one-click route table; MongoDB driver spike, native-module blockers, phases and costs (proposed, 2026-11-27).

[Vercel memory and CI webhooks](vercel-memory-and-ci-webhooks.md) — why 2 GB is the floor, skipping CI detail webhooks, batching CI state, and cutting time in flight (active, 2026-11-26).

[Device location history and find-device implementation](device-location-history.md) — private observations, retention, native collection/actions and editable Mapbox composition (active).

[Shared Rust index/sync backend](shared-rust-index-sync.md) — unified store, native adapters and acceptance gates (2026-11-04).

`PLAN/` holds strategies, sequencing, milestones, experiments, success metrics,
and contingency paths. Plans explain how several TODOs work together; they do
not replace the actionable backlog in [`../TODO/`](../TODO/TODO.md) or the
engineering decisions in [`../DECISIONS.md`](../DECISIONS.md).

## Index

| Plan                                                                                                                                | Horizon                                                                                                                                                     | Status   |
| ----------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| [Trustworthy adoption roadmap](./trustworthy-adoption-roadmap.md)                                                                   | Five gated milestones from outcome definition to sustainable scale                                                                                          | Proposed |
| [Data portability and graceful-exit roadmap](./data-portability-and-exit-roadmap.md)                                                | Contract approval through verified export, restore, deletion, and continuous exit drills                                                                    | Proposed |
| [Attention agency and calm-use roadmap](./attention-agency-roadmap.md)                                                              | User-controlled feed continuation, algorithm learning/correction/explanation, stopping points, and notification delivery                                    | Proposed |
| [Accessibility and language-readiness roadmap](./accessibility-and-language-readiness-roadmap.md)                                   | Complete-journey access baseline, shared interaction repair, one locale foundation, pilot language, and continuous release gates                            | Proposed |
| [Community safety and accountable moderation roadmap](./community-safety-and-accountable-moderation-roadmap.md)                     | Immediate personal controls through report intake, scoped governance, appeals, remedies, and privacy-safe transparency                                      | Proposed |
| [Trusted developer ecosystem roadmap](./trusted-developer-ecosystem-roadmap.md)                                                     | App declarations and sandbox conformance through immutable releases, review receipts, consentful updates, incident recovery, and fair discovery             | Proposed |
| [Service continuity and recovery roadmap](./service-continuity-and-recovery-roadmap.md)                                             | Journey-level service objectives through safe degradation, restore drills, incident operations, and sustainable release gates                               | Proposed |
| [Content provenance and correction roadmap](./content-provenance-and-correction-roadmap.md)                                         | Honest edit state through revision evidence, source/derivation context, bounded credentials, corrections, disputes, and portable receipts                   | Proposed |
| [Resource-conscious reach roadmap](./resource-conscious-reach-roadmap.md)                                                           | Constrained-journey baselines through client, media, offline, backend, impact-evidence, and continuous resource gates                                       | Proposed |
| [Creator sustainability and fair-value roadmap](./creator-sustainability-and-fair-value-roadmap.md)                                 | Role and terms approval through provider-neutral truth, synthetic proof, one payment rail, and a bounded invited pilot                                      | Proposed |
| [Learning agency and knowledge-stewardship roadmap](./learning-agency-and-knowledge-stewardship-roadmap.md)                         | User-approved one-shot revisit through private reflection, honest evaluation, reusable knowledge, and separately gated AI or institutional use              | Proposed |
| [AI agency and accountable-assistance roadmap](./ai-agency-and-accountable-assistance-roadmap.md)                                   | Assistance charter through context agency, risk-tiered tools, bounded receipts, private pilot, change evaluation, and separately gated autonomy             | Proposed |
| [Collaboration agency and shared-stewardship roadmap](./collaboration-agency-and-shared-stewardship-roadmap.md)                     | Collaboration charter through informed invitations, suggestion-only authority, exact-version proposals, safe stopping, and a two-person pilot               | Proposed |
| [Identity agency and context-safe presence roadmap](./identity-agency-and-context-safe-presence-roadmap.md)                         | Identity charter through exact audience projections, correction and recovery, one profile-preview pilot, and separately gated aliases or claims             | Proposed |
| [Collective decision agency and accountable governance roadmap](./collective-decision-agency-and-accountable-governance-roadmap.md) | Decision charter through immutable advisory ballots, private participation, accountable results, remedies, and one bounded adult pilot                      | Proposed |
| [Notification agency and accountable-delivery roadmap](./notification-agency-and-accountable-delivery-roadmap.md)                   | Lifecycle charter through protected event evidence, truthful owner-visible state, one in-app action pilot, remedies, and separately gated channels          | Proposed |
| [Search and discovery agency roadmap](./search-and-discovery-agency-roadmap.md)                                                     | Discovery charter through explicit scope and retention, deterministic match/order explanations, one private synthetic pilot, and separately gated expansion | Proposed |
| [Recording agency and intimate-data stewardship roadmap](./recording-agency-and-intimate-data-stewardship-roadmap.md)               | Recording charter through lifecycle and route truth, correction and deletion proof, one single-person personal-device pilot, and gated expansion            | Proposed |
| [Remix agency and responsible reuse roadmap](./remix-agency-and-responsible-reuse-roadmap.md)                                       | Reuse charter through exact copy planning, version-bound lineage, accessible comparison, optional source updates, remedies, and one synthetic private pilot | Proposed |
| [Relationship agency and consentful connection roadmap](./relationship-agency-and-consentful-connection-roadmap.md)                 | Relationship charter through a state/effects matrix, fresh transitions, dependable stopping, private receipts, remedies, and one two-account pilot          | Proposed |
| [Joyful delight and play agency roadmap](./joyful-delight-and-play-agency-roadmap.md)                                               | Delight charter through truthful feedback, preference fidelity, bounded recipes, safe cleanup, regression proof, and one local synthetic preview            | Proposed |
| [Automation agency and accountable-recurrence roadmap](./automation-agency-and-accountable-recurrence-roadmap.md)                   | Automation charter through exact preview, persistent destinations, occurrence truth, dependable stopping, repair, and one synthetic message pilot           | Proposed |
| [Local-first agency and accountable-synchronization roadmap](./local-first-agency-and-accountable-synchronization-roadmap.md)       | Local-state charter through classified storage, honest drafts, fresh-authority reconnect, explicit conflicts, bounded proof, and complete cleanup           | Proposed |
| [Youth safety and age-appropriate agency roadmap](./youth-safety-and-age-appropriate-agency-roadmap.md)                             | Qualified ownership through a product-wide eligibility matrix, proportionate safeguards, protective defaults, synthetic proof, support, and remedies        | Proposed |
| [Evidence agency and accountable product claims roadmap](./evidence-agency-and-accountable-product-claims-roadmap.md)               | Claim ownership through exact meaning, pre-publication evidence, visible limits, expiry, correction-family convergence, and one private synthetic pilot     | Proposed |
| [Support agency and accountable remedy roadmap](./support-agency-and-accountable-remedy-roadmap.md)                                 | Support ownership through consistent help, consentful intake, accountable handoffs, domain-bound remedies, correction, closure, and one synthetic pilot     | Proposed |
| [Change agency and humane product evolution roadmap](./change-agency-and-humane-product-evolution-roadmap.md)                       | Change ownership through exact impact, truthful preview and choice, safe coexistence, rollback, retirement, remedy, and one synthetic preference pilot      | Proposed |
| [Personalization agency and accountable-memory roadmap](./personalization-agency-and-accountable-memory-roadmap.md)                 | Memory ownership through an inspectable inventory, deterministic effects, correction, exclusion, forgetting, reset, and one four-item synthetic pilot       | Proposed |
| [Unified Thing history roadmap](./unified-thing-history-roadmap.md)                                                                 | Design concept through a durable editor journal, one contextual History panel, account-synced history Things, the /history timeline browser, versions with review-and-combine, and every writer emitting events | Proposed (M0 delivered) |

## Conventions

- Begin with an evidence note and link it.
- State outcomes, non-goals, dependencies, measurable gates, risks, and stop
  conditions.
- Separate repository facts from product hypotheses.
- Keep milestone status honest: planned, active, blocked, validated, shipped,
  or superseded.
- Promote implementation-sized work into `TODO/`; record durable architectural
  forks in `DECISIONS.md` only after the owner decides.
