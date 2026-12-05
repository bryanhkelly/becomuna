-- Deterministic foundation personas for disposable API verification.
-- Provisioned records only. Business changes after this file go through the HTTP API.
-- Two unrelated logical tenants share this database. Network affiliation is not authority.

BEGIN;

INSERT INTO currencies (id, code, minor_units) VALUES
  ('f1000000-0000-4000-8000-000000000090', 'USD', 2);

INSERT INTO organizations (id, name, legal_name, status) VALUES
  ('f1000000-0000-4000-8000-000000000001', 'Harbor Learning Center', 'Harbor Learning Center', 'active'),
  ('f1000000-0000-4000-8000-000000000002', 'Open Fields School', 'Open Fields School', 'active'),
  ('f1000000-0000-4000-8000-000000000003', 'Unrelated Synthetic Tenant', 'Unrelated Synthetic Tenant', 'active');

INSERT INTO sites (id, name, kind, timezone, status, owner_id) VALUES
  ('f1000000-0000-4000-8000-000000000004', 'Harbor Hall', 'physical', 'America/Los_Angeles', 'active', 'f1000000-0000-4000-8000-000000000001'),
  ('f1000000-0000-4000-8000-000000000005', 'Open Fields Campus', 'physical', 'America/Chicago', 'active', 'f1000000-0000-4000-8000-000000000002');

INSERT INTO operations (id, operator_id, name, kind, status) VALUES
  ('f1000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', 'Harbor Community Learning', 'community_learning', 'active'),
  ('f1000000-0000-4000-8000-000000000007', 'f1000000-0000-4000-8000-000000000002', 'Open Fields School', 'school', 'active');

INSERT INTO programs (id, publisher_id, title, status) VALUES
  ('f1000000-0000-4000-8000-000000000008', 'f1000000-0000-4000-8000-000000000001', 'Harbor Studio', 'active'),
  ('f1000000-0000-4000-8000-000000000009', 'f1000000-0000-4000-8000-000000000002', 'Fields Credit Studio', 'active');

INSERT INTO program_versions (id, program_id, revision, description, configuration, state, published_at) VALUES
  ('f1000000-0000-4000-8000-00000000000a', 'f1000000-0000-4000-8000-000000000008', 1, 'Noncredit studio.', '{}', 'published', now() - interval '30 days'),
  ('f1000000-0000-4000-8000-00000000000b', 'f1000000-0000-4000-8000-000000000009', 1, 'Credit studio.', '{}', 'published', now() - interval '30 days');

INSERT INTO offerings (id, program_id, title, status) VALUES
  ('f1000000-0000-4000-8000-00000000000c', 'f1000000-0000-4000-8000-000000000008', 'Harbor offering', 'available'),
  ('f1000000-0000-4000-8000-00000000000d', 'f1000000-0000-4000-8000-000000000009', 'Fields offering', 'available');

INSERT INTO offering_versions (id, offering_id, program_version_id, revision, configuration, state, published_at) VALUES
  ('f1000000-0000-4000-8000-00000000000e', 'f1000000-0000-4000-8000-00000000000c', 'f1000000-0000-4000-8000-00000000000a', 1, '{}', 'published', now() - interval '30 days'),
  ('f1000000-0000-4000-8000-00000000000f', 'f1000000-0000-4000-8000-00000000000d', 'f1000000-0000-4000-8000-00000000000b', 1, '{}', 'published', now() - interval '30 days');

INSERT INTO deployments (id, operation_id, offering_version_id, name, state, starts_at, ends_at) VALUES
  ('f1000000-0000-4000-8000-000000000010', 'f1000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-00000000000e', 'Harbor term', 'active', now() - interval '20 days', now() + interval '60 days'),
  ('f1000000-0000-4000-8000-000000000011', 'f1000000-0000-4000-8000-000000000007', 'f1000000-0000-4000-8000-00000000000f', 'Fields term', 'active', now() - interval '20 days', now() + interval '60 days');

INSERT INTO persons (id, given_name, family_name, status) VALUES
  ('f1000000-0000-4000-8000-000000000020', 'Ada', 'Learner', 'active'),
  ('f1000000-0000-4000-8000-000000000021', 'Grace', 'Teacher', 'active'),
  ('f1000000-0000-4000-8000-000000000022', 'Ruth', 'Guardian', 'active'),
  ('f1000000-0000-4000-8000-000000000023', 'Milo', 'Learner', 'active'),
  ('f1000000-0000-4000-8000-000000000024', 'Owen', 'Teacher', 'active'),
  ('f1000000-0000-4000-8000-000000000025', 'Fern', 'Finance', 'active'),
  ('f1000000-0000-4000-8000-000000000026', 'Sam', 'Staff', 'active'),
  ('f1000000-0000-4000-8000-000000000027', 'Uma', 'Outsider', 'active'),
  ('f1000000-0000-4000-8000-000000000028', 'Ned', 'Disabled', 'active');

