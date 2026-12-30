-- Which record a private conversation is about: who may start one, and who sees its name. Fixtures roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('f7000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Message school','active'), (pg_temp.k(2),'Other school','active');
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
  (pg_temp.k(3),'North hall','physical','UTC','active',pg_temp.k(1)), (pg_temp.k(7),'South hall','physical','UTC','active',pg_temp.k(1));
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(4),pg_temp.k(1),'Message operation','school','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
  (gen_random_uuid(),pg_temp.k(4),pg_temp.k(3),now()-interval '1 day'), (gen_random_uuid(),pg_temp.k(4),pg_temp.k(7),now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,site_id,operation_id,kind) VALUES
  (pg_temp.k(101),pg_temp.k(1),NULL,NULL,'organization'), (pg_temp.k(102),pg_temp.k(2),NULL,NULL,'organization'),
  (pg_temp.k(103),NULL,pg_temp.k(3),NULL,'site'), (pg_temp.k(107),NULL,pg_temp.k(7),NULL,'site'), (pg_temp.k(104),NULL,NULL,pg_temp.k(4),'operation');
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(n), name, 'Fixture', 'active' FROM (VALUES
  (10,'Admin'),(11,'Leader'),(12,'Teacher'),(13,'Facilitator'),(14,'Registrar'),(15,'SouthLeader'),(20,'AdultA'),(21,'AdultB'),(22,'Minor'),(23,'Unknown'),
  (24,'South'),(25,'MinorHelper'),(30,'Guardian'),(31,'Former'),(40,'Outsider')) v(n,name);
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date) SELECT gen_random_uuid(), pg_temp.k(n), pg_temp.k(4), name, born::date FROM (VALUES
  (20,'AdultA','1990-01-01'),(21,'AdultB','1991-01-01'),(22,'Minor','2015-01-01'),(23,'Unknown',NULL),(24,'South','1990-01-01'),(25,'MinorHelper','2012-01-01')) v(n,name,born);
INSERT INTO roles(id,code,name) SELECT gen_random_uuid(), code, code FROM unnest(ARRAY['organization_administrator','site_leader','registrar','teacher','room_facilitator']) code ON CONFLICT (code) DO NOTHING;
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='teacher'),'read_learner');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(), pg_temp.k(n), r.id, pg_temp.k(scope), now()-interval '1 day'
  FROM (VALUES (10,'organization_administrator',101),(11,'site_leader',103),(15,'site_leader',107),(12,'teacher',104),(13,'room_facilitator',103),(14,'registrar',104),
    (25,'room_facilitator',103),(40,'organization_administrator',102)) v(n,code,scope) JOIN roles r ON r.code=v.code;
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(50),pg_temp.k(1),'Message program','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(51),pg_temp.k(50),1,'Fixture','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(52),pg_temp.k(50),'Message offering','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(53),pg_temp.k(52),pg_temp.k(51),1,'{}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(54),pg_temp.k(4),pg_temp.k(53),'North','active'), (pg_temp.k(55),pg_temp.k(4),pg_temp.k(53),'South','active');
INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES (gen_random_uuid(),pg_temp.k(54),pg_temp.k(3)), (gen_random_uuid(),pg_temp.k(55),pg_temp.k(7));
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES (pg_temp.k(56),pg_temp.k(54),'North class','active','onsite',20), (pg_temp.k(57),pg_temp.k(55),'South class','active','onsite',20);
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES (gen_random_uuid(),pg_temp.k(56),pg_temp.k(12),'teacher',now()-interval '1 day');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) SELECT pg_temp.k(200+n), pg_temp.k(n), pg_temp.k(CASE n WHEN 24 THEN 55 ELSE 54 END), 'active', now()-interval '1 day' FROM generate_series(20,25) n;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
  SELECT pg_temp.k(300+n), pg_temp.k(CASE n WHEN 24 THEN 57 ELSE 56 END), pg_temp.k(200+n), pg_temp.k(n), 'active','noncredit',now()-interval '1 day', pg_temp.k(CASE n WHEN 24 THEN 55 ELSE 54 END), pg_temp.k(4) FROM generate_series(20,25) n;
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from,revoked_at) VALUES
  (pg_temp.k(60),pg_temp.k(30),pg_temp.k(22),'{"learning":true,"enrollment":true,"gradebook":true}',pg_temp.k(10),now()-interval '1 day',NULL),
  (pg_temp.k(61),pg_temp.k(31),pg_temp.k(22),'{"learning":true}',pg_temp.k(10),now()-interval '1 day',now()-interval '1 hour');
