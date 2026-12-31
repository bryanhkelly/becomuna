-- Related records and history show only what the person may already open. Fixtures roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('4e1a0000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Harbor school','active'), (pg_temp.k(2),'Other school','active');
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
  (pg_temp.k(3),'North hall','physical','UTC','active',pg_temp.k(1)), (pg_temp.k(7),'South hall','physical','UTC','active',pg_temp.k(1));
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(4),pg_temp.k(1),'Harbor operation','school','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES (gen_random_uuid(),pg_temp.k(4),pg_temp.k(3),now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,site_id,operation_id,kind) VALUES
  (pg_temp.k(101),pg_temp.k(1),NULL,NULL,'organization'), (pg_temp.k(102),pg_temp.k(2),NULL,NULL,'organization'),
  (pg_temp.k(103),NULL,pg_temp.k(3),NULL,'site'), (pg_temp.k(107),NULL,pg_temp.k(7),NULL,'site'), (pg_temp.k(104),NULL,NULL,pg_temp.k(4),'operation');
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(n), name, 'Fixture', 'active' FROM (VALUES
  (10,'Admin'),(11,'Leader'),(12,'Teacher'),(13,'Payer'),(14,'Registrar'),(20,'Ada'),(21,'Ben'),(22,'Minor'),(30,'Guardian'),(31,'Former'),(40,'Outsider')) v(n,name);
INSERT INTO roles(id,code,name) SELECT gen_random_uuid(), code, code
  FROM unnest(ARRAY['rel_administrator','rel_leader','rel_registrar','rel_teacher','guardian']) code ON CONFLICT (code) DO NOTHING;
SELECT becomuna_auth.ensure_role_permission(r.id,p.code) FROM roles r JOIN (VALUES ('rel_administrator','manage_organization'),
  ('rel_leader','manage_organization'),('rel_registrar','write_enrollment'),('rel_registrar','read_academic_record'),
  ('rel_teacher','write_gradebook'),('guardian','guardian_relationship')) p(role,code) ON p.role=r.code;
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(), pg_temp.k(n), r.id, pg_temp.k(scope), now()-interval '1 day'
  FROM (VALUES (10,'rel_administrator',101),(11,'rel_leader',103),(12,'rel_teacher',104),(14,'rel_registrar',104),
    (13,'guardian',104),(30,'guardian',104),(31,'guardian',104),
    (40,'rel_administrator',102),(40,'rel_registrar',102),(40,'rel_teacher',102)) v(n,code,scope) JOIN roles r ON r.code=v.code;
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(50),pg_temp.k(1),'Harbor program','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(51),pg_temp.k(50),1,'Fixture','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(52),pg_temp.k(50),'Tide tables','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(53),pg_temp.k(52),pg_temp.k(51),1,'{"creditEligible":true}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(54),pg_temp.k(4),pg_temp.k(53),'Marine academy','active');
INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES (gen_random_uuid(),pg_temp.k(54),pg_temp.k(3));
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES
  (pg_temp.k(56),pg_temp.k(54),'Biology','active','onsite',20), (pg_temp.k(57),pg_temp.k(54),'Sailing','active','onsite',20);
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES (gen_random_uuid(),pg_temp.k(56),pg_temp.k(12),'teacher',now()-interval '1 day');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) SELECT pg_temp.k(200+n), pg_temp.k(n), pg_temp.k(54), 'active', now()-interval '2 days' FROM generate_series(20,22) n;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,ends_at,deployment_id,operation_id)
  SELECT pg_temp.k(base+n), pg_temp.k(class), pg_temp.k(200+n), pg_temp.k(n), state,'noncredit',now()-interval '2 days',
    CASE state WHEN 'completed' THEN now()-interval '1 day' END, pg_temp.k(54), pg_temp.k(4)
  FROM generate_series(20,22) n, (VALUES (300,56,'active'),(330,57,'completed')) v(base,class,state);
