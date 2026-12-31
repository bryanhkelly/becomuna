-- Core business transactions against the canonical generated schema.
-- Successful paths commit facts. Invalid paths must be rejected.
-- Affiliation and guardianship must not reveal learner rows.

INSERT INTO organizations (id, name, legal_name, status) VALUES
  ('00000000-0000-4000-8000-000000000001', 'Harbor Church', 'Harbor Church', 'active'),
  ('00000000-0000-4000-8000-000000000002', 'North Denomination', 'North Denomination', 'active');

INSERT INTO sites (id, name, kind, timezone, status, owner_id) VALUES
  ('00000000-0000-4000-8000-000000000003', 'Harbor Hall', 'physical', 'America/Los_Angeles', 'active',
   '00000000-0000-4000-8000-000000000001');

INSERT INTO operations (id, operator_id, name, kind, status) VALUES
  ('00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000001',
   'Harbor Learning Center', 'community_learning', 'active');

INSERT INTO operation_authorities (id, operation_id, organization_id, role, valid_from) VALUES
  ('00000000-0000-4000-8000-000000000021', '00000000-0000-4000-8000-000000000004',
   '00000000-0000-4000-8000-000000000001', 'operator', '2026-01-01 00:00:00+00'),
  ('00000000-0000-4000-8000-000000000022', '00000000-0000-4000-8000-000000000004',
   '00000000-0000-4000-8000-000000000002', 'affiliated_denomination', '2026-01-01 00:00:00+00');

INSERT INTO operation_sites (id, operation_id, site_id, valid_from) VALUES
  ('00000000-0000-4000-8000-000000000023', '00000000-0000-4000-8000-000000000004',
   '00000000-0000-4000-8000-000000000003', '2026-01-01 00:00:00+00');

INSERT INTO programs (id, publisher_id, title, status) VALUES
  ('00000000-0000-4000-8000-000000000005', '00000000-0000-4000-8000-000000000001',
   'Four-week adult AI', 'active');

INSERT INTO program_versions (id, program_id, revision, description, configuration, state, published_at) VALUES
  ('00000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000005', 1,
   'Four weekly sessions for adults.', '{}', 'published', '2026-02-01 00:00:00+00');

INSERT INTO offerings (id, program_id, title, status) VALUES
  ('00000000-0000-4000-8000-000000000007', '00000000-0000-4000-8000-000000000005',
   'Harbor AI cohort', 'available');

INSERT INTO offering_versions (id, offering_id, program_version_id, revision, configuration, state, published_at) VALUES
  ('00000000-0000-4000-8000-000000000008', '00000000-0000-4000-8000-000000000007',
   '00000000-0000-4000-8000-000000000006', 1, '{}', 'published', '2026-02-01 00:00:00+00');

INSERT INTO deployments (id, operation_id, offering_version_id, name, state, starts_at, ends_at) VALUES
  ('00000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000004',
   '00000000-0000-4000-8000-000000000008', 'June 2026 cohort', 'active',
   '2026-06-01 00:00:00+00', '2026-06-28 00:00:00+00');

INSERT INTO operating_authorizations (
  id, operation_id, issuer_id, kind, valid_from, state, deployment_id
) VALUES (
  '00000000-0000-4000-8000-00000000000a', '00000000-0000-4000-8000-000000000004',
  '00000000-0000-4000-8000-000000000001', 'program', '2026-01-01 00:00:00+00', 'approved',
  '00000000-0000-4000-8000-000000000009'
);

INSERT INTO persons (id, given_name, family_name, status) VALUES
  ('00000000-0000-4000-8000-00000000000b', 'Ada', 'Learner', 'active'),
  ('00000000-0000-4000-8000-00000000000c', 'Grace', 'Teacher', 'active'),
  ('00000000-0000-4000-8000-00000000000d', 'Nia', 'Affiliate', 'active'),
  ('00000000-0000-4000-8000-00000000000e', 'Ruth', 'Guardian', 'active'),
  ('00000000-0000-4000-8000-000000000014', 'Bea', 'Visitor', 'active');

INSERT INTO person_operation_profiles (id, person_id, operation_id, display_name) VALUES
  ('00000000-0000-4000-8000-000000000015', '00000000-0000-4000-8000-00000000000b',
   '00000000-0000-4000-8000-000000000004', 'Ada');

