# PAP-01 unallocated persistence candidate

Baseline: b38b2e851c887f394a533a33742c02770245332f. Owner: WS-PROGRAMS-ADMISSIONS-PATHWAYS, issue #146.
Status: proposed structural and behavioral code, not a migration, not compiled
or executed on PostgreSQL. WS-00 must allocate and review before activation.

## Authority

Existing `program_versions` owns publication and revision identity; existing
`requirement_versions` owns definition identity. Two new relationship tables
model only the program adoption graph: nodes (requirement or choice group) and
typed edges (dependency or membership). No competing evaluation, document,
course, enrollment, qualification or recognition records. The existing
program configuration remains the legacy publication contract; do not mirror
the new graph into configuration JSON.

The delta uses composite foreign keys to prevent edges crossing versions,
unique stage/version adoptions and single-group membership. The guard serializes
edits on the parent row and rejects edits after publication. Publication
checks same-owner published catalog authority, valid stages, membership,
required prerequisites, feasible group size and acyclicity. Same-owner only
is a conservative initial decision; cross-owner licensed reuse needs an
explicit adoption permission contract. No broadening of qualification authority.

## Integration sequence

1. Allocate a forward migration with WS-00; apply the delta through the
   logical model and canonical compiler, merge guards into authored migration,
   compare fresh and upgrade schemas. Do not change frozen migrations.
2. Reconcile the existing publication command: it currently inserts a published
   program version directly. Preserve that legacy empty-graph path; governed
   authoring creates a draft, writes nodes/edges, validates, publishes in one
   transaction and returns a durable revision. Do not publish configurations
   with unenforced requirements. Replay requires exact definition identity.
3. Prove that deployment to offering-version to program-version lineage
   cannot silently change for applications or enrollments. Existing chain
   is not yet verified immutable end to end. Add the necessary pin and
   governed migration/correction behavior with the enrollment owner.
4. Resolve findings from canonical evidence/evaluations and exceptions in
   the correct subject and actor scope. The TypeScript gate is an internal
   projection, not independent evidence or enforcement. Stage applicability,
   expiration policy, evaluator authority and carryover remain open.

## Required isolated verification

Restricted non-owner role cannot query or mutate graph tables directly.
Authorized program author can create and publish draft graph; unrelated actor
cannot. Cross-version edge, duplicate version at one stage, invalid group
membership, impossible choose-N, later prerequisite and indirect cycle
fail. Draft/retired/foreign requirement version is rejected at publication.
After publish, insert/update/delete nodes and edges fail, including a
concurrent edit racing publication. New draft version can adopt new definition
without modifying old graph. Legacy direct publication with no graph continues
to work. Prove persisted readback via canonical commands and SDK, with
exact-revision CI and independent review.

No new migration ID, canonical schema/SDK edit, primary change or deployment
is authorized by this candidate.