INSERT INTO spaces(id,site_id,name,kind,status) VALUES (pg_temp.k(70),pg_temp.k(3),'Room','classroom','active');
INSERT INTO calendars(id,operation_id,name,timezone) VALUES (pg_temp.k(71),pg_temp.k(4),'Fixture','UTC');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES (pg_temp.k(72),pg_temp.k(71),'Session','instruction',now()+interval '1 day',now()+interval '25 hours','scheduled');
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES (pg_temp.k(73),pg_temp.k(56),'onsite',pg_temp.k(72),'scheduled');
INSERT INTO supervision_blocks(id,operation_id,event_id,space_id) VALUES (pg_temp.k(74),pg_temp.k(4),pg_temp.k(72),pg_temp.k(70));
INSERT INTO staff_assignments(id,operation_id,person_id,role,valid_from) VALUES (pg_temp.k(75),pg_temp.k(4),pg_temp.k(13),'facilitator',now()-interval '1 day');
INSERT INTO supervision_staff(id,block_id,person_id,role,staff_assignment_id,operation_id,assigned_by,assigned_at) VALUES (pg_temp.k(76),pg_temp.k(74),pg_temp.k(13),'primary',pg_temp.k(75),pg_temp.k(4),pg_temp.k(10),now());
INSERT INTO accounts(id,status) SELECT pg_temp.k(400+n),'active' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) SELECT pg_temp.k(500+n),pg_temp.k(400+n),pg_temp.k(n),'self',now()-interval '1 hour' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(600+n),pg_temp.k(400+n),'fixture-message-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(500+n),now()-interval '1 minute',now(),'password' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(600+n),pg_temp.k(400+n),pg_temp.k(n),pg_temp.k(500+n),'self','self',now()-interval '1 minute' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));

CREATE FUNCTION pg_temp.act(n integer) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('becomuna.actor_person_id', pg_temp.k(n)::text, true) $$;
CREATE FUNCTION pg_temp.refused(p_sql text, p_state text, p_why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> p_state THEN RAISE EXCEPTION '%: expected %, got % %', p_why, p_state, SQLSTATE, SQLERRM; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'allowed: %', p_why;
END $$;
CREATE FUNCTION pg_temp.said(p_true boolean, p_why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF p_true IS NOT TRUE THEN RAISE EXCEPTION '%', p_why; END IF; END $$;
-- Starts a conversation about a record and returns nothing; k(thread..thread+4) are its ids.
CREATE FUNCTION pg_temp.about(p_from integer, p_to integer, p_thread integer, p_kind text, p_record integer) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN becomuna_auth.start_private_thread_about(pg_temp.k(600+p_from),'fixture-message-'||p_from,pg_temp.k(1),pg_temp.k(p_to),
    pg_temp.k(p_thread),pg_temp.k(p_thread+1),pg_temp.k(p_thread+2),pg_temp.k(p_thread+3),pg_temp.k(p_thread+4),'Hello','First message',
    p_kind,pg_temp.k(p_record));
END $$;
CREATE FUNCTION pg_temp.about_in_class(p_from integer, p_to integer, p_class integer, p_thread integer, p_kind text, p_record integer) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN becomuna_auth.start_private_class_thread_about(pg_temp.k(600+p_from),'fixture-message-'||p_from,pg_temp.k(p_class),pg_temp.k(p_to),
    pg_temp.k(p_thread),pg_temp.k(p_thread+1),pg_temp.k(p_thread+2),pg_temp.k(p_thread+3),pg_temp.k(p_thread+4),'Hello','First message',NULL,
    p_kind,pg_temp.k(p_record));
END $$;
-- 'title|side' as one reader sees it, or nothing.
CREATE FUNCTION pg_temp.shown(p_reader integer, p_thread integer) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_reader);
  RETURN (SELECT title||'|'||side FROM becomuna_auth.list_thread_records(pg_temp.k(600+p_reader),'fixture-message-'||p_reader,ARRAY[pg_temp.k(p_thread)]));
END $$;
CREATE FUNCTION pg_temp.people(p_reader integer, p_kind text, p_record integer) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_reader);
  RETURN (SELECT string_agg(split_part(display_name,' ',1),',' ORDER BY display_name) FROM becomuna_auth.list_message_record_people(
    pg_temp.k(600+p_reader),'fixture-message-'||p_reader,p_kind,pg_temp.k(p_record)));
