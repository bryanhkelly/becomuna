-- 0303-class-dates: dates of a class from the plan of its course, and changing
-- or cancelling the dates that remain.
-- 1. class_session_plans says for a dated session which request placed it,
--    whether it is in person or online, and which session of the course's
--    delivery plan it holds. A session without a row is as it was.
-- 2. A request names its weekdays, each with one or more times. It stops after
--    a number of sessions, on a day, or when every planned session has a date.
-- 3. The sessions that remain move to other days and times, or are cancelled,
--    together. A session that has started is never touched. People get one
--    notice for all of it.
-- 4. Lessons stay with their session. They move along to the sessions that
--    remain only when somebody asks for it.
-- 5. A class that meets can be created without sessions. Until now it had to
--    start with one to twelve on consecutive days.
-- 6. Staff see which sessions a person is busy during before they add that
--    person to a class.
-- 7. An organization can be in any time zone, not only three.
-- Adds one table and one empty column, lets one column be empty, and adds
-- functions. Replaces class_session_pattern_dates and
-- notify_calendar_event_change with the same signatures and answers, and
-- place_class, which now also accepts no sessions, and
-- update_organization_settings with its check, which accept more time zones. No stored row is rewritten.

-- Empty for a pattern made before this migration.
ALTER TABLE public.class_session_patterns ADD COLUMN IF NOT EXISTS request jsonb;
-- Empty when each session is as long as the course plans it.
ALTER TABLE public.class_session_patterns ALTER COLUMN end_time DROP NOT NULL;

