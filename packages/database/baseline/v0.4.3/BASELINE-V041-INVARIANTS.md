# Cross-domain invariants and physical implementation requirements

These are required constraints, not currently enforced SQL. Static checks and unique indexes are preferred; composite FKs where possible, exclusion constraints for nonoverlap, transaction functions/constraint triggers for cross-row checks. API is out of scope. All state-changing functions must use an explicit actor, trusted scope and transactional audit where applicable. Default deny; secure tables require restricted database roles and row policies. Never trust a caller-supplied actor or scope without checking identity.

| Rule | Requirement | Proposed enforcement |
|---|---|---|
| F01 | Registry has exactly one existing typed endpoint; one registry row per endpoint. No registry for routine structural joins. | num_nonnulls CHECK, per-column unique FK, endpoint kind derived |
| F02 | Relationship endpoint types match controlled type; accepted state has acceptance evidence; scopes and grantee match accepted relationship. | composite keys or constraint trigger |
| F03 | No implied transitive permission, historical access or authority from membership, affiliation or descriptive tags. Grants effective and revocable. | RLS/authorized transaction functions; independently validate all grants |
| F04 | Guardian and account-person authority independent of household or personal relationship. | scoped access policies; explicit verification |
| F05 | Site, operation and provider authority independent; publication cannot authorize operation. | authorization decision references and opening transaction |
| D01 | Offering version's program version belongs to offering's program. | composite FK or constraint trigger |
| D02 | Deployment pins released offering version; distribution rights valid at activation; publisher ownership/rights distinguished. | transaction validation and immutability trigger |
| D03 | Class curriculum adoption matches operation, approved version and rights; presentation belongs to approved lesson version. | composite FK/trigger |
| D04 | Learner presenter choice must be within adopted curriculum and approval interval. Responsible teacher remains independent. | transaction validation |
| L01 | Class enrollment and enrollment must share deployment. No duplicate active person/participation within deployment or Class; repeats allowed after exit. | composite FK/trigger, partial unique indexes |
| L02 | Registration windows and waitlist target matching deployment/Class; claim reserved capacity atomically and expire reservations. | lock capacity owner in transaction, enforce state and seat limit |
| L03 | Transfer terminates prior participation, creates linked destination record atomically, retains evidence; source and target authorization checked. | transaction function |
| L04 | Session event calendar and class operation agree; attendance participant belongs to same Class, attestation separate from telemetry. | composite FK/trigger |
| L05 | Assignment recipient, evaluation, submission and assessment attempt all refer to same compatible Class and learner. | composite FK/trigger |
| L06 | Assessment response must target item pinned in administration's assessment version. Secure scoring keys not readable by learner. | composite FK/trigger; restricted schema grants |
| L07 | Gradebook item has zero or one source (manual is permitted); linked sources belong to class or adopted curriculum. Evaluations unique per item/roster entry. | CHECK, unique, cross-row validation |
| L08 | Evaluation revision evidence belongs to evaluated learner and item; score/maximum consistent with rubric or policy; overrides are explicit audited revisions. Missing, excused, ungraded and zero distinct. | transaction validation and controlled states |
| L09 | Current grade calculated from latest released evaluations and effective policy, including attempt selection, weighting, missing/excused, extra-credit and rounding rules. Policy must specify calculation deterministically. | view plus versioned policy contract; fixtures |
| L10 | Final grade, completion, pass/fail and mastery independently recorded; correction supersedes same learner and outcome kind; one current decision per kind. | append-only revisions, unique successor, transaction lock |
| L11 | Credit mode does not restrict LMS, evaluation, completion or certificates. | no dependency from LMS entities to academic period/student record |
| L12 | Competency evidence and determination trace to same learner and approved competency; credential issuance pins evidence and issuer. | cross-row checks and immutable issuance |
| S01 | Academic placement references person-matched enrollment and authorized academic institution; formal term belongs to correct academic year. | composite keys or trigger |
| S02 | Official academic grade adopts finalized class grade for same person under authorized issuer and credit policy; corrections do not mutate issued transcript. | transactional authorization; immutable snapshot |
| S03 | Physical presence and class attendance independent; supervised room can contain learners from several classes. | separate typed relations |
| S04 | Pickup checks current guardian/collector authority and custody hold, with restricted audit; no automatic release from household membership. | restricted transactional procedure |
| S05 | Resource reservations cannot overlap active exclusive allocations; conference capacity and booking lifecycle atomic. | range exclusion constraint, capacity locks |
| S06 | Health, incident and safeguarding records cannot be shared by generic role or reporting grants. | restricted roles, row-level policies, audited access |
| W01 | Website may represent multiple scopes; owner and bindings must be authorized; normalized hostname globally unique. | unique index and ownership checks |
| W02 | Publication pins immutable revision, brand/template and approved assets; one live publication per website. | add website_id composite FK and partial unique index in DDL |
| W03 | Draft/preview not public; preview token hashed, scoped, expiring and revocable. Public projection allowlists facts; enrollment/opening independent. | separate public views, grants and publication transaction |
| W04 | Structured content validates routes, navigation and media rights; approved claims cannot be overridden by editable copy. | JSON contract and publication checks |
| W05 | Sender identity owned or delegated by campaign owner; consent and suppressions rechecked at dispatch; delivery not implied by send. | transaction checks and idempotent provider IDs |
| C01 | Invoice/payment/refund currency consistent; settled amount and refund limits checked; no duplicate external payment. | unique provider key, locked settlement transaction |
| C02 | Entitlements exactly one beneficiary, independent of funding or enrollment; subscriptions/invoices exactly one payer. | CHECK and scope validation |
| C03 | Funding allocation totals and eligible claims bounded by award and allocation; payment/refund and partner payable evidence reconciled. | transaction locks and aggregate checks |
| R01 | Attribution references matching accepted relationship and rule; historical validity resolved for participation time; multiple sponsors possible. | FK/trigger, explicit evidence and dates |
| R02 | Metric grain and denominator explicit: distinct persons, enrollments, class enrollments, sessions and outcomes not interchangeable. | governed query definitions and test data |
| R03 | Reporting grants restrict metric, scope, time interval and aggregation; small-cell suppression and revocation enforced; no raw learner records by default. | restricted reporting functions/views |
| R04 | Multi-partner attribution does not inflate platform totals; historical snapshots preserve definitions and source scope. | dedupe by fact key before aggregation |
| A01 | Published definitions and submitted evidence immutable; corrections append new revision or superseding decision. | triggers/permissions and transactional audit |
| A02 | Audit/event generic object IDs are historical evidence only, not referential authority. Retention policies must avoid copying secrets or unnecessary PII. | restricted append-only writes, retention review |

## Outstanding refinements for V0.5
- Finalize state vocabularies and allowed transition matrix per entity; dictionary verbs are illustrative, not a complete state machine.
- Add composite context keys to enforce rules L01–L12 and S01–S02; resolve whether redundant scope columns or triggers are simpler per rule.
- Define explicit ownership chains for every child, including restricted records; add database role and row-policy matrix.
- Normalize numeric precision and currency constraints; generic numeric(18,6) is provisional. Positive/zero bounds and positions may need exceptions for legitimate overbooking or extra credit policies.
- Specify controlled JSON schema for policies, outcomes, rubric scales, website content, requirements and financial terms; do not use JSON to hide structural relationships. Add explicit gradebook weighting/category tables only if policy/query needs justify them.
- Clarify direct workshop configuration: minimal program/offering/deployment required; no course or academic period; anonymous public visitors are telemetry, not enrollment or verified outcomes.
- Define cross-operation academic recognition, course substitutions and prior learning; add typed recognition evidence as needed.
- Expand detailed data coverage for surveys, statutory reporting, finance ledger/aid, field-trip staffing/safety, provider qualifications, safeguarding evidence, curriculum overlays and licensure requirements against old product reference before V1.0.
