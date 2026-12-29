-- Safety staff contact projection and privilege isolation; disposable prerequisite rows roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('fc000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Role school','active'), (pg_temp.k(2),'Other school','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(4),pg_temp.k(1),'Day program','school','active');
INSERT INTO entity_refs(id,organization_id,operation_id,kind) VALUES
  (pg_temp.k(101),pg_temp.k(1),NULL,'organization'), (pg_temp.k(102),pg_temp.k(2),NULL,'organization'), (pg_temp.k(104),NULL,pg_temp.k(4),'operation');
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(n), name, 'Fixture', 'active' FROM (VALUES
  (10,'Safeguarding'),(11,'Health'),(12,'Support'),(13,'TeacherToo'),(14,'Ended'),(15,'TeachesElsewhere')) v(n,name);
SELECT becomuna_auth.staff_role(code,'organization') FROM unnest(ARRAY['safeguarding_team','health_staff','support_coordinator']) code;
INSERT INTO roles(id,code,name) VALUES (gen_random_uuid(),'teacher','Teacher') ON CONFLICT (code) DO NOTHING;
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from,valid_to) SELECT gen_random_uuid(), pg_temp.k(n), r.id, pg_temp.k(scope), now()-interval '2 days', ends
  FROM (VALUES (10,'safeguarding_team',101,NULL::timestamptz),(11,'health_staff',104,NULL),(12,'support_coordinator',101,NULL),
    (13,'safeguarding_team',101,NULL),(13,'teacher',104,NULL),(14,'health_staff',101,now()-interval '1 day'),
    (15,'health_staff',101,NULL),(15,'teacher',102,NULL)) v(n,code,scope,ends) JOIN roles r ON r.code=v.code;
DO $$
DECLARE seen text;
BEGIN
  SELECT string_agg(p.given_name||':'||s.code, ',' ORDER BY p.given_name) INTO seen
  FROM becomuna_auth.private_message_staff(pg_temp.k(1),NULL) s JOIN persons p ON p.id=s.person_id;
  IF seen IS DISTINCT FROM 'Health:health_staff,Safeguarding:safeguarding_team,Support:support_coordinator,TeacherToo:teacher,TeachesElsewhere:health_staff' THEN
    RAISE EXCEPTION 'staff in Messages: %', seen; END IF;
  -- They can write to each other, and a teacher is never shown as safeguarding.
  SELECT relationship INTO seen FROM becomuna_auth.private_message_peers(pg_temp.k(1),pg_temp.k(10),pg_temp.k(13));
  IF seen IS DISTINCT FROM 'teacher' THEN RAISE EXCEPTION 'a teacher is shown as %', seen; END IF;
  SELECT relationship INTO seen FROM becomuna_auth.private_message_peers(pg_temp.k(1),pg_temp.k(13),pg_temp.k(10));
  IF seen IS DISTINCT FROM 'safeguarding_team' THEN RAISE EXCEPTION 'safeguarding staff are shown as %', seen; END IF;
END $$;
SET LOCAL ROLE becomuna_app;
DO $$
BEGIN
  BEGIN
    PERFORM becomuna_auth.private_message_staff(pg_temp.k(1),NULL);
    RAISE EXCEPTION 'direct app-role access to private staff projection';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.private_message_peers(pg_temp.k(1),pg_temp.k(10),pg_temp.k(13));
    RAISE EXCEPTION 'direct app-role access to private peer projection';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;
ROLLBACK;
