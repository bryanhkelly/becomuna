# Phase 02 — Functional consolidation and database alignment

Version 1.0 | Serial execution | Becomuna API | Single integration owner

## Assignment

Complete consolidation of all retained WS-01 through WS-08 business capabilities on canonical main. The six parallel domain implementations have already been integrated. This is a targeted functional closure and verification assignment, not a rewrite, foundation rebuild or another parallel wave. Complete missing operations, compose cross-domain journeys, and align the intended development database with verified forward migrations. Do not start repository retirement, architectural refactoring or WS-09 reporting implementation until the acceptance gate is satisfied.

Read [serial execution rules](README.md), AGENTS.md, .github/copilot-instructions.md, [development standards](../foundation/DEVELOPMENT-STANDARDS.md), [API conventions](../foundation/API-CONVENTIONS.md), [component registry](../foundation/component-registry.json), [shared seam matrix](../workstreams/00-EXECUTION-AND-COORDINATION.md), [WS-00](../workstreams/WS-00.md), each WS-01/02 handoff and each WS-03–08 v1.2 DIRECTIVE.md, capability matrix, consumer contract, scenario register and handoff. Read docs/capabilities/registry.csv and packages/database/{PROVENANCE.md,docs/API-HANDOFF.md,schema/migrations/manifest.json}. The original 24 named WS03–08 scenarios and retained business requirements still govern; do not reduce them to the smaller current set of executed tests. Inspect both CAN OS legacy reference revisions as required by the original directives when reconciling missing behavior.

## Observed baseline — December 3, 2026 Pacific

