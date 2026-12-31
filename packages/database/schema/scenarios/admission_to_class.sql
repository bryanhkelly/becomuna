-- From application to class: a program that takes applications is found without
-- an open class, only enrollment staff and the people behind an application
-- write to each other, a child is written to through the guardian who handles
-- enrollment, a free seat goes to the person who waited longest, and a
-- deferral is one at a time. Fixtures roll back.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('fd280000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.act(n integer) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('becomuna.actor_person_id', pg_temp.k(10+n)::text, true) $$;
CREATE FUNCTION pg_temp.refused(p_sql text, p_message text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE observed text := 'nothing';
BEGIN
  BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN observed := SQLERRM; END;
  IF observed NOT LIKE '%' || p_message || '%' THEN RAISE EXCEPTION 'expected "%", got "%" from %', p_message, observed, p_sql; END IF;
END $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Community college','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(3),pg_temp.k(1),'Community learning','school','active');
INSERT INTO entity_refs(id,organization_id,operation_id,kind) VALUES
  (pg_temp.k(101),pg_temp.k(1),NULL,'organization'),(pg_temp.k(103),NULL,pg_temp.k(3),'operation');
-- 10 staff, 11 adult applicant, 12 guardian of 13, 13 applicant under 18.
INSERT INTO persons(id,given_name,family_name,status) VALUES (pg_temp.k(10),'Admissions','Officer','active'),
  (pg_temp.k(11),'Ada','Applicant','active'),(pg_temp.k(12),'Grace','Guardian','active'),(pg_temp.k(13),'Young','Applicant','active');
INSERT INTO person_contacts(id,person_id,kind,value) VALUES (pg_temp.k(19),pg_temp.k(11),'email','Ada@example.test');
INSERT INTO roles(id,code,name) VALUES (pg_temp.k(40),'registrar','Registrar') ON CONFLICT (code) DO NOTHING;
SELECT id AS registrar FROM roles WHERE code='registrar' \gset
INSERT INTO permissions(id,code) VALUES (pg_temp.k(42),'write_enrollment') ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id) SELECT gen_random_uuid(),:'registrar',id FROM permissions WHERE code='write_enrollment' ON CONFLICT DO NOTHING;
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES (pg_temp.k(44),pg_temp.k(10),:'registrar',pg_temp.k(103),now()-interval '1 hour');
INSERT INTO accounts(id,status) SELECT pg_temp.k(50+n),'active' FROM generate_series(0,3) n;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  SELECT pg_temp.k(60+n),pg_temp.k(50+n),pg_temp.k(10+n),'self',now()-interval '1 hour' FROM generate_series(0,3) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(70+n),pg_temp.k(50+n),'to-class-'||n,now()+interval '1 hour',pg_temp.k(10+n),pg_temp.k(60+n),now()-interval '1 minute',now(),'password' FROM generate_series(0,3) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT pg_temp.k(80+n),pg_temp.k(70+n),pg_temp.k(50+n),pg_temp.k(10+n),pg_temp.k(60+n),'self','self',now()-interval '1 minute' FROM generate_series(0,3) n;
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(110),pg_temp.k(1),'Health','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(111),pg_temp.k(110),1,'Health','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(112),pg_temp.k(110),'Health','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(113),pg_temp.k(112),pg_temp.k(111),1,'{}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(114),pg_temp.k(3),pg_temp.k(113),'Health','active');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES (pg_temp.k(115),pg_temp.k(114),'Health one','active','onsite',1);
INSERT INTO registration_windows(id,deployment_id,class_id,opens_at,audience,eligibility,state) VALUES (pg_temp.k(116),pg_temp.k(114),pg_temp.k(115),now()-interval '1 day','invited','{}','open');
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES
  (pg_temp.k(117),pg_temp.k(12),pg_temp.k(13),'{"learning":true}',pg_temp.k(10),now()-interval '1 day');
