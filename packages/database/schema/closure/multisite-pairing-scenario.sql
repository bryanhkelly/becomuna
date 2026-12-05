-- Disposable fixture after all preceding closure scenarios. No external provider traffic.
DO $fixture$
DECLARE t timestamptz:=clock_timestamp(); person uuid:='00000000-0000-4000-8000-00000000000b';
BEGIN
 -- Re-enrollment is an explicit new placement; the completed placement is preserved.
 INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id,previous_id)
 VALUES('040b0000-0000-4000-8000-000000000801','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000011',person,'active','noncredit',t-interval '1 minute','00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000012');
 INSERT INTO session_participants(id,session_id,class_enrollment_id) VALUES('040b0000-0000-4000-8000-000000000802','040b0000-0000-4000-8000-000000000306','040b0000-0000-4000-8000-000000000801');
 UPDATE session_delivery_runs SET pairing_digest='closure-v1-multisite',pairing_expires_at=t+interval '10 minutes' WHERE id='040b0000-0000-4000-8000-000000000307';
 -- An active operation site without an event reservation or check-in must not be admitted.
 INSERT INTO sites(id,owner_id,name,kind,timezone,status) VALUES('040b0000-0000-4000-8000-000000000803','00000000-0000-4000-8000-000000000001','Unscheduled site fixture','physical','UTC','active');
 INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES('040b0000-0000-4000-8000-000000000804','00000000-0000-4000-8000-000000000004','040b0000-0000-4000-8000-000000000803',t-interval '1 hour');
 INSERT INTO site_device_registrations(id,site_id,device_key_digest,label,category,managed,state,registered_at) VALUES('040b0000-0000-4000-8000-000000000805','040b0000-0000-4000-8000-000000000803','closure-unscheduled-device','Unscheduled fixture','tablet',true,'active',t);
END $fixture$;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
DO $test$
DECLARE s uuid:='040b0000-0000-4000-8000-000000000103'; d text:=repeat('a',64);
 run uuid:='040b0000-0000-4000-8000-000000000307'; p uuid:='040b0000-0000-4000-8000-000000000802';
 conn uuid:='040b0000-0000-4000-8000-000000000806'; client uuid:='040b0000-0000-4000-8000-000000000807';
BEGIN
 BEGIN
 PERFORM becomuna_auth.instruction_pair_device(s,d,run,p,conn,client,'040b0000-0000-4000-8000-000000000805','closure-v1-multisite');
 RAISE EXCEPTION 'unscheduled site accepted'; EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'device site mismatch' THEN RAISE; END IF; END;
 IF becomuna_auth.instruction_pair_device(s,d,run,p,conn,client,'040b0000-0000-4000-8000-000000000315','closure-v1-multisite') IS DISTINCT FROM conn THEN RAISE EXCEPTION 'partner site pairing failed'; END IF;
 IF becomuna_auth.instruction_pair_device(s,d,run,p,conn,client,'040b0000-0000-4000-8000-000000000315','closure-v1-multisite') IS DISTINCT FROM conn THEN RAISE EXCEPTION 'pairing replay failed'; END IF;
 BEGIN
 PERFORM becomuna_auth.instruction_pair_device(s,d,run,'040b0000-0000-4000-8000-000000000308',gen_random_uuid(),gen_random_uuid(),'040b0000-0000-4000-8000-000000000315','closure-v1-multisite');
 RAISE EXCEPTION 'completed enrollment paired'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $test$;
RESET ROLE;
DO $verify$
BEGIN
 IF (SELECT count(*) FROM session_device_connections WHERE participant_id='040b0000-0000-4000-8000-000000000802')<>1 THEN RAISE EXCEPTION 'pairing evidence count wrong'; END IF;
 IF NOT EXISTS(SELECT 1 FROM instruction_location_evidence WHERE connection_id='040b0000-0000-4000-8000-000000000806' AND site_id='040b0000-0000-4000-8000-000000000301' AND evidence_kind='registered_device_connection') THEN RAISE EXCEPTION 'partner site evidence missing'; END IF;
END $verify$;
