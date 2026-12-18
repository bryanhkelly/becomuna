-- WS-CALENDAR: repeating personal appointments and the server-side workspace
-- calendar read.
--
-- 1. Repeating appointments are materialized as ordinary personal calendar
--    events, one per occurrence, created through create_my_calendar_event, so
--    validation, invitees, answers, notifications, reminders and the
--    subscription feed treat each occurrence like any appointment. A series
--    repeats daily, weekly or monthly, every 1 to 12 periods, 2 to 52 times,
--    within two years of its first start. Occurrences keep the first
--    occurrence's local wall-clock time in the calendar's time zone across
--    daylight-saving changes; a monthly series on a day the month lacks falls
--    on the month's last day. Cancelling an occurrence "and following"
--    cancels it and every later scheduled occurrence.
-- 2. workspace_calendar_range is one paged read of the actor's own schedule
--    in one workspace operation: learning, teaching, facilitation, conference
--    bookings and supervision duties, with the record identifiers the
--    workspace screens already use.

CREATE TABLE public.calendar_event_series (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  calendar_id uuid NOT NULL REFERENCES public.calendars(id),
  organizer_person_id uuid NOT NULL REFERENCES public.persons(id),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 1 AND 200),
  first_starts_at timestamptz NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes BETWEEN 1 AND 527040),
  frequency text NOT NULL CHECK (frequency IN ('daily','weekly','monthly')),
  interval_count integer NOT NULL CHECK (interval_count BETWEEN 1 AND 12),
  occurrence_count integer NOT NULL CHECK (occurrence_count BETWEEN 2 AND 52)
);
CREATE INDEX calendar_event_series_calendar ON public.calendar_event_series(calendar_id);
CREATE INDEX calendar_event_series_organizer ON public.calendar_event_series(organizer_person_id);
COMMENT ON TABLE public.calendar_event_series
  IS 'Repeating personal appointment; each occurrence is a calendar event';
REVOKE ALL ON public.calendar_event_series FROM PUBLIC, becomuna_app;

CREATE TABLE public.calendar_series_occurrences (
  id uuid PRIMARY KEY,
  series_id uuid NOT NULL REFERENCES public.calendar_event_series(id),
  sequence integer NOT NULL CHECK (sequence BETWEEN 1 AND 52),
  event_id uuid NOT NULL UNIQUE REFERENCES public.calendar_events(id),
  UNIQUE (series_id, sequence)
);
COMMENT ON TABLE public.calendar_series_occurrences
  IS 'Calendar event materialized for one occurrence of a series';
REVOKE ALL ON public.calendar_series_occurrences FROM PUBLIC, becomuna_app;

-- Start of occurrence p_sequence (1-based), in the calendar's wall-clock time.
CREATE FUNCTION becomuna_auth.calendar_series_start(
  p_first timestamptz,p_timezone text,p_frequency text,p_interval integer,p_sequence integer
) RETURNS timestamptz
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT ((p_first AT TIME ZONE p_timezone) + CASE p_frequency
      WHEN 'daily' THEN make_interval(days=>p_interval*(p_sequence-1))
      WHEN 'weekly' THEN make_interval(days=>7*p_interval*(p_sequence-1))
      ELSE make_interval(months=>p_interval*(p_sequence-1)) END) AT TIME ZONE p_timezone
$$;

