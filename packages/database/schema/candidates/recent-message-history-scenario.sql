-- Standalone isolated acceptance for the unregistered chronological history candidate.
-- Reuse the established private-messaging scenario's synthetic context and
-- canonical start/post/report commands. Everything rolls back.
BEGIN;
\ir recent-message-history.sql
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
SELECT pg_temp.begin_thread(20,21,1000);
SELECT pg_temp.act(21);
SELECT becomuna_auth.post_internal_thread_message(pg_temp.k(621),'fixture-message-21',pg_temp.k(1000),
  pg_temp.k(1080),pg_temp.k(1081),'First tied message',pg_temp.k(1001));
SELECT becomuna_auth.post_internal_thread_message(pg_temp.k(621),'fixture-message-21',pg_temp.k(1000),
  pg_temp.k(1040),pg_temp.k(1041),'Second tied message',pg_temp.k(1001));
SELECT becomuna_auth.post_internal_thread_message(pg_temp.k(621),'fixture-message-21',pg_temp.k(1000),
  pg_temp.k(1060),pg_temp.k(1061),'Older reply',pg_temp.k(1001));
SELECT becomuna_auth.post_internal_thread_message(pg_temp.k(621),'fixture-message-21',pg_temp.k(1000),
  pg_temp.k(1070),pg_temp.k(1071),'Moderated message',pg_temp.k(1001));
SELECT pg_temp.act(20);
SELECT becomuna_auth.report_thread_message(pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),
  pg_temp.k(1070),pg_temp.k(1090),'Unkind');
SELECT pg_temp.act(11);
SELECT becomuna_auth.decide_message_report(pg_temp.k(611),'fixture-message-11',pg_temp.k(1),
  pg_temp.k(1090),true,'Against our rules');

-- Set only synthetic timestamps under the test owner to force a tie and a
-- UUID order that disagrees with chronological order.
RESET ROLE;
UPDATE communication_messages
SET sent_at=CASE
  WHEN id=pg_temp.k(1001) THEN now()-interval '5 minutes'
  WHEN id=pg_temp.k(1060) THEN now()-interval '4 minutes'
  WHEN id=pg_temp.k(1070) THEN now()-interval '3 minutes'
  ELSE now()-interval '2 minutes'
END
WHERE thread_id=pg_temp.k(1000) AND id IN (
  pg_temp.k(1001),pg_temp.k(1060),pg_temp.k(1070),pg_temp.k(1040),pg_temp.k(1080));

