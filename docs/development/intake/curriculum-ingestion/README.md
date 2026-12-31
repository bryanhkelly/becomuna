# WS-CURRICULUM-INGESTION — initial execution brief

Owner-directed start: December 15, 2026. Integration target main. Coordinate shared state and migration allocation with WS-00 and current Knowledge-to-Product, curriculum marketplace, AI execution and Launch Studio owners. Do not restart those assignments.

## Outcome

Deliver external curriculum-as-code ingestion with independent plan and content uploads, private full-breadth scaffolding, incremental asset fulfillment, versioned native delivery and independent approval. No requirement to generate a curriculum inside Becomuna.

## Slices

1. Reconcile native tables, restrictions, routes, SDK and current acceptance. First independent slice: strict versioned plan validation, stable keys, course composition and delivery requirement reference integrity; no protected writes or new endpoint.
2. Reconcile canonical blueprint/import/export and native production draft import with issue #118. Implement validate/preview, idempotent scaffold, persisted native mappings and readback; coordinate migration if proven necessary. Use existing scoped commands; no parallel model.
3. Fulfill planned assets using Files and candidate lineage; validate bytes, digest, rights and expected revision. Preserve manual changes; return conflict and partial failure reports; support retry.
4. Resolve shared lesson reuse, immutable release pins and delivery readiness; implement independent review and separate release using existing governance. Preserve class adoption and learner records.
5. Integrate Brentwood Studio via canonical contracts: inventory, import preview, course composition, delivery readiness, review, errors and author/teacher/learner visibility. No design overrides or fake transaction success.
6. Export round-trip and prove end-to-end acceptance in an isolated runtime, then coordinate independent review and both canonical CI jobs.

## Acceptance fixture

Use a synthetic multi-course package first. Authorized From Fragmentation to Flourishing planning target: six courses (one introductory masterclass, eight-session foundations, four-session family, church, leadership and facilitator courses), eight shared modules, 24 core lessons, 25 session definitions, five native delivery modes plus instructional patterns, and a variable asset inventory. Specialized courses are proposed, not approved. Keep original proprietary documents and generated content out of Git and external providers until rights are established. Do not hardcode TTM counts or terminology into the platform. Reflection remains private; no clinical credential or treatment claims.

## Acceptance gates

- Validate without writes; reject unknown schema, missing/duplicate/dangling keys, invalid delivery modes and inconsistent required assets.
- Scaffold complete draft portfolio from plan-only package, replay same digest without duplicates, reject conflicting replay and cross-tenant writes.
- Upload one asset, fulfill exact planned identity, read back actual bytes and source lineage; replays safe, wrong type/digest/rights denied. Unrelated draft/approved content unchanged.
- Required and optional assets differ by delivery mode. Incomplete drafts hidden from learner and registration; release only after independent authorization. Prior class pins remain stable.
- Prove approved course through adoption, enrollment, learner activity, assessment and completion. Test native and external production paths; no live spend, primary migration or deployment without separate authority.

First slice is validation only; no claim of import or release acceptance.

## Initial implementation checkpoint

PR #176: portable plan validation plus read-only revision and incremental content batch preview in the Programs module. Plan identity and normalized semantic digest distinguish scaffold, same-revision replay, conflicting replay, stale revision and revision changes. Preview lists added, changed and removed keys; removal is a proposed difference, never deletion authority. A content batch pins the exact plan revision/digest, batch key and planned asset key, type, claimed native asset UUID and SHA-256. Preview rejects unknown keys, kind mismatches and duplicate batch keys. It reports untouched requirements and explicitly does not verify bytes, rights or publication authority.

Native authoring currently creates course-scoped unit/lesson/activity identities and restricts activity kinds. Do not coerce every planned asset into a learner activity: transcripts, slide decks, rubrics and other companion assets need their proper native relationship. Existing authorCurriculum replay is not a complete package reconciliation contract. The next persisted slice must pin authoritative plan head, resolve and verify content through Files, coordinate curriculum_imports/external refs, preserve exact course identity across revisions, and enforce missing required assets before release. The pure preview may be reused but must not be exposed as a successful import.