INSERT INTO classes (id, deployment_id, title, state, delivery_mode, starts_at, ends_at) VALUES
  ('f1000000-0000-4000-8000-000000000030', 'f1000000-0000-4000-8000-000000000010', 'Harbor writing studio', 'active', 'online_live', now() - interval '10 days', now() + interval '40 days'),
  ('f1000000-0000-4000-8000-000000000031', 'f1000000-0000-4000-8000-000000000010', 'Harbor reading studio', 'active', 'online_live', now() - interval '10 days', now() + interval '40 days'),
  ('f1000000-0000-4000-8000-000000000032', 'f1000000-0000-4000-8000-000000000011', 'Fields formal composition', 'active', 'online_live', now() - interval '10 days', now() + interval '40 days');

INSERT INTO enrollments (id, person_id, deployment_id, state, starts_at) VALUES
  ('f1000000-0000-4000-8000-000000000033', 'f1000000-0000-4000-8000-000000000020', 'f1000000-0000-4000-8000-000000000010', 'active', now() - interval '9 days'),
  ('f1000000-0000-4000-8000-000000000034', 'f1000000-0000-4000-8000-000000000023', 'f1000000-0000-4000-8000-000000000011', 'active', now() - interval '9 days');

INSERT INTO class_enrollments (
  id, class_id, enrollment_id, person_id, state, credit_mode, starts_at, deployment_id, operation_id
) VALUES
  ('f1000000-0000-4000-8000-000000000035', 'f1000000-0000-4000-8000-000000000030', 'f1000000-0000-4000-8000-000000000033', 'f1000000-0000-4000-8000-000000000020', 'active', 'noncredit', now() - interval '9 days', 'f1000000-0000-4000-8000-000000000010', 'f1000000-0000-4000-8000-000000000006'),
  ('f1000000-0000-4000-8000-000000000036', 'f1000000-0000-4000-8000-000000000031', 'f1000000-0000-4000-8000-000000000033', 'f1000000-0000-4000-8000-000000000020', 'active', 'noncredit', now() - interval '9 days', 'f1000000-0000-4000-8000-000000000010', 'f1000000-0000-4000-8000-000000000006'),
  ('f1000000-0000-4000-8000-000000000037', 'f1000000-0000-4000-8000-000000000032', 'f1000000-0000-4000-8000-000000000034', 'f1000000-0000-4000-8000-000000000023', 'active', 'credit', now() - interval '9 days', 'f1000000-0000-4000-8000-000000000011', 'f1000000-0000-4000-8000-000000000007');

INSERT INTO class_staff_assignments (id, class_id, person_id, role, valid_from) VALUES
  ('f1000000-0000-4000-8000-000000000038', 'f1000000-0000-4000-8000-000000000030', 'f1000000-0000-4000-8000-000000000021', 'teacher', now() - interval '12 days'),
  ('f1000000-0000-4000-8000-000000000039', 'f1000000-0000-4000-8000-000000000031', 'f1000000-0000-4000-8000-000000000021', 'teacher', now() - interval '12 days'),
  ('f1000000-0000-4000-8000-00000000003a', 'f1000000-0000-4000-8000-000000000032', 'f1000000-0000-4000-8000-000000000024', 'teacher', now() - interval '12 days'),
  ('f1000000-0000-4000-8000-00000000003b', 'f1000000-0000-4000-8000-000000000030', 'f1000000-0000-4000-8000-000000000026', 'assistant', now() - interval '12 days');

INSERT INTO calendars (id, operation_id, name, timezone) VALUES
  ('f1000000-0000-4000-8000-000000000040', 'f1000000-0000-4000-8000-000000000006', 'Harbor calendar', 'America/Los_Angeles'),
  ('f1000000-0000-4000-8000-000000000041', 'f1000000-0000-4000-8000-000000000007', 'Fields calendar', 'America/Chicago');

INSERT INTO calendar_events (id, calendar_id, title, kind, starts_at, ends_at, state) VALUES
  ('f1000000-0000-4000-8000-000000000042', 'f1000000-0000-4000-8000-000000000040', 'Writing session', 'instruction', now() + interval '1 day', now() + interval '1 day 1 hour', 'scheduled'),
  ('f1000000-0000-4000-8000-000000000043', 'f1000000-0000-4000-8000-000000000040', 'Writing session two', 'instruction', now() + interval '2 days', now() + interval '2 days 1 hour', 'scheduled'),
  ('f1000000-0000-4000-8000-000000000044', 'f1000000-0000-4000-8000-000000000040', 'Conference A', 'conference', now() + interval '3 hours', now() + interval '3 hours 20 minutes', 'scheduled'),
  ('f1000000-0000-4000-8000-000000000045', 'f1000000-0000-4000-8000-000000000040', 'Conference B', 'conference', now() + interval '4 hours', now() + interval '4 hours 20 minutes', 'scheduled'),
  ('f1000000-0000-4000-8000-000000000046', 'f1000000-0000-4000-8000-000000000040', 'Conference C', 'conference', now() + interval '5 hours', now() + interval '5 hours 20 minutes', 'scheduled');

