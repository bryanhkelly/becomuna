# 03 LMS and participation — V0.4.3

79 tables. Generated from the canonical JSON; proposed constraints, not deployed. Cross-domain targets are in the other dictionaries.

## `prospects`

Potential participant, person optional initially

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `person_id` | uuid | yes | persons.id |
| `contact` | jsonb | no |  |
| `status` | text | no |  new, contacted, qualified, converted, closed |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `prospects_status_allowed` (check): {"expression": "status IN ('new', 'contacted', 'qualified', 'converted', 'closed')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** owner_id, person_id

## `applications`

Optional formal admission request

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `deployment_id` | uuid | no | deployments.id |
| `person_id` | uuid | no | persons.id |
| `submitted_at` | timestamptz | yes |  |
| `state` | text | no |  draft, submitted, under_review, decided, withdrawn |

**Unique keys:** See business constraints.

**Business constraints:** Decided and withdrawn applications remain historical; a later application is allowed subject to admission policy, not blocked by historical decision.

**Structured constraint candidates:**

- `applications_one_open` (partial_unique): {"columns": ["deployment_id", "person_id"], "predicate": "state IN ('draft','submitted','under_review')"}
- `applications_state_allowed` (check): {"expression": "state IN ('draft', 'submitted', 'under_review', 'decided', 'withdrawn')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** deployment_id, person_id

## `admission_decisions`

Admission decision evidence

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `application_id` | uuid | no | applications.id |
| `actor_id` | uuid | no | persons.id |
| `decision` | text | no |  admit, deny, waitlist, defer |
| `reason` | text | no |  |
| `decided_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `admission_decisions_decision_allowed` (check): {"expression": "decision IN ('admit', 'deny', 'waitlist', 'defer')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** application_id, actor_id

## `admission_offers`

Admission offer terms and expiry

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `decision_id` | uuid | no | admission_decisions.id |
| `expires_at` | timestamptz | yes |  |
| `state` | text | no |  pending, accepted, declined, expired, withdrawn |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `admission_offers_state_allowed` (check): {"expression": "state IN ('pending', 'accepted', 'declined', 'expired', 'withdrawn')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** decision_id

## `enrollments`

Common credit or noncredit deployment participation

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `deployment_id` | uuid | no | deployments.id |
| `admission_offer_id` | uuid | yes | admission_offers.id |
| `state` | text | no |  pending, active, withdrawn, transferred, completed, cancelled |
| `starts_at` | timestamptz | no |  |
| `ends_at` | timestamptz | yes |  |
| `previous_enrollment_id` | uuid | yes | enrollments.id |

**Unique keys:** id, deployment_id

**Business constraints:** ends_at > starts_at when both non-null. state in pending, active, withdrawn, transferred, completed, cancelled.

**Structured constraint candidates:**

- `enrollments_one_live` (partial_unique): {"columns": ["person_id", "deployment_id"], "predicate": "state IN ('pending','active')"}
- `enrollments_state_allowed` (check): {"expression": "state IN ('pending', 'active', 'withdrawn', 'transferred', 'completed', 'cancelled')"}

**Verbs:** register, admit, withdraw, transfer, complete

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** person_id, deployment_id, admission_offer_id, previous_enrollment_id

## `classes`

Stable instructional group, no version

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `deployment_id` | uuid | no | deployments.id |
| `title` | text | no |  |
| `state` | text | no |  planned, active, completed, cancelled |
| `delivery_mode` | text | no |  onsite, online_live, self_paced, blended, facilitated |
| `capacity` | integer | yes |  |
| `starts_at` | timestamptz | yes |  |
| `ends_at` | timestamptz | yes |  |

**Unique keys:** id, deployment_id

**Business constraints:** ends_at > starts_at when both non-null. capacity >= 0 when supplied. state in planned, active, completed, cancelled.

**Structured constraint candidates:**

- `classes_state_allowed` (check): {"expression": "state IN ('planned', 'active', 'completed', 'cancelled')"}
- `classes_delivery_mode_allowed` (check): {"expression": "delivery_mode IN ('onsite', 'online_live', 'self_paced', 'blended', 'facilitated')"}

**Verbs:** create, staff, activate, conclude, cancel

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** deployment_id

## `class_curriculum_adoptions`

Effective curriculum selection

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `class_id` | uuid | no | classes.id |
| `adoption_id` | uuid | no | course_adoptions.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null. Same business key cannot have overlapping effective periods; different roles, courses or persons may coexist.

**Structured constraint candidates:**

- `class_curriculum_adoptions_same_key_no_overlap` (exclusion): {"method": "gist", "elements": [{"expression": "class_id", "operator": "="}, {"expression": "adoption_id", "operator": "="}, {"expression": "tstzrange(valid_from, valid_to, '[)')", "operator": "&&"}], "predicate": null, "requires_extension": "btree_gist"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** class_id, adoption_id

## `class_staff_assignments`

Instructional accountability independent of presenter

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `class_id` | uuid | no | classes.id |
| `person_id` | uuid | no | persons.id |
| `role` | text | no |  teacher, instructor, facilitator, tutor, assistant, grader |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null. Same business key cannot have overlapping effective periods; different roles, courses or persons may coexist.

**Structured constraint candidates:**

- `class_staff_assignments_same_key_no_overlap` (exclusion): {"method": "gist", "elements": [{"expression": "class_id", "operator": "="}, {"expression": "person_id", "operator": "="}, {"expression": "role", "operator": "="}, {"expression": "tstzrange(valid_from, valid_to, '[)')", "operator": "&&"}], "predicate": null, "requires_extension": "btree_gist"}
- `class_staff_assignments_role_allowed` (check): {"expression": "role IN ('teacher', 'instructor', 'facilitator', 'tutor', 'assistant', 'grader')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** class_id, person_id

## `class_enrollments`

Class roster and repeated participation

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `class_id` | uuid | no | classes.id |
| `enrollment_id` | uuid | no | enrollments.id |
| `state` | text | no |  pending, active, withdrawn, transferred, completed, cancelled |
| `credit_mode` | text | no |  credit, noncredit, audit |
| `starts_at` | timestamptz | no |  |
| `ends_at` | timestamptz | yes |  |
| `previous_id` | uuid | yes | class_enrollments.id |
| `deployment_id` | uuid | no | deployments.id |

**Unique keys:** See business constraints.

**Business constraints:** ends_at > starts_at when both non-null. credit_mode in credit, noncredit, audit; credit mode does not gate learning or grading.

**Structured constraint candidates:**

- `class_enrollments_one_live` (partial_unique): {"columns": ["class_id", "enrollment_id"], "predicate": "state IN ('pending','active')"}
- `class_enrollments_class_deployment` (foreign_key): {"columns": ["class_id", "deployment_id"], "target_table": "classes", "target_columns": ["id", "deployment_id"]}
- `class_enrollments_enrollment_deployment` (foreign_key): {"columns": ["enrollment_id", "deployment_id"], "target_table": "enrollments", "target_columns": ["id", "deployment_id"]}
- `class_enrollments_state_allowed` (check): {"expression": "state IN ('pending', 'active', 'withdrawn', 'transferred', 'completed', 'cancelled')"}
- `class_enrollments_credit_mode_allowed` (check): {"expression": "credit_mode IN ('credit', 'noncredit', 'audit')"}

**Verbs:** join, transfer, withdraw, complete

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** class_id, enrollment_id, previous_id

## `waitlist_entries`

Waitlist for registration availability

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `window_id` | uuid | no | registration_windows.id |
| `person_id` | uuid | no | persons.id |
| `state` | text | no |  waiting, offered, accepted, expired, cancelled |
| `queued_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `waitlist_entries_one_live` (partial_unique): {"columns": ["window_id", "person_id"], "predicate": "state IN ('waiting','offered')"}
- `waitlist_entries_state_allowed` (check): {"expression": "state IN ('waiting', 'offered', 'accepted', 'expired', 'cancelled')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** window_id, person_id

## `seat_reservations`

Expiring seat offer

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `waitlist_id` | uuid | no | waitlist_entries.id |
| `expires_at` | timestamptz | no |  |
| `state` | text | no |  held, consumed, released, expired |

**Unique keys:** See business constraints.

**Business constraints:** Expired holds do not count toward capacity at read time. Reserve/claim locks applicable capacity and waitlist row, expires old hold and rechecks capacity before writing.

**Structured constraint candidates:**

- `seat_reservations_one_held` (partial_unique): {"columns": ["waitlist_id"], "predicate": "state = 'held'"}
- `seat_reservations_state_allowed` (check): {"expression": "state IN ('held', 'consumed', 'released', 'expired')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** waitlist_id

## `class_sessions`

Scheduled instructional occurrence

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `class_id` | uuid | no | classes.id |
| `event_id` | uuid | no | calendar_events.id |
| `state` | text | no |  scheduled, in_progress, completed, cancelled |
| `actual_start` | timestamptz | yes |  |
| `actual_end` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** actual_end > actual_start when both non-null. state in scheduled, in_progress, completed, cancelled.

**Structured constraint candidates:**

- `class_sessions_state_allowed` (check): {"expression": "state IN ('scheduled', 'in_progress', 'completed', 'cancelled')"}

**Verbs:** schedule, start, conclude, cancel

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** class_id, event_id

## `session_staff`

Staff responsible for occurrence

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `session_id` | uuid | no | class_sessions.id |
| `person_id` | uuid | no | persons.id |
| `role` | text | no |  |

**Unique keys:** session_id, person_id, role

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** session_id, person_id

## `session_participants`

Expected class participant

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `session_id` | uuid | no | class_sessions.id |
| `class_enrollment_id` | uuid | no | class_enrollments.id |

**Unique keys:** session_id, class_enrollment_id

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** session_id, class_enrollment_id

## `session_attendance`

Attested instructional attendance revision

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `participant_id` | uuid | no | session_participants.id |
| `recorded_by` | uuid | no | persons.id |
| `state` | text | no |  present, absent, late, excused, partial |
| `observed_at` | timestamptz | no |  |
| `supersedes_id` | uuid | yes | session_attendance.id |
| `is_current` | boolean | no |  default true |

**Unique keys:** supersedes_id; participant_id, id

**Business constraints:** Partial UNIQUE(participant_id) WHERE is_current. One root per business key via partial UNIQUE WHERE supersedes_id IS NULL. Correction transaction locks current row, clears current flag, inserts successor with same business key; forbid forks, cycles, in-place evidence edits and orphaned chains. Atomic correction locks the head, changes only its current flag and inserts a successor with the same business key; reject cycles and changes to immutable evidence. Partial uniqueness alone guarantees at most one, not existence of a current head; transaction/deferred verification required.

**Structured constraint candidates:**

- `session_attendance_one_root` (partial_unique): {"columns": ["participant_id"], "predicate": "supersedes_id IS NULL"}
- `session_attendance_one_current` (partial_unique): {"columns": ["participant_id"], "predicate": "is_current"}
- `session_attendance_not_self_superseding` (check): {"expression": "supersedes_id IS NULL OR supersedes_id <> id"}
- `session_attendance_predecessor_same_key` (foreign_key): {"columns": ["participant_id", "supersedes_id"], "target_table": "session_attendance", "target_columns": ["participant_id", "id"]}
- `session_attendance_state_allowed` (check): {"expression": "state IN ('present', 'absent', 'late', 'excused', 'partial')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Immutable decision payload; atomic current-head replacement; retained predecessor lineage.

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** participant_id, recorded_by, supersedes_id

## `session_activities`

Planned session learning tasks

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `session_id` | uuid | no | class_sessions.id |
| `activity_id` | uuid | no | activities.id |
| `position` | integer | no |  |

**Unique keys:** See business constraints.

**Business constraints:** position >= 1.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** session_id, activity_id

## `learner_activity_events`

Activity telemetry, not proof of mastery

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `class_enrollment_id` | uuid | no | class_enrollments.id |
| `activity_id` | uuid | no | activities.id |
| `event_kind` | text | no |  |
| `occurred_at` | timestamptz | no |  |
| `payload` | jsonb | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** class_enrollment_id, activity_id

## `activity_completions`

Verified learning progress fact

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `class_enrollment_id` | uuid | no | class_enrollments.id |
| `activity_id` | uuid | no | activities.id |
| `completed_at` | timestamptz | no |  |
| `basis` | jsonb | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** class_enrollment_id, activity_id

## `assignments`

Allocated class work identity

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `class_id` | uuid | no | classes.id |
| `title` | text | no |  |
| `state` | text | no |  draft, published, closed, withdrawn |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `assignments_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'closed', 'withdrawn')"}

**Verbs:** author, publish, allocate, close

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** class_id

## `assignment_revisions`

Published instructions and deadline

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `assignment_id` | uuid | no | assignments.id |
| `revision` | integer | no |  |
| `instructions` | text | no |  |
| `due_at` | timestamptz | yes |  |
| `published_at` | timestamptz | yes |  |

**Unique keys:** assignment_id, revision

**Business constraints:** revision >= 1.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** assignment_id

## `assignment_recipients`

Eligible recipient and pinned instructions

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `assignment_revision_id` | uuid | no | assignment_revisions.id |
| `class_enrollment_id` | uuid | no | class_enrollments.id |

**Unique keys:** assignment_revision_id, class_enrollment_id

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** assignment_revision_id, class_enrollment_id

## `submissions`

Learner work attempt

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `recipient_id` | uuid | no | assignment_recipients.id |
| `attempt_no` | integer | no |  |
| `state` | text | no |  draft, submitted, returned, reviewed, withdrawn |

**Unique keys:** recipient_id, attempt_no

**Business constraints:** attempt_no >= 1.

**Structured constraint candidates:**

- `submissions_state_allowed` (check): {"expression": "state IN ('draft', 'submitted', 'returned', 'reviewed', 'withdrawn')"}

**Verbs:** submit, return, resubmit

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** recipient_id

## `submission_revisions`

Submitted work evidence

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `submission_id` | uuid | no | submissions.id |
| `revision` | integer | no |  |
| `response` | jsonb | no |  |
| `submitted_at` | timestamptz | yes |  |

**Unique keys:** submission_id, revision

**Business constraints:** revision >= 1.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** submission_id

## `submission_assets`

Attachments to submitted revision

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `revision_id` | uuid | no | submission_revisions.id |
| `asset_id` | uuid | no | assets.id |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** revision_id, asset_id

## `item_banks`

Reusable assessment item collection

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `name` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** owner_id

## `assessment_items`

Stable assessment item

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `bank_id` | uuid | no | item_banks.id |
| `kind` | text | no |  single_choice, multiple_choice, text, numeric, file, practical, other |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `assessment_items_kind_allowed` (check): {"expression": "kind IN ('single_choice', 'multiple_choice', 'text', 'numeric', 'file', 'practical', 'other')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** bank_id

## `item_versions`

Versioned prompt and maximum score

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `item_id` | uuid | no | assessment_items.id |
| `revision` | integer | no |  |
| `prompt` | jsonb | no |  |
| `max_points` | numeric(18,6) | no |  |
| `state` | text | no |  draft, published, retired |

**Unique keys:** item_id, revision

**Business constraints:** revision >= 1. max_points >= 0. Trigger: after first publication, freeze definition payload and parent/version identity; allow authorized retirement only; no return to draft.

**Structured constraint candidates:**

- `item_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** author, release, retire

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** item_id

## `item_secure_keys`

Restricted scoring material

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `item_version_id` | uuid | no | item_versions.id |
| `scoring_key` | jsonb | no |  |

**Unique keys:** item_version_id

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Restricted: explicit need-to-know, scoped access and audited reads

**Index candidates:** item_version_id

## `assessments`

Reusable evaluation instrument

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `title` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** owner_id

## `assessment_versions`

Published assessment definition

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `assessment_id` | uuid | no | assessments.id |
| `revision` | integer | no |  |
| `configuration` | jsonb | no |  |
| `state` | text | no |  draft, published, retired |
| `published_at` | timestamptz | yes |  |

**Unique keys:** assessment_id, revision

**Business constraints:** revision >= 1. Trigger: after first publication, freeze definition payload and parent/version identity; allow authorized retirement only; no return to draft.

**Structured constraint candidates:**

- `assessment_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** author, release, retire

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** assessment_id

## `assessment_version_items`

Pinned ordered item selection

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `assessment_version_id` | uuid | no | assessment_versions.id |
| `item_version_id` | uuid | no | item_versions.id |
| `position` | integer | no |  |
| `group_id` | uuid | yes | assessment_form_groups.id |

**Unique keys:** assessment_version_id, position

**Business constraints:** position >= 1. Group if supplied belongs to same assessment version.

**Structured constraint candidates:**

- `assessment_version_items_group_same_version` (foreign_key): {"columns": ["assessment_version_id", "group_id"], "target_table": "assessment_form_groups", "target_columns": ["assessment_version_id", "id"]}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** assessment_version_id, item_version_id

## `assessment_administrations`

Class-specific release and availability

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `assessment_version_id` | uuid | no | assessment_versions.id |
| `class_id` | uuid | no | classes.id |
| `opens_at` | timestamptz | no |  |
| `closes_at` | timestamptz | yes |  |
| `state` | text | no |  draft, open, closed, cancelled |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `assessment_administrations_state_allowed` (check): {"expression": "state IN ('draft', 'open', 'closed', 'cancelled')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** assessment_version_id, class_id

## `assessment_attempts`

Learner instrument attempt

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `administration_id` | uuid | no | assessment_administrations.id |
| `class_enrollment_id` | uuid | no | class_enrollments.id |
| `attempt_no` | integer | no |  |
| `state` | text | no |  started, submitted, evaluated, voided |
| `started_at` | timestamptz | no |  |
| `submitted_at` | timestamptz | yes |  |

**Unique keys:** administration_id, class_enrollment_id, attempt_no

**Business constraints:** attempt_no >= 1.

**Structured constraint candidates:**

- `assessment_attempts_state_allowed` (check): {"expression": "state IN ('started', 'submitted', 'evaluated', 'voided')"}

**Verbs:** start, respond, submit, evaluate

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** administration_id, class_enrollment_id

## `assessment_responses`

Append response revisions

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `attempt_id` | uuid | no | assessment_attempts.id |
| `revision` | integer | no |  |
| `response` | jsonb | no |  |
| `recorded_at` | timestamptz | no |  |
| `attempt_item_id` | uuid | no | assessment_attempt_items.id |

**Unique keys:** attempt_item_id, revision

**Business constraints:** revision >= 1. Response attempt must match pinned attempt item; no responses to unadministered items.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** attempt_id, version_item_id

## `assessment_item_scores`

Authorized item scoring revision

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `response_id` | uuid | no | assessment_responses.id |
| `evaluator_id` | uuid | yes | persons.id |
| `points` | numeric(18,6) | no |  |
| `revision` | integer | no |  |
| `scored_at` | timestamptz | no |  |

**Unique keys:** response_id, revision

**Business constraints:** revision >= 1. points >= 0.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** response_id, evaluator_id

## `assessment_results`

Finalized attempt result revision

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `attempt_id` | uuid | no | assessment_attempts.id |
| `revision` | integer | no |  |
| `points` | numeric(18,6) | no |  |
| `max_points` | numeric(18,6) | no |  |
| `finalized_at` | timestamptz | no |  |
| `evaluator_id` | uuid | yes | persons.id |

**Unique keys:** attempt_id, revision

**Business constraints:** revision >= 1. max_points >= 0. points >= 0.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** attempt_id, evaluator_id

## `grading_scales`

Reusable scale definition

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `name` | text | no |  |
| `kind` | text | no |  points, percentage, letter, pass_fail, proficiency, rubric, qualitative |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `grading_scales_kind_allowed` (check): {"expression": "kind IN ('points', 'percentage', 'letter', 'pass_fail', 'proficiency', 'rubric', 'qualitative')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** owner_id

## `grading_scale_versions`

Immutable interpretation rules

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `scale_id` | uuid | no | grading_scales.id |
| `revision` | integer | no |  |
| `rules` | jsonb | no |  |
| `state` | text | no |  draft, published, retired |

**Unique keys:** scale_id, revision

**Business constraints:** revision >= 1. Trigger: after first publication, freeze definition payload and parent/version identity; allow authorized retirement only; no return to draft.

**Structured constraint candidates:**

- `grading_scale_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** author, release, retire

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** scale_id

## `grading_policies`

Reusable calculation policy

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `name` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** owner_id

## `grading_policy_versions`

Pinned calculation and rounding rules

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `policy_id` | uuid | no | grading_policies.id |
| `revision` | integer | no |  |
| `scale_version_id` | uuid | yes | grading_scale_versions.id |
| `rules` | jsonb | no |  |
| `state` | text | no |  draft, published, retired |

**Unique keys:** policy_id, revision

**Business constraints:** revision >= 1. Trigger: after first publication, freeze definition payload and parent/version identity; allow authorized retirement only; no return to draft.

**Structured constraint candidates:**

- `grading_policy_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** author, release, retire

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** policy_id, scale_version_id

## `class_grading_policies`

Optional effective-dated gradebook policy

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `class_id` | uuid | no | classes.id |
| `policy_version_id` | uuid | no | grading_policy_versions.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** valid_to > valid_from when both non-null. Nonoverlapping effective periods per class. EXCLUDE USING gist (class_id WITH =, tstzrange(valid_from, valid_to, '[)') WITH &&); requires btree_gist.

**Structured constraint candidates:**

- `class_grading_policies_no_overlap` (exclusion): {"method": "gist", "elements": [{"expression": "class_id", "operator": "="}, {"expression": "tstzrange(valid_from, valid_to, '[)')", "operator": "&&"}], "predicate": null, "requires_extension": "btree_gist"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Effective dates and revocation; no overwrite of historical interval

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** class_id, policy_version_id

## `rubrics`

Reusable evaluation criteria identity

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `title` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** owner_id

## `rubric_versions`

Pinned rubric release

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `rubric_id` | uuid | no | rubrics.id |
| `revision` | integer | no |  |
| `state` | text | no |  draft, published, retired |

**Unique keys:** rubric_id, revision

**Business constraints:** revision >= 1. Trigger: after first publication, freeze definition payload and parent/version identity; allow authorized retirement only; no return to draft.

**Structured constraint candidates:**

- `rubric_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** author, release, retire

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** rubric_id

## `rubric_criteria`

Criteria within rubric release

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `rubric_version_id` | uuid | no | rubric_versions.id |
| `title` | text | no |  |
| `max_points` | numeric(18,6) | no |  |
| `position` | integer | no |  |

**Unique keys:** See business constraints.

**Business constraints:** position >= 1. max_points >= 0.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** rubric_version_id

## `gradebook_items`

One graded work column, source explicitly typed

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `class_id` | uuid | no | classes.id |
| `assignment_id` | uuid | yes | assignments.id |
| `administration_id` | uuid | yes | assessment_administrations.id |
| `activity_id` | uuid | yes | activities.id |
| `title` | text | no |  |
| `category` | text | no |  |
| `max_points` | numeric(18,6) | yes |  |
| `weight` | numeric(18,6) | yes |  |
| `rubric_version_id` | uuid | yes | rubric_versions.id |

**Unique keys:** See business constraints.

**Business constraints:** max_points >= 0 when supplied. weight >= 0 when supplied. At most one of assignment, administration or activity; none means instructor-defined work.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** class_id, assignment_id, administration_id, activity_id, rubric_version_id

## `evaluations`

Authoritative gradebook result identity

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `item_id` | uuid | no | gradebook_items.id |
| `class_enrollment_id` | uuid | no | class_enrollments.id |

**Unique keys:** item_id, class_enrollment_id

**Business constraints:** See cross-domain invariants.

**Verbs:** record, release, amend

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** item_id, class_enrollment_id

## `evaluation_revisions`

Score, feedback and source evidence

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `evaluation_id` | uuid | no | evaluations.id |
| `revision` | integer | no |  |
| `submission_revision_id` | uuid | yes | submission_revisions.id |
| `assessment_result_id` | uuid | yes | assessment_results.id |
| `points` | numeric(18,6) | yes |  |
| `level` | text | yes |  |
| `feedback` | text | yes |  |
| `state` | text | no |  draft, finalized, voided |
| `evaluator_id` | uuid | yes | persons.id |
| `recorded_at` | timestamptz | no |  |
| `disposition` | text | no |  scored, missing, excused, ungraded, feedback_only |
| `released_at` | timestamptz | yes |  |
| `override_reason` | text | yes |  |

**Unique keys:** evaluation_id, revision

**Business constraints:** revision >= 1. points >= 0 when supplied. At least one score, level or feedback for finalized evaluation; only one source evidence reference. Transaction validates submission/assessment evidence belongs to the gradebook item, same learner and Class; finalized scores must follow pinned rubric/scale/policy including explicit extra-credit policy. Scored requires valid score or level; missing/excused/ungraded must not masquerade as zero; override requires actor and reason; release only finalized revisions.

**Structured constraint candidates:**

- `evaluation_revisions_state_allowed` (check): {"expression": "state IN ('draft', 'finalized', 'voided')"}
- `evaluation_revisions_disposition_allowed` (check): {"expression": "disposition IN ('scored', 'missing', 'excused', 'ungraded', 'feedback_only')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** evaluation_id, submission_revision_id, assessment_result_id, evaluator_id

## `rubric_scores`

Criterion scores in evaluation

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `evaluation_revision_id` | uuid | no | evaluation_revisions.id |
| `criterion_id` | uuid | no | rubric_criteria.id |
| `points` | numeric(18,6) | no |  |
| `feedback` | text | yes |  |

**Unique keys:** evaluation_revision_id, criterion_id

**Business constraints:** points >= 0.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** evaluation_revision_id, criterion_id

## `competency_evidence`

Evidence from evaluated work

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `class_enrollment_id` | uuid | no | class_enrollments.id |
| `competency_version_id` | uuid | no | competency_versions.id |
| `evaluation_revision_id` | uuid | no | evaluation_revisions.id |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** class_enrollment_id, competency_version_id, evaluation_revision_id

## `competency_determinations`

Authorized mastery decision

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `class_enrollment_id` | uuid | no | class_enrollments.id |
| `competency_version_id` | uuid | no | competency_versions.id |
| `state` | text | no |  not_assessed, developing, proficient, mastered |
| `actor_id` | uuid | no | persons.id |
| `decided_at` | timestamptz | no |  |
| `supersedes_id` | uuid | yes | competency_determinations.id |
| `is_current` | boolean | no |  default true |

**Unique keys:** supersedes_id; class_enrollment_id, competency_version_id, id

**Business constraints:** Partial UNIQUE(class_enrollment_id,competency_version_id) WHERE is_current. One root per business key via partial UNIQUE WHERE supersedes_id IS NULL. Correction transaction locks current row, clears current flag, inserts successor with same business key; forbid forks, cycles, in-place evidence edits and orphaned chains. Atomic correction locks the head, changes only its current flag and inserts a successor with the same business key; reject cycles and changes to immutable evidence. Partial uniqueness alone guarantees at most one, not existence of a current head; transaction/deferred verification required.

**Structured constraint candidates:**

- `competency_determinations_one_root` (partial_unique): {"columns": ["class_enrollment_id", "competency_version_id"], "predicate": "supersedes_id IS NULL"}
- `competency_determinations_one_current` (partial_unique): {"columns": ["class_enrollment_id", "competency_version_id"], "predicate": "is_current"}
- `competency_determinations_not_self_superseding` (check): {"expression": "supersedes_id IS NULL OR supersedes_id <> id"}
- `competency_determinations_predecessor_same_key` (foreign_key): {"columns": ["class_enrollment_id", "competency_version_id", "supersedes_id"], "target_table": "competency_determinations", "target_columns": ["class_enrollment_id", "competency_version_id", "id"]}
- `competency_determinations_state_allowed` (check): {"expression": "state IN ('not_assessed', 'developing', 'proficient', 'mastered')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Immutable decision payload; atomic current-head replacement; retained predecessor lineage.

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** class_enrollment_id, competency_version_id, actor_id, supersedes_id

## `class_outcomes`

Independent grade/completion/pass decisions

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `class_enrollment_id` | uuid | no | class_enrollments.id |
| `kind` | text | no |  grade, completion, pass_fail, mastery_summary |
| `result` | jsonb | no |  |
| `policy_version_id` | uuid | yes | grading_policy_versions.id |
| `actor_id` | uuid | no | persons.id |
| `decided_at` | timestamptz | no |  |
| `supersedes_id` | uuid | yes | class_outcomes.id |
| `is_current` | boolean | no |  default true |
| `completion_policy_version_id` | uuid | yes | completion_policy_versions.id |

**Unique keys:** supersedes_id; class_enrollment_id, kind, id; class_enrollment_id, id

**Business constraints:** kind in grade, completion, pass_fail, mastery_summary; typed result schema per kind. Partial UNIQUE(class_enrollment_id,kind) WHERE is_current. One root per business key via partial UNIQUE WHERE supersedes_id IS NULL. Correction transaction locks current row, clears current flag, inserts successor with same business key; forbid forks, cycles, in-place evidence edits and orphaned chains. Completion decisions pin applicable completion policy where configured; grades pin grading policy; neither implies formal credit. Atomic correction locks the head, changes only its current flag and inserts a successor with the same business key; reject cycles and changes to immutable evidence. Partial uniqueness alone guarantees at most one, not existence of a current head; transaction/deferred verification required.

**Structured constraint candidates:**

- `class_outcomes_one_root` (partial_unique): {"columns": ["class_enrollment_id", "kind"], "predicate": "supersedes_id IS NULL"}
- `class_outcomes_one_current` (partial_unique): {"columns": ["class_enrollment_id", "kind"], "predicate": "is_current"}
- `class_outcomes_not_self_superseding` (check): {"expression": "supersedes_id IS NULL OR supersedes_id <> id"}
- `class_outcomes_predecessor_same_key` (foreign_key): {"columns": ["class_enrollment_id", "kind", "supersedes_id"], "target_table": "class_outcomes", "target_columns": ["class_enrollment_id", "kind", "id"]}
- `class_outcomes_kind_allowed` (check): {"expression": "kind IN ('grade', 'completion', 'pass_fail', 'mastery_summary')"}

**Verbs:** determine, finalize, correct

**History:** Immutable decision payload; atomic current-head replacement; retained predecessor lineage.

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** class_enrollment_id, policy_version_id, actor_id, supersedes_id

## `credential_definitions`

General credential identity

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `issuer_id` | uuid | no | organizations.id |
| `title` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** issuer_id

## `credential_versions`

Published credential requirements

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `definition_id` | uuid | no | credential_definitions.id |
| `revision` | integer | no |  |
| `requirements` | jsonb | no |  |
| `state` | text | no |  draft, published, retired |

**Unique keys:** definition_id, revision

**Business constraints:** revision >= 1. Trigger: after first publication, freeze definition payload and parent/version identity; allow authorized retirement only; no return to draft.

**Structured constraint candidates:**

- `credential_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** author, release, retire

**History:** Immutable after release; new revision for changes

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** definition_id

## `credential_issuances`

Issued credential snapshot

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `credential_version_id` | uuid | no | credential_versions.id |
| `person_id` | uuid | no | persons.id |
| `issued_by` | uuid | no | persons.id |
| `issued_at` | timestamptz | no |  |
| `snapshot` | jsonb | no |  |
| `revoked_at` | timestamptz | yes |  |
| `issuer_id` | uuid | no | organizations.id |
| `verification_code` | text | no |  |

**Unique keys:** verification_code

**Business constraints:** Authorized issuer matches credential definition and applicable scope; globally unique verification code; revocation recorded.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** credential_version_id, person_id, issued_by

## `credential_outcome_evidence`

Outcome supporting issuance

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `issuance_id` | uuid | no | credential_issuances.id |
| `outcome_id` | uuid | no | class_outcomes.id |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** issuance_id, outcome_id

## `study_groups`

Learner collaboration scope

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `class_id` | uuid | no | classes.id |
| `title` | text | no |  |
| `state` | text | no |  active, closed |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Structured constraint candidates:**

- `study_groups_state_allowed` (check): {"expression": "state IN ('active', 'closed')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** class_id

## `study_group_members`

Group roster

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `group_id` | uuid | no | study_groups.id |
| `class_enrollment_id` | uuid | no | class_enrollments.id |

**Unique keys:** group_id, class_enrollment_id

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** group_id, class_enrollment_id

## `study_group_posts`

Collaborative message

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `group_id` | uuid | no | study_groups.id |
| `author_id` | uuid | no | persons.id |
| `body` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** See cross-domain invariants.

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** group_id, author_id

## `registration_windows`

Enrollment availability, no Class duplicate

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `deployment_id` | uuid | no | deployments.id |
| `class_id` | uuid | yes | classes.id |
| `opens_at` | timestamptz | no |  |
| `closes_at` | timestamptz | yes |  |
| `capacity` | integer | yes |  |
| `eligibility` | jsonb | no |  |
| `state` | text | no |  draft, open, closed, cancelled |

**Unique keys:** See business constraints.

**Business constraints:** capacity >= 0 when supplied. Close after open; class if present must match deployment.

**Structured constraint candidates:**

- `registration_windows_class_deployment` (foreign_key): {"columns": ["class_id", "deployment_id"], "target_table": "classes", "target_columns": ["id", "deployment_id"]}
- `registration_windows_state_allowed` (check): {"expression": "state IN ('draft', 'open', 'closed', 'cancelled')"}

**Verbs:** Domain-specific operations only; see invariants and verification plan.

**History:** Stable identity; audit consequential changes; preserve evidence and applicable retention

**Security:** Owner and resource scope; deny by default; no implicit relationship access

**Index candidates:** deployment_id, class_id

## `learner_track_selections`

Effective-dated learner choice of an approved pathway

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `class_enrollment_id` | uuid | no | class_enrollments.id |
| `track_adoption_id` | uuid | no | track_adoptions.id |
| `selected_by` | uuid | no | persons.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |
| `reason` | text | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** Nonoverlapping selection periods per Class enrollment; authorized track adoption matches Class curriculum; preserve switching history and submitted work.

**Verbs:** select, switch

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** class_enrollment_id, track_adoption_id, selected_by

## `learner_requirement_assignments`

Required foundation or refresher learning for a participant

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `enrollment_id` | uuid | no | enrollments.id |
| `requirement_id` | uuid | no | learning_requirements.id |
| `assigned_by` | uuid | yes | persons.id |
| `due_at` | timestamptz | yes |  |
| `state` | text | no |  assigned, satisfied, waived, expired, cancelled |
| `outcome_id` | uuid | yes | class_outcomes.id |

**Unique keys:** See business constraints.

**Business constraints:** Satisfaction must reference eligible evidence for same learner; waiver requires authorized decision and reason in audit.

**Structured constraint candidates:**

- `learner_requirement_assignments_state_allowed` (check): {"expression": "state IN ('assigned', 'satisfied', 'waived', 'expired', 'cancelled')"}

**Verbs:** assign, satisfy, waive, renew

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** enrollment_id, requirement_id, assigned_by, outcome_id

## `session_delivery_runs`

Actual execution attempt of a scheduled session

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `session_id` | uuid | no | class_sessions.id |
| `facilitator_id` | uuid | no | persons.id |
| `state` | text | no |  ready, running, ended, cancelled |
| `started_at` | timestamptz | yes |  |
| `ended_at` | timestamptz | yes |  |
| `pairing_digest` | text | yes |  |
| `pairing_expires_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** One running run per session; facilitator authorized for session; pairing secret digest only; ends after start.

**Structured constraint candidates:**

- `session_delivery_runs_state_allowed` (check): {"expression": "state IN ('ready', 'running', 'ended', 'cancelled')"}

**Verbs:** start, end, cancel

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** session_id, facilitator_id

## `session_device_connections`

Authorized device connection for a participant

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `run_id` | uuid | no | session_delivery_runs.id |
| `participant_id` | uuid | no | session_participants.id |
| `client_id` | uuid | no |  |
| `connected_at` | timestamptz | no |  |
| `disconnected_at` | timestamptz | yes |  |

**Unique keys:** run_id, client_id, connected_at

**Business constraints:** Participant belongs to same session; connection is not attendance; revoke on run end.

**Verbs:** pair, disconnect

**History:** Stable record; audit consequential changes.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** run_id, participant_id

## `session_control_events`

Ordered facilitator playback and control commands

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `run_id` | uuid | no | session_delivery_runs.id |
| `actor_id` | uuid | no | persons.id |
| `sequence` | bigint | no |  |
| `command` | text | no |  play, pause, seek, release, close, advance, end |
| `asset_id` | uuid | yes | assets.id |
| `position_seconds` | numeric(18,6) | yes |  |
| `occurred_at` | timestamptz | no |  |
| `request_key` | uuid | no |  |

**Unique keys:** run_id, sequence; run_id, request_key

**Business constraints:** Sequence positive; verify content rights and command authorization; nonnegative playback position.

**Structured constraint candidates:**

- `session_control_events_command_allowed` (check): {"expression": "command IN ('play', 'pause', 'seek', 'release', 'close', 'advance', 'end')"}

**Verbs:** record

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** run_id, actor_id, asset_id

## `session_activity_releases`

Explicit in-room release of pinned activity or prompt

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `run_id` | uuid | no | session_delivery_runs.id |
| `session_activity_id` | uuid | yes | session_activities.id |
| `released_by` | uuid | no | persons.id |
| `prompt` | jsonb | no |  |
| `released_at` | timestamptz | no |  |
| `closed_at` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** Session activity belongs to run session; freeze prompt after release; close after release.

**Verbs:** release, close

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** run_id, session_activity_id, released_by

## `session_activity_responses`

Individual or assisted response to released activity

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `release_id` | uuid | no | session_activity_releases.id |
| `participant_id` | uuid | no | session_participants.id |
| `recorded_by` | uuid | no | persons.id |
| `client_submission_id` | uuid | no |  |
| `response` | jsonb | no |  |
| `assisted` | boolean | no |  |
| `submitted_at` | timestamptz | no |  |

**Unique keys:** release_id, participant_id, client_submission_id

**Business constraints:** Participant belongs to release run session; response not attendance or mastery; record assistance provenance.

**Verbs:** respond, record assistance

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** release_id, participant_id, recorded_by

## `session_presence_evidence`

Independent presence evidence supporting attendance decision

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `run_id` | uuid | no | session_delivery_runs.id |
| `participant_id` | uuid | no | session_participants.id |
| `asserted_by` | uuid | no | persons.id |
| `kind` | text | no |  observed, check_in, check_out, assisted |
| `occurred_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Participant belongs to session; observation distinct from device connection; correction uses attendance decision, not deletion.

**Structured constraint candidates:**

- `session_presence_evidence_kind_allowed` (check): {"expression": "kind IN ('observed', 'check_in', 'check_out', 'assisted')"}

**Verbs:** attest

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** run_id, participant_id, asserted_by

## `assessment_form_groups`

Ordered sections of a pinned assessment version (not instructional Sections)

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `assessment_version_id` | uuid | no | assessment_versions.id |
| `title` | text | no |  |
| `position` | integer | no |  |
| `rules` | jsonb | no |  |

**Unique keys:** assessment_version_id, position; assessment_version_id, id

**Business constraints:** position >= 1; immutable when assessment released.

**Verbs:** define

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** assessment_version_id

## `assessment_attempt_items`

Exact item order and points administered to a learner

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `attempt_id` | uuid | no | assessment_attempts.id |
| `item_version_id` | uuid | no | item_versions.id |
| `position` | integer | no |  |
| `max_points` | numeric(18,6) | no |  |
| `version_item_id` | uuid | yes | assessment_version_items.id |

**Unique keys:** attempt_id, position

**Business constraints:** Pinned item is eligible in administration version; position >= 1; max_points >= 0; freeze on delivery. If fixed-form item supplied, match item_version and administration version; adaptive selection must have an authorized selection basis.

**Verbs:** administer

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** attempt_id, item_version_id

## `assessment_accommodation_decisions`

Authorized assessment-specific accommodation

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `administration_id` | uuid | no | assessment_administrations.id |
| `class_enrollment_id` | uuid | no | class_enrollments.id |
| `accommodation_id` | uuid | yes | accommodations.id |
| `approved_by` | uuid | no | persons.id |
| `decision` | text | no |  approved, denied, revoked |
| `configuration` | jsonb | no |  |
| `decided_at` | timestamptz | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Same learner/Class scope; accommodation does not expose health evidence to graders; apply before attempt or authorized amendment.

**Structured constraint candidates:**

- `assessment_accommodation_decisions_decision_allowed` (check): {"expression": "decision IN ('approved', 'denied', 'revoked')"}

**Verbs:** approve, deny, revoke

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** administration_id, class_enrollment_id, accommodation_id, approved_by

## `class_outcome_evidence`

Pinned evidence used for a finalized general learning outcome

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `outcome_id` | uuid | no | class_outcomes.id |
| `evaluation_revision_id` | uuid | yes | evaluation_revisions.id |
| `attendance_id` | uuid | yes | session_attendance.id |
| `competency_determination_id` | uuid | yes | competency_determinations.id |
| `activity_completion_id` | uuid | yes | activity_completions.id |

**Unique keys:** See business constraints.

**Business constraints:** Exactly one evidence source; same learner/Class; finalized eligible source only; no duplicate source per outcome. Evidence must be frozen when outcome finalized; completion policy must be distinguishable from grading policy.

**Verbs:** pin

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** outcome_id, evaluation_revision_id, attendance_id, competency_determination_id, activity_completion_id

## `learner_competency_decisions`

Cross-Class competency recognition for the learner

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `person_id` | uuid | no | persons.id |
| `competency_version_id` | uuid | no | competency_versions.id |
| `issuer_id` | uuid | no | organizations.id |
| `actor_id` | uuid | no | persons.id |
| `state` | text | no |  developing, proficient, mastered, revoked |
| `decided_at` | timestamptz | no |  |
| `supersedes_id` | uuid | yes | learner_competency_decisions.id |
| `is_current` | boolean | no |  |

**Unique keys:** supersedes_id; person_id, competency_version_id, issuer_id, id

**Business constraints:** One current decision per person/competency/issuer; no fork or cycle; evidence same person. Atomic correction locks the head, changes only its current flag and inserts a successor with the same business key; reject cycles and changes to immutable evidence. Partial uniqueness alone guarantees at most one, not existence of a current head; transaction/deferred verification required.

**Structured constraint candidates:**

- `learner_competency_decisions_one_root` (partial_unique): {"columns": ["person_id", "competency_version_id", "issuer_id"], "predicate": "supersedes_id IS NULL"}
- `learner_competency_decisions_one_current` (partial_unique): {"columns": ["person_id", "competency_version_id", "issuer_id"], "predicate": "is_current"}
- `learner_competency_decisions_not_self_superseding` (check): {"expression": "supersedes_id IS NULL OR supersedes_id <> id"}
- `learner_competency_decisions_predecessor_same_key` (foreign_key): {"columns": ["person_id", "competency_version_id", "issuer_id", "supersedes_id"], "target_table": "learner_competency_decisions", "target_columns": ["person_id", "competency_version_id", "issuer_id", "id"]}
- `learner_competency_decisions_state_allowed` (check): {"expression": "state IN ('developing', 'proficient', 'mastered', 'revoked')"}

**Verbs:** recognize, correct, revoke

**History:** Immutable decision payload; atomic current-head replacement; retained predecessor lineage.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** person_id, competency_version_id, issuer_id, actor_id, supersedes_id

## `learner_competency_sources`

Class evidence adopted into a cross-Class determination

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `decision_id` | uuid | no | learner_competency_decisions.id |
| `source_id` | uuid | no | competency_determinations.id |

**Unique keys:** decision_id, source_id

**Business constraints:** Source same person; version compatible via approved equivalence.

**Verbs:** adopt evidence

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** decision_id, source_id

## `participation_visits`

Optional walk-in or open attendance outside registered Class participation

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `deployment_id` | uuid | no | deployments.id |
| `session_id` | uuid | yes | class_sessions.id |
| `person_id` | uuid | yes | persons.id |
| `recorded_by` | uuid | yes | persons.id |
| `occurred_at` | timestamptz | no |  |
| `count` | integer | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Positive count; identified visit count must be one; session if supplied belongs to deployment; anonymous attendance counts never imply unique learners, grades, credits or registration.

**Verbs:** record, correct

**History:** Append-only evidence; corrections preserve predecessor and actor; retention policy applies.

**Security:** Restricted: explicit purpose and scoped access; audited reads; not available through general reporting.

**Index candidates:** deployment_id, session_id, person_id, recorded_by

## `completion_policy_versions`

Published completion and participation criteria independent of grade/credit

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `owner_id` | uuid | no | organizations.id |
| `code` | text | no |  |
| `revision` | integer | no |  |
| `rules` | jsonb | no |  |
| `state` | text | no |  draft, published, retired |

**Unique keys:** owner_id, code, revision

**Business constraints:** revision >= 1; freeze after publication; explicit attendance, activity, mastery and assessment criteria.

**Structured constraint candidates:**

- `completion_policy_versions_state_allowed` (check): {"expression": "state IN ('draft', 'published', 'retired')"}

**Verbs:** publish, retire

**History:** Immutable after release; new revision for changed definition; retirement does not rewrite evidence.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** owner_id

## `class_completion_policies`

Effective applicable completion policy

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `class_id` | uuid | no | classes.id |
| `policy_version_id` | uuid | no | completion_policy_versions.id |
| `valid_from` | timestamptz | no |  |
| `valid_to` | timestamptz | yes |  |

**Unique keys:** See business constraints.

**Business constraints:** Nonoverlapping effective periods per Class; approved version only.

**Verbs:** assign, replace

**History:** Stable record; audit consequential changes.

**Security:** Owner and resource scope; deny by default.

**Index candidates:** class_id, policy_version_id

## `submission_annotations`

Instructor feedback anchored to a submitted revision

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `submission_revision_id` | uuid | no | submission_revisions.id |
| `author_id` | uuid | no | persons.id |
| `anchor` | jsonb | no |  |
| `comment` | text | no |  |

**Unique keys:** See business constraints.

**Business constraints:** Anchor must resolve against exact submitted revision, not mutable latest work; scoped release/visibility.

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** submission_revision_id, author_id

## `study_group_sessions`

Study group meeting linked to common calendar event

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `group_id` | uuid | no | study_groups.id |
| `event_id` | uuid | no | calendar_events.id |
| `agenda` | text | yes |  |

**Unique keys:** event_id

**Business constraints:** Calendar event is scheduling truth; authorized group participants only.

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** group_id, event_id

## `study_group_attendance`

Observed study group participation

| Column | Type | Nullable | Reference / vocabulary |
|---|---|---|---|
| `id` | uuid | no |  PK |
| `created_at` | timestamptz | no |  default now() |
| `session_id` | uuid | no | study_group_sessions.id |
| `member_id` | uuid | no | study_group_members.id |
| `recorded_by` | uuid | no | persons.id |
| `state` | text | no |  present, absent, excused |

**Unique keys:** session_id, member_id

**Business constraints:** Member must belong to session group; RSVP via calendar participants; observed attendance distinct.

**Structured constraint candidates:**

- `study_group_attendance_state_allowed` (check): {"expression": "state IN ('present', 'absent', 'excused')"}

**Verbs:** See business transactions and verification plan

**History:** Stable business identity; audited changes

**Security:** Scoped authority; deny by default

**Index candidates:** session_id, member_id, recorded_by

