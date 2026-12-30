-- What a program asks its applicants: required answers come before a signature
-- or submission, any change removes the signature, and a reference reaches only
-- the staff who decide. Fixtures roll back.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('fc000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.act(n integer) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('becomuna.actor_person_id', pg_temp.k(10+n)::text, true) $$;
CREATE FUNCTION pg_temp.refused(p_sql text, p_message text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE observed text := 'nothing';
BEGIN
  BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN observed := SQLERRM; END;
  IF observed NOT LIKE '%' || p_message || '%' THEN RAISE EXCEPTION 'expected "%", got "%" from %', p_message, observed, p_sql; END IF;
END $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Bible college','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(3),pg_temp.k(1),'Degree program','school','active');
INSERT INTO entity_refs(id,organization_id,operation_id,kind) VALUES
  (pg_temp.k(101),pg_temp.k(1),NULL,'organization'),(pg_temp.k(103),NULL,pg_temp.k(3),'operation');
-- 10 staff, 11 adult applicant, 12 stranger, 13 applicant under 18.
INSERT INTO persons(id,given_name,family_name,status) VALUES (pg_temp.k(10),'Admissions','Officer','active'),
  (pg_temp.k(11),'Ada','Applicant','active'),(pg_temp.k(12),'Some','Stranger','active'),(pg_temp.k(13),'Young','Applicant','active');
INSERT INTO declared_birth_dates(person_id,birth_date) VALUES (pg_temp.k(11),'1990-01-01'),
  (pg_temp.k(13),(current_date-interval '16 years')::date);
INSERT INTO person_contacts(id,person_id,kind,value) VALUES (pg_temp.k(19),pg_temp.k(11),'email','Ada@example.test');
INSERT INTO roles(id,code,name) VALUES (pg_temp.k(40),'references_test_officer','Admissions officer');
INSERT INTO permissions(id,code) VALUES (pg_temp.k(42),'write_enrollment') ON CONFLICT (code) DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id) SELECT gen_random_uuid(),pg_temp.k(40),id FROM permissions WHERE code='write_enrollment';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES (pg_temp.k(44),pg_temp.k(10),pg_temp.k(40),pg_temp.k(103),now()-interval '1 hour');
INSERT INTO accounts(id,status) SELECT pg_temp.k(50+n),'active' FROM generate_series(0,3) n;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  SELECT pg_temp.k(60+n),pg_temp.k(50+n),pg_temp.k(10+n),'self',now()-interval '1 hour' FROM generate_series(0,3) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(70+n),pg_temp.k(50+n),'references-'||n,now()+interval '1 hour',pg_temp.k(10+n),pg_temp.k(60+n),now()-interval '1 minute',now(),'password' FROM generate_series(0,3) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT pg_temp.k(80+n),pg_temp.k(70+n),pg_temp.k(50+n),pg_temp.k(10+n),pg_temp.k(60+n),'self','self',now()-interval '1 minute' FROM generate_series(0,3) n;
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(110),pg_temp.k(1),'Theology','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(111),pg_temp.k(110),1,'Theology','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(112),pg_temp.k(110),'Theology','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(113),pg_temp.k(112),pg_temp.k(111),1,'{}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(114),pg_temp.k(3),pg_temp.k(113),'Theology','active');
INSERT INTO applications(id,deployment_id,person_id,state) VALUES (pg_temp.k(120),pg_temp.k(114),pg_temp.k(11),'draft'),
  (pg_temp.k(121),pg_temp.k(114),pg_temp.k(13),'draft');
SELECT set_config('becomuna.workspace_organization_id',pg_temp.k(1)::text,true),
  set_config('becomuna.workspace_operation_ids',pg_temp.k(3)::text,true),
  set_config('becomuna.workspace_organization_wide','false',true) \gset scope_
-- Saves the applicant's own details with the answers given, signed or not.
CREATE FUNCTION pg_temp.save(p_expected integer, p_answers jsonb, p_signed text) RETURNS timestamptz LANGUAGE sql AS $$
  SELECT s.signed_at FROM becomuna_auth.save_application_with_answers(pg_temp.k(71),'references-1',pg_temp.k(120),p_expected,
    NULL,NULL,'1 Beale Street','555 0100','Kin','555 0101',NULL,p_signed,'True and complete.',p_answers) s $$;
