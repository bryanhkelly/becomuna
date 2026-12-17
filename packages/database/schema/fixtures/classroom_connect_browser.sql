-- Disposable browser regression only. Builds on study_groups_browser.sql and
-- session_attendance_browser.sql. One in-progress facilitated session with an
-- activity plan, confirmed room reservation, site device policy, and checked-in
-- supervision duty so the facilitator console and Classroom Connect can pair.
BEGIN;

INSERT INTO spaces(
  id, site_id, name, capacity, kind, status
) VALUES (
  '1000000d-0000-4000-8000-000000000010',
  '10000000-0000-4000-8000-000000002001',
  'Browser facilitated room',
  24,
  'classroom',
  'active'
);

INSERT INTO site_device_policies(
  id, site_id, revision, shared_device_required, managed_assessments_required,
  idle_timeout_minutes, allowed_categories, approved_by, valid_from
) VALUES (
  '1000000d-0000-4000-8000-000000000011',
  '10000000-0000-4000-8000-000000002001',
  1,
  false,
  false,
  30,
  '["phone","tablet","laptop"]',
  '10000000-0000-4000-8000-000000001003',
  now() - interval '1 day'
);

INSERT INTO classes(
  id, deployment_id, title, state, delivery_mode, starts_at, ends_at
) VALUES (
  '1000000d-0000-4000-8000-000000000001',
  '1000000b-0000-4000-8000-000000000005',
  'Browser facilitated connect',
  'active',
  'facilitated',
  now() - interval '1 day',
  now() + interval '30 days'
);

INSERT INTO staff_assignments(id, operation_id, person_id, role, valid_from)
VALUES (
  '1000000d-0000-4000-8000-000000000012',
  '10000000-0000-4000-8000-000000003001',
  '10000000-0000-4000-8000-000000001003',
  'teacher',
  now() - interval '1 hour'
);

INSERT INTO class_staff_assignments(
  id, class_id, person_id, role, valid_from
) VALUES (
  '1000000d-0000-4000-8000-000000000014',
  '1000000d-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000001003',
  'teacher',
  now() - interval '1 hour'
);

INSERT INTO class_enrollments(
  id, class_id, enrollment_id, person_id, state, credit_mode, starts_at,
  deployment_id, operation_id
) VALUES (
  '1000000d-0000-4000-8000-000000000013',
  '1000000d-0000-4000-8000-000000000001',
  '1000000b-0000-4000-8000-000000000009',
  '10000000-0000-4000-8000-000000001001',
  'active',
  'noncredit',
  now() - interval '1 hour',
  '1000000b-0000-4000-8000-000000000005',
  '10000000-0000-4000-8000-000000003001'
);

INSERT INTO courses(id, publisher_id, title)
VALUES (
  '1000000d-0000-4000-8000-000000000020',
  '10000000-0000-4000-8000-000000000013',
  'Browser connect course'
);

INSERT INTO course_versions(
  id, course_id, revision, title, state, published_at
) VALUES (
  '1000000d-0000-4000-8000-000000000021',
  '1000000d-0000-4000-8000-000000000020',
  1,
  'Browser connect v1',
  'published',
  now() - interval '1 day'
);

INSERT INTO course_units(id, course_version_id, title, position)
VALUES (
  '1000000d-0000-4000-8000-000000000022',
  '1000000d-0000-4000-8000-000000000021',
  'Unit',
  1
);

INSERT INTO lessons(id, unit_id, title, position)
VALUES (
  '1000000d-0000-4000-8000-000000000023',
  '1000000d-0000-4000-8000-000000000022',
  'Lesson',
  1
);

INSERT INTO activities(
  id, lesson_id, title, kind, position, configuration
) VALUES (
  '1000000d-0000-4000-8000-000000000024',
  '1000000d-0000-4000-8000-000000000023',
  'Browser discussion',
  'discussion',
  1,
  '{}'
);

INSERT INTO content_manifests(
  id, course_version_id, digest, approved_by, published_at
) VALUES (
  '1000000d-0000-4000-8000-000000000025',
  '1000000d-0000-4000-8000-000000000021',
  repeat('b', 64),
  '10000000-0000-4000-8000-000000001003',
  now() - interval '1 day'
);

INSERT INTO publication_review_decisions(
  id, course_version_id, reviewer_id, decision, claim_key, decided_at
) VALUES (
  '1000000d-0000-4000-8000-000000000026',
  '1000000d-0000-4000-8000-000000000021',
  '10000000-0000-4000-8000-000000001003',
  'approved',
  'browser-connect',
  now() - interval '1 day'
);

INSERT INTO course_adoptions(
  id, operation_id, course_version_id, approved_by, valid_from
) VALUES (
  '1000000d-0000-4000-8000-000000000027',
  '10000000-0000-4000-8000-000000003001',
  '1000000d-0000-4000-8000-000000000021',
  '10000000-0000-4000-8000-000000001003',
  now() - interval '1 day'
);

INSERT INTO class_curriculum_adoptions(id, class_id, adoption_id, valid_from)
VALUES (
  '1000000d-0000-4000-8000-000000000028',
  '1000000d-0000-4000-8000-000000000001',
  '1000000d-0000-4000-8000-000000000027',
  now() - interval '1 day'
);