-- 30 may see everything of the child, 13 only pays, and 31's authority was revoked.
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from,revoked_at) VALUES
  (pg_temp.k(60),pg_temp.k(30),pg_temp.k(22),'{"purchase":true,"enrollment":true,"credentials":true,"academic_records":true}',pg_temp.k(10),now()-interval '1 day',NULL),
  (pg_temp.k(61),pg_temp.k(31),pg_temp.k(22),'{"purchase":true,"enrollment":true,"credentials":true,"academic_records":true}',pg_temp.k(10),now()-interval '1 day',now()-interval '1 hour'),
  (pg_temp.k(62),pg_temp.k(13),pg_temp.k(22),'{"purchase":true}',pg_temp.k(10),now()-interval '1 day',NULL);
INSERT INTO accounts(id,status) SELECT pg_temp.k(400+n),'active' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) SELECT pg_temp.k(500+n),pg_temp.k(400+n),pg_temp.k(n),'self',now()-interval '1 hour' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(600+n),pg_temp.k(400+n),'fixture-rel-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(500+n),now()-interval '1 minute',now(),'password' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(600+n),pg_temp.k(400+n),pg_temp.k(n),pg_temp.k(500+n),'self','self',now()-interval '1 minute' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));

SELECT set_config('becomuna.actor_person_id', pg_temp.k(10)::text, true);
-- A curriculum used in Biology, reviewed twice; another school's program and a retired class.
INSERT INTO courses(id,publisher_id,title) VALUES (pg_temp.k(1310),pg_temp.k(1),'Life science');
INSERT INTO course_versions(id,course_id,revision,title,state,published_at) VALUES (pg_temp.k(1311),pg_temp.k(1310),1,'Life science','published',now()-interval '1 day');
INSERT INTO publication_review_decisions(id,course_version_id,reviewer_id,decision,claim_key,decided_at) VALUES
  (pg_temp.k(1318),pg_temp.k(1311),pg_temp.k(10),'rejected','fixture',now()-interval '3 days'), (pg_temp.k(1319),pg_temp.k(1311),pg_temp.k(10),'approved','fixture',now()-interval '2 days');
INSERT INTO course_adoptions(id,operation_id,course_version_id,approved_by,valid_from) VALUES (pg_temp.k(1320),pg_temp.k(4),pg_temp.k(1311),pg_temp.k(10),now()-interval '1 day');
INSERT INTO class_curriculum_adoptions(id,class_id,adoption_id,valid_from) VALUES (gen_random_uuid(),pg_temp.k(56),pg_temp.k(1320),now()-interval '1 day');
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(70),pg_temp.k(2),'Other program','active');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES (pg_temp.k(58),pg_temp.k(54),'Old class','cancelled','onsite',20);

-- The child's application: asked for a paper, an internal note, denied, then admitted.
INSERT INTO applications(id,deployment_id,person_id,state,submitted_at) VALUES (pg_temp.k(1401),pg_temp.k(54),pg_temp.k(22),'decided',now()-interval '9 days');
INSERT INTO admission_application_review_items(id,application_id,item_kind,audience,body,state,created_by,created_at,satisfied_at) VALUES
  (pg_temp.k(1402),pg_temp.k(1401),'information_request','applicant','PRIVATE request','satisfied',pg_temp.k(14),now()-interval '8 days',now()-interval '7 days'),
  (pg_temp.k(1403),pg_temp.k(1401),'review_note','registrar_internal','PRIVATE note','recorded',pg_temp.k(14),now()-interval '6 days',NULL);
INSERT INTO admission_decisions(id,application_id,actor_id,decision,reason,decided_at) VALUES
  (pg_temp.k(1404),pg_temp.k(1401),pg_temp.k(14),'deny','PRIVATE reason',now()-interval '5 days'), (pg_temp.k(1405),pg_temp.k(1401),pg_temp.k(14),'admit','PRIVATE reason',now()-interval '4 days');

