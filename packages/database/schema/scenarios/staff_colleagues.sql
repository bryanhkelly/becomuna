-- Staff of one organization see each other in People; nobody else does. Fixtures roll back.
BEGIN;
INSERT INTO organizations(id,name,status) VALUES
  ('f2000000-0000-4000-8000-000000000001','Staff fixture','active'),
  ('f2000000-0000-4000-8000-000000000002','Other fixture','active');
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
  ('f2000000-0000-4000-8000-000000000003','Fixture hall','physical','UTC','active','f2000000-0000-4000-8000-000000000001');
INSERT INTO entity_refs(id,organization_id,site_id,kind) VALUES
  ('f2000000-0000-4000-8000-000000000005','f2000000-0000-4000-8000-000000000001',NULL,'organization'),
  ('f2000000-0000-4000-8000-000000000006',NULL,'f2000000-0000-4000-8000-000000000003','site'),
  ('f2000000-0000-4000-8000-000000000007','f2000000-0000-4000-8000-000000000002',NULL,'organization');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f2000000-0000-4000-8000-000000000010','Admin','Fixture','active'),
  ('f2000000-0000-4000-8000-000000000011','Leader','Fixture','active'),
  ('f2000000-0000-4000-8000-000000000012','Teacher','Fixture','active'),
  ('f2000000-0000-4000-8000-000000000013','Learner','Fixture','active'),
  ('f2000000-0000-4000-8000-000000000014','Guardian','Fixture','active'),
  ('f2000000-0000-4000-8000-000000000015','Offered','Fixture','active'),
  ('f2000000-0000-4000-8000-000000000016','Former','Fixture','active'),
  ('f2000000-0000-4000-8000-000000000017','Elsewhere','Fixture','active');
INSERT INTO roles(id,code,name)
  SELECT gen_random_uuid(), code, code FROM unnest(ARRAY['organization_administrator','site_leader',
    'registrar','teacher','learner','guardian']) AS code
  ON CONFLICT (code) DO NOTHING;
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from,valid_to)
  SELECT gen_random_uuid(), v.person::uuid, r.id, v.scope::uuid, v.starts, v.ends
  FROM (VALUES
    ('f2000000-0000-4000-8000-000000000010','organization_administrator','f2000000-0000-4000-8000-000000000005',now()-interval '1 day',NULL::timestamptz),
    ('f2000000-0000-4000-8000-000000000011','site_leader','f2000000-0000-4000-8000-000000000006',now()-interval '1 day',NULL::timestamptz),
    ('f2000000-0000-4000-8000-000000000012','teacher','f2000000-0000-4000-8000-000000000006',now()-interval '1 day',NULL::timestamptz),
    ('f2000000-0000-4000-8000-000000000013','learner','f2000000-0000-4000-8000-000000000006',now()-interval '1 day',NULL::timestamptz),
    ('f2000000-0000-4000-8000-000000000014','guardian','f2000000-0000-4000-8000-000000000005',now()-interval '1 day',NULL::timestamptz),
    ('f2000000-0000-4000-8000-000000000015','teacher','f2000000-0000-4000-8000-000000000006','infinity'::timestamptz,NULL::timestamptz),
    ('f2000000-0000-4000-8000-000000000016','registrar','f2000000-0000-4000-8000-000000000005',now()-interval '2 days',now()-interval '1 day'),
    ('f2000000-0000-4000-8000-000000000017','teacher','f2000000-0000-4000-8000-000000000007',now()-interval '1 day',NULL::timestamptz)
  ) AS v(person, code, scope, starts, ends)
  JOIN roles r ON r.code = v.code;
SET LOCAL ROLE becomuna_app;
DO $$
DECLARE
  expected record;
  seen text;
BEGIN
  FOR expected IN SELECT * FROM (VALUES
    ('f2000000-0000-4000-8000-000000000012', 'Admin organization_administrator,Leader site_leader'),
    ('f2000000-0000-4000-8000-000000000011', 'Admin organization_administrator,Teacher teacher'),
    ('f2000000-0000-4000-8000-000000000010', 'Leader site_leader,Teacher teacher'),
    ('f2000000-0000-4000-8000-000000000013', NULL),
    ('f2000000-0000-4000-8000-000000000014', NULL),
    ('f2000000-0000-4000-8000-000000000015', NULL),
    ('f2000000-0000-4000-8000-000000000016', NULL),
    ('f2000000-0000-4000-8000-000000000017', NULL)
  ) AS v(person, people) LOOP
    PERFORM set_config('becomuna.actor_person_id', expected.person, true);
    SELECT string_agg(given_name || ' ' || relationship, ',' ORDER BY given_name) INTO seen
      FROM becomuna_auth.my_people() WHERE circle_kind = 'organization';
    IF seen IS DISTINCT FROM expected.people THEN
      RAISE EXCEPTION 'staff circle for %: expected %, saw %', expected.person, expected.people, seen;
    END IF;
    IF EXISTS (SELECT 1 FROM becomuna_auth.my_people()
      WHERE circle_kind = 'organization'
        AND (shared IS NOT NULL OR message_class_id IS NOT NULL OR circle_id <> 'f2000000-0000-4000-8000-000000000001')) THEN
      RAISE EXCEPTION 'staff circle carries more than names and roles';
    END IF;
  END LOOP;
  -- The circle is not the directory.
  PERFORM set_config('becomuna.actor_person_id', 'f2000000-0000-4000-8000-000000000012', true);
  IF becomuna_auth.my_people_destinations()->'organizations' <> '[]'::jsonb THEN
    RAISE EXCEPTION 'a teacher gained the organization directory';
  END IF;
END $$;
ROLLBACK;