INSERT INTO class_sessions (id, class_id, delivery_mode, event_id, state) VALUES
  ('f1000000-0000-4000-8000-000000000047', 'f1000000-0000-4000-8000-000000000030', 'online_live', 'f1000000-0000-4000-8000-000000000042', 'scheduled'),
  ('f1000000-0000-4000-8000-000000000048', 'f1000000-0000-4000-8000-000000000030', 'online_live', 'f1000000-0000-4000-8000-000000000043', 'scheduled');

INSERT INTO assignments (id, class_id, title, state) VALUES
  ('f1000000-0000-4000-8000-000000000049', 'f1000000-0000-4000-8000-000000000030', 'Harbor reflection', 'published');

INSERT INTO assignment_revisions (id, assignment_id, revision, instructions, due_at, published_at) VALUES
  ('f1000000-0000-4000-8000-00000000004a', 'f1000000-0000-4000-8000-000000000049', 1, 'Write one useful paragraph.', now() + interval '7 days', now() - interval '1 day');

INSERT INTO assignment_recipients (id, assignment_revision_id, class_enrollment_id) VALUES
  ('f1000000-0000-4000-8000-00000000004b', 'f1000000-0000-4000-8000-00000000004a', 'f1000000-0000-4000-8000-000000000035');

INSERT INTO gradebook_items (id, class_id, assignment_id, administration_key, title, category, max_points) VALUES
  ('f1000000-0000-4000-8000-00000000004c', 'f1000000-0000-4000-8000-000000000030', 'f1000000-0000-4000-8000-000000000049', 'none', 'Harbor reflection', 'assignment', 100);

INSERT INTO evaluations (id, item_id, administration_key, class_enrollment_id, class_id) VALUES
  ('f1000000-0000-4000-8000-00000000004d', 'f1000000-0000-4000-8000-00000000004c', 'none', 'f1000000-0000-4000-8000-000000000035', 'f1000000-0000-4000-8000-000000000030');

INSERT INTO conference_series (id, operation_id, organizer_id, title, state) VALUES
  ('f1000000-0000-4000-8000-000000000050', 'f1000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000021', 'Harbor conferences', 'published');

INSERT INTO conference_slots (id, series_id, event_id, capacity) VALUES
  ('f1000000-0000-4000-8000-000000000051', 'f1000000-0000-4000-8000-000000000050', 'f1000000-0000-4000-8000-000000000044', 1),
  ('f1000000-0000-4000-8000-000000000052', 'f1000000-0000-4000-8000-000000000050', 'f1000000-0000-4000-8000-000000000045', 1),
  ('f1000000-0000-4000-8000-000000000053', 'f1000000-0000-4000-8000-000000000050', 'f1000000-0000-4000-8000-000000000046', 1);

INSERT INTO guardian_authorities (id, guardian_id, dependent_id, scope, verified_by, valid_from) VALUES
  ('f1000000-0000-4000-8000-000000000054', 'f1000000-0000-4000-8000-000000000022', 'f1000000-0000-4000-8000-000000000020', '{"conference":true}', 'f1000000-0000-4000-8000-000000000021', now() - interval '30 days');

INSERT INTO invoices (id, issuer_id, payer_person_id, payer_key, currency, state, issued_at) VALUES
  ('f1000000-0000-4000-8000-000000000060', 'f1000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000020', 'person:f1000000-0000-4000-8000-000000000020', 'USD', 'issued', now() - interval '2 days');

INSERT INTO invoice_lines (id, invoice_id, issuer_id, payer_key, invoice_state, description, amount, currency) VALUES
  ('f1000000-0000-4000-8000-000000000061', 'f1000000-0000-4000-8000-000000000060', 'f1000000-0000-4000-8000-000000000001', 'person:f1000000-0000-4000-8000-000000000020', 'issued', 'Studio materials', 40.000000, 'USD');

INSERT INTO payments (id, invoice_id, provider, external_id, amount, currency, state, settled_at, provider_account, request_key) VALUES
  ('f1000000-0000-4000-8000-000000000062', 'f1000000-0000-4000-8000-000000000060', 'card', 'synthetic-pay-1', 15.000000, 'USD', 'settled', now() - interval '1 day', 'synthetic', 'f1000000-0000-4000-8000-000000000063');

