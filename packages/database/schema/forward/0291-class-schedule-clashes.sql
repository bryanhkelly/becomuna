-- 0291-class-schedule-clashes: placing or moving a class session warns when a
-- teacher is already teaching or booked, or the school is closed.
-- 1. calendar_person_busy keeps its answer and is now built on the list of the
--    bookings behind it, so classes and appointments use one check.
-- 2. Staff who may schedule a class read its clashes. What a teacher is booked
--    for is named only when it is a class the reader may schedule too.
-- 3. Scheduling and moving refuse a clash nobody has accepted, and record the
--    ones that were. Room double booking stays refused by the functions below.
-- 4. Staff who may schedule a class read its sessions, and class, session and
--    duty lists can say the time zone of each entry.
-- Functions only. No table changes and no stored row is rewritten.

-- ---------------------------------------------------------------------------
-- 1. One check for a person's bookings
-- ---------------------------------------------------------------------------
CREATE FUNCTION becomuna_auth.calendar_person_bookings(
  p_person uuid,p_start timestamptz,p_end timestamptz
) RETURNS TABLE(event_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT e.id FROM public.calendar_events e JOIN public.calendars c ON c.id=e.calendar_id
  WHERE c.owner_person_id=p_person AND e.state='scheduled'
    AND e.starts_at<p_end AND e.ends_at>p_start
  UNION
  SELECT e.id FROM public.calendar_participants cp JOIN public.calendar_events e ON e.id=cp.event_id
  WHERE cp.person_id=p_person AND e.state='scheduled'
    AND coalesce(cp.response_state,'accepted') IN ('accepted','tentative')
    AND e.starts_at<p_end AND e.ends_at>p_start
  UNION
  SELECT e.id FROM public.class_staff_assignments a JOIN public.class_sessions s ON s.class_id=a.class_id
  JOIN public.calendar_events e ON e.id=s.event_id
  WHERE a.person_id=p_person AND e.state='scheduled'
    AND e.starts_at<p_end AND e.ends_at>p_start
    AND a.valid_from<=e.starts_at AND (a.valid_to IS NULL OR a.valid_to>e.starts_at)
  UNION
  SELECT e.id FROM public.class_enrollments ce JOIN public.class_sessions s ON s.class_id=ce.class_id
  JOIN public.calendar_events e ON e.id=s.event_id
  WHERE ce.person_id=p_person AND ce.state='active' AND e.state='scheduled'
    AND e.starts_at<p_end AND e.ends_at>p_start
    AND ce.starts_at<=e.starts_at AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)
  UNION
  SELECT e.id FROM public.conference_series cs JOIN public.conference_slots sl ON sl.series_id=cs.id
  JOIN public.calendar_events e ON e.id=sl.event_id
  WHERE cs.organizer_id=p_person AND e.state='scheduled'
    AND EXISTS(SELECT 1 FROM public.conference_bookings b WHERE b.slot_id=sl.id AND b.state='booked')
    AND e.starts_at<p_end AND e.ends_at>p_start
$$;
COMMENT ON FUNCTION becomuna_auth.calendar_person_bookings(uuid,timestamptz,timestamptz) IS
  'Internal: the events that make a person busy in a window. Callers decide what may be shown of them.';

CREATE OR REPLACE FUNCTION becomuna_auth.calendar_person_busy(
  p_person uuid,p_start timestamptz,p_end timestamptz
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM becomuna_auth.calendar_person_bookings(p_person,p_start,p_end))
$$;

-- ---------------------------------------------------------------------------
-- 2. The clashes of a class session
-- ---------------------------------------------------------------------------

