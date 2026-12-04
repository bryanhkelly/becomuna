# Shared discovery and questionnaire contracts

Foundation specification, not an application or provider implementation.
This supplements 04-SHARED-COMPONENT-FOUNDATIONS.md. Existing database
search candidates and renderer-neutral questionnaire projection are
reference mechanisms. No new HTTP operations, SDK endpoint activation,
Brentwood package change, or application screen wiring is introduced.

## Discovery

### Reuse the canonical identities

The existing indexed candidate covers person, operation, site, program,
Class and tag. It deliberately requires organization directory authority
before evaluating kind-specific predicates. It is an organization
directory search, not yet a universal personal workspace search.
Person results require visible role assignments; program and Class
results preserve their separate catalog and participation/teaching
authority. Preserve the source identity and type; an entity_ref ID,
person ID and underlying business object ID are not interchangeable.

Future discoverable kinds may include organizations, networks, offerings,
initiatives and other approved resource types. Each needs its own
authoritative source, display-field allowlist and domain visibility
contract before indexing. Do not index confidential notes, individual
health/disciplinary records, anonymous survey identity, credentials,
secret URLs or restricted assessment content. A search result cannot
grant resource access or a business command permission. Cross-workspace
aggregation and private personal search require separate principal
and context contracts, not relaxed directory predicates.

### Search profile

Proposed initial profile identity: directory-token-v1. Use PostgreSQL
simple token AND matching, exact title boost, integer score and a
deterministic stable order of descending score, ascending kind and
ascending UUID. Preserve case-insensitive comparison. Query normalization
must be versioned and applied identically when validating requests and
building cursors. Existing SDK NFKC and SQL token matching are distinct
reference paths; review normalization equivalence before activation.
Do not conflate title-token search with prefix autocomplete, infix,
fuzzy, translated, semantic or phonetic search. These are possible
future profiles, not implicit features.

Proposed input envelope: query text (2–80 normalized characters),
explicit principal and workspace scope, nonempty allowed kind set,
optional owned tag filters, bounded limit (1–100), profile revision
and optional continuation. Sort and deduplicate set-valued filters
in canonical form; reject unsupported kinds, control characters,
unbounded expressions and invalid filter values. Parameterized database
search only; user text is never a SQL or tsquery expression. Empty
or punctuation-only token query returns explicit no matches or
validation error according to the pinned profile, not an unfiltered
directory. Do not return exact counts or autocomplete candidates
derived from denied records.

Result envelope: ordered authorized references (kind, stable ID,
title, score), source completeness (complete/truncated/restricted/
unavailable where relevant), next continuation or null, profile
revision and optional safe diagnostic category. Do not return private
domain payloads or unauthorized facet counts. Do not claim exhaustive
global results when a source is inaccessible or incompletely evaluated.

### Tag classification

Reuse tags and entity_tags, where entity_tags.entity_id references
entity_refs.id. Tags belong to an organization. A filter never grants
authority to the tagged entity. Validate every requested tag's
ownership and visibility independently, then intersect its assignments
with the already-authorized result set. Proposed initial semantics:
all requested tags must match (AND). An explicitly named any-of mode
may be a future profile; do not change meaning silently. Duplicate tags
are normalized, an empty filter means no tag constraint, and a missing
or inaccessible supplied tag never broadens the result set.

For operations, sites, programs and Classes, require the corresponding
canonical entity_ref and active authorized assignment. Persons and
tags are not currently direct entity_ref kinds: do not infer person
tags from a role's organization, operation or Class, and do not match
a tag record merely because its label matches. A tag-filtered search
may support only taggable kinds, with unsupported kinds explicitly
rejected or marked unsupported according to the reviewed profile.
Cross-owner tag visibility and assignment validity remain subject to
canonical tagging policy. Historical reporting uses assignment history,
not a current-search filter.

### Continuation and context

