# Thingtime notes

[Actions that run saved code](actions-run-saved-code-2027-01-02.md) — the owner's request that the route solver be a saved Action, the real solver measured as saved code in five runtimes, and the providers' limits and prices (2027-01-02).
[App permissions and outside requests](app-permissions-and-outside-requests-2027-01-02.md) — why map providers as server code were stopped, what Actions, agreements, keys and the permissions table do today, and the primitives missing for outside requests behind a per-app prompt (2027-01-02).

[Low-cost location uploads](device-location-upload-cost-2026-12-24.md) — why location stopped, what each fix cost, and why batches beat Cloudflare, direct MongoDB and peer to peer (2026-12-24).

[Run grants for tokens and connected apps](run-grants-tokens-code-reading-2026-12-24.md) — how a run is admitted, how permissions are matched, who may manage run access and what run records hold today; evidence for M3 of the run grants plan (2026-12-24).

[Community direct messages never appear in a community](community-direct-messages-gap-2026-12-19.md) — `createChat` sets `communityId` only on channels and New message sends none, so a community's Direct messages section is always empty; what would close it (2026-12-19).

[Saving device Things to the account](device-things-save-to-account-2026-12-20.md) — how Mac file records (device-stored Things) move to the account with the same id, using the existing storage choices (2026-12-20); built in #1737 (2026-12-21).

[Sharing a Builder app with per-viewer data](app-sharing-2026-12-22.md) — what a shared app may do today, the three primitives missing for per-viewer folders and execute permission, and the security questions to settle first (2026-12-22).