Initial CI run 49665313499: browser-regression passed; verify stopped at missing product-document headings. Headings corrected in subsequent commits; full verification and independent review remain required.

Course composition also permits a subset of shared lessons within the selected modules, plus course-owned asset requirements. Delivery references must remain within the selected course content. A synthetic six-course, eight-module, 24-lesson, 486-asset test exercises this scale without licensed source material. Tests are authored, not declared passed until CI reports execution.

## Native scaffold compiler checkpoint (December 15)

The portable plan now supports explicit native lesson activities with stable keys and asset requirement references. Asset type is independent of native activity kind; no inferred task for a companion asset. The read-only scaffold compiler uses the shared deterministic identity helper with publisher/package/course scope, preserving course identity across revisions and deriving new version, unit, lesson and activity identities for each revision. Reused lessons have distinct native placements, with stable external keys. It emits course/lesson/activity references matching the existing one-target constraint on curriculum_external_refs. Missing explicit activities block structural completion. No asset links, permission claims, persistence or publication are implied.

Verified source-model reconciliation: curriculum_imports requires owner_id, source_asset_id, format, source_system, digest, state and report, with unique owner/source-system/digest. curriculum_external_refs supports exactly one course version, lesson or activity target; units and planned asset keys belong in the import report, not invented foreign keys. Keep authoritative source-byte digest separate from the normalized plan digest. Persist the normalized plan and native mapping together under a restricted transaction, resolve publisher and source asset from trusted context, and serialize revision changes per publisher/package. Existing author_curriculum inserts the course and version together, and its replay checks are insufficient for arbitrary package changes; native revision and full digest conflict handling must be added before activation. Publication must refuse unfulfilled required assets, including attempts via the ordinary course publication route. Coordinate any new commands and migration with WS-00 and issue #118; no new persistent model is required for the initial report/mapping representation.

CI run 49666998256: browser-regression passed; documentation and coordination check passed; verify failed on seven floating node:test registration promises. Corrected test registrations using the repository lint convention. New compiler and mapping tests require same-revision execution; no claim of successful runtime import.

## Initial persistent scaffold candidate (December 15)

CI run 49668329570 passed lint and failed on three Prettier differences; exact CI formatting corrections were applied to all three files. The first persistent candidate lives in database/schema/closure (not registered migration): curriculum-plan-scaffold-candidate.sql and curriculum-plan-scaffold-scenario.sql. It derives publisher from authorized operation, requires organization catalog authority and the current owned source digest/rights grant, serializes initial package identity, persists the import report and native course drafts through author_curriculum, derives unique external references, and records one domain event. Exact replays return the original import receipt; conflicting payloads fail. The transaction refuses all imported draft publication through a state-transition guard until a separately accepted readiness contract replaces it.

The disposable scenario is wired to the existing scenario runner; installation, temporary restricted command grant, synthetic fixture and mutations roll back. It tests native records and reference counts, exact replay, conflicting replay, atomic rollback of a second-course failure, wrong digest, foreign source, revoked source and blocked release. SQL fixture metadata is synthetic boundary evidence only, not managed bytes or API acceptance. The initial candidate supports revision one only and does not implement fulfillment or authorize publication.

Before activation: bind the normalized compiler output to verified managed plan bytes inside the trusted service; do not accept a caller-supplied compiled manifest at an HTTP boundary. Reconcile plan/compiled digest verification and publisher identity, scope readback, later native revisions, rights and fulfillment; independently review database authorization and release closure; allocate and verify the migration with WS-00. No primary migration, grants, generated SDK edits or provider execution. No claim of passing the new SQL scenario until the run completes.

## Incremental native content candidate

CI run 49669356810 passed browser regression and reached database scenarios; the scaffold rehearsal failed because the disposable database did not have the optional becomuna_api_runtime role. The candidate now revokes that role's privileges only when present, keeping PUBLIC and becomuna_app revoked outside the rollback-only scenario.

The initial content fulfillment candidate pins the original plan import, package key, revision and normalized digest; separately validates the batch manifest source and its grant; validates each planned asset key, digest, current rights grant and supported MIME type; and resolves native activity placements from persisted external refs. An immutable content batch import record and event preserve the original scaffold receipt. Same-batch replay returns the original identity; conflicts and attempts to replace an already fulfilled key under a new batch fail. Shared instructional assets can link to multiple native draft placements without recreating them. The scenario exercises two reading placements, duplicate/replacement rejection, wrong kind and revoked rights. Batch preview now requires the exact grant identity.