INSERT INTO payment_line_allocations (id, payment_id, invoice_id, invoice_line_id, currency, amount, allocated_at, allocated_by, request_key) VALUES
  ('f1000000-0000-4000-8000-000000000064', 'f1000000-0000-4000-8000-000000000062', 'f1000000-0000-4000-8000-000000000060', 'f1000000-0000-4000-8000-000000000061', 'USD', 15.000000, now() - interval '1 day', 'f1000000-0000-4000-8000-000000000025', 'f1000000-0000-4000-8000-000000000065');

INSERT INTO invoices (id, issuer_id, payer_person_id, payer_key, currency, state, issued_at) VALUES
  ('f1000000-0000-4000-8000-000000000066', 'f1000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000020', 'person:f1000000-0000-4000-8000-000000000020', 'USD', 'void', now() - interval '5 days');

INSERT INTO invoice_lines (id, invoice_id, issuer_id, payer_key, invoice_state, description, amount, currency) VALUES
  ('f1000000-0000-4000-8000-000000000067', 'f1000000-0000-4000-8000-000000000066', 'f1000000-0000-4000-8000-000000000001', 'person:f1000000-0000-4000-8000-000000000020', 'void', 'Voided materials', 10.000000, 'USD');

INSERT INTO invoices (id, issuer_id, payer_id, payer_key, currency, state, issued_at) VALUES
  ('f1000000-0000-4000-8000-000000000068', 'f1000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000002', 'org:f1000000-0000-4000-8000-000000000002', 'USD', 'issued', now() - interval '3 days'),
  ('f1000000-0000-4000-8000-000000000069', 'f1000000-0000-4000-8000-000000000002', 'f1000000-0000-4000-8000-000000000003', 'org:f1000000-0000-4000-8000-000000000003', 'USD', 'issued', now() - interval '3 days');

INSERT INTO invoice_lines (id, invoice_id, issuer_id, payer_key, invoice_state, description, amount, currency) VALUES
  ('f1000000-0000-4000-8000-00000000006a', 'f1000000-0000-4000-8000-000000000068', 'f1000000-0000-4000-8000-000000000001', 'org:f1000000-0000-4000-8000-000000000002', 'issued', 'Organization tuition', 125.500000, 'USD'),
  ('f1000000-0000-4000-8000-00000000006b', 'f1000000-0000-4000-8000-000000000069', 'f1000000-0000-4000-8000-000000000002', 'org:f1000000-0000-4000-8000-000000000003', 'issued', 'Other tenant tuition', 80.000000, 'USD');

INSERT INTO entity_refs (id, class_id, kind) VALUES
  ('f1000000-0000-4000-8000-000000000070', 'f1000000-0000-4000-8000-000000000030', 'class');
INSERT INTO entity_refs (id, operation_id, kind) VALUES
  ('f1000000-0000-4000-8000-000000000071', 'f1000000-0000-4000-8000-000000000006', 'operation'),
  ('f1000000-0000-4000-8000-000000000072', 'f1000000-0000-4000-8000-000000000007', 'operation');

INSERT INTO roles (id, code, name) VALUES
  ('f1000000-0000-4000-8000-000000000073', 'teacher', 'Teacher'),
  ('f1000000-0000-4000-8000-000000000074', 'finance', 'Finance');

INSERT INTO permissions (id, code) VALUES
  ('f1000000-0000-4000-8000-000000000075', 'read_learner'),
  ('f1000000-0000-4000-8000-000000000076', 'read_gradebook'),
  ('f1000000-0000-4000-8000-000000000077', 'write_gradebook'),
  ('f1000000-0000-4000-8000-000000000078', 'read_submission'),
  ('f1000000-0000-4000-8000-000000000079', 'read_finance');

INSERT INTO role_permissions (id, role_id, permission_id) VALUES
  ('f1000000-0000-4000-8000-00000000007a', 'f1000000-0000-4000-8000-000000000073', 'f1000000-0000-4000-8000-000000000075'),
  ('f1000000-0000-4000-8000-00000000007b', 'f1000000-0000-4000-8000-000000000073', 'f1000000-0000-4000-8000-000000000076'),
  ('f1000000-0000-4000-8000-00000000007c', 'f1000000-0000-4000-8000-000000000073', 'f1000000-0000-4000-8000-000000000077'),
  ('f1000000-0000-4000-8000-00000000007d', 'f1000000-0000-4000-8000-000000000073', 'f1000000-0000-4000-8000-000000000078'),
  ('f1000000-0000-4000-8000-00000000007e', 'f1000000-0000-4000-8000-000000000074', 'f1000000-0000-4000-8000-000000000079');
INSERT INTO role_permissions (id, role_id, permission_id)
SELECT 'f1000000-0000-4000-8000-00000000007f',
       'f1000000-0000-4000-8000-000000000074',
       id
FROM permissions
WHERE code = 'write_finance';