- Main [32b8ba0](https://github.com/bryanhkelly/becomuna/commit/32b8ba0f35638d15873e6452c528149a813ea953), [verify 47286872609](https://github.com/bryanhkelly/becomuna/actions/runs/47286872609), was green. All five recent implementation PRs (#9, #12, #14, #15, #16) are marked merged. The six workstream branch tips are incorporated into current main. No open PRs.
- 250 generated API operations (97 at the earlier baseline). Domain registrars are connected; the duplicate notification/campaign modules are no longer present. This is source inventory, not a coverage target.
- Exact main CI ran 20 unit tests, 23 authenticated integration tests, three operation-access tests, 16 SQL scenarios and four contention races; no failures/skips reported. Fresh installation, historical upgrade, compiled catalog equivalence, generated contract/SDK, architecture, foundation acceptance and smoke passed using PostgreSQL 18 CI. Some original domain handoffs refer to PostgreSQL 19 local evidence or earlier migration numbers; update them using exact current evidence.
- Primary Neon project bitter-shadow-86164679, branch br-quiet-surf-bedh51zp, database becomuna_v1, was independently read-only verified through 0009-programs-permissions. All nine model and schema ledger checksums matched the repository manifest. Primary catalog then had 172 authorization functions, 140 executable by becomuna_app and zero PUBLIC-executable. Re-read before any mutation.
- Repository migration manifest runs through 0015-ws06-launch. Current runtime readiness checks the whole manifest; a database ending at 0009 cannot be ready for the integrated revision.
- Four integration issues remain: #8 conference integrity, #10 communications, #11 learning and #13 formatting. Preserve evidence and reconcile their true disposition in Phase 03.
- No combined isolated Neon HTTP replay or primary application of 0010–0015 was established by the review. Do not infer remote or production readiness from local CI.

## 02A — Re-establish exact integrated evidence

1. Fetch latest origin/main, inspect worktree, open PRs/branches/issues and CI. Do not discard uncommitted user changes. Confirm all previous writers are inactive and preserve the reviewed green revision (proposed annotated tag `api-consolidated-v1.0` on the verified source commit, not on an unverified later revision). Do not move an existing tag.
2. Use the existing repository scripts and current pinned toolchain. Run full verification, not only npm run check. Inspect the 250 operations by verb, persona, method/path, input/output schema, canonical database function and migration. Verify registration, unique operation IDs, grants and generated SDK compatibility. Fix defects in the same business slice.
3. Reconcile the umbrella capability registry against domain evidence; in particular CAP-008/009/010/011/012/014 and the facilitated and launch seams still show obsolete pending/partial statements. Preserve original gaps until proven closed. Distinguish source candidate, implemented, executed, verified, external blocker, retired and deliberately deferred. No counts-as-completion claims.
4. Review historical candidate SQL and active canonical forward artifacts; keep genuine test fixtures, preserve provenance and verify exact function signatures. Do not execute candidate SQL against primary. Do not edit an applied historical migration. Use the next unused migration ID after rechecking manifest and ledger, expected 0016 at this snapshot.
5. Turn each real gap into a coherent business operation with authorization, database command, route, generated SDK, regression test and independent durable readback. Do not accumulate disconnected technical layers or postpone ordinary functional gaps to architecture cleanup.

## 02B — Functional closure, in dependency order

### Enrollment, identity and consent (WS-01/02)

- Preserve the accepted organization/operation/site, formal affiliation, tag, guardian authority, curriculum, registration and enrollment contracts. No new account/person duplicates or inferred permissions from tags.
- Implement the previously outstanding enrollment consent contract using canonical consents and consent scopes where appropriate. Pin immutable policy content version/digest, accepting authenticated actor, represented learner, controller/purpose, timestamp, effective decision and enrollment lineage. Do not invent consent or backfill acceptance.
- Direct enrollment and reserved-seat claim must use the same eligibility and consent policy; transfer/repeat must preserve applicable evidence and require new acceptance when policy or scope changes. Prove expired/revoked/wrong-policy/wrong-guardian denial and no unauthorized placement or seat loss. Keep marketing, research/data sharing and custody permissions separate.
- Complete invitation and identity fulfillment through the existing WS-01 owner contract where possible with controlled synthetic delivery; live IdP and transport remain explicit external acceptance requirements. Use the production verifier path with the signed test issuer in disposable tests.
- Reconcile paid and sponsored eligibility with the verified WS-08 entitlement/benefit contract. Entitlement is not enrollment. Free enrollment remains independently available.

### Instruction and learning (WS-03/04)

- Preserve passing instruction-delivery.test.ts and learning-journeys.test.ts behavior. Verify existing staff assignment, scheduling/reservation, session lifecycle, activity/participation, supervised arrival/handoff/pickup, devices and attendance revision through the real SDK. Keep self-paced Classes sessionless.
- Recheck all WS03-01–04 and WS04-01–04 assertions on the combined tree. Supply actual run/participant and learning evidence to downstream decisions, rather than fixture-only substitute records for the business action under test.
- Finish the retained teacher guide and standards blueprint behavior. Review legacy dispositions and canonical content model; implement only the necessary published version, authorized teacher access and association contracts. If a model gap exists, implement the minimal justified canonical model and forward migration.
- Activate PLAT-03 file metadata/access for real assignment, guide, or qualification evidence consumers as necessary. Define owner, scope, version, checksum, content type, authorization and lifecycle. Use controlled storage integration for execution if available; do not fabricate a file upload or live storage receipt. Do not create a separate file system in each domain.
- Complete published completion-policy adoption and final Class completion/checkpoint, revision/correction and recognition for both credit and noncredit. A learner's released grades, completed activities and verified learning time are evidence; academic credit issuance is a separate SIS decision. Test policy absence, changed versions, replay and unauthorized completion.
- Use released result and actual attendance events for notification and formal academic adoption, with correct subject/actor attribution.

### SIS, conferences and workspaces (WS-05)

- Preserve conference authoritative mutation receipts, payload-bound idempotency and atomic replacement/retry. Verify actual booking, cancellation, reschedule, series availability, held outcome, follow-up, restricted notes and automatic notification intent.
- Execute formal academic year/term/student/placement, daily attendance correction, grade adoption, separate credit award, transcript issue/correction/reissue and graduation against actual WS-03/04-produced evidence. Include noncredit comparator and unauthorized issuer/guardian tests. Keep sensitive record/custody policy purpose-scoped; no clinical, graduation or institutional policy invented by engineering.
- Reconcile persona workspaces and ordered/effective/audience-scoped dashboard highlights with real owner projections. Teacher, learner, guardian, registrar, facilitator, site leader and permitted administrator/operator should see only authorized relevant records. No dashboard presentation or rotation implementation here.
- Close genuine internal gaps in all WS05-01–04 and API-E2E-06/07/15. Institutional rules or live provider dependencies must be named and evidenced separately.

### Launch, publication, task and evidence (WS-06)

- Preserve bounded Launch Studio journey and immutable versioning. Verify reusable tasks, dependencies, assignment, completion, history, requirements, evaluations and evidence under correct scope.
- Complete both community and formal-school qualification journeys (WS06-04). Distinguish draft, qualification decision, operating authority, publication and enrollment enablement. Do not grant one by inferring another.
- Complete API-E2E-08 / WS06-01 with a first learner enrolled through WS-02 and an actual first instructional session scheduled/opened through WS-03 in the same business lineage. Verify site opening and eligibility. Use real owner APIs, not a fake session fixture.
- Preserve WS06-02/03 publication withdrawal, safe Go Link, seven template metadata contracts, preview expiry/revocation, audience/public content, Site Story consent and captured interest. Verify no private/unpublished data disclosure and no mutation after denied public requests. Domain ownership stays pending until genuine verification; never fake DNS/provider receipts.
- Expose reusable task/requirement/evidence contracts to WS-07 assurance and WS-08 professional service consumers without coupling all tasks to a launch.

### Communications, CRM and surveys (WS-07)

- Keep one notification mechanism and one campaign lifecycle in canonical modules. Reconcile all remaining candidate SQL against 0012 and subsequent forward changes; only canonical functions execute in product. Preserve independently tested isolated SQL evidence, but do not equate it with HTTP acceptance.
- Close WS07-02 using real conference, instructional and grade-release producer events. Verify authorized recipient selection, durable intent, dedupe, invalidation on replacement/cancellation, read state and retry. Extend the notification pipeline only for actual consumers.
- Close WS07-01 / API-E2E-09: public consented interest through WS-06, canonical prospect/contact reuse, recruitment list, sender identity, frozen audience, scheduling/cancel, send-time consent/preference/suppression recheck, queue/attempt processing, receipt authentication, retries and invitation conversion through WS-01/02. No duplicate person, no delivery without consent; queued intent is not sent/delivered.
- Close WS07-03 / API-E2E-14: authored/published survey, invited respondent and purpose-token access where retained, branching, identified/anonymous/confidential modes, exact replay and negative isolation. No raw escrow or private data leakage. Aggregate/export requiring WS-09 disclosure policy must be explicitly gated; do not implement reporting prematurely.
- Close WS07-04 assurance using the existing WS-06 task/evidence owner contract. Verify persisted review, authorization and completion.
- Add actual communications/CRM/survey SDK integration coverage to the existing integration suite. Controlled transport and synthetic provider events must be clearly identified. Never contact real recipients or fabricate signed provider receipts. If external provider credentials or disclosure decisions are unavailable, complete internal durable processing and document only the genuinely unavailable part.

### Commerce, funding and marketplace (WS-08)

- Preserve verified purchase, price snapshot, individual/guardian/institutional buyer, invoice, exact payment allocation, refund and free/paid fulfillment evidence. Recheck ledger totals and replay conflict; never accept caller assertions as verified settlement.
- Complete WS08-02 / API-E2E-11 funding: opportunity/version, application, eligibility, award, scoped budget/caps, reserve/consume/release/reverse, claim evidence, authorized disbursement decision and reconciliation. Use one canonical ledger and exact decimal amounts. Test over-cap contention, inappropriate beneficiary/site, retries and corrected allocations. Consume WS-02 enrollment and WS-06 evidence.
- Complete WS08-03 / API-E2E-12 marketplace: provider qualification, request, matching, engagement, scheduling through WS-03, deliverable/evidence/review through WS-06, earnings, payout/reconciliation, and retained creator/publisher rights and attribution. Preserve limited learner access, financial permissions and no duplicate scheduling/task engine.
- Complete WS08-04 subscription/license issuance, terms, renewal, cancellation, expiration, versioned fulfillment lineage, authorized access and replay-safe external events. Inspect actual legacy/model product terms. Do not invent commercial policy; use explicit synthetic test terms, document genuine owner decisions if missing.
- Use controlled synthetic/sandbox money movement only. No real charges, refunds, transfers or payouts. Keep provider signing/receipt verification separate from internal ledger acceptance. Do not classify funding or marketplace as externally blocked solely because the now-integrated task/scheduling seam previously did not exist.

## 02C — Combined business scenario acceptance

Run the original named domain and reference journeys, including API-E2E-03/04/05/06/07/08/09/10/11/12/14/15 and all WS03–08 scenario IDs; inspect the authoritative directives for exact required substeps. Cover actual cross-domain chains, not just a success status or SQL-seeded outcome. At minimum execute:

1. Community noncredit: organization/site -> published offering/curriculum -> consented enrollment -> self-paced study and facilitated delivery as appropriate -> assignment/assessment/grade release -> completion -> authorized workspace and notification. No automatic credit.
2. Formal academic: school qualification/authorization -> admission and consent -> placement -> actual instruction/attendance -> released grade -> authorized adoption/credit -> transcript correction/reissue -> graduation decision and authorized guardian projection.
3. Sponsored learning: funding eligibility/award -> benefit reservation -> enrollment and actual participation -> cost claim/consumption/reconciliation -> scoped outcome facts; prove contention and no duplicate consumption.
4. Site establishment: launch -> tasks/requirements/evidence -> qualification -> operating authority -> immutable public publication -> consented interest/CRM -> separate enrollment enablement -> first learner -> first session.
5. Marketplace: authorized purchase or engagement -> settlement/entitlement as applicable -> scheduling -> actual service delivery and evidence -> review -> earnings/reconciliation, with controlled provider boundaries.
6. Communications: real booking/release/launch producer -> authorized recipient intent -> processing and suppression -> read/receipt state; survey publication -> response -> authorized projection and confidentiality. Do not expose unrestricted reporting aggregates.

Use current test harness, production verifier and generated SDK, real restricted runtime role and distinct disposable databases. Independent SQL readback must confirm IDs, state, lineage, timestamps, revision heads, financial balances and no forbidden mutation/disclosure. Include two tenants, same-tenant unrelated actor, revocation, stale revision, replay mismatch, applicable concurrency and pooled connection cleanup. Fixtures may bootstrap prerequisites; do not seed the consequential transition being tested.

Extend the permanent synthetic ecosystem (stable IDs, synthetic contacts, schools and community sites, learners/guardians/teachers/registrars/facilitators, partners/funders/providers) using canonical HTTP/SDK business operations once the underlying contracts exist. Use the existing seed only for initial permitted bootstrap. Keep repeatable stable ecosystem data separate from destructive disposable fixtures. Ensure reporting-ready source facts exist without fabricating outcome or provider evidence.

## 02D — Database and runtime alignment

Freeze and verify the exact combined manifest, artifact hashes and compiler output. Current pending sequence is:

- 0010-commerce
- 0011-ws04-learning
- 0012-communications
- 0013-ws05-conference-lifecycle
- 0014-instruction-delivery
- 0015-ws06-launch
- Any later forward migration allocated for actual functional closure, only in canonical sequence.

Before applying anything, compare all existing ledger rows and checksums with the manifest and inspect actual catalog. Use the existing migration runner and its explicit authorization flag, not ad hoc owner SQL or direct ledger inserts. Run fresh install, historical upgrade and compiler equivalence on disposable PostgreSQL 18. Test matching migration replay, checksum mismatch rejection, atomic failure and ledger behavior. Audit restricted functions, fixed safe search paths, app-only execution, PUBLIC revocation, RLS and direct table grants. Preserve original nine applied artifacts exactly.

Use an approved isolated Neon branch derived from primary, confirm target and current ledger, and use provisioned admin and restricted runtime credentials supplied securely outside git. Apply the exact candidate forward sequence, run generated SDK journeys with independent SQL readback, confirm readiness and no primary effects. Never reset primary, alter shared credentials, run disposable resets against the primary database or use an admin role as the application runtime.

After isolated acceptance, advance the designated development primary becomuna_v1 only with explicit owner authorization, verified restore/recovery point and canonical migration runner. Record actual model/schema checksum ledger, catalog and privilege audit and readiness against the exact deployed API. Recheck no old row changed. Execute non-destructive representative SDK readback and authorized synthetic business operations; do not run fixture-reset suites there. If credentials or approval are absent, do not bypass; mark isolated/primary acceptance unexecuted and continue internal closure. The owner must explicitly accept any bounded environment deferral before moving to Phase 03. No production or live-provider claim.

## Verification commands

Inspect package.json and use pinned tools. Run the existing suite with the appropriate approved disposable environment. The following is the command inventory, not a shell script to execute indiscriminately against primary:

```sh
npm ci --no-audit --no-fund
npm run contracts:generate
npm run sdk:generate
npm run check
npm run db:apply
npm run db:scenarios
npm run db:migration-equivalence
npm run test:integration
npm run architecture:check
npm run foundation:accept
npm run smoke
```

Use npm run db:migrate only on the explicitly verified/approved migration target. Record the exact environment, commit, manifest, command exit status, CI run and durable records. Ensure exact integrated main CI is green with no skipped acceptance checks or disabled assertions.

## Exit gate

- Every retained non-reporting internal capability is implemented and verified, or explicitly disposed with owner-approved scope and evidence. No pending internal security/integrity defect.
- All original scenarios have a current evidence-backed result; combined journeys execute through the canonical SDK with persisted positive/negative evidence. REF-01–06, 16 SQL scenarios and four races remain passing.
- Canonical model/compiler/schema, forward migration checksums, generated OpenAPI/SDK and component/capability registries agree. Intended development database aligned and runtime readiness proved, or specific external environment deferral explicitly accepted by owner.
- Permanent synthetic ecosystem covers required source facts. No fake provider or identity evidence.
- Update workstream handoffs, scenario registers, consumer contracts, umbrella capability registry, database API handoff and provenance with exact combined results. Preserve historical evidence, distinguish real external dependencies, and state whether Phase 03 may begin.

Commit complete functional slices to main with verified history. Report exact final revision and run IDs. Stop at the Phase 02 gate; do not begin branch deletion, component redesign or reporting.
