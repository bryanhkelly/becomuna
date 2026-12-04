# WS-09A reporting database candidate — API and integration handoff

Status: DEVELOPMENT CANDIDATE, NOT MERGE/RELEASE ACCEPTED. 2026-12-04.
Canonical baseline: 2b17dad9d64ff92e635da6726ba85f12754f867e; compiled schema blob 49c4c4c74eddb349e8820740213532f8b49e1c3a. Phase 04 observed ledger through 0031-campaign-delivery-receipts; allocation remains with integration owner.

## Design and execution

Review sources: canonical database API-HANDOFF, WS-02–08 consumer-contracts; legacy CAN OS docs/architecture/WS09-REPORTING-INTELLIGENCE.md and geographic-intelligence.md; Brentwood docs/ANALYTICS-CONTRACT.md. The candidate extends metric_definitions, metric_versions, metric_observations and metric_observation_sources and consumes existing entity_refs, reporting_grants, reporting_grant_metrics, relationships, tags and geographic assignments. No parallel operational data model or infrastructure.

Candidate SQL lives in packages/database/schema/reporting (outside numbered migrations). Apply ws09a-candidate.sql, ws09a-snapshot-candidate.sql, ws09a-capture-integrity.sql, ws09a-filtered-capture.sql and ws09a-union-candidate.sql in order on a disposable database with the exact baseline compiled schema. stage_model_delta.py stages the structural changes to a copy of the logical model; the canonical compiler and upgrade equivalence still need execution with owner-allocated migration. Do not apply the candidate SQL to primary. The final numbered upgrade must reconcile structural ALTERs with the generated fresh schema and existing ledger; do not add the columns twice.

## Metric definitions

The executable metric_catalog and current_facts views define the complete 22-entry candidate catalog, including unit, calculation, population and time basis. These are version 1 candidate definitions, not certified production metrics.

| Code                               | Authoritative grain / semantics                                                               |
| ---------------------------------- | --------------------------------------------------------------------------------------------- |
| organizations_created_still_active | Organization creation within period, currently active; not historical stock                   |
| sites_created_still_active         | Site creation within period, currently active                                                 |
| operations_created_still_active    | Operation creation within period, currently active                                            |
| class_enrollment_records           | One Class enrollment, not a unique learner                                                    |
| unique_enrolled_learners           | Distinct canonical person across eligible Class enrollments                                   |
| attested_attendance                | Current attested attendance record revision                                                   |
| attendance_present_or_late_rate    | Present/late divided by eligible attested attendance; recompute numerator/denominator         |
| completion_decisions               | Completion decision with pinned completion policy version; unpinned legacy outcomes excluded  |
| verified_minutes                   | Verified learning-time fact minutes; local date encoded as date key, not instant              |
| assessment_points_rate             | Sum earned points / sum possible points; not average of averages                              |
| academic_credits_awarded           | Formal awarded credits, distinct from noncredit completion                                    |
| official_grade_decisions           | Official grade decision count                                                                 |
| sessions_ended                     | Ended instructional session                                                                   |
| launch_workflows                   | Launch workflow                                                                               |
| accepted_relationships             | Accepted relationship with organization source                                                |
| funding_award_commitment           | Award commitment amount, not cash                                                             |
| funding_reconciled_receipts        | Reconciled funding receipt amount                                                             |
| settled_payment_amount             | Settled payment amount                                                                        |
| settled_refund_amount              | Settled refund amount, separate from payment                                                  |
| campaign_recipient_records         | Campaign recipient record count                                                               |
| campaign_delivery_confirmed        | Current delivered state with matching receipt; provider occurrence time, not preparation time |
| survey_response_records            | Survey response record count, not unique respondents                                          |

Operational grain keys and typed pins retain exact source identity. Reportable values derive from operational facts; no business decisions are made in reporting. Money remains grouped by currency; no FX assumptions. Rates recompute denominators. Current tag and network/relationship filters do not confer ownership. Geography requires effective assignment and boundary version. Class metrics have no invented site assignment. UTC half-open period boundaries; stored observation end is inclusive. Explicit timezone policy and source coverage are pending. Missing data is unavailable, not zero.

## Database contract for future WS-09

