-- Writing help: a text that names a learner, an applicant or their family is found
-- however it is written and never inside another word, a day has a limit, one draft
-- is made at a time, and nobody reads the table directly. Fixtures roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('f9300000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.same(got text, want text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION '%: expected "%", got "%"', why, want, got; END IF; END $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Writing college','active'),(pg_temp.k(2),'Another college','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(3),pg_temp.k(1),'Writing learning','school','active');
INSERT INTO persons(id,given_name,family_name,preferred_name,status) VALUES
  (pg_temp.k(10),'Wilhelmina','O''Quill','Billie','active'),(pg_temp.k(11),'Ana','Li',NULL,'active'),
  (pg_temp.k(12),'Gwendolyn','Parchment',NULL,'active'),(pg_temp.k(13),'Tess','Author',NULL,'active');
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(20),pg_temp.k(1),'Leadership','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(21),pg_temp.k(20),1,'Fixture','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(22),pg_temp.k(20),'Leadership','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(23),pg_temp.k(22),pg_temp.k(21),1,'{}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(24),pg_temp.k(3),pg_temp.k(23),'Run','active');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at) VALUES (pg_temp.k(30),pg_temp.k(24),'Leading together','active','self_paced',now()-interval '40 days');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) SELECT pg_temp.k(30+n),pg_temp.k(n),pg_temp.k(24),'active',now()-interval '20 days' FROM generate_series(10,11) n;
INSERT INTO person_relationships(id,person_id,related_person_id,kind,valid_from) VALUES (gen_random_uuid(),pg_temp.k(10),pg_temp.k(12),'parent',now()-interval '1 day');
INSERT INTO roles(id,code,name) VALUES (pg_temp.k(60),'writing_fixture','Teacher');
INSERT INTO permissions(id,code) VALUES (gen_random_uuid(),'write_gradebook') ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id) SELECT gen_random_uuid(),pg_temp.k(60),id FROM permissions WHERE code='write_gradebook';
INSERT INTO entity_refs(id,kind,operation_id) VALUES (pg_temp.k(61),'operation',pg_temp.k(3));
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES (gen_random_uuid(),pg_temp.k(13),pg_temp.k(60),pg_temp.k(61),now()-interval '1 day');
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES (gen_random_uuid(),pg_temp.k(30),pg_temp.k(13),'teacher',now()-interval '1 day');
INSERT INTO accounts(id,status) SELECT pg_temp.k(400+n),'active' FROM generate_series(10,13) n;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) SELECT pg_temp.k(500+n),pg_temp.k(400+n),pg_temp.k(n),'self',now()-interval '1 hour' FROM generate_series(10,13) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(600+n),pg_temp.k(400+n),'fixture-writing-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(500+n),now()-interval '1 minute',now(),'password' FROM generate_series(10,13) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(600+n),pg_temp.k(400+n),pg_temp.k(n),pg_temp.k(500+n),'self','self',now()-interval '1 minute' FROM generate_series(10,13) n;

-- Names are found with other punctuation, order and case, and only as whole words.
SELECT pg_temp.same(becomuna_auth.texts_naming_a_learner(pg_temp.k(1), ARRAY[
  'Welcome, wilhelmina o’quill!', E'O''Quill,\nWilhelmina', 'Ask BILLIE O''QUILL', 'and Gwendolyn Parchment (her mother)',
  'Diana Limited', 'Ana likes this', 'Tess Author teaches', '', NULL])::text, '{t,t,t,t,f,f,f,f,f}', 'who is named');
SELECT pg_temp.same(becomuna_auth.texts_naming_a_learner(pg_temp.k(2), ARRAY['Wilhelmina O''Quill'])::text, '{f}', 'another organization');

SELECT set_config('becomuna.workspace_organization_id', pg_temp.k(1)::text, true), set_config('becomuna.workspace_operation_id', pg_temp.k(3)::text, true);
CREATE FUNCTION pg_temp.ask(who integer, request integer, words text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('becomuna.actor_person_id', pg_temp.k(who)::text, true);
  RETURN becomuna_auth.reserve_writing_help(pg_temp.k(600+who),'fixture-writing-'||who,pg_temp.k(request),pg_temp.k(1),'lesson_plan',
    pg_temp.k(30),NULL,repeat('a',64),words)::text;
EXCEPTION WHEN insufficient_privilege OR serialization_failure OR unique_violation THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.settle(request integer) RETURNS void LANGUAGE sql AS
  $$ SELECT becomuna_auth.settle_writing_help(pg_temp.k(613),'fixture-writing-13',pg_temp.k(request),'failed','unavailable') $$;
SELECT pg_temp.same(pg_temp.ask(10,700,'Goals'),'writing help is not available','a learner');
SELECT pg_temp.same(pg_temp.ask(13,701,'Goals for Ana Li'),'false','a text that names a learner');
SELECT pg_temp.same((SELECT state||' '||failure FROM writing_help_requests WHERE id=pg_temp.k(701)),'failed names_a_person','how it is kept');
SELECT pg_temp.same(pg_temp.ask(13,702,'Goals'),'true','a first draft');
SELECT pg_temp.same(pg_temp.ask(13,702,'Goals'),'false','the same request again');
SELECT pg_temp.same(pg_temp.ask(13,703,'Goals'),'writing help is already working','a second at the same time');
SELECT pg_temp.same(becomuna_auth.claim_writing_help(pg_temp.k(613),'fixture-writing-13',pg_temp.k(702),'op-1',repeat('b',64),'gloo','m')::text,'true','sent once');
SELECT pg_temp.same(becomuna_auth.claim_writing_help(pg_temp.k(613),'fixture-writing-13',pg_temp.k(702),'op-1',repeat('b',64),'gloo','m')::text,'false','never twice');
-- A request left behind by a stopped server frees the person after five minutes and stays uncertain.
UPDATE writing_help_requests SET created_at=now()-interval '6 minutes' WHERE id=pg_temp.k(702);
SELECT pg_temp.same(pg_temp.ask(13,704,'Goals'),'true','after five minutes');
SELECT pg_temp.same((SELECT state FROM writing_help_requests WHERE id=pg_temp.k(702)),'uncertain','left behind');
SELECT pg_temp.settle(704);
-- Every request counts, whatever came of it, and yesterday's no longer do.
INSERT INTO writing_help_requests(id,organization_id,actor_id,kind,subject_id,input_digest,state,failure,settled_at)
  SELECT gen_random_uuid(),pg_temp.k(1),pg_temp.k(13),'lesson_plan',pg_temp.k(30),repeat('a',64),'failed','unavailable',now() FROM generate_series(1,36);
SELECT pg_temp.same(pg_temp.ask(13,705,'Goals'),'true','the fortieth');
SELECT pg_temp.settle(705);
SELECT pg_temp.same(pg_temp.ask(13,706,'Goals'),'writing help daily limit reached','the next');
UPDATE writing_help_requests SET created_at=now()-interval '25 hours' WHERE id=pg_temp.k(701);
SELECT pg_temp.same(pg_temp.ask(13,706,'Goals'),'true','a day later');

SET LOCAL ROLE becomuna_app;
DO $$ BEGIN PERFORM 1 FROM writing_help_requests; RAISE EXCEPTION 'the table is readable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
DO $$ BEGIN PERFORM becomuna_auth.texts_naming_a_learner(NULL, ARRAY['x']); RAISE EXCEPTION 'the name check is callable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE;
ROLLBACK;
