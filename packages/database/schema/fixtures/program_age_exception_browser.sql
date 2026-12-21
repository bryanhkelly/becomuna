-- Disposable browser regression only. A grades 6-8 program of Harbor
-- (organization 0013) that allows age exceptions, with one Class at Harbor
-- Hall (the site leader's site), and an adult learner, Jordan Rivers, who
-- is outside its ages. The registrar requests an exception; the site leader
-- approves it; the enrollment then succeeds.
BEGIN;

INSERT INTO programs(id,publisher_id,title,status)
VALUES('10000010-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000013','Browser young makers','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state)
VALUES('10000010-0000-4000-8000-000000000002','10000010-0000-4000-8000-000000000001',1,'Synthetic browser acceptance','{}','draft');
INSERT INTO program_version_settings(program_version_id,organization_id,audience,minor_basis,minor_bands,min_age,age_exceptions_allowed,created_by,updated_by)
VALUES('10000010-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000013','minors','grade','{grade_6_8}',0,true,
  '10000000-0000-4000-8000-000000001007','10000000-0000-4000-8000-000000001007');
INSERT INTO offerings(id,program_id,title,status)
VALUES('10000010-0000-4000-8000-000000000003','10000010-0000-4000-8000-000000000001','Young makers offering','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state,published_at)
VALUES('10000010-0000-4000-8000-000000000004','10000010-0000-4000-8000-000000000003','10000010-0000-4000-8000-000000000002',1,'{}','published',now()-interval '2 days');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at,ends_at)
VALUES('10000010-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000003001','10000010-0000-4000-8000-000000000004','Browser young makers','active',now()-interval '1 day',now()+interval '30 days');
INSERT INTO deployment_sites(id,deployment_id,site_id)
VALUES('10000010-0000-4000-8000-000000000006','10000010-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000002001');
INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state,deployment_id)
VALUES('10000010-0000-4000-8000-000000000007','10000000-0000-4000-8000-000000003001','10000000-0000-4000-8000-000000000013','program',now()-interval '2 days','approved','10000010-0000-4000-8000-000000000005');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at)
VALUES('10000010-0000-4000-8000-000000000008','10000010-0000-4000-8000-000000000005','Young makers lab','active','onsite',now()-interval '1 day',now()+interval '30 days');
INSERT INTO entity_refs(id,class_id,kind)
VALUES('10000010-0000-4000-8000-000000000009','10000010-0000-4000-8000-000000000008','class');
INSERT INTO registration_windows(id,deployment_id,class_id,opens_at,audience,eligibility,state)
VALUES('10000010-0000-4000-8000-000000000015','10000010-0000-4000-8000-000000000005','10000010-0000-4000-8000-000000000008',now()-interval '2 days','open','{}','open');

-- Jordan Rivers is 30: a learner of Harbor's operation, outside grades 6-8.
INSERT INTO persons(id,given_name,family_name,status)
VALUES('10000010-0000-4000-8000-000000000010','Jordan','Rivers','active');
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date)
VALUES('10000010-0000-4000-8000-000000000011','10000010-0000-4000-8000-000000000010','10000000-0000-4000-8000-000000003001','Jordan Rivers',(now()-interval '30 years')::date);
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
SELECT '10000010-0000-4000-8000-000000000012','10000010-0000-4000-8000-000000000010',
  becomuna_auth.staff_role('learner','operation'),r.id,now()-interval '1 day'
FROM entity_refs r WHERE r.kind='operation' AND r.operation_id='10000000-0000-4000-8000-000000003001';
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at)
VALUES('10000010-0000-4000-8000-000000000013','10000010-0000-4000-8000-000000000010','10000010-0000-4000-8000-000000000005','active',now()-interval '1 hour');

COMMIT;
