-- An organization sells tutoring sessions, assigns a verified tutor and times, and records what was held. Fixtures roll back.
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
-- Other scenarios share this database, so the teacher starts with one permission.
DELETE FROM role_permissions WHERE role_id=(SELECT id FROM roles WHERE code='teacher');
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
  (pg_temp.k(60),pg_temp.k(30),pg_temp.k(22),'{"purchase":true}',pg_temp.k(10),now()-interval '1 day',NULL),
  (pg_temp.k(61),pg_temp.k(31),pg_temp.k(22),'{"purchase":true}',pg_temp.k(10),now()-interval '1 day',now()-interval '1 hour');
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

CREATE FUNCTION pg_temp.refused(p_sql text, p_state text, p_why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> p_state THEN RAISE EXCEPTION '%: expected %, got % %', p_why, p_state, SQLSTATE, SQLERRM; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'allowed: %', p_why;
END $$;
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='organization_administrator'),p)
  FROM unnest(ARRAY['write_catalog','read_catalog','manage_organization','write_finance','read_finance']) p;
SELECT becomuna_auth.ensure_role_permission(becomuna_auth.ensure_role('catalog_only','Catalog'),'write_catalog');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(),pg_temp.k(14),r.id,pg_temp.k(101),now()-interval '1 day' FROM roles r WHERE r.code='catalog_only';
INSERT INTO currencies(id,code,minor_units) VALUES (gen_random_uuid(),'USD',2) ON CONFLICT DO NOTHING;
CREATE FUNCTION pg_temp.act(n integer) RETURNS text LANGUAGE sql AS
  $$ SELECT set_config('becomuna.actor_person_id', pg_temp.k(n)::text, true); SELECT 'fixture-message-'||n $$;
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='registrar'),'write_enrollment');
-- 12 is qualified and cleared, 13 qualified only, 11 verified their own, 15 holds a clearance only.
INSERT INTO professional_qualifications(id,person_id,organization_id,kind,title,issuer,valid_from,state,recorded_by,verified_by,verified_at)
  SELECT gen_random_uuid(),pg_temp.k(p),pg_temp.k(1),kind,kind,'Fixture',now()-interval '1 day','verified',pg_temp.k(10),pg_temp.k(v),now()
  FROM (VALUES (12,'certification',10),(12,'clearance',10),(13,'certification',10),(11,'certification',11),(11,'clearance',10),(15,'clearance',10)) q(p,kind,v);
CREATE FUNCTION pg_temp.publish(n integer, m integer, amount numeric) RETURNS uuid LANGUAGE sql AS $$
  SELECT package_id FROM becomuna_auth.publish_tutoring(pg_temp.k(600+n),pg_temp.act(n),pg_temp.k(1),pg_temp.k(4),pg_temp.k(m),
    pg_temp.k(m+1),pg_temp.k(m+2),pg_temp.k(m+3),pg_temp.k(m+4),pg_temp.k(m+5),'Tutoring '||m,'Two sessions.',2,45,amount,'USD') $$;
CREATE FUNCTION pg_temp.buy(n integer, m integer, child integer, o integer) RETURNS text LANGUAGE sql AS $$
  SELECT state FROM becomuna_auth.submit_tutoring_purchase(pg_temp.k(600+n),pg_temp.act(n),pg_temp.k(m),pg_temp.k(m+5),
    CASE WHEN child IS NOT NULL THEN pg_temp.k(child) END,pg_temp.k(o),pg_temp.k(o+1),pg_temp.k(o+2)) $$;
CREATE FUNCTION pg_temp.give(n integer, o integer) RETURNS void LANGUAGE sql AS $$
  SELECT count(*) FROM becomuna_auth.fulfill_free_personal_purchase(pg_temp.k(600+n),pg_temp.act(n),pg_temp.k(o),pg_temp.k(o+5),pg_temp.k(o+6),pg_temp.k(o+7)); SELECT $$;
CREATE FUNCTION pg_temp.mine(n integer) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(coalesce(for_name,'self')||':'||held||'/'||planned||'/'||session_count||':'||tutor_name,','),'') FROM becomuna_auth.list_my_tutoring(pg_temp.k(600+n),pg_temp.act(n),50,NULL) $$;
CREATE FUNCTION pg_temp.assign(n integer, e integer, a integer, tutor integer) RETURNS uuid LANGUAGE sql AS $$
  SELECT tutor_id FROM becomuna_auth.assign_tutor(pg_temp.k(600+n),pg_temp.act(n),pg_temp.k(e),pg_temp.k(a),pg_temp.k(a+1),pg_temp.k(a+2),pg_temp.k(tutor),20) $$;
