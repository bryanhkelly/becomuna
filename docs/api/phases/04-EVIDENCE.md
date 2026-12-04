# Phase 04 — component alignment evidence

**Status: in progress; exit gate not met.** Work is serial on main. No Phase 05,
reporting calculations, dashboards, screens, or alternative API/SDK are added.

## Entry and verified slices

- Phase 03 functional tag: `api-functional-baseline-v1.0` at `44751f9`.
- Integrity baseline: `325cbfb`, [verify 47307449763](https://github.com/bryanhkelly/becomuna/actions/runs/47307449763). The evidence revision `b63b6c1` also passed [verify 47307947967](https://github.com/bryanhkelly/becomuna/actions/runs/47307947967). All previous tags stay unchanged.
- Shared context, error, receipt and cursor validation: `9008a41`, [verify 47308872409](https://github.com/bryanhkelly/becomuna/actions/runs/47308872409) passed.
- Shared collection and command-key schemas and released-grade mapper: `a580582`, [verify 47309581817](https://github.com/bryanhkelly/becomuna/actions/runs/47309581817) passed.
- Source-fact handoffs: `57cb42c`, [verify 47309821583](https://github.com/bryanhkelly/becomuna/actions/runs/47309821583) passed. Eight existing workstream consumer contracts contain table/field-grounded facts from 76 model tables; this is a source inventory, not independent execution of all facts.
- Explicit priority projections: `b67e229`, [verify 47311448482](https://github.com/bryanhkelly/becomuna/actions/runs/47311448482) passed. Canonical generated OpenAPI and SDK were reconstructed from exact generator output diffs, with generator diagnostics removed and the original drift checks restored. Existing typed consumer integration tests were updated.

## Component disposition

- CORE-05, CORE-06, AUTH-04, DATA-01: keep and consolidate existing foundation ownership. New shared receipt/result and operation-workspace guards are consumed by the existing modules. Opaque cursors now reject noncanonical encodings. Existing domain error distinctions are preserved.
- Learning: one released-grade mapper for learner and authorized guardian. Explicit contracts are separated from service and route registration in Learning, SIS, and Workspaces. Launch stage response is explicitly typed.
- REL-01: keep deterministic actor/operation/key identity and database replay. Shared schema reduces duplicated key declarations, but does not yet resolve Commerce UUID-only key constraints or all replay/payload-binding differences.
- BIZ-01/02/03/05/06/07/08: keep domain owners and distinct authorization/lifecycle rules. Full cross-domain scheduling, task/evidence, published versioning, and financial composition are not yet established by this pass.
- PLAT-01: retain verified notification feed/read/intent boundary. Campaign, CRM and survey integration passed the integrity gate separately. PLAT-02/04 transport and durable worker activation remain open; no external delivery is claimed.
- PLAT-03: actual file metadata/access/version consumers, teacher guides and standards are retained internal requirements, not dismissed as external storage transport.
- DATA-02: implemented, not promoted to verified. DATA-05 stays demand-driven; DATA-06/07 retain classification/affiliation ownership, not implied access. PLAT-06 is deferred to reporting.

## Contract impact

The integrity baseline had 267 operations, including 107 operations whose success
schema contained an unrestricted object. This slice preserves all operation ids,
paths, request schemas and error responses, and types 13 success projections.
The unrestricted-object operation count falls to 96. Authorized transcript
snapshots and guardian scope remain flexible versioned/domain payloads. Not all
96 remaining candidates are inappropriate, but their dispositions are not yet
complete. Explicit serialization now allowlists known response fields; no new
restricted fields or permissions are introduced.

- Learning: assignments, progress, private lesson notes, submissions, learner gradebook and authorized learner gradebook.
- SIS: students, daily attendance, academic transcripts and graduation eligibility.
- Workspaces: selected workspace and dashboard highlights.
- Launch: overview, establish, introduce, prepare and open stage fields.

The typed schema diff changed only the 13 named HTTP 200 responses. This is not a
claim of complete application consumption coverage.

## Environment and remaining gate

No database migration or historical artifact is changed in this pass. Isolated
Neon ledger is through `0019`; the primary development ledger is through
`0009`, with advancement remaining owner-authorized only. CI uses disposable
PostgreSQL 18, not primary/provider production acceptance.

The complete 04A–F gate remains open: remaining input/response audit, business
component composition, files/guide/standards implementation, finance and
background processing alignment, filtering/sorting evidence, module organization,
query-cost review, full synthetic cross-domain journeys, and remaining source
lineage proof. The retained formal-school-to-first-session and composed
marketplace scheduling/settlement journeys are still open. No aligned baseline
tag is created and Phase 05 is not authorized.

Transient lint/format and generator-drift failures in the intermediate commits
were corrected without weakening tests or changing migration history. The
committed artifacts come from the canonical generators, not hand-authored
output schemas.

## PLAT-03 — versioned brand and website media

- PR #27 candidate `c273322` passed [verify 47352130831](https://github.com/bryanhkelly/becomuna/actions/runs/47352130831), including authenticated SDK workflows, generated artifact checks, database scenarios, migration equivalence, architecture and smoke acceptance. Merged to main at `d3ad1f5`; [post-merge verify 47352893674](https://github.com/bryanhkelly/becomuna/actions/runs/47352893674) was still running at recording time.
- Migration `0022-versioned-site-media` binds verified image uploads to immutable brand and website revisions. Isolated Neon and primary `becomuna_v1` both record 22/22 manifest-matching ledger rows. Primary applied at 14:21:13 UTC on December 4, 2026, after owner authorization and successful pre-merge CI. The next unused migration is `0023`.
- The canonical runner could not execute here because psql and the configured migration URL were unavailable. As in the prior primary migration evidence, the Neon transport executed the exact frozen forward SQL with the existing advisory lock `847300`, server-side SHA-256 verification, full predecessor ledger guard and atomic ledger insertion. Independent readback verified the committed ledger and restricted function execution. No applied migration artifact was edited.
- The new internal authorization function denies app and public execution; the two domain commands grant app execution but deny public execution. All three retain security-definer execution. The accepted CI workflow uses a controlled file provider, not live R2 or a live scanner. Public and preview media delivery, maintenance and retention, and live-provider acceptance remain outstanding. PLAT-03 and Phase 04 remain open.

## PLAT-03 — public delivery and maintenance closeout

- PR #29 candidate `2134261` passed [verify 47354519763](https://github.com/bryanhkelly/becomuna/actions/runs/47354519763), merged at `d7fe341`, and passed [post-merge verify 47355107786](https://github.com/bryanhkelly/becomuna/actions/runs/47355107786). Migration `0023-site-media-delivery` exposes only version-pinned, activated images through existing authorized preview and public resolvers. URLs expire within 60 seconds and preview URLs are additionally bounded by grant expiry. Revocation prevents new URLs, not immediate invalidation of already-issued URLs. Responses are no-store and preview tokens are redacted.
- PR #31 candidate `0eb82da` passed [verify 47356417725](https://github.com/bryanhkelly/becomuna/actions/runs/47356417725), including the composed disposable maintenance test, and merged at `371783b`. Post-merge [verify 47392630434](https://github.com/bryanhkelly/becomuna/actions/runs/47392630434) was in progress at recording time. Migration `0024-file-maintenance-authority` grants a dedicated non-login role only claim and confirmation commands. Independent isolated catalog audit found exactly two executable authorization functions and zero readable/writable public relations. API roles have neither cleanup grant.
- Isolated Neon records 24/24 manifest-matching migrations; primary records 22/22, with no mismatches. Primary `0023`–`0024` application remains owner-authorized only. Next unused migration: `0025`. The maintenance command is disabled by default; its CI provider responses are controlled, not live R2 operations. No production worker credentials, approved scanner, storage verification, retention/legal-hold policy or worker schedule is established. Activated assets and verified quarantine remain excluded from cleanup; live provider and operational activation remain outstanding. No Phase 04 exit or Phase 05 start is claimed.

## DATA-02 — scoped filtering and deterministic pages

- PR #33 candidate `ce4452e` passed [verify 47394867977](https://github.com/bryanhkelly/becomuna/actions/runs/47394867977) after reconciliation with native curriculum PR #30. Merged at `0bb3e28`.
- The authenticated SDK journey verifies combined role/name filters, case-insensitive prefix matching, stable assignment UUID ordering, no duplicate rows, terminal cursors, malformed cursor rejection and foreign-operation exclusion. Existing tag-filtered record and historical assignment paging assertions remain. The component registry records this bounded evidence rather than claiming arbitrary search/sort support. No API, SDK or migration change.
- Native curriculum migration `0025-native-curriculum-manifest` is merged and present in isolated Neon; primary remains through 0022. Next unused ID: 0026. File maintenance post-merge verify 47392630434 passed. Phase 04 remains open.

## Operational staff placement — accepted integration

- PR #32 candidate `625f1e8` passed [verify 47397277345](https://github.com/bryanhkelly/becomuna/actions/runs/47397277345): 42 unit, 27 authenticated integration and 3 foundation tests, including the permanent ecosystem SDK journey, fresh/upgrade migration equivalence, architecture and smoke. Tested merge parents were current main `a3028ea` and candidate `625f1e8`. Merged at `64b3a82`; [post-merge verify 47398143366](https://github.com/bryanhkelly/becomuna/actions/runs/47398143366) passed.
- Migration `0027-operation-staff-placement` preserves campaign eligibility migration 0026. On isolated Neon, all 26 predecessor ledger records matched the manifest before application; the forward artifact SHA-256 was `642f9045131522b25bcc5f2c70bfa5736069e6f9195c3578154cd88ef1115077`. The exact forward SQL was applied in one transaction with advisory lock 847300, full predecessor and checksum guards, and atomic ledger insertion. Independent readback confirmed 27 migration records, four restricted staffing commands executable by becomuna_app but not PUBLIC, and the internal manager helper executable by neither.
- SDK acceptance verifies authorized staff placement, replay and changed-payload conflict, foreign-tenant and self-placement denial, bounded termination, unresolved coverage rejection, audited lineage, class staff placement, assignment publication and learner submission. It explicitly denies grade recording without separate individual learner access authority. Issue #26 is closed; #34 remains open.
- Primary `becomuna_v1` remains through 0022. Migrations 0023–0027 are merged and isolated-verified but not primary-applied. No new migration allocation is made by this evidence entry; PR #36 owns the tentative 0028 campaign message revision candidate. No Phase 04 exit is claimed.

## December 4 integrated checkpoint and response-contract inventory

- Main `2b17dad9d64ff92e635da6726ba85f12754f867e` passed [verify 47412468903](https://github.com/bryanhkelly/becomuna/actions/runs/47412468903), including lint, format, typecheck, database verification and scenarios, fresh/upgrade equivalence, generated contract checks, unit tests, authenticated API workflows, architecture, foundation and smoke. This is a verified intermediate checkpoint, not an aligned baseline.
- Independent read-only Neon ledger comparison against the exact checkpoint manifest: primary `br-quiet-surf-bedh51zp` has 22 records through `0022`; isolated `br-cool-salad-begljlym` has all 31 through `0031`. Both have zero version/model/schema digest mismatches. No primary mutation, migration allocation or provider execution was performed.
- Durable dispatch and receipt migrations `0030` and `0031` are merged; controlled CI acceptance is not live transport activation. URL management, external resources, Go Links and related integration are reserved for the designated implementation owner.

### Remaining success-response schema candidates

A read-only scan of the generated OpenAPI at the checkpoint inspected all 287 operations, their 2xx content schemas, local schema references, nested properties, array items and composition branches. It flagged object schemas without declared properties and with unrestricted or unspecified additional properties. There are 39 operations with matches under this explicit definition. The earlier 96 count used a historical scan; a comparable reduction is not established without rerunning that method. This is a candidate inventory, not a completed security or input-schema audit.

**Stable business DTO candidates (28 operations; type from authorized readback):**

- Identity: `listDependents`.
- Conferences: `listConferenceSlots`, `listConferenceBookings`, `createConferenceBooking`, `replaceConferenceBooking`, `cancelConferenceBooking`, `listConferenceSeries`, `createConferenceSeries`, `publishConferenceSeries`, `createConferenceSlot`, `prepareConference`, `completeConference`, `listConferenceNotes`.
- SIS: `createAcademicYear`, `createAcademicTerm`, `createAcademicStudent`, `placeAcademicStudent`, `recordDailyAttendance`, `adoptOfficialAcademicGrade`, `awardAcademicCredit`, `issueAcademicTranscript`, `recordGraduationDecision`, `recordStudentCustodyHold`, `recordStudentHealthVisit`, `createStudentSupportPlan`, `openStudentSafeguardingCase`, `recordPickupDecision`, `listRestrictedStudentRecords`.

Sensitive SIS projections require explicit field allowlists and negative access assertions; do not expose additional private records merely to improve typing.

**Nested flexible-payload candidates (11 operations; disposition requires owner review):**

- Guardian authority scope: `listGuardianAuthorities`, `establishGuardianAuthority`, `getMyWorkspace`.
- Versioned transcript snapshot: `listAcademicTranscripts`.
- Notification payload: `listMyNotifications`.
- Survey question configuration: `getMySurveyInvitationForm`.
- Task-history details: `listLaunchTaskHistory`.
- Website content, template contract or brand tokens: `listWebsitePublicationHistory`, `listWebsiteTemplates`, `resolveWebsitePreview`, `resolvePublicWebsite`.

Review the latter website projections with the URL/resource owner before editing shared boundaries. Flexible payloads are not automatically defects; document versioning, constraints and authorized exposure before retaining them. No generated artifacts were hand-edited and no contract change was made by this inventory.

Outstanding: response/input dispositions, shared-mechanism and source-lineage gaps, integrated URL owner handoff, full final regression, approved primary migration and persistent ecosystem acceptance. Do not issue the aligned baseline tag until the complete exit gate is met.

## Conference, SIS and Commerce contract closure

- PR #43 candidate `1bd0993` passed [verify 47416420994](https://github.com/bryanhkelly/becomuna/actions/runs/47416420994), merged at `a8d5f67` and passed [post-merge verify 47419567929](https://github.com/bryanhkelly/becomuna/actions/runs/47419567929). The actual canonical generators and formatter passed in run 47416107292; all four output blob hashes matched the committed artifacts. Exactly 28 stable success-response envelopes changed, with 287/287 operations retained and no unrelated contract changes. SIS restricted record details remain intentionally domain-specific and owner-authorized; no new confidential fields or permissions.
- PR #46 candidate `ca573ba` passed [verify 47420708160](https://github.com/bryanhkelly/becomuna/actions/runs/47420708160), merged at `3cb8f59` and passed [post-merge verify 47421952397](https://github.com/bryanhkelly/becomuna/actions/runs/47421952397). The eight UUID-only Commerce idempotency patterns now accept the canonical 8–128 character key alphabet, including all previously accepted UUIDs. The generated OpenAPI blob matched run 47419808235; generated SDK unchanged. Existing authenticated tests verified non-UUID purchase and free fulfillment, same-key replay, changed-price conflict, malformed key rejection and existing UUID callers. No SQL, migration, URL, reporting or screen changes.
- Read-only isolated 0031 catalog/function inspection confirmed purchase deployment replay binding (#48) and completion-policy, adoption and result replay binding (#49) remain incomplete. Coordinated both findings with operational database closure PR #47. Do not infer original deployment or policy effective dates from current state; no independently allocated migration or primary changes.

### Revised flexible-schema inventory

At `3cb8f59`, the earlier open-object-only scan flags 12 success-response operations and 18 input operations. A broader scan also detects literally empty schema objects (`{}`) that lack a declared type: three additional response operations and two additional input operations. The combined inventory is 34 distinct operations (15 response, 20 input, with establishGuardianAuthority counted in both). This is a structural inventory, not a finding that all flexible fields are unsafe or that every JSON schema form has been audited.

Additional response candidates: listClassCurriculumActivities configuration, listAssessmentScoringResponses response/prompt/scoringKey, listFixedAssessmentItems prompt/response. Additional input candidates: releaseInstructionActivity prompt and recordInstructionActivityResponse response. Review each with the relevant owner for actual kind-specific payload and disclosure requirements, not a blanket ban. Website fields remain coordinated with PRs #41/#42; survey configuration with PR #44; operational completion payload and authority issues with PR #47.

PR #50 adds focused regression tests to the existing API test suite for the 28 aligned response contracts, eight aligned Commerce key schemas, duplicate operation IDs and negative stable-schema fixtures. The test permits documented nested domain payloads and does not replace canonical generation or authenticated scenario acceptance. Full candidate CI remains required before integration. No Phase 04 acceptance or aligned baseline tag.
