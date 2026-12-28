-- Browser regression seed (scripts/classroom-connect-browser-seed.mjs).
-- Layers on study_groups_browser.sql and session_attendance_browser.sql.
-- In-progress facilitated session with plan and supervision block; duty
-- check-in and run open are exercised in the browser regression itself.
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
), (
  -- The teacher also facilitates these sessions. Rescheduling requires each
  -- session's staff to hold the same role on the class.
  '1000000d-0000-4000-8000-000000000017',
  '1000000d-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000001003',
  'facilitator',
  now() - interval '1 hour'
);

INSERT INTO staff_assignments(id, operation_id, person_id, role, valid_from)
VALUES (
  '1000000d-0000-4000-8000-000000000015',
  '10000000-0000-4000-8000-000000003001',
  '10000000-0000-4000-8000-000000001004',
  'facilitator',
  now() - interval '1 hour'
);

INSERT INTO class_staff_assignments(
  id, class_id, person_id, role, valid_from
) VALUES (
  '1000000d-0000-4000-8000-000000000016',
  '1000000d-0000-4000-8000-000000000001',
  '10000000-0000-4000-8000-000000001004',
  'facilitator',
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

-- A synthetic minor in the same Class, released only to a verified collector.
-- Ruth Guardian holds instruction care authority and a pickup authorization.
INSERT INTO persons(id, given_name, family_name, status)
VALUES (
  '1000000d-0000-4000-8000-000000000070',
  'Theo',
  'Minor',
  'active'
);

INSERT INTO person_operation_profiles(
  id, person_id, operation_id, display_name, birth_date
) VALUES (
  '1000000d-0000-4000-8000-000000000071',
  '1000000d-0000-4000-8000-000000000070',
  '10000000-0000-4000-8000-000000003001',
  'Theo Minor',
  (now() - interval '10 years')::date
);

INSERT INTO enrollments(id, person_id, deployment_id, state, starts_at)
VALUES (
  '1000000d-0000-4000-8000-000000000072',
  '1000000d-0000-4000-8000-000000000070',
  '1000000b-0000-4000-8000-000000000005',
  'active',
  now() - interval '1 hour'
);

INSERT INTO class_enrollments(
  id, class_id, enrollment_id, person_id, state, credit_mode, starts_at,
  deployment_id, operation_id
) VALUES (
  '1000000d-0000-4000-8000-000000000073',
  '1000000d-0000-4000-8000-000000000001',
  '1000000d-0000-4000-8000-000000000072',
  '1000000d-0000-4000-8000-000000000070',
  'active',
  'noncredit',
  now() - interval '1 hour',
  '1000000b-0000-4000-8000-000000000005',
  '10000000-0000-4000-8000-000000003001'
);

INSERT INTO guardian_authorities(
  id, guardian_id, dependent_id, scope, verified_by, valid_from
) VALUES (
  '1000000d-0000-4000-8000-000000000074',
  '10000000-0000-4000-8000-000000001005',
  '1000000d-0000-4000-8000-000000000070',
  '{"kind":"care","instruction":true,"conference":true}',
  '10000000-0000-4000-8000-000000001003',
  now() - interval '1 day'
);

INSERT INTO pickup_authorizations(
  id, dependent_id, collector_id, guardian_authority_id, valid_from
) VALUES (
  '1000000d-0000-4000-8000-000000000075',
  '1000000d-0000-4000-8000-000000000070',
  '10000000-0000-4000-8000-000000001005',
  '1000000d-0000-4000-8000-000000000074',
  now() - interval '1 day'
);

-- The room roster lists learners the supervising teacher may record presence
-- for under an explicit, consented, operation-scoped write_presence grant.
-- Ruth Guardian records Theo's instruction consent; Ada's is already current.
INSERT INTO consents(
  id, subject_id, actor_id, purpose, policy_revision, decision, recorded_at,
  is_current, consent_scope_id
) VALUES (
  '1000000d-0000-4000-8000-000000000076',
  '1000000d-0000-4000-8000-000000000070',
  '10000000-0000-4000-8000-000000001005',
  'instruction',
  '2026-01',
  'granted',
  now() - interval '1 hour',
  true,
  '1000000b-0000-4000-8000-00000000000e'
);

-- Room handoff has its own supervised session. A handoff releases the teacher
-- from the room, and only on-duty staff may run and finish the session above.
INSERT INTO spaces(id, site_id, name, capacity, kind, status) VALUES (
  '1000000d-0000-4000-8000-000000000085',
  '10000000-0000-4000-8000-000000002001',
  'Browser handoff room',
  24,
  'classroom',
  'active'
);

INSERT INTO calendar_events(
  id, calendar_id, title, kind, starts_at, ends_at, state
) VALUES (
  '1000000d-0000-4000-8000-000000000080',
  '1000000a-0000-4000-8000-000000003001',
  'Browser room handoff',
  'instruction',
  now() - interval '15 minutes',
  now() + interval '45 minutes',
  'scheduled'
);

INSERT INTO class_sessions(
  id, class_id, delivery_mode, event_id, state, actual_start
) VALUES (
  '1000000d-0000-4000-8000-000000000081',
  '1000000d-0000-4000-8000-000000000001',
  'facilitated',
  '1000000d-0000-4000-8000-000000000080',
  'in_progress',
  now() - interval '10 minutes'
);

INSERT INTO session_staff(id, session_id, person_id, role) VALUES
(
  '1000000d-0000-4000-8000-000000000082',
  '1000000d-0000-4000-8000-000000000081',
  '10000000-0000-4000-8000-000000001003',
  'facilitator'
),
(
  '1000000d-0000-4000-8000-000000000083',
  '1000000d-0000-4000-8000-000000000081',
  '10000000-0000-4000-8000-000000001004',
  'facilitator'
);

INSERT INTO resource_reservations(
  id, event_id, space_id, starts_at, ends_at, state
)
SELECT
  '1000000d-0000-4000-8000-000000000084',
  id,
  '1000000d-0000-4000-8000-000000000085',
  starts_at,
  ends_at,
  'confirmed'
FROM calendar_events
WHERE id = '1000000d-0000-4000-8000-000000000080';

INSERT INTO supervision_blocks(id, operation_id, event_id, space_id) VALUES (
  '1000000d-0000-4000-8000-000000000086',
  '10000000-0000-4000-8000-000000003001',
  '1000000d-0000-4000-8000-000000000080',
  '1000000d-0000-4000-8000-000000000085'
);

INSERT INTO supervision_staff(
  id, block_id, person_id, role, staff_assignment_id, operation_id,
  assigned_by, assigned_at
) VALUES
(
  '1000000d-0000-4000-8000-000000000087',
  '1000000d-0000-4000-8000-000000000086',
  '10000000-0000-4000-8000-000000001003',
  'primary',
  '1000000d-0000-4000-8000-000000000012',
  '10000000-0000-4000-8000-000000003001',
  '10000000-0000-4000-8000-000000001003',
  now() - interval '1 hour'
),
(
  '1000000d-0000-4000-8000-000000000088',
  '1000000d-0000-4000-8000-000000000086',
  '10000000-0000-4000-8000-000000001004',
  'backup',
  '1000000d-0000-4000-8000-000000000015',
  '10000000-0000-4000-8000-000000003001',
  '10000000-0000-4000-8000-000000001004',
  now() - interval '1 hour'
);

SELECT becomuna_auth.ensure_role_permission(ra.role_id, 'write_presence')
FROM role_assignments ra
WHERE ra.id = '10000006-0000-4000-8000-000000001003';

INSERT INTO individual_access_grants(
  id, subject_id, grantee_id, scope_id, role_assignment_id, permission_id,
  granted_by, purpose, basis, consent_id, valid_from, valid_to
)
SELECT
  grant_row.id,
  grant_row.subject_id,
  ra.person_id,
  ra.scope_id,
  ra.id,
  p.id,
  grant_row.granted_by,
  'instruction',
  'consent',
  grant_row.consent_id,
  now() - interval '1 hour',
  now() + interval '30 days'
FROM (VALUES
  (
    '1000000d-0000-4000-8000-000000000077'::uuid,
    '10000000-0000-4000-8000-000000001001'::uuid,
    '10000000-0000-4000-8000-000000001001'::uuid,
    '1000000b-0000-4000-8000-00000000000f'::uuid
  ),
  (
    '1000000d-0000-4000-8000-000000000078'::uuid,
    '1000000d-0000-4000-8000-000000000070'::uuid,
    '10000000-0000-4000-8000-000000001005'::uuid,
    '1000000d-0000-4000-8000-000000000076'::uuid
  )
) AS grant_row(id, subject_id, granted_by, consent_id)
JOIN role_assignments ra
  ON ra.id = '10000006-0000-4000-8000-000000001003'
JOIN permissions p ON p.code = 'write_presence';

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

-- The reschedule and cancel forms take whole minutes, so their sessions do too.
INSERT INTO calendar_events(
  id, calendar_id, title, kind, starts_at, ends_at, state
) VALUES (
  '1000000d-0000-4000-8000-000000000060',
  '1000000a-0000-4000-8000-000000003001',
  'Browser plan sync',
  'instruction',
  date_trunc('minute', now()) + interval '2 hours',
  date_trunc('minute', now()) + interval '3 hours',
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

-- Scheduled and already started, so the browser regression can open its run.
INSERT INTO class_sessions(
  id, class_id, delivery_mode, event_id, state
) VALUES (
  '1000000d-0000-4000-8000-000000000031',
  '1000000d-0000-4000-8000-000000000001',
  'facilitated',
  '1000000d-0000-4000-8000-000000000030',
  'scheduled'
);

INSERT INTO session_staff(id, session_id, person_id, role)
VALUES (
  '1000000d-0000-4000-8000-000000000032',
  '1000000d-0000-4000-8000-000000000031',
  '10000000-0000-4000-8000-000000001003',
  'facilitator'
);

-- A role assigned to a site resolves no operation, so its workspace lists no
-- facilitated sessions and room handoff, which checks manage_supervision on
-- the operation, is refused. The backup holds the role on the operation too.
INSERT INTO role_assignments(id, person_id, role_id, scope_id, valid_from)
SELECT
  '1000000d-0000-4000-8000-000000000078',
  person_id,
  role_id,
  '10000001-0000-4000-8000-000000003001',
  valid_from
FROM role_assignments
WHERE id = '10000006-0000-4000-8000-000000001004';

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

-- Duty check-in requires a current eligible staffing decision for each
-- supervision assignment. The teacher's is recorded here.
INSERT INTO requirements(id, owner_id, code, title) VALUES (
  '1000000d-0000-4000-8000-000000000070',
  '10000000-0000-4000-8000-000000000013',
  'browser-supervision',
  'Browser supervision eligibility'
);

INSERT INTO requirement_versions(id, requirement_id, revision, criteria, state) VALUES (
  '1000000d-0000-4000-8000-000000000071',
  '1000000d-0000-4000-8000-000000000070',
  1,
  '{}',
  'published'
);

INSERT INTO assets(id, owner_id, storage_key, mime_type, digest, rights_state) VALUES (
  '1000000d-0000-4000-8000-000000000072',
  '10000000-0000-4000-8000-000000000013',
  'browser/supervision-evidence.pdf',
  'application/pdf',
  '0000000000000000000000000000000000000000000000000000000000000000',
  'owned'
);

INSERT INTO documents(id, owner_id, title, classification) VALUES (
  '1000000d-0000-4000-8000-000000000073',
  '10000000-0000-4000-8000-000000000013',
  'Browser eligibility evidence',
  'restricted'
);

INSERT INTO document_versions(id, document_id, revision, asset_id, digest) VALUES (
  '1000000d-0000-4000-8000-000000000074',
  '1000000d-0000-4000-8000-000000000073',
  1,
  '1000000d-0000-4000-8000-000000000072',
  '0000000000000000000000000000000000000000000000000000000000000000'
);

INSERT INTO staffing_eligibility_decisions(
  id, staff_assignment_id, requirement_version_id, evaluated_by, evidence_id,
  decision, evaluated_at, valid_to, is_current
) VALUES
(
  '1000000d-0000-4000-8000-000000000075',
  '1000000d-0000-4000-8000-000000000012',
  '1000000d-0000-4000-8000-000000000071',
  '10000000-0000-4000-8000-000000001003',
  '1000000d-0000-4000-8000-000000000074',
  'eligible',
  now() - interval '1 hour',
  NULL,
  true
);

-- The backup has what an approval needs: a clearance someone else verified and
-- a role that checks learners in. A manager approves them on their record in
-- the browser regression, before they check in for duty.
SELECT becomuna_auth.ensure_role_permission(ra.role_id, 'write_presence')
FROM role_assignments ra
WHERE ra.id = '10000006-0000-4000-8000-000000001004';

INSERT INTO professional_qualifications(
  id, person_id, organization_id, issuer, kind, title, valid_from, state,
  recorded_by, verified_by, verified_at
) VALUES (
  '1000000d-0000-4000-8000-000000000079',
  '10000000-0000-4000-8000-000000001004',
  '10000000-0000-4000-8000-000000000013',
  'Browser state registry',
  'clearance',
  'Browser background check',
  now() - interval '1 year',
  'verified',
  '10000000-0000-4000-8000-000000001003',
  '10000000-0000-4000-8000-000000001003',
  now() - interval '1 day'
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

INSERT INTO supervision_staff(
  id, block_id, person_id, role, staff_assignment_id, operation_id,
  assigned_by, assigned_at
) VALUES (
  '1000000d-0000-4000-8000-000000000042',
  '1000000d-0000-4000-8000-000000000040',
  '10000000-0000-4000-8000-000000001004',
  'backup',
  '1000000d-0000-4000-8000-000000000015',
  '10000000-0000-4000-8000-000000003001',
  '10000000-0000-4000-8000-000000001004',
  now() - interval '1 hour'
);

INSERT INTO calendar_events(
  id, calendar_id, title, kind, starts_at, ends_at, state
) VALUES (
  '1000000d-0000-4000-8000-000000000064',
  '1000000a-0000-4000-8000-000000003001',
  'Browser cancel candidate',
  'instruction',
  date_trunc('minute', now()) + interval '6 hours',
  date_trunc('minute', now()) + interval '7 hours',
  'scheduled'
);

INSERT INTO class_sessions(
  id, class_id, delivery_mode, event_id, state
) VALUES (
  '1000000d-0000-4000-8000-000000000065',
  '1000000d-0000-4000-8000-000000000001',
  'facilitated',
  '1000000d-0000-4000-8000-000000000064',
  'scheduled'
);

INSERT INTO session_staff(id, session_id, person_id, role)
VALUES (
  '1000000d-0000-4000-8000-000000000066',
  '1000000d-0000-4000-8000-000000000065',
  '10000000-0000-4000-8000-000000001003',
  'facilitator'
);

SELECT becomuna_auth.ensure_role_permission(
  ra.role_id,
  'manage_supervision'
)
FROM role_assignments ra
WHERE ra.id = '10000006-0000-4000-8000-000000001003';

SELECT becomuna_auth.ensure_role_permission(
  ra.role_id,
  'manage_supervision'
)
FROM role_assignments ra
WHERE ra.id = '10000006-0000-4000-8000-000000001004';

-- Device administration runs in an operation workspace, which no synthetic
-- organization or site role resolves. The teacher's operation role does.
SELECT becomuna_auth.ensure_role_permission(
  ra.role_id,
  'manage_devices'
)
FROM role_assignments ra
WHERE ra.id = '10000006-0000-4000-8000-000000001003';

COMMIT;
