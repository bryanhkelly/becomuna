-- Who may write to whom, reading after a relationship ends, blocks and reports. Fixtures roll back.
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
  (pg_temp.k(60),pg_temp.k(30),pg_temp.k(22),'{"learning":true}',pg_temp.k(10),now()-interval '1 day',NULL),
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
CREATE FUNCTION pg_temp.begin_thread(p_from integer, p_to integer, p_thread integer) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN becomuna_auth.start_private_thread(pg_temp.k(600+p_from),'fixture-message-'||p_from,pg_temp.k(1),pg_temp.k(p_to),
    pg_temp.k(p_thread),pg_temp.k(p_thread+1),pg_temp.k(p_thread+2),pg_temp.k(p_thread+3),pg_temp.k(p_thread+4),'Hello','First message');
END $$;
CREATE FUNCTION pg_temp.refused(p_sql text, p_state text, p_why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> p_state THEN RAISE EXCEPTION '%: expected %, got % %', p_why, p_state, SQLSTATE, SQLERRM; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'allowed: %', p_why;
END $$;
SET LOCAL ROLE becomuna_app;

DO $$
DECLARE expected record; seen text;
BEGIN
  FOR expected IN SELECT * FROM (VALUES
    (12, 'Admin,AdultA,AdultB,Facilitator,Guardian,Leader,Minor,MinorHelper,Registrar,SouthLeader,Unknown'),
    (13, 'Admin,AdultA,AdultB,Guardian,Leader,Minor,MinorHelper,Registrar,SouthLeader,Teacher,Unknown'),
    (11, 'Admin,AdultA,AdultB,Facilitator,Guardian,Minor,MinorHelper,Registrar,SouthLeader,Teacher,Unknown'),
    (15, 'Admin,Facilitator,Leader,Registrar,South,Teacher'),
    (14, 'Admin,AdultA,AdultB,Facilitator,Guardian,Leader,Minor,MinorHelper,South,SouthLeader,Teacher,Unknown'),
    (20, 'Admin,AdultB,Facilitator,Leader,Registrar,Teacher'),
    (22, 'Admin,Facilitator,Guardian,Leader,Registrar,Teacher'),
    (23, 'Admin,Facilitator,Leader,Registrar,Teacher'),
    (24, 'Admin,Registrar,SouthLeader'),
    (25, 'Admin,Facilitator,Leader,Registrar,Teacher'),
    (30, 'Admin,Facilitator,Leader,Minor,Registrar,Teacher'),
    (31, NULL), (40, NULL)
  ) v(n, people) LOOP
    PERFORM pg_temp.act(expected.n);
    SELECT string_agg(split_part(display_name,' ',1), ',' ORDER BY split_part(display_name,' ',1)) INTO seen
    FROM becomuna_auth.private_message_contacts(pg_temp.k(600+expected.n),'fixture-message-'||expected.n,pg_temp.k(1),NULL,NULL,100,NULL);
    IF seen IS DISTINCT FROM expected.people THEN
      RAISE EXCEPTION 'contacts of %: expected %, saw %', expected.n, expected.people, seen;
    END IF;
  END LOOP;
  -- Without a selected organization, a guardian's own one applies.
  PERFORM pg_temp.act(30);
  IF (SELECT string_agg(split_part(display_name,' ',1), ',' ORDER BY display_name) FROM becomuna_auth.private_message_contacts(
      pg_temp.k(630),'fixture-message-30',NULL,NULL,NULL,100,NULL) WHERE organization_id=pg_temp.k(1))
    <> 'Admin,Facilitator,Leader,Minor,Registrar,Teacher'
    OR (SELECT string_agg(split_part(display_name,' ',1), ',') FROM becomuna_auth.private_message_contacts(
      pg_temp.k(630),'fixture-message-30',NULL,NULL,NULL,2,(SELECT person_id FROM becomuna_auth.private_message_contacts(
      pg_temp.k(630),'fixture-message-30',NULL,'Facilitator',NULL,1,NULL)))) <> 'Leader,Minor' THEN
    RAISE EXCEPTION 'a guardian without a workspace sees the wrong people'; END IF;
  PERFORM pg_temp.act(12);
  IF (SELECT string_agg(display_name||':'||relationship||':'||coalesce(about,''),',') FROM becomuna_auth.private_message_contacts(
    pg_temp.k(612),'fixture-message-12',pg_temp.k(1),'guard',NULL,100,NULL)) <> 'Guardian Fixture:guardian:Minor Fixture' THEN
    RAISE EXCEPTION 'search or the child''s name is wrong';
  END IF;
END $$;

-- Every start is checked on the server, whoever is offered on screen.
SELECT pg_temp.refused('SELECT pg_temp.begin_thread(22,20,1000)','42501','a minor writes to an adult learner');
SELECT pg_temp.refused('SELECT pg_temp.begin_thread(20,22,1000)','42501','an adult learner writes to a minor');
SELECT pg_temp.refused('SELECT pg_temp.begin_thread(20,23,1000)','42501','a learner without a birth date is reached');
SELECT pg_temp.refused('SELECT pg_temp.begin_thread(23,22,1000)','42501','a learner without a birth date writes to a minor');
SELECT pg_temp.refused('SELECT pg_temp.begin_thread(25,22,1000)','42501','a minor who helps as staff writes to a minor');
SELECT pg_temp.refused('SELECT pg_temp.begin_thread(20,24,1000)','42501','learners who share no class');
SELECT pg_temp.refused('SELECT pg_temp.begin_thread(31,12,1000)','42501','a revoked guardian');
SELECT pg_temp.refused('SELECT pg_temp.begin_thread(40,12,1000)','42501','another organization');
SELECT pg_temp.refused('SELECT pg_temp.begin_thread(12,12,1000)','42501','oneself');
SELECT pg_temp.begin_thread(20,21,1000), pg_temp.begin_thread(20,21,1000), pg_temp.begin_thread(12,30,1100), pg_temp.begin_thread(12,22,1200);

DO $$
BEGIN
  PERFORM pg_temp.act(21);
  IF (SELECT count(*) FROM becomuna_auth.list_my_internal_threads(pg_temp.k(621),'fixture-message-21',50,NULL,NULL)
      WHERE thread_id=pg_temp.k(1000) AND class_id IS NULL AND can_post AND unread_count=1) <> 1 THEN RAISE EXCEPTION 'thread missing from the inbox'; END IF;
  IF (SELECT author_name||':'||body FROM becomuna_auth.list_internal_thread_messages(pg_temp.k(621),'fixture-message-21',pg_temp.k(1000),50,NULL)) <> 'AdultA:First message' THEN
    RAISE EXCEPTION 'message or author missing'; END IF;
  PERFORM becomuna_auth.mark_internal_message_read(pg_temp.k(621),'fixture-message-21',pg_temp.k(1000),pg_temp.k(1001));
  PERFORM becomuna_auth.post_internal_thread_message(pg_temp.k(621),'fixture-message-21',pg_temp.k(1000),pg_temp.k(1010),pg_temp.k(1011),'Reply',pg_temp.k(1001));
  PERFORM becomuna_auth.post_internal_thread_message(pg_temp.k(621),'fixture-message-21',pg_temp.k(1000),pg_temp.k(1010),pg_temp.k(1011),'Reply',pg_temp.k(1001));
  -- Nobody else opens it: the administrator, a guardian of a participant's classmate, another organization.
  PERFORM pg_temp.act(10);
  PERFORM pg_temp.refused($q$SELECT * FROM becomuna_auth.list_internal_thread_messages(pg_temp.k(610),'fixture-message-10',pg_temp.k(1000),50,NULL)$q$,'42501','an administrator reads a private thread');
  PERFORM pg_temp.act(30);
  PERFORM pg_temp.refused($q$SELECT * FROM becomuna_auth.list_internal_thread_messages(pg_temp.k(630),'fixture-message-30',pg_temp.k(1200),50,NULL)$q$,'42501','a guardian reads their child''s thread before cycle 3');
  IF EXISTS (SELECT 1 FROM becomuna_auth.list_my_internal_threads(pg_temp.k(630),'fixture-message-30',50,NULL,NULL) WHERE thread_id=pg_temp.k(1200)) THEN RAISE EXCEPTION 'a guardian sees the thread'; END IF;
  -- Another selected workspace does not show it.
  PERFORM pg_temp.act(20);
  PERFORM set_config('becomuna.workspace_organization_id', pg_temp.k(2)::text, true);
  PERFORM pg_temp.refused($q$SELECT * FROM becomuna_auth.read_private_thread(pg_temp.k(620),'fixture-message-20',pg_temp.k(1000))$q$,'42501','a thread of another workspace');
  PERFORM set_config('becomuna.workspace_organization_id', '', true);
END $$;

-- Blocking: a learner or guardian, never staff.
DO $$
BEGIN
  PERFORM pg_temp.act(22);
  PERFORM pg_temp.refused($q$SELECT becomuna_auth.set_private_message_block(pg_temp.k(622),'fixture-message-22',pg_temp.k(1200),true)$q$,'23514','a learner blocks staff');
  PERFORM pg_temp.act(21);
  PERFORM becomuna_auth.set_private_message_block(pg_temp.k(621),'fixture-message-21',pg_temp.k(1000),true);
  IF (SELECT can_post OR NOT blocked FROM becomuna_auth.read_private_thread(pg_temp.k(621),'fixture-message-21',pg_temp.k(1000))) THEN RAISE EXCEPTION 'block not shown'; END IF;
  PERFORM pg_temp.act(20);
  IF (SELECT can_post OR blocked FROM becomuna_auth.read_private_thread(pg_temp.k(620),'fixture-message-20',pg_temp.k(1000))) THEN RAISE EXCEPTION 'the blocked person is told or can post'; END IF;
  PERFORM pg_temp.refused($q$SELECT becomuna_auth.post_internal_thread_message(pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),pg_temp.k(1020),pg_temp.k(1021),'Again')$q$,'42501','a blocked person replies');
  PERFORM pg_temp.refused('SELECT pg_temp.begin_thread(20,21,1300)','42501','a blocked person starts another thread');
  PERFORM pg_temp.act(21);
  PERFORM becomuna_auth.set_private_message_block(pg_temp.k(621),'fixture-message-21',pg_temp.k(1000),false);
  PERFORM pg_temp.act(20);
  PERFORM becomuna_auth.post_internal_thread_message(pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),pg_temp.k(1020),pg_temp.k(1021),'Again');
