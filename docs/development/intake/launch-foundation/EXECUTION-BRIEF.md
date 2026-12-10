# Launch Foundation — reusable backend

**Revision 3 · 2026-12-10.** This is a bounded execution assignment, not a standing standard or acceptance claim. Historical [Revision 2](https://github.com/bryanhkelly/becomuna/blob/41e3e7f90b863663405bf98fda11f73d498d9175/docs/development/intake/launch-studio/EXECUTION-BRIEF.md) and [draft PR #114](https://github.com/bryanhkelly/becomuna/pull/114) remain source evidence, not active renderer authority. Refresh main, current PRs, schema, existing APIs, CI and ownership before coding.

## 1. Outcome and ownership

Launch Studio is an institution launch orchestration workspace, not a new SIS/LMS or website engine. The eight workstreams are Website & Brand, Programs & Curriculum, Faculty & Staffing, Outreach & Recruitment, Enrollment & Registration, Operational Readiness, Opening Readiness Review and Transition to Site Operations. They may progress concurrently; dependencies constrain specific commands/readiness, not a rigid wizard. Foundation owns reusable lifecycle, evidence, private production briefs and decisions. Existing domain modules own canonical business entities and commands. Start with the existing [Launch module](https://github.com/bryanhkelly/becomuna/tree/main/apps/api/src/modules/launch), WS-06 and SC-03; inspect existing launch records, requirements, brand, websites, qualifications, packages, authorization, programs, people, registration, files and work-product models. Do not duplicate them.

## 2. Deliverable contracts

Define a versioned typed contract for workspace identity and scope, eight workstream keys, state, revision, blockers, readiness and linked existing resources. Reuse launch identity where semantics fit; do not create a second institutional identity or workflow engine. Distinguish workstream state from authoritative operational readiness. Support resumption, independent progress, actionable next steps, and traceable transition to operations; no automatic activation. Define finite transitions and guards; distinguish not started, in progress, blocked, ready for review and approved as applicable, without treating a draft as a completed requirement. Coordinate final names with existing contracts.

Raw input: preserve append-only original text, structured manual inputs and references to immutable approved file/source versions, digests, retrieval time and rights, actor, represented subject, scope and source lineage; keep large objects in existing storage. Support authorized flyer, URL, photo and document references without copying raw blobs into revisions. Use existing upload/security boundaries; URL fetches and extraction belong to shared Source Intelligence. Redact logs, isolate tenants, follow existing retention/deletion policy; audit lawful deletion without falsely claiming raw data still exists.

Structured institutional brief: private versioned WIP with typed common envelope and workstream-specific schemas, incomplete-draft support, evidence links, missing/conflicted values, source/inferred/recommended/user-confirmed status, manual edits and precise provenance. Canonical facts remain referenced projections, not duplicated authority. Separate original input, WIP, proposed changes, approved output references and actual canonical records. Version contracts; reject unsupported fields and unbounded payloads. No universal agent framework or generic schema free-for-all.

Decisions and approvals: distinguish authoritative facts, human-approved choices, proposed changes and flexible drafts. Store scope/path, source, actor, revision and review record; approvals are explicit authorized commands. Protect unrelated approved choices on targeted edits; require authorized reconsideration of affected choices. Approval of a private brief is not website publication, curriculum release or site operating authorization. Persist immutable revision history and exact output links; no stale output overwrite.

Lifecycle and transport: reconcile existing operation IDs before extending the owning module. Provide scoped create/read/resume workspace, list/read workstreams, append source, create/read/update private brief, revision history, approve/reconsider decisions, evaluate readiness and link authorized domain output. Return typed blockers, expected head, idempotency semantics and stable errors. Use targeted typed changes, optimistic concurrency, atomic mutation, same-key/same-payload replay and same-key/different-payload rejection. No long external calls inside database transactions. Never let a supplied ID substitute for an authorization check.

## 3. Integration boundary

Deliver a documented versioned contract and fixtures for Intelligence early. Define proposal submission/application interface with expected revision, evidence references, actor and review decision; proposals must be validated against latest state and accepted by authorized humans. Foundation owns durable state and write guards. Intelligence owns interpretation and proposal generation, not persistence authority. Coordinate with Knowledge-to-Product issue [#118](https://github.com/bryanhkelly/becomuna/issues/118) before creating overlapping source/evidence/job models. Reuse accepted source contracts; if not ready, define a narrow adapter and test against deterministic source fixtures without claiming actual extraction or creating another source platform.

## 4. Delivery gates

F0: inventory code, current logical model, migrations, API/SDK, accepted contracts, source/evidence overlap, role and lifecycle gaps; record reuse decisions and coordinate exact ownership. Publish bounded candidate interfaces promptly; begin code and fixtures, not a documentation-only checkpoint.
F1: actual scoped workspace/workstream and manual private brief service, deterministic validation, append input and targeted edits, immutable revision and guarded decisions. Prove using real persistence on isolated target after allocated migration; verify rollback and replay.
F2: generated canonical API/SDK, restricted-role integration tests, parallel progress and two workstream fixtures (Website & Brand and Programs & Curriculum). No curriculum production or actual website renderer required. Prove manual operation when AI is off.
F3: cross-workstream readback, readiness/projection and transition command guards; link existing canonical outputs where supported without claiming operational readiness. Add minimal approved Brentwood consumer only if required by assigned acceptance and existing app scope; otherwise deliver API-level evidence and document UI integration separately. Publish accepted contract for Intelligence and Website; finish integration and independent review.

## 5. Acceptance inventory

| ID | Required evidence |
| --- | --- |
| F-A01 | Site-scoped create/resume, eight stable workstream identities, independent progress across two workstreams and unchanged unrelated state. |
| F-A02 | Two tenants and multiple sites: wrong tenant/site, revoked role, unassigned scope and guessed resource ID denied under restricted actor. |
| F-A03 | Raw text and file version/digest lineage survives reload; private inputs do not appear in public projections or logs. |
| F-A04 | Manual partial brief, immutable history, unknown/conflicting facts, source references and typed patch validation. |
| F-A05 | Stale head, concurrent edit, duplicate replay and same key/different payload; no lost writes or duplicate outputs. |
| F-A06 | Targeted edit preserves unrelated approved decisions; reconsideration needs authority and produces audit trail. |
| F-A07 | Separate generate/publish/operate readiness; missing domain authorizations block activation; no invented success. |
| F-A08 | Provider unavailable: manual authoring, approvals and readback continue; actual persisted outcomes, generated SDK and negative tests. |
| F-A09 | Failure/rollback, retention and isolation; exact contract and fixture handoff with independent acceptance. |

## Governance and evidence

Follow AGENTS.md, WS-00, the existing model authority and generated API/SDK process. Coordinate shared logical model and migration allocation; never edit frozen migrations or invent migration numbers. Use the common protected transaction with verified actor and restricted roles; enforce operation/site/resource grants explicitly. Use isolated PostgreSQL, synthetic or explicitly authorized fixtures and no production mutation. Preserve existing contracts and clients; use backward-compatible changes or explicitly approved migration. No hand-edited generated artifacts, bypassed checks, fake transaction success, weakening assertions or local design overrides. Run applicable docs checks, contract generation/checks, lint, formatting, typecheck, test, migration verification, actual restricted-role readback and production-built browser acceptance for implemented consumer journeys. Both canonical CI jobs (verify and browser-regression) must pass on the same proposed integration revision before merge to main. Record exact commit, commands, results, failures, ownership and limitations in a uniquely named development log. Coordinator updates permanent docs and existing registers and retires accepted work/intake. No primary database application, production deployment, external spend or real publication without separate authorization.
