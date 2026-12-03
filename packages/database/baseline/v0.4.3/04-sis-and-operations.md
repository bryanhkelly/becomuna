# 04 SIS and operations — V0.4.3

57 tables. Generated from the canonical JSON; proposed constraints, not deployed. Cross-domain targets are in the other dictionaries.

## `academic_years`

Formal academic period

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operation_id` | uuid | no | operations.id |
| `name` | text | no |  |
| `starts_on` | date | no |  |
| `ends_on` | date | no |  |

**Unique keys:** See business constraints.

**Business constraints:** ends_on >= starts_on.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** operation_id

## `academic_terms`

Subperiod of academic year

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `year_id` | uuid | no | academic_years.id |
| `name` | text | no |  |
| `starts_on` | date | no |  |
| `ends_on` | date | no |  |

**Unique keys:** See business constraints.

**Business constraints:** ends_on >= starts_on.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** year_id

## `academic_student_records`

Institution-specific student record

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `institution_id` | uuid | no | organizations.id |
| `student_number` | text | no |  |
| `status` | text | no |  active, inactive, graduated, withdrawn |

**Unique keys:** institution_id, student_number

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `academic_student_records_status_allowed` (check): {"expression": "status IN ('active', 'inactive', 'graduated', 'withdrawn')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** person_id, institution_id

## `academic_placements`

Grade-level placement

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `student_record_id` | uuid | no | academic_student_records.id |
| `enrollment_id` | uuid | no | enrollments.id |
| `year_id` | uuid | no | academic_years.id |
| `grade_level` | text | no |  |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** student_record_id, enrollment_id, year_id

## `official_academic_grades`

Authorized adoption of common class grade

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `student_record_id` | uuid | no | academic_student_records.id |
| `outcome_id` | uuid | no | class_outcomes.id |
| `term_id` | uuid | yes | academic_terms.id |
| `issuer_id` | uuid | no | organizations.id |
| `actor_id` | uuid | no | persons.id |
| `result` | jsonb | no |  |
| `finalized_at` | timestamptz | no |  |
| `supersedes_id` | uuid | yes | official_academic_grades.id |
| `class_enrollment_id` | uuid | no | class_enrollments.id |
| `is_current` | boolean | no |  default true |
| `grading_period_id` | uuid | yes | grading_periods.id |

**Unique keys:** supersedes_id; student_record_id, class_enrollment_id, id

**Business constraints:** Only grade outcome may be adopted; issuer and person must match authorized academic context. Partial UNIQUE(student_record_id,class_enrollment_id) WHERE is_current; unique root on same key WHERE supersedes_id IS NULL. Correction transaction locks head, keeps business key and issuer consistent, and references grade outcome from same Class enrollment. Term must belong to academic context. Atomic correction locks the head, changes only its current flag and inserts a successor with the same business key; reject cycles and changes to immutable evidence. Partial uniqueness alone guarantees at most one, not existence of a current head; transaction/deferred verification required. Named transactional guard official_academic_grades_context: grade kind, same person, authorized issuer, compatible term and operation; historic official record pins outcome even after corrected LMS grade. Final official course grade remains one chain per Class enrollment. grading_period_id identifies applicable final reporting period, not independent interim grades; interim issued report cards use frozen period-grade snapshots derived from released evaluation evidence.

**Structured constraint candidates:**

- `official_academic_grades_one_root` (partial_unique): {"columns": ["student_record_id", "class_enrollment_id"], "predicate": "supersedes_id IS NULL"}
- `official_academic_grades_one_current` (partial_unique): {"columns": ["student_record_id", "class_enrollment_id"], "predicate": "is_current"}
- `official_academic_grades_not_self_superseding` (check): {"expression": "supersedes_id IS NULL OR supersedes_id <> id"}
- `official_academic_grades_predecessor_same_key` (foreign_key): {"columns": ["student_record_id", "class_enrollment_id", "supersedes_id"], "target_table": "official_academic_grades", "target_columns": ["student_record_id", "class_enrollment_id", "id"]}
- `official_academic_grades_outcome_same_class` (foreign_key): {"columns": ["class_enrollment_id", "outcome_id"], "target_table": "class_outcomes", "target_columns": ["class_enrollment_id", "id"]}

**Verbs:** adopt, finalize, amend

**History:** Immutable decision payload; atomic current-head replacement; retained predecessor lineage.

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** student_record_id, outcome_id, term_id, issuer_id, actor_id, supersedes_id

## `credit_awards`

Formal academic credit decision

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `student_record_id` | uuid | no | academic_student_records.id |
| `grade_id` | uuid | yes | official_academic_grades.id |
| `issuer_id` | uuid | no | organizations.id |
| `credits` | numeric(18,6) | no |  |
| `subject` | text | no |  |
| `awarded_at` | timestamptz | no |  |
| `recognition_id` | uuid | yes | academic_recognition_decisions.id |

**Unique keys:** See business constraints.

**Business constraints:** credits >= 0. Award must cite one official grade or approved recognition decision, same student and authorized issuer; preserve formal credit independent of Class score.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** student_record_id, grade_id, issuer_id

## `academic_record_issuances`

Immutable transcript/report card/diploma

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `student_record_id` | uuid | no | academic_student_records.id |
| `issuer_id` | uuid | no | organizations.id |
| `kind` | text | no |  transcript, report_card, diploma |
| `snapshot` | jsonb | no |  |
| `issued_at` | timestamptz | no |  |
| `supersedes_id` | uuid | yes | academic_record_issuances.id |
| `gpa_policy_id` | uuid | yes | academic_gpa_policies.id |
| `grading_period_id` | uuid | yes | grading_periods.id |

**Unique keys:** supersedes_id

**Business constraints:** kind in transcript, report_card, diploma; immutable snapshot. Multiple valid issued snapshots may exist for distinct reporting requests; no global is_current. Correction references same student, issuer and kind, preserves old snapshot and records revocation/withdrawal as applicable.

**Structured constraint candidates:**

- `academic_record_issuances_kind_allowed` (check): {"expression": "kind IN ('transcript', 'report_card', 'diploma')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** student_record_id, issuer_id, supersedes_id

## `graduation_requirements`

Versioned graduation policy

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operation_id` | uuid | no | operations.id |
| `revision` | integer | no |  |
| `requirements` | jsonb | no |  |
| `state` | text | no |  draft, published, retired |

