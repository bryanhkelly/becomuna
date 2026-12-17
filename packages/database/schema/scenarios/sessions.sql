-- Session, activity, attendance, repeat, balance, and a revocable learner grant.
-- Runs after schema/scenarios/core.sql on the same database.

INSERT INTO accounts (id, status) VALUES
  ('00000000-0000-4000-8000-000000000080', 'active');

INSERT INTO account_person_grants (
  id, account_id, person_id, grant_kind, valid_from
) VALUES (
  '00000000-0000-4000-8000-000000000081', '00000000-0000-4000-8000-000000000080',
  '00000000-0000-4000-8000-00000000000b', 'self', '2026-06-01 00:00:00+00'
);

DO $$
BEGIN
  BEGIN
    INSERT INTO account_person_grants (
      id, account_id, person_id, grant_kind, purpose, valid_from
    ) VALUES (
      '00000000-0000-4000-8000-000000000082', '00000000-0000-4000-8000-000000000080',
      '00000000-0000-4000-8000-000000000014', 'delegated_representation', 'family help',
      '2026-06-01 00:00:00+00'
    );
    RAISE EXCEPTION 'delegated grant without an end was accepted';
  EXCEPTION
    WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%account_person_grants_delegation_bounded%'
         AND SQLERRM NOT LIKE '%violates check constraint%' THEN
        RAISE;
      END IF;
  END;
  BEGIN
    INSERT INTO auth_sessions (
      id, account_id, token_digest, expires_at, actor_person_id, self_grant_id,
      authenticated_at, last_activity_at, authentication_method, shared_device
    ) VALUES (
      '00000000-0000-4000-8000-000000000083', '00000000-0000-4000-8000-000000000080',
      'token-shared', '2027-01-01 00:00:00+00', '00000000-0000-4000-8000-00000000000b',
      '00000000-0000-4000-8000-000000000081', '2026-06-01 00:00:00+00',
      '2026-06-01 00:00:00+00', 'password', true
    );
    RAISE EXCEPTION 'shared session without a device was accepted';
  EXCEPTION
    WHEN check_violation THEN
      NULL;
  END;
END $$;

INSERT INTO auth_sessions (
  id, account_id, token_digest, expires_at, actor_person_id, self_grant_id,
  authenticated_at, last_activity_at, authentication_method, shared_device
) VALUES (
  '00000000-0000-4000-8000-000000000084', '00000000-0000-4000-8000-000000000080',
  'token-ada', '2027-01-01 00:00:00+00', '00000000-0000-4000-8000-00000000000b',
  '00000000-0000-4000-8000-000000000081', '2026-06-01 00:00:00+00',
  '2026-06-01 00:00:00+00', 'password', false
);

INSERT INTO auth_session_contexts (
  id, session_id, account_id, represented_person_id, representation_grant_id,
  mode, grant_kind, valid_from
) VALUES (
  '00000000-0000-4000-8000-000000000085', '00000000-0000-4000-8000-000000000084',
  '00000000-0000-4000-8000-000000000080', '00000000-0000-4000-8000-00000000000b',
  '00000000-0000-4000-8000-000000000081', 'self', 'self', '2026-06-01 00:00:00+00'
);

DO $$
DECLARE who uuid;
BEGIN
  SELECT represented_person_id INTO who
  FROM session_status('00000000-0000-4000-8000-000000000084', '2026-06-01 12:00:00+00')
  WHERE allowed AND code = 'allowed';
  IF who IS DISTINCT FROM '00000000-0000-4000-8000-00000000000b' THEN
    RAISE EXCEPTION 'open session did not represent the learner';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM registration_availability(
      '00000000-0000-4000-8000-00000000000b',
      '00000000-0000-4000-8000-000000000010',
      '2026-06-01 12:00:00+00'
    ) WHERE allowed AND code = 'already_enrolled'
  ) THEN
    RAISE EXCEPTION 'enrolled learner was not already registered';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM registration_availability(
      '00000000-0000-4000-8000-000000000014',
      '00000000-0000-4000-8000-000000000016',
      '2026-06-01 12:00:00+00'
    ) WHERE code = 'capacity_full'
  ) THEN
    RAISE EXCEPTION 'held seat did not close registration';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM registration_availability(
      '00000000-0000-4000-8000-000000000014',
      '00000000-0000-4000-8000-000000000010',
      '2026-06-01 12:00:00+00'
    ) WHERE code = 'registration_closed'
  ) THEN
    RAISE EXCEPTION 'class without a window was treated as open';
  END IF;
