# 02 Distribution and curriculum — V0.4.3

43 tables. Generated from the canonical JSON; proposed constraints, not deployed. Cross-domain targets are in the other dictionaries.

## `programs`

Educational purpose and structure

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `publisher_id` | uuid | no | organizations.id |
| `title` | text | no |  |
| `status` | text | no |  draft, active, retired |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `programs_status_allowed` (check): {"expression": "status IN ('draft', 'active', 'retired')"}

**Verbs:** author, publish, retire

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** publisher_id

## `program_versions`

Released program definition

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `program_id` | uuid | no | programs.id |
| `revision` | integer | no |  |
| `description` | text | no |  |
| `configuration` | jsonb | no |  |
| `state` | text | no |  draft, published, retired |
| `published_at` | timestamptz | yes |  |

**Unique keys:** program_id, revision

**Business constraints:** revision >= 1. Trigger: after first publication, freeze definition payload and parent/version identity; allow authorized retirement only; no return to draft.

**Structured constraint candidates:**

- `program_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** author, release, retire

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** program_id

## `offerings`

Distributable package, including free products

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `program_id` | uuid | no | programs.id |
| `title` | text | no |  |
| `status` | text | no |  draft, available, withdrawn |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `offerings_status_allowed` (check): {"expression": "status IN ('draft', 'available', 'withdrawn')"}

**Verbs:** package, release, withdraw

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** program_id

## `offering_versions`

Pinned package release

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `offering_id` | uuid | no | offerings.id |
| `program_version_id` | uuid | no | program_versions.id |
| `revision` | integer | no |  |
| `configuration` | jsonb | no |  |
| `state` | text | no |  draft, published, retired |
| `published_at` | timestamptz | yes |  |

**Unique keys:** offering_id, revision

**Business constraints:** revision >= 1. Trigger: after first publication, freeze definition payload and parent/version identity; allow authorized retirement only; no return to draft.

**Structured constraint candidates:**

- `offering_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** author, release, retire

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** offering_id, program_version_id

## `courses`

Reusable curriculum identity

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `publisher_id` | uuid | no | organizations.id |
| `title` | text | no |  |
| `code` | text | yes |  |

**Unique keys:** publisher_id, code

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** publisher_id

## `course_versions`

Published instructional definition

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `course_id` | uuid | no | courses.id |
| `revision` | integer | no |  |
| `title` | text | no |  |
| `state` | text | no |  draft, published, retired |
| `published_at` | timestamptz | yes |  |

**Unique keys:** course_id, revision

**Business constraints:** revision >= 1. Trigger: after first publication, freeze definition payload and parent/version identity; allow authorized retirement only; no return to draft.

**Structured constraint candidates:**

- `course_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** author, release, retire

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** course_id

## `course_units`

Ordered unit

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `course_version_id` | uuid | no | course_versions.id |
| `title` | text | no |  |
| `position` | integer | no |  |

**Unique keys:** course_version_id, position

**Business constraints:** position >= 1.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** course_version_id

## `lessons`

Ordered lesson

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `unit_id` | uuid | no | course_units.id |
| `title` | text | no |  |
| `position` | integer | no |  |

**Unique keys:** unit_id, position

**Business constraints:** position >= 1.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** unit_id

## `activities`

Learning task definition

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `lesson_id` | uuid | no | lessons.id |
| `title` | text | no |  |
| `kind` | text | no |  reading, video, exercise, discussion, project, practice, other |
| `position` | integer | no |  |
| `configuration` | jsonb | no |  |

**Unique keys:** lesson_id, position

**Business constraints:** position >= 1.

**Structured constraint candidates:**

- `activities_kind_allowed` (check): {"expression": "kind IN ('reading', 'video', 'exercise', 'discussion', 'project', 'practice', 'other')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** lesson_id

## `offering_courses`

Course releases included in package

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `offering_version_id` | uuid | no | offering_versions.id |
| `course_version_id` | uuid | no | course_versions.id |
| `required` | boolean | no |  |
| `position` | integer | no |  |

**Unique keys:** offering_version_id, course_version_id

**Business constraints:** position >= 1.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** offering_version_id, course_version_id

## `assets`

Managed binary object and ownership

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `storage_key` | text | no |  |
| `mime_type` | text | no |  |
| `digest` | text | no |  |
| `rights_state` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** owner_id

## `activity_assets`

Resources attached to activity

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `activity_id` | uuid | no | activities.id |
| `asset_id` | uuid | no | assets.id |
| `position` | integer | no |  |

**Unique keys:** See business constraints.

**Business constraints:** position >= 1.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** activity_id, asset_id

## `competencies`

Stable learning objective

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `code` | text | no |  |
| `title` | text | no |  |

**Unique keys:** owner_id, code

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** owner_id

## `competency_versions`

Published objective criteria

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `competency_id` | uuid | no | competencies.id |
| `revision` | integer | no |  |
| `criteria` | jsonb | no |  |
| `state` | text | no |  draft, published, retired |

**Unique keys:** competency_id, revision

**Business constraints:** revision >= 1. Trigger: after first publication, freeze definition payload and parent/version identity; allow authorized retirement only; no return to draft.

**Structured constraint candidates:**

- `competency_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** author, release, retire

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** competency_id