Scope is initial reading (PDF/plain text/HTML) and video (MP4/WebM) activity links only; other companion assets, native assessments, subsequent revisions, managed-byte verification, production candidate integration, persistent readback and delivery readiness remain outstanding. A content receipt is not editorial approval, and the publication guard remains closed. The fixture uses synthetic database asset metadata, not real Files uploads. Neither candidate is allocated as a migration or exposed to the runtime. Both CI jobs and independent review remain required before main integration.

## Managed manifest preparation

CI run 49672797219 passed browser-regression, lint, formatting and the earlier verify gates but failed the disposable scaffold scenario at resolve_scope_ref: the synthetic operations lacked canonical operation entity refs. Added both operation refs, without relaxing authorization.

The Files service now has an internal readCurriculumManifest consumer of the existing authorized upload inspection. It refuses non-activated/unverified uploads, personal recipient/assignment files and non-JSON content. A bounded private-storage read checks HTTP status, MIME, declared byte size, SHA-256 and valid UTF-8/JSON, with no redirect, before returning data. The Programs preparation helpers derive scaffold publisher identity and source lineage from that managed result and compile the validated plan internally; batch preview retains validated canonical batch and aligns the 1,000-item bound with the SQL candidate. Tests cover byte substitution, metadata mismatch, oversized input, malformed JSON and trusted manifest scope. No HTTP route was added.

This is managed manifest preparation, not end-to-end Files acceptance: the candidate commands still require activation, verified source-to-transaction binding, current scope and rights recheck, per-content managed upload/byte validation, and authoritative imported-plan readback. The batch helper takes the plan from its future trusted caller, not from a public request. The release guard remains closed. No live storage call or production mutation was performed. New tests and the corrected SQL scenario still need same-head CI and independent review.

## Delivery readiness projection

CI run 49675073064 failed the private cross-module dependency gate because Programs imported the Files implementation type. Replaced that dependency with a consumer-owned structural interface; eventual application composition must inject the authorized Files service. No architecture exception was introduced.

The readiness projection is a pure, unregistered Programs function. It pins evidence to the exact normalized plan digest, rejects unknown/duplicate asset keys, distinguishes missing, unverified, rights-blocked, editorial-review-pending, placement-pending and ready content, and reports required versus optional items separately by delivery plan. Missing activity definitions also block content readiness. Its evidence must come from scoped native readback; the projection does not itself verify evidence, confer authority or allow publication. Tests cover different readiness outcomes across courses, missing optional material, revoked rights, incomplete native placements and wrong plan digest. The database release guard remains closed until native delivery-specific release and adoption semantics are reconciled and accepted.

## Main integration and native readback checkpoint

PR #176 merged into main at 6ec4bc552a7b7a6e23597fd89d97a911a9d0f24e. Both canonical jobs passed at da915f654e8376400c21635be309d8be15b434a7 in run 49676570606, including the rollback-only scaffold/fulfillment scenario. This is development integration, not activation, independent review or deployment acceptance. Issue #178 requests WS-00 allocation and ownership coordination.

The next disposable candidate, curriculum-plan-readback-candidate.sql, returns scoped plan and inventory readback using the existing import receipts, pinned batch lineage, Files activation metadata, current instruction rights and actual activity asset links. Native placement completeness checks the expected course/version/unit/lesson/activity identities and mappings, rather than trusting a receipt. It reports missing content, missing placements and revoked rights; activation metadata is not a fresh storage-byte read. Editorial approval, byte reverification and publication authority remain false. The existing rollback scenario adds cross-tenant denial, missing placement, missing asset and revoked rights assertions. No new tables, runtime grants or migration registration. Verification is required on the new head before integration.

## Managed content preflight

PR #179 merged at ff22e767caae821208322f65f046031579124aa5; both canonical jobs passed at 9fcb53036c4e37ee624143aab03d71d721fd1f73 (49686531051). Native inventory readback is development-integrated, not activated.

