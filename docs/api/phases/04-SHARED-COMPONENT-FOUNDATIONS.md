# Shared component foundation contracts — Phase 04

Owner scope clarification, December 4, 2026: establish reusable platform
capabilities before application implementation and integration. This document
supersedes the integration-oriented remaining-work column in
04-SHARED-PRODUCT-COMPONENTS.md. Preserve the already verified consumers as
regression evidence; do not expand their workflows in this pass.

## Acceptance boundary

A foundation is ready for integration when its capability model, canonical
identity and state, trust boundary, versioning, reusable consumer contract,
and independent positive/negative evidence are complete. A design contract
alone is not executable acceptance. A candidate SQL object is not an
allocated or deployed migration. Existing canonical API/SDK integration,
application screens, operational worker deployment, production service
connections, business journeys and reporting dashboards are a later pass.
Do not claim runtime readiness from foundational probes. The serial
integration owner reconciles all model/compiler and migration changes with
PR #47 and WS-09A PR #45; no primary database changes.

## 1. Discovery

**Responsibility.** Return authorized resource references with a relevance
ordering, not business object payloads, access grants or analytics. A search
result never grants access to the resource or proves eligibility to act.

**Canonical source.** persons, role_assignments, entity_refs, operations,
sites, programs, classes, tags and entity_tags. Native Class remains the
delivery identity. Search indexes are derived from source text; never create
a second person, program or Class record. Rebuildable index projections
cannot become authoritative source facts.

**Contract.** Search request: authenticated actor/context; explicit
organization and optional narrower scope; normalized query; allowed resource
kinds; optional owned tag filters; bounded page size; opaque continuation.
Result: kind, stable resource ID, display title, deterministic relevance,
continuation and completeness state. Distinguish empty authorized search
from denied or unavailable search. Do not return restricted IDs, titles,
match counts, snippets, suggestions, facets or cached results.

**Semantics.** The existing candidate implements simple-language token AND
matching, case-insensitive exact-title boost, integer relevance and
(rank descending, kind ascending, UUID ascending) keyset order. Token search
and autocomplete are different capabilities; no implicit substring or fuzzy
promise. Future tokenization/ranking changes receive a search profile
revision. A continuation binds query, filters, scope, principal and profile
revision; reject reuse across them. Reevaluate effective authorization for
every page; mutable source data may change between pages. Do not claim a
snapshot or exact total without a defined snapshot mechanism. Tags are
classification only; an assigned tag never grants access. Tag filter AND/OR
semantics must be explicit; a missing or inaccessible tag does not broaden
the query. Keep per-kind domain authority, including personal learner and
teacher Class visibility. Directory permission is not general catalog or
learning permission.

**Evidence.** Six indexed kinds, negative tenant/scope tests, hidden tagged
site and stable pagination passed in the dedicated acceptance database.
Remaining foundational gaps: explicit tag filtering, resource-kind
selection, portable cursor envelope and profile version, query plans at
representative scale, international text normalization and personal search
contract. HTTP/SDK endpoint activation is deferred.

## 2. Media

**Responsibility.** Transform immutable, authorized, scan-cleared binary
objects into independently verified derivatives. No publication authority,
asset rights transfer or arbitrary remote URL processing.

**Canonical source.** assets, file_upload_intents, media_releases and
asset_rights_grants. Existing asset_derivatives candidate records source
and result IDs, digests, processor profile and dimensions. A derived asset
does not inherit rights automatically. Reevaluate source and derivative
rights on each delivery or publication decision.

**Transformation profiles.** Versioned allowlist, never caller-supplied
FFmpeg flags. Image thumbnail: existing ffmpeg-thumbnail-v1, bounded
32–1024 pixels, no enlargement, PNG. Candidate video profile: finite
duration and bounded dimensions/frame rate, approved codecs/containers,
separate audio and caption tracks; exact limits and encoding parameters
must be approved and pinned before executable acceptance. Streaming package:
immutable manifest revision, ordered segment IDs and digests, representation
profile, independently verified artifacts; manifest availability requires
all referenced objects. Captions: language, source/provenance, time range,
format, revision, accessibility review status. Generated captions are
unreviewed until explicitly approved; no synthetic claim of human review.

**Job identity.** Source ID + source digest + immutable profile revision +
canonical parameters + operation/owner/purpose. A job is not an asset and
not an upload intent. Proposed lifecycle: queued -> leased -> processing ->
verifying -> succeeded; retryable failure -> queued with a bounded attempt
budget; terminal failed/cancelled; expired leases may be reclaimed only
using a new fencing generation. Claim, renew and finish compare current
generation; an expired worker cannot publish or mark success. Verify output
bytes, digest, MIME, profile metadata and scan result before committing
lineage. A retry cannot create competing active derivatives for the same
job identity. Record attempts and error categories without signed URLs,
private paths or content. No destructive cleanup from a failed claim;
reconcile orphaned artifacts through an authorized retention decision.

