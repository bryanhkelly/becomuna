-- WS-CALENDAR slice 4: organizer-owned changes to personal appointments.
-- Change edits title and times against the expected current times; moving the
-- times returns every invitee to 'invited' because an answer to the old time
-- no longer holds. Cancel is organizer-only and an exact repeat is a no-op.

CREATE FUNCTION becomuna_auth.change_my_calendar_event(
  p_session uuid,p_digest text,p_event uuid,
  p_expected_start timestamptz,p_expected_end timestamptz,
  p_title text,p_starts timestamptz,p_ends timestamptz
) RETURNS TABLE(
  event_id uuid,calendar_id uuid,title text,event_state text,
  organization_id uuid,organization_name text,operation_id uuid,
  starts_at timestamptz,ends_at timestamptz,timezone text,
  organizer_person_id uuid,participants jsonb
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  event_record public.calendar_events%ROWTYPE;
  times_moved boolean;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  IF p_event IS NULL OR p_expected_start IS NULL OR p_expected_end IS NULL
    OR p_title IS NULL OR btrim(p_title)='' OR length(p_title)>200
    OR p_starts IS NULL OR p_ends IS NULL OR p_ends<=p_starts
    OR p_ends-p_starts>interval '366 days' THEN
    RAISE EXCEPTION 'invalid personal calendar event' USING ERRCODE='23514';
  END IF;
  PERFORM pg_advisory_xact_lock(173,hashtext(p_event::text));
  SELECT e.* INTO event_record FROM public.calendar_events e
    JOIN public.calendars c ON c.id=e.calendar_id
    WHERE e.id=p_event AND c.owner_person_id=actor_id FOR UPDATE OF e;
  IF event_record.id IS NULL THEN
    RAISE EXCEPTION 'personal calendar event not found' USING ERRCODE='02000';
  END IF;
  -- Exact replay of a change that already landed.
  IF event_record.starts_at=p_starts AND event_record.ends_at=p_ends
    AND event_record.title=btrim(p_title) AND event_record.state='scheduled' THEN
    RETURN QUERY SELECT * FROM becomuna_auth.my_calendar_event(p_event);
    RETURN;
  END IF;
  IF event_record.state<>'scheduled' OR event_record.ends_at<=clock_timestamp() THEN
    RAISE EXCEPTION 'personal calendar event is closed' USING ERRCODE='23514';
  END IF;
  IF event_record.starts_at<>p_expected_start OR event_record.ends_at<>p_expected_end THEN
    RAISE EXCEPTION 'personal calendar event changed' USING ERRCODE='40001';
  END IF;
  times_moved:=event_record.starts_at<>p_starts OR event_record.ends_at<>p_ends;
  UPDATE public.calendar_events e
    SET title=btrim(p_title),starts_at=p_starts,ends_at=p_ends
    WHERE e.id=p_event;
  IF times_moved THEN
    UPDATE public.calendar_participants cp
      SET response_state='invited',responded_at=NULL
      WHERE cp.event_id=p_event AND cp.role='invitee' AND cp.response_state<>'invited';
  END IF;
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
  VALUES(gen_random_uuid(),actor_id,p_session,'personal_calendar.event_changed',
    'calendar_event',p_event,clock_timestamp(),jsonb_build_object(
      'previous_starts_at',event_record.starts_at,'previous_ends_at',event_record.ends_at,
      'starts_at',p_starts,'ends_at',p_ends,'times_moved',times_moved));
  RETURN QUERY SELECT * FROM becomuna_auth.my_calendar_event(p_event);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.change_my_calendar_event(uuid,text,uuid,timestamptz,timestamptz,text,timestamptz,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.change_my_calendar_event(uuid,text,uuid,timestamptz,timestamptz,text,timestamptz,timestamptz) TO becomuna_app;

CREATE FUNCTION becomuna_auth.cancel_my_calendar_event(
  p_session uuid,p_digest text,p_event uuid
) RETURNS TABLE(
  event_id uuid,calendar_id uuid,title text,event_state text,
  organization_id uuid,organization_name text,operation_id uuid,
  starts_at timestamptz,ends_at timestamptz,timezone text,
  organizer_person_id uuid,participants jsonb
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  event_record public.calendar_events%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM pg_advisory_xact_lock(173,hashtext(p_event::text));
  SELECT e.* INTO event_record FROM public.calendar_events e
    JOIN public.calendars c ON c.id=e.calendar_id
    WHERE e.id=p_event AND c.owner_person_id=actor_id FOR UPDATE OF e;
  IF event_record.id IS NULL THEN
    RAISE EXCEPTION 'personal calendar event not found' USING ERRCODE='02000';
  END IF;
  IF event_record.state='cancelled' THEN
    RETURN QUERY SELECT * FROM becomuna_auth.my_calendar_event(p_event);
    RETURN;
  END IF;
  IF event_record.state<>'scheduled' THEN
    RAISE EXCEPTION 'personal calendar event is closed' USING ERRCODE='23514';
  END IF;
  UPDATE public.calendar_events e SET state='cancelled' WHERE e.id=p_event;
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
  VALUES(gen_random_uuid(),actor_id,p_session,'personal_calendar.event_cancelled',
    'calendar_event',p_event,clock_timestamp(),'{}'::jsonb);
  RETURN QUERY SELECT * FROM becomuna_auth.my_calendar_event(p_event);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.cancel_my_calendar_event(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.cancel_my_calendar_event(uuid,text,uuid) TO becomuna_app;
