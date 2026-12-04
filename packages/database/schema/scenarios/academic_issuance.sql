-- Authorized transcript issuance and correction from immutable, adopted grade evidence.
BEGIN;
INSERT INTO permissions(id,code) VALUES ('00000000-0000-4000-8000-000000001c00','issue_academic_record') ON CONFLICT DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id) VALUES ('00000000-0000-4000-8000-000000001c01','00000000-0000-4000-8000-000000001805','00000000-0000-4000-8000-000000001c00');
INSERT INTO individual_access_grants(id,subject_id,grantee_id,scope_id,role_assignment_id,permission_id,granted_by,purpose,basis,consent_id,valid_from,valid_to)
VALUES ('00000000-0000-4000-8000-000000001c02','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000001800','00000000-0000-4000-8000-0000000000a4','00000000-0000-4000-8000-00000000180b','00000000-0000-4000-8000-000000001c00','00000000-0000-4000-8000-00000000000b','instruction','consent','00000000-0000-4000-8000-0000000000a9',now()-interval '1 hour',now()+interval '1 day');
SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',false);
DO $$ BEGIN BEGIN PERFORM becomuna_auth.issue_transcript('00000000-0000-4000-8000-000000001702','synthetic-command-0','00000000-0000-4000-8000-000000001154','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000001c03',NULL); RAISE EXCEPTION 'student issued official transcript'; EXCEPTION WHEN insufficient_privilege THEN NULL; END; END $$;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001800',false);
SELECT becomuna_auth.issue_transcript('00000000-0000-4000-8000-000000001803','synthetic-registrar','00000000-0000-4000-8000-000000001154','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000001c04',NULL);
SELECT becomuna_auth.issue_transcript('00000000-0000-4000-8000-000000001803','synthetic-registrar','00000000-0000-4000-8000-000000001154','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000001c04',NULL);
RESET ROLE;
UPDATE class_outcomes SET is_current=false WHERE id='00000000-0000-4000-8000-00000000115b';
INSERT INTO class_outcomes(id,class_enrollment_id,class_id,kind,result,policy_version_id,actor_id,decided_at,grade_checkpoint_id,supersedes_id)
VALUES ('00000000-0000-4000-8000-000000001c05','00000000-0000-4000-8000-000000001157','00000000-0000-4000-8000-000000001156','grade','{"grade":"A-"}','00000000-0000-4000-8000-000000001159','00000000-0000-4000-8000-00000000000c',now(),'00000000-0000-4000-8000-00000000115a','00000000-0000-4000-8000-00000000115b');
UPDATE official_academic_grades SET is_current=false WHERE id='00000000-0000-4000-8000-00000000115c';
INSERT INTO official_academic_grades(id,student_record_id,issuer_id,operation_id,operation_capability_id,capability_code,capability_enabled,outcome_id,term_id,actor_id,result,finalized_at,class_enrollment_id,grade_checkpoint_id,supersedes_id)
VALUES ('00000000-0000-4000-8000-000000001c06','00000000-0000-4000-8000-000000001154','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000001151','institutional_academic_record',true,'00000000-0000-4000-8000-000000001c05','00000000-0000-4000-8000-000000001153','00000000-0000-4000-8000-000000001800','{"grade":"A-"}',now(),'00000000-0000-4000-8000-000000001157','00000000-0000-4000-8000-00000000115a','00000000-0000-4000-8000-00000000115c');
DO $$ BEGIN BEGIN INSERT INTO credit_awards(id,student_record_id,issuer_id,operation_id,operation_capability_id,capability_code,capability_enabled,grade_id,credits,subject,awarded_at)
VALUES ('00000000-0000-4000-8000-000000001c07','00000000-0000-4000-8000-000000001154','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000001151','institutional_academic_record',true,'00000000-0000-4000-8000-000000001c06',1,'Technology',now());
RAISE EXCEPTION 'correction duplicated credits'; EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%already awarded%' THEN RAISE; END IF; END; END $$;
SET ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001800',false);
SELECT becomuna_auth.issue_transcript('00000000-0000-4000-8000-000000001803','synthetic-registrar','00000000-0000-4000-8000-000000001154','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000001c08','00000000-0000-4000-8000-000000001c04');
RESET ROLE;
COMMIT;
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM academic_record_issuances old JOIN academic_record_issuances n ON n.supersedes_id=old.id
 JOIN academic_record_grade_pins op ON op.issuance_id=old.id JOIN academic_record_grade_pins np ON np.issuance_id=n.id
 WHERE old.id='00000000-0000-4000-8000-000000001c04' AND n.id='00000000-0000-4000-8000-000000001c08' AND op.grade_id='00000000-0000-4000-8000-00000000115c' AND np.grade_id='00000000-0000-4000-8000-000000001c06'
 AND old.snapshot->'grades'->0->'result'->>'grade'='A' AND n.snapshot->'grades'->0->'result'->>'grade'='A-'
 AND (n.snapshot->'grades'->0->>'credits')::numeric=1)
 THEN RAISE EXCEPTION 'transcript correction provenance failed'; END IF;
END $$;
