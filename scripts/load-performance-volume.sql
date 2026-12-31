-- One large synthetic institution, eight small tenants and forty tiny ones,
-- for measuring queries at a realistic volume.
--
--   psql -X -v ON_ERROR_STOP=1 -f scripts/load-performance-volume.sql \
--     postgresql://postgres:postgres@localhost:5434/becomuna_test_<name>
--
-- Only for a disposable database (named becomuna_test_...) that holds the
-- migrations and nothing else of value. It is written by the administrator,
-- not through the API: it is volume for timing, never evidence that a command
-- works. Row security, foreign keys and checks stay on. Seven row triggers that
-- only send notices are off while their tables load and on again afterwards;
-- see "Triggers" below. A second run fails on its first insert.
--
-- Every id is md5(kind, number), so a measurement can name its records.
-- Personas sign in with the issuer below and the subjects volume-learner,
-- volume-busy-learner, volume-teacher, volume-site-leader, volume-registrar,
-- volume-admin, volume-many and volume-small-admin.
--
-- -v scale=0.1 loads a tenth of the large institution's operations.
\set ON_ERROR_STOP on
\if :{?scale} \else \set scale 1 \endif
\if :{?issuer} \else \set issuer 'https://identity.test.becomuna.local' \endif
\timing on

DO $$ BEGIN
  IF current_database() NOT LIKE 'becomuna\_test\_%' THEN
    RAISE EXCEPTION 'load only a disposable becomuna_test_ database';
  END IF;
END $$;

CREATE FUNCTION pg_temp.vid(kind text, n bigint, m bigint DEFAULT 0) RETURNS uuid
LANGUAGE sql IMMUTABLE AS $$ SELECT md5('volume:' || kind || ':' || n || ':' || m)::uuid $$;

-- Tenant 1 is the large one. Tiny tenants exist for the person with a role in
-- many organizations.
CREATE TEMP TABLE tenant AS
SELECT 1 AS t, 'Northfield Learning Network' AS name, 40 AS sites,
  greatest(4, (200 * :scale)::integer) AS ops, 10 AS classes, 100 AS learners, 400 AS teachers
UNION ALL SELECT 1 + n, 'Small school ' || n, 1, 2, 5, 60, 10 FROM generate_series(1, 8) n
UNION ALL SELECT 100 + n, 'Community partner ' || n, 1, 3, 1, 10, 1 FROM generate_series(1, 40) n;

CREATE TEMP TABLE op AS
SELECT row_number() OVER (ORDER BY t.t, o)::integer AS op, t.t, o, 1 + (o - 1) % t.sites AS site,
  t.classes, t.learners, CASE WHEN o % 2 = 1 THEN 'school' ELSE 'community_learning' END AS kind
FROM tenant t CROSS JOIN generate_series(1, t.ops) o;

CREATE TEMP TABLE learner AS
SELECT row_number() OVER (ORDER BY o.op, l)::integer AS n, o.op, o.t, l, o.classes, o.kind
FROM op o CROSS JOIN generate_series(1, o.learners) l;

CREATE TEMP TABLE class_row AS
SELECT row_number() OVER (ORDER BY o.op, c)::integer AS n, o.op, o.t, c, o.kind,
  t.teachers, 1 + ((row_number() OVER (PARTITION BY o.t ORDER BY o.op, c) - 1) % t.teachers)::integer AS teacher
FROM op o JOIN tenant t ON t.t = o.t CROSS JOIN generate_series(1, o.classes) c;

-- Each learner is in three classes of the operation (fewer where it has fewer).
CREATE TEMP TABLE placement AS
SELECT row_number() OVER ()::integer AS n, x.learner, x.class, x.op, x.t, x.kind FROM (
  SELECT DISTINCT l.n AS learner, c.n AS class, l.op, l.t, l.kind
  FROM learner l CROSS JOIN generate_series(0, 2) k
  JOIN class_row c ON c.op = l.op AND c.c = 1 + (l.l + k * 3) % l.classes
  ORDER BY class, learner
) x;
CREATE INDEX ON placement (class); CREATE INDEX ON placement (learner); CREATE INDEX ON class_row (n);
CREATE INDEX ON learner (n); CREATE INDEX ON class_row (op);
ANALYZE tenant; ANALYZE op; ANALYZE learner; ANALYZE class_row; ANALYZE placement;