**Trust.** Trusted storage/scanner composition only, source digest and
purpose checked before processing, resource limits at input/output and
process level. Isolate CPU, RAM, disk and network; malformed files,
external references, decompression bombs, and oversized output fail closed.
Worker orchestration, actual video encoding, streaming delivery and provider
deployment are deferred. Foundation must still pin the profile and job
contracts and independently verify lifecycle, fencing and lineage.

**Evidence.** Real controlled FFmpeg image conversion plus synthetic
storage/scanner rejection tests passed. The private database lineage
candidate passed cross-owner, clearance, digest and immutable-lineage
checks. Do not infer production worker/streaming readiness.

## 3. Questionnaire and form composition

**Responsibility.** A renderer-neutral versioned question definition and
draft projection; domain-specific eligibility, assessment scoring, admission
decisions, confidentiality and submission remain in their owning domains.

**Canonical source.** survey_definitions, survey_versions, survey_questions,
survey_branch_rules, survey_responses and survey_answers for surveys.
Do not migrate assessments or admissions into the survey store. Published
definition pins stable question IDs, order, response types, constraints,
locale, branching and version. Changes to published semantics require a
new version; historic answers retain the old definition.

**Portable contract.** Version identity, ordered questions, stable keys,
prompt, kind, required flag, typed configuration, and visibility branches.
Current supported kinds are text, number, rating, boolean, single_choice
and multiple_choice. Absent answer differs from false, zero and empty
optional text. Branches may reference only earlier questions; existing OR
semantics and accepted-visible source answers are retained. Hidden and
invalid answers cannot be submitted; cycles, duplicate positions/IDs and
invalid constraints are rejected. Separate definition errors, draft field
errors and domain submission errors. Pin the version before rendering or
submitting; no silent draft migration across revisions.

**Brentwood foundation.** Map text to text input/textarea, numeric to
numeric input, rating to bounded numeric choice, boolean to explicit
yes/no group (not a preselected switch), single/multiple choice to
accessible selection components. Label, help, required state, error and
focus relationship must be explicit; keyboard operation, visible focus,
error summary, screen-reader announcement, responsive wrapping and
high-contrast behavior are foundational contracts. No workflow screens or
domain adapters in this pass. A renderer only receives an authorized
projection; never send hidden fields, answer keys, grading rubrics or
confidential identity escrow to a generic renderer.

**Evidence.** Projection, required validation, false value and hidden
answer exclusion tested; pinned survey submission verified as prior
consumer evidence. Remaining: renderer-neutral type boundary, complete
definition validation, standalone Brentwood component stories/interaction
evidence, locale/formatting rules and draft version mismatch behavior.

## 4. Geography and addresses

**Responsibility.** Normalize location evidence, resolve candidate matches
and classify a physical site against explicit boundary editions. Do not
infer attendance, residence, eligibility, service reach or community
impact from a geocode.

**Canonical source.** sites.address, geographic_areas,
geographic_area_versions, geographic_relationships,
site_geographic_assignments, geographic_profiles. Existing composite
assignment/version FK and candidate interval/exclusion constraints
prevent same-area overlap. Distinguish stable area identity, source
namespace/code, boundary vintage, version validity and site membership
effective interval. Distinguish observed time from effective time.
Historical unpinned memberships remain unknown; no invented vintage.

**Proposed evidence contract.** Immutable approved address revision with
site ID, normalized address and source, recorded/effective times, actor
and source digest; provider match observation with exact address revision,
provider/benchmark/vintage, retrieval instant, match precision, coordinates,
candidate areas and disposition. Provider result does not automatically
become canonical assignment. Record selected candidate and authoritative
boundary edition separately; preserve rejected/ambiguous result status
without indiscriminately retaining raw provider payload. US Census rolling
Current is not an immutable edition; do not fabricate a version from it.
Use source-qualified codes for state, county and tract (tract kind requires
reviewed model extension), preserving leading zeros; international
providers use their own namespaces. Physical site address evidence must
not be reused to classify virtual participation or learner home addresses.

