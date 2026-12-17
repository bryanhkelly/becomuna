-- Unallocated receipt candidate, applied after the rollback-only native
-- room/connection candidate. No runtime execute grant until the dedicated
-- callback worker identity and numbered migration are accepted by WS-00.
CREATE TABLE public.native_media_observations (
  id uuid PRIMARY KEY,
  room_instance_id uuid NOT NULL REFERENCES public.native_meeting_room_instances(id),
  provider_connection_id uuid NOT NULL REFERENCES public.provider_connections(id),
  connection_id uuid REFERENCES public.native_meeting_connections(id),
  provider_event_id text NOT NULL CHECK (provider_event_id ~ '^[A-Za-z0-9_-]{1,128}$'),
  event_kind text NOT NULL CHECK (event_kind IN (
    'room_started','room_finished','participant_joined','participant_left','participant_connection_aborted'
  )),
  provider_room_sid text NOT NULL CHECK (provider_room_sid ~ '^[A-Za-z0-9_-]{1,128}$'),
  provider_participant_sid text CHECK (provider_participant_sid ~ '^[A-Za-z0-9_-]{1,128}$'),
  occurred_at timestamptz NOT NULL CHECK (isfinite(occurred_at)),
  received_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  payload_digest text NOT NULL CHECK (payload_digest ~ '^[a-f0-9]{64}$'),
  signal_hash text NOT NULL CHECK (signal_hash ~ '^[a-f0-9]{64}$'),
  UNIQUE (provider_connection_id,provider_event_id),
  CHECK (
    (event_kind IN ('room_started','room_finished') AND connection_id IS NULL AND provider_participant_sid IS NULL)
    OR (event_kind IN ('participant_joined','participant_left','participant_connection_aborted')
      AND connection_id IS NOT NULL AND provider_participant_sid IS NOT NULL)
  )
);
COMMENT ON TABLE public.native_media_observations IS
  'Append-only authenticated provider evidence. A room finish is not a Class Session finish and a join is not attendance.';
CREATE INDEX native_media_observations_room_idx ON public.native_media_observations(room_instance_id,occurred_at,id);
CREATE INDEX native_media_observations_connection_idx ON public.native_media_observations(connection_id,occurred_at,id);
REVOKE ALL ON TABLE public.native_media_observations FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.record_native_media_observation(
  p_owner uuid,p_provider_connection uuid,p_event_id text,p_event_kind text,
  p_occurred_at timestamptz,p_room_name text,p_room_sid text,
  p_participant_identity text,p_participant_sid text,p_payload_digest text,p_signal_hash text
) RETURNS TABLE(receipt_id uuid,replayed boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_room uuid;
  v_connection uuid;
  v_receipt public.native_media_observations%ROWTYPE;
  v_id uuid := gen_random_uuid();
BEGIN
  -- Scope is supplied only by the trusted authenticated callback worker;
  -- bind it to the original canonical association, including late deliveries
  -- for a closed room or a revoked account. No authorization is extended.
  SELECT mr.id INTO STRICT v_room FROM public.native_meeting_room_instances mr
   WHERE mr.owner_id=p_owner AND mr.provider_connection_id=p_provider_connection
     AND mr.provider_room_name=p_room_name;
  IF p_event_kind IN ('participant_joined','participant_left','participant_connection_aborted') THEN
    SELECT mc.id INTO STRICT v_connection FROM public.native_meeting_connections mc
     WHERE mc.room_instance_id=v_room AND mc.provider_identity=p_participant_identity;
  ELSIF p_event_kind NOT IN ('room_started','room_finished') OR p_event_kind IS NULL
    OR p_participant_identity IS NOT NULL OR p_participant_sid IS NOT NULL THEN
    RAISE EXCEPTION 'Invalid native media observation' USING ERRCODE='22023';
  END IF;
  INSERT INTO public.native_media_observations(
    id,room_instance_id,provider_connection_id,connection_id,provider_event_id,
    event_kind,provider_room_sid,provider_participant_sid,occurred_at,payload_digest,signal_hash
  ) VALUES (
    v_id,v_room,p_provider_connection,v_connection,p_event_id,
    p_event_kind,p_room_sid,p_participant_sid,p_occurred_at,p_payload_digest,p_signal_hash
  ) ON CONFLICT (provider_connection_id,provider_event_id) DO NOTHING
  RETURNING * INTO v_receipt;
  IF FOUND THEN
    RETURN QUERY SELECT v_receipt.id,false;
    RETURN;
  END IF;
  SELECT * INTO STRICT v_receipt FROM public.native_media_observations mo
   WHERE mo.provider_connection_id=p_provider_connection AND mo.provider_event_id=p_event_id;
  IF v_receipt.room_instance_id IS DISTINCT FROM v_room
    OR v_receipt.connection_id IS DISTINCT FROM v_connection
    OR v_receipt.event_kind IS DISTINCT FROM p_event_kind
    OR v_receipt.provider_room_sid IS DISTINCT FROM p_room_sid
    OR v_receipt.provider_participant_sid IS DISTINCT FROM p_participant_sid
    OR v_receipt.occurred_at IS DISTINCT FROM p_occurred_at
    OR v_receipt.signal_hash IS DISTINCT FROM p_signal_hash THEN
    RAISE EXCEPTION 'Native media event replay conflict' USING ERRCODE='23505';
  END IF;
  -- A re-delivery can have a new exact-body digest (transport metadata).
  -- Keep the first receipt immutable; normalized correlation must match.
  RETURN QUERY SELECT v_receipt.id,true;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.record_native_media_observation(
 uuid,uuid,text,text,timestamptz,text,text,text,text,text,text
) FROM PUBLIC,becomuna_app;
