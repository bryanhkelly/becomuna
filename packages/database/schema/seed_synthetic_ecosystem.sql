-- Deterministic, fictional product ecosystem for API/design/acceptance use.
-- Safe to replay only in a disposable or explicitly provisioned integration database.
BEGIN;

INSERT INTO organizations(id,name,legal_name,status) VALUES
  ('10000000-0000-4000-8000-000000000001','Becomuna Platform','Becomuna Foundation','active'),
  ('10000000-0000-4000-8000-000000000011','North National Denomination','North National Denomination','active'),
  ('10000000-0000-4000-8000-000000000012','Harbor Regional Network','Harbor Regional Network','active'),
  ('10000000-0000-4000-8000-000000000013','Harbor Learning Center','Harbor Learning Center','active'),
  ('10000000-0000-4000-8000-000000000014','Open Fields Licensed School','Open Fields Licensed School','active'),
  ('10000000-0000-4000-8000-000000000015','Community Workforce Center','Community Workforce Center','active'),
  ('10000000-0000-4000-8000-000000000016','Northbridge Independent Provider','Northbridge Independent Provider','active'),
  ('10000000-0000-4000-8000-000000000017','Common Good Corporate Sponsor','Common Good Corporate Sponsor','active'),
  ('10000000-0000-4000-8000-000000000018','Northstar Curriculum Publisher','Northstar Curriculum Publisher','active'),
  ('10000000-0000-4000-8000-000000000099','Unrelated Synthetic Tenant','Unrelated Synthetic Tenant','active')
ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,status=EXCLUDED.status;

INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('10000000-0000-4000-8000-000000001001','Ada','Learner','active'),
  ('10000000-0000-4000-8000-000000001002','Milo','Learner','active'),
  ('10000000-0000-4000-8000-000000001003','Grace','Teacher','active'),
  ('10000000-0000-4000-8000-000000001004','Sam','Facilitator','active'),
  ('10000000-0000-4000-8000-000000001005','Ruth','Guardian','active'),
  ('10000000-0000-4000-8000-000000001006','Reese','Registrar','active'),
  ('10000000-0000-4000-8000-000000001007','Lee','Site Leader','active'),
  ('10000000-0000-4000-8000-000000001008','Pat','Partner Operator','active'),
  ('10000000-0000-4000-8000-000000001009','Alex','Platform Administrator','active'),
  ('10000000-0000-4000-8000-000000001010','Uma','Unrelated Tenant Admin','active')
ON CONFLICT(id) DO UPDATE SET given_name=EXCLUDED.given_name,family_name=EXCLUDED.family_name,status=EXCLUDED.status;

INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
  ('10000000-0000-4000-8000-000000002001','Harbor Hall','physical','America/Los_Angeles','active','10000000-0000-4000-8000-000000000013'),
  ('10000000-0000-4000-8000-000000002002','Open Fields Campus','physical','America/Chicago','active','10000000-0000-4000-8000-000000000014'),
  ('10000000-0000-4000-8000-000000002003','Community Skills Lab','physical','America/New_York','active','10000000-0000-4000-8000-000000000015'),
  ('10000000-0000-4000-8000-000000002004','Northbridge Online','virtual','America/Denver','active','10000000-0000-4000-8000-000000000016')
ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,status=EXCLUDED.status;

INSERT INTO operations(id,operator_id,name,kind,status) VALUES
  ('10000000-0000-4000-8000-000000003001','10000000-0000-4000-8000-000000000013','Harbor Learning Center','community_learning','active'),
  ('10000000-0000-4000-8000-000000003002','10000000-0000-4000-8000-000000000014','Open Fields School','school','active'),
  ('10000000-0000-4000-8000-000000003003','10000000-0000-4000-8000-000000000015','Community Workforce Operation','workforce_training','active'),
  ('10000000-0000-4000-8000-000000003004','10000000-0000-4000-8000-000000000016','Northbridge Online Learning','online_learning','active')
ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,status=EXCLUDED.status;

INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
  ('10000000-0000-4000-8000-000000004001','10000000-0000-4000-8000-000000003001','10000000-0000-4000-8000-000000002001',now()),
  ('10000000-0000-4000-8000-000000004002','10000000-0000-4000-8000-000000003002','10000000-0000-4000-8000-000000002002',now()),
  ('10000000-0000-4000-8000-000000004003','10000000-0000-4000-8000-000000003003','10000000-0000-4000-8000-000000002003',now()),
  ('10000000-0000-4000-8000-000000004004','10000000-0000-4000-8000-000000003004','10000000-0000-4000-8000-000000002004',now())
ON CONFLICT(id) DO NOTHING;

DO $$
BEGIN
  IF (SELECT count(*) FROM organizations WHERE id::text LIKE '10000000-%') <> 10
     OR (SELECT count(*) FROM persons WHERE id::text LIKE '10000000-%') <> 10
     OR (SELECT count(*) FROM sites WHERE id::text LIKE '10000000-%') <> 4
     OR (SELECT count(*) FROM operations WHERE id::text LIKE '10000000-%') <> 4
     OR (SELECT count(*) FROM operation_sites WHERE id::text LIKE '10000000-%') <> 4 THEN
    RAISE EXCEPTION 'synthetic ecosystem seed verification failed';
  END IF;
END
$$;

-- Operation calendars are structural prerequisites for scheduled classes.
-- Provision only the four explicitly fictional operations. Preserve existing
-- calendars, including their timezone and historical event references.
INSERT INTO calendars(id,operation_id,name,timezone)
SELECT ('1000000a' || substr(o.id::text,9))::uuid,o.id,
       o.name || ' calendar',s.timezone
FROM operations o
JOIN operation_sites os ON os.operation_id=o.id
JOIN sites s ON s.id=os.site_id
WHERE o.id IN (
  '10000000-0000-4000-8000-000000003001',
  '10000000-0000-4000-8000-000000003002',
  '10000000-0000-4000-8000-000000003003',
  '10000000-0000-4000-8000-000000003004'
)
AND (o.id,os.id) IN (
  ('10000000-0000-4000-8000-000000003001'::uuid,'10000000-0000-4000-8000-000000004001'::uuid),
  ('10000000-0000-4000-8000-000000003002'::uuid,'10000000-0000-4000-8000-000000004002'::uuid),
  ('10000000-0000-4000-8000-000000003003'::uuid,'10000000-0000-4000-8000-000000004003'::uuid),
  ('10000000-0000-4000-8000-000000003004'::uuid,'10000000-0000-4000-8000-000000004004'::uuid)
)
AND NOT EXISTS (SELECT 1 FROM calendars c WHERE c.operation_id=o.id)
ON CONFLICT DO NOTHING;

DO $$
BEGIN
  IF (SELECT count(*) FROM operations o
      WHERE o.id IN (
        '10000000-0000-4000-8000-000000003001',
        '10000000-0000-4000-8000-000000003002',
        '10000000-0000-4000-8000-000000003003',
        '10000000-0000-4000-8000-000000003004'
      )
      AND EXISTS (SELECT 1 FROM calendars c WHERE c.operation_id=o.id)) <> 4 THEN
    RAISE EXCEPTION 'synthetic operation calendar bootstrap verification failed';
  END IF;
END
$$;

-- Bootstrap directory references are prerequisites for role-scoped API access.
-- Existing API-created references and ownership links are preserved.
-- 10000001 and 10000002 are reserved for these deterministic seed links.
INSERT INTO entity_refs(id,organization_id,kind)
SELECT ('10000001' || substr(o.id::text,9))::uuid,o.id,'organization'
FROM organizations o
WHERE o.id::text LIKE '10000000-%'
  AND NOT EXISTS (SELECT 1 FROM entity_refs r WHERE r.organization_id=o.id)