-- The authority require_operation_actor asks for when a session is scheduled,
-- as an answer instead of a refusal.
CREATE FUNCTION becomuna_auth.can_schedule_class(p_class uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT becomuna_auth.actor() IS NOT NULL AND EXISTS(
    SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id
    JOIN operations o ON o.id=d.operation_id AND o.status='active'
    JOIN entity_refs r ON r.operation_id=o.id AND r.kind='operation'
    WHERE c.id=p_class AND (
      becomuna_auth.actor_covers(r.id,'write_catalog')
      OR becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_catalog')
      OR becomuna_auth.actor_has_organization_permission(o.operator_id,'write_catalog')))
$$;

-- The operation of a class the actor may schedule; no row otherwise.
CREATE FUNCTION becomuna_auth.schedulable_class(p_class uuid) RETURNS TABLE(operation_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT d.operation_id FROM classes c JOIN deployments d ON d.id=c.deployment_id
  WHERE c.id=p_class AND becomuna_auth.can_schedule_class(p_class)
$$;

-- p_session is the session being moved, or null for a new one. A key names a
-- clash so that accepting it does not accept another one that appears later.
CREATE FUNCTION becomuna_auth.class_session_clashes(
  p_class uuid,p_session uuid,p_start timestamptz,p_end timestamptz
) RETURNS TABLE(clash_key text,kind text,person_id uuid,person_name text,closure_id uuid,
  title text,starts_at timestamptz,ends_at timestamptz,time_zone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH staff AS (
    SELECT ss.person_id FROM session_staff ss WHERE ss.session_id=p_session
    UNION
    SELECT a.person_id FROM class_staff_assignments a
    WHERE p_session IS NULL AND a.class_id=p_class
      AND a.role IN ('teacher','instructor','facilitator','assistant')
      AND a.valid_from<=p_start AND (a.valid_to IS NULL OR a.valid_to>=p_end)
  ), booked AS MATERIALIZED (
    SELECT staff.person_id,b.event_id,other.class_id
    FROM staff
    CROSS JOIN LATERAL becomuna_auth.calendar_person_bookings(staff.person_id,p_start,p_end) b
    LEFT JOIN class_sessions other ON other.event_id=b.event_id
    WHERE b.event_id IS DISTINCT FROM (SELECT s.event_id FROM class_sessions s WHERE s.id=p_session)
  ), known AS MATERIALIZED (
    SELECT cls.class_id FROM (SELECT DISTINCT booked.class_id FROM booked WHERE booked.class_id IS NOT NULL) cls
    WHERE becomuna_auth.can_schedule_class(cls.class_id)
  )
  SELECT md5('staff:'||b.person_id::text||':'||b.event_id::text),'staff'::text,b.person_id,
    coalesce(nullif(btrim(p.preferred_name),''),p.given_name)||' '||p.family_name,NULL::uuid,
    CASE WHEN k.class_id IS NOT NULL THEN e.title END,
    CASE WHEN k.class_id IS NOT NULL THEN e.starts_at END,
    CASE WHEN k.class_id IS NOT NULL THEN e.ends_at END,
    CASE WHEN k.class_id IS NOT NULL THEN becomuna_auth.event_time_zone(e.id) END
  FROM booked b JOIN persons p ON p.id=b.person_id JOIN calendar_events e ON e.id=b.event_id
  LEFT JOIN known k ON k.class_id=b.class_id
  UNION ALL
  SELECT md5('closure:'||oc.id::text),'closure',NULL,NULL,oc.id,oc.name,e.starts_at,e.ends_at,cal.timezone
  FROM classes c JOIN deployments d ON d.id=c.deployment_id
  JOIN operation_closures oc ON oc.operation_id=d.operation_id AND oc.withdrawn_at IS NULL
  JOIN calendar_events e ON e.id=oc.event_id AND e.state='scheduled'
  JOIN calendars cal ON cal.id=e.calendar_id
  WHERE c.id=p_class AND e.starts_at<p_end AND e.ends_at>p_start
$$;
COMMENT ON FUNCTION becomuna_auth.class_session_clashes(uuid,uuid,timestamptz,timestamptz) IS
  'Internal: teachers already booked and closures at a time. Callers check that the actor may schedule the class.';

CREATE FUNCTION becomuna_auth.class_schedule_check(
  p_class uuid,p_session uuid,p_start timestamptz,p_end timestamptz
) RETURNS TABLE(clash_key text,kind text,person_name text,title text,
  starts_at timestamptz,ends_at timestamptz,time_zone text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.can_schedule_class(p_class) OR (p_session IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM class_sessions s WHERE s.id=p_session AND s.class_id=p_class)) THEN
    RAISE EXCEPTION 'class not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_start IS NULL OR p_end IS NULL OR p_end<=p_start OR p_end-p_start>interval '7 days' THEN
    RAISE EXCEPTION 'schedule check is invalid' USING ERRCODE='check_violation';
  END IF;
  RETURN QUERY SELECT c.clash_key,c.kind,c.person_name,c.title,c.starts_at,c.ends_at,c.time_zone
  FROM becomuna_auth.class_session_clashes(p_class,p_session,p_start,p_end) c
  ORDER BY c.kind,c.person_name,c.starts_at NULLS LAST,c.clash_key;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Schedule and move, with clashes accepted
-- ---------------------------------------------------------------------------

-- Refuses a clash that was not accepted; records the ones that were.
CREATE FUNCTION becomuna_auth.accept_class_session_clashes(
  p_auth_session uuid,p_class uuid,p_session uuid,p_start timestamptz,p_end timestamptz,p_accepted text[]
) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_clashes jsonb; v_unseen boolean;
BEGIN
  SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'kind',c.kind,'personId',c.person_id,'closureId',c.closure_id)) ORDER BY c.kind,c.clash_key),
    bool_or(NOT c.clash_key=ANY(coalesce(p_accepted,'{}')))
  INTO v_clashes,v_unseen
  FROM becomuna_auth.class_session_clashes(p_class,p_session,p_start,p_end) c;
  IF v_clashes IS NULL THEN RETURN; END IF;
  IF v_unseen THEN
    RAISE EXCEPTION 'class session clash not accepted' USING ERRCODE='exclusion_violation';
  END IF;
  INSERT INTO audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
  VALUES(gen_random_uuid(),becomuna_auth.actor(),p_auth_session,'class_schedule.clash_accepted',
    'class_session',p_session,clock_timestamp(),jsonb_build_object('classId',p_class,
      'startsAt',p_start,'endsAt',p_end,'clashes',v_clashes));