INSERT INTO classes (id, deployment_id, title, state, delivery_mode, capacity, starts_at, ends_at) VALUES
  ('00000000-0000-4000-8000-000000000010', '00000000-0000-4000-8000-000000000009',
   'AI for everyday work', 'active', 'online_live', NULL,
   '2026-06-01 00:00:00+00', '2026-06-28 00:00:00+00'),
  ('00000000-0000-4000-8000-000000000016', '00000000-0000-4000-8000-000000000009',
   'Drop-in practice', 'active', 'online_live', NULL,
   '2026-06-01 00:00:00+00', '2026-06-28 00:00:00+00'),
  ('00000000-0000-4000-8000-000000000017', '00000000-0000-4000-8000-000000000009',
   'Self-paced studio', 'active', 'self_paced', NULL,
   '2026-06-01 00:00:00+00', '2026-06-28 00:00:00+00');

INSERT INTO enrollments (id, person_id, deployment_id, state, starts_at) VALUES
  ('00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-00000000000b',
   '00000000-0000-4000-8000-000000000009', 'active', '2026-06-01 00:00:00+00'),
  ('00000000-0000-4000-8000-000000000018', '00000000-0000-4000-8000-000000000014',
   '00000000-0000-4000-8000-000000000009', 'active', '2026-06-01 00:00:00+00');

INSERT INTO class_enrollments (
  id, class_id, enrollment_id, person_id, state, credit_mode, starts_at, deployment_id, operation_id
) VALUES
  ('00000000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000010',
   '00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-00000000000b',
   'active', 'noncredit', '2026-06-01 00:00:00+00',
   '00000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000004'),
  ('00000000-0000-4000-8000-000000000019', '00000000-0000-4000-8000-000000000017',
   '00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-00000000000b',
   'active', 'noncredit', '2026-06-01 00:00:00+00',
   '00000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000004');

INSERT INTO registration_windows (
  id, deployment_id, class_id, opens_at, audience, eligibility, state
) VALUES (
  '00000000-0000-4000-8000-00000000001a', '00000000-0000-4000-8000-000000000009',
  '00000000-0000-4000-8000-000000000016', '2026-05-01 00:00:00+00', 'open', '{}', 'open'
);

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM participation_decision(
      '00000000-0000-4000-8000-00000000000b',
      '00000000-0000-4000-8000-000000000010',
      '2026-06-01 12:00:00+00'
    ) WHERE NOT allowed
  ) THEN
    RAISE EXCEPTION 'enrolled learner was denied the live class';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM participation_decision(
      '00000000-0000-4000-8000-000000000014',
      '00000000-0000-4000-8000-000000000016',
      '2026-06-01 12:00:00+00'
    ) WHERE allowed AND code = 'allowed'
  ) THEN
    RAISE EXCEPTION 'open window did not permit the visitor';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM participation_decision(
      '00000000-0000-4000-8000-000000000014',
      '00000000-0000-4000-8000-000000000010',
      '2026-06-01 12:00:00+00'
    ) WHERE code = 'not_enrolled_or_registration_closed'
  ) THEN
    RAISE EXCEPTION 'visitor was not denied the closed class';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM participation_decision(
      '00000000-0000-4000-8000-00000000000b',
      '00000000-0000-4000-8000-000000000017',
      '2026-06-01 12:00:00+00'
    ) WHERE code = 'course_attempt_required'
  ) THEN
    RAISE EXCEPTION 'self-paced class did not require a course attempt';
  END IF;
END $$;

INSERT INTO courses (id, publisher_id, title) VALUES
  ('00000000-0000-4000-8000-000000000060', '00000000-0000-4000-8000-000000000001', 'Everyday AI');
INSERT INTO course_versions (id, course_id, revision, title, state, published_at) VALUES
  ('00000000-0000-4000-8000-000000000061', '00000000-0000-4000-8000-000000000060', 1,
   'Everyday AI', 'published', '2026-02-01 00:00:00+00');
INSERT INTO course_adoptions (id, operation_id, course_version_id, approved_by, valid_from) VALUES
  ('00000000-0000-4000-8000-000000000062', '00000000-0000-4000-8000-000000000004',
   '00000000-0000-4000-8000-000000000061', '00000000-0000-4000-8000-00000000000c',
   '2026-02-01 00:00:00+00');