ON CONFLICT DO NOTHING;

INSERT INTO entity_refs(id,operation_id,kind)
SELECT ('10000001' || substr(o.id::text,9))::uuid,o.id,'operation'
FROM operations o
WHERE o.id::text LIKE '10000000-%'
  AND NOT EXISTS (SELECT 1 FROM entity_refs r WHERE r.operation_id=o.id)
ON CONFLICT DO NOTHING;

INSERT INTO entity_refs(id,site_id,kind)
SELECT ('10000001' || substr(s.id::text,9))::uuid,s.id,'site'
FROM sites s
WHERE s.id::text LIKE '10000000-%'
  AND NOT EXISTS (SELECT 1 FROM entity_refs r WHERE r.site_id=s.id)
ON CONFLICT DO NOTHING;

INSERT INTO site_organizations(id,site_id,organization_id,role,valid_from)
SELECT ('10000002' || substr(s.id::text,9))::uuid,s.id,s.owner_id,'owner',s.created_at
FROM sites s
WHERE s.id::text LIKE '10000000-%'
  AND NOT EXISTS (
    SELECT 1 FROM site_organizations l
    WHERE l.site_id=s.id AND l.organization_id=s.owner_id
      AND l.role='owner' AND l.valid_to IS NULL
  )
ON CONFLICT DO NOTHING;

DO $$
BEGIN
  IF (SELECT count(*) FROM organizations o JOIN entity_refs r ON r.organization_id=o.id
      WHERE o.id::text LIKE '10000000-%' AND r.kind='organization') <> 10
     OR (SELECT count(*) FROM operations o JOIN entity_refs r ON r.operation_id=o.id
         WHERE o.id::text LIKE '10000000-%' AND r.kind='operation') <> 4
     OR (SELECT count(*) FROM sites s JOIN entity_refs r ON r.site_id=s.id
         WHERE s.id::text LIKE '10000000-%' AND r.kind='site') <> 4
     OR (SELECT count(*) FROM sites s WHERE s.id::text LIKE '10000000-%'
         AND EXISTS (SELECT 1 FROM site_organizations l WHERE l.site_id=s.id
                     AND l.organization_id=s.owner_id AND l.role='owner'
                     AND l.valid_to IS NULL)) <> 4 THEN
    RAISE EXCEPTION 'synthetic ecosystem directory bootstrap verification failed';
  END IF;
END
$$;

-- Pending accounts only: no verified identity, active role, or login session
-- is manufactured. The reserved prefixes are separate from the directory IDs.
INSERT INTO accounts(id,status)
SELECT ('10000003' || substr(p.id::text,9))::uuid,'pending'
FROM persons p
WHERE p.id::text LIKE '10000000-%'
  AND NOT EXISTS (
    SELECT 1 FROM account_person_grants g
    WHERE g.person_id=p.id AND g.grant_kind='self' AND g.revoked_at IS NULL
  )
ON CONFLICT DO NOTHING;

INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
SELECT ('10000004' || substr(p.id::text,9))::uuid,a.id,p.id,'self',p.created_at
FROM persons p
JOIN accounts a ON a.id=('10000003' || substr(p.id::text,9))::uuid
WHERE p.id::text LIKE '10000000-%'
  AND a.status='pending'
  AND NOT EXISTS (
    SELECT 1 FROM account_person_grants g
    WHERE g.person_id=p.id AND g.grant_kind='self' AND g.revoked_at IS NULL
  )
ON CONFLICT DO NOTHING;

INSERT INTO person_contacts(id,person_id,kind,value)
SELECT ('10000005' || substr(p.id::text,9))::uuid,p.id,'email',
       'persona-' || right(p.id::text,12) || '@example.invalid'
FROM persons p
WHERE p.id::text LIKE '10000000-%'
  AND NOT EXISTS (
    SELECT 1 FROM person_contacts c WHERE c.person_id=p.id AND c.kind='email'
  )