END $$;

-- A block by staff also closes the class correspondence, both ways.
DO $$
BEGIN
  PERFORM pg_temp.act(20);
  PERFORM becomuna_auth.start_private_class_thread(pg_temp.k(620),'fixture-message-20',pg_temp.k(56),pg_temp.k(12),
    pg_temp.k(1400),pg_temp.k(1401),pg_temp.k(1402),pg_temp.k(1403),pg_temp.k(1404),'Class','First class message');
  PERFORM pg_temp.begin_thread(12,20,1500);
  PERFORM becomuna_auth.set_private_message_block(pg_temp.k(612),'fixture-message-12',pg_temp.k(1500),true);
  PERFORM pg_temp.act(20);
  IF (SELECT can_post FROM becomuna_auth.list_my_internal_threads(pg_temp.k(620),'fixture-message-20',50,NULL,NULL) WHERE thread_id=pg_temp.k(1400)) THEN
    RAISE EXCEPTION 'class correspondence stays open after a block'; END IF;
  PERFORM pg_temp.refused($q$SELECT becomuna_auth.post_internal_thread_message(pg_temp.k(620),'fixture-message-20',pg_temp.k(1400),pg_temp.k(1410),pg_temp.k(1411),'Again')$q$,'42501','a class reply after a block');
  PERFORM pg_temp.refused($q$SELECT becomuna_auth.start_private_class_thread(pg_temp.k(620),'fixture-message-20',pg_temp.k(56),pg_temp.k(12),
    pg_temp.k(1420),pg_temp.k(1421),pg_temp.k(1422),pg_temp.k(1423),pg_temp.k(1424),'Class','Second')$q$,'42501','a new class thread after a block');
  PERFORM pg_temp.act(12);
  PERFORM becomuna_auth.set_private_message_block(pg_temp.k(612),'fixture-message-12',pg_temp.k(1500),false);
