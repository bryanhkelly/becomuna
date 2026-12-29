-- Disposable browser regression only, applied after the study-groups fixture.
-- Billy finished one noncredit summer Class at Harbor and holds nothing now.
BEGIN;
INSERT INTO persons(id,given_name,family_name,status)
VALUES('1000000e-0000-4000-8000-0000000000b1','Billy','Summers','active');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at)
VALUES('1000000e-0000-4000-8000-0000000000b2','1000000e-0000-4000-8000-0000000000b1','1000000b-0000-4000-8000-000000000005','active','2026-06-15T12:00:00Z');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at)
VALUES('1000000e-0000-4000-8000-0000000000b3','1000000b-0000-4000-8000-000000000005','Robotics 1','active','onsite','2026-06-15T12:00:00Z','2026-08-01T12:00:00Z');
INSERT INTO entity_refs(id,class_id,kind)
VALUES('1000000e-0000-4000-8000-0000000000b4','1000000e-0000-4000-8000-0000000000b3','class');
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
VALUES('1000000e-0000-4000-8000-0000000000b5','1000000e-0000-4000-8000-0000000000b3','1000000e-0000-4000-8000-0000000000b2','1000000e-0000-4000-8000-0000000000b1','active','noncredit','2026-06-15T12:00:00Z','1000000b-0000-4000-8000-000000000005','10000000-0000-4000-8000-000000003001');
UPDATE class_enrollments SET state='completed',ends_at='2026-08-01T12:00:00Z' WHERE id='1000000e-0000-4000-8000-0000000000b5';
UPDATE enrollments SET state='completed',ends_at='2026-08-01T12:00:00Z' WHERE id='1000000e-0000-4000-8000-0000000000b2';
COMMIT;