INSERT INTO class_curriculum_adoptions (id, class_id, adoption_id, valid_from) VALUES
  ('00000000-0000-4000-8000-000000000063', '00000000-0000-4000-8000-000000000017',
   '00000000-0000-4000-8000-000000000062', '2026-02-01 00:00:00+00');
INSERT INTO course_attempts (
  id, class_enrollment_id, class_id, class_curriculum_adoption_id, course_adoption_id,
  attempt_no, state, started_at
) VALUES (
  '00000000-0000-4000-8000-000000000064', '00000000-0000-4000-8000-000000000019',
  '00000000-0000-4000-8000-000000000017', '00000000-0000-4000-8000-000000000063',
  '00000000-0000-4000-8000-000000000062', 1, 'started', '2026-06-01 00:00:00+00'
);

DO $$
DECLARE n int;
BEGIN
  IF EXISTS (
    SELECT 1 FROM participation_decision(
      '00000000-0000-4000-8000-00000000000b',
      '00000000-0000-4000-8000-000000000017',
      '2026-06-01 12:00:00+00'
    ) WHERE NOT allowed
  ) THEN
    RAISE EXCEPTION 'started self-paced attempt was denied';
  END IF;
  SELECT count(*) INTO n FROM enrollments;
  INSERT INTO entitlements (
    id, offering_version_id, person_id, valid_from, state
  ) VALUES (
    '00000000-0000-4000-8000-00000000005a', '00000000-0000-4000-8000-000000000008',
    '00000000-0000-4000-8000-00000000000d', '2026-06-01 00:00:00+00', 'active'
  );
  IF (SELECT count(*) FROM enrollments) <> n THEN
    RAISE EXCEPTION 'an entitlement created an enrollment';
  END IF;
  IF EXISTS (
    SELECT 1 FROM participation_decision(
      '00000000-0000-4000-8000-00000000000b',
      '00000000-0000-4000-8000-000000000010',
      '2026-06-01 12:00:00+00'
    ) WHERE NOT allowed
  ) THEN
    RAISE EXCEPTION 'another person''s entitlement denied the enrolled learner';
  END IF;
END $$;

UPDATE classes SET capacity = 1 WHERE id = '00000000-0000-4000-8000-000000000010';

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM participation_decision(
      '00000000-0000-4000-8000-000000000014',
      '00000000-0000-4000-8000-000000000010',
      '2026-06-01 12:00:00+00'
    ) WHERE code = 'capacity_full'
  ) THEN
    RAISE EXCEPTION 'full class did not report capacity_full';
  END IF;
  BEGIN
    INSERT INTO class_enrollments (
      id, class_id, enrollment_id, person_id, state, credit_mode, starts_at, deployment_id, operation_id
    ) VALUES (
      '00000000-0000-4000-8000-00000000001b', '00000000-0000-4000-8000-000000000010',
      '00000000-0000-4000-8000-000000000018', '00000000-0000-4000-8000-000000000014',
      'active', 'noncredit', '2026-06-01 00:00:00+00',
      '00000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000004'
    );
    RAISE EXCEPTION 'class capacity was not enforced';
  EXCEPTION
    WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%class capacity exceeded%' THEN
        RAISE;
      END IF;
  END;
  BEGIN
    INSERT INTO class_enrollments (
      id, class_id, enrollment_id, person_id, state, credit_mode, starts_at, deployment_id, operation_id
    ) VALUES (
      '00000000-0000-4000-8000-00000000001c', '00000000-0000-4000-8000-000000000017',
      '00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-00000000000b',
      'active', 'noncredit', '2026-06-01 00:00:00+00',
      '00000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000004'
    );
    RAISE EXCEPTION 'duplicate active class enrollment was accepted';
  EXCEPTION
    WHEN unique_violation THEN
      NULL;
  END;
  UPDATE classes SET capacity = 1 WHERE id = '00000000-0000-4000-8000-000000000016';
  INSERT INTO waitlist_entries (id, window_id, person_id, state, queued_at)
  VALUES (
    '00000000-0000-4000-8000-00000000005b', '00000000-0000-4000-8000-00000000001a',
    '00000000-0000-4000-8000-000000000014', 'offered', '2026-06-01 00:00:00+00'
  );
  INSERT INTO seat_reservations (id, waitlist_id, expires_at, state)
  VALUES (
    '00000000-0000-4000-8000-00000000005c', '00000000-0000-4000-8000-00000000005b',
    '2027-01-01 00:00:00+00', 'held'
  );
  BEGIN
    INSERT INTO class_enrollments (
      id, class_id, enrollment_id, person_id, state, credit_mode, starts_at, deployment_id, operation_id
    ) VALUES (
      '00000000-0000-4000-8000-00000000005d', '00000000-0000-4000-8000-000000000016',
      '00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-00000000000b',
      'active', 'noncredit', '2026-06-01 00:00:00+00',
      '00000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000004'
    );
    RAISE EXCEPTION 'held seat did not block a new enrollment';
  EXCEPTION
    WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%class capacity exceeded%' THEN
        RAISE;
      END IF;
  END;