All becomuna_reporting views/functions are owner-only today, NOT runtime/public interfaces. Do not grant application roles raw schema/view access or trust caller-supplied owner IDs. Future actor-authorized restricted commands must bind verified principal, current scope, grant and metric version, not accept a tenant ID as authority.

- owner_aggregate: private live candidate aggregation by owner/time, optional direct scope/dimension filters; no cross-owner authorization implied.
- capture_metric: private observation UUID, versioned definition, exact owned direct scope, date period and currency; same input replay returns same UUID; changed inputs require explicit predecessor. Source projections, typed pins, digest and correction chain retained. Null value + unavailable state for empty source. Current snapshot, not retrospective reconstruction. Owner-only `capture_metric_filtered` persists eight combined dimensions; persisted cross-owner union remains pending.
- capture_disclosure_status: private status only; ineligible, superseded, unavailable, suppressed, independent_review_required. No public release or issuance.
- granted_union_candidate: private grant-scoped union, recompute from eligible atomic facts; overlapping host grants deduplicate, active grant and relationship and metric allowlist required. No release.
- Future consumer contract per Brentwood: metric code/version, definition/unit, population, aggregation, authorized scope, interval/timezone, observation/freshness/evidence, missingness and disclosure status. Comparisons and targets need explicit baseline/target versions. Do not expose dedup keys, source-person IDs or suppressed values.

## Executed evidence

Neon project bitter-shadow-86164679; dedicated branch creation rejected: branches limit exceeded. Two new databases on existing non-primary acceptance branch br-odd-paper-bezg6tnb, not the primary database: becomuna_test_ws09a, becomuna_test_ws09a_operational. Both loaded exact baseline compiled schema (3313 statements, 403 public tables, PG18.7); candidate DDL executed. No changes to primary or applied migrations.

- First database: canonical ecosystem seed + core scenario passed; owner aggregation 2 Class enrollment records => 1 unique learner; USD40 settled payment.
- ws09a-aggregate-fixture.sql: five assertions passed (dedup/tenant, weighted 60%, USD100 and EUR25 separated, refund USD10 separate, missing minutes not zero).
- ws09a-capture-scenario.sql: passed exact capture replay, typed source pin, foreign scope rejection, captured observation/pin update rejection, explicit correction, original preservation, unavailable correction, replay; grant metric allowlist, wrong/revoked/missing grant, small-cell suppression.
- ws09a-dimension-scenario.sql: passed combined geography/tag/network/affiliation filters, expired geography exclusion, unrelated tenant and unknown site exclusion.
- ws09a-union-scenario.sql: passed 3 grants including overlapping scope => 2 distinct site facts, suppressed; duplicate, foreign grantee and revoked grants rejected.
- Application role actual SET LOCAL ROLE test rejected SELECT on raw reporting facts and execution of capture_metric with insufficient_privilege. Catalog denies SELECT on all seven views and schema usage for application and API runtime roles.
- Second database: core.sql, sessions.sql and session_completion.sql passed without ecosystem seed. Candidate DDL applied cleanly. Current attendance 1 late revision, predecessor present excluded; 55 verified minutes, one ended session; 3 enrollment rows / 1 canonical learner. One unpinned legacy completion deliberately excluded. ws09a-operational-scenario.sql passed actual persisted attendance predecessor pin and 55-minute source pin checks.
- Initial SQL delimiter and empty COUNT handling defects fixed. Combining ecosystem seed with sessions.sql conflicts on teacher role, so use separate fixtures. cross_domain.sql connector execution was blocked, remaining canonical scenarios not run. No claim full domain or exact-head CI acceptance.

Reproduce using fresh disposable databases only: apply packages/database/schema/schema.sql (exact baseline) with psql -X -v ON_ERROR_STOP=1, use canonical ecosystem seed and core scenario on first database, core/sessions/session_completion without ecosystem seed on second; apply candidate SQL in order above; execute aggregate fixture, capture, capture-integrity, dimension, filtered-capture and union scenarios on first, operational scenario on second. Follow canonical disposable environment conventions. Some scenarios insert fixed identities; start fresh, do not run on shared fixtures.

## Phase 04 source fact corrections and integration gates

