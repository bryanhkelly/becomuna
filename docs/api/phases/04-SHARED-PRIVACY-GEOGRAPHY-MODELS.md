# Shared privacy and geographic evidence models

Foundation specification only. The authored canonical model at the reviewed
Becomuna baseline already contains consent scopes and decisions, individual
access grants and disclosures, site addresses, geographic areas, versions,
relationships and assignments. Reuse those entities. Proposed extensions
below describe logical records and invariants, not allocated migrations,
physical schemas, business commands or application integration. Coordinate
with Phase 04B (#47) and WS-09A (#45) before accepting model/compiler changes.
Do not change applied migration files, primary data, or reporting facts.

## Privacy and consent

### Canonical ownership and gaps

The existing consent_scopes identifies controller, optional recipient,
optional resource scope, purpose and policy version. The model declares a
normalized NULLS NOT DISTINCT business key, but prior catalog review did
not find that unique constraint. Preflight duplicate groups, document
equivalence, resolve explicitly and only then enforce the unique key.
Do not equate an unspecified recipient with every recipient, or an
unspecified resource scope with every resource. Define an explicit
controller-wide scope policy rather than infer scope from NULL.

The existing consents contains subject, actor, scope ID, redundant purpose
and policy revision, decision, recorded time, expiry, predecessor and
current-head flag. Its partial current/root uniqueness, successor
uniqueness and same-key predecessor FK already provide essential
constraints. The candidate enrollment revoke correction protects purpose,
replay and current representative authority. Preserve this and domain
specific restrictions. No second consent record store or general consent
grant API is required in the foundation pass.

### Consent decision contract

Input facts: authenticated actor and session/context, subject, immutable
scope identity, policy version, requested decision, expected prior decision
or explicit initial decision, recorded time, optional expiration, approved
authority evidence and stable command identity. Policy catalog must define
which actor/representation, scope and purposes are permitted. A generic
mechanism cannot grant a domain permission or accept a policy on behalf
of a subject without a purpose-bound authority decision.

A first explicit decision is granted or denied; a revoked decision withdraws
an existing effective or recorded grant. A denied decision is an explicit
refusal, not missing information. An expired grant remains the current head
until replaced; it is not automatically revoked. Renewal or reversal
creates a new decision referencing the exact prior head. Do not mutate the
old payload or alter historical decision time. Use recorded_at as the
earliest permission time in the existing model; retrospective consent
cannot be fabricated by backdating. If a domain requires future-effective
decisions, add an approved explicit effective-time contract rather than
overload recorded_at. A policy revision change requires an explicit decision
for the new scope version; never copy a grant silently.

At most one root, exactly one current head for any populated business key,
one successor per decision, no cycle, immutable decision payload,
scope/purpose/policy consistency, valid expiry, and atomic supersession.
Concurrent competing decisions must not both commit as current. Exact
replay returns the original recorded outcome only if command identity,
payload and current requester authority agree. Changed replay conflicts;
a former representative cannot rely on previously valid authority.
Audit the authenticated actor, represented subject/context, exact scope and
decision identity, without recording sensitive answer payloads.

### Access and disclosure evidence

individual_access_grants already pins subject, grantee, role assignment,
permission, scope, purpose, basis and applicable consent/guardian/document
evidence. Preserve the role + grant + live basis conjunction. Custody holds,
safeguarding exclusions, expired basis and specific resource denials
override otherwise valid access. Consent alone is not staff access.
Statutory, institutional duty and emergency bases require explicitly
approved policy and evidence; their availability is not asserted by this
specification.

individual_data_disclosures already requires exactly one recipient kind
and at least one basis reference. Define the disclosure fact as an actual
authorized transfer, not merely a contemplated export or a role check.
The recipient and scope must match the basis; record actual disclosed
categories using a versioned minimal taxonomy, not raw content or a broad
free-text list. Require disclosed_at, delivery evidence and authenticated
actor attribution. Corrections preserve original evidence; add linked
correction/void evidence if the source model needs it. Do not overwrite
actual recipient or invent a delivery acknowledgement.

Proposed logical disclosure intent, only if a delivery process requires
durable reconciliation: ID; subject, recipient, scope, categories, purpose,
basis references; authorization revision; requested time; delivery
idempotency identity; state proposed/authorized/attempted/confirmed/
failed/uncertain/cancelled; evidence reference. Only confirmed evidence of
actual transfer creates an individual_data_disclosures fact. A timeout is
uncertain, not proof of delivery or non-delivery. Recheck current authority
before execution and review uncertain outcomes. Do not duplicate audit
events or treat an intent as reporting evidence of disclosure.

### Retention and subject-request model

Proposed retention policy revision: stable policy identity, immutable
revision, controller and record-category namespace, purpose and applicable
basis, jurisdiction/policy reference, trigger event type, retention rule
and disposition method, effective interval, approval and review authority.
No default statutory durations. Distinguish policy active, retired,
unavailable and overlapping/conflicting resolution. Retired policies
remain available for historical evidence. Any precedence between
obligations must be approved rather than silently select the shortest
or longest duration.

Proposed retention evaluation: exact record reference or approved bounded
collection identity; policy revision(s); source trigger event and time;
calculated review due time; evaluated time; hold and dependency resolution
state; evaluation reason. It is derived evidence, not a replacement for
operational facts. Unknown trigger or policy, active/unknown hold, and
unresolved dependencies block automatic disposition. Preserve evaluation
history when a policy changes; reevaluate under the applicable policy.

Proposed preservation hold: stable hold ID, controller, explicit scope and
record category/record reference, authority and evidence, reason category,
effective time, authorized release and release evidence. A hold applies to
the matching records and protected derivatives; unknown scope resolution
blocks destructive action. A separate authorized release is necessary;
expiry is not inferred from inactivity. Do not store sensitive case notes
in broadly visible evidence.

Proposed subject request: request ID, requester and subject identities,
verified representation and controller, scope/categories, request kind
access/correction/erasure/restriction, received time, policy revision,
state received/identity_review/scoped_review/decision/fulfilled/denied/
withdrawn, decision and fulfillment evidence. Each disclosure or
disposition references its own authorization and evidence. A request is not
automatically a grant, export or deletion command. Never reconstruct
anonymous responses or disclose unrelated subjects. Preserve protected
identity escrow separately. Distinguish fulfilled, partly fulfilled and
denied outcomes without exposing restricted reasons to inappropriate
recipients.

Proposed disposition decision: selected evaluation(s), exact target
references, approved action (retain, correct, redact, anonymize, delete or
other authorized disposition), independent authority, hold/dependency
recheck, approval time, execution receipt and exception evidence. Review
due is not disposition approval. Deletion is not always feasible or lawful;
preserve mandated audit evidence, hold records, backup handling and
downstream derived-data obligations under approved policies. No deletion
service, automated erasure or real-data export in this phase.

### Independent acceptance cases

- Identical nullable scope keys cannot create competing scopes after
  preflight; distinct recipients or policies remain distinct.
- Two competing successors cannot create two current heads; a stale prior
  decision conflicts and a revoked representative is denied on replay.
- Expired, denied, revoked and missing consent never become permission.
- Consent granted for one scope or policy cannot authorize another.
- Valid consent with missing role permission or an overriding denial is
  insufficient for individual-record access.
- A disclosure to the wrong recipient or under a wrong purpose is rejected.
- An attempted or uncertain transfer is not recorded as confirmed disclosure.
- Active or unknown hold, unknown trigger, missing policy and unresolved
  dependencies block disposition; review_due requires separate approval.
- A request for an unrelated subject or anonymous response is not fulfilled.

Existing independent evidence is limited to current-head projection,
retention review reference tests and executed enrollment revocation
candidate. General consent/disclosure/retention/subject-request scenarios
above are specified, not executed. Do not treat them as implemented.

## Geographic evidence

### Stable identities and gaps

sites.address remains the current address projection. Its JSON field
cannot alone establish historical address evidence. Preserve sites.id,
current owner, kind and timezone; a relocation is a new address revision,
not a new site unless independently determined. A physical-site address
is not proof of learner residence, attendance or service coverage.
Virtual sites are not assigned physical classifications merely because
an operator has a mailing address.

geographic_areas currently has unique (kind, code), no namespace, and a
kind enum without census_tract. Propose explicit namespace + kind +
source code as the stable external identity, with internal UUID retained.
Namespace denotes the identifier authority, not the name or retrieval
provider. Distinct namespaces may reuse a code. Preserve existing codes
and UUIDs; do not infer namespaces for ambiguous historical rows. Before
enforcing new uniqueness, review existing references, codes, approved
crosswalks and WS-09 dimensions. Add census_tract only through canonical
model review. Leading zeros are significant. Source-qualified identity
is not a geographic boundary release.

geographic_area_versions already pins area, source, vintage, name,
boundary asset and date interval. Reuse it for approved editions. A
rolling Census Current response is observation provenance, not an
immutable edition. An edition must have a stable source release identifier
and, where geometry is present, an exact immutable asset digest. Distinguish
dataset release, retrieved date, legal/effective boundary dates and
recorded date. If the source cannot establish the effective date, do not
fabricate one. Do not create a new edition simply because the display
name of an observation changed.

### Proposed address and observation records

Address revision: UUID; site ID; predecessor and revision; structured
address (country code, line1, optional line2, locality, optional region
and postal code according to approved country policy); normalized
representation and normalization profile; source/evidence reference;
effective interval and recorded instant; actor and owner-at-recording;
review state. Only an approved address revision may become the site's
current projection. Protect exact addresses with the site's applicable
access policy; do not expose private addresses in logs or provider
requests. Physical site eligibility and permission to transmit its address
are independent checks. Preserve original input in restricted evidence
only when a retention policy requires it.

Geocode observation: UUID; exact address revision; provider and mapping
profile; request/source identifier without secrets; benchmark/vintage;
retrieved time; candidate coordinates and precision; normalized match
address; confidence/match type if supplied by provider; candidate area
identifiers and disposition. Multiple results or missing/contradictory
layers remain candidate evidence; approval is explicit and traceable.
Retain provider facts without inventing confidence scores. An approved
match does not imply a verified legal address or an approved boundary
assignment. Do not persist unnecessary raw provider payloads.

Boundary classification evidence: UUID; site/address revision and
selected observation (or separately approved source evidence); stable
area and exact area version; classification profile, effective interval,
recorded time, actor/reviewer, source proof and disposition. Reuse
site_geographic_assignments as authoritative effective membership.
Add provenance to the existing membership or a linked evidence record,
not a second competing membership table. The membership grain is site +
area + effective interval. Multiple different areas or layers may
coexist; same-area overlapping memberships are prohibited by the executed
candidate. A version change creates an adjacent membership interval.
A correction preserves old recorded evidence and distinguishes observed
history from effective history. Nullable legacy pins remain unknown;
new approved assignments require a version pin and evidence. Do not
force an inferred backfill.

### Time and relationships

Boundary source validity is date-grained; site membership is instant-
grained. Proposed default: define effective-date comparisons in the
source-declared jurisdiction/calendar timezone, with explicit conversion
provenance when materializing instants. If the source timezone is absent
or ambiguous, require reviewed policy rather than use the server timezone.
Use half-open intervals, keep adjacent dates valid, and preserve UTC
instants for recorded evidence. Never convert date-only boundary releases
into arbitrary UTC-midnight events.

Existing geographic_relationships records contains, overlaps and belongs_to.
Define directional semantics: contains A->B, belongs_to B->A; overlaps
is symmetric evidence with one normalized identity. Multiple parent
relationships may legitimately exist across layers/sources. For containment
in a single authoritative layer, reject cycles and self-reference;
do not infer containment merely from overlapping geometry. Historical
relationship facts need edition provenance where boundaries vary.
Pin source/target editions or approved crosswalk evidence for new
relationships, preserve unknown historical editions, and define
effective interval compatibility. Administrative geography, postal areas
and user-defined service regions are different kinds, not interchangeable
hierarchies.

### Independent acceptance cases

- Leading zeros and source namespaces survive normalization.
- Equal codes in distinct namespaces do not collide.
- Conflicting state/county/tract identifiers produce conflict evidence,
  not approved membership.
- Missing layers, multiple address matches and rolling Current vintage
  do not generate authoritative assignments without review.
- Site relocation retains historical address and memberships.
- Same-area overlapping intervals are rejected; adjacent intervals and
  multiple different areas are allowed.
- Version from another area is rejected.
- Unknown edition remains unknown; no reconstructed pre-capture history.
- Virtual site does not gain physical location by inference.
- Unapproved address transmission and unrelated owner access are denied.
- Boundary corrections do not silently rewrite prior reporting periods.
- A contains/belongs_to cycle is rejected within the applicable hierarchy.

Existing evidence: controlled address/geocoder probe, source-qualified
classification reference (CI pending), actual same-area version FK and
overlap/interval candidate tests on a dedicated PostgreSQL 18 database.
New address revisions, evidence persistence and relationship cases are
specifications only. Reporting consumes approved authoritative memberships
with explicit version/period semantics in a later pass.

## Decisions requiring review

The proposed logical additions are privacy retention policy, evaluation,
hold and request/disposition evidence; address revision and geocode
observation; explicit geographic namespace/tract kind; and version-pinned
classification and relationship evidence. Disclosure intent is conditional,
not mandated infrastructure. Final field names, model/compiler changes,
migration ordering and product integration belong to the subsequent
authorized implementation pass. No new live provider calls, legal
retention schedule, broad permissions, primary writes or migration
allocations have been introduced.