END $$;

INSERT INTO class_outcomes (
  id, class_enrollment_id, kind, result, actor_id, decided_at, is_current, class_id
) VALUES (
  '00000000-0000-4000-8000-00000000001d', '00000000-0000-4000-8000-000000000012',
  'completion', '{"result":"complete"}', '00000000-0000-4000-8000-00000000000c',
  '2026-06-28 00:00:00+00', true, '00000000-0000-4000-8000-000000000010'
);

DO $$
BEGIN
  BEGIN
    INSERT INTO class_outcomes (
      id, class_enrollment_id, kind, result, actor_id, decided_at, is_current, class_id
    ) VALUES (
      '00000000-0000-4000-8000-00000000001e', '00000000-0000-4000-8000-000000000012',
      'completion', '{"result":"complete"}', '00000000-0000-4000-8000-00000000000c',
      '2026-06-28 00:00:00+00', true, '00000000-0000-4000-8000-000000000010'
    );
    RAISE EXCEPTION 'second current completion was accepted';
  EXCEPTION
    WHEN unique_violation THEN
      NULL;
  END;
END $$;

INSERT INTO currencies (id, code, minor_units) VALUES
  ('00000000-0000-4000-8000-000000000013', 'USD', 2) ON CONFLICT DO NOTHING;

INSERT INTO invoices (
  id, issuer_id, payer_person_id, payer_key, currency, state, issued_at
) VALUES (
  '00000000-0000-4000-8000-000000000030', '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-00000000000b',
  'person:00000000-0000-4000-8000-00000000000b', 'USD', 'issued', '2026-06-01 00:00:00+00'
);

INSERT INTO invoice_lines (
  id, invoice_id, issuer_id, payer_key, invoice_state, description, amount, currency
) VALUES (
  '00000000-0000-4000-8000-000000000031', '00000000-0000-4000-8000-000000000030',
  '00000000-0000-4000-8000-000000000001',
  'person:00000000-0000-4000-8000-00000000000b', 'issued', 'AI cohort tuition', 40, 'USD'
);

INSERT INTO payments (
  id, invoice_id, provider, external_id, amount, currency, state, settled_at, provider_account, request_key
) VALUES (
  '00000000-0000-4000-8000-000000000032', '00000000-0000-4000-8000-000000000030',
  'card', 'pay-1', 40, 'USD', 'settled', '2026-06-02 00:00:00+00', 'harbor',
  '00000000-0000-4000-8000-000000000033'
);

INSERT INTO payment_line_allocations (
  id, payment_id, invoice_id, invoice_line_id, currency, amount, allocated_at, allocated_by, request_key
) VALUES (
  '00000000-0000-4000-8000-000000000034', '00000000-0000-4000-8000-000000000032',
  '00000000-0000-4000-8000-000000000030', '00000000-0000-4000-8000-000000000031',
  'USD', 40, '2026-06-02 00:00:00+00', '00000000-0000-4000-8000-00000000000c',
  '00000000-0000-4000-8000-000000000035'
);

