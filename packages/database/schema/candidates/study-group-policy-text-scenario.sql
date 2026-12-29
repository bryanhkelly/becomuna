-- A guardian reads the exact policy they agree to, and keeps its history.
-- Rehearses the unregistered candidate; everything here rolls back.
\set ON_ERROR_STOP on
BEGIN;
\ir study-group-policy-text.sql
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('fb000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.rules(n integer) RETURNS text LANGUAGE sql IMMUTABLE AS
  $$ SELECT 'Rules, edition ' || n || ': a teacher starts each group and reads its messages.' $$;
CREATE FUNCTION pg_temp.digest(n integer) RETURNS text LANGUAGE sql IMMUTABLE AS
  $$ SELECT encode(sha256(convert_to(pg_temp.rules(n),'UTF8')),'hex') $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Policy school','active'),(pg_temp.k(2),'Other school','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(3),pg_temp.k(1),'Day program','school','active');
INSERT INTO entity_refs(id,organization_id,kind) VALUES (pg_temp.k(101),pg_temp.k(1),'organization'),(pg_temp.k(102),pg_temp.k(2),'organization');
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(6),pg_temp.k(1),'Policy program','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state,published_at) VALUES (pg_temp.k(7),pg_temp.k(6),1,'Fixture','{}','published',now());
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(8),pg_temp.k(6),'Policy offering','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state,published_at) VALUES (pg_temp.k(9),pg_temp.k(8),pg_temp.k(7),1,'{}','published',now());
INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at,ends_at)
  VALUES (pg_temp.k(4),pg_temp.k(3),pg_temp.k(9),'Policy fixture','active',now()-interval '1 day',now()+interval '30 days');
INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id)
  VALUES (gen_random_uuid(),pg_temp.k(3),pg_temp.k(1),'program',now()-interval '1 day','approved',pg_temp.k(4));
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at)
  VALUES (pg_temp.k(5),pg_temp.k(4),'Policy class','active','online_live',now()-interval '1 day',now()+interval '30 days');
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(n),name,'Fixture','active'
  FROM (VALUES (10,'Manager'),(11,'Teacher'),(12,'Child'),(13,'Guardian'),(14,'Unrelated'),(15,'Outside')) v(n,name);
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date)
  VALUES (gen_random_uuid(),pg_temp.k(12),pg_temp.k(3),'Child',(current_date-interval '12 years')::date);
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
  VALUES (pg_temp.k(20),pg_temp.k(13),pg_temp.k(12),'{"instruction":true}',pg_temp.k(10),now()-interval '1 hour');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES (pg_temp.k(21),pg_temp.k(12),pg_temp.k(4),'active',now()-interval '1 day');
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
  VALUES (pg_temp.k(22),pg_temp.k(5),pg_temp.k(21),pg_temp.k(12),'active','noncredit',now()-interval '1 day',pg_temp.k(4),pg_temp.k(3));
SELECT becomuna_auth.staff_role('organization_administrator','organization');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(),pg_temp.k(n),r.id,pg_temp.k(scope),now()-interval '1 hour'
  FROM (VALUES (10,101),(15,102)) v(n,scope) JOIN roles r ON r.code='organization_administrator';
INSERT INTO accounts(id,status) SELECT pg_temp.k(400+n),'active' FROM generate_series(10,15) n;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) SELECT pg_temp.k(500+n),pg_temp.k(400+n),pg_temp.k(n),'self',now()-interval '1 hour' FROM generate_series(10,15) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(600+n),pg_temp.k(400+n),'fixture-policy-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(500+n),now()-interval '1 minute',now(),'password' FROM generate_series(10,15) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(600+n),pg_temp.k(400+n),pg_temp.k(n),pg_temp.k(500+n),'self','self',now()-interval '1 minute' FROM generate_series(10,15) n;
-- Two groups with the child invited to both.
INSERT INTO study_groups(id,class_id,title,state,capacity) VALUES (pg_temp.k(30),pg_temp.k(5),'First group','active',5),(pg_temp.k(31),pg_temp.k(5),'Second group','active',5);
INSERT INTO study_group_members(id,group_id,class_enrollment_id,class_id,state) VALUES
  (pg_temp.k(32),pg_temp.k(30),pg_temp.k(22),pg_temp.k(5),'invited'),(pg_temp.k(33),pg_temp.k(31),pg_temp.k(22),pg_temp.k(5),'invited');