**Unique keys:** operation_id, revision

**Business constraints:** revision >= 1. Published requirement version immutable; only controlled retirement; no draft rollback.

**Structured constraint candidates:**

- `graduation_requirements_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** operation_id

## `graduation_decisions`

Graduation determination

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `student_record_id` | uuid | no | academic_student_records.id |
| `requirement_id` | uuid | no | graduation_requirements.id |
| `actor_id` | uuid | no | persons.id |
| `decision` | text | no |  approved, denied, deferred |
| `decided_at` | timestamptz | no |  |
| `supersedes_id` | uuid | yes | graduation_decisions.id |
| `is_current` | boolean | no |  default true |

**Unique keys:** supersedes_id; student_record_id, requirement_id, id

**Business constraints:** Atomic correction locks the head, changes only its current flag and inserts a successor with the same business key; reject cycles and changes to immutable evidence. Partial uniqueness alone guarantees at most one, not existence of a current head; transaction/deferred verification required.

**Structured constraint candidates:**

- `graduation_decisions_one_root` (partial_unique): {"columns": ["student_record_id", "requirement_id"], "predicate": "supersedes_id IS NULL"}
- `graduation_decisions_one_current` (partial_unique): {"columns": ["student_record_id", "requirement_id"], "predicate": "is_current"}
- `graduation_decisions_not_self_superseding` (check): {"expression": "supersedes_id IS NULL OR supersedes_id <> id"}
- `graduation_decisions_predecessor_same_key` (foreign_key): {"columns": ["student_record_id", "requirement_id", "supersedes_id"], "target_table": "graduation_decisions", "target_columns": ["student_record_id", "requirement_id", "id"]}
- `graduation_decisions_decision_allowed` (check): {"expression": "decision IN ('approved', 'denied', 'deferred')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Immutable decision payload; atomic current-head replacement; retained predecessor lineage.

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** student_record_id, requirement_id, actor_id

## `calendars`

Shared scheduling context

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operation_id` | uuid | no | operations.id |
| `name` | text | no |  |
| `timezone` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** operation_id

## `calendar_events`