**Effective dates.** Half-open intervals. Multiple different areas may
legitimately classify one site. Same-area overlapping memberships
rejected. Membership must pin compatible source/version and explicit
effective dates for new authoritative evidence. Boundary date granularity
and site timezone conversion need a reviewed convention; no guessed
midnight semantics. Corrections close/supersede rather than overwrite
history. Reevaluate ownership/authority before any future assignment
command. WS-09 may consume only approved source facts at their grain,
not candidate geocodes or current geography as historical truth.

**Evidence.** Controlled geocoder, address normalization, temporary and
canonical PostgreSQL interval/FK tests passed. Remaining: versioned layer
mapping, match disposition and source provenance contracts, date convention
and reviewed canonical address/evidence persistence proposal. Authorized
site management screens/API and reporting integration deferred.

## 5. Consent and privacy

**Responsibility.** Purpose-specific processing decisions and traceable
disclosure/retention evidence. Consent is one possible processing basis,
not a universal access grant. Privacy policy decisions require approved
controller and applicable legal/policy basis; this document sets technical
defaults, not jurisdictional retention durations.

**Canonical source.** consents, consent_scopes, individual_access_grants,
individual_data_disclosures, guardian_authorities, media_releases,
communication_preferences/contact_suppressions and audit_events.
A consent scope identifies controller, recipient, resource scope, purpose,
policy version. Preserve subject separately from actor, authenticated
session, representation and current authority. Grant, deny, revoke,
expiry and missing/unconfirmed are distinct. Exact scope/policy match
required; expired head remains current but not effective. One root and
one current head per business key, atomic successor transition, immutable
decision payload, explicit recorded/effective chronology. Normalize scope
business key with NULL semantics only after existing data preflight;
do not merge distinct controller/recipient purposes.

**Disclosure.** Actual disclosure evidence records the authorized subject,
actor, recipient, purpose, minimum necessary categories, exact scope and
valid basis pin, time and delivery reference. Permission alone is not a
disclosure. No raw confidential response or sensitive payload in logs.
An aggregate reporting grant does not authorize individual disclosure.
Guardian authority must remain current and purpose-specific, including
for replay. Anonymous survey identity must never be reconstructed.

**Retention and subject requests.** Proposed versioned policy keyed by
controller, record category, purpose and applicable basis; define retention
start event, review due date, required preservation/hold sources,
disposition type and approval role. Distinguish retain, review_due,
hold_blocked, policy_missing and disposition_approved. Unknown policy,
missing trigger, unresolved hold or conflicting obligations block
automatic disposition. A due date is not deletion authority. Subject
access/correction/erasure requests need authenticated requester,
representation, scoped discovery, review, decision/evidence and completion
receipt; identity escrow and unrelated subjects remain protected.
Disposition operates only after separate approval and dependency review,
including backups, derived assets, reports and legal holds. No default
retention duration, automated deletion, broad exports or legal claim.

**Evidence.** Current-head status projection tests and independently
executed enrollment revocation replay/purpose/current-authority candidate
passed. Remaining: canonical scope uniqueness review, general consent
lifecycle and disclosure/retention model contracts, policy resolution and
negative tests. Domain command activation and real subject workflows deferred.

## 6. Calendar interoperability

**Responsibility.** Provider-neutral scheduling and reconciliation
contracts with canonical events remaining authoritative. An external
calendar copy is not attendance or a new Class session. Do not include
meeting credentials, private participant data or unapproved details in
export or provider payloads.

**Canonical source.** calendars, calendar_events, calendar_participants,
schedule_templates, schedule_template_periods, class_sessions and
conference events. Timed occurrence uses explicit UTC start/end and
IANA display timezone; local recurring timetable uses template/period,
local date and timezone. Preserve stable occurrence identity, series
revision and exception/cancellation identity. DST gaps and ambiguous
times require explicit resolution; no silently shifted local time.
All-day event dates are distinct from timed instants; do not fabricate
midnight occurrences or infer recurrence from repeated events.

**Provider contracts.** Proposed connection identity: owner/principal,
canonical calendar, provider account/calendar opaque identifiers,
direction, granted scopes, credential reference (never token in event
record), consent/revocation state. External binding pins connection,
canonical event/occurrence, remote ID, last synchronized canonical
revision, last remote opaque version and state; unique in both
directions per connection. Tokens are opaque, never sorted or guessed.
Checkpoint belongs to a specific connection/provider cursor; advance only
after every observation is durably accepted or recorded for conflict
review. Explicit tombstone differs from missing result, network failure,
filtered page or expired cursor. A full rescan must not infer deletions
from an incomplete result. Disconnect stops writes and revokes credential
use; it does not automatically delete canonical events.