END $$;

INSERT INTO course_units (id, course_version_id, title, position) VALUES
  ('00000000-0000-4000-8000-000000000086', '00000000-0000-4000-8000-000000000061', 'Start here', 1);
INSERT INTO lessons (id, unit_id, title, position) VALUES
  ('00000000-0000-4000-8000-000000000087', '00000000-0000-4000-8000-000000000086', 'What a model is', 1);
INSERT INTO activities (id, lesson_id, title, kind, position, configuration) VALUES
  ('00000000-0000-4000-8000-000000000088', '00000000-0000-4000-8000-000000000087', 'Read the primer', 'reading', 1, '{}');

INSERT INTO learner_study_sessions (
  id, class_enrollment_id, auth_session_id, client_instance_id, started_at, last_activity_at,
  estimated_active_seconds, state
) VALUES (
  '00000000-0000-4000-8000-000000000089', '00000000-0000-4000-8000-000000000019',
  '00000000-0000-4000-8000-000000000084', '00000000-0000-4000-8000-0000000000ac',
  '2026-06-01 12:00:00+00', '2026-06-01 12:00:00+00', 0, 'active'
);

INSERT INTO learner_activity_events (
  id, class_enrollment_id, activity_id, event_kind, occurred_at, payload, study_session_id, client_event_key
) VALUES (
  '00000000-0000-4000-8000-00000000008a', '00000000-0000-4000-8000-000000000019',
  '00000000-0000-4000-8000-000000000088', 'started', '2026-06-01 12:10:00+00', '{}',
  '00000000-0000-4000-8000-000000000089', 'evt-1'
);

DO $$
BEGIN
  IF (SELECT last_activity_at FROM learner_study_sessions WHERE id = '00000000-0000-4000-8000-000000000089')
     <> '2026-06-01 12:10:00+00' THEN
    RAISE EXCEPTION 'activity did not advance the study clock';
  END IF;
  IF (SELECT last_activity_at FROM auth_sessions WHERE id = '00000000-0000-4000-8000-000000000084')
     <> '2026-06-01 12:10:00+00' THEN
    RAISE EXCEPTION 'activity did not advance the auth session';
  END IF;
  BEGIN
    INSERT INTO learner_activity_events (
      id, class_enrollment_id, activity_id, event_kind, occurred_at, payload, study_session_id, client_event_key
    ) VALUES (
      '00000000-0000-4000-8000-00000000008b', '00000000-0000-4000-8000-000000000019',
      '00000000-0000-4000-8000-000000000088', 'started', '2026-06-01 12:10:00+00', '{}',
      '00000000-0000-4000-8000-000000000089', 'evt-1'
    );
    RAISE EXCEPTION 'duplicate activity key was accepted';
  EXCEPTION
    WHEN unique_violation THEN
      NULL;
  END;
  BEGIN
    INSERT INTO learner_activity_events (
      id, class_enrollment_id, activity_id, event_kind, occurred_at, payload, study_session_id, client_event_key
    ) VALUES (
      '00000000-0000-4000-8000-00000000008c', '00000000-0000-4000-8000-000000000019',
      '00000000-0000-4000-8000-000000000088', 'started', '2026-06-01 11:00:00+00', '{}',
      '00000000-0000-4000-8000-000000000089', 'evt-early'
    );
    RAISE EXCEPTION 'activity before the study interval was accepted';
  EXCEPTION
    WHEN check_violation THEN
      NULL;
  END;
  BEGIN
    UPDATE auth_sessions SET last_activity_at = '2026-06-01 12:00:00+00'
    WHERE id = '00000000-0000-4000-8000-000000000084';
    RAISE EXCEPTION 'session activity moved backward';
  EXCEPTION
    WHEN check_violation THEN
      NULL;
  END;
END $$;

INSERT INTO courses (id, publisher_id, title) VALUES
  ('00000000-0000-4000-8000-0000000000c0', '00000000-0000-4000-8000-000000000001', 'Unadopted');
INSERT INTO course_versions (id, course_id, revision, title, state, published_at) VALUES
  ('00000000-0000-4000-8000-0000000000c1', '00000000-0000-4000-8000-0000000000c0', 1,
   'Unadopted', 'published', '2026-02-01 00:00:00+00');
