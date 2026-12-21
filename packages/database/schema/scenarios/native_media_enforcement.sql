-- Native media enforcement (migration 0168). Included inside the
-- resource-grant scenario transaction after organization_event_video.sql,
-- reusing its events: event 090's first room was closed when its video was
-- removed and the event is now cancelled; event 091 is published and its
-- organizer (person 4) joined inside the early window. Everything rolls back.

DO $$
BEGIN
  IF has_function_privilege('becomuna_app','becomuna_auth.claim_native_media_enforcements(uuid,integer)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.complete_native_media_enforcement(uuid,uuid)','EXECUTE')
    OR has_function_privilege('public','becomuna_auth.claim_native_media_enforcements(uuid,integer)','EXECUTE')
    OR NOT has_function_privilege('becomuna_realtime_worker','becomuna_auth.claim_native_media_enforcements(uuid,integer)','EXECUTE')
    OR NOT has_function_privilege('becomuna_realtime_worker','becomuna_auth.complete_native_media_enforcement(uuid,uuid)','EXECUTE')
    OR has_table_privilege('becomuna_app','public.native_media_enforcements','SELECT')
    OR has_table_privilege('becomuna_realtime_worker','public.native_media_enforcements','SELECT') THEN
    RAISE EXCEPTION 'native media enforcement privileges mismatch';
  END IF;
END $$;

-- The organizer joins event 091 a second time, then that second connection
-- is revoked, as an organizer removing someone will do.
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f3200000-0000-4000-8000-000000000004',true);
SELECT count(*) FROM becomuna_auth.authorize_native_organization_event_media_join(
  'f3200000-0000-4000-8000-000000000036','fixture-resource-4','f3200000-0000-4000-8000-000000000091',
  'f3200000-0000-4000-8000-000000000103');
RESET ROLE;

CREATE TEMP TABLE enforcement_fixture(
  provider_connection uuid,room_091 text,room_090 text,removed_identity text,kept_identity text
) ON COMMIT DROP;
CREATE TEMP TABLE enforcement_claims(
  round integer,enforcement_id uuid,action text,room_name text,participant_identity text,attempts integer
) ON COMMIT DROP;
GRANT ALL ON enforcement_fixture,enforcement_claims TO PUBLIC;

INSERT INTO enforcement_fixture
SELECT mr.provider_connection_id,mr.provider_room_name,
  (SELECT old.provider_room_name FROM public.native_meeting_room_instances old
     JOIN public.event_virtual_meetings oe ON oe.id=old.association_id
    WHERE oe.event_id='f3200000-0000-4000-8000-000000000090' AND old.closed_at IS NOT NULL),
  (SELECT mc.provider_identity FROM public.native_meeting_connections mc
    WHERE mc.room_instance_id=mr.id AND mc.request_id='f3200000-0000-4000-8000-000000000103'),
  (SELECT mc.provider_identity FROM public.native_meeting_connections mc
    WHERE mc.room_instance_id=mr.id AND mc.request_id='f3200000-0000-4000-8000-000000000097')
  FROM public.native_meeting_room_instances mr
  JOIN public.event_virtual_meetings evm ON evm.id=mr.association_id
 WHERE evm.event_id='f3200000-0000-4000-8000-000000000091' AND mr.closed_at IS NULL;
DO $$
BEGIN
  IF (SELECT count(*) FROM enforcement_fixture WHERE provider_connection IS NOT NULL
      AND room_091 IS NOT NULL AND room_090 IS NOT NULL
      AND removed_identity IS NOT NULL AND kept_identity IS NOT NULL)<>1 THEN
    RAISE EXCEPTION 'native media enforcement fixture mismatch';
  END IF;
END $$;
UPDATE public.native_meeting_connections SET revoked_at=clock_timestamp()
 WHERE provider_identity=(SELECT removed_identity FROM enforcement_fixture);

-- The worker queues and leases what must no longer be live.
SET LOCAL ROLE becomuna_realtime_worker;
DO $$
BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.claim_native_media_enforcements(
      (SELECT provider_connection FROM enforcement_fixture),0);
    RAISE EXCEPTION 'empty claim accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM count(*) FROM public.native_media_enforcements;
    RAISE EXCEPTION 'worker read the enforcement table';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
INSERT INTO enforcement_claims
SELECT 1,c.* FROM becomuna_auth.claim_native_media_enforcements(
  (SELECT provider_connection FROM enforcement_fixture),100) c;
INSERT INTO enforcement_claims
SELECT 2,c.* FROM becomuna_auth.claim_native_media_enforcements(
  (SELECT provider_connection FROM enforcement_fixture),100) c;
RESET ROLE;
DO $$
DECLARE
  f enforcement_fixture%ROWTYPE;