CREATE FUNCTION pg_temp.ask(n integer, p_reference integer, p_email text) RETURNS uuid LANGUAGE sql AS $$
  SELECT becomuna_auth.request_application_reference(pg_temp.k(70+n),'references-'||n,
    pg_temp.k(CASE n WHEN 3 THEN 121 ELSE 120 END),pg_temp.k(p_reference),'Pastor Lee',p_email,'pastor') $$;
CREATE TEMP TABLE link(token uuid) ON COMMIT DROP;
GRANT SELECT ON link TO becomuna_app;
SET LOCAL ROLE becomuna_app;

DO $questions$
DECLARE
  list jsonb := '[{"prompt":"What is your testimony?","kind":"long","required":true},{"prompt":"Degree sought","kind":"choice","required":true,"options":["Associate","Bachelor"]},{"prompt":"Home church","kind":"short","required":false}]';
  set_list text; ids uuid[]; given jsonb; bad jsonb;
BEGIN
  set_list := format('SELECT becomuna_auth.set_admission_requirements(%L,''references-0'',%L,%%s,%%L,2,''Tell us about their character.'')',pg_temp.k(70),pg_temp.k(114));
  PERFORM pg_temp.act(1);
  PERFORM pg_temp.refused(format('SELECT becomuna_auth.set_admission_requirements(%L,''references-1'',%L,0,''[]'',1,NULL)',pg_temp.k(71),pg_temp.k(114)),'not authorized');
  IF EXISTS (SELECT 1 FROM becomuna_auth.admission_requirements_readback(pg_temp.k(114))) THEN RAISE EXCEPTION 'an applicant read the settings'; END IF;
  PERFORM pg_temp.act(0);
  FOR bad IN SELECT * FROM (VALUES ('[{"prompt":" ","kind":"short","required":true}]'::jsonb),('[{"prompt":"A","kind":"essay","required":true}]'),
    ('[{"prompt":"A","kind":"choice","required":true,"options":["One"]}]'),('[{"prompt":"A","kind":"short","required":true,"options":["One","Two"]}]'),
    ('[{"prompt":"A","kind":"short"}]'),('[{"prompt":"A","kind":"short","required":true},{"prompt":"a","kind":"long","required":true}]'),('{}')) v(x) LOOP
    PERFORM pg_temp.refused(format(set_list,0,bad),'admission questions are not valid');
  END LOOP;
  EXECUTE format(set_list,0,list); EXECUTE format(set_list,0,list);
  IF (SELECT revision FROM becomuna_auth.admission_requirements_readback(pg_temp.k(114))) <> 1 THEN RAISE EXCEPTION 'a repeated save changed the list'; END IF;

  PERFORM pg_temp.act(1);
  SELECT array_agg(question_id ORDER BY n) INTO ids FROM becomuna_auth.application_questions(pg_temp.k(120)) WITH ORDINALITY q(question_id,prompt,kind,options,required,answer,asked,n);
  IF cardinality(ids) <> 3 THEN RAISE EXCEPTION 'the applicant sees % questions', cardinality(ids); END IF;
  given := jsonb_build_array(jsonb_build_object('questionId',ids[1],'answer','I believed at nine.'),jsonb_build_object('questionId',ids[2],'answer','Bachelor'));
  PERFORM pg_temp.refused(format('SELECT pg_temp.save(0,%L,''Ada'')','[]'),'required application questions');
  PERFORM pg_temp.refused(format('SELECT pg_temp.save(0,%L,NULL)',jsonb_build_array(jsonb_build_object('questionId',ids[2],'answer','Doctorate'))),'application answer is not valid');
  IF pg_temp.save(0,given,'Ada') IS NULL OR pg_temp.save(0,given,'Ada') IS NULL THEN RAISE EXCEPTION 'a signed save did not replay'; END IF;
  -- Only an answer changes: the old signature does not cover it.
  PERFORM pg_temp.refused(format('SELECT pg_temp.save(0,%L,''Ada'')',jsonb_set(given,'{1,answer}','"Associate"')),'revision conflict');
  IF pg_temp.save(1,jsonb_set(given,'{1,answer}','"Associate"'),NULL) IS NOT NULL THEN RAISE EXCEPTION 'a changed answer kept the signature'; END IF;
  IF pg_temp.save(2,given,'Ada') IS NULL THEN RAISE EXCEPTION 'the application was not signed again'; END IF;

  -- A reworded question is asked anew; the earlier answer stays, marked.
  PERFORM pg_temp.act(0);
  EXECUTE format(set_list,1,jsonb_set(list,'{0,prompt}','"Tell us your testimony."'));
  IF (SELECT count(*) FILTER (WHERE asked AND answer IS NULL AND required) || '/' || count(*) FILTER (WHERE NOT asked)
      FROM becomuna_auth.application_questions(pg_temp.k(120))) <> '1/1' THEN RAISE EXCEPTION 'the reworded question was not asked'; END IF;
  PERFORM pg_temp.act(1);
  PERFORM pg_temp.refused(format('SELECT pg_temp.save(3,%L,''Ada'')',given),'revision conflict');
  PERFORM pg_temp.act(2);
  IF EXISTS (SELECT 1 FROM becomuna_auth.application_questions(pg_temp.k(120)))
    OR EXISTS (SELECT 1 FROM becomuna_auth.application_references_readback(pg_temp.k(120))) THEN RAISE EXCEPTION 'a stranger read the application'; END IF;
  PERFORM pg_temp.refused('SELECT pg_temp.ask(2,130,''lee@church.test'')','access denied');