SET LOCAL ROLE becomuna_app;
DO $$
DECLARE first_ids uuid[]; second_ids uuid[]; legacy_ids uuid[]; anchor timestamptz; i integer;
BEGIN
  PERFORM pg_temp.act(20);
  SELECT array_agg(message_id ORDER BY ordinality),min(sent_at) INTO first_ids,anchor
  FROM becomuna_auth.list_recent_message_history(pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),2,NULL,NULL)
    WITH ORDINALITY;
  IF first_ids IS DISTINCT FROM ARRAY[pg_temp.k(1080),pg_temp.k(1040)] THEN
    RAISE EXCEPTION 'recent first page or UUID tie breaker: %',first_ids;
  END IF;
  SELECT array_agg(message_id ORDER BY ordinality) INTO second_ids
  FROM becomuna_auth.list_recent_message_history(pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),2,anchor,pg_temp.k(1040))
    WITH ORDINALITY;
  IF second_ids IS DISTINCT FROM ARRAY[pg_temp.k(1060),pg_temp.k(1001)] THEN
    RAISE EXCEPTION 'recent next page has a gap, duplicate or wrong order: %',second_ids;
  END IF;
  SELECT array_agg(message_id ORDER BY ordinality) INTO legacy_ids
  FROM becomuna_auth.list_message_history(pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),50,NULL)
    WITH ORDINALITY;
  IF legacy_ids IS DISTINCT FROM ARRAY[pg_temp.k(1001),pg_temp.k(1040),pg_temp.k(1060),pg_temp.k(1080)] THEN
    RAISE EXCEPTION 'legacy UUID order changed: %',legacy_ids;
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.list_recent_message_history(
      pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),50,NULL,NULL)
      WHERE unread AND NOT is_own AND author_id=pg_temp.k(21) AND reply_to_id=pg_temp.k(1001)) <> 3 THEN
    RAISE EXCEPTION 'recent projection loses unread, author or reply identity';
  END IF;
  -- An arrival after the first page must not shift its older cursor.
  PERFORM pg_temp.act(21);
  PERFORM becomuna_auth.post_internal_thread_message(pg_temp.k(621),'fixture-message-21',pg_temp.k(1000),
    pg_temp.k(1035),pg_temp.k(1036),'New arrival');
  PERFORM pg_temp.act(20);
  IF (SELECT message_id FROM becomuna_auth.list_recent_message_history(
      pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),1,NULL,NULL)) IS DISTINCT FROM pg_temp.k(1035) THEN
    RAISE EXCEPTION 'new arrival is not newest';
  END IF;
  IF (SELECT array_agg(message_id ORDER BY ordinality)
      FROM becomuna_auth.list_recent_message_history(pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),2,anchor,pg_temp.k(1040))
        WITH ORDINALITY) IS DISTINCT FROM second_ids THEN
    RAISE EXCEPTION 'new arrival shifted older cursor';
  END IF;

  -- The cursor is a boundary, not a second authorization lookup on the anchor.
  PERFORM becomuna_auth.report_thread_message(pg_temp.k(620),'fixture-message-20',
    pg_temp.k(1000),pg_temp.k(1040),pg_temp.k(1092),'Unkind');
  PERFORM pg_temp.act(11);
  PERFORM becomuna_auth.decide_message_report(pg_temp.k(611),'fixture-message-11',pg_temp.k(1),
    pg_temp.k(1092),true,'Against our rules');
  PERFORM pg_temp.act(20);
  IF EXISTS (SELECT 1 FROM becomuna_auth.list_recent_message_history(
      pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),50,NULL,NULL)
      WHERE message_id=pg_temp.k(1040))
    OR (SELECT array_agg(message_id ORDER BY ordinality)
      FROM becomuna_auth.list_recent_message_history(pg_temp.k(620),'fixture-message-20',
        pg_temp.k(1000),2,anchor,pg_temp.k(1040)) WITH ORDINALITY) IS DISTINCT FROM second_ids THEN
    RAISE EXCEPTION 'hidden cursor anchor leaked or shifted the older page';
  END IF;
  PERFORM becomuna_auth.mark_internal_message_read(pg_temp.k(620),'fixture-message-20',
    pg_temp.k(1000),pg_temp.k(1060));
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.list_recent_message_history(
      pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),50,NULL,NULL)
      WHERE message_id=pg_temp.k(1060) AND NOT unread) THEN
    RAISE EXCEPTION 'accepted read receipt is missing from chronological readback';
  END IF;

  PERFORM pg_temp.refused($q$SELECT * FROM becomuna_auth.list_recent_message_history(
    pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),2,NULL,pg_temp.k(1040))$q$,
    '23514','incomplete chronological cursor');
  PERFORM pg_temp.refused($q$SELECT * FROM becomuna_auth.list_internal_thread_message_page(
    pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),2,NULL,NULL,true)$q$,
    '42501','direct invocation of private ordered helper');

  PERFORM set_config('becomuna.workspace_organization_id',pg_temp.k(2)::text,true);
  PERFORM pg_temp.refused($q$SELECT * FROM becomuna_auth.list_recent_message_history(
    pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),2,NULL,NULL)$q$,
    '42501','recent history in another selected workspace');
  PERFORM set_config('becomuna.workspace_organization_id','',true);
  PERFORM pg_temp.act(40);
  PERFORM pg_temp.refused($q$SELECT * FROM becomuna_auth.list_recent_message_history(
    pg_temp.k(640),'fixture-message-40',pg_temp.k(1000),2,NULL,NULL)$q$,
    '42501','recent history in another organization');

  -- The recent API may request a 101st sentinel when its public limit is 100.
  -- Seed through existing canonical commands rather than direct message inserts.
  PERFORM pg_temp.act(21);
  FOR i IN 1..101 LOOP
    PERFORM becomuna_auth.post_internal_thread_message(pg_temp.k(621),'fixture-message-21',pg_temp.k(1000),
      pg_temp.k(2000+i*2),pg_temp.k(2001+i*2),'Window message '||i);
  END LOOP;
  PERFORM pg_temp.act(20);
  IF (SELECT count(*) FROM becomuna_auth.list_recent_message_history(
      pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),101,NULL,NULL))<>101
    OR (SELECT count(*) FROM becomuna_auth.list_recent_message_history(
      pg_temp.k(620),'fixture-message-20',pg_temp.k(1000),500,NULL,NULL))<>101 THEN
    RAISE EXCEPTION 'recent page lost the sentinel or exceeded its bound';
  END IF;
END $$;
ROLLBACK;