CREATE TABLE public.class_session_plans (
  session_id uuid PRIMARY KEY REFERENCES public.class_sessions(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  pattern_id uuid REFERENCES public.class_session_patterns(id),
  place text,
  plan_key text,
  plan_session_key text,
  CONSTRAINT class_session_plans_place_check CHECK (place IN ('in_person', 'online')),
  CONSTRAINT class_session_plans_plan_check CHECK ((plan_key IS NULL) = (plan_session_key IS NULL))
);
CREATE INDEX class_session_plans_pattern_idx ON public.class_session_plans(pattern_id);
COMMENT ON TABLE public.class_session_plans IS
  'What a dated class session was planned as: in person or online, and its session in the delivery plan of the course.';
ALTER TABLE public.class_session_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.class_session_plans FROM PUBLIC, becomuna_app;

-- ---------------------------------------------------------------------------
-- 1. The rules of a time, and the plan of the course
-- ---------------------------------------------------------------------------

-- Why a class cannot have a session at a time; null when it can. The rules are
-- those instruction_schedule_occurrence enforces. p_moving are sessions that
-- leave their present time in the same request.
CREATE FUNCTION becomuna_auth.class_time_problem(
  p_class uuid,p_start timestamptz,p_end timestamptz,p_moving uuid[]
) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT CASE
    WHEN p_end<=p_start THEN 'no_such_time'
    WHEN c.state NOT IN ('planned','active') OR c.delivery_mode='self_paced'
      OR d.state NOT IN ('planned','active') THEN 'class_closed'
    WHEN p_start<c.starts_at OR p_end>c.ends_at OR p_start<d.starts_at OR p_end>d.ends_at THEN 'outside_class'
    WHEN EXISTS(SELECT 1 FROM class_sessions cs JOIN calendar_events ev ON ev.id=cs.event_id
      WHERE cs.class_id=c.id AND cs.state IN ('scheduled','in_progress') AND ev.state='scheduled'
        AND NOT cs.id=ANY(coalesce(p_moving,'{}'))
        AND ev.starts_at<p_end AND ev.ends_at>p_start) THEN 'already_scheduled'
    WHEN NOT EXISTS(SELECT 1 FROM class_staff_assignments a WHERE a.class_id=c.id
      AND a.role IN ('teacher','instructor','facilitator')
      AND a.valid_from<=p_start AND (a.valid_to IS NULL OR a.valid_to>=p_end)) THEN 'no_teacher' END
  FROM classes c JOIN deployments d ON d.id=c.deployment_id WHERE c.id=p_class
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.class_session_pattern_dates(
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
  SELECT t.day,t.s,t.e,becomuna_auth.class_time_problem(p_class,t.s,t.e,'{}') FROM times t ORDER BY t.day;
END $$;

-- The sessions of each delivery plan of the course version a class uses.
CREATE FUNCTION becomuna_auth.class_delivery_sessions(p_class uuid)
RETURNS TABLE(plan_key text,mode text,plan_place bigint,session_number integer,session_key text,title text,
  minutes integer,lesson_ids uuid[],lesson_titles text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH course AS MATERIALIZED (
    SELECT becomuna_auth.class_curriculum_plan(p_class) AS plan
  ), lesson AS MATERIALIZED (
    SELECT l.value->>'externalKey' AS key,(l.value->>'id')::uuid AS id,l.value->>'title' AS title,
      row_number() OVER (ORDER BY u.ordinality,l.ordinality) AS place
    FROM course c
    CROSS JOIN LATERAL jsonb_array_elements(c.plan->'units') WITH ORDINALITY u
    CROSS JOIN LATERAL jsonb_array_elements(u.value->'lessons') WITH ORDINALITY l
  )
  SELECT d.value->>'key',d.value->>'mode',d.ordinality,s.ordinality::integer,s.value->>'key',s.value->>'title',
    (s.value->>'minutes')::integer,coalesce(held.ids,'{}'),coalesce(held.titles,'{}')
  FROM course c
  CROSS JOIN LATERAL jsonb_array_elements(c.plan->'deliveryPlans') WITH ORDINALITY d
  CROSS JOIN LATERAL jsonb_array_elements(d.value->'sessions') WITH ORDINALITY s
  LEFT JOIN LATERAL (
    SELECT array_agg(l.id ORDER BY l.place) AS ids,array_agg(l.title ORDER BY l.place) AS titles
    FROM lesson l WHERE s.value->'lessonKeys' ? l.key
  ) held ON true
$$;

-- In person or online, when that is known. Only a blended class chooses it
-- for each session.
CREATE FUNCTION becomuna_auth.class_session_place(p_mode text,p_place text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE p_mode WHEN 'onsite' THEN 'in_person' WHEN 'online_live' THEN 'online' WHEN 'blended' THEN p_place END
$$;

-- A session that may still move or be cancelled with others: it has not begun.
CREATE FUNCTION becomuna_auth.class_session_changeable(p_session uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id
    WHERE s.id=p_session AND s.state='scheduled' AND e.state='scheduled' AND e.starts_at>now()
      AND s.actual_start IS NULL AND e.template_period_id IS NULL
      AND NOT EXISTS(SELECT 1 FROM session_delivery_runs r WHERE r.session_id=s.id)
      AND NOT EXISTS(SELECT 1 FROM supervision_blocks b WHERE b.event_id=e.id))
$$;

-- The weekdays of a request with their times. A weekday can have several
-- sessions that do not overlap.
CREATE FUNCTION becomuna_auth.class_date_slots(p_class uuid,p_slots jsonb,p_needs_end boolean)
RETURNS TABLE(weekday integer,start_time time,end_time time,place text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_blended boolean;
BEGIN
  SELECT c.delivery_mode='blended' INTO v_blended FROM classes c WHERE c.id=p_class;
  IF jsonb_typeof(p_slots) IS DISTINCT FROM 'array' OR jsonb_array_length(p_slots) NOT BETWEEN 1 AND 28 OR EXISTS(
    SELECT 1 FROM jsonb_to_recordset(p_slots) AS x("weekday" integer,"startTime" time,"endTime" time,"place" text)
    WHERE x."weekday" IS NULL OR x."weekday" NOT BETWEEN 1 AND 7 OR x."startTime" IS NULL
      OR x."endTime"<=x."startTime" OR (p_needs_end AND x."endTime" IS NULL)
      OR (x."place" IS NOT NULL AND (NOT v_blended OR x."place" NOT IN ('in_person','online')))
  ) OR EXISTS(
    SELECT 1 FROM ROWS FROM (jsonb_to_recordset(p_slots) AS ("weekday" integer,"startTime" time,"endTime" time)) WITH ORDINALITY a(day,s,e,n)
    JOIN ROWS FROM (jsonb_to_recordset(p_slots) AS ("weekday" integer,"startTime" time)) WITH ORDINALITY b(day,s,n)
      ON b.day=a.day AND b.n<>a.n AND (b.s=a.s OR (b.s>a.s AND b.s<a.e))
  ) THEN
    RAISE EXCEPTION 'class pattern is invalid' USING ERRCODE='check_violation';
  END IF;
  RETURN QUERY SELECT x."weekday",x."startTime",x."endTime",x."place"
  FROM jsonb_to_recordset(p_slots) AS x("weekday" integer,"startTime" time,"endTime" time,"place" text)
  ORDER BY x."weekday",x."startTime";
END $$;

-- ---------------------------------------------------------------------------
-- 2. Every date of a request, and what stands in the way of each
-- ---------------------------------------------------------------------------

-- What holds a room at a time. The title is only for whoever may schedule the
-- class that is there.
CREATE FUNCTION becomuna_auth.class_room_bookings(p_space uuid,p_start timestamptz,p_end timestamptz,p_except uuid[])
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH held AS MATERIALIZED (
    SELECT rr.id,rr.event_id,rr.starts_at,rr.ends_at,e.title,cs.class_id
    FROM resource_reservations rr LEFT JOIN calendar_events e ON e.id=rr.event_id
    LEFT JOIN class_sessions cs ON cs.event_id=rr.event_id
    WHERE rr.space_id=p_space AND rr.state IN ('held','confirmed')
      AND rr.starts_at<p_end AND rr.ends_at>p_start AND NOT coalesce(rr.event_id=ANY(p_except),false)
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('clash_key',md5('room:'||h.id::text),'kind','room','person_name',NULL,
    'title',CASE WHEN h.class_id IS NOT NULL AND becomuna_auth.can_schedule_class(h.class_id) THEN h.title END,
    'starts_at',h.starts_at,'ends_at',h.ends_at,'time_zone',NULL) ORDER BY h.starts_at,h.id),'[]')
  FROM held h
$$;

-- Goes through the times in order and gives each chosen one the next planned
-- session, or the next session that moves. occurs_at is the time on the clock
-- of the class and names it in p_skip and p_include. A time with a problem is
-- never chosen, p_skip never, and a closed day only when p_include names it.
CREATE FUNCTION becomuna_auth.class_dates(
  p_class uuid,p_slots jsonb,p_first date,p_last date,p_count integer,p_timezone text,
  p_skip timestamp[],p_include timestamp[],p_plan text,p_moving uuid[],p_space uuid
) RETURNS TABLE(occurs_at timestamp,starts_at timestamptz,ends_at timestamptz,place text,problem text,chosen boolean,
  clashes jsonb,item jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_mode text; v_until timestamptz; v_items jsonb; v_wanted integer; v_used integer:=0; v_day date; v_last date;
  v_slot record; v_closed boolean; v_session uuid; v_events uuid[]; v_people bigint; v_capacity integer;
  v_busy timestamptz; v_room uuid;
BEGIN
  SELECT c.delivery_mode,least(c.ends_at,d.ends_at) INTO v_mode,v_until
  FROM classes c JOIN deployments d ON d.id=c.deployment_id WHERE c.id=p_class;
  IF p_first IS NULL OR p_last<p_first OR p_last-p_first>366 OR p_count NOT BETWEEN 1 AND 200
    OR (p_plan IS NOT NULL AND p_moving IS NOT NULL)
    OR (p_last IS NULL AND p_count IS NULL AND p_plan IS NULL AND p_moving IS NULL)
    OR NOT EXISTS(SELECT 1 FROM pg_timezone_names z WHERE z.name=p_timezone) THEN
    RAISE EXCEPTION 'class pattern is invalid' USING ERRCODE='check_violation';
  END IF;
  IF p_plan IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('number',x.session_number,'key',x.session_key,'title',x.title,
        'seconds',x.minutes*60,'minutes',x.minutes,'lessons',to_jsonb(x.lesson_titles),'lessonIds',to_jsonb(x.lesson_ids))
        ORDER BY x.session_number),'[]') INTO v_items
    FROM becomuna_auth.class_delivery_sessions(p_class) x
    WHERE x.plan_key=p_plan AND NOT EXISTS(
      SELECT 1 FROM class_session_plans l JOIN class_sessions s ON s.id=l.session_id
      WHERE s.class_id=p_class AND s.state<>'cancelled' AND l.plan_key=p_plan AND l.plan_session_key=x.session_key);
  ELSIF p_moving IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('sessionId',s.id,'title',e.title,
        'seconds',extract(epoch FROM e.ends_at-e.starts_at),'startsAt',e.starts_at,'endsAt',e.ends_at)
        ORDER BY e.starts_at,s.id),'[]'),array_agg(e.id) INTO v_items,v_events
    FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id WHERE s.id=ANY(p_moving);
  END IF;
  v_wanted:=least(coalesce(p_count,201),coalesce(jsonb_array_length(v_items),201));
  v_last:=least(p_last,p_first+366);
  -- Nothing can follow the end of the class, so days after it are not listed
  -- unless somebody named them.
  IF p_last IS NULL AND v_until IS NOT NULL THEN
    v_last:=greatest(p_first,least(v_last,(v_until AT TIME ZONE p_timezone)::date));
  END IF;
  IF p_space IS NOT NULL THEN
    SELECT s.capacity INTO v_capacity FROM spaces s WHERE s.id=p_space;
  END IF;
  v_day:=p_first;
  WHILE v_day<=v_last AND v_used<v_wanted LOOP
    FOR v_slot IN SELECT * FROM becomuna_auth.class_date_slots(p_class,p_slots,v_items IS NULL) t
      WHERE t.weekday=extract(isodow FROM v_day)::integer LOOP
      EXIT WHEN v_used>=v_wanted;
      occurs_at:=v_day+v_slot.start_time;
      item:=v_items->v_used;
      v_session:=(item->>'sessionId')::uuid;
      place:=becomuna_auth.class_session_place(v_mode,coalesce(v_slot.place,
        (SELECT l.place FROM class_session_plans l WHERE l.session_id=v_session)));
      clashes:='[]'; v_closed:=false; v_room:=NULL;
      starts_at:=occurs_at AT TIME ZONE p_timezone;
      ends_at:=CASE WHEN v_slot.end_time IS NULL THEN starts_at+make_interval(secs=>(item->>'seconds')::numeric)
        ELSE (v_day+v_slot.end_time) AT TIME ZONE p_timezone END;
      problem:=becomuna_auth.class_time_problem(p_class,starts_at,ends_at,p_moving);
      -- The session before it on the same day is not over yet.
      IF problem IS NULL AND starts_at<v_busy THEN problem:='already_scheduled'; END IF;
      IF place IS DISTINCT FROM 'online' THEN
        v_room:=CASE WHEN v_session IS NULL THEN p_space ELSE (SELECT rr.space_id FROM class_sessions s
          JOIN resource_reservations rr ON rr.event_id=s.event_id AND rr.state IN ('held','confirmed')
          WHERE s.id=v_session ORDER BY rr.created_at LIMIT 1) END;
      END IF;
      IF problem IS NULL AND v_session IS NOT NULL THEN
        problem:=CASE
          WHEN starts_at<now() THEN 'in_the_past'
          WHEN EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=v_session AND NOT EXISTS(
            SELECT 1 FROM class_staff_assignments a WHERE a.class_id=p_class AND a.person_id=ss.person_id
              AND a.role=ss.role AND a.valid_from<=class_dates.starts_at
              AND (a.valid_to IS NULL OR a.valid_to>=class_dates.ends_at))) THEN 'staff_not_assigned' END;
      END IF;
      IF problem IS NULL AND v_room IS NOT NULL THEN
        clashes:=becomuna_auth.class_room_bookings(v_room,starts_at,ends_at,coalesce(v_events,'{}'));
        IF clashes<>'[]' THEN problem:='room_taken';
        ELSIF v_session IS NULL AND v_capacity IS NOT NULL THEN
          SELECT count(*) INTO v_people FROM class_enrollments ce WHERE ce.class_id=p_class AND ce.state='active'
            AND ce.starts_at<class_dates.ends_at AND (ce.ends_at IS NULL OR ce.ends_at>class_dates.starts_at);
          IF v_people>v_capacity THEN problem:='room_too_small'; END IF;
        END IF;
      END IF;
      IF problem IS NULL THEN
        -- A session of the same request leaves the time it would clash with.
        SELECT coalesce(jsonb_agg(jsonb_build_object('clash_key',c.clash_key,'kind',c.kind,'person_name',c.person_name,
            'title',c.title,'starts_at',c.starts_at,'ends_at',c.ends_at,'time_zone',c.time_zone)
            ORDER BY c.kind,c.person_name,c.starts_at NULLS LAST,c.clash_key),'[]'),coalesce(bool_or(c.kind='closure'),false)
        INTO clashes,v_closed
        FROM becomuna_auth.class_session_clashes(p_class,v_session,class_dates.starts_at,class_dates.ends_at) c
        WHERE NOT EXISTS(SELECT 1 FROM unnest(v_events) ev WHERE c.clash_key=md5('staff:'||c.person_id::text||':'||ev::text));
      END IF;
      chosen:=problem IS NULL AND NOT occurs_at=ANY(coalesce(p_skip,'{}'))
        AND (NOT v_closed OR occurs_at=ANY(coalesce(p_include,'{}')));
      IF chosen THEN v_used:=v_used+1; v_busy:=ends_at; END IF;
      IF v_used>200 THEN
        RAISE EXCEPTION 'class pattern has too many dates' USING ERRCODE='check_violation';
      END IF;
      RETURN NEXT;
    END LOOP;
    v_day:=v_day+1;
  END LOOP;