DO $$
BEGIN
  IF (SELECT state FROM invoices WHERE id = '00000000-0000-4000-8000-000000000030') <> 'issued' THEN
    RAISE EXCEPTION 'payment allocation changed the invoice state';
  END IF;
  IF (
    SELECT COALESCE(SUM(amount), 0)
    FROM payment_line_allocations
    WHERE invoice_line_id = '00000000-0000-4000-8000-000000000031'
  ) <> 40 THEN
    RAISE EXCEPTION 'settled allocation was not persisted';
  END IF;
  BEGIN
    INSERT INTO payment_line_allocations (
      id, payment_id, invoice_id, invoice_line_id, currency, amount, allocated_at, allocated_by, request_key
    ) VALUES (
      '00000000-0000-4000-8000-000000000036', '00000000-0000-4000-8000-000000000032',
      '00000000-0000-4000-8000-000000000030', '00000000-0000-4000-8000-000000000031',
      'USD', 1, '2026-06-02 00:00:00+00', '00000000-0000-4000-8000-00000000000c',
      '00000000-0000-4000-8000-000000000037'
    );
    RAISE EXCEPTION 'allocation above the invoice line was accepted';
  EXCEPTION
    WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%allocation exceeds invoice line%' THEN
        RAISE;
      END IF;
  END;
END $$;

INSERT INTO guardian_authorities (
  id, guardian_id, dependent_id, scope, verified_by, valid_from
) VALUES (
  '00000000-0000-4000-8000-000000000040', '00000000-0000-4000-8000-00000000000e',
  '00000000-0000-4000-8000-00000000000b', '{"kind":"care","instruction":true,"conference":true}',
  '00000000-0000-4000-8000-00000000000c', '2026-01-01 00:00:00+00'
);

SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id', '00000000-0000-4000-8000-00000000000b', false);
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM class_enrollments;
  IF n <> 2 THEN RAISE EXCEPTION 'learner saw % class enrollments', n; END IF;
  SELECT count(*) INTO n FROM person_operation_profiles;
  IF n <> 1 THEN RAISE EXCEPTION 'learner saw % profiles', n; END IF;
  SELECT count(*) INTO n FROM class_outcomes;
  IF n <> 1 THEN RAISE EXCEPTION 'learner saw % outcomes', n; END IF;
END $$;

SELECT set_config('becomuna.actor_person_id', '00000000-0000-4000-8000-00000000000d', false);
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM class_enrollments;
  IF n <> 0 THEN RAISE EXCEPTION 'affiliated staff saw % class enrollments', n; END IF;
  SELECT count(*) INTO n FROM enrollments;
  IF n <> 0 THEN RAISE EXCEPTION 'affiliated staff saw % enrollments', n; END IF;
  SELECT count(*) INTO n FROM person_operation_profiles;
  IF n <> 0 THEN RAISE EXCEPTION 'affiliated staff saw % profiles', n; END IF;
  SELECT count(*) INTO n FROM class_outcomes;
  IF n <> 0 THEN RAISE EXCEPTION 'affiliated staff saw % outcomes', n; END IF;
END $$;

SELECT set_config('becomuna.actor_person_id', '00000000-0000-4000-8000-00000000000e', false);
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM class_enrollments;
  IF n <> 0 THEN RAISE EXCEPTION 'guardian saw % class enrollments', n; END IF;
  SELECT count(*) INTO n FROM enrollments;
  IF n <> 0 THEN RAISE EXCEPTION 'guardian saw % enrollments', n; END IF;
END $$;

SELECT set_config('becomuna.actor_person_id', '00000000-0000-4000-8000-000000000014', false);
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM enrollments;
  IF n <> 1 THEN RAISE EXCEPTION 'visitor saw % enrollments', n; END IF;
  SELECT count(*) INTO n FROM class_enrollments;
  IF n <> 0 THEN RAISE EXCEPTION 'visitor saw % class enrollments', n; END IF;
END $$;
RESET ROLE;

DO $$
BEGIN
  IF (SELECT count(*) FROM guardian_authorities) <> 1 THEN
    RAISE EXCEPTION 'guardian authority was not stored';
  END IF;
  IF (SELECT count(*) FROM operation_authorities WHERE role = 'affiliated_denomination') <> 1 THEN
    RAISE EXCEPTION 'denomination affiliation was not stored';
  END IF;
  IF (SELECT count(*) FROM class_enrollments) <> 2 THEN
    RAISE EXCEPTION 'class roster was not persisted';
  END IF;
  IF (SELECT count(*) FROM class_outcomes WHERE is_current) <> 1 THEN
    RAISE EXCEPTION 'current completion was not persisted';
  END IF;
END $$;