BEGIN
  SELECT * INTO f FROM enforcement_fixture;
  IF (SELECT count(*) FROM enforcement_claims WHERE round=1 AND action='close_room'
      AND room_name=f.room_090 AND participant_identity IS NULL AND attempts=1)<>1
    OR (SELECT count(*) FROM enforcement_claims WHERE round=1 AND action='remove_participant'
      AND room_name=f.room_091 AND participant_identity=f.removed_identity)<>1
    OR EXISTS (SELECT 1 FROM enforcement_claims WHERE room_name=f.room_091 AND action='close_room')
    OR EXISTS (SELECT 1 FROM enforcement_claims WHERE participant_identity=f.kept_identity) THEN
    RAISE EXCEPTION 'first enforcement claim mismatch';
  END IF;
  -- A lease is not handed out again while it lasts.
  IF EXISTS (SELECT 1 FROM enforcement_claims WHERE round=2) THEN
    RAISE EXCEPTION 'leased enforcement claimed twice';
  END IF;
  IF (SELECT reason FROM public.native_media_enforcements e
       JOIN public.native_meeting_room_instances mr ON mr.id=e.room_instance_id
      WHERE mr.provider_room_name=f.room_090 AND e.action='close_room') IS DISTINCT FROM 'room_closed' THEN
    RAISE EXCEPTION 'closed room reason mismatch';
  END IF;
END $$;

-- Completing is idempotent and scoped to the provider connection.
SET LOCAL ROLE becomuna_realtime_worker;
DO $$
DECLARE
  v_close uuid := (SELECT enforcement_id FROM enforcement_claims
    WHERE round=1 AND action='close_room' AND room_name=(SELECT room_090 FROM enforcement_fixture));
  v_provider uuid := (SELECT provider_connection FROM enforcement_fixture);
BEGIN
  IF becomuna_auth.complete_native_media_enforcement(v_provider,v_close) IS DISTINCT FROM v_close
    OR becomuna_auth.complete_native_media_enforcement(v_provider,v_close) IS DISTINCT FROM v_close THEN
    RAISE EXCEPTION 'completion mismatch';
  END IF;
  BEGIN
    PERFORM becomuna_auth.complete_native_media_enforcement(gen_random_uuid(),v_close);
    RAISE EXCEPTION 'another provider connection completed enforcement';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;

-- Cancelling event 091 closes its room at the provider. The removal queued
-- before stays; no new removal is queued for a room being closed. Work that
-- reached 20 attempts is not handed out again.
UPDATE calendar_events SET state='cancelled' WHERE id='f3200000-0000-4000-8000-000000000091';
UPDATE public.native_media_enforcements SET last_attempted_at=clock_timestamp()-interval '1 hour'
 WHERE completed_at IS NULL;
UPDATE public.native_media_enforcements e SET attempts=20
  FROM public.native_meeting_room_instances mr
 WHERE mr.id=e.room_instance_id AND e.completed_at IS NULL
   AND mr.provider_room_name NOT IN (SELECT room_090 FROM enforcement_fixture UNION ALL SELECT room_091 FROM enforcement_fixture);
SET LOCAL ROLE becomuna_realtime_worker;
INSERT INTO enforcement_claims
SELECT 3,c.* FROM becomuna_auth.claim_native_media_enforcements(
  (SELECT provider_connection FROM enforcement_fixture),100) c;
RESET ROLE;
DO $$
DECLARE
  f enforcement_fixture%ROWTYPE;
BEGIN
  SELECT * INTO f FROM enforcement_fixture;
  IF (SELECT count(*) FROM enforcement_claims WHERE round=3)<>2
    OR (SELECT count(*) FROM enforcement_claims WHERE round=3 AND action='close_room'
      AND room_name=f.room_091 AND attempts=1)<>1
    OR (SELECT count(*) FROM enforcement_claims WHERE round=3 AND action='remove_participant'
      AND participant_identity=f.removed_identity AND attempts=2)<>1 THEN
    RAISE EXCEPTION 'cancelled event enforcement claim mismatch';
  END IF;
  IF (SELECT reason FROM public.native_media_enforcements e
       JOIN public.native_meeting_room_instances mr ON mr.id=e.room_instance_id
      WHERE mr.provider_room_name=f.room_091 AND e.action='close_room') IS DISTINCT FROM 'event_cancelled'
    OR EXISTS (SELECT 1 FROM public.native_media_enforcements e
       JOIN public.native_meeting_connections mc ON mc.id=e.connection_id
      WHERE mc.provider_identity=f.kept_identity) THEN
    RAISE EXCEPTION 'cancelled event enforcement evidence mismatch';
  END IF;
END $$;
SELECT 'Native media enforcement scenario passed (rolls back with owning scenario)' AS evidence;