INSERT INTO calendar_events(
  id, calendar_id, title, kind, starts_at, ends_at, state
) VALUES (
  '1000000d-0000-4000-8000-000000000060',
  '1000000a-0000-4000-8000-000000003001',
  'Browser plan sync',
  'instruction',
  now() + interval '2 hours',
  now() + interval '3 hours',
  'scheduled'
);

INSERT INTO class_sessions(
  id, class_id, delivery_mode, event_id, state
) VALUES (
  '1000000d-0000-4000-8000-000000000061',
  '1000000d-0000-4000-8000-000000000001',
  'facilitated',
  '1000000d-0000-4000-8000-000000000060',
  'scheduled'
);

INSERT INTO session_staff(id, session_id, person_id, role)
VALUES (
  '1000000d-0000-4000-8000-000000000062',
  '1000000d-0000-4000-8000-000000000061',
  '10000000-0000-4000-8000-000000001003',
  'facilitator'
);

INSERT INTO resource_reservations(
  id, event_id, space_id, starts_at, ends_at, state
)
SELECT
  '1000000d-0000-4000-8000-000000000063',
  id,
  '1000000d-0000-4000-8000-000000000010',
  starts_at,
  ends_at,
  'confirmed'
FROM calendar_events
WHERE id = '1000000d-0000-4000-8000-000000000060';

INSERT INTO calendar_events(
  id, calendar_id, title, kind, starts_at, ends_at, state
) VALUES (
  '1000000d-0000-4000-8000-000000000030',
  '1000000a-0000-4000-8000-000000003001',
  'Browser classroom connect',
  'instruction',
  now() - interval '15 minutes',
  now() + interval '45 minutes',
  'scheduled'
);

INSERT INTO class_sessions(
  id, class_id, delivery_mode, event_id, state, actual_start
) VALUES (
  '1000000d-0000-4000-8000-000000000031',
  '1000000d-0000-4000-8000-000000000001',
  'facilitated',
  '1000000d-0000-4000-8000-000000000030',
  'in_progress',
  now() - interval '10 minutes'
);

INSERT INTO session_staff(id, session_id, person_id, role)
VALUES (
  '1000000d-0000-4000-8000-000000000032',
  '1000000d-0000-4000-8000-000000000031',
  '10000000-0000-4000-8000-000000001003',
  'facilitator'
);

INSERT INTO session_participants(id, session_id, class_enrollment_id)
VALUES (
  '1000000d-0000-4000-8000-000000000033',
  '1000000d-0000-4000-8000-000000000031',
  '1000000d-0000-4000-8000-000000000013'
);

INSERT INTO session_activities(id, session_id, activity_id, position)
VALUES (
  '1000000d-0000-4000-8000-000000000034',
  '1000000d-0000-4000-8000-000000000031',
  '1000000d-0000-4000-8000-000000000024',
  1
);

INSERT INTO resource_reservations(
  id, event_id, space_id, starts_at, ends_at, state
)
SELECT
  '1000000d-0000-4000-8000-000000000035',
  id,
  '1000000d-0000-4000-8000-000000000010',
  starts_at,
  ends_at,
  'confirmed'
FROM calendar_events
WHERE id = '1000000d-0000-4000-8000-000000000030';

INSERT INTO supervision_blocks(id, operation_id, event_id, space_id)
VALUES (
  '1000000d-0000-4000-8000-000000000040',
  '10000000-0000-4000-8000-000000003001',
  '1000000d-0000-4000-8000-000000000030',
  '1000000d-0000-4000-8000-000000000010'
);

INSERT INTO supervision_staff(
  id, block_id, person_id, role, staff_assignment_id, operation_id,
  assigned_by, assigned_at
) VALUES (
  '1000000d-0000-4000-8000-000000000041',
  '1000000d-0000-4000-8000-000000000040',
  '10000000-0000-4000-8000-000000001003',
  'primary',
  '1000000d-0000-4000-8000-000000000012',
  '10000000-0000-4000-8000-000000003001',
  '10000000-0000-4000-8000-000000001003',
  now() - interval '1 hour'
);

INSERT INTO supervision_duty_events(
  id, block_id, person_id, kind, occurred_at, recorded_by,
  supervision_staff_id, staff_assignment_id, request_key
) VALUES (
  '1000000d-0000-4000-8000-000000000042',
  '1000000d-0000-4000-8000-000000000040',
  '10000000-0000-4000-8000-000000001003',
  'check_in',
  now() - interval '20 minutes',
  '10000000-0000-4000-8000-000000001003',
  '1000000d-0000-4000-8000-000000000041',
  '1000000d-0000-4000-8000-000000000012',
  '1000000d-0000-4000-8000-000000000043'
);

INSERT INTO session_delivery_runs(
  id, session_id, delivery_mode, facilitator_id, state, started_at
) VALUES (
  '1000000d-0000-4000-8000-000000000050',
  '1000000d-0000-4000-8000-000000000031',
  'facilitated',
  '10000000-0000-4000-8000-000000001003',
  'running',
  now() - interval '10 minutes'
);

SELECT becomuna_auth.ensure_role_permission(
  ra.role_id,
  'manage_supervision'
)
FROM role_assignments ra
WHERE ra.id = '10000006-0000-4000-8000-000000001003';

COMMIT;