END $$;

-- 80: published to AdultA, AdultB and Minor. 81: a draft. 82: South's class.
INSERT INTO assignments(id,class_id,title,state) VALUES (pg_temp.k(80),pg_temp.k(56),'Essay one','published'),
  (pg_temp.k(81),pg_temp.k(56),'Not yet','draft'), (pg_temp.k(82),pg_temp.k(57),'South essay','published');
INSERT INTO assignment_revisions(id,assignment_id,revision,instructions,published_at) VALUES (pg_temp.k(83),pg_temp.k(80),1,'Write',now()-interval '1 hour'),
  (pg_temp.k(84),pg_temp.k(81),1,'Write',NULL), (pg_temp.k(85),pg_temp.k(82),1,'Write',now()-interval '1 hour');
INSERT INTO assignment_recipients(id,assignment_revision_id,class_enrollment_id) VALUES (gen_random_uuid(),pg_temp.k(83),pg_temp.k(320)),
  (gen_random_uuid(),pg_temp.k(83),pg_temp.k(321)), (gen_random_uuid(),pg_temp.k(83),pg_temp.k(322)),
  (gen_random_uuid(),pg_temp.k(84),pg_temp.k(320)), (gen_random_uuid(),pg_temp.k(85),pg_temp.k(324));
-- 86: AdultA applies. 87: Guardian applies for Minor. 88: AdultB's draft.
SET LOCAL session_replication_role=replica;
INSERT INTO applications(id,deployment_id,person_id,submitted_at,state) VALUES (pg_temp.k(86),pg_temp.k(55),pg_temp.k(20),now(),'submitted'),
  (pg_temp.k(87),pg_temp.k(55),pg_temp.k(22),now(),'submitted'), (pg_temp.k(88),pg_temp.k(55),pg_temp.k(21),NULL,'draft');
-- 90: AdultA's invoice; Admin may read AdultA's billing. 91: AdultB's.
INSERT INTO invoices(id,issuer_id,payer_person_id,payer_key,currency,state,issued_at) VALUES
  (pg_temp.k(90),pg_temp.k(1),pg_temp.k(20),'person:'||pg_temp.k(20),'USD','issued',now()),
  (pg_temp.k(91),pg_temp.k(1),pg_temp.k(21),'person:'||pg_temp.k(21),'USD','issued',now());
INSERT INTO invoice_lines(id,invoice_id,issuer_id,payer_key,invoice_state,description,amount,currency) VALUES
  (gen_random_uuid(),pg_temp.k(90),pg_temp.k(1),'person:'||pg_temp.k(20),'issued','Autumn tuition',100,'USD');
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='organization_administrator'),'read_finance');
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='registrar'),'write_enrollment');
INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,purpose,basis,evidence_id,valid_from,valid_to)
  SELECT pg_temp.k(92),pg_temp.k(20),pg_temp.k(10),pg_temp.k(101),ra.id,p.id,pg_temp.k(10),'finance','institutional_duty',pg_temp.k(93),now()-interval '1 hour',now()+interval '1 day'
  FROM role_assignments ra, permissions p WHERE ra.person_id=pg_temp.k(10) AND p.code='read_finance';