-- Triggers. Each would send a notice, email or push for work that is a year
-- old. notify_daily_absence and the two clash triggers also read every
-- notification per row, which makes loading at this size impractical.
ALTER TABLE daily_attendance DISABLE TRIGGER notify_daily_absence;
ALTER TABLE evaluation_revisions DISABLE TRIGGER notify_grade_release;
ALTER TABLE notifications DISABLE TRIGGER enqueue_notification_email;
ALTER TABLE notifications DISABLE TRIGGER notifications_enqueue_push;
ALTER TABLE notifications DISABLE TRIGGER notifications_apply_mute;
ALTER TABLE class_staff_assignments DISABLE TRIGGER notify_conference_clash_of_staffing;
ALTER TABLE class_sessions DISABLE TRIGGER notify_conference_clash_of_session;

INSERT INTO currencies(id, code, minor_units) VALUES (pg_temp.vid('currency', 1), 'USD', 2) ON CONFLICT DO NOTHING;
INSERT INTO organizations(id, name, legal_name, status, created_at)
SELECT pg_temp.vid('org', t), name, name, 'active', now() - interval '3 years' FROM tenant;
INSERT INTO sites(id, name, kind, timezone, status, owner_id)
SELECT pg_temp.vid('site', t, s), (ARRAY['Oak','Cedar','River','Hill','Lake','Garden','Market','Harbor'])[1 + s % 8] || ' campus ' || s,
  'physical', 'America/Los_Angeles', 'active', pg_temp.vid('org', t)
FROM tenant CROSS JOIN generate_series(1, sites) s;
INSERT INTO operations(id, operator_id, name, kind, status)
SELECT pg_temp.vid('op', op), pg_temp.vid('org', t),
  (CASE kind WHEN 'school' THEN 'School ' ELSE 'Learning center ' END) || o, kind, 'active' FROM op;
INSERT INTO operation_sites(id, operation_id, site_id, valid_from)
SELECT pg_temp.vid('opsite', op), pg_temp.vid('op', op), pg_temp.vid('site', t, site), now() - interval '2 years' FROM op;
INSERT INTO site_organizations(id, site_id, organization_id, role, valid_from)
SELECT pg_temp.vid('siteorg', t, s), pg_temp.vid('site', t, s), pg_temp.vid('org', t), 'owner', now() - interval '2 years'
FROM tenant CROSS JOIN generate_series(1, sites) s;
INSERT INTO spaces(id, site_id, name, capacity, kind, status)
SELECT pg_temp.vid('space', t * 1000 + s, r), pg_temp.vid('site', t, s), 'Room ' || r, 30, 'classroom', 'active'
FROM tenant CROSS JOIN generate_series(1, sites) s CROSS JOIN generate_series(1, 10) r;
INSERT INTO entity_refs(id, organization_id, kind) SELECT pg_temp.vid('orgref', t), pg_temp.vid('org', t), 'organization' FROM tenant;
INSERT INTO entity_refs(id, site_id, kind)
SELECT pg_temp.vid('siteref', t, s), pg_temp.vid('site', t, s), 'site' FROM tenant CROSS JOIN generate_series(1, sites) s;
INSERT INTO entity_refs(id, operation_id, kind) SELECT pg_temp.vid('opref', op), pg_temp.vid('op', op), 'operation' FROM op;
INSERT INTO calendars(id, operation_id, name, timezone)
SELECT pg_temp.vid('calendar', op), pg_temp.vid('op', op), 'Calendar', 'America/Los_Angeles' FROM op;
INSERT INTO academic_years(id, operation_id, name, starts_on, ends_on, state)
SELECT pg_temp.vid('year', op), pg_temp.vid('op', op), 'This year', current_date - 250, current_date + 110, 'active' FROM op WHERE kind = 'school';

-- Catalog: twenty programs in the large tenant, one in the others.
CREATE TEMP TABLE program AS SELECT t, p, t * 1000 + p AS n FROM tenant CROSS JOIN LATERAL generate_series(1, CASE t WHEN 1 THEN 20 ELSE 1 END) p;
INSERT INTO programs(id, publisher_id, title, status)
SELECT pg_temp.vid('program', n), pg_temp.vid('org', t), 'Program ' || p, 'active' FROM program;
INSERT INTO program_versions(id, program_id, revision, description, configuration, state, published_at)
SELECT pg_temp.vid('programv', n), pg_temp.vid('program', n), 1, 'A year of study.', '{}', 'published', now() - interval '1 year' FROM program;
INSERT INTO offerings(id, program_id, title, status)
SELECT pg_temp.vid('offering', n), pg_temp.vid('program', n), 'Program ' || p, 'available' FROM program;
INSERT INTO offering_versions(id, offering_id, program_version_id, revision, configuration, state, published_at)
SELECT pg_temp.vid('offeringv', n), pg_temp.vid('offering', n), pg_temp.vid('programv', n), 1,
  '{"creditEligible":true}', 'published', now() - interval '1 year' FROM program;
