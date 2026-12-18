-- WS-CALENDAR: repeating organization events and "this and following" edits.
--
-- 1. Organization event series reuse the 0129 series tables: an organization
--    event is a calendar event on the operation's "Organization events"
--    calendar, so a series row names that calendar and each occurrence names
--    the event. Each occurrence is an ordinary organization event (draft,
--    published, invited, rescheduled and cancelled on its own).
-- 2. Appointment series and organization event series can be changed from one
--    occurrence on: the new time and length apply to it, and each later
--    scheduled occurrence keeps its place in the pattern at the new local
--    time. Organization event series can also be cancelled from one on.

COMMENT ON TABLE public.calendar_event_series
  IS 'Repeating personal appointment or organization event; each occurrence is a calendar event';

-- ---------------------------------------------------------------------------
-- 1. Organization event series
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.create_organization_event_series(
  p_session uuid,p_digest text,p_operation uuid,p_series uuid,p_purpose text,p_visibility text,
  p_title text,p_description text,p_starts timestamptz,p_ends timestamptz,p_timezone text,
  p_site uuid,p_space uuid,p_frequency text,p_interval integer,p_count integer
) RETURNS TABLE(series_id uuid,sequence integer,event_id uuid,starts_at timestamptz,ends_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid; existing public.calendar_event_series%ROWTYPE; v_start timestamptz; v_event uuid;
BEGIN
  actor_id:=becomuna_auth.require_organization_event_actor(p_session,p_digest,p_operation);
  IF p_series IS NULL OR p_frequency IS NULL OR p_frequency NOT IN ('daily','weekly','monthly')
    OR p_interval IS NULL OR p_interval NOT BETWEEN 1 AND 12
    OR p_count IS NULL OR p_count NOT BETWEEN 2 AND 52
    OR p_starts IS NULL OR p_ends IS NULL OR p_ends<=p_starts
    OR date_trunc('minute',p_starts)<>p_starts OR date_trunc('minute',p_ends)<>p_ends
    OR p_timezone IS NULL OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=p_timezone) THEN
    RAISE EXCEPTION 'invalid organization event series' USING ERRCODE='23514';
  END IF;
  IF becomuna_auth.calendar_series_start(p_starts,p_timezone,p_frequency,p_interval,p_count)
      > p_starts+interval '2 years' THEN
    RAISE EXCEPTION 'organization event series is longer than two years' USING ERRCODE='23514';
  END IF;
  PERFORM pg_advisory_xact_lock(173,hashtext('calendar-series:'||p_series::text));
  SELECT * INTO existing FROM public.calendar_event_series s WHERE s.id=p_series FOR UPDATE;
  IF existing.id IS NOT NULL AND (existing.organizer_person_id<>actor_id
      OR existing.title<>btrim(p_title) OR existing.first_starts_at<>p_starts
      OR existing.duration_minutes*interval '1 minute'<>p_ends-p_starts OR existing.frequency<>p_frequency
      OR existing.interval_count<>p_interval OR existing.occurrence_count<>p_count
      OR NOT EXISTS(SELECT 1 FROM public.calendars c WHERE c.id=existing.calendar_id
        AND c.operation_id=p_operation AND c.owner_person_id IS NULL)) THEN
    RAISE EXCEPTION 'organization event series idempotency conflict' USING ERRCODE='23505';
  END IF;
  FOR i IN 1..p_count LOOP
    v_start:=becomuna_auth.calendar_series_start(p_starts,p_timezone,p_frequency,p_interval,i);
    v_event:=md5('organization-event-series-occurrence:'||p_series::text||':'||i::text)::uuid;
    -- Validates the purpose, visibility, title, site and room, and replays an
    -- occurrence created by an earlier attempt.
    PERFORM 1 FROM becomuna_auth.create_organization_event(
      p_session,p_digest,p_operation,v_event,p_purpose,p_visibility,p_title,p_description,
      v_start,v_start+(p_ends-p_starts),p_timezone,p_site,p_space);
    IF i=1 AND existing.id IS NULL THEN
      INSERT INTO public.calendar_event_series(id,calendar_id,organizer_person_id,title,
        first_starts_at,duration_minutes,frequency,interval_count,occurrence_count)
      SELECT p_series,e.calendar_id,actor_id,btrim(p_title),p_starts,
        (extract(epoch FROM p_ends-p_starts)/60)::integer,p_frequency,p_interval,p_count
      FROM public.calendar_events e WHERE e.id=v_event;
      INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
      VALUES(gen_random_uuid(),actor_id,p_session,'organization_event.series_created','calendar_event_series',
        p_series,clock_timestamp(),jsonb_build_object('frequency',p_frequency,'interval',p_interval,'count',p_count));
    END IF;
    INSERT INTO public.calendar_series_occurrences(id,series_id,sequence,event_id)
    VALUES(v_event,p_series,i,v_event) ON CONFLICT DO NOTHING;
  END LOOP;
  RETURN QUERY
  SELECT o.series_id,o.sequence,o.event_id,e.starts_at,e.ends_at
  FROM public.calendar_series_occurrences o JOIN public.calendar_events e ON e.id=o.event_id
  WHERE o.series_id=p_series ORDER BY o.sequence;