1. Provide authoritative actual delivery/learner/site attribution with effective history; do not infer from deployment site or assume a multi-site Class is one site.
2. Define temporal source histories for mutable enrollment, organization/operation/site state, funding and campaign delivery. Current state cannot reconstruct historical stock or as-of facts; preserve authenticated provider receipt event and delivery state/time reconciliation.
3. Provide effective removal dates for tags and complete affiliation history; current accepted membership alone is insufficient for revoked historical membership. Clarify formal network/relationship semantics.
4. Ensure completion policy pins for verified completion; legacy unpinned rows are not certified. Clarify eligible populations and coverage for daily attendance, graduation, credits, official grades, assessment, surveys, anonymous responses, provider receipts and funding.
5. Review reporting grant actor permission, source-completeness and evidence provenance; enforce independent preparer/reviewer and issuance evidence, overlap/differencing protection and authorization at release time. Provisional min-cell floor is 5 or greater grant threshold, not a public privacy guarantee.
6. Ordinary DML protection now rejects extra/missing pins, legacy pin conversion, edits to candidate metric identity/version, duplicate roots and incompatible correction predecessors. Complete concurrent transaction testing, direct authorization regression and canonical compiler integration; DDL-capable owners can still disable triggers. Define unavailable vs certified zero with evidence of completeness.
7. Rebase on accepted Phase 04, allocate next migration with integration owner, compile canonical logical model, prove fresh/upgrade equivalence and exact-head CI. Do not modify applied migrations, advance primary, or merge this draft without acceptance.

Further acceptance must populate and reconcile all 22 metrics, broaden intelligence coverage (including institutional and geographic outcomes, formal partnerships and funding, finance and engagement), implement durable filtered and union snapshots with historical dimensional lineage, test historical corrections and actor isolation, and certify disclosure controls. HTTP, SDK and UI intentionally excluded.

### Capture integrity follow-up (2026-12-04)

Applied `ws09a-capture-integrity.sql` to existing isolated `becomuna_test_ws09a` on `br-odd-paper-bezg6tnb`, PostgreSQL 18.7; validated both existing captures. `ws09a-capture-integrity-scenario.sql` passed ten assertions: extra pin, unavailable pin, metric-version mutation, metric-definition mutation, duplicate root, incomplete evidence, legacy pin conversion, valid fresh capture/replay with complete pins, incompatible predecessor and competing successor. Test-created records were rolled back. No primary or numbered migration changes. The root index now includes canonical filter JSON; extend identity for future cross-owner snapshots. The statement-level evidence check requires the entire pin set in one INSERT, as used by capture_metric. No actor-facing grant, release certification or concurrent-session test claimed. Integration owner must incorporate the index and trigger definitions in canonical compilation and migration acceptance.

### Filtered capture follow-up (2026-12-04)

`ws09a-filtered-capture.sql` adds canonical JSONB filters (operation, class, program, site, area, tag, network, relationship) to observation identity and predecessor validation. `capture_metric_filtered` binds an owned direct scope, combines requested dimensions, preserves matching geographic assignment and boundary-version IDs, current tag assignments and formal relationship evidence in each immutable source projection. The original capture signature delegates to the same implementation with empty filters; empty-filter digests remain backward compatible. No classification confers ownership. Unknown/nonmatching filters produce unavailable, not a certified zero. Tag and relationship evidence reflects the current available operational projection, not complete retrospective history. Actual site attribution still depends on Phase 04B.

Applied candidate DDL on existing non-primary `becomuna_test_ws09a` (PG18.7). The initial implementation exhausted memory due to repeated expansion of reporting views; replaced it with materialized base facts and direct per-fact classification. The optimized filtered scenario passed 13 assertions (combined selection, dimension pins, canonical replay, distinct root, unavailable, invalid filters, foreign scope, incompatible correction, unfiltered replay, changed input rejection, explicit correction and original lineage, correction replay, runtime denial). Re-ran all ten existing capture-integrity assertions successfully after the root-index change. Test writes rolled back. Operation/class/program predicates are implemented but not independently exercised by this site fixture. No production migration, primary change, cross-owner persisted snapshot, public release or actor authorization. Compiler/model delta still needs the new capture_filters column, constraint and root index integrated with the canonical migration. Repeated-view performance defect resolved for the fixture only; scale testing pending. Existing isolated DB retains an unused prototype fact_filter_evidence function, denied to application roles; final candidate file does not create it. Fresh full-chain execution remains an acceptance gate.
