-- Canonical 0278: an administrator does the staff roles' work in the whole
-- organization, a site leader does it at their own site and nowhere else, and
-- what goes to named people stays with them. Rolls back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'administrator access acceptance requires a disposable test database';
  END IF;
END $guard$;

CREATE FUNCTION pg_temp.k(n text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('27800000-0000-4000-8000-' || lpad(n, 12, '0'))::uuid $$;

-- Organization a1 has sites b1 and b2. Its programs: c1 at b1 only, c2 at both,
-- c3 at b2 only. Organization a2 has one site, b9, and program c9. It also runs
-- c8 as a guest at b1. Organization a3 is a school with one site, b5, and c5.
INSERT INTO organizations(id,name,status)
SELECT pg_temp.k(n),'Scenario '||n,'active' FROM unnest(ARRAY['a1','a2','a3']) n;
INSERT INTO sites(id,name,kind,timezone,status,owner_id)
SELECT pg_temp.k(s),'Site '||s,'physical','UTC','active',pg_temp.k(o)
FROM (VALUES ('b1','a1'),('b2','a1'),('b9','a2'),('b5','a3')) v(s,o);
INSERT INTO operations(id,operator_id,name,kind,status)
SELECT pg_temp.k(p),pg_temp.k(o),'Program '||p,'other','active'
FROM (VALUES ('c1','a1'),('c2','a1'),('c3','a1'),('c9','a2'),('c8','a2'),('c5','a3')) v(p,o);
INSERT INTO operation_sites(id,operation_id,site_id,valid_from)
SELECT gen_random_uuid(),pg_temp.k(p),pg_temp.k(s),now()-interval '1 day'
FROM (VALUES ('c1','b1'),('c2','b1'),('c2','b2'),('c3','b2'),('c9','b9'),('c8','b1'),('c5','b5')) v(p,s);
-- Offerings: d1 of c1; of c2, d2 at b1, d3 at b2, d4 at both and d5 at none.
INSERT INTO deployments(id,operation_id,offering_version_id,name,state)
SELECT pg_temp.k(d),pg_temp.k(p),'00000000-0000-4000-8000-000000000008','Offering '||d,'active'
FROM (VALUES ('d1','c1'),('d2','c2'),('d3','c2'),('d4','c2'),('d5','c2'),('d8','c8')) v(d,p);
INSERT INTO deployment_sites(id,deployment_id,site_id)
SELECT gen_random_uuid(),pg_temp.k(d),pg_temp.k(s)
FROM (VALUES ('d2','b1'),('d3','b2'),('d4','b1'),('d4','b2'),('d8','b1')) v(d,s);
INSERT INTO classes(id,deployment_id,title,state,delivery_mode)
SELECT pg_temp.k(replace(d,'d','e')),pg_temp.k(d),'Class '||d,'active','onsite'
FROM unnest(ARRAY['d1','d2','d3','d4','d5','d8']) d;
INSERT INTO entity_refs(id,organization_id,kind) SELECT gen_random_uuid(),pg_temp.k(n),'organization' FROM unnest(ARRAY['a1','a2','a3']) n;
INSERT INTO entity_refs(id,site_id,kind) SELECT gen_random_uuid(),pg_temp.k(n),'site' FROM unnest(ARRAY['b1','b2','b9','b5']) n;
INSERT INTO entity_refs(id,operation_id,kind) SELECT gen_random_uuid(),pg_temp.k(n),'operation' FROM unnest(ARRAY['c1','c2','c3','c9','c8','c5']) n;
INSERT INTO entity_refs(id,deployment_id,kind) SELECT gen_random_uuid(),pg_temp.k(n),'deployment' FROM unnest(ARRAY['d1','d2','d3','d4','d5','d8']) n;
INSERT INTO entity_refs(id,class_id,kind) SELECT gen_random_uuid(),pg_temp.k(n),'class' FROM unnest(ARRAY['e1','e2','e3','e4','e5','e8']) n;

-- 1 administers a1, 2 leads site b1, 3 leads the one-site school, 4 used to
-- administer a1, 5 used to lead b1, 6 is a registrar of a1.
INSERT INTO persons(id,given_name,family_name,status)
SELECT pg_temp.k(n),'S',n,'active' FROM unnest(ARRAY['1','2','3','4','5','6']) n;
-- Every permission a named person might hold, so a refusal means something.
SELECT becomuna_auth.staff_role(v.role,v.kind) FROM (VALUES ('registrar','organization'),('teacher','operation'),
  ('finance','organization'),('safeguarding_team','operation'),('health_staff','operation'),
  ('support_coordinator','operation'),('room_facilitator','site'),('partner_administrator','organization'),
  ('guardian','operation')) v(role,kind);
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from,revoked_at)
SELECT gen_random_uuid(),pg_temp.k(v.n),becomuna_auth.staff_role(v.role,v.kind),e.id,now()-interval '1 hour',
  CASE WHEN v.ended THEN now()-interval '1 minute' END