END $$;
COMMENT ON FUNCTION becomuna_auth.class_dates(uuid,jsonb,date,date,integer,text,timestamp[],timestamp[],text,uuid[],uuid) IS
  'Internal: the dates of a request for a class. Callers check that the actor may schedule the class.';

CREATE FUNCTION becomuna_auth.class_dates_check(
  p_class uuid,p_slots jsonb,p_first date,p_last date,p_count integer,p_timezone text,
  p_skip timestamp[],p_include timestamp[],p_plan text,p_moving uuid[],p_space uuid
) RETURNS TABLE(occurs_at timestamp,starts_at timestamptz,ends_at timestamptz,place text,problem text,chosen boolean,
  clashes jsonb,item jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.can_schedule_class(p_class) OR (p_space IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id
    JOIN operation_sites os ON os.operation_id=d.operation_id JOIN spaces s ON s.site_id=os.site_id
    WHERE c.id=p_class AND s.id=p_space AND s.status='active')) THEN
    RAISE EXCEPTION 'class not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_moving IS NOT NULL AND (cardinality(p_moving) NOT BETWEEN 1 AND 200 OR EXISTS(
    SELECT 1 FROM unnest(p_moving) m(id) WHERE NOT becomuna_auth.class_session_changeable(m.id)
      OR NOT EXISTS(SELECT 1 FROM class_sessions s WHERE s.id=m.id AND s.class_id=p_class))) THEN
    RAISE EXCEPTION 'class session cannot change' USING ERRCODE='check_violation';
  END IF;
  RETURN QUERY SELECT * FROM becomuna_auth.class_dates(
    p_class,p_slots,p_first,p_last,p_count,p_timezone,p_skip,p_include,p_plan,p_moving,p_space);
END $$;

