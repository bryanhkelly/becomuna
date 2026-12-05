# Phase 04 — shared product components

Scope: discovery, media processing, questionnaire rendering, geography and
addresses, consent/privacy, and calendar interoperability. No brand, website,
Go Link, external resource or virtual meeting changes. PRs #41 and #42 remain
owned by the URL consolidation workstream. Geography intelligence must align
with WS-09; this slice introduces no reporting facts, metrics or dashboards.

## Scope clarification

The current pass is foundation-only. See
[Shared component foundation contracts](04-SHARED-COMPONENT-FOUNDATIONS.md)
for the revised acceptance boundary. The remaining-integration column below
is historical inventory, not a requirement to wire consumers in Phase 04.

## Candidate inventory

| Component       | Implementation                                                                                                       | Existing authoritative model and consumer                                                                                             | Remaining integration                                                                                                                                           |
| --------------- | -------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Discovery       | SDK discoverWorkspace; bounded, scoped domain reads, per-source completeness                                         | Existing organization directory, operations, sites, programs, teaching and learning Class APIs                                        | Server-side PostgreSQL indexed full-text search, relevance, resource-type policies, tags, broader types and performance evidence                                |
| Media           | Private FFmpeg thumbnail processor, exact source/derivative digests                                                  | Files, assets, quarantine, rights grants, media releases and upload activation                                                        | Derivative lineage, storage activation, scan/rights validation at publication, isolated workers, video/audio transcoding, captions and streaming                |
| Questionnaire   | SDK projectQuestionnaire consumes generated invitation form type, conditional visibility and draft answer projection | survey_versions, survey_questions, survey_branch_rules, survey_answers and invitation submission                                      | Brentwood screen composition, other form/admissions and assessment adapters, accessibility and field-level interaction tests                                    |
| Geography       | Structured address normalization and explicit Census public institutional-site geocoder                              | sites.address, geographic_areas, geographic_area_versions, geographic_relationships, site_geographic_assignments, geographic_profiles | Reviewed mapping of provider layers to canonical area codes, effective-dated membership, pinned source vintages and coordination with WS-09                     |
| Consent/privacy | Current-head, exact-scope display projection; no grant inference                                                     | consents, consent_scopes, existing enrollment consent commands, media_releases, channel preferences, suppression                      | General scoped consent issuance/revocation/read APIs, lawful processing policy, retention/legal hold, access and disclosure evidence, subject request workflows |
| Calendar        | UTC iCalendar occurrence snapshot exporter with stable IDs, escaped/folded text                                      | calendars, calendar_events, schedule_templates, class_sessions and conference events                                                  | Authorized download, subscriptions, provider connections, external identity/sequence and incremental synchronization; no competing calendar                     |

## Boundaries

- Discovery calls existing generated HTTP contracts through a principal-bound
  SDK client. It does not index, cache, merge unauthorized data or claim
  exhaustiveness for restricted/truncated/unavailable sources. People lookup
  retains directory prefix semantics. Other sources use bounded client
  filtering of authorized pages. Explicitly cancel and discard on identity
  or workspace change. No new global search endpoint is activated.
- Media accepts authorized, immutable, scan-cleared bytes, not arbitrary
  URLs/paths. FFmpeg runs without shell expansion, with pipe-only protocols,
  a timeout, pixel/allocation/output limits and one active job per processor.
  CI uses a controlled scanner receipt and a real FFmpeg image conversion.
  Provision FFmpeg with an approved version and OS-level resource isolation
  before using untrusted content in production. A derived file is not
  publication authorization.
- Survey presentation uses existing generated invitation types and projects
  only visible, valid draft answers. The existing SQL command remains the
  authoritative validation, consent and redemption boundary. Do not send
  hidden stale answers or build a parallel generic response store.
- Census adapter is US-only and explicitly limited to approved public
  institutional site addresses. It submits no actor or learner identifiers.
  Coordinates are interpolated address-range estimates, not postal
  verification or proof of occupancy. Preserve source benchmark/vintage and
  retrieval time; Current is a rolling dataset, not immutable source history.
  See https://geocoding.geo.census.gov/geocoder/Geocoding_Services_API.html .
  No real address submission or live provider activation in acceptance.
- Consent projection receives authorized current heads only, not arbitrary
  data from client. Exact scope, policy revision, effective time, decision
  and expiry determine display state; it never authorizes a business action.
  Retain purpose-bound and guardian authority, correction lineage, separate
  confidentiality and suppression rules.
- Calendar export serializes selected authorized occurrences only. It is a
  snapshot, not an invitation, subscription or sync engine. No participant
  lists, private location, meeting credentials or inferred recurring rules.
  Provider writeback must preserve canonical calendar events and require
  current scoped authorization and provider connection consent.

## Verification and sequencing

No new tables, forward migration allocations, primary database changes,
external credentials or generated HTTP operations in this slice. Existing
database-backed directory and survey invitation/response journeys are the
first functional consumers. The real image conversion, controlled geocoder,
consent and calendar unit tests run in the existing suite. Keep DATA-05 and
PLAT-06 deferred in the formal registry until actual server activation and
acceptance satisfy the existing registry requirements. Do not claim these
components have completed general data access, retention or provider sync
based on pure component tests.

