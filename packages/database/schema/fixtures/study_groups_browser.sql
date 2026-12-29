-- Disposable browser regression only. The canonical synthetic personas already
-- exist; the fixture adds a single real native Class and active placement.
BEGIN;
INSERT INTO programs(id,publisher_id,title,status)
VALUES('1000000b-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000013','Browser group practice','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state,published_at)
VALUES('1000000b-0000-4000-8000-000000000002','1000000b-0000-4000-8000-000000000001',1,'Synthetic browser acceptance','{}','published',now()-interval '2 days');
INSERT INTO offerings(id,program_id,title,status)
VALUES('1000000b-0000-4000-8000-000000000003','1000000b-0000-4000-8000-000000000001','Group practice offering','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state,published_at)
VALUES('1000000b-0000-4000-8000-000000000004','1000000b-0000-4000-8000-000000000003','1000000b-0000-4000-8000-000000000002',1,'{}','published',now()-interval '2 days');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at,ends_at)
VALUES('1000000b-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000003001','1000000b-0000-4000-8000-000000000004','Browser group practice','active',now()-interval '1 day',now()+interval '30 days');
INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id)
VALUES('1000000b-0000-4000-8000-000000000006','10000000-0000-4000-8000-000000003001','10000000-0000-4000-8000-000000000013','program',now()-interval '2 days','approved','1000000b-0000-4000-8000-000000000005');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at)
VALUES('1000000b-0000-4000-8000-000000000007','1000000b-0000-4000-8000-000000000005','Browser study groups Class','active','online_live',now()-interval '1 day',now()+interval '30 days');
INSERT INTO entity_refs(id,class_id,kind)
VALUES('1000000b-0000-4000-8000-000000000008','1000000b-0000-4000-8000-000000000007','class');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at)
VALUES('1000000b-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000001001','1000000b-0000-4000-8000-000000000005','active',now()-interval '1 hour');
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
VALUES('1000000b-0000-4000-8000-00000000000a','1000000b-0000-4000-8000-000000000007','1000000b-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000001001','active','noncredit',now()-interval '1 hour','1000000b-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000003001');
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from)
VALUES('1000000b-0000-4000-8000-00000000000b','1000000b-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000001003','teacher',now()-interval '1 hour');
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date)
VALUES('1000000b-0000-4000-8000-00000000000c','10000000-0000-4000-8000-000000001001','10000000-0000-4000-8000-000000003001','Ada Learner','2000-01-01')
ON CONFLICT(person_id,operation_id) DO UPDATE SET birth_date=excluded.birth_date;
INSERT INTO registration_windows(id,deployment_id,class_id,opens_at,audience,eligibility,state)
VALUES('1000000b-0000-4000-8000-00000000000d','1000000b-0000-4000-8000-000000000005','1000000b-0000-4000-8000-000000000007',now()-interval '2 days','open','{}','open');
-- The class roster lists only learners the teacher may read under an explicit
-- grant with a legal basis. Record the synthetic learner's instruction consent
-- and the teacher's class-scoped read_learner grant so the roster is populated.
INSERT INTO consent_scopes(id,controller_id,purpose,policy_version)
VALUES('1000000b-0000-4000-8000-00000000000e','10000000-0000-4000-8000-000000000013','instruction','2026-01');
INSERT INTO consents(id,subject_id,actor_id,purpose,policy_revision,decision,recorded_at,is_current,consent_scope_id)
VALUES('1000000b-0000-4000-8000-00000000000f','10000000-0000-4000-8000-000000001001','10000000-0000-4000-8000-000000001001','instruction','2026-01','granted',now()-interval '1 hour',true,'1000000b-0000-4000-8000-00000000000e');
INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,purpose,basis,consent_id,valid_from,valid_to)
SELECT '1000000b-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000001001','10000000-0000-4000-8000-000000001003',
  '1000000b-0000-4000-8000-000000000008','10000006-0000-4000-8000-000000001003',p.id,
  '10000000-0000-4000-8000-000000001001','instruction','consent','1000000b-0000-4000-8000-00000000000f',
  now()-interval '1 hour',now()+interval '30 days'
FROM permissions p WHERE p.code='read_learner';
-- Hosted video for the class's organization. The browser never opens a room, so
-- no provider is called.
INSERT INTO provider_connections(id,owner_id,provider,account_key,credential_reference,state,scopes,authorized_by,authorized_at)
VALUES('1000000b-0000-4000-8000-000000000011','10000000-0000-4000-8000-000000000013','native','browser-regression','browser-regression','active','[]',
  '10000000-0000-4000-8000-000000001003',now());
-- Only synthetic role assignments are affected. Production policy is unchanged.
SELECT becomuna_auth.ensure_role_permission(ra.role_id,'manage_delivery')
FROM role_assignments ra WHERE ra.id='10000006-0000-4000-8000-000000001003';
COMMIT;