FROM (VALUES
  ('1','organization_administrator','organization','a1',false), ('2','site_leader','site','b1',false),
  ('3','site_leader','site','b5',false), ('4','organization_administrator','organization','a1',true),
  ('5','site_leader','site','b1',true), ('6','registrar','organization','a1',false)
) AS v(n,role,kind,target,ended)
JOIN entity_refs e ON e.kind=v.kind AND coalesce(e.organization_id,e.site_id)=pg_temp.k(v.target);

-- What every command asks: a role that covers the program, the class or the
-- organization.
CREATE FUNCTION pg_temp.may(n text, permission text, operation text, deployment text DEFAULT NULL, class text DEFAULT NULL)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE op operations%ROWTYPE; ref uuid;
BEGIN
  PERFORM set_config('becomuna.actor_person_id',pg_temp.k(n)::text,true);
  SELECT * INTO STRICT op FROM operations WHERE id=pg_temp.k(operation);
  SELECT id INTO STRICT ref FROM entity_refs WHERE CASE WHEN class IS NOT NULL THEN class_id=pg_temp.k(class)
    WHEN deployment IS NOT NULL THEN deployment_id=pg_temp.k(deployment) ELSE operation_id=op.id END;
  RETURN becomuna_auth.actor_covers(ref,permission)
    OR becomuna_auth.has_role_permission(op.id,pg_temp.k(deployment),pg_temp.k(class),permission)
    OR becomuna_auth.actor_has_organization_permission(op.operator_id,permission);
END $$;

DO $reach$
DECLARE p text; o text; v record;
  work text[] := ARRAY['read_catalog','write_catalog','write_enrollment','read_attendance','write_attendance',
    'read_academic_record','issue_academic_record','write_conference','write_event','read_gradebook',
    'write_gradebook','read_submission','record_completion','manage_delivery','read_directory'];
  shared text[] := ARRAY['read_catalog','write_catalog','read_academic_record','issue_academic_record'];
  held text[] := ARRAY['read_safeguarding','write_safeguarding','read_custody_status','read_student_health',
    'write_student_health','read_student_support','write_student_support','guardian_relationship','read_learner',
    'facilitate_room','write_presence','coordinate_partner','administer_accounts','approve_site_launch',
    'establish_organization','install_website_templates','evaluate_production_candidate',
    'author_credential','approve_credential','issue_credential','revoke_credential'];