INSERT INTO course_units (id, course_version_id, title, position) VALUES
  ('00000000-0000-4000-8000-0000000000c2', '00000000-0000-4000-8000-0000000000c1', 'Elsewhere', 1);
INSERT INTO lessons (id, unit_id, title, position) VALUES
  ('00000000-0000-4000-8000-0000000000c3', '00000000-0000-4000-8000-0000000000c2', 'Not this class', 1);
INSERT INTO activities (id, lesson_id, title, kind, position, configuration) VALUES
  ('00000000-0000-4000-8000-0000000000c4', '00000000-0000-4000-8000-0000000000c3', 'Outside primer', 'reading', 1, '{}');
INSERT INTO learner_study_sessions (
  id, class_enrollment_id, client_instance_id, started_at, last_activity_at, ended_at,
  estimated_active_seconds, state
) VALUES (
  '00000000-0000-4000-8000-0000000000b4', '00000000-0000-4000-8000-000000000019',
  '00000000-0000-4000-8000-0000000000b5',
  '2026-06-01 12:00:00+00', '2026-06-01 12:00:00+00', '2026-06-01 12:00:00+00',
  0, 'ended'
);

DO $$
BEGIN
  BEGIN
    INSERT INTO learner_activity_events (
      id, class_enrollment_id, activity_id, event_kind, occurred_at, payload, study_session_id, client_event_key
    ) VALUES (
      '00000000-0000-4000-8000-0000000000b6', '00000000-0000-4000-8000-000000000019',
      '00000000-0000-4000-8000-000000000088', 'started', '2026-06-01 12:00:00+00', '{}',
      '00000000-0000-4000-8000-0000000000b4', 'evt-no-auth'
    );
    RAISE EXCEPTION 'activity without an auth session was accepted';
  EXCEPTION
    WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%authenticated study session%' THEN RAISE; END IF;
  END;
  BEGIN
    INSERT INTO learner_activity_events (
      id, class_enrollment_id, activity_id, event_kind, occurred_at, payload, study_session_id, client_event_key
    ) VALUES (
      '00000000-0000-4000-8000-0000000000b7', '00000000-0000-4000-8000-000000000019',
      '00000000-0000-4000-8000-0000000000c4', 'started', '2026-06-01 12:20:00+00', '{}',
      '00000000-0000-4000-8000-000000000089', 'evt-foreign'
    );
    RAISE EXCEPTION 'activity outside the class curriculum was accepted';
  EXCEPTION
    WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%not in the class curriculum%' THEN RAISE; END IF;
  END;
END $$;

INSERT INTO calendars (id, operation_id, name, timezone) VALUES
  ('00000000-0000-4000-8000-000000000090', '00000000-0000-4000-8000-000000000004', 'Harbor', 'America/Los_Angeles');
INSERT INTO calendar_events (id, calendar_id, title, kind, starts_at, ends_at, state) VALUES
  ('00000000-0000-4000-8000-000000000091', '00000000-0000-4000-8000-000000000090', 'Week 1 live', 'instruction',
   '2026-06-02 16:00:00+00', '2026-06-02 17:00:00+00', 'scheduled');
INSERT INTO class_sessions (id, class_id, delivery_mode, event_id, state, actual_start) VALUES
  ('00000000-0000-4000-8000-000000000092', '00000000-0000-4000-8000-000000000010', 'online_live',
   '00000000-0000-4000-8000-000000000091', 'in_progress', '2026-06-02 16:00:00+00');
INSERT INTO session_staff (id, session_id, person_id, role) VALUES
  ('00000000-0000-4000-8000-000000000093', '00000000-0000-4000-8000-000000000092',
   '00000000-0000-4000-8000-00000000000c', 'teacher');
INSERT INTO session_participants (id, session_id, class_enrollment_id) VALUES
  ('00000000-0000-4000-8000-000000000094', '00000000-0000-4000-8000-000000000092',
   '00000000-0000-4000-8000-000000000012');
INSERT INTO session_delivery_runs (id, session_id, delivery_mode, facilitator_id, state, started_at) VALUES
  ('00000000-0000-4000-8000-000000000095', '00000000-0000-4000-8000-000000000092', 'online_live',
   '00000000-0000-4000-8000-00000000000c', 'running', '2026-06-02 16:00:00+00');