INSERT INTO applications(id,deployment_id,person_id,state,submitted_at) VALUES (pg_temp.k(120),pg_temp.k(114),pg_temp.k(11),'submitted',now()),
  (pg_temp.k(121),pg_temp.k(114),pg_temp.k(13),'submitted',now());
INSERT INTO declared_birth_dates(person_id,birth_date) VALUES (pg_temp.k(11),'1990-01-01'),
  (pg_temp.k(13),(current_date-interval '16 years')::date);
SELECT set_config('becomuna.workspace_organization_id',pg_temp.k(1)::text,true),
  set_config('becomuna.workspace_operation_ids',pg_temp.k(3)::text,true),
  set_config('becomuna.workspace_organization_wide','false',true) \gset scope_
CREATE FUNCTION pg_temp.expect(p_ok boolean, p_what text) RETURNS void LANGUAGE plpgsql AS
  $$ BEGIN IF p_ok IS NOT TRUE THEN RAISE EXCEPTION 'failed: %', p_what; END IF; END $$;
CREATE FUNCTION pg_temp.writes(a integer, b integer) RETURNS boolean LANGUAGE sql AS $$
  SELECT EXISTS (SELECT 1 FROM becomuna_auth.private_message_peers(pg_temp.k(1),pg_temp.k(a),pg_temp.k(b))) $$;

CREATE FUNCTION pg_temp.denied(p_sql text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE observed text := 'nothing';
BEGIN
  BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN observed := SQLSTATE; END;
  IF observed <> '42501' THEN RAISE EXCEPTION 'expected a denial, got % from %', observed, p_sql; END IF;
END $$;

-- Finding the program: only once the organization chose applications and opened them.
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.act(2);
SELECT pg_temp.expect(NOT EXISTS (SELECT 1 FROM becomuna_auth.deployment_admission(pg_temp.k(114)) a WHERE a.takes_applications),'a program without the setting takes no applications');
RESET ROLE;
INSERT INTO program_version_settings(program_version_id,organization_id,audience,adult_bands,min_age,admission,created_by,updated_by)
  VALUES (pg_temp.k(111),pg_temp.k(1),'adults','{adult_core}',18,'application',pg_temp.k(10),pg_temp.k(10));
SELECT pg_temp.expect(NOT becomuna_auth.deployment_applications_open(pg_temp.k(114)),'an unreleased program is closed');
INSERT INTO program_version_releases(program_version_id,organization_id,offering_id,offering_version_id,published_at,published_by,
    registration_open,registration_changed_at,registration_changed_by,page_live,page_changed_at,page_changed_by)
  VALUES (pg_temp.k(111),pg_temp.k(1),pg_temp.k(112),pg_temp.k(113),now(),pg_temp.k(10),true,now(),pg_temp.k(10),true,now(),pg_temp.k(10));
SELECT pg_temp.expect(becomuna_auth.deployment_applications_open(pg_temp.k(114)),'a released program is open');

-- Writing: the adult directly, the child only through a guardian who handles enrollment.
SELECT pg_temp.expect(pg_temp.writes(10,11) AND pg_temp.writes(11,10),'staff and an adult applicant write to each other');
SELECT pg_temp.expect(NOT pg_temp.writes(10,13) AND NOT pg_temp.writes(13,10),'staff and a child do not');
SELECT pg_temp.expect(NOT pg_temp.writes(10,12),'nor a guardian without enrollment authority');
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES
  (pg_temp.k(118),pg_temp.k(12),pg_temp.k(13),'{"enrollment":true}',pg_temp.k(10),now()-interval '1 day');
SELECT pg_temp.expect(pg_temp.writes(10,12) AND pg_temp.writes(12,10) AND NOT pg_temp.writes(10,13),'the enrollment guardian is the one written to');
SELECT pg_temp.expect(NOT pg_temp.writes(11,12) AND NOT pg_temp.writes(12,11),'applicants do not reach each other');
DELETE FROM role_permissions WHERE role_id=:'registrar';
SELECT pg_temp.expect(NOT pg_temp.writes(10,11),'staff who do not work on enrollment write to no applicant');
INSERT INTO role_permissions(id,role_id,permission_id) SELECT gen_random_uuid(),:'registrar',id FROM permissions WHERE code='write_enrollment' ON CONFLICT DO NOTHING;
UPDATE applications SET state='withdrawn' WHERE id=pg_temp.k(120);
SELECT pg_temp.expect(NOT pg_temp.writes(10,11),'a withdrawn application ends it');
UPDATE applications SET state='submitted' WHERE id=pg_temp.k(120);

INSERT INTO roles(id,code,name) VALUES (pg_temp.k(41),'guardian','Guardian') ON CONFLICT (code) DO NOTHING;
INSERT INTO permissions(id,code) VALUES (pg_temp.k(43),'guardian_relationship') ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id) SELECT gen_random_uuid(),r.id,p.id FROM roles r, permissions p
  WHERE r.code='guardian' AND p.code='guardian_relationship' ON CONFLICT DO NOTHING;
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
  SELECT pg_temp.k(45),pg_temp.k(12),id,pg_temp.k(103),now()-interval '1 hour' FROM roles WHERE code='guardian';