INSERT INTO deployments(id, operation_id, offering_version_id, name, state, starts_at, ends_at)
SELECT pg_temp.vid('deployment', o.op), pg_temp.vid('op', o.op),
  pg_temp.vid('offeringv', o.t * 1000 + CASE o.t WHEN 1 THEN 1 + o.o % 20 ELSE 1 END),
  'Year program ' || o.o, 'active', now() - interval '250 days', now() + interval '110 days' FROM op o;
INSERT INTO deployment_sites(id, deployment_id, site_id)
SELECT pg_temp.vid('depsite', op), pg_temp.vid('deployment', op), pg_temp.vid('site', t, site) FROM op;
INSERT INTO operating_authorizations(id, operation_id, issuer_id, kind, valid_from, state)
SELECT pg_temp.vid('opauth', op), pg_temp.vid('op', op), pg_temp.vid('org', t), 'program', now() - interval '1 year', 'approved' FROM op;
INSERT INTO classes(id, deployment_id, title, state, delivery_mode, capacity, starts_at, ends_at)
SELECT pg_temp.vid('class', n), pg_temp.vid('deployment', op),
  (ARRAY['Algebra','Biology','World history','Writing','Reading','Chemistry','Art','Music','Spanish','Health'])[1 + c % 10] || ' ' || n,
  'active', 'onsite', 60, now() - interval '240 days', now() + interval '110 days' FROM class_row;
INSERT INTO entity_refs(id, class_id, kind) SELECT pg_temp.vid('classref', n), pg_temp.vid('class', n), 'class' FROM class_row;

-- People: learners, then staff. Staff numbers start at 1,000,000.
CREATE TEMP TABLE person AS
SELECT n AS n, 'learner' AS kind, t FROM learner
UNION ALL SELECT 1000000 + t * 1000 + s, 'teacher', t FROM tenant CROSS JOIN generate_series(1, teachers) s
UNION ALL SELECT 2000000 + op, 'registrar', t FROM op
UNION ALL SELECT 3000000 + t * 1000 + s, 'site_leader', t FROM tenant CROSS JOIN generate_series(1, sites) s
UNION ALL SELECT 4000000 + t, 'admin', t FROM tenant
UNION ALL SELECT 5000000, 'many', NULL;
INSERT INTO persons(id, given_name, family_name, status)
SELECT pg_temp.vid('person', n),
  (ARRAY['Ana','Ben','Chloe','David','Elena','Farid','Grace','Hana','Isaac','Jada','Kofi','Lucia','Marcus','Nadia','Omar','Priya','Quinn','Rosa','Samuel','Tara','Uri','Vera','Wei','Ximena','Yusuf','Zoe'])[1 + n % 26],
  (ARRAY['Abbott','Baker','Castillo','Diaz','Evans','Foster','Garcia','Hughes','Ibrahim','Jensen','Kim','Lopez','Martin','Nguyen','Okafor','Patel','Quint','Reyes','Singh','Torres','Underwood','Vega','Walker','Xu','Young','Zimmer'])[1 + (n / 26) % 26]
    || CASE WHEN n < 1000000 THEN chr(97 + (n / 676) % 26) ELSE '' END, 'active'
FROM person;
INSERT INTO person_contacts(id, person_id, kind, value, verified_at)
SELECT pg_temp.vid('contact', n), pg_temp.vid('person', n), 'email', 'person-' || n || '@example.invalid', now() FROM person;
INSERT INTO accounts(id, status) SELECT pg_temp.vid('account', n), 'active' FROM person;
INSERT INTO account_person_grants(id, account_id, person_id, grant_kind, valid_from)
SELECT pg_temp.vid('self', n), pg_temp.vid('account', n), pg_temp.vid('person', n), 'self', now() - interval '1 year' FROM person;
INSERT INTO person_operation_profiles(id, person_id, operation_id, display_name, birth_date, local_identifier)
SELECT pg_temp.vid('profile', n), pg_temp.vid('person', n), pg_temp.vid('op', op), 'Learner ' || n,
  current_date - 365 * (19 + n % 40), 'L' || n FROM learner;

INSERT INTO role_assignments(id, person_id, role_id, scope_id, valid_from)
SELECT DISTINCT ON (c.op, c.teacher) pg_temp.vid('teacherrole', c.op, c.teacher), pg_temp.vid('person', 1000000 + c.t * 1000 + c.teacher),
  (SELECT becomuna_auth.staff_role('teacher', 'operation')), pg_temp.vid('opref', c.op), now() - interval '1 year' FROM class_row c;
INSERT INTO role_assignments(id, person_id, role_id, scope_id, valid_from)
SELECT pg_temp.vid('registrarrole', op), pg_temp.vid('person', 2000000 + op),
  (SELECT becomuna_auth.staff_role('registrar', 'operation')), pg_temp.vid('opref', op), now() - interval '1 year' FROM op;
