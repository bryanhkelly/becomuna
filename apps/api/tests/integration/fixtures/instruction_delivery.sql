BEGIN;

INSERT INTO spaces(id,site_id,name,capacity,kind,status) VALUES
('f2000000-0000-4000-8000-000000000010',
 'f1000000-0000-4000-8000-000000000004',
 'WS-03 facilitated room', 2, 'classroom', 'active'),
('f2000000-0000-4000-8000-000000000011',
 'f1000000-0000-4000-8000-000000000004',
 'WS-03 zero-capacity room', 0, 'classroom', 'active');

INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at) VALUES
('f2000000-0000-4000-8000-000000000001',
 'f1000000-0000-4000-8000-000000000010',
 'WS-03 facilitated lab', 'active', 'facilitated',
 now() - interval '10 days', now() + interval '30 days'),
('f2000000-0000-4000-8000-000000000002',
 'f1000000-0000-4000-8000-000000000010',
 'WS-03 self-paced lab', 'active', 'self_paced',
 now() - interval '10 days', now() + interval '30 days'),
('f2000000-0000-4000-8000-000000000005',
 'f1000000-0000-4000-8000-000000000010',
 'WS-03 conflict lab', 'active', 'facilitated',
 now() - interval '10 days', now() + interval '30 days');

INSERT INTO class_enrollments(
 id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id
) VALUES
('f2000000-0000-4000-8000-000000000003',
 'f2000000-0000-4000-8000-000000000001',
 'f1000000-0000-4000-8000-000000000033',
 'f1000000-0000-4000-8000-000000000020',
 'active','noncredit',now() - interval '9 days',
 'f1000000-0000-4000-8000-000000000010',
 'f1000000-0000-4000-8000-000000000006'),
('f2000000-0000-4000-8000-000000000004',
 'f2000000-0000-4000-8000-000000000002',
 'f1000000-0000-4000-8000-000000000033',
 'f1000000-0000-4000-8000-000000000020',
 'active','noncredit',now() - interval '9 days',
 'f1000000-0000-4000-8000-000000000010',
 'f1000000-0000-4000-8000-000000000006'),
('f2000000-0000-4000-8000-000000000006',
 'f2000000-0000-4000-8000-000000000005',
 'f1000000-0000-4000-8000-000000000033',
 'f1000000-0000-4000-8000-000000000020',
 'active','noncredit',now() - interval '9 days',
 'f1000000-0000-4000-8000-000000000010',
 'f1000000-0000-4000-8000-000000000006');

INSERT INTO staff_assignments(id,operation_id,person_id,role,valid_from) VALUES
('f2000000-0000-4000-8000-000000000020',
 'f1000000-0000-4000-8000-000000000006',
 'f1000000-0000-4000-8000-000000000021',
 'teacher',now() - interval '20 days'),
('f2000000-0000-4000-8000-000000000021',
 'f1000000-0000-4000-8000-000000000006',
 'f1000000-0000-4000-8000-000000000026',
 'facilitator',now() - interval '20 days');

INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES
('f2000000-0000-4000-8000-000000000022',
 'f2000000-0000-4000-8000-000000000001',
 'f1000000-0000-4000-8000-000000000021',
 'teacher',now() - interval '20 days'),
('f2000000-0000-4000-8000-000000000023',
 'f2000000-0000-4000-8000-000000000005',
 'f1000000-0000-4000-8000-000000000021',
 'teacher',now() - interval '20 days');

INSERT INTO roles(id,code,name) VALUES
('f2000000-0000-4000-8000-000000000030','ws03_instruction_manager','WS-03 instruction manager');

INSERT INTO permissions(id,code) VALUES
('f2000000-0000-4000-8000-000000000031','write_catalog'),
('f2000000-0000-4000-8000-000000000032','manage_delivery'),
('f2000000-0000-4000-8000-000000000033','manage_supervision'),
('f2000000-0000-4000-8000-000000000034','manage_devices'),
('f2000000-0000-4000-8000-000000000035','write_presence'),
('f2000000-0000-4000-8000-000000000036','write_attendance')
ON CONFLICT (code) DO NOTHING;

INSERT INTO role_permissions(id,role_id,permission_id)
SELECT v.id::uuid,'f2000000-0000-4000-8000-000000000030'::uuid,p.id
FROM (VALUES
 ('f2000000-0000-4000-8000-000000000041','write_catalog'),
 ('f2000000-0000-4000-8000-000000000042','manage_delivery'),
 ('f2000000-0000-4000-8000-000000000043','manage_supervision'),
 ('f2000000-0000-4000-8000-000000000044','manage_devices'),
 ('f2000000-0000-4000-8000-000000000045','write_presence'),
 ('f2000000-0000-4000-8000-000000000046','write_attendance')
) AS v(id,code)
JOIN permissions p ON p.code=v.code;

INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
('f2000000-0000-4000-8000-000000000050',
 'f1000000-0000-4000-8000-000000000021',
 'f2000000-0000-4000-8000-000000000030',
 'f1000000-0000-4000-8000-000000000071',now() - interval '20 days'),
