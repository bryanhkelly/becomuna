-- A manager gives the safeguarding, health and support roles, and turns
-- safety reporting on for a program. Fixtures roll back.
BEGIN;
-- Rehearse the unregistered correction within the scenario transaction.
-- Its function and permission changes roll back along with the fixtures.
\ir privileged-role-eligibility.sql
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('fa000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Role school','active'), (pg_temp.k(2),'Other school','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(4),pg_temp.k(1),'Day program','school','active'),
  (pg_temp.k(5),pg_temp.k(1),'Evening program','school','active'), (pg_temp.k(6),pg_temp.k(2),'Other program','school','active');
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES (pg_temp.k(3),'North hall','physical','UTC','active',pg_temp.k(1));
INSERT INTO entity_refs(id,organization_id,site_id,operation_id,kind) VALUES
  (pg_temp.k(101),pg_temp.k(1),NULL,NULL,'organization'), (pg_temp.k(102),pg_temp.k(2),NULL,NULL,'organization'), (pg_temp.k(103),NULL,pg_temp.k(3),NULL,'site'),
  (pg_temp.k(104),NULL,NULL,pg_temp.k(4),'operation'), (pg_temp.k(105),NULL,NULL,pg_temp.k(5),'operation'), (pg_temp.k(106),NULL,NULL,pg_temp.k(6),'operation');
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(n), name, 'Fixture', 'active' FROM (VALUES
  (10,'Admin'),(11,'Leader'),(12,'First'),(13,'Second'),(14,'Nurse'),(15,'Coordinator'),(16,'NoAccount'),(17,'UnknownAge'),(18,'OtherOrgOnly'),(19,'ConflictingAge'),(20,'Minor'),(40,'Outsider')) v(n,name);
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date) VALUES (gen_random_uuid(),pg_temp.k(20),pg_temp.k(4),'Minor',current_date - 5000);
-- Known adult eligibility is required for each legitimate assignment.
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date)
SELECT gen_random_uuid(),pg_temp.k(n),pg_temp.k(4),'Adult',current_date - 10000
FROM unnest(ARRAY[12,13,14,15,16,19]) n;
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date) VALUES
  (gen_random_uuid(),pg_temp.k(18),pg_temp.k(6),'Adult elsewhere',current_date - 10000),
  (gen_random_uuid(),pg_temp.k(19),pg_temp.k(5),'Conflicting date',current_date - 10001);
SELECT becomuna_auth.staff_role('organization_administrator','organization'), becomuna_auth.staff_role('site_leader','site');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(), pg_temp.k(n), r.id, pg_temp.k(scope), now()-interval '1 day'
  FROM (VALUES (10,'organization_administrator',101),(11,'site_leader',103),(40,'organization_administrator',102)) v(n,code,scope) JOIN roles r ON r.code=v.code;
CREATE TEMP TABLE signs_in ON COMMIT DROP AS SELECT unnest(ARRAY[10,11,12,13,14,15,20,40]) AS n;
INSERT INTO accounts(id,status) SELECT pg_temp.k(400+n),'active' FROM signs_in;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) SELECT pg_temp.k(500+n),pg_temp.k(400+n),pg_temp.k(n),'self',now()-interval '1 hour' FROM signs_in;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(600+n),pg_temp.k(400+n),'fixture-roles-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(500+n),now()-interval '1 minute',now(),'password' FROM signs_in;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(600+n),pg_temp.k(400+n),pg_temp.k(n),pg_temp.k(500+n),'self','self',now()-interval '1 minute' FROM signs_in;
CREATE FUNCTION pg_temp.refused(p_sql text, p_state text, p_why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> p_state THEN RAISE EXCEPTION '%: expected %, got % %', p_why, p_state, SQLSTATE, SQLERRM; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'allowed: %', p_why;
END $$;
CREATE FUNCTION pg_temp.act(n integer) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('becomuna.actor_person_id', pg_temp.k(n)::text, true) $$;
CREATE FUNCTION pg_temp.gives(p_from integer, p_id integer, p_to integer, p_role text, p_kind text, p_scope integer) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN (SELECT assignment_id FROM becomuna_auth.assign_role(pg_temp.k(600+p_from),'fixture-roles-'||p_from,pg_temp.k(p_id),pg_temp.k(1),pg_temp.k(p_to),p_role,p_kind,pg_temp.k(p_scope)));
END $$;
CREATE FUNCTION pg_temp.turns(p_from integer, p_id integer, p_operation integer, p_on boolean, p_name text DEFAULT 'Dr Lee', p_on_date date DEFAULT current_date) RETURNS uuid LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN becomuna_auth.set_safety_reporting(pg_temp.k(600+p_from),'fixture-roles-'||p_from,pg_temp.k(1),pg_temp.k(p_operation),pg_temp.k(p_id),p_on,p_name,'Counsel',p_on_date);
END $$;
CREATE FUNCTION pg_temp.shows(p_from integer) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_from);
  RETURN (SELECT string_agg(concat_ws(':',operation_name,enabled,team_size,reviewer_name),',' ORDER BY operation_name)
    FROM becomuna_auth.list_safety_reporting(pg_temp.k(600+p_from),'fixture-roles-'||p_from,pg_temp.k(1)));
