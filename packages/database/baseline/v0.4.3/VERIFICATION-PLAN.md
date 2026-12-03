# Database verification scenarios — V0.4.3

All scenarios are planned SQL-level transactions against a fresh isolated PostgreSQL database. No application/API/screen work. Generate synthetic records from scratch. A passing static model check does not count as execution.

| Scenario | Verify persisted evidence | Reject / negative test |
|---|---|---|
| Minimal local workshop | Organization, site, operation, offering/deployment, Class, Session; optional open visits | No academic record or formal credit prerequisite |
| Noncredit AI Class | Enroll, pair device, deliver run, release prompt, respond, attest attendance, grade, complete, issue certificate | Pairing alone cannot create attendance; cross-Class evidence rejected; no SIS dependency |
| Self-paced course | Approved curriculum adoption and track selection, complete activity, grade | Unauthorized track or content rights rejected; changing track preserves prior evidence |
| Formal school | Guardian authority, school-of-record, placement, official grade, credit, graduation, transcript | Site host cannot issue credit; cross-institution evidence rejected; official issuance immutable |
| Physical supervision | Recurring room coverage, duty check-in, presence, custody-authorized pickup | Active custody hold blocks release; teacher grade access not implied by facilitator role |
| Qualification and launch | Survey, application, evidence requests, review, conditional decision, task fulfillment, blueprint apply | Conditional qualification or published website does not authorize operation |
| Website and CRM | Draft/release, form version, consent, inquiry, campaign recipient | Duplicate normalized address or suppressed recipient blocked; private drafts never public |
| Survey and impact | Identified, anonymous and confidential campaigns; aggregate survey outcomes | Anonymous response identity cannot be recovered from stored references; confidential link restricted; small cells suppressed |
| Funded program | Opportunity, application, award, budget, claim, disbursement, reporting obligation | Cross-award/currency or overspend rejected; concurrent double claim blocked |
| Purchased class pack | Entitlement, benefit reserve, consume, reverse | Duplicate request id or concurrent overspend blocked |
| National attribution | Accepted church/denomination/sponsor relationships, metric grain and evidence, issued report | Revoked grant, unauthorized scope and overlapping double count rejected |
| Professional service | Qualified provider, reservation, delivery, applicable compensation, payable | Unqualified provider, conflicting resource reservation or duplicate earning rejected |
| Safeguarding | Confidential report, case assignment, evidence, external report | Unrelated staff, guardian, national partner and ordinary case reader cannot access reporter escrow |
| Correction and retention | Revise attendance, grade, competency, qualification and consent; revoke grants | Same-key current uniqueness, cycle/fork prevention, immutable historical evidence, restricted erasure |

Physical schema verification must also check FK target uniqueness, composite context consistency, null semantics, controlled vocabulary, published immutability, exclusion constraints, index coverage, atomic transitions, security privileges, audit and retention. Use concurrency tests where integrity depends on serialized commands.

## Additional scenarios

| Scenario | Positive evidence | Negative evidence |
|---|---|---|
| Entity reference registration | Register org/site/operation and reuse one reference across grants and bindings | Duplicate endpoint, wrong kind, no endpoint or multiple endpoints rejected |
| Consent expiry | Seed historical granted decision with recorded_at before expiry and expiry before evaluation; deny use, then atomically renew | Expired head never authorizes; concurrent renewals cannot fork; scope mismatch denied |
| Relationship expiry | Time-limited accepted affiliation, read-time expiry, later reproposal | Expired authority denied without job; duplicate live relationship and concurrent hierarchy cycle blocked |
| Policy intervals | Adjacent grading policy periods, unbounded final interval | Overlap with open-ended interval rejected |
| Academic administration | Approved course specification, term, grading period, interim issued report, final official grade, credit and GPA snapshot | Noncredit gradebook independent; cross-institution/term rejected; past report immutable |
| Recurring timetable | Local-time pattern, dated occurrences, calendar and Class links | Duplicate generated occurrence; incorrect timezone or incompatible calendar context |
| Health compliance | Restricted evidence review, expiry, authorized return clearance | Expired evidence or unrelated medical reader denied; clearance does not bypass custody hold |
| Import and withdrawal | Import external curriculum, map IDs, publish manifest and withdraw rights | Duplicate import, invalid target, unauthorized license, post-withdrawal new access |
| LMS collaboration | Annotation bound to revision and study group attendance linked to canonical calendar | Cross-group attendance, wrong submission revision, unauthorized feedback access |
| Assurance | Finding, linked remediation task, verified closure, authorized exception | Unverified closure and exception to nonwaivable safety requirement blocked |
| Settlement | Verified provider event, settled payment, immutable receipt and refund | Duplicate event, unverified event, over-refund, mismatched currency |
| Capacity and contract | Provider capacity commitment, contract milestone and evidence | Double-booked capacity, invalid responsible party, acceptance without evidence |
| Historical geography | Two boundary vintages, observation and frozen report | Wrong geography version or retroactive rewriting of issued report |

## Physical verification gate IDs (all pending)

| ID | Required evidence |
|---|---|
| P01 | Fresh PostgreSQL install and full DDL parse |
| P02 | FK/composite FK and null semantics; context-negative tests |
| P03 | Controlled vocabulary and exact named CHECKs |
| P04 | Root/head uniqueness, immutable history and concurrent correction |
| P05 | Effective intervals, exclusion, expiry and atomic renewal |
| P06 | Transactional capacity, ledger and refund serialization |
| P07 | Lifecycle transitions and versioned child immutability |
| P08 | Database privileges, scoped access, restricted and anonymous data isolation |
| P09 | Reporting grain, attribution, deduplication and disclosure |
| P10 | Query plans and justified indexes |
| P11 | Retention, revocation and lawful erasure tests |
| P12 | Complete retained product capability traceability and synthetic business transactions |