The internal keyset tuple is (score, kind, UUID). The portable consumer
continuation must be opaque and integrity-protected, carrying profile
revision, canonical query/filter digest, principal and selected scope,
page direction and last tuple. Bind it to the current search context
and a bounded validity window; do not embed session tokens, private
titles or unneeded personal data. Reject tampered, stale, cross-query,
cross-scope, cross-principal and cross-profile continuations. Reevaluate
current authorization on every page; a valid continuation is not a
grant. Do not reuse a cached page after identity, role or scope changes.

Stable ordering is not a database snapshot. If text or permissions
change between reads, duplicates or omissions are possible; consumer
must deduplicate by kind + stable ID and reset when query/context
changes. Do not advertise exact totals, snapshot isolation or immutable
result membership unless separately designed. Truncation must be
visible to the consumer; a page with 100 authorized hits is not proof
there are exactly 100. Profile changes invalidate old cursors.

### Scale and acceptance

Use the existing GIN expression indexes as the initial derived index
mechanism; no separate operational search store. Validate with
representative synthetic distributions, including many organizations,
dense tags, repeated titles and sparse authorized matches. Measure
database plan, filtered candidate count, latency percentiles, memory
and timeout behavior with actual authorization predicates. Compare
indexed and bounded reference results on the same controlled data.
No invented latency SLA: establish a benchmark baseline and approve
budgets before production release. Reindexing must not widen visibility.

Independent cases: exact-title priority, ties ordered by kind/UUID,
page-boundary completeness on unchanged data, cross-tenant denial,
hidden tagged entity excluded, mixed allowed/denied kinds, invalid
kind, malformed and inaccessible tag, multi-tag intersection, unknown
query, tampered/context-mismatched cursor, permission revoked between
pages, Unicode normalization equivalence, representative scale plans.
Six-kind authorization/keyset cases were executed against the earlier
dedicated PostgreSQL database. New filter, cursor, personal-context
and scale cases are specifications, not executed evidence.

## Questionnaire and form presentation

### Canonical definitions and portable projection

The renderer-neutral QuestionnaireDefinition now exports stable
question IDs, keys, positions, prompt, kind, required flag, typed
configuration, immutable version identity and branches. Existing
survey definitions/versions/questions/branches/answers remain canonical
for surveys. Admissions, assessments and other record types retain
their own definition and response authority. A domain adapter may
supply a projection later; it must not move their records into a
generic survey table or expose grading keys.

Versioned field constraints: text (bounded length, required nonblank),
number (finite, min/max), rating (finite approved scale), boolean
(explicit true/false), single_choice (one stable option value),
multiple_choice (unique allowed values). Choice display labels and
stored values should be separately defined for future versions;
the existing survey model uses option strings as values. Do not
relabel or recode historic values in-place. Additional kinds (date,
time, address, file, repeating groups, consent acknowledgement)
require reviewed type and constraint contracts; existing Brentwood
primitives do not themselves establish new persisted question kinds.

Validate definitions before rendering: nonempty version and identifiers,
unique question IDs, stable keys and positions, supported kinds,
nonempty prompt, bounded options, valid ranges, unique branch IDs,
valid earlier-source/later-target references and predicate compatibility
with the source type. Existing OR visibility semantics and accepted
visible answers remain canonical. No dynamic executable expressions.
Hidden and invalid values do not participate in downstream branching.
A visible, required unanswered field differs from false or zero.
The generic projection should distinguish an empty but valid optional
form from a domain's nonempty-response submission requirement;
the current survey-oriented complete flag requires at least one answer.
Review this distinction without changing existing survey semantics.

Draft identity: definition version, controlled draft values, field
touch/validation state, and local edit context. A version mismatch
requires explicit reset or reviewed migration, not silent carryover.
Drafts are not official submitted answers. Keep raw editable numeric
text separate from parsed finite numeric values; locale parsing and
formatting must be explicit. A field error is different from a domain
eligibility or server submission error. Hidden values must not be
sent, logged or scored; owner policy determines whether transient
local drafts are discarded or temporarily retained. Never reveal
unauthorized hidden fields merely because a UI branch is false;
presentation visibility is not data authorization.