END $questions$;
RESET ROLE;
SELECT pg_temp.refused(format('UPDATE applications SET state=''submitted'', submitted_at=now() WHERE id=%L',pg_temp.k(120)),'required application questions') \gset x_
SET LOCAL ROLE becomuna_app;
DO $answered$
DECLARE given jsonb;
BEGIN
  PERFORM pg_temp.act(1);
  SELECT jsonb_agg(jsonb_build_object('questionId',question_id,'answer',COALESCE(answer,'I believed at nine.'))) INTO given
  FROM becomuna_auth.application_questions(pg_temp.k(120)) WHERE asked AND required;
  IF pg_temp.save(3,given,'Ada') IS NULL THEN RAISE EXCEPTION 'the new question was not answered'; END IF;

  -- References: never oneself, never the same person twice, and not a minor alone.
  PERFORM pg_temp.refused('SELECT pg_temp.ask(1,130,''ada@example.test'')','reference email is the applicant');
  PERFORM pg_temp.refused('SELECT pg_temp.ask(1,130,''not an address'')','reference details are not valid');
  PERFORM pg_temp.ask(1,130,'Lee@church.test'); PERFORM pg_temp.ask(1,130,'lee@church.test');
  PERFORM pg_temp.refused('SELECT pg_temp.ask(1,131,''lee@church.test'')','already asked');
  PERFORM pg_temp.refused('SELECT pg_temp.ask(1,130,''other@church.test'')','payload conflict');
  PERFORM pg_temp.ask(1,132,'wrong@church.test');
  PERFORM becomuna_auth.withdraw_application_reference(pg_temp.k(71),'references-1',pg_temp.k(120),pg_temp.k(132));
  PERFORM pg_temp.refused(format('SELECT becomuna_auth.remind_application_reference(%L,''references-1'',%L,%L)',pg_temp.k(71),pg_temp.k(120),pg_temp.k(130)),'reminder cannot be sent now');
  PERFORM pg_temp.act(3);
  PERFORM pg_temp.refused('SELECT pg_temp.ask(3,133,''lee@church.test'')','adult applicant');
  PERFORM pg_temp.act(1);
  IF (SELECT status||open_count FROM becomuna_auth.application_checklist(pg_temp.k(120)) WHERE item='references') <> 'todo2' THEN
    RAISE EXCEPTION 'the checklist does not count references'; END IF;
END $answered$;
RESET ROLE;
UPDATE applications SET state='submitted', submitted_at=clock_timestamp() WHERE id=pg_temp.k(120);
INSERT INTO link SELECT access_token FROM application_references WHERE id=pg_temp.k(130);
DO $sent$ BEGIN
  IF (SELECT string_agg(state,',' ORDER BY reference_id) FROM calendar_guest_deliveries WHERE reference_id IN (pg_temp.k(130),pg_temp.k(132))) <> 'queued,suppressed' THEN
    RAISE EXCEPTION 'a withdrawn request is still sent'; END IF;
  -- The email went out four days ago, so one reminder is allowed.
  UPDATE calendar_guest_deliveries SET state='delivered', created_at=now()-interval '4 days' WHERE reference_id=pg_temp.k(130);