Scheduled occurrence, independent from attendance

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `calendar_id` | uuid | no | calendars.id |
| `title` | text | no |  |
| `kind` | text | no |  instruction, conference, tutoring, field_trip, meeting, community_event, supervision, other |
| `starts_at` | timestamptz | no |  |
| `ends_at` | timestamptz | no |  |
| `state` | text | no |  scheduled, cancelled, completed |
| `recurrence` | jsonb | yes |  |
| `template_period_id` | uuid | yes | schedule_template_periods.id |
| `occurrence_local_date` | date | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** ends_at > starts_at.

**Structured constraint candidates:**

- `calendar_events_one_generated_occurrence` (partial_unique): {"columns": ["template_period_id", "occurrence_local_date"], "predicate": "template_period_id IS NOT NULL"}
- `calendar_events_template_occurrence_pair` (check): {"expression": "(template_period_id IS NULL) = (occurrence_local_date IS NULL)"}
- `calendar_events_kind_allowed` (check): {"expression": "kind IN ('instruction', 'conference', 'tutoring', 'field_trip', 'meeting', 'community_event', 'supervision', 'other')"}
- `calendar_events_state_allowed` (check): {"expression": "state IN ('scheduled', 'cancelled', 'completed')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** calendar_id

## `calendar_participants`

Expected event participant

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `event_id` | uuid | no | calendar_events.id |
| `person_id` | uuid | no | persons.id |
| `role` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** event_id, person_id

## `availability_windows`

Staff availability

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `starts_at` | timestamptz | no |  |
| `ends_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** ends_at > starts_at.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** person_id

## `resource_reservations`

Scheduled space commitment

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `event_id` | uuid | no | calendar_events.id |
| `space_id` | uuid | no | spaces.id |
| `starts_at` | timestamptz | no |  |
| `ends_at` | timestamptz | no |  |
| `state` | text | no |  held, confirmed, released, cancelled |

**Unique keys:** See business constraints.

**Business constraints:** ends_at > starts_at.

**Structured constraint candidates:**

- `resource_reservations_state_allowed` (check): {"expression": "state IN ('held', 'confirmed', 'released', 'cancelled')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** event_id, space_id

## `professional_qualifications`

Verified professional credential

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `issuer` | text | no |  |
| `kind` | text | no |  license, certification, degree, clearance, training, other |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |
| `state` | text | no |  pending, verified, rejected, expired, revoked |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null.

**Structured constraint candidates:**

- `professional_qualifications_kind_allowed` (check): {"expression": "kind IN ('license', 'certification', 'degree', 'clearance', 'training', 'other')"}
- `professional_qualifications_state_allowed` (check): {"expression": "state IN ('pending', 'verified', 'rejected', 'expired', 'revoked')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** person_id

## `staff_assignments`

Operation staffing responsibility

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operation_id` | uuid | no | operations.id |
| `person_id` | uuid | no | persons.id |
| `role` | text | no |  |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** operation_id, person_id

## `supervision_blocks`

Physical room supervision independent of Class

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operation_id` | uuid | no | operations.id |
| `event_id` | uuid | no | calendar_events.id |
| `space_id` | uuid | no | spaces.id |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** operation_id, event_id, space_id

## `supervision_staff`

Adult supervision coverage

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `block_id` | uuid | no | supervision_blocks.id |
| `person_id` | uuid | no | persons.id |
| `role` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** block_id, person_id

## `physical_presence`

Actual physical arrival and departure

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `block_id` | uuid | no | supervision_blocks.id |
| `enrollment_id` | uuid | no | enrollments.id |
| `recorded_by` | uuid | no | persons.id |
| `arrived_at` | timestamptz | no |  |
| `departed_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** departed_at > arrived_at when both non-null.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** block_id, enrollment_id, recorded_by

## `daily_attendance`

Formal school-day attendance determination

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `enrollment_id` | uuid | no | enrollments.id |
| `attendance_date` | date | no |  |
| `state` | text | no |  present, absent, late, excused, partial |
| `recorded_by` | uuid | no | persons.id |
| `supersedes_id` | uuid | yes | daily_attendance.id |
| `is_current` | boolean | no |  default true |

**Unique keys:** supersedes_id; enrollment_id, attendance_date, id

**Business constraints:** Partial UNIQUE(enrollment_id,attendance_date) WHERE is_current. One root per business key via partial UNIQUE WHERE supersedes_id IS NULL. Correction transaction locks current row, clears current flag, inserts successor with same business key; forbid forks, cycles, in-place evidence edits and orphaned chains. Atomic correction locks the head, changes only its current flag and inserts a successor with the same business key; reject cycles and changes to immutable evidence. Partial uniqueness alone guarantees at most one, not existence of a current head; transaction/deferred verification required.

**Structured constraint candidates:**

- `daily_attendance_one_root` (partial_unique): {"columns": ["enrollment_id", "attendance_date"], "predicate": "supersedes_id IS NULL"}
- `daily_attendance_one_current` (partial_unique): {"columns": ["enrollment_id", "attendance_date"], "predicate": "is_current"}
- `daily_attendance_not_self_superseding` (check): {"expression": "supersedes_id IS NULL OR supersedes_id <> id"}
- `daily_attendance_predecessor_same_key` (foreign_key): {"columns": ["enrollment_id", "attendance_date", "supersedes_id"], "target_table": "daily_attendance", "target_columns": ["enrollment_id", "attendance_date", "id"]}
- `daily_attendance_state_allowed` (check): {"expression": "state IN ('present', 'absent', 'late', 'excused', 'partial')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Immutable decision payload; atomic current-head replacement; retained predecessor lineage.

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** enrollment_id, recorded_by, supersedes_id

## `attendance_excuses`

Excuse decision independent of presence

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `attendance_id` | uuid | no | daily_attendance.id |
| `actor_id` | uuid | no | persons.id |
| `reason` | text | no |  |
| `decision` | text | no |  approved, denied, pending |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `attendance_excuses_decision_allowed` (check): {"expression": "decision IN ('approved', 'denied', 'pending')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** attendance_id, actor_id

## `pickup_authorizations`

Verified authorized collector

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `dependent_id` | uuid | no | persons.id |
| `collector_id` | uuid | no | persons.id |
| `guardian_authority_id` | uuid | no | guardian_authorities.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |
| `revoked_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** dependent_id, collector_id, guardian_authority_id

## `custody_holds`

Restricted custody restrictions

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `dependent_id` | uuid | no | persons.id |
| `recorded_by` | uuid | no | persons.id |
| `reason` | text | no |  |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Restricted: explicit need-to-know, scoped access and audited reads

**Index candidates:** dependent_id, recorded_by

## `pickup_events`

Actual release decision

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `presence_id` | uuid | no | physical_presence.id |
| `collector_id` | uuid | no | persons.id |
| `authorization_id` | uuid | yes | pickup_authorizations.id |
| `actor_id` | uuid | no | persons.id |
| `decision` | text | no |  released, denied, deferred |
| `occurred_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Release transaction verifies active pickup authority, current custody holds and required witness/policy; deny if conflicting or unverifiable. No generic role bypass.

**Structured constraint candidates:**

- `pickup_events_released_has_authority` (check): {"expression": "decision <> 'released' OR authorization_id IS NOT NULL"}
- `pickup_events_decision_allowed` (check): {"expression": "decision IN ('released', 'denied', 'deferred')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** presence_id, collector_id, authorization_id, actor_id

## `conference_series`

Booking context

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operation_id` | uuid | no | operations.id |
| `organizer_id` | uuid | no | persons.id |
| `title` | text | no |  |
| `state` | text | no |  draft, published, closed, cancelled |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `conference_series_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'closed', 'cancelled')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** operation_id, organizer_id

## `conference_slots`

Bookable availability

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `series_id` | uuid | no | conference_series.id |
| `event_id` | uuid | no | calendar_events.id |
| `capacity` | integer | no |  |

**Unique keys:** See business constraints.

**Business constraints:** capacity >= 0.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** series_id, event_id

## `conference_bookings`

Reserved participant conference

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `slot_id` | uuid | no | conference_slots.id |
| `booker_id` | uuid | no | persons.id |
| `learner_id` | uuid | yes | persons.id |
| `state` | text | no |  booked, completed, cancelled, no_show |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `conference_bookings_state_allowed` (check): {"expression": "state IN ('booked', 'completed', 'cancelled', 'no_show')"}

**Verbs:** book, reschedule, cancel, complete

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** slot_id, booker_id, learner_id

## `conference_notes`

Scoped conference record

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `booking_id` | uuid | no | conference_bookings.id |
| `author_id` | uuid | no | persons.id |
| `body` | text | no |  |
| `visibility` | text | no |  staff_private, authorized_participants |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `conference_notes_visibility_allowed` (check): {"expression": "visibility IN ('staff_private', 'authorized_participants')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** booking_id, author_id

## `support_plans`

Learner support case

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `operation_id` | uuid | no | operations.id |
| `owner_id` | uuid | no | persons.id |
| `state` | text | no |  draft, active, completed, closed |
| `goals` | jsonb | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `support_plans_state_allowed` (check): {"expression": "state IN ('draft', 'active', 'completed', 'closed')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** person_id, operation_id, owner_id

## `support_actions`

Planned intervention

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `plan_id` | uuid | no | support_plans.id |
| `actor_id` | uuid | no | persons.id |
| `action` | text | no |  |
| `due_at` | timestamptz | yes |  |
| `state` | text | no |  pending, in_progress, completed, cancelled |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `support_actions_state_allowed` (check): {"expression": "state IN ('pending', 'in_progress', 'completed', 'cancelled')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** plan_id, actor_id

## `accommodations`

Approved learner accommodations

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `operation_id` | uuid | no | operations.id |
| `details` | jsonb | no |  |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Restricted: explicit need-to-know, scoped access and audited reads

**Index candidates:** person_id, operation_id

## `health_profiles`

Restricted learner health record

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `details` | jsonb | no |  |

**Unique keys:** person_id

**Business constraints:** Current profile may be updated by authorized staff; restricted audit history captures consequential changes with controlled retention; avoid copying medical payload into general audit logs.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Restricted: explicit need-to-know, scoped access and audited reads

**Index candidates:** person_id

## `health_visits`

Restricted health event

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `operation_id` | uuid | no | operations.id |
| `actor_id` | uuid | no | persons.id |
| `occurred_at` | timestamptz | no |  |
| `details` | jsonb | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Restricted: explicit need-to-know, scoped access and audited reads

**Index candidates:** person_id, operation_id, actor_id

## `medication_authorizations`

Restricted consent and medication terms

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `consent_id` | uuid | no | consents.id |
| `details` | jsonb | no |  |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Restricted: explicit need-to-know, scoped access and audited reads

**Index candidates:** person_id, consent_id

## `medication_administrations`

Actual medication record

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `authorization_id` | uuid | no | medication_authorizations.id |
| `actor_id` | uuid | no | persons.id |
| `administered_at` | timestamptz | no |  |
| `details` | jsonb | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Restricted: explicit need-to-know, scoped access and audited reads

**Index candidates:** authorization_id, actor_id

## `field_trips`

School or community excursion

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operation_id` | uuid | no | operations.id |
| `event_id` | uuid | no | calendar_events.id |
| `destination` | text | no |  |
| `state` | text | no |  planned, authorized, completed, cancelled |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `field_trips_state_allowed` (check): {"expression": "state IN ('planned', 'authorized', 'completed', 'cancelled')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** operation_id, event_id

## `field_trip_participants`

Trip roster and consent

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `trip_id` | uuid | no | field_trips.id |
| `enrollment_id` | uuid | no | enrollments.id |
| `consent_id` | uuid | yes | consents.id |
| `state` | text | no |  invited, confirmed, attended, absent, withdrawn |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `field_trip_participants_state_allowed` (check): {"expression": "state IN ('invited', 'confirmed', 'attended', 'absent', 'withdrawn')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** trip_id, enrollment_id, consent_id

## `academic_recognition_decisions`

Authorized prior learning, transfer credit or substitution decision

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `student_record_id` | uuid | no | academic_student_records.id |
| `course_version_id` | uuid | yes | course_versions.id |
| `evidence_id` | uuid | no | document_versions.id |
| `decided_by` | uuid | no | persons.id |
| `kind` | text | no |  prior_learning, transfer, substitution, waiver |
| `state` | text | no |  approved, denied, revoked |
| `decided_at` | timestamptz | no |  |
| `reason` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** No automatic credit; issuer authority and evidence required; revoked decision cannot support new awards.

**Structured constraint candidates:**

- `academic_recognition_decisions_kind_allowed` (check): {"expression": "kind IN ('prior_learning', 'transfer', 'substitution', 'waiver')"}
- `academic_recognition_decisions_state_allowed` (check): {"expression": "state IN ('approved', 'denied', 'revoked')"}

**Verbs:** recognize, deny, revoke

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** student_record_id, course_version_id, evidence_id, decided_by

## `academic_requirement_fulfillments`

Evidence satisfying a published graduation or progression requirement

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `student_record_id` | uuid | no | academic_student_records.id |
| `requirement_set_id` | uuid | no | graduation_requirements.id |
| `requirement_key` | text | no |  |
| `credit_award_id` | uuid | yes | credit_awards.id |
| `recognition_id` | uuid | yes | academic_recognition_decisions.id |
| `decided_by` | uuid | no | persons.id |
| `decided_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Exactly one evidence source; same student and applicable requirement set; pin stable requirement key.

**Verbs:** determine

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** student_record_id, requirement_set_id, credit_award_id, recognition_id, decided_by

## `academic_progression_decisions`

Promotion or placement decision independent of class completion

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `student_record_id` | uuid | no | academic_student_records.id |
| `placement_id` | uuid | no | academic_placements.id |
| `decided_by` | uuid | no | persons.id |
| `decision` | text | no |  promote, retain, advance, defer |
| `decided_at` | timestamptz | no |  |
| `evidence_id` | uuid | yes | document_versions.id |

**Unique keys:** See business constraints.

**Business constraints:** Same student placement; preserve decision before updating placement.

**Structured constraint candidates:**

- `academic_progression_decisions_decision_allowed` (check): {"expression": "decision IN ('promote', 'retain', 'advance', 'defer')"}

**Verbs:** decide

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** student_record_id, placement_id, decided_by, evidence_id

## `support_referrals`

Referral for intervention, tutoring or other support

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `operation_id` | uuid | no | operations.id |
| `plan_id` | uuid | yes | support_plans.id |
| `referred_by` | uuid | no | persons.id |
| `assigned_to` | uuid | yes | persons.id |
| `state` | text | no |  open, accepted, in_progress, completed, declined, closed |
| `reason` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Scope and need-to-know; no implicit medical/safeguarding access.

**Structured constraint candidates:**

- `support_referrals_state_allowed` (check): {"expression": "state IN ('open', 'accepted', 'in_progress', 'completed', 'declined', 'closed')"}

**Verbs:** refer, accept, complete

**History:** Stable record; audit consequential changes.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** person_id, operation_id, plan_id, referred_by, assigned_to

## `room_coverage_rules`

Recurring physical supervision staffing requirement

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `operation_id` | uuid | no | operations.id |
| `space_id` | uuid | no | spaces.id |
| `primary_staff_id` | uuid | no | staff_assignments.id |
| `backup_staff_id` | uuid | yes | staff_assignments.id |
| `schedule` | jsonb | no |  |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** Staff/space belong to operation; validate recurrence and local timezone; generated blocks authoritative for actual coverage.

**Verbs:** schedule, replace, retire

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** operation_id, space_id, primary_staff_id, backup_staff_id

## `supervision_duty_events`

Actual staff duty check-in and handoff

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `block_id` | uuid | no | supervision_blocks.id |
| `person_id` | uuid | no | persons.id |
| `kind` | text | no |  check_in, check_out, handoff, absence |
| `occurred_at` | timestamptz | no |  |
| `recorded_by` | uuid | no | persons.id |

**Unique keys:** See business constraints.

**Business constraints:** Assigned or authorized substitute; not learner presence.

**Structured constraint candidates:**

- `supervision_duty_events_kind_allowed` (check): {"expression": "kind IN ('check_in', 'check_out', 'handoff', 'absence')"}

**Verbs:** record

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** block_id, person_id, recorded_by

## `field_trip_attendance`

Actual trip participation evidence

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `participant_id` | uuid | no | field_trip_participants.id |
| `recorded_by` | uuid | no | persons.id |
| `state` | text | no |  present, absent, excused |
| `occurred_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Participant belongs to trip; corrections audited.

**Structured constraint candidates:**

- `field_trip_attendance_state_allowed` (check): {"expression": "state IN ('present', 'absent', 'excused')"}

**Verbs:** record, correct

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** participant_id, recorded_by

## `equipment_assets`

Trackable technology or physical equipment

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `serial_number` | text | yes |  |
| `asset_tag` | text | no |  |
| `title` | text | no |  |
| `state` | text | no |  available, assigned, maintenance, retired |

**Unique keys:** owner_id, asset_tag

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `equipment_assets_state_allowed` (check): {"expression": "state IN ('available', 'assigned', 'maintenance', 'retired')"}

**Verbs:** acquire, service, retire

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** owner_id

## `equipment_assignments`

Effective-dated equipment custody

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `equipment_id` | uuid | no | equipment_assets.id |
| `site_id` | uuid | yes | sites.id |
| `person_id` | uuid | yes | persons.id |
| `assigned_by` | uuid | no | persons.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** Exactly one custodian; no overlapping assignments per equipment; record return.

**Verbs:** assign, return

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** equipment_id, site_id, person_id, assigned_by

## `equipment_events`

Equipment custody, service or transfer evidence

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `equipment_id` | uuid | no | equipment_assets.id |
| `actor_id` | uuid | no | persons.id |
| `kind` | text | no |  acquired, assigned, returned, serviced, transferred, retired |
| `occurred_at` | timestamptz | no |  |
| `details` | jsonb | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `equipment_events_kind_allowed` (check): {"expression": "kind IN ('acquired', 'assigned', 'returned', 'serviced', 'transferred', 'retired')"}

**Verbs:** record

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** equipment_id, actor_id

## `technology_readiness_evaluations`

Participant device, access and connectivity readiness

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `enrollment_id` | uuid | yes | enrollments.id |
| `evaluated_by` | uuid | yes | persons.id |
| `result` | text | no |  ready, needs_support, not_ready |
| `findings` | jsonb | no |  |
| `evaluated_at` | timestamptz | no |  |
| `task_id` | uuid | yes | work_tasks.id |

**Unique keys:** See business constraints.

**Business constraints:** Enrollment if supplied belongs to person; not evidence of mastery.

**Structured constraint candidates:**

- `technology_readiness_evaluations_result_allowed` (check): {"expression": "result IN ('ready', 'needs_support', 'not_ready')"}

**Verbs:** evaluate, intervene

**History:** Stable record; audit consequential changes.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** person_id, enrollment_id, evaluated_by, task_id

## `academic_course_specifications`

Institution-approved academic mapping of a published course version

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `course_version_id` | uuid | no | course_versions.id |
| `institution_id` | uuid | no | organizations.id |
| `revision` | integer | no |  |
| `subject_code` | text | no |  |
| `credit_value` | numeric(18,6) | no |  |
| `framework_version_id` | uuid | yes | academic_framework_versions.id |
| `rules` | jsonb | no |  |
| `state` | text | no |  draft, published, retired |

**Unique keys:** course_version_id, institution_id, revision

**Business constraints:** Credit value nonnegative; published specification immutable; no effect on noncredit gradebook.

**Structured constraint candidates:**

- `academic_course_specifications_credit_nonnegative` (check): {"expression": "credit_value >= 0"}
- `academic_course_specifications_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** See business transactions and verification plan

**History:** Versioned academic definition

**Security:** Scoped authority; deny by default

**Index candidates:** course_version_id, institution_id, framework_version_id

## `grading_periods`

Optional reporting period within an academic term

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `term_id` | uuid | no | academic_terms.id |
| `code` | text | no |  |
| `title` | text | no |  |
| `starts_on` | date | no |  |
| `ends_on` | date | no |  |
| `posting_opens_at` | timestamptz | yes |  |
| `posting_closes_at` | timestamptz | yes |  |

**Unique keys:** term_id, code

**Business constraints:** Inclusive dates within parent term; posting window is half-open; not required for noncredit.

**Structured constraint candidates:**

- `grading_periods_date_order` (check): {"expression": "ends_on >= starts_on"}
- `grading_periods_posting_order` (check): {"expression": "posting_opens_at IS NULL OR posting_closes_at IS NULL OR posting_closes_at > posting_opens_at"}

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** term_id

## `academic_gpa_policies`

Versioned institution-specific GPA and repeated-course policy

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `institution_id` | uuid | no | organizations.id |
| `revision` | integer | no |  |
| `rules` | jsonb | no |  |
| `state` | text | no |  draft, published, retired |

**Unique keys:** institution_id, revision

**Business constraints:** Published policy immutable; GPA derived from eligible official grades and credits; issued records pin policy version.

**Structured constraint candidates:**

- `academic_gpa_policies_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** institution_id

## `schedule_templates`

Reusable local-time timetable pattern, not another calendar

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `calendar_id` | uuid | no | calendars.id |
| `title` | text | no |  |
| `starts_on` | date | no |  |
| `ends_on` | date | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** Effective local dates; calendar timezone; generated events are canonical occurrences with stable identity.

**Structured constraint candidates:**

- `schedule_templates_date_order` (check): {"expression": "ends_on IS NULL OR ends_on >= starts_on"}

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** calendar_id

## `schedule_template_periods`

Recurring timetable block

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `template_id` | uuid | no | schedule_templates.id |
| `weekday` | smallint | no |  |
| `position` | integer | no |  |
| `label` | text | no |  |
| `starts_local` | time | no |  |
| `ends_local` | time | no |  |

**Unique keys:** template_id, weekday, position

**Business constraints:** ISO weekday 1–7, same-day end after start; overnight activities use separate calendar events.

**Structured constraint candidates:**

- `schedule_template_periods_weekday_range` (check): {"expression": "weekday BETWEEN 1 AND 7"}
- `schedule_template_periods_local_order` (check): {"expression": "ends_local > starts_local"}

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** template_id

## `health_compliance_records`

Restricted health requirement evidence and review

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `operation_id` | uuid | no | operations.id |
| `requirement_version_id` | uuid | no | requirement_versions.id |
| `evidence_id` | uuid | yes | document_versions.id |
| `reviewer_id` | uuid | yes | persons.id |
| `state` | text | no |  pending, verified, rejected, expired |
| `due_on` | date | yes |  |
| `expires_on` | date | yes |  |
| `reviewed_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** Health evidence access is separate from ordinary readiness; expired proof never satisfies current requirement.

**Structured constraint candidates:**

- `health_compliance_records_state_allowed` (check): {"expression": "state IN ('pending', 'verified', 'rejected', 'expired')"}

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Restricted health data; audited reads and lawful retention

**Index candidates:** person_id, operation_id, requirement_version_id, evidence_id, reviewer_id

## `return_to_participation_clearances`

Health clearance applicable to school and non-school operations

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `operation_id` | uuid | no | operations.id |
| `visit_id` | uuid | yes | health_visits.id |
| `evidence_id` | uuid | yes | document_versions.id |
| `reviewer_id` | uuid | no | persons.id |
| `decision` | text | no |  cleared, restricted, denied |
| `effective_at` | timestamptz | no |  |
| `expires_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** Clearance does not override other safety holds; visit if supplied must match person/operation.

**Structured constraint candidates:**

- `return_to_participation_clearances_decision_allowed` (check): {"expression": "decision IN ('cleared', 'restricted', 'denied')"}

**Verbs:** See business transactions and verification plan

**History:** Append-only authorized determination

**Security:** Restricted health data; audited reads

**Index candidates:** person_id, operation_id, visit_id, evidence_id, reviewer_id

## `instructional_capacity_offers`

Provider offered capacity in a dated availability window

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `availability_id` | uuid | no | availability_windows.id |
| `capability_id` | uuid | no | capabilities.id |
| `operation_id` | uuid | no | operations.id |
| `max_seats` | integer | no |  |
| `state` | text | no |  available, closed, cancelled |

**Unique keys:** See business constraints.

**Business constraints:** Provider qualification, window ownership and operating authority verified; positive seats.

**Structured constraint candidates:**

- `instructional_capacity_offers_positive_seats` (check): {"expression": "max_seats > 0"}
- `instructional_capacity_offers_state_allowed` (check): {"expression": "state IN ('available', 'closed', 'cancelled')"}

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** person_id, availability_id, capability_id, operation_id

## `instructional_capacity_commitments`

Seats committed against provider capacity and canonical Class

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `capacity_offer_id` | uuid | no | instructional_capacity_offers.id |
| `class_id` | uuid | no | classes.id |
| `seats` | integer | no |  |
| `expires_at` | timestamptz | yes |  |
| `state` | text | no |  held, committed, released, expired |

**Unique keys:** See business constraints.

**Business constraints:** Serialize capacity allocation; sum of unexpired holds and commitments cannot exceed offered seats; no implicit teacher assignment.

**Structured constraint candidates:**

- `instructional_capacity_commitments_positive_seats` (check): {"expression": "seats > 0"}
- `instructional_capacity_commitments_state_allowed` (check): {"expression": "state IN ('held', 'committed', 'released', 'expired')"}

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** capacity_offer_id, class_id