-- One seat, two waiting: the first in line, once, and nobody else until it is free.
INSERT INTO waitlist_entries(id,window_id,person_id,state,queued_at) VALUES
  (pg_temp.k(130),pg_temp.k(116),pg_temp.k(13),'waiting',now()-interval '1 hour'),
  (pg_temp.k(131),pg_temp.k(116),pg_temp.k(11),'waiting',now()-interval '2 hours');
SELECT pg_temp.expect(becomuna_auth.promote_waitlist(pg_temp.k(116),pg_temp.k(140))=pg_temp.k(140),'a free seat is offered');
SELECT pg_temp.expect((SELECT waitlist_id FROM seat_reservations WHERE id=pg_temp.k(140))=pg_temp.k(131),'to the person who waited longest');
SELECT pg_temp.expect(becomuna_auth.promote_waitlist(pg_temp.k(116),pg_temp.k(141)) IS NULL,'a held seat is not offered twice');
SELECT pg_temp.expect((SELECT count(*) FROM notifications WHERE payload->>'event'='class.seat.offered')=1,'one person is told');
UPDATE seat_reservations SET expires_at=now()-interval '8 days' WHERE id=pg_temp.k(140);
SELECT pg_temp.expect(becomuna_auth.pass_on_unclaimed_seats(10)=0,'an old lapsed hold wakes nobody');
UPDATE seat_reservations SET expires_at=now()-interval '1 minute' WHERE id=pg_temp.k(140);
SELECT pg_temp.expect(becomuna_auth.pass_on_unclaimed_seats(10)=1 AND becomuna_auth.pass_on_unclaimed_seats(10)=0,'a lapsed seat passes on once');
SELECT pg_temp.expect((SELECT array_agg(person_id ORDER BY person_id) FROM notifications WHERE payload->>'event'='class.seat.offered')
  = ARRAY[pg_temp.k(11),pg_temp.k(12),pg_temp.k(13)],'the child and the guardian are told');

