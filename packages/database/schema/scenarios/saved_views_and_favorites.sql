-- Saved views and favorites are private, and neither opens anything. Fixtures roll back.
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
  (pg_temp.k(60),pg_temp.k(30),pg_temp.k(22),'{"purchase":true,"enrollment":true,"credentials":true}',pg_temp.k(10),now()-interval '1 day',NULL),
  (pg_temp.k(61),pg_temp.k(31),pg_temp.k(22),'{"purchase":true,"enrollment":true,"credentials":true}',pg_temp.k(10),now()-interval '1 day',now()-interval '1 hour');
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
  SELECT pg_temp.k(600+n),pg_temp.k(400+n),'fixture-saved-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(500+n),now()-interval '1 minute',now(),'password' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(600+n),pg_temp.k(400+n),pg_temp.k(n),pg_temp.k(500+n),'self','self',now()-interval '1 minute' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));


INSERT INTO entity_refs(id,organization_id,site_id,operation_id,kind) VALUES (pg_temp.k(105),pg_temp.k(2),NULL,NULL,'organization') ON CONFLICT DO NOTHING;
SELECT becomuna_auth.ensure_role_permission(r.id,p) FROM roles r, unnest(ARRAY['manage_organization','read_catalog','read_directory']) p WHERE r.code='organization_administrator';
SELECT becomuna_auth.ensure_role_permission(r.id,'manage_organization') FROM roles r WHERE r.code='site_leader';
CREATE FUNCTION pg_temp.act(n integer) RETURNS text LANGUAGE sql AS
  $$ SELECT set_config('becomuna.actor_person_id', pg_temp.k(n)::text, true); SELECT 'fixture-saved-'||n $$;

CREATE FUNCTION pg_temp.same(got text, want text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION '%: expected "%", got "%"', why, want, got; END IF; END $$;
CREATE FUNCTION pg_temp.star(n integer, org integer, kind text, record integer, wanted boolean) RETURNS text LANGUAGE plpgsql AS $$
DECLARE d text := pg_temp.act(n); done boolean; BEGIN
  done := becomuna_auth.set_record_favorite(pg_temp.k(600+n),d,pg_temp.k(org),kind,pg_temp.k(record),wanted); RETURN done::text;
EXCEPTION WHEN insufficient_privilege THEN RETURN 'refused'; WHEN check_violation THEN RETURN 'not valid'; END $$;
-- What person n sees among their favorites, as "kind:title" by name.
CREATE FUNCTION pg_temp.stars(n integer, org integer) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(f.kind||':'||f.title, ', ' ORDER BY f.kind, f.title), '') FROM (SELECT pg_temp.act(n) AS digest) a,
    LATERAL becomuna_auth.my_record_favorites(pg_temp.k(600+n), a.digest, pg_temp.k(org)) f $$;
CREATE FUNCTION pg_temp.names(n integer, org integer, kinds text[], records integer[]) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(f.kind||':'||f.title||':'||f.favorite, ', '), '') FROM (SELECT pg_temp.act(n) AS digest) a,
    LATERAL becomuna_auth.my_record_names(pg_temp.k(600+n), a.digest, pg_temp.k(org), kinds, ARRAY(SELECT pg_temp.k(r) FROM unnest(records) WITH ORDINALITY u(r,o) ORDER BY o)) f $$;
CREATE FUNCTION pg_temp.keep(n integer, org integer, id integer, list text, name text, filters jsonb) RETURNS text LANGUAGE plpgsql AS $$
DECLARE d text := pg_temp.act(n); saved text; BEGIN
  SELECT v.list_code||':'||v.name||':'||v.filters INTO saved FROM becomuna_auth.save_my_view(pg_temp.k(600+n),d,pg_temp.k(org),pg_temp.k(id),list,name,filters) v; RETURN saved;
EXCEPTION WHEN insufficient_privilege THEN RETURN 'refused'; WHEN unique_violation THEN RETURN 'taken'; WHEN check_violation THEN RETURN 'not valid'; END $$;
CREATE FUNCTION pg_temp.views(n integer, org integer) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(v.list_code||':'||v.name, ', ' ORDER BY v.list_code, v.name), '') FROM (SELECT pg_temp.act(n) AS digest) a,
    LATERAL becomuna_auth.my_saved_views(pg_temp.k(600+n), a.digest, pg_temp.k(org)) v $$;

-- Favorites: every kind an administrator may open, by its live name.
SELECT pg_temp.same(pg_temp.star(10,1,kind,record,true),'true','an administrator marks a '||kind)
  FROM (VALUES ('class',56),('deployment',54),('program',50),('organization',1),('person',20)) v(kind,record);