END $$;

CREATE FUNCTION becomuna_auth.schedule_class_session(
  p_session uuid,p_digest text,p_class uuid,p_occurrence uuid,p_event uuid,p_calendar uuid,
  p_title text,p_start timestamptz,p_end timestamptz,p_organization uuid,p_operation uuid,p_accepted text[]
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_repeated boolean; v_id uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM 1 FROM classes WHERE id=p_class FOR UPDATE;
  v_repeated:=EXISTS(SELECT 1 FROM class_sessions s WHERE s.id=p_occurrence);
  v_id:=becomuna_auth.instruction_schedule_occurrence(p_session,p_digest,p_class,p_occurrence,p_event,
    p_calendar,p_title,p_start,p_end,p_organization,p_operation);
  IF NOT v_repeated THEN
    PERFORM becomuna_auth.accept_class_session_clashes(p_session,p_class,v_id,p_start,p_end,p_accepted);
  END IF;
  RETURN v_id;
END $$;

CREATE FUNCTION becomuna_auth.move_class_session(
  p_session uuid,p_digest text,p_occurrence uuid,p_organization uuid,p_operation uuid,
  p_expected_start timestamptz,p_expected_end timestamptz,
  p_start timestamptz,p_end timestamptz,p_accepted text[]
) RETURNS uuid
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_class uuid; v_repeated boolean; v_id uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT s.class_id INTO v_class FROM class_sessions s WHERE s.id=p_occurrence;
  PERFORM 1 FROM classes WHERE id=v_class FOR UPDATE;
  v_repeated:=EXISTS(SELECT 1 FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id
    WHERE s.id=p_occurrence AND e.starts_at=p_start AND e.ends_at=p_end);
  v_id:=becomuna_auth.instruction_change_occurrence(p_session,p_digest,p_occurrence,p_organization,
    p_operation,p_expected_start,p_expected_end,p_start,p_end,false);
  IF NOT v_repeated THEN
    PERFORM becomuna_auth.accept_class_session_clashes(p_session,v_class,v_id,p_start,p_end,p_accepted);
  END IF;
  RETURN v_id;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Reading the schedule, and whose clock it is on
-- ---------------------------------------------------------------------------

-- class_schedule for the people of the class, and for staff who may schedule
-- it: they place and move these sessions.
CREATE FUNCTION becomuna_auth.class_session_schedule(
  p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(session_id uuid,state text,delivery_mode text,event_title text,
  scheduled_start timestamptz,scheduled_end timestamptz,
  actual_start timestamptz,actual_end timestamptz,time_zone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH allowed AS MATERIALIZED (
    SELECT EXISTS(SELECT 1 FROM becomuna_auth.class_access(p_class))
      OR becomuna_auth.can_schedule_class(p_class) AS yes
  ), page AS MATERIALIZED (
    SELECT s.id,s.state,s.delivery_mode,s.event_id,s.actual_start,s.actual_end FROM class_sessions s
    WHERE s.class_id=p_class AND (p_after IS NULL OR s.id>p_after) AND (SELECT yes FROM allowed)
    ORDER BY s.id LIMIT greatest(1,least(coalesce(p_limit,50),100))
  )
  SELECT p.id,p.state,p.delivery_mode,e.title,e.starts_at,e.ends_at,p.actual_start,p.actual_end,
    CASE WHEN e.id IS NOT NULL THEN becomuna_auth.event_time_zone(e.id) END
  FROM page p LEFT JOIN calendar_events e ON e.id=p.event_id ORDER BY p.id
$$;

-- The time zone of classes, class sessions and room duties the actor takes
-- part in or may schedule. A class follows its institution, the others the
-- place they happen in.
CREATE FUNCTION becomuna_auth.my_schedule_time_zones(p_kind text,p_ids uuid[])
RETURNS TABLE(id uuid,time_zone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH asked AS MATERIALIZED (
    SELECT DISTINCT i.id FROM unnest(p_ids[1:200]) i(id) WHERE becomuna_auth.actor() IS NOT NULL
  )
  SELECT c.id,becomuna_auth.school_office_timezone(d.operation_id)
  FROM asked JOIN classes c ON c.id=asked.id JOIN deployments d ON d.id=c.deployment_id
  WHERE p_kind='class' AND (
    EXISTS(SELECT 1 FROM class_enrollments ce WHERE ce.class_id=c.id AND ce.person_id=becomuna_auth.actor())
    OR EXISTS(SELECT 1 FROM class_staff_assignments a WHERE a.class_id=c.id AND a.person_id=becomuna_auth.actor())
    OR EXISTS(SELECT 1 FROM class_sessions s JOIN session_staff ss ON ss.session_id=s.id
      WHERE s.class_id=c.id AND ss.person_id=becomuna_auth.actor()))
  UNION ALL
  SELECT s.id,becomuna_auth.event_time_zone(s.event_id)
  FROM asked JOIN class_sessions s ON s.id=asked.id
  WHERE p_kind='session' AND EXISTS(SELECT 1 FROM session_staff ss
    WHERE ss.session_id=s.id AND ss.person_id=becomuna_auth.actor())
  UNION ALL
  SELECT ss.id,becomuna_auth.event_time_zone(b.event_id)
  FROM asked JOIN supervision_staff ss ON ss.id=asked.id JOIN supervision_blocks b ON b.id=ss.block_id
  WHERE p_kind='duty' AND ss.person_id=becomuna_auth.actor()
$$;

-- A person's schedule names the zone of the room's site, as calendars do.
CREATE OR REPLACE FUNCTION becomuna_auth.organization_person_schedule(
  p_organization uuid,
  p_person uuid,
  p_start timestamptz,
  p_end timestamptz
) RETURNS TABLE (
  event_id uuid,
  source_kind text,
  source_id uuid,
  class_id uuid,
  title text,
  event_state text,
  operation_id uuid,
  starts_at timestamptz,
  ends_at timestamptz,
  timezone text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.person_record_access(p_organization, p_person);
  IF p_start IS NULL OR p_end IS NULL OR p_end <= p_start
     OR p_end - p_start > interval '93 days' THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  RETURN QUERY
  WITH events AS (
    SELECT e.id, e.title, e.state, e.starts_at, e.ends_at, e.kind,
           op.id AS op_id
    FROM calendar_events e
    JOIN calendars c ON c.id = e.calendar_id
    JOIN operations op ON op.id = c.operation_id
    WHERE c.owner_person_id IS NULL
      AND op.operator_id = p_organization
      AND e.starts_at < p_end AND e.ends_at > p_start
  ), found AS (
    SELECT ev.id, 'teaching'::text AS kind, s.class_id AS src, s.class_id AS cls,
           ev.title, ev.state, ev.op_id, ev.starts_at, ev.ends_at
    FROM events ev
    JOIN class_sessions s ON s.event_id = ev.id
    WHERE EXISTS (
        SELECT 1 FROM class_staff_assignments a
        WHERE a.class_id = s.class_id AND a.person_id = p_person
          AND a.valid_from <= ev.starts_at
          AND (a.valid_to IS NULL OR a.valid_to > ev.starts_at)
      )
      AND becomuna_auth.person_record_reads(ev.op_id, s.class_id)
    UNION
    SELECT ev.id, 'learning', s.class_id, s.class_id,
           ev.title, ev.state, ev.op_id, ev.starts_at, ev.ends_at
    FROM events ev
    JOIN class_sessions s ON s.event_id = ev.id
    WHERE EXISTS (
        SELECT 1 FROM class_enrollments ce
        WHERE ce.class_id = s.class_id AND ce.person_id = p_person
          AND ce.starts_at <= ev.starts_at
          AND (ce.ends_at IS NULL OR ce.ends_at > ev.starts_at)
          AND ce.state IN ('active', 'pending', 'completed', 'withdrawn', 'transferred')
      )
      AND becomuna_auth.person_record_reads(ev.op_id, s.class_id)
    UNION
    SELECT ev.id, 'supervision', b.id, NULL::uuid,
           ev.title, ev.state, ev.op_id, ev.starts_at, ev.ends_at
    FROM events ev
    JOIN supervision_blocks b ON b.event_id = ev.id
    WHERE EXISTS (
        SELECT 1 FROM supervision_staff st
        WHERE st.block_id = b.id AND st.person_id = p_person AND st.released_at IS NULL
      )
      AND becomuna_auth.person_record_reads(ev.op_id, NULL)
    UNION
    SELECT ev.id, 'conference', sr.id, NULL::uuid,
           ev.title, ev.state, ev.op_id, ev.starts_at, ev.ends_at
    FROM events ev
    JOIN conference_slots cs ON cs.event_id = ev.id
    JOIN conference_series sr ON sr.id = cs.series_id
    WHERE (
        sr.organizer_id = p_person
        OR EXISTS (
          SELECT 1 FROM conference_bookings bk
          WHERE bk.slot_id = cs.id AND bk.state IN ('booked', 'completed', 'no_show')
            AND (bk.booker_id = p_person OR bk.learner_id = p_person)
        )
      )
      AND becomuna_auth.person_record_reads(ev.op_id, NULL)
  )
  SELECT found.id, found.kind, found.src, found.cls, found.title, found.state,
         found.op_id, found.starts_at, found.ends_at, becomuna_auth.event_time_zone(found.id)
  FROM found
  ORDER BY found.starts_at, found.id
  LIMIT 200;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.calendar_person_bookings(uuid,timestamptz,timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.can_schedule_class(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_session_clashes(uuid,uuid,timestamptz,timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.accept_class_session_clashes(uuid,uuid,uuid,timestamptz,timestamptz,text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.schedulable_class(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_schedule_check(uuid,uuid,timestamptz,timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.schedule_class_session(uuid,text,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz,uuid,uuid,text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.move_class_session(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,timestamptz,text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_session_schedule(uuid,integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_schedule_time_zones(text,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.schedulable_class(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_schedule_check(uuid,uuid,timestamptz,timestamptz) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.schedule_class_session(uuid,text,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz,uuid,uuid,text[]) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.move_class_session(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,timestamptz,text[]) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_session_schedule(uuid,integer,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_schedule_time_zones(text,uuid[]) TO becomuna_app;