-- 96: Guardian meets Teacher about Minor.
INSERT INTO conference_series(id,operation_id,organizer_id,title,state) VALUES (pg_temp.k(94),pg_temp.k(4),pg_temp.k(12),'Spring meetings','published');
INSERT INTO conference_slots(id,series_id,event_id,capacity) VALUES (pg_temp.k(95),pg_temp.k(94),pg_temp.k(72),1);
INSERT INTO conference_bookings(id,slot_id,booker_id,learner_id,state) VALUES (pg_temp.k(96),pg_temp.k(95),pg_temp.k(30),pg_temp.k(22),'booked');
SET LOCAL session_replication_role=origin;
INSERT INTO roles(id,code,name) VALUES (gen_random_uuid(),'guardian','guardian') ON CONFLICT (code) DO NOTHING;
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='guardian'),'guardian_relationship');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(30),r.id,pg_temp.k(104),now()-interval '1 day' FROM roles r WHERE r.code='guardian';
SET LOCAL ROLE becomuna_app;

-- Whom each side is offered.
DO $$
DECLARE expected record; seen text;
BEGIN
  FOR expected IN SELECT * FROM (VALUES
    (20,'assignment',80,'Teacher'), (22,'assignment',80,'Teacher'), (12,'assignment',80,'AdultA,AdultB,Minor'),
    (12,'assignment',81,NULL), (20,'assignment',81,NULL), (23,'assignment',80,NULL), (24,'assignment',80,NULL), (30,'assignment',80,NULL),
    (11,'assignment',80,NULL), (40,'assignment',80,NULL),
    (20,'application',86,'Registrar'), (14,'application',86,'AdultA'), (30,'application',87,'Registrar'), (14,'application',87,'Guardian,Minor'),
    (14,'application',88,NULL), (21,'application',86,NULL), (12,'application',86,NULL), (40,'application',86,NULL),
    (20,'invoice',90,'Admin'), (10,'invoice',90,'AdultA'), (10,'invoice',91,NULL), (21,'invoice',90,NULL), (14,'invoice',90,NULL), (40,'invoice',90,NULL),
    (30,'conference',96,'Teacher'), (22,'conference',96,'Teacher'), (12,'conference',96,'Guardian,Minor'), (10,'conference',96,NULL), (40,'conference',96,NULL)
  ) v(n,kind,record,people) LOOP
    seen:=pg_temp.people(expected.n,expected.kind,expected.record);
    IF seen IS DISTINCT FROM expected.people THEN
      RAISE EXCEPTION '% on % %: expected %, saw %', expected.n, expected.kind, expected.record, expected.people, seen; END IF;
  END LOOP;
  PERFORM pg_temp.act(20);
  PERFORM pg_temp.said((SELECT title||'|'||side||'|'||(class_id=pg_temp.k(56))::text FROM becomuna_auth.read_message_record(pg_temp.k(620),'fixture-message-20','assignment',pg_temp.k(80)))='Essay one|own|true','the record is wrong');
  PERFORM pg_temp.refused($q$SELECT * FROM becomuna_auth.read_message_record(pg_temp.k(620),'fixture-message-20','assignment',pg_temp.k(82))$q$,'42501','reading a record they cannot open');
  PERFORM pg_temp.refused($q$SELECT * FROM becomuna_auth.read_message_record(pg_temp.k(620),'fixture-message-20','lesson',pg_temp.k(80))$q$,'42501','an unknown kind');
  PERFORM set_config('becomuna.workspace_organization_id', pg_temp.k(2)::text, true);
  PERFORM pg_temp.said(pg_temp.people(20,'assignment',80) IS NULL,'people offered in another workspace');
  PERFORM set_config('becomuna.workspace_organization_id', '', true);
END $$;

-- Allowed pairs, each way. A repeated request changes nothing.
SELECT pg_temp.about(20,12,1000,'assignment',80), pg_temp.about(20,12,1000,'assignment',80), pg_temp.about(12,22,1100,'assignment',80),
  pg_temp.about_in_class(21,12,56,1200,'assignment',80), pg_temp.about_in_class(21,12,56,1200,'assignment',80),
  pg_temp.about(14,20,1300,'application',86), pg_temp.about(30,14,1400,'application',87), pg_temp.about(14,30,1500,'application',87),
  pg_temp.about(20,10,1600,'invoice',90), pg_temp.about(10,20,1700,'invoice',90),
  pg_temp.about(30,12,1800,'conference',96), pg_temp.about(12,30,1900,'conference',96), pg_temp.about(20,12,2000,NULL,NULL);

