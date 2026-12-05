-- Disposable fixture after completion-policy-integrity-scenario.sql.
DO $test$
DECLARE outcome uuid:='040b0000-0000-4000-8000-000000000408';
 other_outcome uuid:='040b0000-0000-4000-8000-000000000421';
 attendance uuid:='040b0000-0000-4000-8000-000000000422';
 vt uuid:='040b0000-0000-4000-8000-000000000423';
 cred_def uuid:='040b0000-0000-4000-8000-000000000424';
 cred_ver uuid:='040b0000-0000-4000-8000-000000000425';
 cred1 uuid:='040b0000-0000-4000-8000-000000000426';
 cred2 uuid:='040b0000-0000-4000-8000-000000000427';
 org uuid:='00000000-0000-4000-8000-000000000001';
 teacher uuid:='00000000-0000-4000-8000-00000000000c';
BEGIN
 INSERT INTO session_attendance(id,participant_id,recorded_by,state,observed_at,is_current)
 VALUES(attendance,'040b0000-0000-4000-8000-000000000308',teacher,'present',now(),true);
 INSERT INTO verified_learning_time(id,enrollment_id,class_enrollment_id,source_key,occurred_on,minutes,methodology,attendance_id,verified_by,verified_at,decision,is_current)
 VALUES(vt,'00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000012','closure-time',current_date,35,'synthetic attendance evidence',attendance,teacher,now(),'verified',true);
 INSERT INTO class_outcomes(id,class_enrollment_id,kind,result,actor_id,decided_at,is_current,class_id)
 VALUES(other_outcome,'00000000-0000-4000-8000-000000000019','pass_fail','{"result":"pass"}',teacher,now(),true,'00000000-0000-4000-8000-000000000017');
 INSERT INTO class_outcome_evidence(id,outcome_id,attendance_id) VALUES(gen_random_uuid(),outcome,attendance);
 INSERT INTO class_outcome_evidence(id,outcome_id,verified_learning_time_id) VALUES(gen_random_uuid(),outcome,vt);
 BEGIN
 INSERT INTO class_outcome_evidence(id,outcome_id,attendance_id) VALUES(gen_random_uuid(),other_outcome,attendance);
 RAISE EXCEPTION 'other class attendance accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'outcome evidence enrollment mismatch' THEN RAISE; END IF; END;
 BEGIN
 INSERT INTO class_outcome_evidence(id,outcome_id,verified_learning_time_id) VALUES(gen_random_uuid(),other_outcome,vt);
 RAISE EXCEPTION 'other class time accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'outcome evidence enrollment mismatch' THEN RAISE; END IF; END;
 INSERT INTO credential_definitions(id,issuer_id,title) VALUES(cred_def,org,'Closure noncredit certificate');
 INSERT INTO credential_versions(id,definition_id,revision,requires_completion,requirements,state) VALUES(cred_ver,cred_def,1,true,'{}','published');
 INSERT INTO credential_issuances(id,credential_version_id,person_id,issued_by,issued_at,snapshot,issuer_id,verification_code)
 VALUES(cred1,cred_ver,'00000000-0000-4000-8000-00000000000b',teacher,now(),'{}',org,'closure-synthetic-credential-1'),
 (cred2,cred_ver,'00000000-0000-4000-8000-000000000014',teacher,now(),'{}',org,'closure-synthetic-credential-2');
 INSERT INTO credential_outcome_evidence(id,issuance_id,outcome_id) VALUES(gen_random_uuid(),cred1,outcome);
 INSERT INTO credential_time_pins(id,issuance_id,verified_time_id) VALUES(gen_random_uuid(),cred1,vt);
 BEGIN
 INSERT INTO credential_outcome_evidence(id,issuance_id,outcome_id) VALUES(gen_random_uuid(),cred2,outcome);
 RAISE EXCEPTION 'foreign learner outcome accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'credential evidence learner mismatch' THEN RAISE; END IF; END;
 BEGIN
 INSERT INTO credential_time_pins(id,issuance_id,verified_time_id) VALUES(gen_random_uuid(),cred2,vt);
 RAISE EXCEPTION 'foreign learner time accepted'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'credential evidence learner mismatch' THEN RAISE; END IF; END;
 IF (SELECT count(*) FROM class_outcome_evidence WHERE outcome_id=outcome)<>2 OR EXISTS(SELECT 1 FROM class_outcome_evidence WHERE outcome_id=other_outcome) THEN RAISE EXCEPTION 'outcome lineage verification failed'; END IF;
 IF EXISTS(SELECT 1 FROM credential_outcome_evidence WHERE issuance_id=cred2) OR EXISTS(SELECT 1 FROM credential_time_pins WHERE issuance_id=cred2) THEN RAISE EXCEPTION 'credential lineage verification failed'; END IF;
END $test$;