CREATE FUNCTION pg_temp.plan(n integer, e integer, x integer, days integer) RETURNS uuid LANGUAGE sql AS $$
  SELECT session_id FROM becomuna_auth.schedule_tutoring_session(pg_temp.k(600+n),pg_temp.act(n),pg_temp.k(e),pg_temp.k(x),pg_temp.k(x+1),pg_temp.k(x+2),date_trunc('hour',now())+make_interval(days=>days)) $$;
CREATE FUNCTION pg_temp.held(n integer, x integer) RETURNS text LANGUAGE sql AS $$
  SELECT state FROM becomuna_auth.mark_tutoring_session_held(pg_temp.k(600+n),pg_temp.act(n),pg_temp.k(x),pg_temp.k(x+3)) $$;
-- What the Work queue shows person n about tutoring at the school.
CREATE FUNCTION pg_temp.work(n integer) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v_seen text;
BEGIN
  PERFORM pg_temp.act(n), set_config('becomuna.workspace_organization_id',pg_temp.k(1)::text,true), set_config('becomuna.workspace_operation_ids',pg_temp.k(4)::text,true);
  SELECT string_agg(concat_ws('/',i->>'kind',i->>'state',i->>'count'),' ' ORDER BY i->>'kind',i->>'state',i->>'count') INTO v_seen
  FROM becomuna_auth.my_work_items(pg_temp.k(600+n),'fixture-message-'||n,pg_temp.k(4),false,current_date,current_date::timestamptz,(current_date+1)::timestamptz,NULL,100,NULL,NULL,NULL) w,
    jsonb_array_elements(w.items) i WHERE i->>'kind' LIKE 'tutoring%';
  PERFORM set_config('becomuna.workspace_organization_id','',true), set_config('becomuna.workspace_operation_ids','',true);
  RETURN v_seen;
