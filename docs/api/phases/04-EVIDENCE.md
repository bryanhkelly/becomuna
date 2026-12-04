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