INSERT INTO role_assignments (id, person_id, role_id, scope_id, valid_from) VALUES
  ('f1000000-0000-4000-8000-000000000080', 'f1000000-0000-4000-8000-000000000021', 'f1000000-0000-4000-8000-000000000073', 'f1000000-0000-4000-8000-000000000070', now() - interval '12 days'),
  ('f1000000-0000-4000-8000-000000000081', 'f1000000-0000-4000-8000-000000000025', 'f1000000-0000-4000-8000-000000000074', 'f1000000-0000-4000-8000-000000000071', now() - interval '12 days'),
  ('f1000000-0000-4000-8000-000000000082', 'f1000000-0000-4000-8000-000000000026', 'f1000000-0000-4000-8000-000000000073', 'f1000000-0000-4000-8000-000000000071', now() - interval '12 days'),
  ('f1000000-0000-4000-8000-00000000008c', 'f1000000-0000-4000-8000-000000000021', 'f1000000-0000-4000-8000-000000000073', 'f1000000-0000-4000-8000-000000000072', now() - interval '12 days');

INSERT INTO operation_sites (id, operation_id, site_id, valid_from) VALUES
  ('f1000000-0000-4000-8000-0000000000d0', 'f1000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000004', now() - interval '12 days'),
  ('f1000000-0000-4000-8000-0000000000d1', 'f1000000-0000-4000-8000-000000000007', 'f1000000-0000-4000-8000-000000000005', now() - interval '12 days');

INSERT INTO consent_scopes (id, controller_id, purpose, policy_version) VALUES
  ('f1000000-0000-4000-8000-000000000083', 'f1000000-0000-4000-8000-000000000001', 'instruction', '2026-01');

INSERT INTO consents (id, subject_id, actor_id, purpose, policy_revision, decision, recorded_at, is_current, consent_scope_id) VALUES
  ('f1000000-0000-4000-8000-000000000084', 'f1000000-0000-4000-8000-000000000020', 'f1000000-0000-4000-8000-000000000020', 'instruction', '2026-01', 'granted', now() - interval '12 days', true, 'f1000000-0000-4000-8000-000000000083');

INSERT INTO individual_access_grants (
  id, subject_id, grantee_id, scope_id, role_assignment_id, permission_id, granted_by, purpose, basis, consent_id, valid_from, valid_to
) VALUES
  ('f1000000-0000-4000-8000-000000000085', 'f1000000-0000-4000-8000-000000000020', 'f1000000-0000-4000-8000-000000000021', 'f1000000-0000-4000-8000-000000000070', 'f1000000-0000-4000-8000-000000000080', 'f1000000-0000-4000-8000-000000000075', 'f1000000-0000-4000-8000-000000000020', 'instruction', 'consent', 'f1000000-0000-4000-8000-000000000084', now() - interval '2 days', now() + interval '60 days'),
  ('f1000000-0000-4000-8000-000000000086', 'f1000000-0000-4000-8000-000000000020', 'f1000000-0000-4000-8000-000000000021', 'f1000000-0000-4000-8000-000000000070', 'f1000000-0000-4000-8000-000000000080', 'f1000000-0000-4000-8000-000000000076', 'f1000000-0000-4000-8000-000000000020', 'instruction', 'consent', 'f1000000-0000-4000-8000-000000000084', now() - interval '2 days', now() + interval '60 days'),
  ('f1000000-0000-4000-8000-000000000087', 'f1000000-0000-4000-8000-000000000020', 'f1000000-0000-4000-8000-000000000021', 'f1000000-0000-4000-8000-000000000070', 'f1000000-0000-4000-8000-000000000080', 'f1000000-0000-4000-8000-000000000077', 'f1000000-0000-4000-8000-000000000020', 'instruction', 'consent', 'f1000000-0000-4000-8000-000000000084', now() - interval '2 days', now() + interval '60 days'),
  ('f1000000-0000-4000-8000-000000000088', 'f1000000-0000-4000-8000-000000000020', 'f1000000-0000-4000-8000-000000000021', 'f1000000-0000-4000-8000-000000000070', 'f1000000-0000-4000-8000-000000000080', 'f1000000-0000-4000-8000-000000000078', 'f1000000-0000-4000-8000-000000000020', 'instruction', 'consent', 'f1000000-0000-4000-8000-000000000084', now() - interval '2 days', now() + interval '60 days');

INSERT INTO accounts (id, status) VALUES
  ('f1000000-0000-4000-8000-0000000000a0', 'active'),
  ('f1000000-0000-4000-8000-0000000000a1', 'active'),
  ('f1000000-0000-4000-8000-0000000000a2', 'active'),
  ('f1000000-0000-4000-8000-0000000000a3', 'active'),
  ('f1000000-0000-4000-8000-0000000000a4', 'active'),
  ('f1000000-0000-4000-8000-0000000000a5', 'active'),
  ('f1000000-0000-4000-8000-0000000000a6', 'active'),
  ('f1000000-0000-4000-8000-0000000000a7', 'active'),
  ('f1000000-0000-4000-8000-0000000000a8', 'disabled');