Files now shares its authorized curriculum-upload inspection between manifest reads and content reverification. The internal batch preflight reads the verified manifest, validates the pinned plan, checks publisher and content identity, streams each activated managed object through existing storage integrity verification, and returns exact digest/MIME/byte-size evidence. No second storage adapter. Initial reading/video only; at most 20 assets and 200 MiB per preflight, with the existing 100 MiB per-object limit. Larger content inventories require incremental batches; metadata preview limits are not execution limits. No live storage acceptance, transaction, rights approval, route registration or release authority. The trusted caller must derive the current plan and publisher scope from native readback, recheck rights and current records in the restricted transaction, and coordinate activation under issue #178. New tests are not declared passed until CI completes.

## Activation boundary rehearsal

PRs #180 and #182 merged together at 6de83b602221769c12fc7a10ff8e71d1fc4ecc6f. Both canonical jobs passed on combined head 943b39a5313aa8826d1cd11f177e86acf2118667 (run 49703161784). All previously developed slices are on main.

For the remaining activation boundary, the disposable scaffold and fulfillment candidates require managed, activated, non-assignment Files metadata, matching owner/digest/MIME, and current instruction grants under transaction-held locks. Newly supplied files must match the selected operation; an existing imported plan retains publisher-scoped lineage. Batch verification limits now agree with the service (20 assets and 200 MiB). Synthetic activation metadata in the rollback scenario tests unmanaged source/content denial; it is not evidence of storage byte verification or real malware scanning. The shared helper is not granted to runtime. This does not register a migration or activate a route. Concurrent revocation acceptance, independent review, WS-00 allocation and generated SDK/consumer binding remain required under issue #178.

## Restricted command composition

PR #184 merged at 7b44955ed6c24948605e2d3e115377730e810bbc after both canonical jobs passed (49705392347). The next slice prepares Programs service and repository bindings for the allocated scaffold, readback and fulfillment commands. The service derives plan content from managed Files or authoritative scoped readback, verifies the native receipt's package/revision/digest and publisher, and performs external verification before opening a restricted write transaction. Request input carries only operation, managed upload, rights grant and existing import identity; no caller-supplied compiled structure, plan or evidence flags. The database rechecks scope, managed metadata, rights and placement. No registered route, generated SDK change, new permissions or production migration until WS-00 allocation under issue #178. Unit tests exercise the receipt contract; actual command integration and independent acceptance remain outstanding.

## Native inventory and delivery readiness composition

PR #185 merged at f3e4e81c5d79f759af1d8b25393518e2a11b8640 after both canonical jobs passed (49708839396). The unregistered Programs command service now binds its readiness projection to the complete, validated native inventory. Missing, duplicate, unexpected or contradictory receipt items fail closed. Managed activation is not fresh byte verification; the current native readback intentionally asserts neither fresh verification nor editorial approval, even for fully linked assets. Required and optional delivery inventories remain distinct. Added unit coverage; CI and actual restricted-command integration remain outstanding. WS-00 allocation and independent activation acceptance under issue #178 still block registering runtime commands/routes. No new migration, grants, application routes or generated contracts in this slice.

## Activation (December 23)

Product-owner directed. The scaffold, fulfillment and readback candidates described above became migration `0180-curriculum-plan-import` under permanent names, and their files in `database/schema/closure` were removed. The rehearsal scenario became API tests on the example package, with `scenarios/curriculum_plan_boundaries.sql` for the grants. Slices 1 to 3 are implemented for the first plan revision, with an import list added. Slice 4 (delivery readiness, editorial review and release), later revisions and export remain; the publication guard stays until then. Evidence: [activation log](../../log/2026-12/2026-12-23-curriculum-plan-import.md).

## Readiness, review and release (December 23)

Product-owner directed. Slice 4 is implemented for the first plan revision in migration `0182-curriculum-plan-release`: the database derives each course's readiness from its native records, binds a review to a digest of the content, and enforces both when the course is published. The product owner chose that anyone with curriculum access may approve, so this review is not required to be independent. The unregistered readiness projection in the Programs module was removed, because the database now decides. Later revisions and export remain. Evidence: [release log](../../log/2026-12/2026-12-23-curriculum-plan-release.md).
