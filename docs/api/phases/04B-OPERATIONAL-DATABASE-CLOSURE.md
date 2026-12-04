# Phase 04B — Canonical operational database closure

Owner-authorized scope expansion, December 4 2026. This is a staged candidate, not Phase 04 acceptance or a migration allocation. Distinct from the existing Phase 04 section 04B (API/SDK contracts). Phase 04's serial integration owner retains main and migration ownership. WS-09A may continue candidate reporting work, but acceptance depends on reconciled operational sources.

## Baseline and constraints

- Main inspected at 8826f6adbcad7ec39368187147d0a975687c5809; compiled schema blob 49c4c4c74eddb349e8820740213532f8b49e1c3a; logical-model blob 24b4a769eda35f844dc2950fa66aa87c55d08b85 (403 tables).
- Existing verified checkpoint 2b17dad9, verify 47412468903, isolated branch br-cool-salad-begljlym ledger through 0031; primary last recorded through 0022 in 04-EVIDENCE. No primary mutations in this work.
- Preserve native Class, shared credit/noncredit learning, current owner-command and authorization boundaries. Do not redesign from scratch, add a parallel API, build brand/web screens, or allocate migration IDs independently.
- All candidates must be reconciled with current main, URL/resource owner and WS-09A; no historical state inferred from current rows or creation timestamps. Existing audit events remain authoritative for command attribution.

## First implemented slice

`packages/database/schema/closure/institution-lifecycle-candidate.sql` captures baseline and subsequent creation/status transitions on organizations, operations and sites in a typed operational history table with explicit source FKs, revision, prior status, recorded time and observed owner. Locks prevent writes during baseline initialization. Source row update serialization and unique revision indexes protect ordering; actual concurrent-client test remains outstanding. No-op updates do not add history. The trigger shares the source transaction. Raw history is owner-only with RLS enabled and runtime grants revoked. Actor context is a nullable request hint, not authentication evidence. Current status fields remain authoritative for current operational commands. No fabricated earlier effective time. Ownership transfer is not yet captured; historical owner changes and deletions/retention must be resolved before merging (source FKs restrict deletion). Source owner change without a status change is not captured. Schema candidate is not yet in canonical model/compiler or migration runner.

### Executed evidence

Dedicated database becomuna_test_phase04b on non-primary branch br-odd-paper-bezg6tnb (existing acceptance branch), owner becomuna_dev_owner. Loaded exact main compiled schema: 3313 statements completed. Applied candidate in same transaction as three pre-install synthetic source rows; all 22 statements completed. Executed committed institution-lifecycle-scenario.sql: three baseline records, one created record, four transitions; site chain active -> suspended -> active at revisions 1,2,3. No-op update ignored, failed mutation subtransaction rolled back, history update rejected, raw table grants absent for both application roles. Baseline was recorded at installation, not source creation in 2020. The canonical application API was not exercised in this first slice, no exact-head CI or concurrency test yet.

Reproduction: before candidate SQL insert organization id 040b0000-0000-4000-8000-000000000001 name Closure synthetic owner status active created_at 2020-01-01; operation id ...0002 operator above name Closure operation kind community_learning status active; site id ...0003 owner above name Closure site kind physical timezone UTC status active. Execute candidate in a transaction then scenario in a separate transaction. Fresh disposable database only.

## Comprehensive closure register (first-pass inventory, not acceptance)

