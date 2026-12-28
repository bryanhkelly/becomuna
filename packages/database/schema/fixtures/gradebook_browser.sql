-- Disposable browser regression only, applied just before the gradebook
-- journey. Two Classes of the study-groups deployment that the teacher
-- persona teaches: "Browser gradebook Class", with Ada (persona
-- learner-harbor) and Theo Minor, whose guardian is Ruth, and "Browser
-- institution Class", whose grading policy the registrar publishes.
-- An essay and a quiz are already past due, which no command can create.
BEGIN;
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at) VALUES
  ('1000000e-0000-4000-8000-000000000001','1000000b-0000-4000-8000-000000000005','Browser gradebook Class','active','onsite',now()-interval '1 day',now()+interval '30 days'),
  ('1000000e-0000-4000-8000-000000000002','1000000b-0000-4000-8000-000000000005','Browser institution Class','active','onsite',now()-interval '1 day',now()+interval '30 days');
INSERT INTO entity_refs(id,class_id,kind) VALUES
  ('1000000e-0000-4000-8000-000000000003','1000000e-0000-4000-8000-000000000001','class'),
  ('1000000e-0000-4000-8000-000000000004','1000000e-0000-4000-8000-000000000002','class');
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES
  ('1000000e-0000-4000-8000-000000000005','1000000e-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000001003','teacher',now()-interval '1 hour'),
  ('1000000e-0000-4000-8000-000000000006','1000000e-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000001003','teacher',now()-interval '1 hour');
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id) VALUES
  ('1000000e-0000-4000-8000-000000000010','1000000e-0000-4000-8000-000000000001','1000000b-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000001001','active','noncredit',now()-interval '20 days','1000000b-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000003001'),
  ('1000000e-0000-4000-8000-000000000011','1000000e-0000-4000-8000-000000000001','1000000d-0000-4000-8000-000000000072','1000000d-0000-4000-8000-000000000070','active','noncredit',now()-interval '20 days','1000000b-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000003001'),
  ('1000000e-0000-4000-8000-000000000012','1000000e-0000-4000-8000-000000000002','1000000b-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000001001','active','credit',now()-interval '20 days','1000000b-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000003001');

-- Each learner's instruction consent lets the teacher keep their gradebook.
SELECT becomuna_auth.ensure_role_permission(ra.role_id,code)
FROM role_assignments ra, unnest(ARRAY['read_gradebook','write_gradebook']) code
WHERE ra.id='10000006-0000-4000-8000-000000001003';
INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,purpose,basis,consent_id,valid_from,valid_to)
SELECT gen_random_uuid(),given.subject_id,ra.person_id,ra.scope_id,ra.id,p.id,given.granted_by,'instruction','consent',given.consent_id,now()-interval '1 hour',now()+interval '30 days'
FROM (VALUES
  ('10000000-0000-4000-8000-000000001001'::uuid,'10000000-0000-4000-8000-000000001001'::uuid,'1000000b-0000-4000-8000-00000000000f'::uuid),
  ('1000000d-0000-4000-8000-000000000070'::uuid,'10000000-0000-4000-8000-000000001005'::uuid,'1000000d-0000-4000-8000-000000000076'::uuid)
) AS given(subject_id,granted_by,consent_id)
JOIN role_assignments ra ON ra.id='10000006-0000-4000-8000-000000001003'
JOIN permissions p ON p.code IN ('read_gradebook','write_gradebook');
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
VALUES('1000000e-0000-4000-8000-000000000013','10000000-0000-4000-8000-000000001005','1000000d-0000-4000-8000-000000000070','{"kind":"care","gradebook":true}','10000000-0000-4000-8000-000000001003',now()-interval '1 day');

INSERT INTO assignments(id,class_id,title,state)
VALUES('1000000e-0000-4000-8000-000000000020','1000000e-0000-4000-8000-000000000001','Browser essay','published');
INSERT INTO assignment_revisions(id,assignment_id,revision,instructions,due_at,published_at)
VALUES('1000000e-0000-4000-8000-000000000021','1000000e-0000-4000-8000-000000000020',1,'Write one page.',now()-interval '10 days',now()-interval '15 days');
INSERT INTO gradebook_items(id,class_id,assignment_id,administration_key,title,category,max_points)
VALUES('1000000e-0000-4000-8000-000000000022','1000000e-0000-4000-8000-000000000001','1000000e-0000-4000-8000-000000000020','none','Browser essay','assignment',10);
INSERT INTO assignment_recipients(id,assignment_revision_id,class_enrollment_id) VALUES
  ('1000000e-0000-4000-8000-000000000023','1000000e-0000-4000-8000-000000000021','1000000e-0000-4000-8000-000000000010'),
  ('1000000e-0000-4000-8000-000000000024','1000000e-0000-4000-8000-000000000021','1000000e-0000-4000-8000-000000000011');
INSERT INTO evaluations(id,item_id,administration_key,class_enrollment_id,class_id) VALUES
  ('1000000e-0000-4000-8000-000000000025','1000000e-0000-4000-8000-000000000022','none','1000000e-0000-4000-8000-000000000010','1000000e-0000-4000-8000-000000000001'),
  ('1000000e-0000-4000-8000-000000000026','1000000e-0000-4000-8000-000000000022','none','1000000e-0000-4000-8000-000000000011','1000000e-0000-4000-8000-000000000001');

INSERT INTO assessments(id,owner_id,title)
VALUES('1000000e-0000-4000-8000-000000000030','10000000-0000-4000-8000-000000000013','Browser quiz');
INSERT INTO assessment_versions(id,assessment_id,revision,configuration,state,published_at)
VALUES('1000000e-0000-4000-8000-000000000031','1000000e-0000-4000-8000-000000000030',1,'{"title":"Browser quiz"}','published',now()-interval '15 days');
INSERT INTO item_banks(id,owner_id,name)
VALUES('1000000e-0000-4000-8000-000000000032','10000000-0000-4000-8000-000000000013','Browser quiz bank');
INSERT INTO assessment_items(id,bank_id,kind)
VALUES('1000000e-0000-4000-8000-000000000033','1000000e-0000-4000-8000-000000000032','single_choice');
INSERT INTO item_versions(id,item_id,revision,prompt,max_points,state)
VALUES('1000000e-0000-4000-8000-000000000034','1000000e-0000-4000-8000-000000000033',1,'{"text":"Two plus two"}',20,'published');
INSERT INTO assessment_version_items(id,assessment_version_id,item_version_id,position)
VALUES('1000000e-0000-4000-8000-000000000035','1000000e-0000-4000-8000-000000000031','1000000e-0000-4000-8000-000000000034',1);
INSERT INTO assessment_administrations(id,assessment_version_id,class_id,opens_at,closes_at,state,purpose)
VALUES('1000000e-0000-4000-8000-000000000036','1000000e-0000-4000-8000-000000000031','1000000e-0000-4000-8000-000000000001',now()-interval '15 days',now()-interval '10 days','closed','assessed');

-- Only an institution that keeps academic records publishes a period policy.
INSERT INTO capabilities(id,code,name)
SELECT gen_random_uuid(),'institutional_academic_record','Academic record'
WHERE NOT EXISTS(SELECT 1 FROM capabilities WHERE code='institutional_academic_record');
INSERT INTO operation_capabilities(id,operation_id,capability_id,capability_code,enabled)
SELECT gen_random_uuid(),'10000000-0000-4000-8000-000000003001',id,code,true
FROM capabilities WHERE code='institutional_academic_record'
ON CONFLICT(operation_id,capability_id) DO UPDATE SET enabled=true;
COMMIT;