INSERT INTO role_assignments(id, person_id, role_id, scope_id, valid_from)
SELECT pg_temp.vid('leaderrole', t, s), pg_temp.vid('person', 3000000 + t * 1000 + s),
  (SELECT becomuna_auth.staff_role('site_leader', 'site')), pg_temp.vid('siteref', t, s), now() - interval '1 year'
FROM tenant CROSS JOIN generate_series(1, sites) s;
INSERT INTO role_assignments(id, person_id, role_id, scope_id, valid_from)
SELECT pg_temp.vid('adminrole', t), pg_temp.vid('person', 4000000 + t),
  (SELECT becomuna_auth.staff_role('organization_administrator', 'organization')), pg_temp.vid('orgref', t), now() - interval '1 year' FROM tenant;
INSERT INTO role_assignments(id, person_id, role_id, scope_id, valid_from)
SELECT pg_temp.vid('manyrole', t), pg_temp.vid('person', 5000000),
  (SELECT becomuna_auth.staff_role('organization_administrator', 'organization')), pg_temp.vid('orgref', t), now() - interval '1 year'
FROM tenant WHERE t > 100;
INSERT INTO auth_identities(id, account_id, issuer, subject)
SELECT pg_temp.vid('identity', n), pg_temp.vid('account', n), :'issuer', subject FROM (VALUES
  (1, 'volume-learner'), (2, 'volume-busy-learner'), (1001001, 'volume-teacher'), (2000001, 'volume-registrar'),
  (3001001, 'volume-site-leader'), (4000001, 'volume-admin'), (4000002, 'volume-small-admin'), (5000000, 'volume-many')
) x(n, subject);

INSERT INTO class_staff_assignments(id, class_id, person_id, role, valid_from)
SELECT pg_temp.vid('classstaff', n), pg_temp.vid('class', n), pg_temp.vid('person', 1000000 + t * 1000 + teacher), 'teacher',
  now() - interval '1 year' FROM class_row;
INSERT INTO enrollments(id, person_id, deployment_id, state, starts_at)
SELECT pg_temp.vid('enrollment', n), pg_temp.vid('person', n), pg_temp.vid('deployment', op), 'active', now() - interval '245 days' FROM learner;
-- volume-busy-learner is in twenty more classes, in ten other programs.
INSERT INTO enrollments(id, person_id, deployment_id, state, starts_at)
SELECT pg_temp.vid('busy', o.op), pg_temp.vid('person', 2), pg_temp.vid('deployment', o.op), 'active', now() - interval '245 days'
FROM op o WHERE o.t = 1 AND o.o BETWEEN 3 AND 12;
CREATE TEMP TABLE extra AS
SELECT 10000000 + row_number() OVER (ORDER BY c.n)::integer AS n, c.n AS class, c.op FROM class_row c JOIN op o USING (op)
WHERE o.t = 1 AND o.o BETWEEN 3 AND 12 AND c.c <= 2;
INSERT INTO class_enrollments(id, class_id, enrollment_id, person_id, state, credit_mode, starts_at, deployment_id, operation_id)
SELECT pg_temp.vid('placement', n), pg_temp.vid('class', class), pg_temp.vid('enrollment', learner), pg_temp.vid('person', learner),
  'active', CASE kind WHEN 'school' THEN 'credit' ELSE 'noncredit' END, now() - interval '240 days', pg_temp.vid('deployment', op), pg_temp.vid('op', op)
FROM placement;
INSERT INTO class_enrollments(id, class_id, enrollment_id, person_id, state, credit_mode, starts_at, deployment_id, operation_id)
SELECT pg_temp.vid('placement', n), pg_temp.vid('class', class), pg_temp.vid('busy', op), pg_temp.vid('person', 2),
  'active', 'credit', now() - interval '240 days', pg_temp.vid('deployment', op), pg_temp.vid('op', op) FROM extra;
INSERT INTO placement(n, learner, class, op, t, kind) SELECT n, 2, class, op, 1, 'school' FROM extra;
INSERT INTO academic_student_records(id, person_id, institution_id, student_number, status)
SELECT pg_temp.vid('studentrecord', n), pg_temp.vid('person', n), pg_temp.vid('org', t), 'S' || n, 'active' FROM learner WHERE kind = 'school';

ANALYZE; DISCARD PLANS;