BEGIN
  FOREACH p IN ARRAY work||ARRAY['read_finance','write_finance'] LOOP
    FOREACH o IN ARRAY ARRAY['c1','c2','c3'] LOOP
      IF NOT pg_temp.may('1',p,o) THEN RAISE EXCEPTION 'an administrator lacks % on %',p,o; END IF;
    END LOOP;
    IF NOT pg_temp.may('1',p,'c2','d3','e3') THEN RAISE EXCEPTION 'an administrator lacks % on a class',p; END IF;
    FOREACH o IN ARRAY ARRAY['c9','c8','c5'] LOOP
      IF pg_temp.may('1',p,o) THEN RAISE EXCEPTION 'an administrator has % in another organization',p; END IF;
    END LOOP;
    IF pg_temp.may('4',p,'c1') OR pg_temp.may('5',p,'c1') OR pg_temp.may('5',p,'c1','d1','e1')
    THEN RAISE EXCEPTION 'a former leader keeps %',p; END IF;
  END LOOP;

  FOREACH p IN ARRAY work LOOP
    -- A program at this site alone, unless the work is on what the organization shares.
    IF pg_temp.may('2',p,'c1') = (p = ANY(shared)) THEN RAISE EXCEPTION 'a site leader: % on the site''s program is wrong',p; END IF;
    IF NOT pg_temp.may('3',p,'c5') THEN RAISE EXCEPTION 'the leader of a one-site school lacks %',p; END IF;
    FOR v IN SELECT * FROM (VALUES ('c1','d1','e1',true),('c2','d2','e2',true),('c2','d3','e3',false),
      ('c2','d4','e4',false),('c2','d5','e5',false),('c8','d8','e8',false),
      -- A class of another offering, or an offering of another program, is refused.
      ('c2','d2','e3',false),('c1','d2','e2',false)) x(op,dep,class,allowed) LOOP
      IF becomuna_auth.actor() IS NULL THEN RAISE EXCEPTION 'nobody is signed in'; END IF;
      PERFORM set_config('becomuna.actor_person_id',pg_temp.k('2')::text,true);
      IF becomuna_auth.has_role_permission(pg_temp.k(v.op),pg_temp.k(v.dep),pg_temp.k(v.class),p) IS DISTINCT FROM v.allowed
      THEN RAISE EXCEPTION 'a site leader: % on % % % is not %',p,v.op,v.dep,v.class,v.allowed; END IF;
    END LOOP;
    IF NOT pg_temp.may('2',p,'c2','d2') OR pg_temp.may('2',p,'c2','d3') OR pg_temp.may('2',p,'c2','d5')
    THEN RAISE EXCEPTION 'a site leader: % reaches the wrong offering',p; END IF;
    FOREACH o IN ARRAY ARRAY['c2','c3','c8','c9','c5'] LOOP
      IF pg_temp.may('2',p,o) THEN RAISE EXCEPTION 'a site leader has % on %',p,o; END IF;
    END LOOP;
  END LOOP;
  -- Money is the organization's, and managing keeps its own rules.
  FOREACH p IN ARRAY ARRAY['read_finance','write_finance','manage_organization','manage_devices'] LOOP
    IF pg_temp.may('2',p,'c1') OR pg_temp.may('3',p,'c5') OR pg_temp.may('2',p,'c2','d2','e2')
    THEN RAISE EXCEPTION 'a site leader has % on a program',p; END IF;
  END LOOP;
  FOREACH p IN ARRAY held LOOP
    IF pg_temp.may('1',p,'c1') OR pg_temp.may('2',p,'c1') OR pg_temp.may('3',p,'c5') OR pg_temp.may('1',p,'c2','d2','e2')
    THEN RAISE EXCEPTION '% is not for whoever leads',p; END IF;
  END LOOP;
END $reach$;

CREATE FUNCTION pg_temp.sign_in(n text) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE acct uuid:=gen_random_uuid(); held uuid:=gen_random_uuid(); sid uuid:=gen_random_uuid(); who uuid:=pg_temp.k(n);
BEGIN
  INSERT INTO accounts(id,status) VALUES(acct,'active');
  INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) VALUES(held,acct,who,'self',now()-interval '1 hour');
  INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES(sid,acct,'highest-'||n,now()+interval '1 hour',who,held,now()-interval '1 minute',now(),'password');
  INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES(gen_random_uuid(),sid,acct,who,held,'self','self',now()-interval '1 minute');
  RETURN sid;
END $$;
-- Whether a statement runs for person n, whose session is $1 and digest $2.
CREATE FUNCTION pg_temp.runs(n text, statement text) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE sid uuid;
BEGIN
  SELECT s.id INTO sid FROM auth_sessions s WHERE s.token_digest='highest-'||n;
  IF sid IS NULL THEN sid:=pg_temp.sign_in(n); END IF;
  PERFORM set_config('becomuna.actor_person_id',pg_temp.k(n)::text,true);
  SET LOCAL ROLE becomuna_app;
  EXECUTE statement USING sid,'highest-'||n;
  RESET ROLE;
  RETURN true;
EXCEPTION WHEN insufficient_privilege THEN RESET ROLE; RETURN false;
END $$;

DO $commands$
DECLARE n text;
  sites text := 'SELECT becomuna_auth.replace_delivery_sites($1,$2,%L,%L::uuid[])';
  upload text := 'SELECT * FROM becomuna_auth.begin_file_upload($1,$2,%L,gen_random_uuid(),''application/pdf'',100,repeat(''a'',64))';
  inquiries text := 'SELECT * FROM becomuna_auth.list_website_inquiries(%L)';