END $$;
CREATE FUNCTION pg_temp.may(p_who integer, p_permission text, p_operation integer) RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.act(p_who);
  PERFORM becomuna_auth.require_operation_actor(pg_temp.k(600+p_who),'fixture-roles-'||p_who,pg_temp.k(p_operation),NULL,NULL,p_permission);
  RETURN true;
EXCEPTION WHEN insufficient_privilege THEN RETURN false;
END $$;
-- A role starts when it is given, which is after this transaction's now().
CREATE FUNCTION pg_temp.started() RETURNS void LANGUAGE sql SECURITY DEFINER AS
  $$ UPDATE role_assignments SET valid_from = now() WHERE valid_from > now() $$;
-- becomuna_app may not call the permission check itself.
CREATE FUNCTION pg_temp.expect(p_who integer, p_permission text, p_operation integer, p_yes boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF pg_temp.may(p_who,p_permission,p_operation) <> p_yes THEN RAISE EXCEPTION '% % in % should be %', p_who, p_permission, p_operation, p_yes; END IF;
END $$;
SET LOCAL ROLE becomuna_app;

-- 1. Only a manager of the whole organization gives them, for the
-- organization or one of its programs, and never to a minor.
SELECT pg_temp.refused(format($q$SELECT pg_temp.gives(%s,700,12,'safeguarding_team','operation',4)$q$,n),'42501','given by '||n) FROM unnest(ARRAY[11,12,14,40]) n;
SELECT pg_temp.refused($q$SELECT pg_temp.gives(10,700,12,'safeguarding_team','operation',6)$q$,'42501','another organization''s program');
SELECT pg_temp.refused(format($q$SELECT pg_temp.gives(10,700,12,%L,'site',3)$q$,r),'23514',r||' for a site') FROM unnest(ARRAY['safeguarding_team','health_staff','support_coordinator','finance']) r;
SELECT pg_temp.refused(format($q$SELECT pg_temp.gives(10,700,20,%L,'operation',4)$q$,r),'23514',r||' to a minor') FROM unnest(ARRAY['safeguarding_team','health_staff','support_coordinator','finance']) r;
SELECT pg_temp.refused(format($q$SELECT pg_temp.gives(10,700,%s,%L,'operation',4)$q$,n,r),'23514',r||' without established adult eligibility')
FROM unnest(ARRAY[17,18,19]) n CROSS JOIN unnest(ARRAY['safeguarding_team','health_staff','support_coordinator','finance']) r;
SELECT pg_temp.refused($q$SELECT becomuna_auth.privileged_role_adult_eligibility(pg_temp.k(12),pg_temp.k(1))$q$,'42501','private age eligibility helper');
-- An assignment keeps its answer when it is sent again.
SELECT pg_temp.gives(10,701,12,'safeguarding_team','operation',4), pg_temp.gives(10,701,12,'safeguarding_team','operation',4);
SELECT pg_temp.refused($q$SELECT pg_temp.gives(10,701,13,'safeguarding_team','operation',4)$q$,'23505','a changed repeat');
SELECT pg_temp.gives(10,703,14,'health_staff','operation',4), pg_temp.gives(10,704,15,'support_coordinator','organization',1),
  pg_temp.gives(10,705,16,'safeguarding_team','operation',4);
SELECT pg_temp.started();
RESET ROLE;
-- Each opens its own work, in its own programs, and nothing else.
SELECT pg_temp.expect(12,'write_safeguarding',4,true), pg_temp.expect(12,'write_safeguarding',5,false),
  pg_temp.expect(14,'write_student_health',4,true), pg_temp.expect(14,'write_student_health',5,false),
  pg_temp.expect(15,'write_student_support',4,true), pg_temp.expect(15,'write_student_support',5,true), pg_temp.expect(15,'write_student_support',6,false);
SELECT pg_temp.expect(n,p,4,false) FROM (VALUES (12,'write_student_health'),(12,'write_student_support'),(12,'manage_organization'),
  (14,'write_safeguarding'),(14,'write_student_support'),(14,'read_custody_status'),(15,'write_safeguarding'),(15,'read_student_health'),(10,'write_safeguarding')) v(n,p);
DO $$
BEGIN
  IF (SELECT count(*) FROM audit_events WHERE action='role_assigned' AND actor_id=pg_temp.k(10) AND object_id IN (pg_temp.k(701),pg_temp.k(703),pg_temp.k(704),pg_temp.k(705))) <> 4
    THEN RAISE EXCEPTION 'who gave a role was not kept once'; END IF;
END $$;

-- 2. Safety reporting needs two people who can sign in, and a review.
SET LOCAL ROLE becomuna_app;
DO $$
BEGIN
  IF pg_temp.shows(10) <> 'Day program:f:1,Evening program:f:0' THEN RAISE EXCEPTION 'before: %', pg_temp.shows(10); END IF;
END $$;
SELECT pg_temp.refused($q$SELECT pg_temp.turns(10,800,4,true)$q$,'23514','a team of one');
SELECT pg_temp.gives(10,702,13,'safeguarding_team','operation',4);
SELECT pg_temp.started();
SELECT pg_temp.refused(format('SELECT pg_temp.turns(%s,800,4,true)',n),'42501','turned on by '||n) FROM unnest(ARRAY[11,12,14,40]) n;
SELECT pg_temp.refused(format('SELECT pg_temp.shows(%s)',n),'42501','read by '||n) FROM unnest(ARRAY[11,12,14,40]) n;
SELECT pg_temp.refused($q$SELECT pg_temp.turns(10,800,6,true)$q$,'42501','another organization''s program');
SELECT pg_temp.refused($q$SELECT pg_temp.turns(10,800,4,true,' ')$q$,'23514','no reviewer');
SELECT pg_temp.refused($q$SELECT pg_temp.turns(10,800,4,true,'Dr Lee',current_date+1)$q$,'23514','reviewed tomorrow');
SELECT pg_temp.turns(10,800,4,true), pg_temp.turns(10,800,4,true);
SELECT pg_temp.refused($q$SELECT pg_temp.turns(10,800,4,true,'Dr Kim')$q$,'23505','a changed repeat');
DO $$
BEGIN
  IF pg_temp.shows(10) <> 'Day program:t:2:Dr Lee,Evening program:f:0' THEN RAISE EXCEPTION 'on: %', pg_temp.shows(10); END IF;
END $$;
RESET ROLE;
SELECT becomuna_auth.require_safeguarding_intake_coverage(pg_temp.k(4),pg_temp.k(14),pg_temp.k(20));
SELECT pg_temp.refused($q$SELECT becomuna_auth.require_safeguarding_intake_coverage(pg_temp.k(5),pg_temp.k(14),pg_temp.k(20))$q$,'23514','a program still off');
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.turns(10,801,4,false,NULL,NULL);
DO $$
BEGIN
  IF pg_temp.shows(10) <> 'Day program:f:2,Evening program:f:0' THEN RAISE EXCEPTION 'off: %', pg_temp.shows(10); END IF;
END $$;
SELECT pg_temp.refused('SELECT 1 FROM safety_reporting_reviews','42501','direct table access');
RESET ROLE;
SELECT pg_temp.refused($q$SELECT becomuna_auth.require_safeguarding_intake_coverage(pg_temp.k(4),pg_temp.k(14),pg_temp.k(20))$q$,'23514','reporting after it is off');
ROLLBACK;