ON CONFLICT DO NOTHING;

DO $$
BEGIN
  IF (SELECT count(*) FROM persons p WHERE p.id::text LIKE '10000000-%'
      AND EXISTS (SELECT 1 FROM account_person_grants g
                  JOIN accounts a ON a.id=g.account_id
                  WHERE g.person_id=p.id AND g.grant_kind='self'
                    AND g.revoked_at IS NULL)) <> 10
     OR (SELECT count(*) FROM persons p WHERE p.id::text LIKE '10000000-%'
         AND EXISTS (SELECT 1 FROM person_contacts c
                     WHERE c.person_id=p.id AND c.kind='email')) <> 10 THEN
    RAISE EXCEPTION 'synthetic ecosystem pending account bootstrap verification failed';
  END IF;
END
$$;

-- The permanent personas predate the invitation operation. Provision only
-- pending assignments, equivalent to invite_staff's unaccepted state.
-- No active authority is introduced by this seed.
DO $$
DECLARE
  persona record;
  role_key uuid;
  scope_ref uuid;
  teacher_role uuid;
  registrar_role uuid;
  permission_code text;
BEGIN
  -- staff_role expects an existing teacher definition. Match the retained
  -- foundation fixture's teacher permissions, only when the role is absent.
  SELECT id INTO teacher_role FROM roles WHERE code='teacher';
  IF teacher_role IS NULL THEN
    teacher_role := becomuna_auth.ensure_role('teacher','Teacher');
    FOREACH permission_code IN ARRAY ARRAY[
      'read_learner','read_gradebook','write_gradebook',
      'read_submission','write_conference'
    ] LOOP
      PERFORM becomuna_auth.ensure_role_permission(teacher_role,permission_code);
    END LOOP;
  END IF;

  registrar_role := becomuna_auth.ensure_role('registrar','Registrar');
  FOREACH permission_code IN ARRAY ARRAY[
    'read_academic_record','issue_academic_record','read_attendance',
    'write_attendance','read_custody_status','write_safeguarding',
    'read_safeguarding','write_student_health','read_student_health',
    'write_student_support','read_student_support'
  ] LOOP
    PERFORM becomuna_auth.ensure_role_permission(registrar_role,permission_code);
  END LOOP;

  FOR persona IN
    SELECT * FROM (VALUES
      ('10000000-0000-4000-8000-000000001001'::uuid,'learner','operation','10000000-0000-4000-8000-000000003001'::uuid),
      ('10000000-0000-4000-8000-000000001002'::uuid,'learner','operation','10000000-0000-4000-8000-000000003002'::uuid),
      ('10000000-0000-4000-8000-000000001003'::uuid,'teacher','operation','10000000-0000-4000-8000-000000003001'::uuid),
      ('10000000-0000-4000-8000-000000001004'::uuid,'room_facilitator','site','10000000-0000-4000-8000-000000002001'::uuid),
      ('10000000-0000-4000-8000-000000001005'::uuid,'guardian','organization','10000000-0000-4000-8000-000000000013'::uuid),
      ('10000000-0000-4000-8000-000000001006'::uuid,'registrar','organization','10000000-0000-4000-8000-000000000013'::uuid),
      ('10000000-0000-4000-8000-000000001007'::uuid,'site_leader','site','10000000-0000-4000-8000-000000002001'::uuid),
      ('10000000-0000-4000-8000-000000001008'::uuid,'partner_administrator','organization','10000000-0000-4000-8000-000000000016'::uuid),
      ('10000000-0000-4000-8000-000000001009'::uuid,'organization_administrator','organization','10000000-0000-4000-8000-000000000001'::uuid),
      ('10000000-0000-4000-8000-000000001010'::uuid,'organization_administrator','organization','10000000-0000-4000-8000-000000000099'::uuid)
    ) AS p(person_id,role_code,scope_kind,scope_id)
  LOOP
    -- Do not change an already established or revoked assignment.
    IF EXISTS (
      SELECT 1 FROM role_assignments
      WHERE id=('10000006' || substr(persona.person_id::text,9))::uuid
    ) THEN
      CONTINUE;
    END IF;
    IF NOT EXISTS (
      SELECT 1 FROM account_person_grants g JOIN accounts a ON a.id=g.account_id
      WHERE g.person_id=persona.person_id AND g.grant_kind='self'
        AND g.revoked_at IS NULL AND a.status='pending'
        AND NOT EXISTS (SELECT 1 FROM auth_identities i WHERE i.account_id=a.id)
    ) THEN
      RAISE EXCEPTION 'synthetic pending persona required';
    END IF;
    role_key := becomuna_auth.staff_role(persona.role_code,persona.scope_kind);
    SELECT id INTO STRICT scope_ref FROM entity_refs
    WHERE kind=persona.scope_kind
      AND COALESCE(organization_id,operation_id,site_id)=persona.scope_id;
    INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
    VALUES (('10000006' || substr(persona.person_id::text,9))::uuid,
            persona.person_id,role_key,scope_ref,'infinity');
  END LOOP;