BEGIN
  -- An administrator moves an offering between sites; a leader only within theirs.
  IF NOT pg_temp.runs('1',format(sites,pg_temp.k('d3'),ARRAY[pg_temp.k('b1'),pg_temp.k('b2')])) THEN RAISE EXCEPTION 'an administrator could not move an offering'; END IF;
  IF NOT pg_temp.runs('2',format(sites,pg_temp.k('d2'),ARRAY[pg_temp.k('b1')])) THEN RAISE EXCEPTION 'a leader could not keep an offering at their site'; END IF;
  IF pg_temp.runs('2',format(sites,pg_temp.k('d2'),ARRAY[pg_temp.k('b1'),pg_temp.k('b2')])) THEN RAISE EXCEPTION 'a leader sent an offering to another site'; END IF;
  IF pg_temp.runs('2',format(sites,pg_temp.k('d3'),ARRAY[pg_temp.k('b1')])) THEN RAISE EXCEPTION 'a leader took another site''s offering'; END IF;

  -- Documents a form asks for.
  FOREACH n IN ARRAY ARRAY['1','2','6'] LOOP
    IF NOT pg_temp.runs(n,format(upload,pg_temp.k('c2'))) THEN RAISE EXCEPTION 'person % cannot upload a document',n; END IF;
    IF pg_temp.runs(n,format(upload,pg_temp.k('c8'))) THEN RAISE EXCEPTION 'person % uploads to another organization',n; END IF;
  END LOOP;
  IF pg_temp.runs('2',format(upload,pg_temp.k('c3'))) OR pg_temp.runs('4',format(upload,pg_temp.k('c1')))
    OR pg_temp.runs('5',format(upload,pg_temp.k('c1'))) THEN RAISE EXCEPTION 'a document was accepted from outside'; END IF;

  -- The next step, naming the document, asks the same.
  IF NOT pg_temp.runs('2',format('SELECT * FROM becomuna_auth.read_own_uploaded_document($1,$2,%L,gen_random_uuid())',pg_temp.k('c2')))
    OR pg_temp.runs('2',format('SELECT * FROM becomuna_auth.read_own_uploaded_document($1,$2,%L,gen_random_uuid())',pg_temp.k('c3')))
  THEN RAISE EXCEPTION 'a leader''s own documents are read wrongly'; END IF;

  -- Inquiries come from every website of the organization.
  IF NOT pg_temp.runs('1',format(inquiries,pg_temp.k('c1'))) OR NOT pg_temp.runs('6',format(inquiries,pg_temp.k('c1')))
    OR NOT pg_temp.runs('3',format(inquiries,pg_temp.k('c5'))) THEN RAISE EXCEPTION 'website inquiries are not readable'; END IF;
  IF pg_temp.runs('2',format(inquiries,pg_temp.k('c1'))) THEN RAISE EXCEPTION 'a leader of one site read every website''s inquiries'; END IF;
END $commands$;

-- The programs a leader's workspace names, and who hears of a new application.
DO $lists$
DECLARE got text;
BEGIN
  PERFORM set_config('becomuna.actor_person_id',pg_temp.k('2')::text,true);
  SELECT string_agg(operation_name||':'||whole,', ' ORDER BY operation_name) INTO got FROM becomuna_auth.site_leader_operations();
  IF got <> 'Program c1:true, Program c2:false' THEN RAISE EXCEPTION 'a leader works in %',got; END IF;
  SELECT string_agg(name,', ' ORDER BY name) INTO got FROM becomuna_auth.list_operations(pg_temp.k('a1'),100,NULL);
  IF got <> 'Program c1, Program c2' THEN RAISE EXCEPTION 'a leader is offered %',got; END IF;
  PERFORM set_config('becomuna.actor_person_id',pg_temp.k('5')::text,true);
  IF EXISTS (SELECT 1 FROM becomuna_auth.site_leader_operations()) THEN RAISE EXCEPTION 'a former leader is offered programs'; END IF;
  IF ARRAY(SELECT becomuna_auth.notification_enrollment_staff(pg_temp.k('c1'))) <> ARRAY[pg_temp.k('6')]
  THEN RAISE EXCEPTION 'an administrator is told of applications a registrar handles'; END IF;
  UPDATE role_assignments SET revoked_at=now() WHERE person_id=pg_temp.k('6');
  IF ARRAY(SELECT becomuna_auth.notification_enrollment_staff(pg_temp.k('c1'))) <> ARRAY[pg_temp.k('1')]
  THEN RAISE EXCEPTION 'nobody is told of an application'; END IF;
END $lists$;

-- An organization the migration found with the old roles gets the same ones.
DO $again$
DECLARE before integer; r record;
BEGIN
  SELECT count(*) INTO before FROM role_permissions;
  FOR r IN SELECT * FROM (VALUES ('organization_administrator','organization'),('site_leader','site')) v(code,kind) LOOP
    PERFORM becomuna_auth.staff_role(r.code,r.kind);
  END LOOP;
  IF (SELECT count(*) FROM role_permissions) <> before THEN RAISE EXCEPTION 'a permission was given twice'; END IF;
END $again$;
ROLLBACK;