-- What somebody needs to set up or change the dates of a class: the plans of
-- its course with what has a date already, and the sessions to come.
CREATE FUNCTION becomuna_auth.class_date_setup(p_class uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH allowed AS MATERIALIZED (
    SELECT c.id,c.delivery_mode FROM classes c WHERE c.id=p_class AND becomuna_auth.can_schedule_class(p_class)
  ), planned AS MATERIALIZED (
    SELECT x.*,placed.starts_at FROM allowed a
    CROSS JOIN LATERAL becomuna_auth.class_delivery_sessions(a.id) x
    LEFT JOIN LATERAL (
      SELECT e.starts_at FROM class_session_plans l JOIN class_sessions s ON s.id=l.session_id
      JOIN calendar_events e ON e.id=s.event_id
      WHERE s.class_id=a.id AND s.state<>'cancelled' AND l.plan_key=x.plan_key AND l.plan_session_key=x.session_key
      ORDER BY e.starts_at LIMIT 1
    ) placed ON true
  ), coming AS MATERIALIZED (
    SELECT s.id,e.title,e.starts_at,e.ends_at,e.id AS event_id,l.plan_key,l.place
    FROM allowed a JOIN class_sessions s ON s.class_id=a.id JOIN calendar_events e ON e.id=s.event_id
    LEFT JOIN class_session_plans l ON l.session_id=s.id
    WHERE s.state='scheduled' AND e.state='scheduled' AND e.starts_at>now()
    ORDER BY e.starts_at,s.id LIMIT 201
  )
  SELECT jsonb_build_object('deliveryMode',a.delivery_mode,
    'plans',(SELECT coalesce(jsonb_agg(p.plan ORDER BY p.plan_place),'[]') FROM (
      SELECT x.plan_place,jsonb_build_object('key',x.plan_key,'mode',x.mode,'sessions',jsonb_agg(jsonb_build_object(
          'number',x.session_number,'title',x.title,'minutes',x.minutes,'lessons',to_jsonb(x.lesson_titles),
          'startsAt',x.starts_at) ORDER BY x.session_number)) AS plan
      FROM planned x GROUP BY x.plan_place,x.plan_key,x.mode) p),
    'upcoming',(SELECT coalesce(jsonb_agg(jsonb_build_object('sessionId',x.id,'title',x.title,
        'startsAt',x.starts_at,'endsAt',x.ends_at,'place',becomuna_auth.class_session_place(a.delivery_mode,x.place),
        'planned',x.plan_key IS NOT NULL,'changeable',becomuna_auth.class_session_changeable(x.id),
        'room',(SELECT sp.name FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
          WHERE rr.event_id=x.event_id AND rr.state IN ('held','confirmed') ORDER BY rr.created_at LIMIT 1),
        'lessons',(SELECT coalesce(jsonb_agg(held.title ORDER BY held.place),'[]') FROM (
          SELECT ls.title,min(sa.position) AS place FROM session_activities sa JOIN activities ac ON ac.id=sa.activity_id
          JOIN lessons ls ON ls.id=ac.lesson_id WHERE sa.session_id=x.id GROUP BY ls.id,ls.title) held))
        ORDER BY x.starts_at,x.id),'[]') FROM (SELECT * FROM coming LIMIT 200) x),
    'upcomingComplete',(SELECT count(*)<=200 FROM coming))
  FROM allowed a
$$;

-- ---------------------------------------------------------------------------
-- 3. Create, change and cancel
-- ---------------------------------------------------------------------------
CREATE FUNCTION becomuna_auth.require_class_scheduler(
  p_session uuid,p_digest text,p_class uuid,p_organization uuid,p_operation uuid
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_deployment uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT c.deployment_id INTO v_deployment FROM classes c JOIN deployments d ON d.id=c.deployment_id
  JOIN operations o ON o.id=d.operation_id
  WHERE c.id=p_class AND d.operation_id=p_operation AND o.operator_id=p_organization FOR UPDATE OF c;
  IF v_deployment IS NULL THEN
    RAISE EXCEPTION 'class not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,p_operation,v_deployment,p_class,'write_catalog');
END $$;

-- The activities of a session that has not begun become those of its lessons.
-- Without lessons the teacher chooses them, as for any other session.
CREATE FUNCTION becomuna_auth.set_class_session_lessons(p_occurrence uuid,p_lessons uuid[]) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  DELETE FROM session_activities WHERE session_id=p_occurrence;
  INSERT INTO session_activities(id,session_id,activity_id,position)
  SELECT gen_random_uuid(),p_occurrence,a.id,row_number() OVER (ORDER BY l.place,a.position,a.id)
  FROM unnest(p_lessons) WITH ORDINALITY l(id,place) JOIN activities a ON a.lesson_id=l.id
$$;

-- p_dates names each date with its start time and the planned session it was shown with, so what
-- is created is what somebody looked at, or nothing. Without p_calendar the
-- sessions go on the calendar of the school, which is made when it has none.
CREATE FUNCTION becomuna_auth.create_class_dates(
  p_session uuid,p_digest text,p_pattern uuid,p_class uuid,p_calendar uuid,p_title text,p_slots jsonb,
  p_dates jsonb,p_timezone text,p_plan text,p_space uuid,p_organization uuid,p_operation uuid,p_accepted text[]
) RETURNS TABLE(session_count integer,repeated boolean)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_prior class_session_patterns%ROWTYPE; v_request jsonb; v_dates timestamp[]; v_first date; v_last date; v_key text; v_date record; v_occurrence uuid;
  v_count integer:=0; v_slots jsonb; v_title text; v_site uuid; v_calendar uuid:=p_calendar;
BEGIN
  PERFORM becomuna_auth.require_class_scheduler(p_session,p_digest,p_class,p_organization,p_operation);
  SELECT jsonb_agg(to_jsonb(s) ORDER BY s.weekday,s.start_time) INTO v_slots
  FROM becomuna_auth.class_date_slots(p_class,p_slots,p_plan IS NULL) s;
  SELECT array_agg(DISTINCT x."date"+x."startTime" ORDER BY x."date"+x."startTime") INTO v_dates
  FROM jsonb_to_recordset(p_dates) AS x("date" date,"startTime" time) WHERE x."date" IS NOT NULL AND x."startTime" IS NOT NULL;
  IF v_dates IS NULL THEN RAISE EXCEPTION 'class pattern has no dates' USING ERRCODE='check_violation'; END IF;
  IF cardinality(v_dates)>200 THEN RAISE EXCEPTION 'class pattern has too many dates' USING ERRCODE='check_violation'; END IF;
  v_first:=v_dates[1]::date; v_last:=v_dates[cardinality(v_dates)]::date;
  SELECT coalesce(nullif(btrim(p_title),''),c.title) INTO v_title FROM classes c WHERE c.id=p_class;
  v_request:=jsonb_build_object('class',p_class,'calendar',p_calendar,'title',p_title,'slots',v_slots,'dates',to_jsonb(v_dates),
    'timezone',p_timezone,'plan',p_plan,'space',p_space,'actor',becomuna_auth.actor());
  SELECT * INTO v_prior FROM class_session_patterns WHERE id=p_pattern;
  IF v_prior.id IS NOT NULL THEN
    IF v_prior.request IS DISTINCT FROM v_request THEN
      RAISE EXCEPTION 'class pattern replay mismatch' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT v_prior.session_count,true;
    RETURN;
  END IF;
  IF v_calendar IS NULL THEN
    SELECT c.id INTO v_calendar FROM calendars c
    WHERE c.operation_id=p_operation AND c.owner_person_id IS NULL AND c.timezone=p_timezone
    ORDER BY c.name='School calendar' DESC,c.created_at,c.id LIMIT 1;
  END IF;
  IF v_calendar IS NULL THEN
    IF NOT EXISTS(SELECT 1 FROM pg_timezone_names z WHERE z.name=p_timezone) THEN
      RAISE EXCEPTION 'class pattern is invalid' USING ERRCODE='check_violation';
    END IF;
    -- The same calendar that closures and school years go on.
    v_calendar:=md5('school-calendar:'||p_operation::text||':'||p_timezone)::uuid;
    INSERT INTO calendars(id,operation_id,name,timezone,owner_person_id)
    VALUES(v_calendar,p_operation,'School calendar',p_timezone,NULL) ON CONFLICT DO NOTHING;
  END IF;
  INSERT INTO class_session_patterns(id,class_id,calendar_id,title,weekdays,first_date,last_date,
    start_time,end_time,timezone,skipped_dates,session_count,created_by,request)
  VALUES(p_pattern,p_class,v_calendar,left(v_title,250),
    (SELECT array_agg(DISTINCT (s->>'weekday')::integer) FROM jsonb_array_elements(v_slots) s),
    v_first,v_last,(v_slots->0->>'start_time')::time,(v_slots->0->>'end_time')::time,
    p_timezone,'{}',cardinality(v_dates),becomuna_auth.actor(),v_request);
  IF p_space IS NOT NULL THEN SELECT s.site_id INTO v_site FROM spaces s WHERE s.id=p_space; END IF;
  FOR v_date IN
    SELECT d.*,x.value AS wanted FROM becomuna_auth.class_dates(p_class,p_slots,v_first,v_last,
      NULL,p_timezone,ARRAY(SELECT v_first+n+slot.start_time FROM generate_series(0,v_last-v_first) n
        JOIN becomuna_auth.class_date_slots(p_class,p_slots,p_plan IS NULL) slot ON slot.weekday=extract(isodow FROM v_first+n)::integer
        WHERE NOT v_first+n+slot.start_time=ANY(v_dates)),v_dates,p_plan,NULL,p_space) d
    JOIN LATERAL (SELECT y.value FROM jsonb_array_elements(p_dates) y
      WHERE (y.value->>'date')::date+(y.value->>'startTime')::time=d.occurs_at LIMIT 1) x ON true
    ORDER BY d.occurs_at
  LOOP
    IF v_date.problem IS NOT NULL THEN
      RAISE EXCEPTION 'class pattern date unavailable' USING ERRCODE='check_violation';
    END IF;
    IF (v_date.item->>'number')::integer IS DISTINCT FROM (v_date.wanted->>'plannedSession')::integer THEN
      RAISE EXCEPTION 'class dates changed' USING ERRCODE='serialization_failure';
    END IF;
    v_count:=v_count+1;
    v_key:=to_char(v_date.occurs_at,'YYYY-MM-DD HH24:MI');
    v_occurrence:=md5(p_pattern::text||':session:'||v_key)::uuid;
    PERFORM becomuna_auth.schedule_class_session(p_session,p_digest,p_class,v_occurrence,
      md5(p_pattern::text||':event:'||v_key)::uuid,v_calendar,coalesce(v_date.item->>'title',v_title),
      v_date.starts_at,v_date.ends_at,p_organization,p_operation,p_accepted);
    INSERT INTO class_session_plans(session_id,pattern_id,place,plan_key,plan_session_key)
    VALUES(v_occurrence,p_pattern,v_date.place,CASE WHEN v_date.item IS NOT NULL THEN p_plan END,v_date.item->>'key');
    IF jsonb_array_length(v_date.item->'lessonIds')>0 THEN
      PERFORM becomuna_auth.set_class_session_lessons(v_occurrence,
        ARRAY(SELECT l.value::uuid FROM jsonb_array_elements_text(v_date.item->'lessonIds') WITH ORDINALITY l ORDER BY l.ordinality));
    END IF;
    IF p_space IS NOT NULL AND v_date.place IS DISTINCT FROM 'online' THEN
      PERFORM becomuna_auth.instruction_reserve_room(p_session,p_digest,v_occurrence,p_space,
        md5(p_pattern::text||':room:'||v_key)::uuid,p_organization,p_operation,v_site);
    END IF;
  END LOOP;
  -- A date and time that no slot has, or more dates than planned sessions.
  IF v_count<>cardinality(v_dates) THEN
    RAISE EXCEPTION 'class pattern date unavailable' USING ERRCODE='check_violation';
  END IF;
  RETURN QUERY SELECT v_count,false;
END $$;

-- A change of many sessions is one piece of news, so the trigger below keeps
-- quiet while it runs and this tells each person once: the first of their
-- sessions, and how many there are.
CREATE FUNCTION becomuna_auth.announce_class_dates(p_events uuid[],p_change text) RETURNS void
LANGUAGE sql VOLATILE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  INSERT INTO public.notifications(id,person_id,kind,payload,state)
  SELECT md5('calendar-change:'||t.event_id::text||':'||p_change||':'||extract(epoch FROM t.starts_at)::text||':'||t.person_id::text)::uuid,
    t.person_id,'workflow',jsonb_strip_nulls(jsonb_build_object(
      'event','calendar.event.changed','change',p_change,'context',t.context,'eventId',t.event_id::text,
      'classId',t.class_id::text,'startsAt',to_char(t.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'family',t.family,'sessions',CASE WHEN t.sessions>1 THEN t.sessions END)),'unread'
  FROM (
    SELECT DISTINCT ON (r.person_id) r.person_id,r.family,r.context,r.class_id,e.id AS event_id,e.starts_at,
      count(*) OVER (PARTITION BY r.person_id,r.family) AS sessions
    FROM public.calendar_events e CROSS JOIN LATERAL becomuna_auth.calendar_notice_recipients(e.id) r
    WHERE e.id=ANY(p_events) AND r.person_id IS DISTINCT FROM becomuna_auth.actor()
    ORDER BY r.person_id,r.family,e.starts_at,e.id
  ) t
  ON CONFLICT(id) DO NOTHING
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.notify_calendar_event_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  v_change text;
  v_actor uuid := becomuna_auth.actor();
  v_recipient record;
  v_id uuid;
BEGIN
  IF NEW.state='cancelled' AND OLD.state='scheduled' AND OLD.ends_at>now() THEN
    v_change:='cancelled';
  ELSIF NEW.state='scheduled' AND NEW.ends_at>now()
    AND (NEW.starts_at<>OLD.starts_at OR NEW.ends_at<>OLD.ends_at) THEN
    v_change:='rescheduled';
  ELSE
    RETURN NEW;
  END IF;
  FOR v_recipient IN
    SELECT r.* FROM becomuna_auth.calendar_notice_recipients(NEW.id) r
    WHERE r.person_id IS DISTINCT FROM v_actor
  LOOP
    v_id:=md5('calendar-change:'||NEW.id::text||':'||v_change||':'||
      extract(epoch FROM NEW.starts_at)::text||':'||v_recipient.person_id::text)::uuid;
    PERFORM becomuna_auth.archive_calendar_notices(NEW.id,v_recipient.person_id,v_id);
    -- One notice for all of them follows from announce_class_dates.
    CONTINUE WHEN current_setting('becomuna.class_dates_together',true)='yes';
    INSERT INTO public.notifications(id,person_id,kind,payload,state)
    VALUES(v_id,v_recipient.person_id,'workflow',jsonb_strip_nulls(jsonb_build_object(
      'event','calendar.event.changed',
      'change',v_change,
      'context',v_recipient.context,
      'eventId',NEW.id::text,
      'classId',v_recipient.class_id::text,
      'startsAt',to_char(NEW.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
      'family',v_recipient.family)),'unread')
    ON CONFLICT(id) DO NOTHING;
  END LOOP;
  RETURN NEW;
END $$;

-- Moves each session to the day it was shown with. p_moves names the times it
-- had, so a change made meanwhile is refused instead of overwritten.
CREATE FUNCTION becomuna_auth.change_class_dates(
  p_session uuid,p_digest text,p_class uuid,p_moves jsonb,p_slots jsonb,p_timezone text,
  p_organization uuid,p_operation uuid,p_accepted text[]
) RETURNS TABLE(changed integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_move record; v_ids uuid[]:='{}'; v_starts timestamptz[]:='{}'; v_ends timestamptz[]:='{}';
  v_was_start timestamptz[]:='{}'; v_was_end timestamptz[]:='{}'; v_done boolean[]:='{}'; v_events uuid[]:='{}';
  v_place integer; v_moved boolean; v_count integer:=0; v_mode text;
BEGIN
  PERFORM becomuna_auth.require_class_scheduler(p_session,p_digest,p_class,p_organization,p_operation);
  SELECT c.delivery_mode INTO v_mode FROM classes c WHERE c.id=p_class;
  IF NOT EXISTS(SELECT 1 FROM pg_timezone_names z WHERE z.name=p_timezone) OR jsonb_array_length(p_moves) NOT BETWEEN 1 AND 200
    OR (SELECT count(DISTINCT m->>'sessionId') FROM jsonb_array_elements(p_moves) m)<>jsonb_array_length(p_moves) THEN
    RAISE EXCEPTION 'class pattern is invalid' USING ERRCODE='check_violation';
  END IF;
  PERFORM set_config('becomuna.class_dates_together','yes',true);
  FOR v_move IN
    SELECT m."sessionId" AS id,m."expectedStart" AS was_start,m."expectedEnd" AS was_end,s.event_id,s.class_id,slot.place,
      slot.weekday,(m."date"+slot.start_time) AT TIME ZONE p_timezone AS new_start,
      CASE WHEN slot.end_time IS NULL THEN ((m."date"+slot.start_time) AT TIME ZONE p_timezone)+(m."expectedEnd"-m."expectedStart")
        ELSE (m."date"+slot.end_time) AT TIME ZONE p_timezone END AS new_end,
      e.starts_at,e.ends_at,becomuna_auth.class_session_changeable(s.id) AS changeable,l.place AS old_place
    FROM jsonb_to_recordset(p_moves) AS m("sessionId" uuid,"date" date,"startTime" time,"expectedStart" timestamptz,"expectedEnd" timestamptz)
    LEFT JOIN class_sessions s ON s.id=m."sessionId" LEFT JOIN calendar_events e ON e.id=s.event_id
    LEFT JOIN class_session_plans l ON l.session_id=s.id
    LEFT JOIN becomuna_auth.class_date_slots(p_class,p_slots,false) slot
      ON slot.weekday=extract(isodow FROM m."date")::integer AND slot.start_time=m."startTime"
    ORDER BY m."date",m."startTime",m."sessionId"
  LOOP
    IF v_move.class_id IS DISTINCT FROM p_class THEN
      RAISE EXCEPTION 'class not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
    IF NOT v_move.changeable THEN
      RAISE EXCEPTION 'class session cannot change' USING ERRCODE='check_violation';
    END IF;
    IF v_move.weekday IS NULL OR v_move.new_end<=v_move.new_start THEN
      RAISE EXCEPTION 'class pattern date unavailable' USING ERRCODE='check_violation';
    END IF;
    IF v_mode='blended' AND v_move.place IS NOT NULL AND v_move.place IS DISTINCT FROM v_move.old_place THEN
      INSERT INTO class_session_plans(session_id,place) VALUES(v_move.id,v_move.place)
      ON CONFLICT(session_id) DO UPDATE SET place=EXCLUDED.place;
      -- An online session needs no room.
      IF v_move.place='online' THEN
        UPDATE resource_reservations SET state='released' WHERE event_id=v_move.event_id AND state IN ('held','confirmed');
      END IF;
      v_count:=v_count+1;
    ELSIF (v_move.starts_at,v_move.ends_at) IS DISTINCT FROM (v_move.new_start,v_move.new_end) THEN
      v_count:=v_count+1;
    END IF;
    IF (v_move.starts_at,v_move.ends_at) IS DISTINCT FROM (v_move.new_start,v_move.new_end) THEN
      v_ids:=v_ids||v_move.id; v_events:=v_events||v_move.event_id; v_done:=v_done||false;
      v_starts:=v_starts||v_move.new_start; v_ends:=v_ends||v_move.new_end;
      v_was_start:=v_was_start||v_move.was_start; v_was_end:=v_was_end||v_move.was_end;
    END IF;
  END LOOP;
  -- A session waits until the one that holds its new time has left it.
  WHILE false=ANY(v_done) LOOP
    v_moved:=false;
    FOR v_place IN REVERSE cardinality(v_ids)..1 LOOP
      CONTINUE WHEN v_done[v_place] OR EXISTS(
        SELECT 1 FROM unnest(v_events,v_done) other(id,done) JOIN calendar_events e ON e.id=other.id
        WHERE NOT other.done AND other.id<>v_events[v_place] AND e.starts_at<v_ends[v_place] AND e.ends_at>v_starts[v_place]);
      PERFORM becomuna_auth.move_class_session(p_session,p_digest,v_ids[v_place],p_organization,p_operation,
        v_was_start[v_place],v_was_end[v_place],v_starts[v_place],v_ends[v_place],p_accepted);
      v_done[v_place]:=true; v_moved:=true;
    END LOOP;
    IF NOT v_moved THEN RAISE EXCEPTION 'class schedule conflict' USING ERRCODE='unique_violation'; END IF;
  END LOOP;
  PERFORM set_config('becomuna.class_dates_together','',true);
  PERFORM becomuna_auth.announce_class_dates(v_events,'rescheduled');
  IF v_count>0 THEN
    INSERT INTO audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),becomuna_auth.actor(),p_session,'class_schedule.changed','class',p_class,clock_timestamp(),
      jsonb_build_object('sessions',v_count));
  END IF;
  RETURN QUERY SELECT v_count;
END $$;

-- The order of the planned sessions over the dates that remain when the
-- sessions in p_cancelled are gone. A planned session that was held, or whose
-- time has passed, keeps its place; the others follow in the order of the
-- plan. session_id is null for a planned session that has no date left.
CREATE FUNCTION becomuna_auth.class_lesson_order(p_class uuid,p_cancelled uuid[])
RETURNS TABLE(session_id uuid,starts_at timestamptz,plan_key text,session_number integer,session_key text,title text,
  lesson_ids uuid[],lesson_titles text[],moves boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH linked AS MATERIALIZED (
    SELECT l.session_id,l.plan_key,l.plan_session_key,e.starts_at,
      s.state='cancelled' OR s.id=ANY(coalesce(p_cancelled,'{}')) AS gone,
      becomuna_auth.class_session_changeable(s.id) AS open
    FROM class_session_plans l JOIN class_sessions s ON s.id=l.session_id JOIN calendar_events e ON e.id=s.event_id
    WHERE s.class_id=p_class AND l.plan_key IS NOT NULL
  ), waiting AS (
    SELECT p.*,row_number() OVER (PARTITION BY p.plan_key ORDER BY p.session_number) AS place
    FROM becomuna_auth.class_delivery_sessions(p_class) p
    WHERE p.plan_key IN (SELECT l.plan_key FROM linked l) AND NOT EXISTS(
      SELECT 1 FROM linked l WHERE l.plan_key=p.plan_key AND l.plan_session_key=p.session_key AND NOT l.gone AND NOT l.open)
  ), dates AS (
    SELECT l.*,row_number() OVER (PARTITION BY l.plan_key ORDER BY l.starts_at,l.session_id) AS place
    FROM linked l WHERE l.open AND NOT l.gone
  )
  SELECT d.session_id,d.starts_at,w.plan_key,w.session_number,w.session_key,w.title,w.lesson_ids,w.lesson_titles,
    coalesce(d.plan_session_key<>w.session_key,false)
  FROM waiting w LEFT JOIN dates d ON d.plan_key=w.plan_key AND d.place=w.place
  ORDER BY w.plan_place,w.session_number
$$;

CREATE FUNCTION becomuna_auth.class_lesson_order_check(p_class uuid,p_cancelled uuid[])
RETURNS TABLE(session_id uuid,starts_at timestamptz,session_number integer,title text,lesson_titles text[],moves boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.can_schedule_class(p_class) THEN
    RAISE EXCEPTION 'class not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY SELECT o.session_id,o.starts_at,o.session_number,o.title,o.lesson_titles,o.moves
  FROM becomuna_auth.class_lesson_order(p_class,p_cancelled) o;
END $$;

-- Cancels sessions that have not begun and, when asked, moves the lessons
-- along. With no session to cancel it only moves the lessons, such as after a
-- closure cancelled some.
CREATE FUNCTION becomuna_auth.cancel_class_dates(
  p_session uuid,p_digest text,p_class uuid,p_cancel jsonb,p_move_lessons boolean,p_organization uuid,p_operation uuid
) RETURNS TABLE(cancelled integer,lessons_moved integer,without_date integer)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_item record; v_events uuid[]:='{}'; v_moved integer:=0; v_left integer:=0;
BEGIN
  PERFORM becomuna_auth.require_class_scheduler(p_session,p_digest,p_class,p_organization,p_operation);
  IF jsonb_array_length(p_cancel)>200 OR (jsonb_array_length(p_cancel)=0 AND NOT p_move_lessons) THEN
    RAISE EXCEPTION 'class pattern has no dates' USING ERRCODE='check_violation';
  END IF;
  PERFORM set_config('becomuna.class_dates_together','yes',true);
  FOR v_item IN
    SELECT x."sessionId" AS id,x."expectedStart" AS was_start,x."expectedEnd" AS was_end,s.class_id,s.state,s.event_id,
      becomuna_auth.class_session_changeable(s.id) AS changeable
    FROM jsonb_to_recordset(p_cancel) AS x("sessionId" uuid,"expectedStart" timestamptz,"expectedEnd" timestamptz)
    LEFT JOIN class_sessions s ON s.id=x."sessionId" ORDER BY x."expectedStart",x."sessionId"
  LOOP
    IF v_item.class_id IS DISTINCT FROM p_class THEN
      RAISE EXCEPTION 'class not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
    CONTINUE WHEN v_item.state='cancelled';
    IF NOT v_item.changeable THEN
      RAISE EXCEPTION 'class session cannot change' USING ERRCODE='check_violation';
    END IF;
    PERFORM becomuna_auth.instruction_change_occurrence(p_session,p_digest,v_item.id,p_organization,p_operation,
      v_item.was_start,v_item.was_end,NULL,NULL,true);
    v_events:=v_events||v_item.event_id;
  END LOOP;
  PERFORM set_config('becomuna.class_dates_together','',true);
  PERFORM becomuna_auth.announce_class_dates(v_events,'cancelled');
  IF p_move_lessons THEN
    FOR v_item IN
      SELECT o.*,old.title AS old_title,s.event_id
      FROM becomuna_auth.class_lesson_order(p_class,'{}') o
      JOIN class_session_plans l ON l.session_id=o.session_id JOIN class_sessions s ON s.id=o.session_id
      LEFT JOIN becomuna_auth.class_delivery_sessions(p_class) old ON old.plan_key=l.plan_key AND old.session_key=l.plan_session_key
      WHERE o.moves
    LOOP
      UPDATE class_session_plans SET plan_session_key=v_item.session_key WHERE session_id=v_item.session_id;
      -- A title somebody wrote themselves stays.
      UPDATE calendar_events SET title=v_item.title WHERE id=v_item.event_id AND title=v_item.old_title;
      PERFORM becomuna_auth.set_class_session_lessons(v_item.session_id,v_item.lesson_ids);
      v_moved:=v_moved+1;
    END LOOP;
  END IF;
  SELECT count(*) INTO v_left FROM becomuna_auth.class_lesson_order(p_class,'{}') o WHERE o.session_id IS NULL;
  IF cardinality(v_events)>0 OR v_moved>0 THEN
    INSERT INTO audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),becomuna_auth.actor(),p_session,
      CASE WHEN cardinality(v_events)>0 THEN 'class_schedule.cancelled' ELSE 'class_schedule.lessons_moved' END,
      'class',p_class,clock_timestamp(),jsonb_build_object('sessions',cardinality(v_events),'lessonsMoved',v_moved));
  END IF;
  RETURN QUERY SELECT cardinality(v_events),v_moved,v_left;
END $$;

-- In person or online, for whoever may read the schedule of the class.
CREATE FUNCTION becomuna_auth.class_session_places(p_class uuid) RETURNS TABLE(session_id uuid,place text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH allowed AS MATERIALIZED (
    SELECT EXISTS(SELECT 1 FROM becomuna_auth.class_access(p_class))
      OR becomuna_auth.can_schedule_class(p_class) AS yes
  )
  SELECT s.id,becomuna_auth.class_session_place(s.delivery_mode,l.place)
  FROM class_sessions s LEFT JOIN class_session_plans l ON l.session_id=s.id
  WHERE s.class_id=p_class AND (SELECT yes FROM allowed)
$$;

-- ---------------------------------------------------------------------------
-- 4. A class without made-up sessions
-- ---------------------------------------------------------------------------
-- A class that meets can start without sessions and get its dates afterwards.
-- Only that is new; the rest is as it was.
CREATE OR REPLACE FUNCTION becomuna_auth.place_class(p_session uuid, p_digest text, p_deployment uuid, p_class uuid, p_title text, p_delivery_mode text, p_capacity integer, p_starts timestamp with time zone, p_ends timestamp with time zone, p_session_count integer, p_session_ids uuid[], p_event_ids uuid[])
 RETURNS TABLE(class_id uuid, deployment_id uuid, delivery_mode text, session_count integer, state text, capacity integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  dep deployments%ROWTYPE;
  calendar_id uuid;
  v_zone text;
  existing classes%ROWTYPE;
  placed integer;
  i integer;
BEGIN
  SELECT * INTO dep FROM deployments WHERE id = p_deployment;
  IF dep.id IS NULL THEN
    RAISE EXCEPTION 'catalog action not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_catalog');
  IF dep.state <> 'active' OR btrim(p_title) = '' OR p_capacity IS NOT NULL AND p_capacity < 1 THEN
    RAISE EXCEPTION 'class placement is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF becomuna_auth.operating_authorization_for(dep.operation_id, dep.id) IS NULL THEN
    RAISE EXCEPTION 'operating authorization is required' USING ERRCODE = 'check_violation';
  END IF;
  IF p_delivery_mode = 'self_paced' THEN
    IF p_session_count <> 0 OR cardinality(p_session_ids) <> 0 OR cardinality(p_event_ids) <> 0 THEN
      RAISE EXCEPTION 'self-paced class has no sessions' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF p_delivery_mode NOT IN ('onsite', 'online_live', 'blended', 'facilitated')
     OR p_session_count < 0
     OR cardinality(p_session_ids) <> p_session_count
     OR cardinality(p_event_ids) <> p_session_count
     OR p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts THEN
    RAISE EXCEPTION 'session placement does not match the class' USING ERRCODE = 'check_violation';
  ELSE
    -- The organization's calendar in the program's own time zone, when it has
    -- one. A person's calendar never holds a class.
    v_zone := becomuna_auth.school_office_timezone(dep.operation_id);
    SELECT c.id, c.timezone INTO calendar_id, v_zone FROM calendars c
    WHERE c.operation_id = dep.operation_id AND c.owner_person_id IS NULL
    ORDER BY (c.timezone = v_zone) DESC, c.id LIMIT 1;
    -- Days are counted on that calendar's clock, so a class at 3 PM stays at
    -- 3 PM when clocks change.
    IF calendar_id IS NOT NULL AND p_session_count > 0
       AND ((p_starts AT TIME ZONE v_zone) + (p_session_count - 1) * interval '1 day') AT TIME ZONE v_zone
         + interval '1 hour' > p_ends THEN
      RAISE EXCEPTION 'session placement does not match the class' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  SELECT * INTO existing FROM classes WHERE id = p_class;
  IF NOT FOUND THEN
    INSERT INTO classes (id, deployment_id, title, state, delivery_mode, capacity, starts_at, ends_at)
    VALUES (p_class, dep.id, p_title, 'active', p_delivery_mode, p_capacity, p_starts, p_ends);
  ELSIF existing.deployment_id <> dep.id OR existing.title <> p_title OR existing.delivery_mode <> p_delivery_mode
     OR existing.capacity IS DISTINCT FROM p_capacity OR existing.state <> 'active'
     OR existing.starts_at IS DISTINCT FROM p_starts OR existing.ends_at IS DISTINCT FROM p_ends THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  -- Class scope identity is not an access grant; create it atomically with placement.
  INSERT INTO entity_refs(id,kind,class_id)
  VALUES(gen_random_uuid(),'class',p_class)
  ON CONFLICT (class_id) WHERE class_id IS NOT NULL DO NOTHING;
  SELECT count(*) INTO placed FROM class_sessions WHERE class_id = p_class;
  IF placed <> 0 AND placed <> p_session_count THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF p_session_count > 0 AND placed = 0 THEN
    IF calendar_id IS NULL THEN
      RAISE EXCEPTION 'operation calendar is required' USING ERRCODE = 'check_violation';
    END IF;
    FOR i IN 1..p_session_count LOOP
      INSERT INTO calendar_events (id, calendar_id, title, kind, starts_at, ends_at, state)
      VALUES (
        p_event_ids[i], calendar_id, p_title || ' session ' || i, 'instruction',
        ((p_starts AT TIME ZONE v_zone) + (i - 1) * interval '1 day') AT TIME ZONE v_zone,
        ((p_starts AT TIME ZONE v_zone) + (i - 1) * interval '1 day') AT TIME ZONE v_zone + interval '1 hour',
        'scheduled'
      );
      INSERT INTO class_sessions (id, class_id, delivery_mode, event_id, state)
      VALUES (p_session_ids[i], p_class, p_delivery_mode, p_event_ids[i], 'scheduled');
    END LOOP;
  END IF;
  RETURN QUERY
  SELECT p_class, dep.id, p_delivery_mode, p_session_count, 'active'::text, p_capacity;
END $function$;

-- ---------------------------------------------------------------------------
-- 5. Before somebody joins the staff of a class
-- ---------------------------------------------------------------------------
-- The sessions of a class during which a person on the staff of its school is
-- already teaching or booked. What the other booking is, is only for whoever
-- may schedule that class.
CREATE FUNCTION becomuna_auth.class_staff_clashes(
  p_class uuid,p_person uuid,p_from timestamptz,p_to timestamptz
) RETURNS TABLE(session_id uuid,session_title text,starts_at timestamptz,ends_at timestamptz,other_title text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.can_schedule_class(p_class) OR NOT EXISTS(
    SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id
    JOIN staff_assignments a ON a.operation_id=d.operation_id AND a.person_id=p_person
      AND (a.valid_to IS NULL OR a.valid_to>now())
    WHERE c.id=p_class) THEN
    RAISE EXCEPTION 'class not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  WITH busy AS MATERIALIZED (
    SELECT s.id,e.title,e.starts_at AS from_time,e.ends_at AS to_time,b.event_id,o.class_id
    FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id
    CROSS JOIN LATERAL becomuna_auth.calendar_person_bookings(p_person,e.starts_at,e.ends_at) b
    LEFT JOIN class_sessions o ON o.event_id=b.event_id
    WHERE s.class_id=p_class AND s.state='scheduled' AND e.state='scheduled' AND e.ends_at>now()
      AND e.ends_at>coalesce(p_from,now()) AND (p_to IS NULL OR e.starts_at<p_to)
      AND b.event_id IS DISTINCT FROM s.event_id
  ), known AS MATERIALIZED (
    SELECT x.class_id FROM (SELECT DISTINCT busy.class_id FROM busy WHERE busy.class_id IS NOT NULL) x
    WHERE becomuna_auth.can_schedule_class(x.class_id)
  )
  SELECT b.id,b.title,b.from_time,b.to_time,
    min(CASE WHEN k.class_id IS NOT NULL THEN e.title END)
  FROM busy b JOIN calendar_events e ON e.id=b.event_id LEFT JOIN known k ON k.class_id=b.class_id
  GROUP BY b.id,b.title,b.from_time,b.to_time ORDER BY b.from_time,b.id;
END $$;

-- ---------------------------------------------------------------------------
-- 6. The time zone of an organization
-- ---------------------------------------------------------------------------
-- Until now Pacific, Central or Eastern. The saved ones stay valid.
ALTER TABLE public.organizations DROP CONSTRAINT IF EXISTS organizations_settings_timezone_allowed;
ALTER TABLE public.organizations ADD CONSTRAINT organizations_settings_timezone_allowed
  CHECK (settings_timezone ~ '^[A-Z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)*$');

CREATE OR REPLACE FUNCTION becomuna_auth.update_organization_settings(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_event uuid,
  p_email text,
  p_timezone text
) RETURNS TABLE (
  contact_email text,
  settings_timezone text
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  prior domain_events%ROWTYPE;
  clean_email text := lower(btrim(p_email));
  payload jsonb;
BEGIN
  PERFORM becomuna_auth.require_manager(p_organization);
  IF p_event IS NULL
     OR clean_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
     OR p_timezone IS NULL
     OR p_timezone !~ '^[A-Z][A-Za-z0-9_+-]*(/[A-Za-z0-9_+-]+)*$'
     OR NOT EXISTS (SELECT 1 FROM pg_timezone_names z WHERE z.name = p_timezone)
  THEN
    RAISE EXCEPTION 'invalid organization settings' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM organizations WHERE id = p_organization) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  payload := jsonb_build_object(
    'actorId', actor_id,
    'organizationId', p_organization,
    'email', clean_email,
    'timezone', p_timezone
  );
  SELECT * INTO prior FROM domain_events WHERE id = p_event;
  IF prior.id IS NOT NULL THEN
    IF prior.event_kind = 'organization_settings_updated'
       AND prior.aggregate_type = 'organization'
       AND prior.aggregate_id = p_organization
       AND prior.payload = payload
    THEN
      RETURN QUERY
      SELECT org.contact_email, org.settings_timezone
      FROM organizations org
      WHERE org.id = p_organization;
      RETURN;
    END IF;
    RAISE EXCEPTION 'organization settings replay conflict' USING ERRCODE = '23505';
  END IF;
  UPDATE organizations
  SET contact_email = clean_email,
      settings_timezone = p_timezone
  WHERE id = p_organization;
  INSERT INTO domain_events(
    id, event_kind, aggregate_type, aggregate_id, occurred_at, payload
  )
  VALUES (
    p_event,
    'organization_settings_updated',
    'organization',
    p_organization,
    clock_timestamp(),
    payload
  );
  RETURN QUERY
  SELECT org.contact_email, org.settings_timezone
  FROM organizations org
  WHERE org.id = p_organization;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.class_staff_clashes(uuid,uuid,timestamptz,timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_time_problem(uuid,timestamptz,timestamptz,uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_delivery_sessions(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_session_place(text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_session_changeable(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_date_slots(uuid,jsonb,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_room_bookings(uuid,timestamptz,timestamptz,uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_dates(uuid,jsonb,date,date,integer,text,timestamp[],timestamp[],text,uuid[],uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_dates_check(uuid,jsonb,date,date,integer,text,timestamp[],timestamp[],text,uuid[],uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_date_setup(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.require_class_scheduler(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_class_session_lessons(uuid,uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.create_class_dates(uuid,text,uuid,uuid,uuid,text,jsonb,jsonb,text,text,uuid,uuid,uuid,text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.announce_class_dates(uuid[],text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.change_class_dates(uuid,text,uuid,jsonb,jsonb,text,uuid,uuid,text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_lesson_order(uuid,uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_lesson_order_check(uuid,uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.cancel_class_dates(uuid,text,uuid,jsonb,boolean,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_session_places(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_dates_check(uuid,jsonb,date,date,integer,text,timestamp[],timestamp[],text,uuid[],uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_date_setup(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_class_dates(uuid,text,uuid,uuid,uuid,text,jsonb,jsonb,text,text,uuid,uuid,uuid,text[]) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.change_class_dates(uuid,text,uuid,jsonb,jsonb,text,uuid,uuid,text[]) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_lesson_order_check(uuid,uuid[]) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.cancel_class_dates(uuid,text,uuid,jsonb,boolean,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_staff_clashes(uuid,uuid,timestamptz,timestamptz) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_session_places(uuid) TO becomuna_app;
