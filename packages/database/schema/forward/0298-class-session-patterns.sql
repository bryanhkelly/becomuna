-- 0298-class-session-patterns: a weekly pattern of class sessions, such as
-- Tuesdays and Thursdays 6 to 8 PM, previewed and then created once.
-- 1. class_session_patterns records each request, so repeating it answers with
--    what was created instead of creating it again.
-- 2. The preview lists every date with what stands in its way and what clashes.
-- 3. Creating places the dates that were not skipped, all or none, with the
--    same function and the same clash check as a single session (0297).
-- Each date keeps its clock time in the named zone, across a clock change.
-- Adds one table and functions. No stored row is rewritten.

CREATE TABLE public.class_session_patterns (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  class_id uuid NOT NULL REFERENCES public.classes(id),
  calendar_id uuid NOT NULL REFERENCES public.calendars(id),
  title text NOT NULL,
  weekdays integer[] NOT NULL,
  first_date date NOT NULL,
  last_date date NOT NULL,
  start_time time NOT NULL,
  end_time time NOT NULL,
  timezone text NOT NULL,
  skipped_dates date[] NOT NULL,
  session_count integer NOT NULL,
  created_by uuid NOT NULL REFERENCES public.persons(id),
  CONSTRAINT class_session_patterns_title_check CHECK (btrim(title) <> '' AND char_length(title) <= 250),
  CONSTRAINT class_session_patterns_weekdays_check CHECK (cardinality(weekdays) BETWEEN 1 AND 7 AND weekdays <@ ARRAY[1,2,3,4,5,6,7]),
  CONSTRAINT class_session_patterns_dates_check CHECK (last_date >= first_date AND last_date - first_date <= 366),
  CONSTRAINT class_session_patterns_times_check CHECK (end_time > start_time),
  CONSTRAINT class_session_patterns_session_count_check CHECK (session_count BETWEEN 1 AND 200)
);
CREATE INDEX class_session_patterns_class_idx ON public.class_session_patterns(class_id);
CREATE INDEX class_session_patterns_calendar_idx ON public.class_session_patterns(calendar_id);
CREATE INDEX class_session_patterns_created_by_idx ON public.class_session_patterns(created_by);
COMMENT ON TABLE public.class_session_patterns IS
  'One request to place a class on a weekly pattern. Its sessions are ordinary class sessions and change on their own afterwards.';
ALTER TABLE public.class_session_patterns ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.class_session_patterns FROM PUBLIC, becomuna_app;

-- ---------------------------------------------------------------------------
-- 1. The dates of a pattern, and what stands in the way of each
-- ---------------------------------------------------------------------------
-- The rules are those instruction_schedule_occurrence enforces.
CREATE FUNCTION becomuna_auth.class_session_pattern_dates(
  p_class uuid,p_weekdays integer[],p_first date,p_last date,p_start time,p_end time,p_timezone text
) RETURNS TABLE(occurs_on date,starts_at timestamptz,ends_at timestamptz,problem text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF p_weekdays IS NULL OR cardinality(p_weekdays) NOT BETWEEN 1 AND 7 OR NOT p_weekdays<@ARRAY[1,2,3,4,5,6,7]
    OR p_first IS NULL OR p_last IS NULL OR p_last<p_first OR p_last-p_first>366
    OR p_start IS NULL OR p_end IS NULL OR p_end<=p_start
    OR NOT EXISTS(SELECT 1 FROM pg_timezone_names z WHERE z.name=p_timezone) THEN
    RAISE EXCEPTION 'class pattern is invalid' USING ERRCODE='check_violation';
  END IF;
  RETURN QUERY
  WITH dates AS (
    SELECT p_first+n AS day FROM generate_series(0,p_last-p_first) n
    WHERE extract(isodow FROM p_first+n)::integer=ANY(p_weekdays)
  ), times AS (
    SELECT dates.day,(dates.day+p_start) AT TIME ZONE p_timezone AS s,
      (dates.day+p_end) AT TIME ZONE p_timezone AS e FROM dates
  )
  SELECT t.day,t.s,t.e,CASE
    WHEN t.e<=t.s THEN 'no_such_time'
    WHEN c.state NOT IN ('planned','active') OR c.delivery_mode='self_paced'
      OR d.state NOT IN ('planned','active') THEN 'class_closed'
    WHEN t.s<c.starts_at OR t.e>c.ends_at OR t.s<d.starts_at OR t.e>d.ends_at THEN 'outside_class'
    WHEN EXISTS(SELECT 1 FROM class_sessions cs JOIN calendar_events ev ON ev.id=cs.event_id
      WHERE cs.class_id=c.id AND cs.state IN ('scheduled','in_progress') AND ev.state='scheduled'
        AND ev.starts_at<t.e AND ev.ends_at>t.s) THEN 'already_scheduled'
    WHEN NOT EXISTS(SELECT 1 FROM class_staff_assignments a WHERE a.class_id=c.id
      AND a.role IN ('teacher','instructor','facilitator')
      AND a.valid_from<=t.s AND (a.valid_to IS NULL OR a.valid_to>=t.e)) THEN 'no_teacher' END
  FROM times t JOIN classes c ON c.id=p_class JOIN deployments d ON d.id=c.deployment_id
  ORDER BY t.day;
END $$;
COMMENT ON FUNCTION becomuna_auth.class_session_pattern_dates(uuid,integer[],date,date,time,time,text) IS
  'Internal: the dates of a weekly pattern. Callers check that the actor may schedule the class.';

CREATE FUNCTION becomuna_auth.class_session_pattern_check(
  p_class uuid,p_weekdays integer[],p_first date,p_last date,p_start time,p_end time,p_timezone text
) RETURNS TABLE(occurs_on date,starts_at timestamptz,ends_at timestamptz,problem text,clashes jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.can_schedule_class(p_class) THEN
    RAISE EXCEPTION 'class not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.class_session_pattern_dates(
      p_class,p_weekdays,p_first,p_last,p_start,p_end,p_timezone))>200 THEN
    RAISE EXCEPTION 'class pattern has too many dates' USING ERRCODE='check_violation';
  END IF;
  RETURN QUERY
  WITH dates AS MATERIALIZED (
    SELECT * FROM becomuna_auth.class_session_pattern_dates(
      p_class,p_weekdays,p_first,p_last,p_start,p_end,p_timezone)
  )
  SELECT d.occurs_on,d.starts_at,d.ends_at,d.problem,coalesce(found.items,'[]'::jsonb)
  FROM dates d LEFT JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('clash_key',c.clash_key,'kind',c.kind,'person_name',c.person_name,
      'title',c.title,'starts_at',c.starts_at,'ends_at',c.ends_at,'time_zone',c.time_zone)
      ORDER BY c.kind,c.person_name,c.starts_at NULLS LAST,c.clash_key) AS items
    FROM becomuna_auth.class_session_clashes(p_class,NULL,d.starts_at,d.ends_at) c
  ) found ON d.problem IS NULL
  ORDER BY d.occurs_on;