END $$;

-- Reports go to managers outside the conversation, who see that message only.
DO $$
DECLARE seen integer;
BEGIN
  PERFORM pg_temp.act(20);
  PERFORM pg_temp.refused($q$SELECT becomuna_auth.report_thread_message(pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),pg_temp.k(1001),pg_temp.k(1030),'Mine')$q$,'42501','reporting one''s own message');
  PERFORM becomuna_auth.report_thread_message(pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),pg_temp.k(1010),pg_temp.k(1030),'Unkind');
  PERFORM becomuna_auth.report_thread_message(pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),pg_temp.k(1010),pg_temp.k(1031),'Unkind');
  PERFORM pg_temp.act(15);
  SELECT count(*) INTO seen FROM becomuna_auth.list_message_reports(pg_temp.k(615),'fixture-message-15',pg_temp.k(1),50,NULL);
  IF seen <> 0 THEN RAISE EXCEPTION 'the leader of another site reads the report'; END IF;
  PERFORM pg_temp.act(12);
  SELECT count(*) INTO seen FROM becomuna_auth.list_message_reports(pg_temp.k(612),'fixture-message-12',pg_temp.k(1),50,NULL);
  IF seen <> 0 THEN RAISE EXCEPTION 'a teacher reads the report'; END IF;
  PERFORM pg_temp.refused($q$SELECT becomuna_auth.decide_message_report(pg_temp.k(612),'fixture-message-12',pg_temp.k(1),pg_temp.k(1030),true,'No')$q$,'42501','a teacher decides');
  PERFORM pg_temp.act(11);
  IF (SELECT body||':'||author_name||':'||reporter_name FROM becomuna_auth.list_message_reports(pg_temp.k(611),'fixture-message-11',pg_temp.k(1),50,NULL)) <> 'Reply:AdultB:AdultA' THEN
    RAISE EXCEPTION 'the site leader misses the report'; END IF;
  PERFORM becomuna_auth.decide_message_report(pg_temp.k(611),'fixture-message-11',pg_temp.k(1),pg_temp.k(1030),true,'Against our rules');
  PERFORM becomuna_auth.decide_message_report(pg_temp.k(611),'fixture-message-11',pg_temp.k(1),pg_temp.k(1030),true,'Against our rules');
  PERFORM pg_temp.act(20);
  IF EXISTS (SELECT 1 FROM becomuna_auth.list_internal_thread_messages(pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),50,NULL) WHERE message_id=pg_temp.k(1010)) THEN
    RAISE EXCEPTION 'a removed message is still shown'; END IF;
