-- An organizer can correct an appointment after it has ended.
--
-- Product owner, December 20: "i should be able to edit the event details.
-- come on. this is 101". change_my_calendar_event refused any appointment
-- whose end had passed ('personal calendar event is closed'), so a mistyped
-- end date could never be fixed once it went by. Calendars let the owner of
-- an event edit it at any time.
--
-- * change_my_calendar_event accepts a scheduled appointment whether or not
--   it has ended. A cancelled appointment is still closed.
-- * Moving the times asks invitees to answer again only when the appointment
--   is still upcoming after the change. Correcting a past appointment keeps
--   the replies people gave. The change notice trigger already notifies only
--   for an appointment that ends in the future, so a past correction sends
--   nothing.
-- * Everything else is unchanged: the organizer's own calendar, the expected
--   times guard against a concurrent change, an exact replay returns the
--   saved appointment, and every change is audited.
-- * Cancelling an ended appointment was already allowed.

CREATE OR REPLACE FUNCTION becomuna_auth.change_my_calendar_event(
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
  IF event_record.state<>'scheduled' THEN
    RAISE EXCEPTION 'personal calendar event is closed' USING ERRCODE='23514';
  END IF;
  IF event_record.starts_at<>p_expected_start OR event_record.ends_at<>p_expected_end THEN
    RAISE EXCEPTION 'personal calendar event changed' USING ERRCODE='40001';
  END IF;
  times_moved:=event_record.starts_at<>p_starts OR event_record.ends_at<>p_ends;
  UPDATE public.calendar_events e
    SET title=btrim(p_title),starts_at=p_starts,ends_at=p_ends
    WHERE e.id=p_event;
  IF times_moved AND p_ends>clock_timestamp() THEN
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