-- A teacher reads a learner's work through a grant for that learner.
INSERT INTO assets(id, owner_id, storage_key, mime_type, digest, rights_state)
SELECT pg_temp.vid('policyasset', t), pg_temp.vid('org', t), 'volume/policy/' || t, 'application/pdf', md5(t::text) || md5(t::text), 'owned' FROM tenant;
INSERT INTO documents(id, owner_id, title, classification)
SELECT pg_temp.vid('policydoc', t), pg_temp.vid('org', t), 'Teaching duties', 'internal' FROM tenant;
INSERT INTO document_versions(id, document_id, revision, asset_id, digest)
SELECT pg_temp.vid('policyv', t), pg_temp.vid('policydoc', t), 1, pg_temp.vid('policyasset', t), md5(t::text) || md5(t::text) FROM tenant;
INSERT INTO individual_access_grants(id, subject_id, grantee_id, scope_id, role_assignment_id, permission_id, granted_by, purpose, basis,
  evidence_id, valid_from, valid_to)
SELECT pg_temp.vid('grant:' || perm.code, p.n), pg_temp.vid('person', p.learner), pg_temp.vid('person', 1000000 + c.t * 1000 + c.teacher),
  pg_temp.vid('classref', c.n), pg_temp.vid('teacherrole', c.op, c.teacher), perm.id, pg_temp.vid('person', 2000000 + c.op),
  'instruction', 'institutional_duty', pg_temp.vid('policyv', c.t), now() - interval '240 days', now() + interval '200 days'
FROM placement p JOIN class_row c ON c.n = p.class
JOIN permissions perm ON perm.code IN ('read_learner', 'read_gradebook', 'write_gradebook', 'read_submission');

-- Curriculum: thirty courses of sixty activities; ten finished by each learner.
CREATE TEMP TABLE course AS SELECT g AS n FROM generate_series(1, 30) g;
INSERT INTO courses(id, publisher_id, title, code) SELECT pg_temp.vid('course', n), pg_temp.vid('org', 1), 'Course ' || n, 'C' || n FROM course;
INSERT INTO course_versions(id, course_id, revision, title, state, published_at)
SELECT pg_temp.vid('coursev', n), pg_temp.vid('course', n), 1, 'Course ' || n, 'published', now() - interval '1 year' FROM course;
INSERT INTO course_units(id, course_version_id, title, position)
SELECT pg_temp.vid('unit', n, u), pg_temp.vid('coursev', n), 'Unit ' || u, u FROM course CROSS JOIN generate_series(1, 4) u;
INSERT INTO lessons(id, unit_id, title, position)
SELECT pg_temp.vid('lesson', n * 10 + u, l), pg_temp.vid('unit', n, u), 'Lesson ' || l, l
FROM course CROSS JOIN generate_series(1, 4) u CROSS JOIN generate_series(1, 5) l;
INSERT INTO activities(id, lesson_id, title, kind, position, configuration)
SELECT pg_temp.vid('activity', n, (u - 1) * 15 + (l - 1) * 3 + a), pg_temp.vid('lesson', n * 10 + u, l), 'Activity ' || a, 'reading', a, '{}'
FROM course CROSS JOIN generate_series(1, 4) u CROSS JOIN generate_series(1, 5) l CROSS JOIN generate_series(1, 3) a;
INSERT INTO course_adoptions(id, operation_id, course_version_id, approved_by, valid_from)
SELECT DISTINCT ON (c.op, 1 + c.n % 30) pg_temp.vid('adoption', c.op, 1 + c.n % 30), pg_temp.vid('op', c.op), pg_temp.vid('coursev', 1 + c.n % 30),
  pg_temp.vid('person', 2000000 + c.op), now() - interval '250 days' FROM class_row c WHERE t = 1;
INSERT INTO class_curriculum_adoptions(id, class_id, adoption_id, valid_from)
SELECT pg_temp.vid('classadoption', n), pg_temp.vid('class', n), pg_temp.vid('adoption', op, 1 + n % 30), now() - interval '250 days'
FROM class_row WHERE t = 1;
INSERT INTO activity_completions(id, class_enrollment_id, activity_id, completed_at, basis)
SELECT pg_temp.vid('completion', p.n, a), pg_temp.vid('placement', p.n), pg_temp.vid('activity', 1 + p.class % 30, a),
  now() - (200 - a * 5) * interval '1 day', '{"source":"learner"}' FROM placement p CROSS JOIN generate_series(1, 10) a WHERE p.t = 1;

ANALYZE; DISCARD PLANS;

-- Weekly sessions: 24 held, 12 to come. Attendance of each held one.
INSERT INTO calendar_events(id, calendar_id, title, kind, starts_at, ends_at, state)
SELECT pg_temp.vid('event', c.n, w), pg_temp.vid('calendar', c.op), 'Class session', 'instruction', x.at, x.at + interval '50 minutes',
  CASE WHEN w <= 24 THEN 'completed' ELSE 'scheduled' END