SELECT pg_temp.refused('SELECT pg_temp.about(20,12,1000,''conference'',96)','23505','a repeat about something else');
SELECT pg_temp.refused('SELECT pg_temp.about(20,12,1000,NULL,NULL)','23505','a repeat about nothing');
SELECT pg_temp.refused('SELECT pg_temp.about(20,12,2000,''assignment'',80)','23505','a repeat that adds a record');
SELECT pg_temp.refused('SELECT pg_temp.about_in_class(21,12,56,1200,NULL,NULL)','23505','a class repeat about nothing');

-- The contact rules come first and are the same as without a record.
SELECT pg_temp.refused('SELECT pg_temp.about(22,20,3000,''assignment'',80)','42501','a minor writes to an adult learner');
SELECT pg_temp.refused('SELECT pg_temp.about(20,22,3000,''assignment'',80)','42501','an adult learner writes to a minor');
SELECT pg_temp.refused('SELECT pg_temp.about(40,20,3000,''assignment'',80)','42501','another organization');
-- They may write to each other, but not about this.
SELECT pg_temp.refused('SELECT pg_temp.about(20,21,3000,''assignment'',80)','42501','a classmate has nothing to do with it');
SELECT pg_temp.refused('SELECT pg_temp.about(20,11,3000,''assignment'',80)','42501','a site leader who does not teach it');
SELECT pg_temp.refused('SELECT pg_temp.about(20,12,3000,''assignment'',81)','42501','a draft');
SELECT pg_temp.refused('SELECT pg_temp.about(20,12,3000,''assignment'',82)','42501','another class''s assignment');
SELECT pg_temp.refused('SELECT pg_temp.about(12,23,3000,''assignment'',80)','42501','a learner it was not given to');
SELECT pg_temp.refused('SELECT pg_temp.about(12,20,3000,''application'',86)','42501','a teacher without admissions access');
SELECT pg_temp.refused('SELECT pg_temp.about(20,12,3000,''application'',86)','42501','admissions to a teacher');
SELECT pg_temp.refused('SELECT pg_temp.about(14,21,3000,''application'',86)','42501','someone else''s application');
SELECT pg_temp.refused('SELECT pg_temp.about(10,21,3000,''invoice'',91)','42501','billing they may not read');
SELECT pg_temp.refused('SELECT pg_temp.about(20,14,3000,''invoice'',90)','42501','a registrar without billing access');
SELECT pg_temp.refused('SELECT pg_temp.about(30,14,3000,''conference'',96)','42501','someone outside the meeting');
SELECT pg_temp.refused('SELECT pg_temp.about(20,12,3000,''lesson'',80)','23514','an unknown kind');
SELECT pg_temp.refused('SELECT pg_temp.about(20,12,3000,''assignment'',NULL)','23514','a kind without a record');
SELECT pg_temp.refused('SELECT pg_temp.about_in_class(21,12,56,3000,''assignment'',82)','42501','another class''s assignment in this class');

