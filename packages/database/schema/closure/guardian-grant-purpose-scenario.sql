-- Disposable fixture after privacy-lineage-scenario.sql.
DO $setup$
DECLARE r uuid; p uuid; q uuid;
BEGIN
 r:=becomuna_auth.ensure_role('closure_privacy_guardian','Closure fixture guardian');
 PERFORM becomuna_auth.ensure_role_permission(r,'read_student_health');
 SELECT id INTO STRICT p FROM permissions WHERE code='read_attendance';
 SELECT id INTO STRICT q FROM permissions WHERE code='read_student_health';
 INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
 VALUES('040b0000-0000-4000-8000-000000000841','00000000-0000-4000-8000-00000000000e','00000000-0000-4000-8000-00000000000b','{"attendance":true}','00000000-0000-4000-8000-00000000000c',now()-interval '1 minute');
 INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,purpose,basis,guardian_authority_id,valid_from,valid_to)
 VALUES('040b0000-0000-4000-8000-000000000842','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000e','040b0000-0000-4000-8000-000000000401','040b0000-0000-4000-8000-000000000711',p,'00000000-0000-4000-8000-00000000000c','attendance','guardian_authority','040b0000-0000-4000-8000-000000000841',now()-interval '1 minute',now()+interval '1 hour'),
 ('040b0000-0000-4000-8000-000000000843','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000e','040b0000-0000-4000-8000-000000000401','040b0000-0000-4000-8000-000000000711',q,'00000000-0000-4000-8000-00000000000c','health','guardian_authority','040b0000-0000-4000-8000-000000000841',now()-interval '1 minute',now()+interval '1 hour');
END $setup$;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000e',true);
DO $verify$
BEGIN
 IF NOT becomuna_auth.effective_grant('00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000009',NULL,'read_attendance') THEN RAISE EXCEPTION 'valid attendance purpose denied'; END IF;
 IF becomuna_auth.effective_grant('00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000000004',NULL,NULL,'read_student_health') THEN RAISE EXCEPTION 'attendance authority granted health access'; END IF;
 IF becomuna_auth.effective_grant('00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-000000000004',NULL,NULL,'read_attendance') THEN RAISE EXCEPTION 'unrelated learner exposed'; END IF;
END $verify$;