INSERT INTO session_attendance (
  id, participant_id, recorded_by, state, observed_at, is_current
) VALUES (
  '00000000-0000-4000-8000-000000000096', '00000000-0000-4000-8000-000000000094',
  '00000000-0000-4000-8000-00000000000c', 'present', '2026-06-02 16:05:00+00', true
);

DO $$
BEGIN
  BEGIN
    INSERT INTO session_attendance (
      id, participant_id, recorded_by, state, observed_at, is_current
    ) VALUES (
      '00000000-0000-4000-8000-000000000097', '00000000-0000-4000-8000-000000000094',
      '00000000-0000-4000-8000-00000000000c', 'late', '2026-06-02 16:06:00+00', true
    );
    RAISE EXCEPTION 'second current attendance was accepted';
  EXCEPTION
    WHEN unique_violation THEN
      NULL;
  END;
  IF NOT EXISTS (
    SELECT 1 FROM participation_decision(
      '00000000-0000-4000-8000-00000000000b',
      '00000000-0000-4000-8000-000000000010',
      '2026-06-02 16:10:00+00'
    ) WHERE allowed
  ) THEN
    RAISE EXCEPTION 'enrolled session participant was denied';
  END IF;
END $$;

INSERT INTO classes (id, deployment_id, title, state, delivery_mode, starts_at) VALUES
  ('00000000-0000-4000-8000-000000000098', '00000000-0000-4000-8000-000000000009',
   'AI repeat section', 'active', 'online_live', '2026-07-06 00:00:00+00');
INSERT INTO class_enrollments (
  id, class_id, enrollment_id, person_id, state, credit_mode, starts_at, previous_id, deployment_id, operation_id
) VALUES (
  '00000000-0000-4000-8000-000000000099', '00000000-0000-4000-8000-000000000098',
  '00000000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-00000000000b',
  'active', 'noncredit', '2026-07-06 00:00:00+00', '00000000-0000-4000-8000-000000000012',
  '00000000-0000-4000-8000-000000000009', '00000000-0000-4000-8000-000000000004'
);
INSERT INTO class_repeat_authorizations (
  id, prior_enrollment_id, person_id, prior_outcome_id, approved_by, approved_at, consumed_by_enrollment_id
) VALUES (
  '00000000-0000-4000-8000-00000000009a', '00000000-0000-4000-8000-000000000012',
  '00000000-0000-4000-8000-00000000000b', '00000000-0000-4000-8000-00000000001d',
  '00000000-0000-4000-8000-00000000000c', '2026-07-01 00:00:00+00',
  '00000000-0000-4000-8000-000000000099'
);

INSERT INTO financial_obligations (
  id, issuer_id, payer_person_id, payer_key, reference, description, amount, currency, state
) VALUES (
  '00000000-0000-4000-8000-00000000009b', '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-00000000000b', 'person:00000000-0000-4000-8000-00000000000b',
  'ob-partial', 'Materials', 30, 'USD', 'open'
);
INSERT INTO invoices (
  id, issuer_id, payer_person_id, payer_key, currency, state, issued_at
) VALUES (
  '00000000-0000-4000-8000-00000000009c', '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-00000000000b', 'person:00000000-0000-4000-8000-00000000000b',
  'USD', 'issued', '2026-06-03 00:00:00+00'
);
INSERT INTO invoice_lines (
  id, invoice_id, issuer_id, payer_key, invoice_state, description, amount, currency, obligation_id
) VALUES (
  '00000000-0000-4000-8000-00000000009d', '00000000-0000-4000-8000-00000000009c',
  '00000000-0000-4000-8000-000000000001', 'person:00000000-0000-4000-8000-00000000000b',
  'issued', 'Materials', 30, 'USD', '00000000-0000-4000-8000-00000000009b'
);
INSERT INTO payments (
  id, invoice_id, provider, external_id, amount, currency, state, settled_at, provider_account, request_key
) VALUES (
  '00000000-0000-4000-8000-00000000009e', '00000000-0000-4000-8000-00000000009c',
  'card', 'pay-partial', 30, 'USD', 'settled', '2026-06-03 00:00:00+00', 'harbor',
  '00000000-0000-4000-8000-00000000009f'
);
INSERT INTO payment_line_allocations (
  id, payment_id, invoice_id, invoice_line_id, currency, amount, allocated_at, allocated_by, request_key
) VALUES (
  '00000000-0000-4000-8000-0000000000a0', '00000000-0000-4000-8000-00000000009e',
  '00000000-0000-4000-8000-00000000009c', '00000000-0000-4000-8000-00000000009d',
  'USD', 10, '2026-06-03 00:00:00+00', '00000000-0000-4000-8000-00000000000c',
  '00000000-0000-4000-8000-0000000000a1'
);