CREATE FUNCTION pg_temp.refused(p_sql text, p_state text, p_why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> p_state THEN RAISE EXCEPTION '%: expected %, got % %', p_why, p_state, SQLSTATE, SQLERRM; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'allowed: %', p_why;
END $$;
CREATE FUNCTION pg_temp.act(n integer) RETURNS void LANGUAGE sql AS $$ SELECT set_config('becomuna.actor_person_id',pg_temp.k(n)::text,true) $$;
CREATE FUNCTION pg_temp.publishes(p_who integer, p_policy integer, p_title text, p_text text) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_who);
  RETURN becomuna_auth.publish_study_group_policy(pg_temp.k(600+p_who),'fixture-policy-'||p_who,pg_temp.k(5),pg_temp.k(p_policy),p_title,p_text);
END $$;
CREATE FUNCTION pg_temp.names_only(p_policy integer, p_title text) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(10);
  RETURN becomuna_auth.publish_study_group_participation_policy(pg_temp.k(610),'fixture-policy-10',pg_temp.k(5),pg_temp.k(p_policy),p_title);
END $$;
CREATE FUNCTION pg_temp.decides(p_who integer, p_group integer, p_consent integer, p_head integer, p_shown text, p_decision text) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_who);
  RETURN becomuna_auth.decide_study_group_participation(pg_temp.k(600+p_who),'fixture-policy-'||p_who,pg_temp.k(5),pg_temp.k(p_group),pg_temp.k(22),pg_temp.k(p_consent),pg_temp.k(p_head),p_shown,p_decision);
END $$;
CREATE FUNCTION pg_temp.asked(p_who integer) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_who);
  RETURN (SELECT string_agg(concat_ws('|',group_title,policy_version,coalesce(policy_text,'-'),coalesce(decision,'-'),participation_allowed),E'\n' ORDER BY group_title)
    FROM becomuna_auth.list_study_group_guardian_policies(pg_temp.k(600+p_who),'fixture-policy-'||p_who,pg_temp.k(5)));
END $$;
CREATE FUNCTION pg_temp.history(p_who integer) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_who);
  RETURN (SELECT string_agg(concat_ws('|',policy_version,coalesce(text_digest,'-'),decision,is_current,decided_by_me),E'\n' ORDER BY policy_version,is_current)
    FROM becomuna_auth.list_study_group_consent_history(pg_temp.k(600+p_who),'fixture-policy-'||p_who,pg_temp.k(5),pg_temp.k(12)));