CREATE FUNCTION becomuna_auth.create_my_calendar_series(
  p_session uuid,p_digest text,p_operation uuid,p_series uuid,
  p_title text,p_starts timestamptz,p_ends timestamptz,p_timezone text,
  p_invitees uuid[],p_frequency text,p_interval integer,p_count integer
) RETURNS TABLE(series_id uuid,sequence integer,event_id uuid,starts_at timestamptz,ends_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid; existing public.calendar_event_series%ROWTYPE; v_calendar uuid;
  v_start timestamptz; v_event uuid;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  IF p_series IS NULL OR p_frequency IS NULL OR p_frequency NOT IN ('daily','weekly','monthly')
    OR p_interval IS NULL OR p_interval NOT BETWEEN 1 AND 12
    OR p_count IS NULL OR p_count NOT BETWEEN 2 AND 52
    OR p_starts IS NULL OR p_ends IS NULL OR p_ends<=p_starts
    OR date_trunc('minute',p_starts)<>p_starts OR date_trunc('minute',p_ends)<>p_ends
    OR p_timezone IS NULL OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=p_timezone) THEN
    RAISE EXCEPTION 'invalid calendar series' USING ERRCODE='23514';
  END IF;
  IF becomuna_auth.calendar_series_start(p_starts,p_timezone,p_frequency,p_interval,p_count)
      > p_starts+interval '2 years' THEN
    RAISE EXCEPTION 'calendar series is longer than two years' USING ERRCODE='23514';
  END IF;
  PERFORM pg_advisory_xact_lock(173,hashtext('calendar-series:'||p_series::text));
  SELECT * INTO existing FROM public.calendar_event_series s WHERE s.id=p_series FOR UPDATE;
  IF existing.id IS NOT NULL AND (existing.organizer_person_id<>actor_id
      OR existing.title<>btrim(p_title) OR existing.first_starts_at<>p_starts
      OR existing.duration_minutes*interval '1 minute'<>p_ends-p_starts OR existing.frequency<>p_frequency
      OR existing.interval_count<>p_interval OR existing.occurrence_count<>p_count) THEN
    RAISE EXCEPTION 'calendar series idempotency conflict' USING ERRCODE='23505';
  END IF;
  FOR i IN 1..p_count LOOP
    v_start:=becomuna_auth.calendar_series_start(p_starts,p_timezone,p_frequency,p_interval,i);
    v_event:=md5('calendar-series-occurrence:'||p_series::text||':'||i::text)::uuid;
    -- Validates the operation, organizer, invitees, title and time zone, and
    -- replays an occurrence created by an earlier attempt.
    PERFORM 1 FROM becomuna_auth.create_my_calendar_event(
      p_session,p_digest,p_operation,v_event,p_title,v_start,v_start+(p_ends-p_starts),
      p_timezone,p_invitees);
    IF i=1 AND existing.id IS NULL THEN
      SELECT e.calendar_id INTO v_calendar FROM public.calendar_events e WHERE e.id=v_event;
      INSERT INTO public.calendar_event_series(id,calendar_id,organizer_person_id,title,
        first_starts_at,duration_minutes,frequency,interval_count,occurrence_count)
      VALUES(p_series,v_calendar,actor_id,btrim(p_title),p_starts,(extract(epoch FROM p_ends-p_starts)/60)::integer,
        p_frequency,p_interval,p_count);
      INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
      VALUES(gen_random_uuid(),actor_id,p_session,'personal_calendar.series_created','calendar_event_series',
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

-- Series facts for an occurrence the actor can read on My Calendar.
CREATE FUNCTION becomuna_auth.my_calendar_event_series(p_event uuid)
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
  WHERE o.event_id=p_event
    AND EXISTS(SELECT 1 FROM public.calendar_participants cp
      WHERE cp.event_id=p_event AND cp.person_id=becomuna_auth.actor())
$$;

-- Cancel an occurrence and every later scheduled occurrence of its series.
CREATE FUNCTION becomuna_auth.cancel_my_calendar_series_from(
  p_session uuid,p_digest text,p_event uuid
) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; v_series uuid; v_sequence integer; v_cancelled integer:=0; r record;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT o.series_id,o.sequence INTO v_series,v_sequence
  FROM public.calendar_series_occurrences o
  JOIN public.calendar_event_series s ON s.id=o.series_id
  WHERE o.event_id=p_event AND s.organizer_person_id=actor_id;
  IF v_series IS NULL THEN
    RAISE EXCEPTION 'calendar series occurrence not found' USING ERRCODE='02000';
  END IF;
  PERFORM pg_advisory_xact_lock(173,hashtext('calendar-series:'||v_series::text));
  FOR r IN
    SELECT o.event_id FROM public.calendar_series_occurrences o
    JOIN public.calendar_events e ON e.id=o.event_id
    WHERE o.series_id=v_series AND o.sequence>=v_sequence
      AND e.state='scheduled' AND e.ends_at>clock_timestamp()
    ORDER BY o.sequence
  LOOP
    PERFORM 1 FROM becomuna_auth.cancel_my_calendar_event(p_session,p_digest,r.event_id);
    v_cancelled:=v_cancelled+1;
  END LOOP;
  RETURN v_cancelled;
END $$;

-- The actor's own schedule in one workspace operation, one row per record.
-- Record identifiers: the class session for learning, teaching and
-- facilitation; the booking for conferences; the supervision assignment for
-- supervision. A class session is learning when the actor is enrolled,
-- otherwise teaching when assigned to its class, otherwise facilitation.
CREATE FUNCTION becomuna_auth.workspace_calendar_range(
  p_operation uuid,p_start timestamptz,p_end timestamptz,
  p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(
  row_key uuid,record_id uuid,event_id uuid,source_kind text,class_id uuid,
  delivery_mode text,title text,record_state text,starts_at timestamptz,ends_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid:=becomuna_auth.actor();
BEGIN
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  IF v_actor IS NULL OR p_start IS NULL OR p_end IS NULL OR p_end<=p_start
    OR p_end-p_start>interval '186 days' THEN
    RAISE EXCEPTION 'invalid workspace calendar range' USING ERRCODE='23514';
  END IF;
  RETURN QUERY
  WITH sessions AS (
    SELECT s.id AS record_id,e.id AS event_id,s.class_id,s.delivery_mode,e.title,s.state,
      e.starts_at,e.ends_at,
      CASE
        WHEN EXISTS(SELECT 1 FROM public.class_enrollments ce
          WHERE ce.class_id=s.class_id AND ce.person_id=v_actor AND ce.operation_id=p_operation
            AND ce.state IN ('active','pending','completed','withdrawn','transferred')
            AND ce.starts_at<=e.starts_at AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)) THEN 'learning'
        WHEN EXISTS(SELECT 1 FROM public.class_staff_assignments a
          WHERE a.class_id=s.class_id AND a.person_id=v_actor
            AND a.valid_from<=e.starts_at AND (a.valid_to IS NULL OR a.valid_to>e.starts_at)) THEN 'teaching'
        WHEN EXISTS(SELECT 1 FROM public.session_staff ss
          WHERE ss.session_id=s.id AND ss.person_id=v_actor AND ss.role='facilitator') THEN 'facilitation'
      END AS source_kind
    FROM public.class_sessions s
    JOIN public.calendar_events e ON e.id=s.event_id
    JOIN public.classes cls ON cls.id=s.class_id
    JOIN public.deployments d ON d.id=cls.deployment_id
    WHERE d.operation_id=p_operation AND e.starts_at<p_end AND e.ends_at>p_start
  ), entries AS (
    SELECT md5('workspace-calendar:session:'||x.record_id::text)::uuid AS row_key,x.record_id,x.event_id,
      x.source_kind,x.class_id,x.delivery_mode,x.title,x.state AS record_state,x.starts_at,x.ends_at
    FROM sessions x WHERE x.source_kind IS NOT NULL
    UNION ALL
    SELECT md5('workspace-calendar:conference:'||b.id::text)::uuid,b.id,e.id,'conference',NULL::uuid,
      NULL::text,coalesce(sr.title,e.title),b.state,e.starts_at,e.ends_at
    FROM public.conference_bookings b
    JOIN public.conference_slots cs ON cs.id=b.slot_id
    JOIN public.conference_series sr ON sr.id=cs.series_id
    JOIN public.calendar_events e ON e.id=cs.event_id
    WHERE sr.operation_id=p_operation AND e.starts_at<p_end AND e.ends_at>p_start
      AND (b.booker_id=v_actor OR b.learner_id=v_actor
        OR (sr.organizer_id=v_actor AND b.state IN ('booked','completed','no_show')))
    UNION ALL
    SELECT md5('workspace-calendar:supervision:'||st.id::text)::uuid,st.id,e.id,'supervision',NULL::uuid,
      NULL::text,coalesce(sp.name,e.title),
      CASE WHEN st.released_at IS NULL THEN 'assigned' ELSE 'released' END,e.starts_at,e.ends_at
    FROM public.supervision_staff st
    JOIN public.supervision_blocks bl ON bl.id=st.block_id
    JOIN public.calendar_events e ON e.id=bl.event_id
    LEFT JOIN public.spaces sp ON sp.id=bl.space_id
    WHERE bl.operation_id=p_operation AND st.person_id=v_actor
      AND e.starts_at<p_end AND e.ends_at>p_start
  )
  SELECT r.row_key,r.record_id,r.event_id,r.source_kind,r.class_id,r.delivery_mode,r.title,
    r.record_state,r.starts_at,r.ends_at
  FROM entries r
  WHERE p_after IS NULL OR r.row_key>p_after
  ORDER BY r.row_key
  LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.calendar_series_start(timestamptz,text,text,integer,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.create_my_calendar_series(uuid,text,uuid,uuid,text,timestamptz,timestamptz,text,uuid[],text,integer,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_calendar_event_series(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.cancel_my_calendar_series_from(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.workspace_calendar_range(uuid,timestamptz,timestamptz,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_my_calendar_series(uuid,text,uuid,uuid,text,timestamptz,timestamptz,text,uuid[],text,integer,integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_calendar_event_series(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.cancel_my_calendar_series_from(uuid,text,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.workspace_calendar_range(uuid,timestamptz,timestamptz,integer,uuid) TO becomuna_app;