FROM class_row c CROSS JOIN generate_series(1, 36) w
CROSS JOIN LATERAL (SELECT date_trunc('day', now()) + (w - 25) * interval '7 days' + (1 + c.n % 6) * interval '1 day' + (15 + c.n % 8) * interval '1 hour' AS at) x;
INSERT INTO class_sessions(id, class_id, delivery_mode, event_id, state)
SELECT pg_temp.vid('session', c.n, w), pg_temp.vid('class', c.n), 'onsite', pg_temp.vid('event', c.n, w),
  CASE WHEN w <= 24 THEN 'completed' ELSE 'scheduled' END FROM class_row c CROSS JOIN generate_series(1, 36) w;
INSERT INTO session_staff(id, session_id, person_id, role)
SELECT pg_temp.vid('sessionstaff', c.n, w), pg_temp.vid('session', c.n, w), pg_temp.vid('person', 1000000 + c.t * 1000 + c.teacher), 'facilitator'
FROM class_row c CROSS JOIN generate_series(1, 36) w;
INSERT INTO session_participants(id, session_id, class_enrollment_id)
SELECT pg_temp.vid('participant', p.n, w), pg_temp.vid('session', p.class, w), pg_temp.vid('placement', p.n)
FROM placement p CROSS JOIN generate_series(1, 24) w;
INSERT INTO session_attendance(id, participant_id, recorded_by, state, observed_at)
SELECT pg_temp.vid('attendance', p.n, w), pg_temp.vid('participant', p.n, w), pg_temp.vid('person', 1000000 + c.t * 1000 + c.teacher),
  CASE (p.n + w * 7) % 20 WHEN 0 THEN 'absent' WHEN 1 THEN 'late' ELSE 'present' END, now() - (25 - w) * interval '7 days'
FROM placement p JOIN class_row c ON c.n = p.class CROSS JOIN generate_series(1, 24) w;

ANALYZE; DISCARD PLANS;

-- Daily attendance of the schools, 170 weekdays.
CREATE TEMP TABLE school_day AS SELECT d::date AS day FROM generate_series(current_date - 238, current_date, interval '1 day') d
WHERE extract(isodow FROM d) < 6 ORDER BY d DESC LIMIT 170;
INSERT INTO daily_attendance(id, enrollment_id, attendance_date, state, recorded_by)
SELECT pg_temp.vid('daily', l.n, d.day - date '2020-01-01'), pg_temp.vid('enrollment', l.n), d.day,
  CASE (l.n + (d.day - date '2020-01-01') * 7) % 25 WHEN 0 THEN 'absent' WHEN 1 THEN 'late' ELSE 'present' END, pg_temp.vid('person', 2000000 + l.op)
FROM learner l CROSS JOIN school_day d WHERE l.kind = 'school';

ANALYZE; DISCARD PLANS;

-- Ten assignments a class, eight past due; most work sent and graded.
INSERT INTO assignments(id, class_id, title, state)
SELECT pg_temp.vid('assignment', n, a), pg_temp.vid('class', n), 'Assignment ' || a, 'published' FROM class_row CROSS JOIN generate_series(1, 10) a;
INSERT INTO assignment_revisions(id, assignment_id, revision, instructions, due_at, published_at)
SELECT pg_temp.vid('assignmentr', n, a), pg_temp.vid('assignment', n, a), 1, 'Read the chapter and answer the questions.',
  now() + (a - 9) * interval '14 days' + interval '5 days', now() - interval '200 days' FROM class_row CROSS JOIN generate_series(1, 10) a;
INSERT INTO assignment_recipients(id, assignment_revision_id, class_enrollment_id)
SELECT pg_temp.vid('recipient', p.n, a), pg_temp.vid('assignmentr', p.class, a), pg_temp.vid('placement', p.n)
FROM placement p CROSS JOIN generate_series(1, 10) a;
INSERT INTO gradebook_items(id, class_id, assignment_id, administration_key, title, category, max_points)
SELECT pg_temp.vid('item', n, a), pg_temp.vid('class', n), pg_temp.vid('assignment', n, a), 'none', 'Assignment ' || a, 'assignment', 100
FROM class_row CROSS JOIN generate_series(1, 10) a;
INSERT INTO evaluations(id, item_id, administration_key, class_enrollment_id, class_id)
SELECT pg_temp.vid('evaluation', p.n, a), pg_temp.vid('item', p.class, a), 'none', pg_temp.vid('placement', p.n), pg_temp.vid('class', p.class)
FROM placement p CROSS JOIN generate_series(1, 10) a;
INSERT INTO submissions(id, recipient_id, attempt_no, state)
SELECT pg_temp.vid('submission', p.n, a), pg_temp.vid('recipient', p.n, a), 1, CASE WHEN a < 8 THEN 'reviewed' ELSE 'submitted' END
FROM placement p CROSS JOIN generate_series(1, 8) a WHERE (p.n + a) % 10 <> 0;
INSERT INTO submission_revisions(id, submission_id, revision, response, submitted_at)
SELECT pg_temp.vid('submissionr', p.n, a), pg_temp.vid('submission', p.n, a), 1, jsonb_build_object('text', repeat('An answer in a few words. ', 12)),
  now() + (a - 9) * interval '14 days' FROM placement p CROSS JOIN generate_series(1, 8) a WHERE (p.n + a) % 10 <> 0;