DO $$
DECLARE expected record; seen text;
BEGIN
  FOR expected IN SELECT * FROM (VALUES
    (20,1000,'Essay one|own'), (12,1000,'Essay one|staff'), (22,1100,'Essay one|own'), (21,1200,'Essay one|own'), (12,1200,'Essay one|staff'),
    (14,1300,'AdultA''s application to South|staff'), (20,1300,'Application to South|own'), (30,1400,'Minor''s application to South|own'),
    (20,1600,'Invoice for Autumn tuition|own'), (10,1600,'Invoice for Autumn tuition|staff'), (30,1800,'Spring meetings|own'), (12,1800,'Spring meetings|staff'),
    (20,2000,NULL),
    -- The guardian reads their child's conversation, never someone else's. Nobody outside learns there is a record.
    (30,1100,'Essay one|family'), (30,1000,NULL), (31,1100,NULL), (10,1000,NULL), (40,1000,NULL)
  ) v(n,thread,shown) LOOP
    seen:=pg_temp.shown(expected.n,expected.thread);
    IF seen IS DISTINCT FROM expected.shown THEN
      RAISE EXCEPTION '% on thread %: expected %, saw %', expected.n, expected.thread, expected.shown, seen; END IF;
  END LOOP;
  PERFORM pg_temp.refused('SELECT 1 FROM communication_thread_records','42501','direct table access');
  PERFORM pg_temp.refused('INSERT INTO communication_thread_records(thread_id,created_by) VALUES (pg_temp.k(2000),pg_temp.k(20))','42501','a direct write');
  PERFORM pg_temp.refused($q$SELECT * FROM becomuna_auth.message_record('invoice',pg_temp.k(90),NULL)$q$,'42501','calling the rule directly');
  PERFORM pg_temp.refused($q$SELECT becomuna_auth.set_thread_record(pg_temp.k(2000),pg_temp.k(12),pg_temp.k(1),NULL,false,'assignment',pg_temp.k(80))$q$,'42501','adding a record later');
  -- A blocked person cannot write about a record either.
  PERFORM pg_temp.act(12);
  PERFORM becomuna_auth.set_private_message_block(pg_temp.k(612),'fixture-message-12',pg_temp.k(1000),true);
  PERFORM pg_temp.refused('SELECT pg_temp.about(20,12,3000,''assignment'',80)','42501','a blocked person');
  PERFORM pg_temp.said(pg_temp.people(20,'assignment',80) IS NULL,'a blocked person is offered the teacher');
  PERFORM pg_temp.act(12);
  PERFORM becomuna_auth.set_private_message_block(pg_temp.k(612),'fixture-message-12',pg_temp.k(1000),false);
END $$;

RESET ROLE;
SELECT pg_temp.said((SELECT count(*) FROM communication_thread_records)=10 AND NOT EXISTS (SELECT 1 FROM communication_threads WHERE id=pg_temp.k(3000)),'a refused start left something behind');
SELECT pg_temp.refused('UPDATE communication_thread_records SET created_by=pg_temp.k(12)','23514','changing the record');
SELECT pg_temp.refused('DELETE FROM communication_thread_records','23514','removing the record');
-- Access ends: the conversation stays, the record's name does not.
UPDATE class_staff_assignments SET valid_to=now() WHERE person_id=pg_temp.k(12);
SET LOCAL session_replication_role=replica;
UPDATE individual_access_grants SET revoked_at=now(),revoked_by=pg_temp.k(10) WHERE id=pg_temp.k(92);
SET LOCAL session_replication_role=origin;
UPDATE role_assignments SET revoked_at=now() WHERE person_id=pg_temp.k(14);
UPDATE guardian_authorities SET revoked_at=now() WHERE id=pg_temp.k(60);
UPDATE class_enrollments SET state='withdrawn',ends_at=now() WHERE person_id=pg_temp.k(21);
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.said(pg_temp.shown(12,1000) IS NULL,'a former teacher sees the assignment'),
  pg_temp.said(pg_temp.shown(20,1000)='Essay one|own','the learner lost the assignment'),
  pg_temp.said(pg_temp.shown(21,1200) IS NULL,'a learner who left sees the assignment'),
  pg_temp.said(pg_temp.shown(10,1600) IS NULL,'staff without billing access see the invoice'),
  pg_temp.said(pg_temp.shown(14,1300) IS NULL,'a former registrar sees the application'),
  pg_temp.said(pg_temp.shown(30,1400) IS NULL,'a former guardian sees the application'),
  pg_temp.said(pg_temp.shown(30,1100) IS NULL,'a former guardian sees the assignment');
-- The meeting does not depend on any of that.
SELECT pg_temp.said(pg_temp.shown(30,1800)='Spring meetings|own','the meeting is hidden from the person who booked it');
-- A repeat after access ended still returns the first conversation.
SELECT pg_temp.about(20,10,1600,'invoice',90);
ROLLBACK;