-- Closed applications: refused for the applicant, not for staff, whose sending is
-- recorded; one sent back with a question is still answered.
UPDATE program_version_releases SET registration_open=false WHERE program_version_id=pg_temp.k(111);
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(214),pg_temp.k(3),pg_temp.k(113),'Health later','active');
INSERT INTO applications(id,deployment_id,person_id,state,submitted_at) VALUES (pg_temp.k(220),pg_temp.k(214),pg_temp.k(11),'draft',NULL);
CREATE FUNCTION pg_temp.send(n integer, p_id integer) RETURNS text LANGUAGE sql AS $$
  SELECT s.state FROM becomuna_auth.submit_application(pg_temp.k(70+n),'to-class-'||n,pg_temp.k(214),pg_temp.k(p_id),pg_temp.k(11)) s $$;
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.act(1);
SELECT pg_temp.refused('SELECT pg_temp.send(1,220)','applications are closed');
SELECT pg_temp.refused('SELECT pg_temp.send(1,221)','applications are closed');
SELECT pg_temp.refused(format('SELECT * FROM becomuna_auth.save_application_draft(%L,''to-class-1'',%L,%L,%L)',pg_temp.k(71),pg_temp.k(214),pg_temp.k(222),pg_temp.k(11)),'applications are closed');
SELECT pg_temp.act(0);
SELECT pg_temp.expect(pg_temp.send(0,220)='submitted' AND pg_temp.send(0,220)='submitted','staff send it');
RESET ROLE;
SELECT pg_temp.expect((SELECT count(*) FROM audit_events WHERE action='application.sent_after_closing' AND object_id=pg_temp.k(220) AND actor_id=pg_temp.k(10))=1,'and that is recorded once');
UPDATE applications SET state='draft' WHERE id=pg_temp.k(220);
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.act(1);
SELECT pg_temp.expect((SELECT applications_open FROM becomuna_auth.deployment_admission(pg_temp.k(214))),'an application sent back stays open to its applicant');
SELECT pg_temp.expect(pg_temp.send(1,220)='submitted','and is sent again');
SELECT pg_temp.expect(NOT (SELECT applications_open FROM becomuna_auth.deployment_admission(pg_temp.k(214))),'then it is closed again');
RESET ROLE;
UPDATE program_version_releases SET registration_open=true WHERE program_version_id=pg_temp.k(111);

-- Deferring, as the restricted role.
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES (pg_temp.k(150),pg_temp.k(11),pg_temp.k(114),'active',now()-interval '1 day');
CREATE FUNCTION pg_temp.defer(n integer, p_id integer, p_days integer) RETURNS void LANGUAGE sql AS $$
  SELECT count(*) FROM becomuna_auth.defer_enrollment(pg_temp.k(70+n),'to-class-'||n,pg_temp.k(p_id),NULL,pg_temp.k(150),
    current_date+p_days,'Family reasons') $$;
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.act(1);
SELECT pg_temp.denied('SELECT pg_temp.defer(1,160,30)');
SELECT pg_temp.denied(format('SELECT * FROM becomuna_auth.list_enrollment_deferrals(%L,NULL,NULL,10,NULL)',pg_temp.k(3)));
SELECT pg_temp.denied(format('SELECT * FROM becomuna_auth.list_class_waitlists(%L,NULL,10,NULL)',pg_temp.k(3)));
SELECT pg_temp.denied(format('SELECT * FROM becomuna_auth.application_progress_summary(%L,NULL,NULL,NULL)',pg_temp.k(3)));
SELECT pg_temp.denied('SELECT * FROM enrollment_deferrals');
SELECT pg_temp.act(0);
SELECT pg_temp.refused('SELECT pg_temp.defer(0,160,-2)','return date must be later');
SELECT pg_temp.defer(0,160,30); SELECT pg_temp.defer(0,160,30); SELECT pg_temp.defer(0,161,60);
SELECT pg_temp.expect((SELECT array_agg(return_on) FROM becomuna_auth.list_enrollment_deferrals(pg_temp.k(3),NULL,NULL,10,NULL))=ARRAY[current_date+60],'one open deferral with the last date');
RESET ROLE;
SELECT pg_temp.expect((SELECT count(*) FROM enrollment_deferrals WHERE ended_at IS NULL)=1 AND (SELECT count(*) FROM enrollment_deferrals)=2,'the earlier one is kept, ended');
SELECT pg_temp.expect(becomuna_auth.ensure_program_enrollment(pg_temp.k(11),pg_temp.k(114),pg_temp.k(151),NULL)=pg_temp.k(150),'joining a class finds the enrollment');
SELECT pg_temp.expect((SELECT state FROM enrollments WHERE id=pg_temp.k(150))='active'
  AND NOT EXISTS (SELECT 1 FROM enrollment_deferrals WHERE ended_at IS NULL),'and ends the deferral');
ROLLBACK;
\echo 'admission_to_class scenario passed'