**Reconciliation.** Compare current canonical revision and observed remote
version/state with the last acknowledged binding. Neither changed -> no
action; canonical only -> propose update/cancellation; remote only ->
review, never silently overwrite canonical schedule; both changed ->
conflict. Unknown observation -> unavailable; mismatched identity ->
blocked. Record intended command with precondition and idempotency key;
provider acknowledgement alone does not establish a canonical change.
Cancelled canonical events remain tombstones; re-creation requires an
explicit new decision. No last-write-wins or clock-based conflict resolution.
New event creation and remote import require separately authorized binding
establishment. No credentials or provider calls in foundational tests.

**Evidence.** UTC iCalendar serializer and authorized occurrence snapshot
tests passed. Independent reconciliation decision contract accompanies
this document; its test status must be recorded separately. Remaining:
recurrence/DST and all-day representation, proposed connection/binding
and checkpoint model, provider adapter capability matrix and conflict
evidence. Connected Google/Microsoft implementation and screens deferred.

## Sequencing and closure

Finish independently testable capability contracts, not consumer wiring.
For each component retain the exact artifact, data model or state contract,
security invariants, positive/negative independent scenarios and results.
Classify open items as foundational (blocking readiness) or later
implementation (not blocking this phase). Do not use the formal product
registry to advertise unactivated capabilities as available.

Explicitly excluded: brand/website, Go Links, virtual meeting/external
resource consolidation, data import/export, additional template management,
approval/review, localization and multichannel expansion beyond dependencies
of these six components. No new HTTP routes, generated contract edits,
screen wiring, live provider activation, primary writes or migration IDs
in this clarification pass.

## Independent lifecycle reference checks

The provider-neutral calendar reconciliation reference has passed 10
independent cases against a local compilation of the exact committed
source (blob d4b8617179e2ee58305a2601613fa91f630203fc), with Node 22 and
strict TypeScript. Canonical repository CI remains a separate gate.

Two further executable reference contracts are now staged: media
lease/attempt fencing and privacy retention review. They take already
authorized facts and explicit times, produce proposed state only, and
perform no I/O. A lease generation is a fencing precondition, not identity or authority.
Persistence must compare the entire prior state and lease snapshot atomically,
not just the generation, to avoid races within one lease. Retention review never produces deletion
permission. Database/worker atomicity and approved policy durations
remain separate. Independent test cases are included in the existing
unit suite; record actual execution evidence before declaring them
accepted.

## Portable forms and geographic evidence

The questionnaire projection now accepts a renderer-neutral
`QuestionnaireDefinition` rather than requiring a generated survey
invitation type. It preserves existing survey compatibility and rejects
duplicate stable keys, duplicate branch identities, missing identifiers
and invalid positions. It does not implement any new consumer adapter
or screen. The Brentwood renderer and broader definition validation
remain separate foundational work.

The Census classification reference maps the three requested layers to
source-qualified state, county and tract identities, preserves leading
zeros and rejects conflicting layer identities and inconsistent hierarchy
prefixes. Missing layers yield incomplete candidate evidence, not
authoritative classification. Unknown provider layers are not promoted
to canonical geographic areas. The rolling vintage is retained as
observation provenance, not converted into a boundary version. No
persistent address changes or geographic assignment commands are added.
The tract kind is a candidate identity only pending canonical model review.

Independent tests accompany both contracts; results depend on the current
verification run. No external provider calls are used in these tests.

## Media and calendar profiles

See [Shared media and calendar foundation profiles](04-SHARED-MEDIA-CALENDAR-PROFILES.md)
for proposed bounded media profiles, artifact completeness, recurrence and
DST conventions, all-day representation and provider-neutral binding models.
The acceptance scenarios are specified, not claimed executed. No provider
adapter or production worker was implemented in this slice.

## Privacy and geographic evidence models

See [Shared privacy and geographic evidence models](04-SHARED-PRIVACY-GEOGRAPHY-MODELS.md)
for canonical ownership, logical record proposals, decision lifecycle,
retention/hold/disclosure contracts, address revisions, namespace and
edition provenance, interval rules and independent acceptance scenarios.
Model proposals are not migrations or activated management commands.

## Discovery and form contracts

See [Shared discovery and questionnaire contracts](04-SHARED-SEARCH-FORM-CONTRACTS.md)
for the search profile, tag intersection, continuation and authority rules,
scale acceptance and a renderer-neutral composition mapped to actual
Brentwood exports. The reviewed Brentwood commit is pinned; no Brentwood
code or application screens were changed.

## Foundation closure register

See [Shared component foundation closure register](04-SHARED-FOUNDATION-CLOSURE.md)
for the six-component design baseline, evidence limits and owner review
requirements. This is not runtime or migration acceptance.
