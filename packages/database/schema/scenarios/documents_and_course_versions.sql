-- Files in a private conversation follow the ages known now, and the next version of a course starts from the newest published one written by hand. Fixtures roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('fb000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Files school','active'), (pg_temp.k(2),'Other school','active');
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
  (pg_temp.k(3),'North hall','physical','UTC','active',pg_temp.k(1)), (pg_temp.k(7),'South hall','physical','UTC','active',pg_temp.k(1));
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(4),pg_temp.k(1),'Files operation','school','active');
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
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(50),pg_temp.k(1),'Files program','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(51),pg_temp.k(50),1,'Fixture','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(52),pg_temp.k(50),'Files offering','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(53),pg_temp.k(52),pg_temp.k(51),1,'{}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(54),pg_temp.k(4),pg_temp.k(53),'North','active'), (pg_temp.k(55),pg_temp.k(4),pg_temp.k(53),'South','active');
INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES (gen_random_uuid(),pg_temp.k(54),pg_temp.k(3)), (gen_random_uuid(),pg_temp.k(55),pg_temp.k(7));
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES (pg_temp.k(56),pg_temp.k(54),'North class','active','onsite',20), (pg_temp.k(57),pg_temp.k(55),'South class','active','onsite',20);
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES (gen_random_uuid(),pg_temp.k(56),pg_temp.k(12),'teacher',now()-interval '1 day');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) SELECT pg_temp.k(200+n), pg_temp.k(n), pg_temp.k(CASE n WHEN 24 THEN 55 ELSE 54 END), 'active', now()-interval '1 day' FROM generate_series(20,25) n;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
  SELECT pg_temp.k(300+n), pg_temp.k(CASE n WHEN 24 THEN 57 ELSE 56 END), pg_temp.k(200+n), pg_temp.k(n), 'active','noncredit',now()-interval '1 day', pg_temp.k(CASE n WHEN 24 THEN 55 ELSE 54 END), pg_temp.k(4) FROM generate_series(20,25) n;
INSERT INTO accounts(id,status) SELECT pg_temp.k(400+n),'active' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) SELECT pg_temp.k(500+n),pg_temp.k(400+n),pg_temp.k(n),'self',now()-interval '1 hour' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(600+n),pg_temp.k(400+n),'fixture-files-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(500+n),now()-interval '1 minute',now(),'password' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(600+n),pg_temp.k(400+n),pg_temp.k(n),pg_temp.k(500+n),'self','self',now()-interval '1 minute' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));

