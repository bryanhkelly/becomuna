-- Search finds only records whose page the person may open. Fixtures roll back.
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


INSERT INTO entity_refs(id,organization_id,site_id,operation_id,kind) VALUES (pg_temp.k(105),pg_temp.k(2),NULL,NULL,'organization') ON CONFLICT DO NOTHING;
SELECT becomuna_auth.ensure_role_permission(r.id,p) FROM roles r, unnest(ARRAY['manage_organization','read_catalog','read_directory']) p WHERE r.code='organization_administrator';
SELECT becomuna_auth.ensure_role_permission(r.id,'manage_organization') FROM roles r WHERE r.code='site_leader';
CREATE FUNCTION pg_temp.act(n integer) RETURNS text LANGUAGE sql AS
  $$ SELECT set_config('becomuna.actor_person_id', pg_temp.k(n)::text, true); SELECT 'fixture-message-'||n $$;
-- What person n finds, as "kind:title" in order.
CREATE FUNCTION pg_temp.finds(n integer, org integer, q text) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(s.kind||':'||s.title, ', '), '') FROM (SELECT pg_temp.act(n) AS digest) a,
    LATERAL becomuna_auth.search_my_records(pg_temp.k(600+n), a.digest, pg_temp.k(org), q) s $$;
CREATE FUNCTION pg_temp.same(got text, want text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION '%: expected "%", got "%"', why, want, got; END IF; END $$;

-- An administrator finds the organization's people, classes, programs and sites.
SELECT pg_temp.same(pg_temp.finds(10,1,'north'),'class:North class, site:North hall','classes and sites');
SELECT pg_temp.same(pg_temp.finds(10,1,'message'),'program:Message program','programs');
SELECT pg_temp.same(pg_temp.finds(10,1,'minor'),'person:Minor Fixture, person:MinorHelper Fixture','people');
SELECT pg_temp.same(pg_temp.finds(10,1,'fix  MIN'),'person:Minor Fixture, person:MinorHelper Fixture','words in any order and case');
SELECT pg_temp.same(pg_temp.finds(10,1,'inor'),'','a word must begin a word of the name');
SELECT pg_temp.same(pg_temp.finds(10,1,'%%'),'','wildcards are text');
SELECT pg_temp.same(pg_temp.finds(10,1,'--'),'','punctuation alone finds nothing');
-- Work records need the organization the person is working in.
SELECT pg_temp.same(pg_temp.finds(10,2,'north'),'','another organization');
SELECT pg_temp.same(pg_temp.finds(10,NULL,'north'),'','no organization chosen');
SELECT pg_temp.same(pg_temp.finds(40,1,'north'),'','an outsider naming the organization');
SELECT pg_temp.same(pg_temp.finds(40,1,'minor'),'','an outsider and people');
-- A site leader finds their own site, not the other.
SELECT pg_temp.same(pg_temp.finds(11,1,'hall'),'site:North hall','own site only');
SELECT pg_temp.same(pg_temp.finds(15,1,'hall'),'site:South hall','the other leader');
-- A teacher finds the class they teach and its learners, with or without an organization.
SELECT pg_temp.same(pg_temp.finds(12,NULL,'north'),'class:North class','a class they teach');
SELECT pg_temp.same(pg_temp.finds(12,1,'south'),'contact:SouthLeader Fixture','a colleague, but not another class, its learner or a site');
SELECT pg_temp.same(pg_temp.finds(12,NULL,'adulta'),'contact:AdultA Fixture','a learner they teach');
-- A learner finds their class; not other classes, programs or sites.
SELECT pg_temp.same(pg_temp.finds(20,1,'north'),'class:North class','a class they learn in');
SELECT pg_temp.same(pg_temp.finds(20,1,'south'),'','a class they are not in');
SELECT pg_temp.same(pg_temp.finds(20,1,'message'),'','programs are for staff');
-- A guardian finds their child until the authority ends, and not the child's classmates.
SELECT pg_temp.same(pg_temp.finds(30,NULL,'minor'),'child:Minor Fixture','their child');
SELECT pg_temp.same(pg_temp.finds(30,1,'adulta'),'','a classmate of the child');
SELECT pg_temp.same(pg_temp.finds(31,NULL,'minor'),'','after the authority ended');
-- At most five of each kind.
INSERT INTO classes(id,deployment_id,title,state,delivery_mode) SELECT pg_temp.k(900+n),pg_temp.k(54),'Many '||n,'active','onsite' FROM generate_series(1,8) n;
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.search_my_records(pg_temp.k(610),pg_temp.act(10),pg_temp.k(1),'many')),'5','five of a kind');
SELECT pg_temp.same(pg_temp.finds(10,1,'many 7'),'class:Many 7','an exact name');

DO $$ BEGIN
  PERFORM pg_temp.act(10);
  BEGIN PERFORM * FROM becomuna_auth.search_my_records(pg_temp.k(610),'fixture-message-10',pg_temp.k(1),'n'); RAISE EXCEPTION 'allowed: one letter';
  EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN PERFORM * FROM becomuna_auth.search_my_records(pg_temp.k(611),'fixture-message-11',pg_temp.k(1),'north'); RAISE EXCEPTION 'allowed: another session';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF has_function_privilege('becomuna_app','becomuna_auth.search_name_matches(text,text[])','EXECUTE')
    OR NOT has_function_privilege('becomuna_app','becomuna_auth.search_my_records(uuid,text,uuid,text,integer)','EXECUTE')
  THEN RAISE EXCEPTION 'search grants are wrong'; END IF;
END $$;
ROLLBACK;