SELECT pg_temp.same(pg_temp.star(10,1,'class',56,true),'true','marking twice');
SELECT pg_temp.same(pg_temp.stars(10,1),'class:North class, deployment:North, organization:Message school, person:AdultA Fixture, program:Message program','every kind');
-- People stay in the favorites the People page keeps.
SELECT pg_temp.same((SELECT count(*)::text FROM person_favorites WHERE owner_person_id=pg_temp.k(10)),'1','a person is a person favorite');
SELECT pg_temp.same((SELECT count(*)::text FROM record_favorites WHERE owner_person_id=pg_temp.k(10)),'4','others are kept once each');
-- A name changed since is the name shown.
UPDATE classes SET title='Renamed class' WHERE id=pg_temp.k(56);
SELECT pg_temp.same(pg_temp.names(10,1,ARRAY['program','class','class'],ARRAY[50,56,57]),'program:Message program:true, class:Renamed class:true, class:South class:false','names in the order asked');
-- They belong to one person in one organization.
SELECT pg_temp.same(pg_temp.stars(11,1),'','another person');
SELECT pg_temp.same(pg_temp.stars(10,2),'','another organization');
SELECT pg_temp.same(pg_temp.stars(10,NULL),'','no organization');
-- What cannot be opened cannot be marked, named or told apart from nothing.
SELECT pg_temp.same(pg_temp.star(n,org,kind,record,true),'refused',why) FROM (VALUES
  (40,1,'class',56,'an outsider and a class'), (40,1,'program',50,'an outsider and a program'), (40,1,'organization',1,'an outsider and an organization'),
  (40,1,'deployment',54,'an outsider and a program run'), (40,1,'person',20,'an outsider and a person'), (24,NULL,'class',56,'a learner in another class'),
  (20,1,'program',50,'a learner and a program'), (20,1,'person',21,'a learner and a person'), (10,1,'class',999,'a class that is not there'),
  (10,1,'event',999,'an event that is not there'), (10,1,'invoice',56,'a kind without a page')) v(n,org,kind,record,why);
SELECT pg_temp.same(pg_temp.names(40,1,ARRAY['class','program','organization','deployment','person','event'],ARRAY[56,50,1,54,20,72]),'','an outsider names nothing');
SELECT pg_temp.same(pg_temp.names(20,NULL,ARRAY['class','class'],ARRAY[56,57]),'class:Renamed class:false','a learner names only their class');
-- A favorite is left out as soon as it can no longer be opened, and can still be given up.
SELECT pg_temp.same(pg_temp.star(12,NULL,'class',56,true),'true','a teacher marks their class');
UPDATE class_staff_assignments SET valid_to=now() WHERE class_id=pg_temp.k(56);
UPDATE role_assignments SET revoked_at=now() WHERE person_id=pg_temp.k(10);
SELECT pg_temp.same(pg_temp.stars(12,NULL),'','after the teaching ended');
SELECT pg_temp.same(pg_temp.stars(10,1),'','after the role ended');
SELECT pg_temp.same(pg_temp.star(12,NULL,'class',56,false),'false','giving up one that is closed');
SELECT pg_temp.same((SELECT count(*)::text FROM record_favorites WHERE owner_person_id=pg_temp.k(12)),'0','it is gone');
SELECT pg_temp.same(pg_temp.star(10,1,'person',20,false),'false','giving up a person who is closed');
SELECT pg_temp.same((SELECT count(*)::text FROM person_favorites WHERE owner_person_id=pg_temp.k(10)),'0','that person is gone too');
UPDATE role_assignments SET revoked_at=NULL WHERE person_id=pg_temp.k(10);
SELECT pg_temp.same(pg_temp.star(10,1,'program',50,false),'false','giving one up');
SELECT pg_temp.same(pg_temp.names(10,1,ARRAY['program'],ARRAY[50]),'program:Message program:false','no longer a favorite');