DO $$
DECLARE due numeric;
BEGIN
  SELECT outstanding INTO due FROM invoice_line_balance('00000000-0000-4000-8000-00000000009d');
  IF due <> 20 THEN
    RAISE EXCEPTION 'outstanding balance is %', due;
  END IF;
  BEGIN
    UPDATE invoices SET state = 'void' WHERE id = '00000000-0000-4000-8000-00000000009c';
    RAISE EXCEPTION 'void of an allocated invoice was accepted';
  EXCEPTION
    WHEN check_violation THEN
      IF SQLERRM NOT LIKE '%void requires allocations to be reversed%' THEN RAISE; END IF;
  END;
END $$;

INSERT INTO financial_obligations (
  id, issuer_id, payer_person_id, payer_key, reference, description, amount, currency, state
) VALUES (
  '00000000-0000-4000-8000-0000000000b8', '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-00000000000b', 'person:00000000-0000-4000-8000-00000000000b',
  'ob-void', 'Materials reprint', 30, 'USD', 'open'
);
INSERT INTO invoices (
  id, issuer_id, payer_person_id, payer_key, currency, state, issued_at
) VALUES (
  '00000000-0000-4000-8000-0000000000b9', '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-00000000000b', 'person:00000000-0000-4000-8000-00000000000b',
  'USD', 'issued', '2026-06-04 00:00:00+00'
);
INSERT INTO invoice_lines (
  id, invoice_id, issuer_id, payer_key, invoice_state, description, amount, currency, obligation_id
) VALUES (
  '00000000-0000-4000-8000-0000000000ba', '00000000-0000-4000-8000-0000000000b9',
  '00000000-0000-4000-8000-000000000001', 'person:00000000-0000-4000-8000-00000000000b',
  'issued', 'Materials reprint', 30, 'USD', '00000000-0000-4000-8000-0000000000b8'
);
UPDATE invoices SET state = 'void' WHERE id = '00000000-0000-4000-8000-0000000000b9';

DO $$
DECLARE due numeric;
BEGIN
  IF (SELECT invoice_state FROM invoice_lines WHERE id = '00000000-0000-4000-8000-0000000000ba') <> 'void' THEN
    RAISE EXCEPTION 'voiding the invoice left the line issued';
  END IF;
  SELECT outstanding INTO due FROM invoice_line_balance('00000000-0000-4000-8000-0000000000ba');
  IF due <> 0 THEN RAISE EXCEPTION 'voided line outstanding is %', due; END IF;
END $$;

INSERT INTO invoices (
  id, issuer_id, payer_person_id, payer_key, currency, state, issued_at
) VALUES (
  '00000000-0000-4000-8000-0000000000a2', '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-00000000000b', 'person:00000000-0000-4000-8000-00000000000b',
  'USD', 'issued', '2026-06-04 00:00:00+00'
);
INSERT INTO invoice_lines (
  id, invoice_id, issuer_id, payer_key, invoice_state, description, amount, currency, obligation_id
) VALUES (
  '00000000-0000-4000-8000-0000000000a3', '00000000-0000-4000-8000-0000000000a2',
  '00000000-0000-4000-8000-000000000001', 'person:00000000-0000-4000-8000-00000000000b',
  'issued', 'Materials reissued', 30, 'USD', '00000000-0000-4000-8000-0000000000b8'
);

INSERT INTO entity_refs (id, operation_id, kind) VALUES
  ('00000000-0000-4000-8000-0000000000a4', '00000000-0000-4000-8000-000000000004', 'operation');
INSERT INTO roles (id, code, name) VALUES
  ('00000000-0000-4000-8000-0000000000a5', 'teacher', 'Teacher');
INSERT INTO permissions (id, code) VALUES
  ('00000000-0000-4000-8000-0000000000a6', 'read_learner');