-- Commands on the program and the class, as their own functions store them.
INSERT INTO audit_events(id,actor_id,action,object_type,object_id,occurred_at,details) VALUES
  (pg_temp.k(1501),pg_temp.k(10),'set_program_pricing','program_command',pg_temp.k(1501),now()-interval '1 hour',jsonb_build_object('request',jsonb_build_object('programVersionId',pg_temp.k(51),'pricing','PRIVATE'))),
  (pg_temp.k(1502),pg_temp.k(10),'set_registration','program_command',pg_temp.k(1502),now()-interval '1 hour',jsonb_build_object('request',jsonb_build_object('classId',pg_temp.k(56),'open',true))),
  (pg_temp.k(1503),pg_temp.k(10),'enroll_class','program_command',pg_temp.k(1503),now()-interval '1 hour',jsonb_build_object('request',jsonb_build_object('classId',pg_temp.k(56)))),
  (pg_temp.k(1504),pg_temp.k(11),'site.profile.updated','site',pg_temp.k(3),now()-interval '1 hour','{"before":"PRIVATE"}');

CREATE FUNCTION pg_temp.act(n integer, org integer DEFAULT NULL, wide boolean DEFAULT true) RETURNS text LANGUAGE sql AS
  $$ SELECT set_config('becomuna.actor_person_id', pg_temp.k(n)::text, true),
       set_config('becomuna.workspace_organization_id', coalesce(pg_temp.k(org)::text,''), true),
       set_config('becomuna.workspace_operation_ids', '', true),
       set_config('becomuna.workspace_organization_wide', (org IS NOT NULL AND wide)::text, true); SELECT 'fixture-rel-'||n $$;
CREATE FUNCTION pg_temp.related(n integer, org integer, kind text, record integer) RETURNS text LANGUAGE plpgsql AS $$
DECLARE a text := pg_temp.act(n,org); BEGIN RETURN (SELECT coalesce(string_agg(r.kind||':'||r.title||'/'||r.total, ', ' ORDER BY r.kind, r.title), '')
  FROM becomuna_auth.related_records(pg_temp.k(600+n), a, pg_temp.k(coalesce(org,1)), kind, pg_temp.k(record)) r);
EXCEPTION WHEN no_data_found THEN RETURN 'not found'; END $$;
CREATE FUNCTION pg_temp.history(n integer, org integer, kind text, record integer) RETURNS text LANGUAGE plpgsql AS $$
DECLARE a text := pg_temp.act(n,org); BEGIN RETURN (SELECT string_agg(concat_ws('/',split_part(h.event,'.',2),h.subject,h.actor_name), ', ' ORDER BY h.happened_at, h.event_key)
  FROM becomuna_auth.record_history(pg_temp.k(600+n), a, pg_temp.k(org), kind, pg_temp.k(record)) h);