INSERT INTO account_person_grants (id, account_id, person_id, grant_kind, purpose, valid_from, valid_to) VALUES
  ('f1000000-0000-4000-8000-0000000000b0', 'f1000000-0000-4000-8000-0000000000a0', 'f1000000-0000-4000-8000-000000000020', 'self', NULL, now() - interval '10 days', NULL),
  ('f1000000-0000-4000-8000-0000000000b1', 'f1000000-0000-4000-8000-0000000000a1', 'f1000000-0000-4000-8000-000000000021', 'self', NULL, now() - interval '10 days', NULL),
  ('f1000000-0000-4000-8000-0000000000b2', 'f1000000-0000-4000-8000-0000000000a2', 'f1000000-0000-4000-8000-000000000022', 'self', NULL, now() - interval '10 days', NULL),
  ('f1000000-0000-4000-8000-0000000000b3', 'f1000000-0000-4000-8000-0000000000a2', 'f1000000-0000-4000-8000-000000000020', 'delegated_representation', 'conference', now() - interval '9 days', now() + interval '30 days'),
  ('f1000000-0000-4000-8000-0000000000b4', 'f1000000-0000-4000-8000-0000000000a3', 'f1000000-0000-4000-8000-000000000023', 'self', NULL, now() - interval '10 days', NULL),
  ('f1000000-0000-4000-8000-0000000000b5', 'f1000000-0000-4000-8000-0000000000a4', 'f1000000-0000-4000-8000-000000000024', 'self', NULL, now() - interval '10 days', NULL),
  ('f1000000-0000-4000-8000-0000000000b6', 'f1000000-0000-4000-8000-0000000000a5', 'f1000000-0000-4000-8000-000000000025', 'self', NULL, now() - interval '10 days', NULL),
  ('f1000000-0000-4000-8000-0000000000b7', 'f1000000-0000-4000-8000-0000000000a6', 'f1000000-0000-4000-8000-000000000026', 'self', NULL, now() - interval '10 days', NULL),
  ('f1000000-0000-4000-8000-0000000000b8', 'f1000000-0000-4000-8000-0000000000a7', 'f1000000-0000-4000-8000-000000000027', 'self', NULL, now() - interval '10 days', NULL),
  ('f1000000-0000-4000-8000-0000000000b9', 'f1000000-0000-4000-8000-0000000000a8', 'f1000000-0000-4000-8000-000000000028', 'self', NULL, now() - interval '10 days', NULL);

INSERT INTO persons (id, given_name, family_name, status) VALUES
  ('f1000000-0000-4000-8000-000000000029', 'Nia', 'Learner', 'active'),
  ('f1000000-0000-4000-8000-00000000002a', 'Una', 'Child', 'active');

INSERT INTO guardian_authorities (id, guardian_id, dependent_id, scope, verified_by, valid_from) VALUES
  ('f1000000-0000-4000-8000-000000000055', 'f1000000-0000-4000-8000-000000000022', 'f1000000-0000-4000-8000-000000000029', '{"learning":true}', 'f1000000-0000-4000-8000-000000000021', now() - interval '20 days');

INSERT INTO entity_refs (id, organization_id, kind) VALUES
  ('f1000000-0000-4000-8000-0000000000e1', 'f1000000-0000-4000-8000-000000000001', 'organization'),
  ('f1000000-0000-4000-8000-0000000000e2', 'f1000000-0000-4000-8000-000000000002', 'organization');

INSERT INTO entity_refs (id, site_id, kind) VALUES
  ('f1000000-0000-4000-8000-0000000000ee', 'f1000000-0000-4000-8000-000000000004', 'site'),
  ('f1000000-0000-4000-8000-0000000000ef', 'f1000000-0000-4000-8000-000000000005', 'site');

INSERT INTO permissions (id, code) VALUES
  ('f1000000-0000-4000-8000-0000000000e3', 'establish_organization'),
  ('f1000000-0000-4000-8000-0000000000e4', 'manage_organization'),
  ('f1000000-0000-4000-8000-0000000000e5', 'read_directory'),
  ('f1000000-0000-4000-8000-0000000000f0', 'administer_accounts');

INSERT INTO roles (id, code, name) VALUES
  ('f1000000-0000-4000-8000-0000000000e6', 'organization_administrator', 'Organization administrator'),
  ('f1000000-0000-4000-8000-0000000000e7', 'platform_operator', 'Platform Super Administrator');

INSERT INTO role_permissions (id, role_id, permission_id) VALUES
  ('f1000000-0000-4000-8000-0000000000e8', 'f1000000-0000-4000-8000-0000000000e6', 'f1000000-0000-4000-8000-0000000000e4'),
  ('f1000000-0000-4000-8000-0000000000e9', 'f1000000-0000-4000-8000-0000000000e6', 'f1000000-0000-4000-8000-0000000000e5'),
  ('f1000000-0000-4000-8000-0000000000ea', 'f1000000-0000-4000-8000-0000000000e7', 'f1000000-0000-4000-8000-0000000000e3'),
  ('f1000000-0000-4000-8000-0000000000f1', 'f1000000-0000-4000-8000-0000000000e7', 'f1000000-0000-4000-8000-0000000000f0');