END $$;

-- ---------------------------------------------------------------------------
-- 2. Create the sessions of a pattern, once
-- ---------------------------------------------------------------------------
CREATE FUNCTION becomuna_auth.create_class_session_pattern(
  p_session uuid,p_digest text,p_pattern uuid,p_class uuid,p_calendar uuid,p_title text,
  p_weekdays integer[],p_first date,p_last date,p_start time,p_end time,p_timezone text,
  p_skipped date[],p_organization uuid,p_operation uuid,p_accepted text[]
) RETURNS TABLE(session_count integer,repeated boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_deployment uuid; v_prior class_session_patterns%ROWTYPE; v_date record; v_count integer:=0;
  v_weekdays integer[]; v_skipped date[];
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT c.deployment_id INTO v_deployment FROM classes c JOIN deployments d ON d.id=c.deployment_id
  JOIN operations o ON o.id=d.operation_id
  WHERE c.id=p_class AND d.operation_id=p_operation AND o.operator_id=p_organization FOR UPDATE OF c;
  IF v_deployment IS NULL THEN
    RAISE EXCEPTION 'class not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,p_operation,v_deployment,p_class,'write_catalog');
  SELECT array_agg(DISTINCT w ORDER BY w) INTO v_weekdays FROM unnest(p_weekdays) w;
  SELECT coalesce(array_agg(DISTINCT s ORDER BY s),'{}') INTO v_skipped FROM unnest(p_skipped) s;

  SELECT * INTO v_prior FROM class_session_patterns WHERE id=p_pattern;
  IF v_prior.id IS NOT NULL THEN
    IF (v_prior.class_id,v_prior.calendar_id,v_prior.title,v_prior.weekdays,v_prior.first_date,v_prior.last_date,
        v_prior.start_time,v_prior.end_time,v_prior.timezone,v_prior.skipped_dates,v_prior.created_by)
      IS DISTINCT FROM (p_class,p_calendar,p_title,v_weekdays,p_first,p_last,p_start,p_end,p_timezone,
        v_skipped,becomuna_auth.actor()) THEN
      RAISE EXCEPTION 'class pattern replay mismatch' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT v_prior.session_count,true;
    RETURN;
  END IF;

  FOR v_date IN SELECT * FROM becomuna_auth.class_session_pattern_dates(
    p_class,v_weekdays,p_first,p_last,p_start,p_end,p_timezone) dates
    WHERE NOT dates.occurs_on=ANY(v_skipped) ORDER BY dates.occurs_on
  LOOP
    IF v_date.problem IS NOT NULL THEN
      RAISE EXCEPTION 'class pattern date unavailable' USING ERRCODE='check_violation';
    END IF;
    v_count:=v_count+1;
    IF v_count>200 THEN
      RAISE EXCEPTION 'class pattern has too many dates' USING ERRCODE='check_violation';
    END IF;
    PERFORM becomuna_auth.schedule_class_session(p_session,p_digest,p_class,
      md5(p_pattern::text||':session:'||v_date.occurs_on)::uuid,
      md5(p_pattern::text||':event:'||v_date.occurs_on)::uuid,
      p_calendar,p_title,v_date.starts_at,v_date.ends_at,p_organization,p_operation,p_accepted);
  END LOOP;
  IF v_count=0 THEN
    RAISE EXCEPTION 'class pattern has no dates' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO class_session_patterns(id,class_id,calendar_id,title,weekdays,first_date,last_date,
    start_time,end_time,timezone,skipped_dates,session_count,created_by)
  VALUES(p_pattern,p_class,p_calendar,p_title,v_weekdays,p_first,p_last,p_start,p_end,p_timezone,
    v_skipped,v_count,becomuna_auth.actor());
  RETURN QUERY SELECT v_count,false;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.class_session_pattern_dates(uuid,integer[],date,date,time,time,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_session_pattern_check(uuid,integer[],date,date,time,time,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.create_class_session_pattern(uuid,text,uuid,uuid,uuid,text,integer[],date,date,time,time,text,date[],uuid,uuid,text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_session_pattern_check(uuid,integer[],date,date,time,time,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_class_session_pattern(uuid,text,uuid,uuid,uuid,text,integer[],date,date,time,time,text,date[],uuid,uuid,text[]) TO becomuna_app;
