-- Disposable authenticated-command check after instruction-location-scenario.sql.
-- Pairing currently derives site from resource reservations, not observed site.
UPDATE session_delivery_runs SET pairing_digest='closure-synthetic-pairing',pairing_expires_at=now()+interval '10 minutes' WHERE id='040b0000-0000-4000-8000-000000000307';
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
DO $deny$
BEGIN
 BEGIN
 PERFORM becomuna_auth.instruction_pair_device('040b0000-0000-4000-8000-000000000103',repeat('a',64),'040b0000-0000-4000-8000-000000000307','040b0000-0000-4000-8000-000000000308','040b0000-0000-4000-8000-000000000331','040b0000-0000-4000-8000-000000000332','040b0000-0000-4000-8000-000000000315','closure-synthetic-pairing');
 RAISE EXCEPTION 'reservation/actual site discrepancy not detected';
 EXCEPTION WHEN insufficient_privilege THEN
 IF SQLERRM<>'device site mismatch' THEN RAISE; END IF;
 END;
 BEGIN PERFORM 1 FROM public.instruction_location_evidence; RAISE EXCEPTION 'raw location evidence exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $deny$;
RESET ROLE;
INSERT INTO accounts(id,status) VALUES('040b0000-0000-4000-8000-000000000333','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
 VALUES('040b0000-0000-4000-8000-000000000334','040b0000-0000-4000-8000-000000000333','00000000-0000-4000-8000-00000000000c','self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
 VALUES('040b0000-0000-4000-8000-000000000335','040b0000-0000-4000-8000-000000000333',repeat('b',64),now()+interval '1 hour','00000000-0000-4000-8000-00000000000c','040b0000-0000-4000-8000-000000000334',now()-interval '1 hour',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
 VALUES('040b0000-0000-4000-8000-000000000336','040b0000-0000-4000-8000-000000000335','040b0000-0000-4000-8000-000000000333','00000000-0000-4000-8000-00000000000c','040b0000-0000-4000-8000-000000000334','self','self',now()-interval '1 hour');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',true);
SELECT becomuna_auth.instruction_record_participation('040b0000-0000-4000-8000-000000000335',repeat('b',64),'040b0000-0000-4000-8000-000000000307','040b0000-0000-4000-8000-000000000308','040b0000-0000-4000-8000-000000000337','observed');
SELECT becomuna_auth.instruction_record_participation('040b0000-0000-4000-8000-000000000335',repeat('b',64),'040b0000-0000-4000-8000-000000000307','040b0000-0000-4000-8000-000000000308','040b0000-0000-4000-8000-000000000337','observed');
RESET ROLE;
DO $verify$
BEGIN
 IF EXISTS(SELECT 1 FROM session_device_connections WHERE id='040b0000-0000-4000-8000-000000000331') THEN RAISE EXCEPTION 'denied pairing persisted connection'; END IF;
 IF (SELECT count(*) FROM session_presence_evidence WHERE id='040b0000-0000-4000-8000-000000000337')<>1 THEN RAISE EXCEPTION 'participation evidence missing'; END IF;
 IF (SELECT count(*) FROM instruction_location_evidence)<>4 THEN RAISE EXCEPTION 'observation fabricated location'; END IF;
 IF EXISTS(SELECT 1 FROM session_attendance WHERE participant_id='040b0000-0000-4000-8000-000000000308') THEN RAISE EXCEPTION 'observation fabricated attendance'; END IF;
END $verify$;