INSERT INTO role_assignments (id, person_id, role_id, scope_id, valid_from) VALUES
  ('f1000000-0000-4000-8000-0000000000eb', 'f1000000-0000-4000-8000-000000000026', 'f1000000-0000-4000-8000-0000000000e7', 'f1000000-0000-4000-8000-0000000000e1', now() - interval '12 days'),
  ('f1000000-0000-4000-8000-0000000000ec', 'f1000000-0000-4000-8000-000000000026', 'f1000000-0000-4000-8000-0000000000e6', 'f1000000-0000-4000-8000-0000000000e1', now() - interval '12 days'),
  ('f1000000-0000-4000-8000-0000000000ed', 'f1000000-0000-4000-8000-000000000027', 'f1000000-0000-4000-8000-0000000000e6', 'f1000000-0000-4000-8000-0000000000e2', now() - interval '12 days');


INSERT INTO permissions (id, code) VALUES
  ('f1000000-0000-4000-8000-0000000000f2', 'read_catalog'),
  ('f1000000-0000-4000-8000-0000000000f3', 'write_catalog'),
  ('f1000000-0000-4000-8000-0000000000f4', 'write_enrollment');

INSERT INTO roles (id, code, name) VALUES
  ('f1000000-0000-4000-8000-0000000000f5', 'registrar', 'Registrar');

INSERT INTO role_permissions (id, role_id, permission_id) VALUES
  ('f1000000-0000-4000-8000-0000000000f6', 'f1000000-0000-4000-8000-0000000000f5', 'f1000000-0000-4000-8000-0000000000f2'),
  ('f1000000-0000-4000-8000-0000000000f7', 'f1000000-0000-4000-8000-0000000000f5', 'f1000000-0000-4000-8000-0000000000f3'),
  ('f1000000-0000-4000-8000-0000000000f8', 'f1000000-0000-4000-8000-0000000000f5', 'f1000000-0000-4000-8000-0000000000f4'),
  ('f1000000-0000-4000-8000-0000000000f9', 'f1000000-0000-4000-8000-0000000000f5', 'f1000000-0000-4000-8000-0000000000e5');

INSERT INTO role_permissions(id,role_id,permission_id)
SELECT md5('ws05-seed-role-permission:teacher:' || permission.code)::uuid,
  role.id,permission.id
FROM permissions permission
JOIN roles role ON role.code='teacher'
WHERE permission.code='write_conference'
ON CONFLICT DO NOTHING;

INSERT INTO role_permissions(id,role_id,permission_id)
SELECT md5('ws05-seed-role-permission:registrar:' || permission.code)::uuid,
  role.id,permission.id
FROM permissions permission
JOIN roles role ON role.code='registrar'
WHERE permission.code IN (
  'write_conference','issue_academic_record','write_attendance',
  'read_attendance','read_custody_status','write_safeguarding',
  'read_academic_record',
  'read_safeguarding','write_student_health','read_student_health',
  'write_student_support','read_student_support'
)
ON CONFLICT DO NOTHING;

INSERT INTO role_assignments (id, person_id, role_id, scope_id, valid_from) VALUES
  ('f1000000-0000-4000-8000-0000000000fa', 'f1000000-0000-4000-8000-000000000026', 'f1000000-0000-4000-8000-0000000000f5', 'f1000000-0000-4000-8000-000000000071', now() - interval '12 days'),
  ('f1000000-0000-4000-8000-0000000000fb', 'f1000000-0000-4000-8000-000000000024', 'f1000000-0000-4000-8000-0000000000f5', 'f1000000-0000-4000-8000-000000000072', now() - interval '12 days');

INSERT INTO operating_authorizations (id, operation_id, issuer_id, kind, valid_from, state, deployment_id) VALUES
  ('f1000000-0000-4000-8000-0000000000fc', 'f1000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', 'program', now() - interval '20 days', 'approved', 'f1000000-0000-4000-8000-000000000010'),
  ('f1000000-0000-4000-8000-0000000000fd', 'f1000000-0000-4000-8000-000000000007', 'f1000000-0000-4000-8000-000000000002', 'program', now() - interval '20 days', 'approved', 'f1000000-0000-4000-8000-000000000011'),
  ('f1000000-0000-4000-8000-0000000000fe', 'f1000000-0000-4000-8000-000000000006', 'f1000000-0000-4000-8000-000000000001', 'program', now() - interval '20 days', 'approved', NULL),
  ('f1000000-0000-4000-8000-0000000000ff', 'f1000000-0000-4000-8000-000000000007', 'f1000000-0000-4000-8000-000000000002', 'program', now() - interval '20 days', 'approved', NULL);

