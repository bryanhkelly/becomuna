# V0.4.3 — Review resolution

Baseline: V0.4.2 full JSON parsed successfully from the original package. The reviewer received a truncated view. Domain-level JSON and Markdown are provided independently to reduce ingestion truncation. The original complete JSON remains canonical.

| Review item | Resolution | Physical proof still required |
|---|---|---|
| 2.1 Registry CHECK | Two distinct named checks; unique partial endpoint indexes. One registry row per entity, reused by many references. | Atomic registration and complete coverage of eligible entities; reject mismatched kind, multiple endpoints and duplicates. |
| 2.2 Consent expiry | Current means latest decision, not effective permission. Read-time expiry denies processing; atomic replacement of expired head permits renewal. No clock-driven mutation required. | Test historical grant already expired at read time, concurrent renewal, revocation and scope mismatch. |
| 2.3 Relationship expiry and hierarchy | Effective-time filter; serialize reproposal and expire previous accepted record before insert; requires_acyclic flag. | Cycle prevention under concurrent writes, read-time expiry, acceptance authority and endpoint type validation. |
| 2.4 Official grades | Same-Class composite FK; root/current constraints on student record and Class enrollment. Reuse of outcome in a legitimate administrative correction is allowed; do not add uniqueness on student/outcome across all historical revisions. | Named transactional context guard for kind, person, issuer, term and grading period. |
| 2.5 Grading policies | Exact half-open tstzrange expression, btree_gist; null end is unbounded. | Apply exclusion DDL and test adjacent, overlapping and open-ended periods. |
| 2.6 Revision chains | Explicit root/current indexes and same-business-key predecessor composite FKs across eight chains. | Atomic head replacement, exactly one head at commit, immutable evidence, cycle prevention, concurrency. |
| 2.7 Assessment groups | Present in complete JSON; composite version/group FK. | Execute cross-version negative test. |
| 2.8 Vocabulary | Named structured CHECK from each allowed_values list, not text interpretation. | SQL parse and actual allowed/invalid input checks. |
| Missing definitions / domains | All four named targets present; separate JSON parts and dictionaries included. | Full product parity not implied by FK resolution. |
| Commerce | Currency reference, payment composite invoice FK, refund inherited currency and scoped provider events. One subscription per priced offering; bundles represented by offering components. | Refund caps, settlement rounding, provider/account-specific identifiers, price-to-invoice currency and payment concurrency. |
| Websites / CRM | Direct website ID plus composite revision FK and active unique; existing sender/suppression/preference keys preserved; campaign canonical destination unique. | Actual normalization, domain casefolding, publication atomicity, suppression. |
| SIS tail | Restricted health records, clearance, explicit pickup CHECK, conference note visibility, graduation decision chains, immutable issued academic records. | Authorization and retention; published policy freeze; issued record corrections; final grades and interim grade snapshot requirements. |
| Effective-dated overlap | Same-key course adoption, presentation approval, Class curriculum assignment, Class staff assignment and Class grading policy exclusions. Separate rights contracts can stack. | Verify extensions and concurrency; authorized periods and license scope. |
| Active business keys | One draft/submitted/under-review application; one pending/active enrollment or Class enrollment; one waiting/offered waitlist entry and one held reservation. Historical decided applications may be followed by reapplication. | Expired holds don't consume capacity; atomic reserve and enroll. |
| Access-resolution | See ACCESS-AND-HISTORY.md. No general Person endpoint, narrowly scoped case access. | Role grants, database privileges and privacy negatives not implemented. |

All dispositions are logical-model or structured-constraint changes, not certification of deployed functionality. Remaining triggers, transitions and policy logic must be implemented and exercised at database level before baseline lock.
