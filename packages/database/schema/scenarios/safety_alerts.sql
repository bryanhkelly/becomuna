-- Safety alerts reach the safeguarding team only, never the child's guardian or whom they are about. Fixtures roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('f8000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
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
  SELECT pg_temp.k(600+n),pg_temp.k(400+n),'fixture-alert-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(500+n),now()-interval '1 minute',now(),'password' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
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
-- The team: administrator, registrar and teacher here hold write_safeguarding
-- over the organization or operation. The registrar is also Minor's guardian.
SELECT becomuna_auth.ensure_role_permission(r.id, p) FROM roles r, unnest(ARRAY['write_safeguarding','manage_organization']) p WHERE r.code='organization_administrator';
SELECT becomuna_auth.ensure_role_permission(r.id, 'write_safeguarding') FROM roles r WHERE r.code IN ('registrar','teacher');
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES (pg_temp.k(62),pg_temp.k(14),pg_temp.k(22),'{"learning":true}',pg_temp.k(10),now()-interval '1 day');
CREATE FUNCTION pg_temp.sess(n integer) RETURNS text LANGUAGE sql AS $$ SELECT format('pg_temp.k(%s),''fixture-alert-%s''', 600+n, n) $$;
CREATE FUNCTION pg_temp.send(p_from integer, p_report integer, p_about integer, p_body text) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN becomuna_auth.send_safety_alert(pg_temp.k(600+p_from),'fixture-alert-'||p_from,pg_temp.k(p_report),pg_temp.k(4),pg_temp.k(p_about),p_body);
END $$;
SET LOCAL ROLE becomuna_app;

-- Off until a manager records a review, and not possible without a team.
DO $$
BEGIN
  PERFORM pg_temp.act(22);
  IF EXISTS (SELECT 1 FROM becomuna_auth.safety_alert_places(pg_temp.k(622),'fixture-alert-22')) THEN RAISE EXCEPTION 'on before anyone turned it on'; END IF;
  PERFORM pg_temp.refused('SELECT pg_temp.send(22,1000,NULL,$q$Help$q$)','42501','an alert while it is off');
  PERFORM pg_temp.act(11);
  PERFORM pg_temp.refused($q$SELECT becomuna_auth.set_safety_alerts(pg_temp.k(611),'fixture-alert-11',pg_temp.k(1),pg_temp.k(900),true,'Dr Lee','Counsel',current_date)$q$,'42501','a site leader turns it on');
  PERFORM pg_temp.act(10);
  PERFORM pg_temp.refused($q$SELECT becomuna_auth.set_safety_alerts(pg_temp.k(610),'fixture-alert-10',pg_temp.k(1),pg_temp.k(900),true,'Dr Lee','Counsel',current_date)$q$,'23514','on without safeguarding intake');
END $$;
RESET ROLE;
INSERT INTO operation_capabilities(id,operation_id,capability_id,capability_code,enabled)
  SELECT gen_random_uuid(),pg_temp.k(4),id,code,true FROM capabilities WHERE code='safeguarding_intake';
SET LOCAL ROLE becomuna_app;
DO $$
BEGIN
  PERFORM pg_temp.act(10);
  PERFORM pg_temp.refused($q$SELECT becomuna_auth.set_safety_alerts(pg_temp.k(610),'fixture-alert-10',pg_temp.k(1),pg_temp.k(900),true,'Dr Lee',NULL,current_date)$q$,'23514','on without a complete review');
  PERFORM becomuna_auth.set_safety_alerts(pg_temp.k(610),'fixture-alert-10',pg_temp.k(1),pg_temp.k(900),true,'Dr Lee','Counsel',current_date);
  PERFORM becomuna_auth.set_safety_alerts(pg_temp.k(610),'fixture-alert-10',pg_temp.k(1),pg_temp.k(900),true,'Dr Lee','Counsel',current_date);
  IF NOT (SELECT enabled AND ready AND reviewer_name='Dr Lee' FROM becomuna_auth.read_safety_alert_setting(pg_temp.k(610),'fixture-alert-10',pg_temp.k(1))) THEN RAISE EXCEPTION 'setting not read back'; END IF;
  PERFORM pg_temp.act(22);
  IF (SELECT string_agg(split_part(display_name,' ',1),',' ORDER BY display_name) FROM becomuna_auth.safety_alert_people(pg_temp.k(622),'fixture-alert-22',pg_temp.k(4)) WHERE reads_alerts) <> 'Admin,Teacher' THEN
    RAISE EXCEPTION 'wrong readers named to the learner'; END IF;