INSERT INTO role_permissions (id,role_id,permission_id) VALUES ('00000000-0000-4000-8000-000000001600','00000000-0000-4000-8000-0000000000a5','00000000-0000-4000-8000-0000000000a6');
INSERT INTO role_assignments (id, person_id, role_id, scope_id, valid_from) VALUES
  ('00000000-0000-4000-8000-0000000000a7', '00000000-0000-4000-8000-00000000000c',
   '00000000-0000-4000-8000-0000000000a5', '00000000-0000-4000-8000-0000000000a4',
   '2026-06-01 00:00:00+00');
INSERT INTO consent_scopes (id, controller_id, purpose, policy_version) VALUES
  ('00000000-0000-4000-8000-0000000000a8', '00000000-0000-4000-8000-000000000001',
   'instruction', '2026-01');
INSERT INTO consents (
  id, subject_id, actor_id, purpose, policy_revision, decision, recorded_at, is_current, consent_scope_id
) VALUES (
  '00000000-0000-4000-8000-0000000000a9', '00000000-0000-4000-8000-00000000000b',
  '00000000-0000-4000-8000-00000000000b', 'instruction', '2026-01', 'granted',
  '2026-06-01 00:00:00+00', true, '00000000-0000-4000-8000-0000000000a8'
);
INSERT INTO individual_access_grants (
  id, subject_id, grantee_id, scope_id, role_assignment_id, permission_id, granted_by,
  purpose, basis, consent_id, valid_from, valid_to
) VALUES (
  '00000000-0000-4000-8000-0000000000aa', '00000000-0000-4000-8000-00000000000b',
  '00000000-0000-4000-8000-00000000000c', '00000000-0000-4000-8000-0000000000a4',
  '00000000-0000-4000-8000-0000000000a7', '00000000-0000-4000-8000-0000000000a6',
  '00000000-0000-4000-8000-00000000000b', 'instruction', 'consent',
  '00000000-0000-4000-8000-0000000000a9', '2026-06-01 00:00:00+00', '2027-06-01 00:00:00+00'
);

UPDATE auth_sessions
SET revoked_at = '2026-06-01 18:00:00+00'
WHERE id = '00000000-0000-4000-8000-000000000084';

DO $$
BEGIN
  IF (SELECT state FROM learner_study_sessions WHERE id = '00000000-0000-4000-8000-000000000089') <> 'ended' THEN
    RAISE EXCEPTION 'revocation left the study session active';
  END IF;
  IF (SELECT ended_at FROM auth_session_contexts WHERE id = '00000000-0000-4000-8000-000000000085') IS NULL THEN
    RAISE EXCEPTION 'revocation left the session context open';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM session_status('00000000-0000-4000-8000-000000000084', '2026-06-01 18:30:00+00')
    WHERE code = 'session_revoked'
  ) THEN
    RAISE EXCEPTION 'revoked session was still usable';
  END IF;
  IF (SELECT consumed_by_enrollment_id FROM class_repeat_authorizations WHERE id = '00000000-0000-4000-8000-00000000009a')
     IS DISTINCT FROM '00000000-0000-4000-8000-000000000099' THEN
    RAISE EXCEPTION 'repeat authorization was not consumed by the later enrollment';
  END IF;
  BEGIN
    INSERT INTO learner_activity_events (
      id, class_enrollment_id, activity_id, event_kind, occurred_at, payload, study_session_id, client_event_key
    ) VALUES (
      '00000000-0000-4000-8000-0000000000ab', '00000000-0000-4000-8000-000000000019',
      '00000000-0000-4000-8000-000000000088', 'completed', '2026-06-01 18:30:00+00', '{}',
      '00000000-0000-4000-8000-000000000089', 'evt-after-revoke'
    );
    RAISE EXCEPTION 'activity after revocation was accepted';
  EXCEPTION
    WHEN check_violation THEN
      NULL;
  END;
END $$;

SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id', '00000000-0000-4000-8000-00000000000c', false);
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM class_enrollments;
  IF n <> 3 THEN RAISE EXCEPTION 'teacher grant saw % class enrollments', n; END IF;
  SELECT count(*) INTO n FROM session_attendance;
  IF n <> 1 THEN RAISE EXCEPTION 'teacher grant saw % attendance rows', n; END IF;
  SELECT count(*) INTO n FROM learner_activity_events;
  IF n <> 1 THEN RAISE EXCEPTION 'teacher grant saw % activity events', n; END IF;
END $$;
RESET ROLE;