END $sent$;
SET LOCAL ROLE becomuna_app;
DO $references$
DECLARE t uuid := (SELECT token FROM link); got record;
BEGIN
  PERFORM becomuna_auth.remind_application_reference(pg_temp.k(71),'references-1',pg_temp.k(120),pg_temp.k(130));
  PERFORM pg_temp.refused(format('SELECT becomuna_auth.remind_application_reference(%L,''references-1'',%L,%L)',pg_temp.k(71),pg_temp.k(120),pg_temp.k(130)),'reminder cannot be sent now');
  -- The person asked has no session at all.
  PERFORM set_config('becomuna.actor_person_id','',true);
  SELECT * INTO got FROM becomuna_auth.application_reference_request(t);
  IF got.applicant_name <> 'Ada Applicant' OR got.guidance <> 'Tell us about their character.' OR NOT got.can_respond THEN RAISE EXCEPTION 'the link shows %', got; END IF;
  IF becomuna_auth.answer_application_reference(gen_random_uuid(),true,NULL,NULL,NULL,NULL,NULL) THEN RAISE EXCEPTION 'an unknown link answered'; END IF;
  PERFORM pg_temp.refused(format('SELECT becomuna_auth.answer_application_reference(%L,false,''Lee'',''Pastor'',''9 years'',''maybe'',''Kind.'')',t),'not complete');
  IF NOT becomuna_auth.answer_application_reference(t,false,'Lee','Pastor','9 years','with_reservations','Kind, and often late.')
    OR NOT becomuna_auth.answer_application_reference(t,false,'Lee','Pastor','9 years','with_reservations','Kind, and often late.') THEN RAISE EXCEPTION 'the answer did not replay'; END IF;
  PERFORM pg_temp.refused(format('SELECT becomuna_auth.answer_application_reference(%L,false,''Lee'',''Pastor'',''9 years'',''strongly'',''Kind.'')',t),'reference is closed');
  PERFORM pg_temp.refused(format('SELECT becomuna_auth.answer_application_reference(%L,true,NULL,NULL,NULL,NULL,NULL)',t),'reference is closed');

  -- The applicant learns that it arrived, not what it says.
  PERFORM pg_temp.act(1);
  SELECT * INTO got FROM becomuna_auth.application_references_readback(pg_temp.k(120));
  IF got.state <> 'received' OR num_nonnulls(got.respondent_name,got.respondent_role,got.known_for,got.recommendation,got.statement) <> 0 THEN
    RAISE EXCEPTION 'the applicant read the reference: %', got; END IF;
  PERFORM pg_temp.refused(format('SELECT becomuna_auth.withdraw_application_reference(%L,''references-1'',%L,%L)',pg_temp.k(71),pg_temp.k(120),pg_temp.k(130)),'already answered');
  PERFORM pg_temp.act(0);
  SELECT * INTO got FROM becomuna_auth.application_references_readback(pg_temp.k(120));
  IF got.statement IS DISTINCT FROM 'Kind, and often late.' THEN RAISE EXCEPTION 'staff cannot read the reference'; END IF;
END $references$;
RESET ROLE;
-- Staff who represent the applicant do not read it either.
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,verified_by,scope,valid_from) VALUES (pg_temp.k(140),pg_temp.k(10),pg_temp.k(11),pg_temp.k(12),'{"enrollment":true}',now()-interval '1 hour');
SET LOCAL ROLE becomuna_app;
DO $conflict$ BEGIN
  PERFORM pg_temp.act(0);
  IF (SELECT statement FROM becomuna_auth.application_references_readback(pg_temp.k(120))) IS NOT NULL THEN
    RAISE EXCEPTION 'staff read the reference of someone they represent'; END IF;
  -- The settings and answers are reached only through these functions.
  PERFORM pg_temp.refused('SELECT 1 FROM public.application_references','permission denied');
  PERFORM pg_temp.refused('SELECT becomuna_auth.require_application_answers(NULL,NULL)','permission denied');
END $conflict$;
RESET ROLE;
\echo 'admission questions and references acceptance passed'
ROLLBACK;