END $$;

SELECT pg_temp.send(22,1000,NULL,'I do not feel safe'), pg_temp.send(22,1000,NULL,'I do not feel safe'), pg_temp.send(20,1100,14,'About the registrar');
-- About the teacher, only one independent reader of Minor's alert is left.
SELECT pg_temp.refused('SELECT pg_temp.send(22,1200,12,$q$About the teacher$q$)','23514','too few people left to read it');
SELECT pg_temp.refused('SELECT pg_temp.send(22,1200,40,$q$About a stranger$q$)','42501','someone the learner was not offered');
SELECT pg_temp.refused('SELECT pg_temp.send(31,1200,NULL,$q$Not a learner$q$)','42501','someone who does not learn here');

DO $$
DECLARE n integer;
BEGIN
  -- The registrar is Minor's guardian and the subject of the second alert.
  PERFORM pg_temp.act(14);
  IF EXISTS (SELECT 1 FROM becomuna_auth.list_safety_alerts(pg_temp.k(614),'fixture-alert-14',pg_temp.k(4),50,NULL))
    OR EXISTS (SELECT 1 FROM becomuna_auth.safeguarding_intake_queue(pg_temp.k(614),'fixture-alert-14',pg_temp.k(4),50,NULL) WHERE report_id=pg_temp.k(1000)) THEN
    RAISE EXCEPTION 'a guardian on the team finds the alert'; END IF;
  PERFORM pg_temp.refused($q$SELECT becomuna_auth.triage_safeguarding_observation(pg_temp.k(614),'fixture-alert-14',pg_temp.k(4),pg_temp.k(1000),pg_temp.k(1001),pg_temp.k(1002),pg_temp.k(1003),'Mine')$q$,'42501','a guardian on the team takes the case');
  FOREACH n IN ARRAY ARRAY[14,30,31,11,20,40] LOOP
    PERFORM pg_temp.act(n);
    PERFORM pg_temp.refused(format('SELECT * FROM becomuna_auth.list_safety_alert_messages(%s,pg_temp.k(1000))',pg_temp.sess(n)),'42501','reading the alert as '||n);
    PERFORM pg_temp.refused(format('SELECT becomuna_auth.reply_safety_alert(%s,pg_temp.k(1000),pg_temp.k(1050),$q$Hi$q$)',pg_temp.sess(n)),'42501','replying as '||n);
  END LOOP;
  PERFORM pg_temp.act(12);
  IF (SELECT count(*) FROM becomuna_auth.list_safety_alerts(pg_temp.k(612),'fixture-alert-12',pg_temp.k(4),50,NULL)) <> 2 THEN RAISE EXCEPTION 'the team misses an alert'; END IF;
  PERFORM becomuna_auth.reply_safety_alert(pg_temp.k(612),'fixture-alert-12',pg_temp.k(1000),pg_temp.k(1010),'Thank you for telling us');
  PERFORM becomuna_auth.reply_safety_alert(pg_temp.k(612),'fixture-alert-12',pg_temp.k(1000),pg_temp.k(1010),'Thank you for telling us');
  PERFORM pg_temp.act(22);
  IF (SELECT string_agg(author_name||':'||body,'|' ORDER BY sent_at) FROM becomuna_auth.list_safety_alert_messages(pg_temp.k(622),'fixture-alert-22',pg_temp.k(1000)))
    <> 'Minor:I do not feel safe|Teacher Fixture:Thank you for telling us' THEN RAISE EXCEPTION 'the learner misses the reply'; END IF;
  IF EXISTS (SELECT 1 FROM becomuna_auth.list_my_internal_threads(pg_temp.k(622),'fixture-alert-22',50,NULL,NULL)) THEN RAISE EXCEPTION 'the alert is in the ordinary list'; END IF;
  PERFORM becomuna_auth.reply_safety_alert(pg_temp.k(622),'fixture-alert-22',pg_temp.k(1000),pg_temp.k(1011),'Can we talk');
  -- Once a case is open, only the people on it read on.
  PERFORM pg_temp.act(12);
  PERFORM becomuna_auth.triage_safeguarding_observation(pg_temp.k(612),'fixture-alert-12',pg_temp.k(4),pg_temp.k(1000),pg_temp.k(1001),pg_temp.k(1002),pg_temp.k(1003),'Taking it');
  PERFORM becomuna_auth.reply_safety_alert(pg_temp.k(612),'fixture-alert-12',pg_temp.k(1000),pg_temp.k(1012),'Yes, today');
  PERFORM pg_temp.act(10);
  PERFORM pg_temp.refused('SELECT * FROM becomuna_auth.list_safety_alert_messages(pg_temp.k(610),$q$fixture-alert-10$q$,pg_temp.k(1000))','42501','a team member outside the case');
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT string_agg(DISTINCT p.given_name,',' ORDER BY p.given_name) FROM notifications n JOIN persons p ON p.id=n.person_id
      WHERE n.payload->>'source'='safety_alert' AND n.payload->>'reportId'=pg_temp.k(1000)::text) <> 'Admin,Teacher'
    OR (SELECT string_agg(DISTINCT p.given_name,',' ORDER BY p.given_name) FROM notifications n JOIN persons p ON p.id=n.person_id
      WHERE n.payload->>'source'='safety_alert' AND n.payload->>'reportId'=pg_temp.k(1100)::text) <> 'Admin,Teacher' THEN
    RAISE EXCEPTION 'the wrong people were told'; END IF;
  IF EXISTS (SELECT 1 FROM notifications WHERE payload->>'source' LIKE 'safety_alert%'
      AND NOT (payload ?& ARRAY['source','reportId'] AND payload - ARRAY['source','reportId','operationId'] = '{}'::jsonb)) THEN RAISE EXCEPTION 'a notification says too much'; END IF;
  IF EXISTS (SELECT 1 FROM notifications WHERE payload->>'source' LIKE 'safety_alert%' AND person_id IN (pg_temp.k(30),pg_temp.k(31),pg_temp.k(14)))
    OR EXISTS (SELECT 1 FROM notification_deliveries d JOIN notifications n ON n.id=d.notification_id WHERE n.payload->>'source'='safety_alert_reply') THEN
    RAISE EXCEPTION 'a guardian was told, or a reply left the app'; END IF;
  -- 0206 tells reviewers about ordinary reports. An alert is not told twice,
  -- and an ordinary report about Minor does not reach Minor's guardian.
  IF EXISTS (SELECT 1 FROM notifications WHERE payload->>'source'='safeguarding_report'
      AND payload->>'reportId' IN (pg_temp.k(1000)::text,pg_temp.k(1100)::text)) THEN RAISE EXCEPTION 'an alert is told twice'; END IF;
  IF (SELECT count(*) FROM becomuna_auth.safeguarding_report_reviewers(pg_temp.k(4),pg_temp.k(30),pg_temp.k(22)) r WHERE r=pg_temp.k(14))<>0
    OR (SELECT count(*) FROM becomuna_auth.safeguarding_report_reviewers(pg_temp.k(4),pg_temp.k(30),pg_temp.k(21)) r WHERE r=pg_temp.k(14))<>1 THEN
    RAISE EXCEPTION 'the wrong reviewers hear of a report'; END IF;
END $$;
SET LOCAL ROLE becomuna_app;
DO $$
BEGIN
  PERFORM pg_temp.refused('SELECT 1 FROM safety_alerts','42501','direct table access');
  PERFORM pg_temp.refused('SELECT 1 FROM safety_alert_messages','42501','direct table access');
  PERFORM pg_temp.refused('SELECT * FROM becomuna_auth.safeguarding_team(pg_temp.k(4))','42501','listing the team');
  -- Turned off again: no new alerts, and the open conversation stays.
  PERFORM pg_temp.act(10);
  PERFORM becomuna_auth.set_safety_alerts(pg_temp.k(610),'fixture-alert-10',pg_temp.k(1),pg_temp.k(901),false,NULL,NULL,NULL);
  PERFORM pg_temp.refused('SELECT pg_temp.send(22,1300,NULL,$q$Again$q$)','42501','an alert after it was turned off');
  PERFORM pg_temp.act(22);
  PERFORM becomuna_auth.reply_safety_alert(pg_temp.k(622),'fixture-alert-22',pg_temp.k(1000),pg_temp.k(1013),'Thanks');
END $$;
ROLLBACK;
