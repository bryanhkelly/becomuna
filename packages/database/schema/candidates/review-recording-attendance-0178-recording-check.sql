-- 0178: a long recording is not abandoned. When 0178 is registered, include
-- this from scenarios/native_meeting_recording.sql right after the first
-- worker block (before "The organizer stops it"); it reuses that scenario's
-- recording f3200000-...-145 and its recording_scope table. A successful check
-- resets the attempt count, so a recording past 200 checks is still claimed.
UPDATE native_meeting_recordings SET attempts=199,leased_until=NULL
 WHERE id='f3200000-0000-4000-8000-000000000145';
SET LOCAL ROLE becomuna_realtime_worker;
DO $$
DECLARE
  v_connection uuid := (SELECT provider_connection_id FROM recording_scope);
BEGIN
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.claim_native_meeting_recordings(v_connection,10) c
     WHERE c.recording_id='f3200000-0000-4000-8000-000000000145') THEN
    RAISE EXCEPTION 'recording at 199 attempts was not claimed';
  END IF;
  PERFORM becomuna_auth.complete_native_meeting_recording(v_connection,'f3200000-0000-4000-8000-000000000145',
    'active',NULL,NULL,NULL,NULL,NULL);
END $$;
RESET ROLE;
DO $$
BEGIN
  IF (SELECT attempts FROM native_meeting_recordings WHERE id='f3200000-0000-4000-8000-000000000145')<>0 THEN
    RAISE EXCEPTION 'a successful check did not reset the recording attempts';
  END IF;
END $$;
UPDATE native_meeting_recordings SET leased_until=NULL WHERE id='f3200000-0000-4000-8000-000000000145';