UPDATE individual_access_grants
SET revoked_at = '2026-06-02 00:00:00+00', revoked_by = '00000000-0000-4000-8000-00000000000b'
WHERE id = '00000000-0000-4000-8000-0000000000aa';

SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id', '00000000-0000-4000-8000-00000000000c', false);
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM class_enrollments;
  IF n <> 0 THEN RAISE EXCEPTION 'revoked grant still saw % class enrollments', n; END IF;
  SELECT count(*) INTO n FROM invoices;
  IF n <> 0 THEN RAISE EXCEPTION 'teacher saw % invoices after revocation', n; END IF;
END $$;
SELECT set_config('becomuna.actor_person_id', '00000000-0000-4000-8000-00000000000b', false);
DO $$
DECLARE n int; due numeric;
BEGIN
  SELECT count(*) INTO n FROM learner_activity_events;
  IF n <> 1 THEN RAISE EXCEPTION 'learner saw % activity events', n; END IF;
  SELECT count(*) INTO n FROM auth_sessions;
  IF n <> 1 THEN RAISE EXCEPTION 'learner saw % auth sessions', n; END IF;
  SELECT count(*) INTO n FROM invoices;
  IF n <> 4 THEN RAISE EXCEPTION 'learner saw % invoices', n; END IF;
  SELECT outstanding INTO due FROM becomuna_auth.invoice_balance('00000000-0000-4000-8000-0000000000a3');
  IF due <> 30 THEN RAISE EXCEPTION 'reissued balance is %', due; END IF;
END $$;
RESET ROLE;

INSERT INTO permissions (id, code) VALUES
  ('00000000-0000-4000-8000-0000000000bd', 'read_finance');
INSERT INTO role_permissions (id, role_id, permission_id) VALUES
  ('00000000-0000-4000-8000-0000000000c6', '00000000-0000-4000-8000-0000000000a5',
   '00000000-0000-4000-8000-0000000000bd');
INSERT INTO invoices (
  id, issuer_id, payer_id, payer_key, currency, state, issued_at
) VALUES (
  '00000000-0000-4000-8000-0000000000bb', '00000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-000000000002', 'org:00000000-0000-4000-8000-000000000002',
  'USD', 'issued', '2026-06-05 00:00:00+00'
);
SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id', '00000000-0000-4000-8000-00000000000c', false);
DO $$
DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM invoices;
  IF n <> 1 THEN RAISE EXCEPTION 'finance role saw % invoices', n; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM invoices WHERE id = '00000000-0000-4000-8000-0000000000bb'
  ) THEN
    RAISE EXCEPTION 'finance role did not see the organization invoice';
  END IF;
END $$;
RESET ROLE;
DELETE FROM role_permissions WHERE id = '00000000-0000-4000-8000-0000000000c6';

-- A calendar event has one class session and one interest event.
DO $$
BEGIN
  BEGIN
    INSERT INTO class_sessions (id, class_id, delivery_mode, event_id, state)
    VALUES (
      '00000000-0000-4000-8000-0000000000d1',
      '00000000-0000-4000-8000-000000000010',
      'online_live',
      '00000000-0000-4000-8000-000000000091',
      'scheduled'
    );
    RAISE EXCEPTION 'a second class session on one calendar event was accepted';
  EXCEPTION
    WHEN unique_violation THEN
      NULL;
  END;
END $$;

INSERT INTO calendar_events (
  id, calendar_id, title, kind, starts_at, ends_at, state
) VALUES (
  '00000000-0000-4000-8000-0000000000d2',
  '00000000-0000-4000-8000-000000000090',
  'Open house', 'community_event',
  '2026-06-03 16:00:00+00', '2026-06-03 17:00:00+00', 'scheduled'
);
INSERT INTO interest_events (id, event_id, title) VALUES (
  '00000000-0000-4000-8000-0000000000d3',
  '00000000-0000-4000-8000-0000000000d2',
  'Open house'
);
DO $$
BEGIN
  BEGIN
    INSERT INTO interest_events (id, event_id, title) VALUES (
      '00000000-0000-4000-8000-0000000000d4',
      '00000000-0000-4000-8000-0000000000d2',
      'Open house again'
    );
    RAISE EXCEPTION 'a second interest event on one calendar event was accepted';
  EXCEPTION
    WHEN unique_violation THEN
      NULL;
  END;
END $$;