CREATE FUNCTION pg_temp.same(got text, want text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION '%: expected "%", got "%"', why, want, got; END IF; END $$;
CREATE FUNCTION pg_temp.act(n integer) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('becomuna.actor_person_id', pg_temp.k(n)::text, true) $$;
CREATE FUNCTION pg_temp.begin_thread(p_from integer, p_to integer, p_thread integer) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN becomuna_auth.start_private_thread(pg_temp.k(600+p_from),'fixture-files-'||p_from,pg_temp.k(1),pg_temp.k(p_to),
    pg_temp.k(p_thread),pg_temp.k(p_thread+1),pg_temp.k(p_thread+2),pg_temp.k(p_thread+3),pg_temp.k(p_thread+4),'Hello','First message');
END $$;
CREATE FUNCTION pg_temp.allowed(n integer, p_thread uuid) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.act(n); SELECT becomuna_auth.message_files_allowed(pg_temp.k(600+n),'fixture-files-'||n,p_thread)::text $$;
CREATE FUNCTION pg_temp.files(n integer, p_thread uuid) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.act(n);
  SELECT coalesce(string_agg(f.file_name, ', '),'none') FROM becomuna_auth.list_message_files(pg_temp.k(600+n),'fixture-files-'||n,p_thread,50) f $$;
CREATE FUNCTION pg_temp.opens(n integer, p_thread uuid, p_upload uuid) RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.act(n);
  SELECT coalesce(string_agg(f.file_name, ', '),'none') FROM becomuna_auth.read_message_file(pg_temp.k(600+n),'fixture-files-'||n,p_thread,p_upload) f $$;

-- Staff and a recorded adult; someone of unknown age, or a child, never.
CREATE TEMP TABLE threads AS SELECT n, pg_temp.begin_thread(12, n, 1000+10*n) AS id FROM unnest(ARRAY[20,22,23]) n;
CREATE FUNCTION pg_temp.thread(p integer) RETURNS uuid LANGUAGE sql AS $$ SELECT t.id FROM threads t WHERE t.n = p $$;
SELECT pg_temp.same(pg_temp.allowed(12,pg_temp.thread(20)),'true','a teacher and an adult learner');
SELECT pg_temp.same(pg_temp.allowed(12,pg_temp.thread(22)),'false','a child');
SELECT pg_temp.same(pg_temp.allowed(12,pg_temp.thread(23)),'false','an unknown age');

SELECT pg_temp.act(12);
SELECT becomuna_auth.reserve_message_file(pg_temp.k(612),'fixture-files-12',pg_temp.thread(20),pg_temp.k(700),'list.pdf','application/pdf',10,repeat('a',64));
SELECT pg_temp.same(pg_temp.opens(20,pg_temp.thread(20),pg_temp.k(700)),'none','not sent yet');
SELECT pg_temp.act(12);
SELECT becomuna_auth.finish_message_file(pg_temp.k(612),'fixture-files-12',pg_temp.thread(20),pg_temp.k(700),'scanner','receipt',repeat('a',64));
SELECT becomuna_auth.post_message_with_files(pg_temp.k(612),'fixture-files-12',pg_temp.thread(20),pg_temp.k(701),pg_temp.k(702),'Here',NULL,ARRAY[pg_temp.k(700)]);
SELECT pg_temp.same(pg_temp.files(20,pg_temp.thread(20)),'list.pdf','sent');
SELECT pg_temp.same(pg_temp.opens(20,pg_temp.thread(20),pg_temp.k(700)),'list.pdf','and opened');
-- Taken out of view with its message.
UPDATE communication_messages SET hidden_at=now(), hidden_by=pg_temp.k(10), hidden_reason='Fixture' WHERE id=pg_temp.k(701);
SELECT pg_temp.same(pg_temp.files(20,pg_temp.thread(20)),'none','a hidden message hides its file');
SELECT pg_temp.same(pg_temp.opens(20,pg_temp.thread(20),pg_temp.k(700)),'none','which does not open');
UPDATE communication_messages SET hidden_at=NULL, hidden_by=NULL, hidden_reason=NULL WHERE id=pg_temp.k(701);
-- A corrected birth date closes the files at once.
UPDATE person_operation_profiles SET birth_date=(now()-interval '15 years')::date WHERE person_id=pg_temp.k(20);
SELECT pg_temp.same(pg_temp.allowed(12,pg_temp.thread(20)),'false','a child after all');
SELECT pg_temp.same(pg_temp.opens(20,pg_temp.thread(20),pg_temp.k(700)),'none','the file stays shut');

-- Course n is 800+n, its version 1 is 810+n.
INSERT INTO courses(id,publisher_id,title,code) SELECT pg_temp.k(800+n),pg_temp.k(1),'Course '||n,CASE WHEN n<>2 THEN 'FILES-'||n END FROM generate_series(1,3) n;
INSERT INTO course_versions(id,course_id,revision,title,state,published_at) SELECT pg_temp.k(810+n),pg_temp.k(800+n),1,'Course '||n,'published',now() FROM generate_series(1,3) n;
SELECT pg_temp.same(becomuna_auth.course_revision_block(pg_temp.k(811)),NULL,'ready for its next version');
SELECT pg_temp.same(becomuna_auth.course_revision_block(pg_temp.k(812)),'this course has no code','without a code');
INSERT INTO course_versions(id,course_id,revision,title,state) VALUES (pg_temp.k(820),pg_temp.k(803),2,'Course 3','draft');
SELECT pg_temp.same(becomuna_auth.course_revision_block(pg_temp.k(813)),'this course already has a draft','one draft at a time');
UPDATE course_versions SET state='published', published_at=now() WHERE id=pg_temp.k(820);
SELECT pg_temp.same(becomuna_auth.course_revision_block(pg_temp.k(813)),'this course has a later version','only from the newest');
SELECT pg_temp.same(becomuna_auth.course_revision_block(pg_temp.k(820)),NULL,'which can');

-- The application role reads the table through its functions only.
SELECT pg_temp.same((has_table_privilege('becomuna_app','communication_message_files','SELECT') OR has_table_privilege('becomuna_app','communication_message_files','INSERT'))::text,'false','no direct access');
SELECT pg_temp.same((SELECT string_agg(f, ', ') FROM unnest(ARRAY['becomuna_auth.thread_takes_files(uuid)','becomuna_auth.staff_may_read_award(uuid)','becomuna_auth.course_revision_block(uuid)',
  'becomuna_auth.office_document_rows(text,uuid,uuid,uuid)']) f WHERE has_function_privilege('becomuna_app',f,'EXECUTE')),NULL,'helpers stay private');
ROLLBACK;