INSERT INTO guardian_authorities (id, guardian_id, dependent_id, scope, verified_by, valid_from) VALUES
  ('f1000000-0000-4000-8000-000000000056', 'f1000000-0000-4000-8000-000000000022', 'f1000000-0000-4000-8000-00000000002a', '{"enrollment":true}', 'f1000000-0000-4000-8000-000000000026', now() - interval '5 days');

INSERT INTO auth_identities (id, account_id, issuer, subject) VALUES
  ('f1000000-0000-4000-8000-0000000000c0', 'f1000000-0000-4000-8000-0000000000a0', 'https://identity.test.becomuna.local', 'learner-a'),
  ('f1000000-0000-4000-8000-0000000000c1', 'f1000000-0000-4000-8000-0000000000a1', 'https://identity.test.becomuna.local', 'teacher-a'),
  ('f1000000-0000-4000-8000-0000000000c2', 'f1000000-0000-4000-8000-0000000000a2', 'https://identity.test.becomuna.local', 'guardian-a'),
  ('f1000000-0000-4000-8000-0000000000c3', 'f1000000-0000-4000-8000-0000000000a3', 'https://identity.test.becomuna.local', 'learner-b'),
  ('f1000000-0000-4000-8000-0000000000c4', 'f1000000-0000-4000-8000-0000000000a4', 'https://identity.test.becomuna.local', 'teacher-b'),
  ('f1000000-0000-4000-8000-0000000000c5', 'f1000000-0000-4000-8000-0000000000a5', 'https://identity.test.becomuna.local', 'finance-a'),
  ('f1000000-0000-4000-8000-0000000000c6', 'f1000000-0000-4000-8000-0000000000a6', 'https://identity.test.becomuna.local', 'staff-a'),
  ('f1000000-0000-4000-8000-0000000000c7', 'f1000000-0000-4000-8000-0000000000a7', 'https://identity.test.becomuna.local', 'outsider'),
  ('f1000000-0000-4000-8000-0000000000c8', 'f1000000-0000-4000-8000-0000000000a8', 'https://identity.test.becomuna.local', 'disabled-user'),
  ('f1000000-0000-4000-8000-0000000001c0', 'f1000000-0000-4000-8000-0000000000a0', 'urn:becomuna:native', 'learner-a@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c1', 'f1000000-0000-4000-8000-0000000000a1', 'urn:becomuna:native', 'teacher-a@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c2', 'f1000000-0000-4000-8000-0000000000a2', 'urn:becomuna:native', 'guardian-a@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c3', 'f1000000-0000-4000-8000-0000000000a3', 'urn:becomuna:native', 'learner-b@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c4', 'f1000000-0000-4000-8000-0000000000a4', 'urn:becomuna:native', 'teacher-b@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c5', 'f1000000-0000-4000-8000-0000000000a5', 'urn:becomuna:native', 'finance-a@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c6', 'f1000000-0000-4000-8000-0000000000a6', 'urn:becomuna:native', 'staff-a@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c7', 'f1000000-0000-4000-8000-0000000000a7', 'urn:becomuna:native', 'outsider@example.invalid'),
  ('f1000000-0000-4000-8000-0000000001c8', 'f1000000-0000-4000-8000-0000000000a8', 'urn:becomuna:native', 'disabled-user@example.invalid');

INSERT INTO native_access_credentials (id, account_id, email, credential_hash, expires_at) VALUES
  ('f1000000-0000-4000-8000-0000000001d0', 'f1000000-0000-4000-8000-0000000000a0', 'learner-a@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d1', 'f1000000-0000-4000-8000-0000000000a1', 'teacher-a@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d2', 'f1000000-0000-4000-8000-0000000000a2', 'guardian-a@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d3', 'f1000000-0000-4000-8000-0000000000a3', 'learner-b@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d4', 'f1000000-0000-4000-8000-0000000000a4', 'teacher-b@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d5', 'f1000000-0000-4000-8000-0000000000a5', 'finance-a@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d6', 'f1000000-0000-4000-8000-0000000000a6', 'staff-a@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d7', 'f1000000-0000-4000-8000-0000000000a7', 'outsider@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years'),
  ('f1000000-0000-4000-8000-0000000001d8', 'f1000000-0000-4000-8000-0000000000a8', 'disabled-user@example.invalid', 'scrypt$16384$8$1$QxUEYQaY_jIhZKlnLZX5dwobx3zq07jv$n8pYoyHs3u0yhZsX0PWOKob3ZQOA4nCq2RhTOxLpS0UnzPSBDCCRMvIZ00V65SoFviv1HPfStiyiYIBeKfmpFw', now() + interval '5 years');

COMMIT;
