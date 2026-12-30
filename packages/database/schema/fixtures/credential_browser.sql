-- Disposable browser regression only, applied just before the credential
-- journey and after graduation_browser.sql. Ada finished the browser credit
-- Class. The teacher may write its award; the registrar may approve, issue and
-- withdraw it, for Ada by name. Ruth is verified for Ada's credentials.
BEGIN;
INSERT INTO roles(id,code,name) VALUES
('1000000f-0000-4000-8000-000000000021','credential_author','Credential author'),
('1000000f-0000-4000-8000-000000000022','credential_approver','Credential approver'),
('1000000f-0000-4000-8000-000000000023','credential_issuer','Credential issuer'),
('1000000f-0000-4000-8000-000000000024','credential_revoker','Credential revoker')
ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id)
SELECT gen_random_uuid(),r.id,p.id FROM roles r JOIN permissions p ON p.code=CASE r.code
  WHEN 'credential_author' THEN 'author_learning_credential'
  WHEN 'credential_approver' THEN 'approve_learning_credential'
  WHEN 'credential_issuer' THEN 'issue_learning_credential'
  WHEN 'credential_revoker' THEN 'revoke_learning_credential' END
ON CONFLICT DO NOTHING;
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
SELECT a.id::uuid,a.person::uuid,r.id,'10000001-0000-4000-8000-000000003001',now()-interval '1 hour'
FROM (VALUES
('1000000f-0000-4000-8000-000000000031','10000000-0000-4000-8000-000000001003','credential_author'),
('1000000f-0000-4000-8000-000000000032','10000000-0000-4000-8000-000000001006','credential_approver'),
('1000000f-0000-4000-8000-000000000033','10000000-0000-4000-8000-000000001006','credential_issuer'),
('1000000f-0000-4000-8000-000000000034','10000000-0000-4000-8000-000000001006','credential_revoker')
) AS a(id,person,role) JOIN roles r ON r.code=a.role;
INSERT INTO consent_scopes(id,controller_id,purpose,policy_version)
VALUES('1000000f-0000-4000-8000-000000000041','10000000-0000-4000-8000-000000000013','credential_administration','browser-v1');
INSERT INTO consents(id,subject_id,actor_id,purpose,policy_revision,decision,recorded_at,is_current,consent_scope_id)
VALUES('1000000f-0000-4000-8000-000000000042','10000000-0000-4000-8000-000000001001','10000000-0000-4000-8000-000000001001','credential_administration','browser-v1','granted',now()-interval '1 hour',true,'1000000f-0000-4000-8000-000000000041');
INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,purpose,basis,consent_id,valid_from,valid_to)
SELECT gen_random_uuid(),'10000000-0000-4000-8000-000000001001','10000000-0000-4000-8000-000000001006','1000000f-0000-4000-8000-000000000002',ra.id,rp.permission_id,
  '10000000-0000-4000-8000-000000001001','credential_administration','consent','1000000f-0000-4000-8000-000000000042',now()-interval '1 hour',now()+interval '1 day'
FROM role_assignments ra JOIN role_permissions rp ON rp.role_id=ra.role_id
WHERE ra.id IN ('1000000f-0000-4000-8000-000000000033','1000000f-0000-4000-8000-000000000034');
INSERT INTO completion_policy_versions(id,owner_id,code,revision,requires_course_completion,requires_verified_time,rules,state)
VALUES('1000000f-0000-4000-8000-000000000051','10000000-0000-4000-8000-000000000013','browser-credential',1,false,false,'{}','published');
UPDATE class_enrollments SET state='completed',ends_at=now() WHERE id='1000000f-0000-4000-8000-000000000003';
INSERT INTO class_outcomes(id,class_enrollment_id,class_id,kind,result,actor_id,decided_at,completion_policy_version_id)
VALUES('1000000f-0000-4000-8000-000000000052','1000000f-0000-4000-8000-000000000003','1000000f-0000-4000-8000-000000000001','completion','{"status":"completed"}','10000000-0000-4000-8000-000000001003',now(),'1000000f-0000-4000-8000-000000000051');
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
VALUES('1000000f-0000-4000-8000-000000000053','10000000-0000-4000-8000-000000001005','10000000-0000-4000-8000-000000001001','{"credentials":true}','10000000-0000-4000-8000-000000001006',now()-interval '1 hour');
COMMIT;
