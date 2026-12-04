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

COMMIT;