INSERT INTO evaluation_revisions(id, evaluation_id, class_enrollment_id, class_id, administration_key, revision, submission_revision_id, points,
  state, evaluator_id, recorded_at, disposition, released_at)
SELECT pg_temp.vid('evaluationr', p.n, a), pg_temp.vid('evaluation', p.n, a), pg_temp.vid('placement', p.n), pg_temp.vid('class', p.class), 'none', 1,
  pg_temp.vid('submissionr', p.n, a), 60 + (p.n + a) % 41, 'finalized', pg_temp.vid('person', 1000000 + c.t * 1000 + c.teacher),
  now() + (a - 8) * interval '14 days', 'scored', now() + (a - 8) * interval '14 days'
FROM placement p JOIN class_row c ON c.n = p.class CROSS JOIN generate_series(1, 7) a WHERE (p.n + a) % 10 <> 0;

-- One piece of work in twenty has a file.
CREATE TEMP TABLE sent_file AS SELECT p.n, a, p.learner, p.op, p.t FROM placement p CROSS JOIN generate_series(1, 8) a
WHERE (p.n + a) % 20 = 1;
INSERT INTO assets(id, owner_id, storage_key, mime_type, digest, rights_state)
SELECT pg_temp.vid('file', n, a), pg_temp.vid('org', t), 'volume/work/' || n || '/' || a, 'application/pdf', md5(n || ':' || a) || md5(a || ':' || n), 'owned' FROM sent_file;
INSERT INTO file_upload_intents(id, organization_id, operation_id, actor_id, recipient_id, content_type, byte_size, sha256, state, expires_at,
  verified_at, activated_asset_id, scan_provider, scan_reference, activated_at)
SELECT pg_temp.vid('file', n, a), pg_temp.vid('org', t), pg_temp.vid('op', op), pg_temp.vid('person', learner), pg_temp.vid('recipient', n, a),
  'application/pdf', 20000, md5(n || ':' || a) || md5(a || ':' || n), 'verified', now() - interval '1 day', now() - interval '10 days',
  pg_temp.vid('file', n, a), 'volume', 'volume', now() - interval '10 days' FROM sent_file;
INSERT INTO submission_assets(id, revision_id, asset_id)
SELECT pg_temp.vid('sentasset', n, a), pg_temp.vid('submissionr', n, a), pg_temp.vid('file', n, a) FROM sent_file;

-- A discussion in each class; a private conversation for one learner in five.
INSERT INTO communication_threads(id, scope_id, subject, thread_kind, state, created_by)
SELECT pg_temp.vid('discussion', n), pg_temp.vid('classref', n), 'Questions about the reading', 'class_discussion', 'open',
  pg_temp.vid('person', 1000000 + t * 1000 + teacher) FROM class_row;
INSERT INTO communication_messages(id, thread_id, sender_id, body, sent_at)
SELECT pg_temp.vid('discussionm', n, m), pg_temp.vid('discussion', n), pg_temp.vid('person', 1000000 + t * 1000 + teacher),
  'Please bring your notes to the next session.', now() - m * interval '1 day' FROM class_row CROSS JOIN generate_series(1, 15) m;
CREATE TEMP TABLE chat AS SELECT DISTINCT ON (p.learner) p.learner AS n, p.class, c.t, c.teacher FROM placement p JOIN class_row c ON c.n = p.class
WHERE p.learner % 5 = 1 ORDER BY p.learner, p.n;
INSERT INTO communication_threads(id, scope_id, subject, thread_kind, state, created_by)
SELECT pg_temp.vid('chat', n), pg_temp.vid('classref', class), 'Missed session', 'private', 'open', pg_temp.vid('person', n) FROM chat;
INSERT INTO communication_participants(id, thread_id, person_id, valid_from)
SELECT pg_temp.vid('chatp', n, k), pg_temp.vid('chat', n), pg_temp.vid('person', CASE k WHEN 1 THEN n ELSE 1000000 + t * 1000 + teacher END), now() - interval '90 days'
FROM chat CROSS JOIN generate_series(1, 2) k;
INSERT INTO communication_messages(id, thread_id, sender_id, body, sent_at)
SELECT pg_temp.vid('chatm', n, m), pg_temp.vid('chat', n), pg_temp.vid('person', CASE m % 2 WHEN 1 THEN n ELSE 1000000 + t * 1000 + teacher END),
  'Thank you, I will send it tomorrow.', now() - m * interval '3 hours' FROM chat CROSS JOIN generate_series(1, 12) m;