EXCEPTION WHEN no_data_found THEN RETURN 'not found'; END $$;
CREATE FUNCTION pg_temp.same(got text, want text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION '%: expected "%", got "%"', why, want, got; END IF; END $$;

-- Related records: only those whose own page this person may open.
SELECT pg_temp.same(pg_temp.related(10,1,'program',50),'curriculum:Life science/1, person:Teacher Fixture/1, site:North hall/1','an administrator and a program');
SELECT pg_temp.same(pg_temp.related(10,1,'curriculum',1310),'program:Harbor program/1, site:North hall/1','where a curriculum is used');
SELECT pg_temp.same(pg_temp.related(10,1,'site',3),'curriculum:Life science/1, program:Harbor program/1','a site');
SELECT pg_temp.same(pg_temp.related(11,1,'site',3),'','a site leader may not open the program');
SELECT pg_temp.same(pg_temp.related(14,1,'class',56),'deployment:Marine academy/1','a registrar and a class');
SELECT pg_temp.same(pg_temp.related(14,1,'application',1401),'deployment:Marine academy/1','a registrar and an application');
SELECT pg_temp.same(pg_temp.related(12,1,'class',56),'','a teacher opens the class and nothing above it');

-- What happened, without reasons, notes or values.
SELECT pg_temp.same(pg_temp.history(10,1,'program',50),'changed/pricing/Admin Fixture, created, offering_added/Tide tables, placed/Marine academy','a program');
SELECT pg_temp.same(pg_temp.history(10,1,'curriculum',1310),'declined/1/Admin Fixture, approved/1/Admin Fixture, published/1, version_created/1','a curriculum');
SELECT pg_temp.same(pg_temp.history(11,1,'site',3),'details_changed/Leader Fixture, created','a site leader and their site');
SELECT pg_temp.same(pg_temp.history(10,1,'organization',1),'created, site_added/North hall, site_added/South hall','an organization');
SELECT pg_temp.same(pg_temp.history(14,1,'deployment',54),'class_added/Biology, class_added/Sailing, class_added/Old class, created','a site program');
SELECT pg_temp.same(pg_temp.history(12,1,'class',56),'curriculum_chosen/Life science, staff_added/Teacher Fixture, registration_opened/Admin Fixture, created','a class, without who enrolled in it');
SELECT pg_temp.same(pg_temp.history(14,1,'application',1401),'submitted, information_requested/Registrar Fixture, information_received, note_recorded/Registrar Fixture, decided/deny/Registrar Fixture, decided/admit/Registrar Fixture','the registrar');
SELECT pg_temp.same(pg_temp.history(30,1,'application',1401),'submitted, information_requested, information_received, decided/admit','the guardian: no staff names, internal note or earlier decision');
SELECT pg_temp.same(pg_temp.history(22,1,'application',1401),'submitted, information_requested, information_received, decided/admit','the applicant');

-- Everyone else does not find the record, whatever they ask about it.
DO $$ DECLARE r record; n integer; org integer; BEGIN
  FOR r IN SELECT * FROM (VALUES ('program',50),('program',70),('deployment',54),('class',56),('site',3),('site',7),
    ('organization',1),('curriculum',1310),('application',1401),('person',22),('program',99),('unknown',50)) v(kind,id) LOOP
    FOREACH n IN ARRAY ARRAY[13,20,21,31,40] LOOP FOREACH org IN ARRAY ARRAY[1,2] LOOP
      IF n = 40 AND org = 2 AND r.id = 70 THEN CONTINUE; END IF;
      PERFORM pg_temp.same(pg_temp.related(n,org,r.kind,r.id),'not found',n||' '||r.kind||' related');
      PERFORM pg_temp.same(pg_temp.history(n,org,r.kind,r.id),'not found',n||' '||r.kind||' history');
    END LOOP; END LOOP;
  END LOOP;
END $$;
SELECT pg_temp.same(pg_temp.related(30,1,'application',1401),'not found','a guardian has no links to staff records');
SELECT pg_temp.same(pg_temp.related(11,1,'site',7),'not found','a site leader and another site');
SELECT pg_temp.same(pg_temp.related(12,1,'class',57),'not found','a teacher and a class they do not teach');
SELECT pg_temp.same(pg_temp.related(10,2,'program',50),'not found','while working in another organization');
SELECT pg_temp.same(pg_temp.history(10,1,'person',22),'not found','a person has no history here');

-- What ends takes its records with it.
SAVEPOINT ended;
UPDATE role_assignments SET revoked_at=now() WHERE person_id=pg_temp.k(10);
SELECT pg_temp.same(pg_temp.related(10,1,'program',50),'not found','a former administrator');
ROLLBACK TO ended;
UPDATE class_staff_assignments SET valid_to=now() WHERE class_id=pg_temp.k(56);
SELECT pg_temp.same(pg_temp.history(12,1,'class',56),'not found','a teacher who left the class');
ROLLBACK TO ended;
UPDATE guardian_authorities SET revoked_at=now() WHERE id=pg_temp.k(60);
SELECT pg_temp.same(pg_temp.history(30,1,'application',1401),'not found','a guardian whose authority was revoked');
ROLLBACK TO ended;

DO $$ BEGIN
  PERFORM pg_temp.act(10,1);
  BEGIN PERFORM * FROM becomuna_auth.record_history(pg_temp.k(611),'fixture-rel-11',pg_temp.k(1),'program',pg_temp.k(50)); RAISE EXCEPTION 'allowed: another session';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF has_function_privilege('becomuna_app','becomuna_auth.record_audience(uuid,text,uuid)','EXECUTE') THEN RAISE EXCEPTION 'the rule itself is granted'; END IF;
  IF NOT has_function_privilege('becomuna_app','becomuna_auth.related_records(uuid,text,uuid,text,uuid)','EXECUTE')
    OR NOT has_function_privilege('becomuna_app','becomuna_auth.record_history(uuid,text,uuid,text,uuid)','EXECUTE') THEN RAISE EXCEPTION 'the reads are not granted'; END IF;
END $$;
ROLLBACK;