END
$$;

-- Becomuna Platform is the platform organization (0152).
UPDATE organizations SET is_platform = true
WHERE id = '10000000-0000-4000-8000-000000000001' AND NOT is_platform;

-- Alex is the disposable Platform Super Administrator and can establish
-- organizations and administer global account state after accepting this role.
-- The platform scope anchors the global permission on the Becomuna Platform.
-- Never restore an accepted or revoked assignment on seed replay.
DO $$
DECLARE
  platform_role uuid;
  platform_ref uuid;
BEGIN
  platform_role := becomuna_auth.ensure_role(
    'platform_operator',
    'Platform Super Administrator'
  );
  PERFORM becomuna_auth.ensure_role_permission(
    platform_role,
    'establish_organization'
  );
  PERFORM becomuna_auth.ensure_role_permission(
    platform_role,
    'administer_accounts'
  );
  SELECT id INTO STRICT platform_ref
  FROM entity_refs
  WHERE kind='organization'
    AND organization_id='10000000-0000-4000-8000-000000000001';
  INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
  VALUES (
    '10000008-0000-4000-8000-000000001009',
    '10000000-0000-4000-8000-000000001009',
    platform_role,
    platform_ref,
    'infinity'
  )
  ON CONFLICT DO NOTHING;
END
$$;

-- Alex can administer the explicitly named synthetic organizations after
-- accepting these invitations. The unrelated tenant remains out of scope.
-- Never restore an accepted or revoked assignment on seed replay.
DO $$
DECLARE
  admin_role uuid;
BEGIN
  admin_role := becomuna_auth.staff_role('organization_administrator','organization');
  INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
  SELECT ('10000007' || substr(o.id::text,9))::uuid,
         '10000000-0000-4000-8000-000000001009'::uuid,
         admin_role,r.id,'infinity'
  FROM organizations o
  JOIN entity_refs r ON r.organization_id=o.id AND r.kind='organization'
  WHERE o.id IN (
    '10000000-0000-4000-8000-000000000011',
    '10000000-0000-4000-8000-000000000012',
    '10000000-0000-4000-8000-000000000013',
    '10000000-0000-4000-8000-000000000014',
    '10000000-0000-4000-8000-000000000015',
    '10000000-0000-4000-8000-000000000016',
    '10000000-0000-4000-8000-000000000017',
    '10000000-0000-4000-8000-000000000018'
  )
  ON CONFLICT DO NOTHING;
  IF (SELECT count(*) FROM role_assignments
      WHERE id::text LIKE '10000007-%'
        AND person_id='10000000-0000-4000-8000-000000001009'
        AND role_id=admin_role) <> 8 THEN
    RAISE EXCEPTION 'synthetic administrator scope bootstrap verification failed';
  END IF;
END
$$;

COMMIT;
