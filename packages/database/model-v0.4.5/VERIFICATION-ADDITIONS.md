# V0.4.5 — verification additions

Extends V0.4.3 and V0.4.4 scenarios. Proposed DB transaction/rejection cases, not executed tests. Use synthetic data in a clean database.

| ID | Scenario | Required positive outcome | Reject / protect |
|---|---|---|---|
| V45-01 | Noncredit checkpoint grades | Same Class enrollment gets two interim checkpoints and final outcome, each with independently correctable head and pinned policy/evidence; no SIS records | Duplicate root/head, cross-Class checkpoint, predecessor from another checkpoint or kind, missing grading policy |
| V45-02 | Academic adoption and report correction | Authorized issuer adopts each checkpoint; report card pins precise official grade revisions; correction creates new head and new issued snapshot | Interim grade used for credit, cross-student or issuer adoption, rewriting old report |
| V45-03 | Credential time and artifacts | Noncredit certificate pins verified time and learning outcomes, immutable artifact; authorized reissue and revocation leave predecessor intact | Duplicate underlying verified time, insufficient time, mismatched recipient, unauthorized release |
| V45-04 | Prospective site qualification | Applicant can propose facility and submit base qualification without fake Site; converted site preserves lineage | Proposal treated as actual operating authorization, unauthorized conversion |
| V45-05 | Program suitability | Adult offering approved, youth conditional with quantified resource need, licensed school not qualified; remediation evidenced and reevaluated | Wrong offering/subject, stale base decision, duplicate fulfillment, foreign requirement, base approval automatically opens enrollment |
| V45-06 | Individual case access | Staff member with scoped role, purpose and explicit subject grant can access authorized records until expiration/revocation | Affiliation alone, wrong subject/permission/scope, expired consent, hold override, ordinary guardian impersonation, reporter escrow |
| V45-07 | Actual disclosure | Authorized actor records actual recipient/purpose/category/basis without copying sensitive payload | Unauthorized identifiable disclosure using aggregate grant, no legal basis, wrong recipient |
| V45-08 | Distinct learner report | Same learner attends two classes across overlapping partner paths; metric uses compatible keys and counts learner once in union, separately counts participation | Summing distinct counts across scopes, incompatible grain, small cells or complementary disclosure, anonymous identity reconstruction |
| V45-09 | Reproducible report | Preserve prior report snapshot, exact observations, projections, source cutoff and attribution after correction/revocation | Retrospective mutation of historical issue; revoked grant permits future access |
| V45-10 | Instructional track policy | Publish policy, approve tracks and allow learner choice; later authorized switching preserves prior selection, work and policy pins | Overlapping selection interval, different adoption, expired/withdrawn policy, disabled choice or switch |
| V45-11 | Supplement approval | Approved ordered supplement tasks, applicable lesson/track, manifest and rights permit delivery | Unapproved task, wrong lesson/version, invalid assessment source, mutate published child |
| V45-12 | Content withdrawal | Effective withdrawal stops new delivery, preserves exact release; historical access only if explicit entitlement and rights permit it | Item outside manifest, unauthorized historical access, rewrite prior released content |

Cross-cutting: verify transactional guards, composite FK semantics (including NULL handling), named CHECK and exclusion constraints, immutable version children, authorization and concurrent writes. No product API or screens in this phase.
