# Phase 04 — Architecture cleanup and component alignment

Version 1.0 | Serial execution | Becomuna API | Single integration owner

## Assignment and entry gate

Begin only after [Phase 03](https://github.com/bryanhkelly/becomuna/blob/1244ed2dfd2223d6c6f87ac3a88e08242c14e919/docs/api/phases/03-REPOSITORY-CLEANUP.md) and the verified functional baseline tag. Read [serial execution rules](README.md), the accepted Phase 02/03 evidence, the component registry/catalog, development standards, API conventions, module template, capability registry, consumer contracts, database model/compiler/security/manifest and current application code. Review the entire backend as one product.

This is a controlled maintainability, consistency and reuse phase. Do not rebuild WS-00, reintroduce Sections or Class Versions, create a separate noncredit system, introduce microservices or alternate APIs/SDKs, copy Brentwood source, add application screens or implement WS-09 metrics/dashboards. Preserve actual verified business behavior and tenant/security boundaries. Native Classes, independently valid self-paced learning, common gradebook and separately authorized academic credit are non-negotiable.

Use one serial agent and cohesive commits. Re-read exact main before each pass. Compare behavior and generated contracts against `api-functional-baseline-v1.0`. Record a deliberate consumer impact and regression test for every intentional contract change. Do not claim breaking changes are harmless because screens are not yet wired. Prefer additive or coordinated changes; no unnecessary legacy compatibility layer for synthetic records.

## Review findings to verify, not blindly repeat

At integrated main 32b8ba0, the generated OpenAPI contained 250 operations. 107 had an unrestricted object somewhere within a successful response schema; some are legitimate flexible payloads, while others are entire records or collection items. Current examples: getMyWorkspace, getClassLearningProgress, listClassAssignments, listAuthorizedLearnerGradebook, listAcademicStudents and getLaunchOverview stage fields. Explicit invoice and CRM prospect DTOs are useful positive examples.

Commerce had several UUID-only idempotency keys, while Launch used the canonical 8–128 character pattern. Learning service/routes were approximately 1642/1611 lines, Launch service/routes 1434/1424, Programs service 1176. Large size is a review signal, not an arbitrary refactoring target.

The registry showed DATA-02 filtering/sorting implemented but not verified; DATA-05 search, PLAT-02 email/SMS, PLAT-03 files, PLAT-04 background work and PLAT-06 geography deferred. Some may be activated during Phase 02. Re-inspect before acting. Activate only for real consumers and evidence; geography and reporting-specific components belong to Phase 05.

## 04A — Inventory and component ownership

1. Derive an inventory from registered routes, generated OpenAPI, services/repositories, restricted DB function signatures, model entities, registry and consumer contracts. Map each actual component to owning module, public contract, authorized actor/scope, state transitions, dependencies, consumers, tests, migration and source facts. Use existing registry/catalog rather than introducing a new architecture database.
2. Identify concrete duplicates, inconsistent contracts, missing shared mechanisms and unnecessary coupling. Classify keep, consolidate, improve, retire or intentionally domain-specific; cite source paths and behavior evidence. Verify duplicates before removal; similar names do not imply identical semantics.
3. Establish the actual public cross-domain boundaries. No private cross-module imports, duplicated owner decisions, generic table access, cycle or separate state store. Reuse existing composition boundary and restricted owner database commands with explicit orchestration. Keep authority and transactions coherent, especially where a decision and event must commit together.
4. Prioritize security and data integrity first, then typed consumption and reusable mechanisms, then internal file organization. Fix functional defects with regression evidence rather than hiding them in refactors; if major retained functionality was missed, return to the Phase 02 gate and rebaseline before resuming.

## 04B — Canonical API and SDK contracts

- Audit every success response and input schema, not just the 107 historical candidates. Replace generic stable business records and collection items with explicit schemas and typed DTOs. Preserve genuinely variable metadata, content and versioned payloads with constrained/discriminated structure where appropriate; document why each remaining free-form field exists.
- Start with workspace projections, learning progress/assignments/gradebook, academic student/record projections and Launch readiness/stages. Define actual fields, nullability, enum states, date/timezone and revision identifiers from authorized readback, not guesses. Avoid serializing sensitive/private fields merely to improve typing.
- Standardize request validation, collection shape {items,nextCursor}, bounded limit 1–99, cursor tied to stable unique ordering, consistent filters/sorts and typed response/error contracts. Fix partial-page assumptions, unbounded scans and N+1 lookups with scoped projections or indexed queries where actual evidence supports them.
- Reconcile idempotency key format and payload binding across modules. Prefer existing 8–128 character contract, preserve existing valid UUID callers, use stable command/receipt identity derived from authenticated actor, operation and key, not variable request payload. Validate same key/same intent replay, changed payload conflict and no duplicate effects. Keep expectedHead/revision concurrency separate; do not impose idempotency on pure reads or add a second command framework.
- Normalize exact decimal strings for money/points, UTC instants, explicit local calendar timezone, optional versus nullable values, stable state/error vocabulary and correction lineage. Preserve domain-specific distinctions (presence vs official attendance, eligibility vs entitlement, intent vs delivery).
- Review common error handling, correlation IDs and redaction. Do not leak raw database errors, credentials, tokens, private notes, survey escrow or other restricted payloads. Public/preview/invitation/provider operations must retain exact explicit access evidence and no anonymous fallback.
- Generate OpenAPI and SDK from code only. Add compile-time SDK consumption examples/assertions for ordinary personas and authorized projections. No hand edits to generated files, loose casts as the final contract, alternate SDKs or response field removal without explicit reviewed disposition.
- Strengthen existing architecture/foundation/contract checks where useful: duplicate method/path/operation ID, unsafe generic stable DTO, unresolved DB function or inconsistent required access contract. Test the check itself; no parallel QA platform or blanket bans on legitimate metadata.

## 04C — Align shared business mechanisms

Work in the following order, using actual source duplication or verified consumer needs. Do not extract a universal framework merely because two domains share verbs.

### Identity, scope, permissions and consent

Use the existing verified actor, represented context and restricted transaction manager for all applicable reads and writes. Review selected organization/operation/site, effective role, temporal revocation, guardian purpose and resource relationship predicates. Ensure tenant and same-tenant actor isolation, pooled context cleanup, no owner credential or broad table grant. Keep formal networks/affiliations separate from tags and classification; neither is implicit authorization.

Reconcile consent evidence primitives (immutable policy content/version, purpose/scope, accepting actor, represented subject, timestamp, expiry, decision, revocation and history). Reuse applicable canonical model/owner commands; keep enrollment consent, communication preferences/marketing opt-out, custody authority and research/disclosure policies distinct. Preserve already verified consent records and refusal behavior.

### Scheduling and capacity

Identify actual duplication across Class occurrences, room/resource reservations, conference availability and professional engagement scheduling. Share only availability, overlap, capacity/concurrency, timezone and revision primitives where semantics genuinely match. Retain domain-specific eligibility, slot ownership, booking/cancellation and supervision rules. Verify conflicting room/slot reservation, race, retry and reschedule behavior without fictional sessions for self-paced learning.

### Tasks, requirements and evidence

Align WS-06 task/dependency/assignment/completion/history and versioned requirements/evaluation/evidence contracts with actual WS-07 assurance and WS-08 deliverable consumers. Separate the reusable subject/scope/evidence mechanism from Launch Studio's stage model. No competing task store or generic workflow engine. Prove each consumer's authorization and completion prerequisites; preserve immutable evidence and version lineage.

### Notification intent, communication and background work

Keep one event-to-intent-to-processing pipeline. Originating domain owns authoritative business state/event; shared communications owns recipient selection, preferences/consent/suppression, dedupe, delivery attempts, invalidation, retry and receipt reconciliation. Review assignment release, conference, instructional/launch and commerce producers. Keep queued, accepted, sent, delivered, bounced and failed semantics distinct; verify controlled provider receipt and retry behavior without real contact or fabricated success.

Activate PLAT-02/04 only to satisfy existing durable transport and background consumers if not already complete. Use existing database/event/receipt model and deterministic recovery rather than adding a queue technology without need. Verify atomic intent, worker contention, retry limits and stale work invalidation.

### Files and published versioning

Use one authorized file metadata/access/version/checksum/lifecycle mechanism for actual learning attachments, teacher guides, evidence and documents. Validate allowed content type and size, scope and expiry; no arbitrary path or provider URL access. Storage transport remains a documented external boundary when unavailable. Activate PLAT-03 with real consuming code, tests and ownership if Phase 02 has not already done so; do not reimplement it.

Review shared draft/review/approve/publish/withdraw and immutable version pins across curriculum, assessments, brand/website, requirements, surveys and policy versions. Reuse safe lifecycle mechanisms where compatible; domain-specific publication authority and resulting availability remain separate. Never change previously issued or published snapshots in place.

### Finance, benefits and fulfillment

Keep one exact money, currency, allocation, balance, entitlement and correction/reconciliation mechanism. Align purchase and price pins, invoice/settlement/refunds, benefit reservations/consumption, sponsorship, licenses and professional earnings. Do not create a reporting ledger or infer paid settlement from request data. Verify immutable ledger lineage, cap races, replay, authorized finance scopes and free enrollment independence.

### URL, navigation and distribution services

Complete the retained [URL and distribution alignment](04-URL-NAVIGATION-DISTRIBUTION.md) gates before Phase 04 acceptance. Coordinate external resource persistence with the existing serial candidate; restore Go Links as a shared managed capability and retain canonical UUIDs behind human-facing URL representations. No screen wiring or reporting implementation.

### Search, filtering and relationships

Verify DATA-02 across real list consumers, stable deterministic pages and documented supported filters/sorts. Activate DATA-05 search only for demonstrated directory/catalog/administration needs with bounded queries, tenant-aware authorization and actual consumers. Reuse DATA-06 tagging and DATA-07 formal affiliations/relationships. No generalized arbitrary graph query or search index before a demonstrated need. Defer PLAT-06 geography to WS-09.

## 04D — Internal organization and database maintainability

- Organize oversized modules by actual business capabilities within the existing modular Fastify architecture. Candidate subdivisions: Learning study, assignment lifecycle, assessment, gradebook and completion; Launch task/evidence, qualification, publication/brand, public links and audience capture; Programs catalog/curriculum, deployment/registration and enrollment. Keep the module public registration boundary and stable operation IDs. Extract private contracts/mappers/policies only where responsibilities are distinct and tests improve maintainability.
- Reduce duplicate schema definitions, mappers, error translation, command helpers, scoped queries and repeated pagination logic. Keep foundation free of domain imports. Do not impose abstract base classes, a universal repository or a line-count limit.
- Review canonical DB command functions, security-definer search paths, grants, scope predicates, table constraints/indexes, correction and audit history. Consolidate only genuine duplicated mechanisms after comparing their authorization and transaction semantics; keep distinct decisions distinct. Use forward-only migrations for necessary DB changes, regenerate canonical compiler output and verify fresh/upgrade equivalence; never rewrite applied artifacts.
- Remove dead code or unreachable candidates only after call-site, contract, migration and test inventory confirms retirement. Preserve test fixtures, provenance and accepted business requirements.
- Review representative workspace and administrative query costs using realistic synthetic volumes, bounded pages and safe read-only query plans where useful. Optimize measured problems, not speculative infrastructure. Record baseline versus after evidence.
- Keep existing architecture, component and access registry gates accurate. Every new component must name owner, dependency, public contract, actual consumers, tests and limits. Do not activate all deferred components for checklist completeness.

## 04E — Prepare reporting source facts, not reporting implementation

For each domain update the existing consumer contract with authoritative entity/event, stable identifier, grain, actor/subject, organization/operation/site/Class and relevant relationship scope, effective versus recorded timestamps, timezone, revision/correction and supersession lineage, restricted fields, consent/disclosure and data freshness. Distinguish operational records from derived facts. No dashboard calculations or new reporting engine during Phase 04.

Cover at minimum:

- Identity/relationships: organization, site, operation, partner/affiliation, tags and scoped persona authority.
- Enrollment: eligibility, admission, reservation, placement, enrollment, withdrawal/transfer and consent version.
- Instruction: planned and actual delivery, participation, operational presence and attendance evidence.
- Learning: study time, activity, assessment attempts, mastery, released grades and completion.
- SIS: official attendance, grade adoption, academic credit, transcript/credential issuance and correction.
- Launch: qualification, readiness, requirements, authorization, publication, interest and opening.
- Communications: campaign audience and decisions, engagement, actual delivery receipts, survey response mode and confidentiality; disclosure policy pending where required.
- Commerce: funding commitments/allocations, consumption/reversal, invoicing, settlement, entitlement and professional engagement.

Use the stable synthetic ecosystem to prove representative source lineage. Identify real missing or ambiguous source facts and correct their operational recording, not their future metric formulas. Hand off candidate dimensions and disclosure constraints, not independent dashboard-specific calculations. WS-09 will own authoritative metric definitions, geographic intelligence, aggregation, export and small-cell disclosure.

## 04F — Regression and application-consumption readiness

After each cohesive alignment slice, execute affected domain journeys, negative/replay/concurrency checks, SDK generation and full integrated verification as appropriate. Before final acceptance run the complete Phase 02 combined scenario suite, REF-01–06, all 16 SQL scenarios/four races, fresh/upgrade/compiled catalog equivalence, exact main CI, typecheck, lint/format, architecture, foundation acceptance and smoke. If a migration is necessary, verify isolated Neon and align approved development runtime through the same forward-only protocol; no reset or credential rotation.

Review application-facing contracts for actual teacher, learner, guardian, registrar, room facilitator, site leader, administrator, national/denominational executive, funder, partner and professional-provider experiences. At this stage ensure operational projections are typed, appropriately scoped and reasonably efficient; future reporting dashboards remain Phase 05. Do not build screens or add Brentwood imports to API/SDK.

Compare before/after behavior and API schema against the verified functional baseline. Document intentional contract changes, migration IDs, negative tests, source-fact updates and measurable improvements. Reconcile all capability and component registries, consumer guides, database handoff/provenance and test evidence. No removal of accepted business verbs or access restrictions without explicit owner disposition.

## Exit gate

- Existing accepted behavior preserved with complete regression and independent readback.
- Typed operational API/SDK contracts aligned; remaining intentional flexible schemas documented, no unexplained generic business DTOs.
- Reusable mechanisms have one authoritative owner and tested actual consumers; unnecessary duplication and unregistered dead code resolved; intentional domain distinctions retained.
- Canonical migration/compiler/manifest and runtime acceptance maintained, no historical artifact changes.
- Organized modules, accurate documentation and no obsolete active execution instructions. Reporting source facts are stable, scoped and correction-aware.
- Exact main full CI green. Record final revision and evidence; create annotated `api-aligned-baseline-v1.0` only on verified final commit, without moving any existing baseline tag.

Stop here. Report the component inventory/disposition, contract changes, measurable maintainability or performance results, actual verified journeys, migrations/environment, remaining bounded external dependencies and source-fact handoff. WS-09 reporting/intelligence is the next serial assignment and requires its own directive and acceptance criteria.