[Shared pages whose data needs the viewer's own access](shared-page-viewer-reads-2026-12-18.md) — why a member sees an empty shared Agent board, why running shared Actions as the viewer needs a read-only endpoint list and a data-flow fence first, and three options for the owner (2026-12-18).

[Scheduled work, storage readiness and the cost of waking up](scheduled-work-and-storage-readiness-2026-12-13.md) — why storage repair depended on a switched-off notification job, why an interrupted repair read as a missing migration, and what event-driven work costs (2026-12-13).

[Hosting options and cost per call and per user](hosting-options-2026-11-26.md) — two months of Vercel billing per call and per user, compared with cheaper hosts; why Hobby can't hold production (2026-11-26).

[Vercel cost reduction](vercel-cost-reduction-2026-11-25.md) — what drove $10–15/day and the plan back to $0.50–$2/day (2026-11-25).

[Device location history and find-device evidence](device-location-history.md) — current device, map and platform boundaries (2026-11-06).

[Shared Rust index/sync evidence](shared-rust-index-sync.md) — current producers, permission boundaries and portability (2026-11-04).

`NOTES/` preserves evidence, observations, questions, and design thinking that
should inform work without pretending the work has been committed to. Turn a
note into a phased strategy in [`../PLAN/`](../PLAN/README.md), then create an
actionable item in [`../TODO/`](../TODO/TODO.md) when it is ready to execute.

## Index

| Note                                                                                                                                  | Purpose                                                                                                                                                             | Last grounded |
| ------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- |
| [Ethical adoption baseline](./ethical-adoption-baseline.md)                                                                           | Current product and delivery evidence, adoption gaps, privacy boundaries, and open questions                                                                        | 2026-09-01    |
| [Data portability and graceful-exit baseline](./data-portability-and-exit-baseline.md)                                                | Evidence behind Thingtime's no-lock-in promise, current API gaps, archive/deletion boundaries, and open decisions                                                   | 2026-09-01    |
| [Attention agency and calm-use baseline](./attention-agency-baseline.md)                                                              | Evidence on feed continuation, passive algorithm training, correction/explanation gaps, notification defaults, and calm-use decisions                               | 2026-09-02    |
| [Accessibility and language-readiness baseline](./accessibility-and-language-readiness-baseline.md)                                   | Evidence on shared interaction affordances, release-wide accessibility gaps, static English semantics, locale ownership, and privacy boundaries                     | 2026-09-02    |
| [Community safety and accountable moderation baseline](./community-safety-and-accountable-moderation-baseline.md)                     | Evidence on community roles, personal controls, automated moderation, missing report/appeal contracts, privacy, and accountable governance                          | 2026-09-03    |
| [Trusted developer ecosystem baseline](./trusted-developer-ecosystem-baseline.md)                                                     | Evidence on app identity, OAuth consent, user-owned app data, capability negotiation, release/review gaps, incidents, and sustainable distribution                  | 2026-09-03    |
| [Service continuity and recovery baseline](./service-continuity-and-recovery-baseline.md)                                             | Evidence on health signals, dependency failure, degraded operation, backup/restore proof, incident ownership, and recovery objectives                               | 2026-09-04    |
| [Content provenance and correction baseline](./content-provenance-and-correction-baseline.md)                                         | Evidence on authorship, edits, source assertions, derivation, verification limits, corrections, disputes, privacy, and interoperability                             | 2026-09-04    |
| [Resource-conscious reach baseline](./resource-conscious-reach-baseline.md)                                                           | Evidence on constrained-device and low-bandwidth journeys, delivery/media/offline primitives, resource budgets, privacy, and environmental-claim limits             | 2026-09-05    |
| [Creator sustainability and fair-value baseline](./creator-sustainability-and-fair-value-baseline.md)                                 | Evidence on tiers, marketplace metadata, payment-role gaps, product truth, privacy, remedies, creator safety, and fair value exchange                               | 2026-09-05    |
| [Learning agency and knowledge-stewardship baseline](./learning-agency-and-knowledge-stewardship-baseline.md)                         | Evidence on knowledge surfaces, private saves, calm resurfacing, source versions, learning claims, reflection privacy, and a bounded adult pilot                    | 2026-09-06    |
| [AI agency and accountable-assistance baseline](./ai-agency-and-accountable-assistance-baseline.md)                                   | Evidence on Lopu context, models/providers, tools, confirmations, receipts, recording-handoff boundaries, remedies, and one private draft pilot                     | 2026-09-11    |
| [Collaboration agency and shared-stewardship baseline](./collaboration-agency-and-shared-stewardship-baseline.md)                     | Evidence on Thing ownership, ACL visibility, roles, invitations, exact-version changes, contribution conflicts, departure, and one two-person pilot                 | 2026-09-07    |
| [Identity agency and context-safe presence baseline](./identity-agency-and-context-safe-presence-baseline.md)                         | Evidence on accounts, authenticators, public profiles, app disclosure, pseudonymity, attestations, recovery, authority, and one disclosure-preview pilot            | 2026-09-08    |
| [Collective decision agency and accountable governance baseline](./collective-decision-agency-and-accountable-governance-baseline.md) | Evidence on polls, account-bound votes, mutable ballots, eligibility, privacy, result authority, remedies, and one private advisory pilot                           | 2026-09-09    |
| [Notification agency and accountable-delivery baseline](./notification-agency-and-accountable-delivery-baseline.md)                   | Evidence on private history, event authority, delivery/display/read/outcome distinctions, retention, accessibility, remedies, and one in-app pilot                  | 2026-09-09    |
| [Search and discovery agency baseline](./search-and-discovery-agency-baseline.md)                                                     | Evidence on ACL-aware retrieval, query privacy, multi-rail semantics, ranking explanations, approximation, fair influence, and one private synthetic pilot          | 2026-09-10    |
| [Recording agency and intimate-data stewardship baseline](./recording-agency-and-intimate-data-stewardship-baseline.md)               | Evidence on owner-private recording routes, represented people, audio/transcript/derivative lifecycles, correction, deletion, and one personal-device pilot         | 2026-09-11    |
| [Remix agency and responsible reuse baseline](./remix-agency-and-responsible-reuse-baseline.md)                                       | Evidence on private composition copies, exact dependency/version plans, reuse terms, attribution, lineage, independence, updates, disputes, and one synthetic pilot | 2026-09-11    |
| [Relationship agency and consentful connection baseline](./relationship-agency-and-consentful-connection-baseline.md)                 | Evidence on follows, mutual friendship, ACL audiences, public graph exposure, stopping, block gaps, transition receipts, and one two-account pilot                  | 2026-09-12    |
| [Joyful delight and play agency baseline](./joyful-delight-and-play-agency-baseline.md)                                               | Evidence on feedback, decoration, celebration, surprise, motion preferences, trigger truth, cleanup, non-coercion, and one local synthetic preview                  | 2026-09-12    |
| [Automation agency and accountable-recurrence baseline](./automation-agency-and-accountable-recurrence-baseline.md)                   | Evidence on persistent-chat scheduling, recurrence and time-zone truth, occurrence identity, stopping, run receipts, remedies, and one synthetic message pilot      | 2026-09-13    |
| [Local-first agency and accountable-synchronization baseline](./local-first-agency-and-accountable-synchronization-baseline.md)       | Evidence on optimistic caches, browser persistence, tab convergence limits, canonical truth, conflicts, scope, cleanup, and one synthetic draft pilot               | 2026-09-13    |
| [Youth safety and age-appropriate agency baseline](./youth-safety-and-age-appropriate-agency-baseline.md)                             | Evidence on eligibility ambiguity, optional birthday boundaries, age assurance, guardian involvement, protective defaults, remedies, and one synthetic policy audit | 2026-09-14    |
| [Evidence agency and accountable product claims baseline](./evidence-agency-and-accountable-product-claims-baseline.md)               | Evidence on platform claim surfaces, exact-version support, qualifications, freshness, contradictions, correction families, and one synthetic claim pilot           | 2026-09-14    |
| [Support agency and accountable remedy baseline](./support-agency-and-accountable-remedy-baseline.md)                                 | Evidence on help discovery, consentful intake, acknowledgements, accountable handoffs, service-time truth, domain remedies, and one synthetic support pilot         | 2026-09-15    |
| [Change agency and humane product evolution baseline](./change-agency-and-humane-product-evolution-baseline.md)                       | Evidence on human-facing change gaps, previews, prior choices, compatibility, deprecation, sunset, rollback, remedy, and one synthetic preference pilot             | 2026-09-15    |
| [Personalization agency and accountable-memory baseline](./personalization-agency-and-accountable-memory-baseline.md)                 | Evidence on remembered choices, observations, derivatives, purpose, effects, correction, forgetting, reset, and a non-personalized baseline                         | 2026-09-16    |
| [Unified Thing history and timeline browser baseline](./unified-thing-history-timeline-baseline.md)                                         | Evidence on the in-memory editor journal, current-state-only Things, the notifications list engine, base Thing verbs, local-first primitives, adjacent epics, and the delivered timeline design concept | 2026-09-27    |

## Conventions

- Separate confirmed repository or live-service evidence from hypotheses.
- Date snapshots and name the command, file, issue, PR, or route that supports a
  claim. Link to source material when it can be shared safely.
- Never copy credentials, private user data, raw analytics payloads, or
  security-sensitive exploit detail into a note.
- Give every time-sensitive claim a refresh trigger. An open PR, CI run, or
  production behavior can change after the note is written.
- Prefer questions and competing explanations over invented certainty.