END $$;

-- Series facts for an organization event the actor may manage.
CREATE FUNCTION becomuna_auth.organization_event_series_of(p_event uuid)
RETURNS TABLE(
  series_id uuid,frequency text,interval_count integer,occurrence_count integer,
  sequence integer,scheduled_following integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT s.id,s.frequency,s.interval_count,s.occurrence_count,o.sequence,
    (SELECT count(*)::integer FROM public.calendar_series_occurrences later
       JOIN public.calendar_events le ON le.id=later.event_id
     WHERE later.series_id=s.id AND later.sequence>=o.sequence
       AND le.state='scheduled' AND le.ends_at>now())
  FROM public.calendar_series_occurrences o
  JOIN public.calendar_event_series s ON s.id=o.series_id
  JOIN public.calendars c ON c.id=s.calendar_id AND c.owner_person_id IS NULL
  JOIN public.interest_events i ON i.id=o.event_id
  WHERE o.event_id=p_event AND becomuna_auth.organization_event_authorized(c.operation_id)
$$;

-- The series and position of an occurrence, for a command. Organization
-- series need event management in the operation; appointment series need the
-- organizer.
CREATE FUNCTION becomuna_auth.calendar_series_position(p_event uuid,p_actor uuid,p_organization boolean)
RETURNS TABLE(series_id uuid,sequence integer,frequency text,interval_count integer,timezone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT s.id,o.sequence,s.frequency,s.interval_count,c.timezone
  FROM public.calendar_series_occurrences o
  JOIN public.calendar_event_series s ON s.id=o.series_id
  JOIN public.calendars c ON c.id=s.calendar_id
  WHERE o.event_id=p_event
    AND CASE WHEN p_organization
      THEN c.owner_person_id IS NULL AND EXISTS(SELECT 1 FROM public.interest_events i WHERE i.id=o.event_id)
        AND becomuna_auth.organization_event_authorized(c.operation_id)
      ELSE c.owner_person_id=p_actor AND s.organizer_person_id=p_actor END
$$;

CREATE FUNCTION becomuna_auth.cancel_organization_event_series_from(
  p_session uuid,p_digest text,p_event uuid
) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; pos record; v_cancelled integer:=0; r record;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT * INTO pos FROM becomuna_auth.calendar_series_position(p_event,actor_id,true);
  IF pos.series_id IS NULL THEN
    RAISE EXCEPTION 'organization event series occurrence not found' USING ERRCODE='02000';
  END IF;
  PERFORM pg_advisory_xact_lock(173,hashtext('calendar-series:'||pos.series_id::text));
  FOR r IN
    SELECT o.event_id,i.revision FROM public.calendar_series_occurrences o
    JOIN public.calendar_events e ON e.id=o.event_id
    JOIN public.interest_events i ON i.id=o.event_id
    WHERE o.series_id=pos.series_id AND o.sequence>=pos.sequence
      AND e.state='scheduled' AND e.ends_at>clock_timestamp()
    ORDER BY o.sequence
  LOOP
    PERFORM 1 FROM becomuna_auth.cancel_organization_event(p_session,p_digest,r.event_id,r.revision);
    v_cancelled:=v_cancelled+1;
  END LOOP;
  RETURN v_cancelled;
END $$;

-- ---------------------------------------------------------------------------
-- 2. This and following
-- ---------------------------------------------------------------------------

-- Moves an occurrence and every later scheduled one that has not ended to the
-- new local time and length, keeping each in its place in the pattern, and
-- renames them. Returns the number changed. Replays change nothing more.
CREATE FUNCTION becomuna_auth.change_calendar_series_from(
  p_session uuid,p_digest text,p_event uuid,p_organization boolean,
  p_title text,p_description text,p_starts timestamptz,p_ends timestamptz
) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid; pos record; r record; v_start timestamptz; v_changed integer:=0;
  ev becomuna_auth.organization_event;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  IF p_starts IS NULL OR p_ends IS NULL OR p_ends<=p_starts
    OR date_trunc('minute',p_starts)<>p_starts OR date_trunc('minute',p_ends)<>p_ends
    OR btrim(coalesce(p_title,''))='' THEN
    RAISE EXCEPTION 'invalid series change' USING ERRCODE='23514';
  END IF;
  SELECT * INTO pos FROM becomuna_auth.calendar_series_position(p_event,actor_id,p_organization);
  IF pos.series_id IS NULL THEN
    RAISE EXCEPTION 'calendar series occurrence not found' USING ERRCODE='02000';
  END IF;
  PERFORM pg_advisory_xact_lock(173,hashtext('calendar-series:'||pos.series_id::text));
  FOR r IN
    SELECT o.event_id,o.sequence,e.starts_at,e.ends_at FROM public.calendar_series_occurrences o
    JOIN public.calendar_events e ON e.id=o.event_id
    WHERE o.series_id=pos.series_id AND o.sequence>=pos.sequence
      AND e.state='scheduled' AND (e.ends_at>clock_timestamp() OR o.event_id=p_event)
    ORDER BY o.sequence
  LOOP
    v_start:=becomuna_auth.calendar_series_start(p_starts,pos.timezone,pos.frequency,
      pos.interval_count,r.sequence-pos.sequence+1);
    IF p_organization THEN
      SELECT * INTO ev FROM becomuna_auth.organization_event_record(r.event_id);
      IF ev.title IS DISTINCT FROM btrim(p_title)
        OR ev.description IS DISTINCT FROM nullif(btrim(coalesce(p_description,'')),'') THEN
        PERFORM 1 FROM becomuna_auth.revise_organization_event(p_session,p_digest,r.event_id,
          ev.revision,p_title,p_description,ev.visibility);
      END IF;
      IF r.starts_at<>v_start OR r.ends_at<>v_start+(p_ends-p_starts) THEN
        PERFORM 1 FROM becomuna_auth.reschedule_organization_event(p_session,p_digest,r.event_id,
          r.starts_at,r.ends_at,v_start,v_start+(p_ends-p_starts),ev.space_id);
      END IF;
    ELSE
      PERFORM 1 FROM becomuna_auth.change_my_calendar_event(p_session,p_digest,r.event_id,
        r.starts_at,r.ends_at,p_title,v_start,v_start+(p_ends-p_starts));
    END IF;
    v_changed:=v_changed+1;
  END LOOP;
  IF pos.sequence=1 THEN
    UPDATE public.calendar_event_series s SET title=btrim(p_title),first_starts_at=p_starts,
      duration_minutes=(extract(epoch FROM p_ends-p_starts)/60)::integer
    WHERE s.id=pos.series_id;
  END IF;
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
  VALUES(gen_random_uuid(),actor_id,p_session,'calendar.series_changed_from','calendar_event_series',
    pos.series_id,clock_timestamp(),jsonb_build_object('sequence',pos.sequence,'changed',v_changed));
  RETURN v_changed;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.create_organization_event_series(uuid,text,uuid,uuid,text,text,text,text,timestamptz,timestamptz,text,uuid,uuid,text,integer,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_event_series_of(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.calendar_series_position(uuid,uuid,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.cancel_organization_event_series_from(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.change_calendar_series_from(uuid,text,uuid,boolean,text,text,timestamptz,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_organization_event_series(uuid,text,uuid,uuid,text,text,text,text,timestamptz,timestamptz,text,uuid,uuid,text,integer,integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_event_series_of(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.cancel_organization_event_series_from(uuid,text,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.change_calendar_series_from(uuid,text,uuid,boolean,text,text,timestamptz,timestamptz) TO becomuna_app;