END $$;

RESET ROLE;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM notifications WHERE payload->>'source'='private_message' AND payload ?| ARRAY['subject','body','senderId','organizationId'])
    OR (SELECT count(*) FROM notifications WHERE payload->>'source'='private_message' AND person_id=pg_temp.k(30)) <> 1 THEN RAISE EXCEPTION 'a notification is missing or says too much'; END IF;
  IF (SELECT string_agg(p.given_name,',' ORDER BY p.given_name) FROM notifications n JOIN persons p ON p.id=n.person_id
    WHERE n.payload->>'event'='message.reported') <> 'Admin,Leader' THEN RAISE EXCEPTION 'wrong people were told about the report'; END IF;
END $$;
-- The relationship ends: both still read, neither sends.
UPDATE guardian_authorities SET revoked_at=now() WHERE id=pg_temp.k(60);
SET LOCAL ROLE becomuna_app;
DO $$
DECLARE n integer;
BEGIN
  FOREACH n IN ARRAY ARRAY[12,30] LOOP
    PERFORM pg_temp.act(n);
    IF (SELECT count(*) FROM becomuna_auth.list_internal_thread_messages(pg_temp.k(600+n),'fixture-message-'||n,pg_temp.k(1100),50,NULL)) <> 1
      OR (SELECT can_post FROM becomuna_auth.list_my_internal_threads(pg_temp.k(600+n),'fixture-message-'||n,50,NULL,NULL) WHERE thread_id=pg_temp.k(1100)) THEN
      RAISE EXCEPTION 'after the relationship ended, % cannot read or can still send', n; END IF;
    PERFORM pg_temp.refused(format($q$SELECT becomuna_auth.post_internal_thread_message(pg_temp.k(%s),'fixture-message-%s',pg_temp.k(1100),pg_temp.k(1120),pg_temp.k(1121),'Late')$q$,600+n,n),'42501','sending after the relationship ended');
  END LOOP;
  PERFORM pg_temp.refused('SELECT 1 FROM communication_blocks','42501','direct table access');
  PERFORM pg_temp.refused('SELECT 1 FROM communication_message_reports','42501','direct table access');
  PERFORM pg_temp.refused('SELECT * FROM becomuna_auth.private_message_peers(pg_temp.k(1),pg_temp.k(22),NULL)','42501','calling the rule for someone else');
END $$;
ROLLBACK;