## `activity_competencies`

Objective alignment

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `activity_id` | uuid | no | activities.id |
| `competency_version_id` | uuid | no | competency_versions.id |

**Unique keys:** activity_id, competency_version_id

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** activity_id, competency_version_id

## `content_licenses`

Explicit curriculum use rights

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `course_version_id` | uuid | no | course_versions.id |
| `licensee_id` | uuid | no | organizations.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |
| `terms` | jsonb | no |  |
| `status` | text | no |  pending, active, expired, revoked |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null. Concurrent distinct contracts/rights may stack. Authorization evaluates effective scope and terms per agreement; no global pair-level exclusion. Duplicate contract imports require external idempotency when applicable.

**Structured constraint candidates:**

- `content_licenses_status_allowed` (check): {"expression": "status IN ('pending', 'active', 'expired', 'revoked')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** course_version_id, licensee_id

## `course_adoptions`

Institutional approved curriculum adoption

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operation_id` | uuid | no | operations.id |
| `course_version_id` | uuid | no | course_versions.id |
| `license_id` | uuid | yes | content_licenses.id |
| `approved_by` | uuid | no | persons.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null. Same business key cannot have overlapping effective periods; different roles, courses or persons may coexist.

**Structured constraint candidates:**

- `course_adoptions_same_key_no_overlap` (exclusion): {"method": "gist", "elements": [{"expression": "operation_id", "operator": "="}, {"expression": "course_version_id", "operator": "="}, {"expression": "tstzrange(valid_from, valid_to, '[)')", "operator": "&&"}], "predicate": null, "requires_extension": "btree_gist"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** operation_id, course_version_id, license_id, approved_by

## `instructional_presentations`

Reusable presenter-produced lesson option

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `lesson_id` | uuid | no | lessons.id |
| `presenter_id` | uuid | no | persons.id |
| `asset_id` | uuid | no | assets.id |
| `status` | text | no |  draft, published, retired |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `instructional_presentations_status_allowed` (check): {"expression": "status IN ('draft', 'published', 'retired')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** lesson_id, presenter_id, asset_id

## `presentation_approvals`

Eligible presentation within adoption

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `adoption_id` | uuid | no | course_adoptions.id |
| `presentation_id` | uuid | no | instructional_presentations.id |
| `approved_by` | uuid | no | persons.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null. Same business key cannot have overlapping effective periods; different roles, courses or persons may coexist.

**Structured constraint candidates:**

- `presentation_approvals_same_key_no_overlap` (exclusion): {"method": "gist", "elements": [{"expression": "adoption_id", "operator": "="}, {"expression": "presentation_id", "operator": "="}, {"expression": "tstzrange(valid_from, valid_to, '[)')", "operator": "&&"}], "predicate": null, "requires_extension": "btree_gist"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** adoption_id, presentation_id, approved_by

## `distribution_agreements`

Right to deploy package

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `offering_version_id` | uuid | no | offering_versions.id |
| `distributor_id` | uuid | no | organizations.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |
| `terms` | jsonb | no |  |
| `state` | text | no |  draft, active, expired, terminated |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null. Concurrent distinct contracts/rights may stack. Authorization evaluates effective scope and terms per agreement; no global pair-level exclusion. Duplicate contract imports require external idempotency when applicable.

**Structured constraint candidates:**

- `distribution_agreements_state_allowed` (check): {"expression": "state IN ('draft', 'active', 'expired', 'terminated')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** offering_version_id, distributor_id

## `deployments`

Operational realization of offering

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operation_id` | uuid | no | operations.id |
| `offering_version_id` | uuid | no | offering_versions.id |
| `name` | text | no |  |
| `state` | text | no |  planned, active, completed, cancelled |
| `starts_at` | timestamptz | yes |  |
| `ends_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** ends_at > starts_at when both non-null.

**Structured constraint candidates:**

- `deployments_state_allowed` (check): {"expression": "state IN ('planned', 'active', 'completed', 'cancelled')"}

**Verbs:** configure, open registration, conclude

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** operation_id, offering_version_id

## `deployment_sites`

Delivery site assignment

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `deployment_id` | uuid | no | deployments.id |
| `site_id` | uuid | no | sites.id |

**Unique keys:** deployment_id, site_id

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** deployment_id, site_id

## `instructional_tracks`

Coherent presenter-produced pathway for a course

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `course_id` | uuid | no | courses.id |
| `presenter_id` | uuid | no | persons.id |
| `producer_id` | uuid | no | organizations.id |
| `title` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Presenter is distinct from responsible teacher; verify production rights.

**Verbs:** author, retire

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** course_id, presenter_id, producer_id

## `instructional_track_versions`

Approved release of a coherent instructional pathway

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `track_id` | uuid | no | instructional_tracks.id |
| `course_version_id` | uuid | no | course_versions.id |
| `revision` | integer | no |  |
| `state` | text | no |  draft, in_review, published, retired |
| `approved_by` | uuid | yes | persons.id |
| `published_at` | timestamptz | yes |  |

**Unique keys:** track_id, revision

**Business constraints:** revision >= 1; pinned course version belongs to track course. Publication requires review and complete approved lesson coverage.

**Structured constraint candidates:**

- `instructional_track_versions_state_allowed` (check): {"expression": "state IN ('draft', 'in_review', 'published', 'retired')"}

**Verbs:** submit, approve, publish, retire

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** track_id, course_version_id, approved_by

## `instructional_track_presentations`

Lesson presentation included in a pathway release

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `track_version_id` | uuid | no | instructional_track_versions.id |
| `presentation_id` | uuid | no | instructional_presentations.id |
| `lesson_id` | uuid | no | lessons.id |

**Unique keys:** track_version_id, lesson_id

**Business constraints:** Presentation belongs to lesson and pinned course version; presenter/rights approval verified. Pinned presentations must be immutable after publication or use new presentation identity for corrected release.

**Verbs:** include, review

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** track_version_id, presentation_id, lesson_id

## `track_adoptions`

Authorized local use of a published instructional track

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `track_version_id` | uuid | no | instructional_track_versions.id |
| `course_adoption_id` | uuid | no | course_adoptions.id |
| `approved_by` | uuid | no | persons.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** Periods are half-open; nonoverlap per track/adoption; rights and pinned course match.

**Verbs:** adopt, withdraw

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** track_version_id, course_adoption_id, approved_by

## `curriculum_packs`

Reusable bundle of courses/resources

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `code` | text | no |  |
| `title` | text | no |  |

**Unique keys:** owner_id, code

**Business constraints:** See cross-domain invariants.

**Verbs:** author, retire

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** owner_id

## `curriculum_pack_versions`

Published curriculum bundle

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `pack_id` | uuid | no | curriculum_packs.id |
| `revision` | integer | no |  |
| `state` | text | no |  draft, in_review, published, retired |
| `approved_by` | uuid | yes | persons.id |

**Unique keys:** pack_id, revision

**Business constraints:** revision >= 1; publication requires rights review.

**Structured constraint candidates:**

- `curriculum_pack_versions_state_allowed` (check): {"expression": "state IN ('draft', 'in_review', 'published', 'retired')"}

**Verbs:** publish, retire

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** pack_id, approved_by

## `curriculum_pack_courses`

Pinned course in a curriculum bundle

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `pack_version_id` | uuid | no | curriculum_pack_versions.id |
| `course_version_id` | uuid | no | course_versions.id |
| `position` | integer | no |  |

**Unique keys:** pack_version_id, course_version_id; pack_version_id, position

**Business constraints:** position >= 1.

**Verbs:** include

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** pack_version_id, course_version_id

## `curriculum_pack_adoptions`

Institutional adoption of a published bundle

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `pack_version_id` | uuid | no | curriculum_pack_versions.id |
| `operation_id` | uuid | no | operations.id |
| `academic_year_id` | uuid | yes | academic_years.id |
| `approved_by` | uuid | no | persons.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** Verify component rights; optional academic year belongs to operation; each delivered course still pins course adoption.

**Verbs:** adopt, withdraw

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** pack_version_id, operation_id, academic_year_id, approved_by

## `curriculum_supplements`

Scoped instructional additions without altering published curriculum

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `class_id` | uuid | yes | classes.id |
| `operation_id` | uuid | no | operations.id |
| `course_version_id` | uuid | no | course_versions.id |
| `lesson_id` | uuid | yes | lessons.id |
| `author_id` | uuid | no | persons.id |
| `title` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Class if supplied belongs to operation and adopts course; lesson belongs to version.

**Verbs:** author, retire

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** class_id, operation_id, course_version_id, lesson_id, author_id

## `curriculum_supplement_revisions`

Approved revision of local supplement

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `supplement_id` | uuid | no | curriculum_supplements.id |
| `revision` | integer | no |  |
| `content` | jsonb | no |  |
| `state` | text | no |  draft, in_review, published, retired |
| `approved_by` | uuid | yes | persons.id |

**Unique keys:** supplement_id, revision

**Business constraints:** revision >= 1; freeze approved content and rights.

**Structured constraint candidates:**

- `curriculum_supplement_revisions_state_allowed` (check): {"expression": "state IN ('draft', 'in_review', 'published', 'retired')"}

**Verbs:** review, publish

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** supplement_id, approved_by

## `academic_frameworks`

Named standards or competency framework

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `code` | text | no |  |
| `title` | text | no |  |

**Unique keys:** owner_id, code

**Business constraints:** See cross-domain invariants.

**Verbs:** author, retire

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** owner_id

## `academic_framework_versions`

Published standards release

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `framework_id` | uuid | no | academic_frameworks.id |
| `revision` | integer | no |  |
| `state` | text | no |  draft, published, retired |

**Unique keys:** framework_id, revision

**Business constraints:** revision >= 1.

**Structured constraint candidates:**

- `academic_framework_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** publish, retire

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** framework_id

## `framework_competencies`

Competency in a framework release

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `framework_version_id` | uuid | no | academic_framework_versions.id |
| `competency_version_id` | uuid | no | competency_versions.id |

**Unique keys:** framework_version_id, competency_version_id

**Business constraints:** See cross-domain invariants.

**Verbs:** align

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** framework_version_id, competency_version_id

## `competency_prerequisites`

Prerequisite competency within a defined release

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `competency_version_id` | uuid | no | competency_versions.id |
| `required_version_id` | uuid | no | competency_versions.id |

**Unique keys:** competency_version_id, required_version_id

**Business constraints:** No self-reference or cycles; published dependency graph frozen.

**Verbs:** define

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** competency_version_id, required_version_id

## `learning_requirements`

Prerequisite or refresher rule for an offering/course

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `offering_version_id` | uuid | no | offering_versions.id |
| `course_version_id` | uuid | yes | course_versions.id |
| `competency_version_id` | uuid | yes | competency_versions.id |
| `required_course_version_id` | uuid | yes | course_versions.id |
| `refresh_after_days` | integer | yes |  |
| `rule` | jsonb | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Exactly one required competency or required course; refresh days positive; required course not self; dependency acyclic.

**Verbs:** define, publish

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** offering_version_id, course_version_id, competency_version_id, required_course_version_id

## `asset_rights_grants`

Explicit authorization for distribution and use of a content asset

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `asset_id` | uuid | no | assets.id |
| `grantee_id` | uuid | no | organizations.id |
| `purpose` | text | no |  instruction, website, marketing, distribution |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |
| `evidence_id` | uuid | yes | document_versions.id |

**Unique keys:** See business constraints.

**Business constraints:** Rights independent of asset identity; scoped purpose and expiry; publication must verify applicable rights.

**Structured constraint candidates:**

- `asset_rights_grants_purpose_allowed` (check): {"expression": "purpose IN ('instruction', 'website', 'marketing', 'distribution')"}

**Verbs:** grant, withdraw

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** asset_id, grantee_id, evidence_id

## `curriculum_imports`

Rights-aware curriculum interchange/import job

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `source_asset_id` | uuid | no | assets.id |
| `format` | text | no |  |
| `source_system` | text | no |  |
| `digest` | text | no |  |
| `state` | text | no |  pending, validated, imported, rejected |
| `report` | jsonb | no |  |

**Unique keys:** owner_id, source_system, digest

**Business constraints:** Import is not publication or rights grant; stable source/digest for idempotency.

**Structured constraint candidates:**

- `curriculum_imports_state_allowed` (check): {"expression": "state IN ('pending', 'validated', 'imported', 'rejected')"}

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** owner_id, source_asset_id

## `curriculum_external_refs`

External course/version/lesson/activity identifiers with typed endpoints

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `import_id` | uuid | no | curriculum_imports.id |
| `external_key` | text | no |  |
| `course_version_id` | uuid | yes | course_versions.id |
| `lesson_id` | uuid | yes | lessons.id |
| `activity_id` | uuid | yes | activities.id |

**Unique keys:** import_id, external_key

**Business constraints:** Exactly one typed target; verify target publisher and import owner authority.

**Structured constraint candidates:**

- `curriculum_external_refs_one_target` (check): {"expression": "num_nonnulls(course_version_id, lesson_id, activity_id) = 1"}

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** import_id, course_version_id, lesson_id, activity_id

## `content_manifests`

Frozen content/rights manifest for a released definition

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `course_version_id` | uuid | yes | course_versions.id |
| `track_version_id` | uuid | yes | instructional_track_versions.id |
| `offering_version_id` | uuid | yes | offering_versions.id |
| `digest` | text | no |  |
| `approved_by` | uuid | no | persons.id |
| `published_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Exactly one release owner; hash covers ordered entries; publication pins immutable manifest.

**Structured constraint candidates:**

- `content_manifests_one_owner` (check): {"expression": "num_nonnulls(course_version_id, track_version_id, offering_version_id) = 1"}

**Verbs:** See business transactions and verification plan

**History:** Immutable release

**Security:** Scoped authority; deny by default

**Index candidates:** course_version_id, track_version_id, offering_version_id, approved_by

## `content_manifest_items`

Pinned asset and rights evidence

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `manifest_id` | uuid | no | content_manifests.id |
| `asset_id` | uuid | no | assets.id |
| `rights_grant_id` | uuid | no | asset_rights_grants.id |
| `digest` | text | no |  |
| `usage_kind` | text | no |  |

**Unique keys:** manifest_id, asset_id, usage_kind

**Business constraints:** Asset bytes immutable by digest; rights grant matches asset and authorized use.

**Verbs:** See business transactions and verification plan

**History:** Immutable release item

**Security:** Scoped authority; deny by default

**Index candidates:** manifest_id, asset_id, rights_grant_id

## `content_withdrawals`

Effective rights or safety withdrawal independent of historical release

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `manifest_id` | uuid | no | content_manifests.id |
| `item_id` | uuid | yes | content_manifest_items.id |
| `actor_id` | uuid | no | persons.id |
| `effective_at` | timestamptz | no |  |
| `access_until` | timestamptz | yes |  |
| `reason` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Default deny new delivery at effective time; explicitly permitted historic access only; do not mutate published content.

**Verbs:** See business transactions and verification plan

**History:** Immutable withdrawal decision

**Security:** Scoped authority; deny by default

**Index candidates:** manifest_id, item_id, actor_id