END $$;
CREATE FUNCTION pg_temp.is(p_actual text, p_expected text, p_why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN RAISE EXCEPTION '%: % instead of %', p_why, p_actual, p_expected; END IF;
END $$;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.workspace_organization_id',pg_temp.k(1)::text,true), set_config('becomuna.workspace_operation_ids',pg_temp.k(3)::text,true),
  set_config('becomuna.workspace_organization_wide','false',true);

-- 1. Only a manager of the organization publishes or reads back policies, and
-- a policy needs text.
SELECT pg_temp.refused(format('SELECT pg_temp.publishes(%s,40,''Rules 1'',pg_temp.rules(1))',n),'42501','published by '||n) FROM unnest(ARRAY[11,12,13,14,15]) n;
SELECT pg_temp.refused(format('SELECT pg_temp.act(%1$s), (SELECT count(*) FROM becomuna_auth.list_study_group_policies(pg_temp.k(600+%1$s),''fixture-policy-%1$s'',pg_temp.k(5)))',n),'42501','read back by '||n) FROM unnest(ARRAY[11,12,13,15]) n;
SELECT pg_temp.refused(format('SELECT pg_temp.publishes(10,40,''Rules 1'',%L)',t),'23514','text '||coalesce(length(t)::text,'missing')) FROM unnest(ARRAY[NULL,'',repeat(' ',60),'Too short.',repeat('x',10001)]) t;
SELECT pg_temp.refused('SELECT 1 FROM study_group_policy_texts','42501','direct table access');

-- 2. A policy with only a name cannot be agreed to. Its groups take the first
-- policy with text; text is never added to the old one.
SELECT pg_temp.names_only(39,'Name only');
SELECT pg_temp.is(pg_temp.asked(13),E'First group|Name only|-|-|f\nSecond group|Name only|-|-|f','a name alone');
SELECT pg_temp.refused('SELECT pg_temp.decides(13,30,50,NULL,NULL,''granted'')','23514','agreeing to a name');
SELECT pg_temp.refused('SELECT pg_temp.publishes(10,39,''Name only'',pg_temp.rules(1))','23505','text added later');
SELECT pg_temp.publishes(10,40,'Rules 1',E'  '||pg_temp.rules(1)||E'\r\n'), pg_temp.publishes(10,40,'Rules 1',pg_temp.rules(1));
SELECT pg_temp.refused('SELECT pg_temp.publishes(10,40,''Rules 1'',pg_temp.rules(2))','23505','a changed repeat');
SELECT pg_temp.is(pg_temp.asked(13),'First group|Rules 1|'||pg_temp.rules(1)||E'|-|f\nSecond group|Rules 1|'||pg_temp.rules(1)||'|-|f','the text shown');
SELECT pg_temp.is(pg_temp.asked(n),NULL,'shown to '||n) FROM unnest(ARRAY[12,14]) n;

-- 3. Only the child's guardian decides, and only on the text they were shown.
SELECT pg_temp.refused(format('SELECT pg_temp.decides(%s,30,50,NULL,pg_temp.digest(1),''granted'')',n),'42501','decided by '||n) FROM unnest(ARRAY[10,11,12,14]) n;
-- Someone without authority learns nothing about the text from a wrong digest.
SELECT pg_temp.refused('SELECT pg_temp.decides(14,30,50,NULL,pg_temp.digest(2),''granted'')','42501','a stranger guessing');
SELECT pg_temp.refused(format('SELECT pg_temp.decides(13,30,50,NULL,%L,''granted'')',d),'40001','another text') FROM unnest(ARRAY[pg_temp.digest(2),NULL]) d;
SELECT pg_temp.is(pg_temp.history(13),NULL,'a refused decision was kept');
SELECT pg_temp.decides(13,30,50,NULL,pg_temp.digest(1),'granted'), pg_temp.decides(13,30,50,NULL,pg_temp.digest(1),'granted');

-- 4. A later policy leaves an agreed one in place.
SELECT pg_temp.publishes(10,41,'Rules 2',pg_temp.rules(2));
SELECT pg_temp.is(split_part(pg_temp.asked(13),E'\n',1),'First group|Rules 1|'||pg_temp.rules(1)||'|granted|t','an agreed policy was replaced');
SELECT pg_temp.act(10);
SELECT pg_temp.is((SELECT string_agg(title||':'||(policy_text IS NOT NULL)||':'||active_groups,',' ORDER BY title) FROM becomuna_auth.list_study_group_policies(pg_temp.k(610),'fixture-policy-10',pg_temp.k(5))),
  'Name only:false:0,Rules 1:true:2,Rules 2:true:0','the manager''s list');

-- 5. Withdrawing needs no text, closes the group, and both decisions stay.
SELECT pg_temp.decides(13,30,51,50,NULL,'revoked');
SELECT pg_temp.is(split_part(pg_temp.asked(13),E'\n',1),'First group|Rules 1|'||pg_temp.rules(1)||'|revoked|f','after withdrawing');
SELECT pg_temp.is(pg_temp.history(13),'Rules 1|'||pg_temp.digest(1)||E'|granted|f|t\nRules 1|'||pg_temp.digest(1)||'|revoked|t|t','the history');
SELECT pg_temp.refused(format('SELECT pg_temp.history(%s)',n),'42501','history read by '||n) FROM unnest(ARRAY[10,11,12,14,15]) n;
RESET ROLE;

-- 6. A permission already resting on a name is kept until it is withdrawn.
INSERT INTO study_groups(id,class_id,title,state,capacity,guardian_consent_scope_id) VALUES (pg_temp.k(34),pg_temp.k(5),'Third group','active',5,pg_temp.k(39));
INSERT INTO study_group_members(id,group_id,class_enrollment_id,class_id,state) VALUES (pg_temp.k(35),pg_temp.k(34),pg_temp.k(22),pg_temp.k(5),'invited');
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.act(13);
SELECT becomuna_auth.record_study_group_guardian_consent(pg_temp.k(613),'fixture-policy-13',pg_temp.k(5),pg_temp.k(34),pg_temp.k(22),pg_temp.k(52),NULL,'Name only','granted');
SELECT pg_temp.publishes(10,42,'Rules 3',pg_temp.rules(3));
SELECT pg_temp.is(split_part(pg_temp.asked(13),E'\n',3),'Third group|Name only|-|granted|t','a kept permission');
SELECT pg_temp.decides(13,34,53,52,NULL,'revoked');
SELECT pg_temp.publishes(10,43,'Rules 4',pg_temp.rules(4));
SELECT pg_temp.is(split_part(pg_temp.asked(13),E'\n',3),'Third group|Rules 4|'||pg_temp.rules(4)||'|-|f','a withdrawn name');
RESET ROLE;

-- 7. Authority that ends hides the policy and its history at once.
UPDATE guardian_authorities SET revoked_at=now() WHERE id=pg_temp.k(20);
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.is(pg_temp.asked(13),NULL,'shown after authority ended');
SELECT pg_temp.refused('SELECT pg_temp.history(13)','42501','history after authority ended');
RESET ROLE;
SELECT pg_temp.refused('UPDATE study_group_policy_texts SET policy_text=policy_text','23514','text changed');
SELECT pg_temp.refused('DELETE FROM study_group_policy_texts','23514','text deleted');
ROLLBACK;