('f2000000-0000-4000-8000-000000000051',
 'f1000000-0000-4000-8000-000000000026',
 'f2000000-0000-4000-8000-000000000030',
 'f1000000-0000-4000-8000-000000000071',now() - interval '20 days');

INSERT INTO individual_access_grants(
 id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,
 granted_by,purpose,basis,consent_id,valid_from,valid_to
)
SELECT v.id::uuid,'f1000000-0000-4000-8000-000000000020',
 'f1000000-0000-4000-8000-000000000021',
 'f1000000-0000-4000-8000-000000000071',
 'f2000000-0000-4000-8000-000000000050',p.id,
 'f1000000-0000-4000-8000-000000000020','instruction','consent',
 'f1000000-0000-4000-8000-000000000084',
 now() - interval '1 day',now() + interval '20 days'
FROM (VALUES
 ('f2000000-0000-4000-8000-000000000052','write_presence'),
 ('f2000000-0000-4000-8000-000000000053','write_attendance')
) AS v(id,code)
JOIN permissions p ON p.code=v.code;

INSERT INTO requirements(id,owner_id,code,title) VALUES
('f2000000-0000-4000-8000-000000000060',
 'f1000000-0000-4000-8000-000000000001',
 'ws03-supervision','WS-03 supervision eligibility');

INSERT INTO requirement_versions(id,requirement_id,revision,criteria,state) VALUES
('f2000000-0000-4000-8000-000000000061',
 'f2000000-0000-4000-8000-000000000060',1,'{}','published');

INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES
('f2000000-0000-4000-8000-000000000062',
 'f1000000-0000-4000-8000-000000000001',
 'ws03/supervision-evidence.pdf','application/pdf',
 '0000000000000000000000000000000000000000000000000000000000000000','owned');

INSERT INTO documents(id,owner_id,title,classification) VALUES
('f2000000-0000-4000-8000-000000000063',
 'f1000000-0000-4000-8000-000000000001',
 'WS-03 eligibility evidence','restricted');

INSERT INTO document_versions(id,document_id,revision,asset_id,digest) VALUES
('f2000000-0000-4000-8000-000000000064',
 'f2000000-0000-4000-8000-000000000063',1,
 'f2000000-0000-4000-8000-000000000062',
 '0000000000000000000000000000000000000000000000000000000000000000');

INSERT INTO staffing_eligibility_decisions(
 id,staff_assignment_id,requirement_version_id,evaluated_by,evidence_id,
 decision,evaluated_at,valid_to,is_current
) VALUES
('f2000000-0000-4000-8000-000000000070',
 'f2000000-0000-4000-8000-000000000020',
 'f2000000-0000-4000-8000-000000000061',
 'f1000000-0000-4000-8000-000000000021',
 'f2000000-0000-4000-8000-000000000064',
 'eligible',now() - interval '10 days',NULL,true),
('f2000000-0000-4000-8000-000000000071',
 'f2000000-0000-4000-8000-000000000021',
 'f2000000-0000-4000-8000-000000000061',
 'f1000000-0000-4000-8000-000000000021',
 'f2000000-0000-4000-8000-000000000064',
 'eligible',now() - interval '10 days',NULL,true);

INSERT INTO site_device_policies(
 id,site_id,revision,shared_device_required,managed_assessments_required,
 idle_timeout_minutes,allowed_categories,approved_by,valid_from
) VALUES
('f2000000-0000-4000-8000-000000000080',
 'f1000000-0000-4000-8000-000000000004',1,true,true,
 10,'["tablet"]','f1000000-0000-4000-8000-000000000021',
 now() - interval '10 days');

INSERT INTO pickup_authorizations(
 id,dependent_id,collector_id,guardian_authority_id,valid_from
) VALUES
('f2000000-0000-4000-8000-000000000090',
 'f1000000-0000-4000-8000-000000000020',
 'f1000000-0000-4000-8000-000000000022',
 'f1000000-0000-4000-8000-000000000054',
 now() - interval '10 days');

-- A separate grant for the same parties is revoked through the Identity API
-- during the pickup journey. The original pickup authorization stays valid.
INSERT INTO guardian_authorities(
 id,guardian_id,dependent_id,scope,verified_by,valid_from
) VALUES
('f2000000-0000-4000-8000-000000000091',
 'f1000000-0000-4000-8000-000000000022',
 'f1000000-0000-4000-8000-000000000020',
 '{"custody":true}',
 'f1000000-0000-4000-8000-000000000021',
 now() - interval '10 days');

INSERT INTO pickup_authorizations(
 id,dependent_id,collector_id,guardian_authority_id,valid_from
) VALUES
('f2000000-0000-4000-8000-000000000092',
 'f1000000-0000-4000-8000-000000000020',
 'f1000000-0000-4000-8000-000000000022',
 'f2000000-0000-4000-8000-000000000091',
 now() - interval '9 days');

COMMIT;