| Domain | Existing authoritative anchors | Open acceptance work |
|---|---|---|
| Identity and authority | persons, auth_identities, account_person_grants, guardian_authorities, role_assignments, auth_session_contexts | duplicate/merge policy, revocation and representation scope, independent authority history and pooled context |
| Institution | organizations, operations, sites, operation_sites | candidate lifecycle history; ownership and operation-site assignment effective periods, closure/reopening, no historical inference |
| Affiliation and tags | relationships, relationship_agreements, networks, entity_tags | relationship state chronology and membership effective intervals; tag removal command physically removes assignment; preserve assignment/removal evidence without granting access through tags |
| Enrollment | enrollments, class_enrollments, admission_offers, seat_reservations, waitlist_entries | state transitions and effective dates separate from eligibility; transfer/repeat/consent/withdrawal and class capacity under concurrency |
| Delivery | class_sessions, session_delivery_runs, session_participants, session_presence_evidence, physical_presence | actual delivery site and participation mode/location at appropriate privacy grain; provider evidence, distinction from official attendance; coordinate URL owner |
| Academic | assessment_results, official_academic_grades, credit_awards, class_outcomes, completion_policy_versions, credential_issuances | pin actual applied policy and source version, independent noncredit achievement, correction chain, portable credentials |
| Curriculum and content | program_versions, course_versions, curriculum_pack_versions, content_manifests, content_licenses | immutable publication, adoption, license withdrawal, distribution and provider-independent resources |
| Commerce | purchase_orders, purchase_fulfillments, subscriptions, invoices, payments, refunds, payment_line_allocations, revenue_share_agreements | payer/learner separation, settlement/reversal, exact currency, allocation and transaction reconciliation |
| Funding | funding_awards, funding_budget_versions, funding_disbursements, funding_claims, fundable_costs | award history, adjustments, evidence and eligibility pins, commitments vs receipts, funding restrictions |
| Partnerships | relationships, relationship_agreements, authority_grants | effective agreement versions, obligations, scope changes and termination |
| Communication | campaign_message_versions, campaign_recipients, campaign_deliveries, communication_preferences | receipt occurrence vs attempted/recorded time, opt-out race, idempotency, verified vs inferred engagement |
| Geography | geographic_area_versions, site_geographic_assignments | boundary and address version attribution, physical vs virtual, unknown explicit; coordinate geography component owner |
| Privacy | consents, consent_scopes, individual_access_grants, individual_data_disclosures, reporting_grants | purpose and expiry, retention/withdrawal, actor-specific reporting authority and independent disclosure review |
| Provenance | audit_events, payment_provider_events, class_outcome_evidence, metric_observation_sources | source authority, synthetic classification at dataset/entity level, evidence and correction lineage; no blind column proliferation |
| Resources | assets, document_versions, file_upload_intents, website_go_links, survey_versions | URL/media/forms/calendar interoperability and versioning; coordinate current owner; defer branding/website work |
| Extensibility and integrity | entity_refs, tags, canonical compiler, restricted DB commands | typed controlled extension, tenant ownership/FK coverage, indexes, concurrency, role privileges, fresh/upgrade equivalence |

Catalog sampling on isolated 0031: enrollment and class enrollment have RLS and application SELECT but no direct app writes; organizations, operations, sites, entity_tags, relationships, funding_awards, session_delivery_runs lack RLS but application role has neither direct SELECT nor write. Absence of RLS alone is not proof of exposure; verify every effective grant, definer function and role path. Existing session delivery lifecycle triggers and class enrollment capacity trigger remain untouched. No trigger on institutional source tables at inspected baseline. Inventory is initial, not a claim that every existing capability was inspected or every gap confirmed.

## Remaining gate

Re-read main and phase owner acceptance; audit legacy functionality and full schema/commands against every domain, resolve overlaps, run national initiative, university certificate, foundation funding, K-12, noncredit workshop, ESA purchase/refund, virtual delivery, marketplace, multi-institution learner, restructuring, financial correction and consent withdrawal through canonical HTTP API/SDK with DB readback. Validate negative authorization, simultaneous claims/updates, rollback, repeat replay, source history, and reporting reconciliation. Coordinate allocated migrations, canonical model/compiler and exact fresh/upgrade equivalence, verify PostgreSQL 18, full regression and exact-head CI, then record acceptance. No dashboard/screen work or primary advance absent separate owner authorization. No phase acceptance yet.