INSERT INTO notifications(id, person_id, kind, payload, state, created_at)
SELECT pg_temp.vid('notice', p.n, k), pg_temp.vid('person', p.n), CASE k % 3 WHEN 0 THEN 'academic' WHEN 1 THEN 'message' ELSE 'workflow' END,
  jsonb_build_object('title', 'An update', 'source', 'volume'), CASE WHEN k <= 4 THEN 'unread' ELSE 'read' END, now() - k * interval '9 days'
FROM person p CROSS JOIN generate_series(1, 20) k;

-- Invoices: two for half the learners, one a week to partner organizations.
CREATE TEMP TABLE bill AS
SELECT l.n * 10 + k AS n, l.t, l.n AS learner, NULL::integer AS payer FROM learner l CROSS JOIN generate_series(1, 2) k WHERE l.n % 2 = 0
UNION ALL SELECT 90000000 + g, 1, NULL, 101 + g % 40 FROM generate_series(1, 200) g;
INSERT INTO invoices(id, issuer_id, payer_person_id, payer_id, payer_key, currency, state, issued_at)
SELECT pg_temp.vid('invoice', n), pg_temp.vid('org', t), CASE WHEN payer IS NULL THEN pg_temp.vid('person', learner) END, pg_temp.vid('org', payer),
  CASE WHEN payer IS NULL THEN 'person:' || pg_temp.vid('person', learner) ELSE 'org:' || pg_temp.vid('org', payer) END,
  'USD', 'issued', now() - (n % 200) * interval '1 day' FROM bill;
INSERT INTO invoice_lines(id, invoice_id, issuer_id, payer_key, invoice_state, description, amount, currency)
SELECT pg_temp.vid('line', n, k), pg_temp.vid('invoice', n), pg_temp.vid('org', t),
  CASE WHEN payer IS NULL THEN 'person:' || pg_temp.vid('person', learner) ELSE 'org:' || pg_temp.vid('org', payer) END, 'issued',
  CASE k WHEN 1 THEN 'Tuition' ELSE 'Materials' END, CASE k WHEN 1 THEN 250 ELSE 40 END, 'USD' FROM bill CROSS JOIN generate_series(1, 2) k;
INSERT INTO payments(id, invoice_id, provider, external_id, amount, currency, state, settled_at, provider_account, request_key)
SELECT pg_temp.vid('payment', n), pg_temp.vid('invoice', n), 'card', 'volume-' || n, 250, 'USD', 'settled', now() - interval '1 day', 'volume', pg_temp.vid('paykey', n)
FROM bill WHERE n % 3 <> 0;
INSERT INTO payment_line_allocations(id, payment_id, invoice_id, invoice_line_id, currency, amount, allocated_at, allocated_by, request_key)
SELECT pg_temp.vid('allocation', n), pg_temp.vid('payment', n), pg_temp.vid('invoice', n), pg_temp.vid('line', n, 1), 'USD', 250, now(),
  pg_temp.vid('person', 4000000 + t), pg_temp.vid('allockey', n) FROM bill WHERE n % 3 <> 0;

-- Applications from learners of the next program over.
INSERT INTO applications(id, deployment_id, person_id, submitted_at, state)
SELECT pg_temp.vid('application', l.n), pg_temp.vid('deployment', o.op), pg_temp.vid('person', l.n), now() - (l.n % 60) * interval '1 day',
  CASE l.n % 4 WHEN 0 THEN 'submitted' ELSE 'decided' END
FROM learner l JOIN op o ON o.op = l.op + 1 AND o.t = l.t WHERE l.n % 7 = 0;

ALTER TABLE daily_attendance ENABLE TRIGGER notify_daily_absence;
ALTER TABLE evaluation_revisions ENABLE TRIGGER notify_grade_release;
ALTER TABLE notifications ENABLE TRIGGER enqueue_notification_email;
ALTER TABLE notifications ENABLE TRIGGER notifications_enqueue_push;
ALTER TABLE notifications ENABLE TRIGGER notifications_apply_mute;
ALTER TABLE class_staff_assignments ENABLE TRIGGER notify_conference_clash_of_staffing;
ALTER TABLE class_sessions ENABLE TRIGGER notify_conference_clash_of_session;
VACUUM (ANALYZE);
SELECT relname, n_live_tup FROM pg_stat_user_tables WHERE n_live_tup > 0 ORDER BY n_live_tup DESC LIMIT 60;
