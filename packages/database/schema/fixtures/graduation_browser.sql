-- Disposable browser regression only, applied just before the graduation
-- journey. A finished credit Class of the study-groups deployment with a final
-- grade for Ada (persona learner-harbor). Only a school keeps official student
-- records, so Harbor becomes one. The registrar does the rest.
BEGIN;
UPDATE operations SET kind='school' WHERE id='10000000-0000-4000-8000-000000003001';
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at)
VALUES('1000000f-0000-4000-8000-000000000001','1000000b-0000-4000-8000-000000000005','Browser credit Class','active','onsite',now()-interval '1 day',now()+interval '30 days');
INSERT INTO entity_refs(id,class_id,kind)
VALUES('1000000f-0000-4000-8000-000000000002','1000000f-0000-4000-8000-000000000001','class');
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
VALUES('1000000f-0000-4000-8000-000000000003','1000000f-0000-4000-8000-000000000001','1000000b-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000001001','active','credit',now()-interval '1 hour','1000000b-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000003001');
INSERT INTO grading_policies(id,owner_id,name)
VALUES('1000000f-0000-4000-8000-000000000004','10000000-0000-4000-8000-000000000013','Browser credit policy');
INSERT INTO grading_policy_versions(id,policy_id,revision,rules,state)
VALUES('1000000f-0000-4000-8000-000000000005','1000000f-0000-4000-8000-000000000004',1,'{}','published');
INSERT INTO class_grade_checkpoints(id,class_id,code,title,kind)
VALUES('1000000f-0000-4000-8000-000000000006','1000000f-0000-4000-8000-000000000001','final','Final','final');
INSERT INTO class_outcomes(id,class_enrollment_id,kind,result,policy_version_id,actor_id,decided_at,grade_checkpoint_id,class_id)
VALUES('1000000f-0000-4000-8000-000000000007','1000000f-0000-4000-8000-000000000003','grade','{"grade":"A"}','1000000f-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000001003',now(),'1000000f-0000-4000-8000-000000000006','1000000f-0000-4000-8000-000000000001');
-- The school verified Ruth for the records of Theo, and of Ada.
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
VALUES('1000000f-0000-4000-8000-000000000008','10000000-0000-4000-8000-000000001005','1000000d-0000-4000-8000-000000000070','{"academic_records":true}','10000000-0000-4000-8000-000000001006',now()-interval '1 hour'),
('1000000f-0000-4000-8000-000000000009','10000000-0000-4000-8000-000000001005','10000000-0000-4000-8000-000000001001','{"academic_records":true}','10000000-0000-4000-8000-000000001006',now()-interval '1 hour');
COMMIT;
