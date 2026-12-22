-- 0168-native-media-enforcement (WS-REALTIME).
-- Becomuna's records already close rooms and revoke connection intents when
-- video is removed, an account is revoked or an organizer removes someone.
-- The provider room keeps running until it is told otherwise. This queue holds
-- what must no longer be live at the provider: one close per room instance and
-- one removal per connection intent. The restricted realtime worker claims the
-- work, calls LiveKit's room service and completes it. A room or participant
-- the provider no longer has counts as done.
-- No existing table or function changes.

CREATE TABLE public.native_media_enforcements (
  id uuid PRIMARY KEY,
  room_instance_id uuid NOT NULL REFERENCES public.native_meeting_room_instances(id),
  connection_id uuid REFERENCES public.native_meeting_connections(id),
  action text NOT NULL CHECK (action IN ('close_room','remove_participant')),
  reason text NOT NULL CHECK (reason IN ('room_closed','event_cancelled','connection_revoked')),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_attempted_at timestamptz,
  completed_at timestamptz,
  CONSTRAINT native_media_enforcements_target_check CHECK (
    (action='close_room' AND connection_id IS NULL)
    OR (action='remove_participant' AND connection_id IS NOT NULL)),
  CONSTRAINT native_media_enforcements_completion_check CHECK (
    completed_at IS NULL OR completed_at >= requested_at)
);
COMMENT ON TABLE public.native_media_enforcements IS
  'Provider enforcement queue: what must no longer be live at the media provider. Not attendance and not a lifecycle command.';
CREATE UNIQUE INDEX native_media_enforcements_one_close
  ON public.native_media_enforcements(room_instance_id) WHERE action='close_room';
CREATE UNIQUE INDEX native_media_enforcements_one_removal
  ON public.native_media_enforcements(connection_id) WHERE action='remove_participant';
REVOKE ALL ON TABLE public.native_media_enforcements FROM PUBLIC,becomuna_app,becomuna_realtime_worker;

-- Queue what must no longer be live, then lease pending work. Only rooms
-- created in the last seven days are considered: older provider rooms have
-- long since emptied and closed. A lease lasts 30 seconds; each failed
-- attempt waits longer, up to ten minutes, and work stops after 20 attempts.
CREATE FUNCTION becomuna_auth.claim_native_media_enforcements(
  p_provider_connection uuid,p_limit integer
) RETURNS TABLE(enforcement_id uuid,action text,room_name text,participant_identity text,attempts integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_now timestamptz := clock_timestamp();
BEGIN
  IF p_provider_connection IS NULL OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'Invalid native media enforcement claim' USING ERRCODE='22023';
  END IF;

  INSERT INTO public.native_media_enforcements(id,room_instance_id,action,reason)
  SELECT gen_random_uuid(),mr.id,'close_room',
    CASE WHEN mr.closed_at IS NOT NULL OR pc.state IS DISTINCT FROM 'active' THEN 'room_closed'
         ELSE 'event_cancelled' END
    FROM public.native_meeting_room_instances mr
    JOIN public.provider_connections pc ON pc.id=mr.provider_connection_id
    JOIN public.event_virtual_meetings evm ON evm.id=mr.association_id
    JOIN public.calendar_events ce ON ce.id=evm.event_id
   WHERE mr.provider_connection_id=p_provider_connection
     AND mr.created_at > v_now - interval '7 days'
     AND (mr.closed_at IS NOT NULL OR pc.state IS DISTINCT FROM 'active'
       OR evm.detached_at IS NOT NULL OR ce.state='cancelled')
  ON CONFLICT (room_instance_id) WHERE action='close_room' DO NOTHING;

  INSERT INTO public.native_media_enforcements(id,room_instance_id,connection_id,action,reason)
  SELECT gen_random_uuid(),mr.id,mc.id,'remove_participant','connection_revoked'
    FROM public.native_meeting_connections mc
    JOIN public.native_meeting_room_instances mr ON mr.id=mc.room_instance_id
   WHERE mr.provider_connection_id=p_provider_connection
     AND mr.created_at > v_now - interval '7 days'
     AND mc.revoked_at IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.native_media_enforcements e
       WHERE e.room_instance_id=mr.id AND e.action='close_room')
  ON CONFLICT (connection_id) WHERE action='remove_participant' DO NOTHING;

  RETURN QUERY
  WITH due AS (
    SELECT e.id FROM public.native_media_enforcements e
      JOIN public.native_meeting_room_instances mr ON mr.id=e.room_instance_id
     WHERE mr.provider_connection_id=p_provider_connection
       AND e.completed_at IS NULL AND e.attempts < 20
       AND (e.last_attempted_at IS NULL OR e.last_attempted_at <= v_now
         - least(interval '10 minutes', interval '30 seconds' * power(2,greatest(e.attempts-1,0))::integer))
     ORDER BY e.requested_at,e.id
     LIMIT p_limit
     FOR UPDATE OF e SKIP LOCKED
  ), leased AS (
    UPDATE public.native_media_enforcements e
       SET attempts=e.attempts+1,last_attempted_at=v_now
      FROM due WHERE e.id=due.id
    RETURNING e.id,e.action,e.room_instance_id,e.connection_id,e.attempts
  )
  SELECT l.id,l.action,mr.provider_room_name,mc.provider_identity,l.attempts
    FROM leased l
    JOIN public.native_meeting_room_instances mr ON mr.id=l.room_instance_id
    LEFT JOIN public.native_meeting_connections mc ON mc.id=l.connection_id
   ORDER BY l.id;
END $$;

-- Complete leased work. Completing twice returns the same id; work of another
-- provider connection is refused.
CREATE FUNCTION becomuna_auth.complete_native_media_enforcement(
  p_provider_connection uuid,p_enforcement uuid
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_id uuid;
BEGIN
  UPDATE public.native_media_enforcements e
     SET completed_at=coalesce(e.completed_at,greatest(clock_timestamp(),e.requested_at))
    FROM public.native_meeting_room_instances mr
   WHERE e.id=p_enforcement AND mr.id=e.room_instance_id
     AND mr.provider_connection_id=p_provider_connection
  RETURNING e.id INTO v_id;
  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Native media enforcement not found' USING ERRCODE='42501';
  END IF;
  RETURN v_id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.claim_native_media_enforcements(uuid,integer),
  becomuna_auth.complete_native_media_enforcement(uuid,uuid) FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.claim_native_media_enforcements(uuid,integer),
  becomuna_auth.complete_native_media_enforcement(uuid,uuid) TO becomuna_realtime_worker;