## Follow-up integration candidate

Discovery now orders authorized results by exact, prefix and substring
relevance, with deterministic tie-breaking. This does not activate an index
or make a truncated source exhaustive. Consent projection rejects invalid
decision chronology. Calendar serialization rejects events whose endpoints
collapse into the same iCalendar second.

The portable calendar serializer now lives in the SDK, alongside
`exportClassCalendar`, which retrieves the existing authenticated Class
schedule, pins the credential and rejects denied, incomplete or excessive
pagination. Unscheduled sessions do not manufacture calendar events. The
result is a bounded `.ics` file payload, not an invitation or connected
calendar synchronization. Reference workflow tests cover authorized learner
export and denial of unrelated Class access; acceptance requires a green
canonical verification run. The registry's deferred provider and server
activation entries remain unchanged.

The SDK now prepares the generated survey submission request from the pinned
invitation, expected campaign/version and validated draft. It excludes hidden
answers, retains explicit response and receipt identities for retry, and
requires a confidential consent selection only for confidential surveys.
The existing WS-07 integration journey submits this prepared request and
independently checks response/answer persistence and replay. No alternate
response store or client-side authority is introduced.

The private image processor now has a storage-backed entry point using the
existing R2 transport and mandatory object-specific scanner. It bounds the
read, verifies actual byte count, MIME type and digest, and rejects redirects,
encoding changes or scan failure. The controlled storage test runs real
FFmpeg and checks that infected or altered bytes cannot produce a derivative.
This remains an internal processor: persistent derivative activation,
publication authority, isolated worker and video/streaming are still open.

## Geography database integrity candidate

Inspected the authored model and the PostgreSQL 18 catalog on isolated
`br-cool-salad-begljlym`, database `becomuna_v1`, without modifying
persistent tables. The existing assignment-to-version composite FK protects
same-area pins, but the declared positive interval invariant is not enforced
and no exclusion constraint prevents duplicate overlapping memberships.
The inspected database has no geographic assignments; this is catalog
evidence, not a claim that production has no conflicts.

An unallocated SQL candidate and disposable constraint scenario are under
`packages/database/schema/closure/`. Equivalent constraints were executed
on a transaction-local clone of the existing table on PostgreSQL 18 with
`btree_gist` 1.8: four valid assignments retained, three open intervals;
overlapping, empty and reversed intervals rejected. Adjacent intervals and
parallel classification in different areas or sites succeeded. The clone
was dropped at transaction end; foreign keys, actual source writes,
concurrent clients and HTTP/SDK authorization are not certified by this
probe. Preserve the nullable legacy version pin for unknown history; never
invent a historic boundary.

Coordinate model/compiler changes and the migration sequence with PR #47
and WS-09A PR #45. A Census rolling vintage is not an immutable boundary
release. The current area-kind enum also lacks census tracts. A reviewed
source namespace, explicit tract classification, address snapshot/evidence,
version pin, authorized assignment/replacement command and reporting
effective-date semantics are still required. No live geocoding or primary
migration was performed.

Calendar verification exposed a personal-context mismatch: the learner
schedule route accepts an authenticated personal actor without a workspace
selection. The SDK now permits this context while requiring an organization
when an operation or site is supplied. No server authority was widened.

## Indexed directory and derivative lineage candidates

On December 4, 2026, the dedicated PostgreSQL 18 database
`becomuna_test_shared_components` accepted the unallocated directory search
and derivative lineage candidates. The search uses PostgreSQL simple
full-text vectors with three GIN expression indexes, deterministic ranking and
the existing directory and resource-scope predicates. Restricted application
sessions returned exactly one operation, one site and one owned tag; excluded
a restricted site even when tagged, denied a foreign organization and an
unrelated actor, rejected excessive limits and returned no unmatched records.
This is bounded token search, not substring autocomplete, and is not yet a
generated HTTP/SDK operation. People, programs, Classes, tag-based resource
filtering, pagination and production-scale query plans remain outstanding.

Derivative lineage reuses the canonical assets and file upload clearance
records. A private RLS-enabled table pins source/derivative digests, processor,
dimensions and transformation profile. A trigger rejects mismatched owner,
operation, upload purpose, MIME type or clearance evidence and blocks mutation
of recorded lineage. The disposable scenario persisted one 128-by-64
thumbnail lineage, rejected cross-owner, uncleared and wrong-digest
candidates, denied mutation, and confirmed raw application/runtime privileges
are absent. Clearance rows are synthetic fixtures, not real scanner/provider
evidence. This records derivation only, never publication or inherited rights.
No worker, storage write, processing queue, retirement/retention policy or
delivery authorization is established by the candidate. Source mutation
policy and concurrent processing claims need further acceptance.

Both SQL candidates remain outside numbered migrations and the compiled
model until the serial integration owner reconciles PR #47 and #45.
No primary database or main branch write was made.