### Brentwood reuse assessment

Reviewed Brentwood main at
61f3d0ca0718d7c79c1ae2484d4ed0873fd008f3.
Existing exported presentation building blocks are sufficient for the
initial six question kinds:

- Field, Input, Textarea and Label for text and numeric fields.
- Radio and Checkbox with semantic fieldset/legend for small option
  sets and explicit yes/no selection; Switch is a binary setting,
  not an unanswered/true/false question.
- Select, Combobox and Multiselect for longer choice sets; owner
  supplies authorized option values and labels.
- FormSection for semantic groups, RepeatingFields for future reviewed
  repeating definitions, and FormErrorSummary for focusable error links.
- AddressFields for a future domain-specific address projection;
  it does not confer geocoding or persisted address validation.
- WorkspaceSearchDialog for authorized grouped search results;
  caller owns current context, query, results, navigation and reset.

No generic questionnaire renderer is exported in the reviewed
Brentwood index. Propose a standalone presentation composition
(working name QuestionnaireFields), not a new parallel set of input
primitives. It belongs in Brentwood and must not import the Becomuna
API, generated SDK or domain schemas. Consumer maps its already
authorized projection into a small structural presentation contract.

Presentation input: stable form/field IDs, ordered visible field
descriptors, labels and help, required/read-only/disabled states,
controlled values, explicit errors, localized option labels and
numeric format context. Output: user edit/blur/clear events keyed
by field ID. It must not submit network requests, calculate grades,
authorize access, store drafts, determine eligibility or choose
domain transitions. The owner supplies submit behavior and
authoritative errors. Conditional logic belongs to the projection
engine; presentation receives only fields allowed to be presented.
A stable DOM ID per visible field must support label association,
help/error descriptions and FormErrorSummary focus. Multiple forms
on one page must have distinct instance prefixes.

For grouped radio/checkbox questions, use fieldset and legend,
associate help/error once at group level, expose required and invalid
state, and link errors to a focusable control in the group. Do not
pretend a single Field wrapper labels every radio. For boolean
questions, no preselected false. For numeric drafts, preserve
incomplete input (minus sign, decimal point) locally while providing
an explicit parsed or invalid state; do not coerce blank to zero.
Rating may use bounded discrete options only where scale semantics
permit; otherwise a numeric entry with explicit limits. For required
multiselect, selection rather than search text determines validity.

### Story and interaction acceptance

Standalone synthetic stories: all six kinds, optional-empty form,
required validation and error summary, false and zero, conditional
show/hide, multi-choice branching, duplicate/invalid definition
failure at owner projection, disabled and read-only, localized
numeric draft and long translated labels, version reset, no results
and long option lists, two independent form instances.

Keyboard and accessibility checks: complete tab order, radio/checkbox
selection, combobox/multiselect navigation, error summary focus,
visible focus, programmatic label/description/error association,
required state, accessible status updates, disabled controls
unchanged, 320 px narrow layout, high contrast and zoom. Ensure
disappearing focused field transfers focus safely to a logical
visible control. Test selected values surviving ordinary rerender
but not unauthorized context changes. No real learner data,
assessment answer keys or confidential identities in stories.

These are reviewable foundation specifications, not new React
components, screenshots, Storybook runs or downstream workflows.
The existing field primitives were inspected, not reverified in
this slice. The standalone composition and its stories may be
implemented in the subsequent component implementation pass.

## Boundary and decisions

The directory-token-v1 profile name, AND-tag semantics, cursor
envelope, proposed form presentation name and optional-empty
distinction are proposed defaults for review. No new provider,
search endpoint, Brentwood change, domain adapter, migration
allocation or application wiring is performed. The existing
foundation tests, candidate SQL and canonical CI remain separate
evidence from these design contracts.