-- Saved views.
SELECT pg_temp.same(pg_temp.keep(10,1,2001,'people','  Teachers ','{"roleCode":"teacher"}'),'people:Teachers:{"roleCode": "teacher"}','saving');
SELECT pg_temp.same(pg_temp.keep(10,1,2001,'people','Our teachers','{"roleCode":"teacher"}'),'people:Our teachers:{"roleCode": "teacher"}','renaming');
SELECT pg_temp.same(pg_temp.keep(10,1,2002,'people','our TEACHERS','{"state":"active"}'),'taken','one name for one view');
SELECT pg_temp.same(pg_temp.keep(10,1,2002,'classes','Our teachers','{"view":"state_active"}'),'classes:Our teachers:{"view": "state_active"}','the same name on another list');
SELECT pg_temp.same(pg_temp.keep(10,NULL,2003,'classes','Mine','{"view":"state_active"}'),'classes:Mine:{"view": "state_active"}','their own space');
SELECT pg_temp.same(pg_temp.views(10,1),'classes:Our teachers, people:Our teachers','kept in the organization');
SELECT pg_temp.same(pg_temp.views(10,NULL),'classes:Mine','kept in their own space');
SELECT pg_temp.same(pg_temp.views(11,1),'','private to one person');
SELECT pg_temp.same(pg_temp.keep(11,1,2001,'people','Taken','{"state":"active"}'),'refused','another person''s view');
SELECT pg_temp.same(pg_temp.keep(10,1,2001,'classes','Moved','{"view":"state_active"}'),'refused','a view stays on its list');
SELECT pg_temp.same(pg_temp.keep(10,2,2001,'people','Moved','{"state":"active"}'),'refused','a view stays in its organization');
SELECT pg_temp.same(pg_temp.keep(10,1,2004,list,name,filters::jsonb),'not valid',why) FROM (VALUES
  ('payroll','A','{"state":"active"}','a list without views'), ('people',' ','{"state":"active"}','no name'),
  ('people',repeat('a',61),'{"state":"active"}','a long name'), ('people','A','{}','no filters'), ('people','A','["a"]','not filters'),
  ('people','A','{"name":"Ada Lovelace"}','typed words'), ('people','A','{"state":{"a":"b"}}','a nested filter')) v(list,name,filters,why);
SELECT pg_temp.same(becomuna_auth.delete_my_view(pg_temp.k(611),pg_temp.act(11),pg_temp.k(2001))::text,'false','another person removes nothing');
SELECT pg_temp.same(becomuna_auth.delete_my_view(pg_temp.k(610),pg_temp.act(10),pg_temp.k(2001))::text,'true','removing');
SELECT pg_temp.same(becomuna_auth.delete_my_view(pg_temp.k(610),pg_temp.act(10),pg_temp.k(2001))::text,'false','removing again');
SELECT pg_temp.same(pg_temp.views(10,1),'classes:Our teachers','the other view stays');
-- Limits.
INSERT INTO saved_views(id,owner_person_id,organization_id,list_code,name,filters) SELECT gen_random_uuid(),pg_temp.k(10),pg_temp.k(1),'work','View '||n,'{"type":"a"}' FROM generate_series(1,99) n;
SELECT pg_temp.same(pg_temp.keep(10,1,2005,'work','One more','{"type":"a"}'),'not valid','a hundred views');
INSERT INTO record_favorites(owner_person_id,organization_id,record_kind,record_id) SELECT pg_temp.k(10),pg_temp.k(1),'class',gen_random_uuid() FROM generate_series(1,197) n;
SELECT pg_temp.same(pg_temp.star(10,1,'class',57,true),'not valid','two hundred favorites');

DO $$ DECLARE f text; BEGIN
  PERFORM pg_temp.act(10);
  BEGIN PERFORM * FROM becomuna_auth.my_saved_views(pg_temp.k(611),'fixture-saved-11',pg_temp.k(1)); RAISE EXCEPTION 'allowed: another session';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  FOREACH f IN ARRAY ARRAY['my_record_names(uuid,text,uuid,text[],uuid[])','my_record_favorites(uuid,text,uuid)','set_record_favorite(uuid,text,uuid,text,uuid,boolean)',
    'my_saved_views(uuid,text,uuid)','save_my_view(uuid,text,uuid,uuid,text,text,jsonb)','delete_my_view(uuid,text,uuid)'] LOOP
    IF NOT has_function_privilege('becomuna_app','becomuna_auth.'||f,'EXECUTE') THEN RAISE EXCEPTION 'not granted: %', f; END IF;
  END LOOP;
  IF has_function_privilege('becomuna_app','becomuna_auth.openable_record_name(uuid,text,uuid,text,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.is_record_favorite(uuid,uuid,text,uuid)','EXECUTE')
    OR has_table_privilege('becomuna_app','saved_views','SELECT,INSERT,UPDATE,DELETE')
    OR has_table_privilege('becomuna_app','record_favorites','SELECT,INSERT,UPDATE,DELETE')
  THEN RAISE EXCEPTION 'a private table or helper is open'; END IF;
END $$;
ROLLBACK;