END $$;
CREATE FUNCTION pg_temp.waiting(n integer, wanted text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF pg_temp.work(n) IS DISTINCT FROM wanted THEN RAISE EXCEPTION 'work for %: % instead of %', n, pg_temp.work(n), wanted; END IF;
END $$;

SELECT set_config('becomuna.workspace_organization_id',pg_temp.k(1)::text,true), set_config('becomuna.workspace_organization_wide','true',true),
  set_config('becomuna.workspace_operation_ids',pg_temp.k(4)::text,true);
SET LOCAL ROLE becomuna_app;
DO $$ BEGIN
  PERFORM pg_temp.refused('SELECT pg_temp.publish(12,800,0)','42501','a teacher does not sell');
  PERFORM pg_temp.refused('SELECT pg_temp.publish(40,800,0)','42501','another organization');
  IF pg_temp.publish(10,800,0) <> pg_temp.k(800) OR pg_temp.publish(10,800,0) <> pg_temp.k(800) THEN RAISE EXCEPTION 'publish or repeat'; END IF;
  IF EXISTS (SELECT 1 FROM becomuna_auth.visible_programs(100,NULL) WHERE title LIKE 'Tutoring%') THEN RAISE EXCEPTION 'listed as a program'; END IF;
END $$;
SELECT set_config('becomuna.workspace_organization_id','',true), set_config('becomuna.workspace_organization_wide','false',true), set_config('becomuna.workspace_operation_ids','',true);
DO $$ BEGIN
  PERFORM pg_temp.act(30);
  IF (SELECT children->0->>'name' FROM becomuna_auth.list_tutoring(pg_temp.k(630),'fixture-message-30',50,NULL)) IS DISTINCT FROM 'Minor Fixture' THEN RAISE EXCEPTION 'guardian list'; END IF;
  PERFORM pg_temp.act(40);
  IF EXISTS (SELECT 1 FROM becomuna_auth.list_tutoring(pg_temp.k(640),'fixture-message-40',50,NULL)) THEN RAISE EXCEPTION 'an outsider sees it'; END IF;
  PERFORM pg_temp.refused('SELECT pg_temp.buy(22,800,NULL,1000)','23514','a learner under 18 buys alone');
  PERFORM pg_temp.refused('SELECT pg_temp.buy(31,800,22,1000)','42501','a former guardian buys');
  PERFORM pg_temp.buy(30,800,22,1000); PERFORM pg_temp.give(30,1000);
  PERFORM pg_temp.buy(20,800,NULL,1100); PERFORM pg_temp.give(20,1100);
  IF pg_temp.mine(22) <> 'self:0/0/2:' OR pg_temp.mine(30) <> 'Minor Fixture:0/0/2:' OR pg_temp.mine(31) <> '' THEN RAISE EXCEPTION 'who has it % %', pg_temp.mine(22), pg_temp.mine(30); END IF;
  -- Arranging it.
  PERFORM pg_temp.refused('SELECT * FROM becomuna_auth.list_tutoring_to_arrange(pg_temp.k(630),pg_temp.act(30),pg_temp.k(4),50,NULL)','42501','a guardian arranges');
  PERFORM pg_temp.act(14);
  IF (SELECT count(*) FROM becomuna_auth.list_tutoring_to_arrange(pg_temp.k(614),'fixture-message-14',pg_temp.k(4),50,NULL)) <> 2 THEN RAISE EXCEPTION 'registrar list'; END IF;
  IF (SELECT string_agg(name,',') FROM becomuna_auth.list_tutors(pg_temp.k(614),'fixture-message-14',pg_temp.k(1005))) IS DISTINCT FROM 'Teacher Fixture' THEN RAISE EXCEPTION 'tutors for a child'; END IF;
  IF (SELECT string_agg(name,',') FROM becomuna_auth.list_tutors(pg_temp.k(614),'fixture-message-14',pg_temp.k(1105))) IS DISTINCT FROM 'Facilitator Fixture,Teacher Fixture' THEN RAISE EXCEPTION 'tutors for an adult'; END IF;
  PERFORM pg_temp.waiting(14,'tutoring/needs_tutor tutoring/needs_tutor');
  PERFORM pg_temp.waiting(12,NULL);
  PERFORM pg_temp.refused('SELECT pg_temp.plan(14,1005,1200,2)','23514','a time before a tutor');
  PERFORM pg_temp.refused('SELECT pg_temp.assign(14,1005,1300,13)','23514','a tutor of a child without a clearance');
  PERFORM pg_temp.refused('SELECT pg_temp.assign(14,1005,1300,11)','23514','a tutor who verified themself');
  PERFORM pg_temp.refused('SELECT pg_temp.assign(12,1005,1300,12)','42501','a teacher assigns themself');
  IF pg_temp.assign(14,1005,1300,12) <> pg_temp.k(12) OR pg_temp.assign(14,1005,1300,12) <> pg_temp.k(12) THEN RAISE EXCEPTION 'assign or repeat'; END IF;
  PERFORM pg_temp.assign(14,1105,1310,12);
  PERFORM pg_temp.refused('SELECT pg_temp.plan(14,1005,1200,-1)','23514','a time that has passed');
  IF pg_temp.plan(14,1005,1200,2) <> pg_temp.k(1200) OR pg_temp.plan(14,1005,1200,2) <> pg_temp.k(1200) THEN RAISE EXCEPTION 'plan or repeat'; END IF;
  PERFORM pg_temp.refused('SELECT pg_temp.plan(14,1105,1210,2)','23514','a busy tutor');
  PERFORM pg_temp.plan(14,1005,1220,3);
  PERFORM pg_temp.refused('SELECT pg_temp.plan(14,1005,1230,4)','23514','more sessions than were bought');
  IF pg_temp.mine(22) <> 'self:0/2/2:Teacher Fixture' THEN RAISE EXCEPTION 'planned %', pg_temp.mine(22); END IF;
  PERFORM pg_temp.waiting(14,'tutoring/needs_times/2');
  PERFORM pg_temp.refused('SELECT * FROM becomuna_auth.cancel_tutoring_session(pg_temp.k(630),pg_temp.act(30),pg_temp.k(1220))','42501','a guardian cancels');
  PERFORM * FROM becomuna_auth.cancel_tutoring_session(pg_temp.k(614),pg_temp.act(14),pg_temp.k(1220));
  IF pg_temp.mine(22) <> 'self:0/1/2:Teacher Fixture' THEN RAISE EXCEPTION 'a cancelled time is not given back'; END IF;
  -- The tutor, the learner and the guardian see the time; another learner does not.
  PERFORM pg_temp.act(12); IF NOT EXISTS (SELECT 1 FROM becomuna_auth.my_calendar_event(pg_temp.k(1201))) THEN RAISE EXCEPTION 'tutor calendar'; END IF;
  PERFORM pg_temp.act(22); IF NOT EXISTS (SELECT 1 FROM becomuna_auth.my_calendar_event(pg_temp.k(1201))) THEN RAISE EXCEPTION 'learner calendar'; END IF;
  PERFORM pg_temp.act(30); IF NOT EXISTS (SELECT 1 FROM becomuna_auth.my_calendar_event(pg_temp.k(1201))) THEN RAISE EXCEPTION 'guardian calendar'; END IF;
  PERFORM pg_temp.act(20); IF EXISTS (SELECT 1 FROM becomuna_auth.my_calendar_event(pg_temp.k(1201))) THEN RAISE EXCEPTION 'another learner calendar'; END IF;
  PERFORM pg_temp.refused('SELECT pg_temp.held(12,1200)','23514','held before it happened');
  PERFORM pg_temp.refused('SELECT * FROM tutoring_sessions','42501','reading the table');
END $$;
RESET ROLE;
DO $$ BEGIN
  IF (SELECT state FROM professional_service_engagements WHERE id=pg_temp.k(1222)) <> 'cancelled' THEN RAISE EXCEPTION 'engagement of a cancelled time'; END IF;
END $$;
UPDATE calendar_events SET starts_at=now()-interval '2 hours', ends_at=now()-interval '75 minutes' WHERE id=pg_temp.k(1201);
SET LOCAL ROLE becomuna_app;
DO $$ BEGIN
  PERFORM pg_temp.refused('SELECT pg_temp.held(22,1200)','42501','the learner says it was held');
  PERFORM pg_temp.waiting(12,'tutoring-sessions');
  IF pg_temp.held(12,1200) <> 'held' OR pg_temp.held(12,1200) <> 'held' THEN RAISE EXCEPTION 'the tutor confirms their own pay'; END IF;
  IF (SELECT string_agg(state,',') FROM becomuna_auth.list_sessions_i_tutor(pg_temp.k(612),pg_temp.act(12),50,NULL)) <> 'held' THEN RAISE EXCEPTION 'tutor sessions'; END IF;
  PERFORM pg_temp.waiting(12,NULL);
  PERFORM pg_temp.waiting(14,'tutoring/confirm/1 tutoring/needs_times/2');
  IF pg_temp.held(14,1200) <> 'confirmed' OR pg_temp.held(14,1200) <> 'confirmed' THEN RAISE EXCEPTION 'confirm or repeat'; END IF;
  PERFORM pg_temp.refused('SELECT * FROM becomuna_auth.cancel_tutoring_session(pg_temp.k(614),pg_temp.act(14),pg_temp.k(1200))','23514','cancelling a held session');
  IF pg_temp.mine(30) <> 'Minor Fixture:1/0/2:Teacher Fixture' THEN RAISE EXCEPTION 'held %', pg_temp.mine(30); END IF;
  PERFORM pg_temp.waiting(14,'tutoring/needs_times/1 tutoring/needs_times/2');
  PERFORM pg_temp.plan(14,1005,1240,5);
  PERFORM pg_temp.plan(14,1105,1250,6);
END $$;
RESET ROLE;
DO $$ BEGIN
  IF (SELECT count(*)||':'||sum(amount)::numeric(9,2) FROM professional_service_earnings WHERE engagement_id=pg_temp.k(1202)) <> '1:20.00' THEN RAISE EXCEPTION 'earning recorded once'; END IF;
END $$;
-- A refund cancels the times still ahead and keeps what was held.
UPDATE purchase_fulfillments SET state='refunded' WHERE id=pg_temp.k(1006);
DO $$ BEGIN
  IF (SELECT string_agg(state,',' ORDER BY id) FROM calendar_events WHERE id IN (pg_temp.k(1201),pg_temp.k(1241),pg_temp.k(1251))) <> 'completed,cancelled,scheduled' THEN RAISE EXCEPTION 'times after a refund'; END IF;
END $$;
SET LOCAL ROLE becomuna_app;
DO $$ BEGIN
  IF pg_temp.mine(22) <> '' THEN RAISE EXCEPTION 'kept after a refund'; END IF;
  -- Another tutor takes over: the first one's times ahead are cancelled.
  PERFORM pg_temp.assign(14,1105,1320,13);
  IF pg_temp.mine(20) <> 'self:0/0/2:Facilitator Fixture' THEN RAISE EXCEPTION 'new tutor %', pg_temp.mine(20); END IF;
  PERFORM pg_temp.act(10);
  IF (SELECT string_agg(held||'/'||session_count,',' ORDER BY order_id) FROM becomuna_auth.organization_tutoring_sales(pg_temp.k(1),50)) <> '1/2,0/2' THEN RAISE EXCEPTION 'what finance sees before a refund'; END IF;
END $$;
ROLLBACK;
