-- WS-CALENDAR: My Calendar shows everything a person is scheduled for, and a
-- private, revocable subscription feed publishes it to external calendar apps.
--
-- 1. my_calendar_range adds three sources:
--    - teaching: class sessions of classes the person is assigned to teach at
--      the session start; the source id is the class;
--    - conference: conference slots with a live booking that the person
--      organizes, booked, or is the learner of; the source id is the series;
--    - supervision: supervision blocks the person is assigned to and not
--      released from; the source id is the block.
-- 2. calendar_feeds holds at most one active subscription feed per person,
--    stored only as the SHA-256 of its secret token. Creating a feed replaces
--    the previous one; revoking turns it off. The anonymous feed read resolves
--    the token, reads the person's calendar from 30 days back to 180 days
--    ahead, and discloses titles, times, state and organization names only.

CREATE OR REPLACE FUNCTION becomuna_auth.my_calendar_range(
  p_start timestamptz,p_end timestamptz,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL::uuid
) RETURNS TABLE(
  event_id uuid,source_id uuid,calendar_id uuid,title text,source_kind text,event_state text,
  organization_id uuid,organization_name text,operation_id uuid,starts_at timestamptz,
  ends_at timestamptz,timezone text,organizer_person_id uuid,participant_id uuid,
  response_state text,responded_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT e.id,
         CASE WHEN c.owner_person_id IS NOT NULL THEN e.id
           WHEN e.kind='community_event' THEN (
             SELECT i.id FROM public.interest_events i
             WHERE i.event_id=e.id ORDER BY i.id LIMIT 1)
           WHEN e.kind='tutoring' THEN (
             SELECT sg.id FROM public.study_group_sessions sg
             WHERE sg.event_id=e.id ORDER BY sg.id LIMIT 1)
           WHEN e.kind='conference' THEN (
             SELECT cs.series_id FROM public.conference_slots cs
             WHERE cs.event_id=e.id ORDER BY cs.id LIMIT 1)
           WHEN e.kind='supervision' THEN (
             SELECT b.id FROM public.supervision_blocks b
             WHERE b.event_id=e.id ORDER BY b.id LIMIT 1)
           WHEN teaching.class_id IS NOT NULL THEN teaching.class_id
           ELSE (
             SELECT s.id FROM public.class_sessions s
             WHERE s.event_id=e.id ORDER BY s.id LIMIT 1) END,
         c.id,e.title,
         CASE WHEN c.owner_person_id IS NOT NULL THEN 'personal'
           WHEN e.kind='community_event' THEN 'event'
           WHEN e.kind='conference' THEN 'conference'
           WHEN e.kind='supervision' THEN 'supervision'
           WHEN teaching.class_id IS NOT NULL THEN 'teaching'
           ELSE 'learning' END,
         e.state,o.id,o.name,op.id,e.starts_at,e.ends_at,c.timezone,c.owner_person_id,
         (SELECT cp.id FROM public.calendar_participants cp
           WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() LIMIT 1),
         (SELECT cp.response_state FROM public.calendar_participants cp
           WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() LIMIT 1),
         (SELECT cp.responded_at FROM public.calendar_participants cp
           WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() LIMIT 1)
  FROM public.calendar_events e
  JOIN public.calendars c ON c.id=e.calendar_id
  JOIN public.operations op ON op.id=c.operation_id
  JOIN public.organizations o ON o.id=op.operator_id
  LEFT JOIN LATERAL (
    SELECT s.class_id FROM public.class_sessions s
    JOIN public.class_staff_assignments a ON a.class_id=s.class_id
    WHERE c.owner_person_id IS NULL AND e.kind IN ('instruction','field_trip','meeting','other')
      AND s.event_id=e.id AND a.person_id=becomuna_auth.actor()
      AND a.valid_from<=e.starts_at AND (a.valid_to IS NULL OR a.valid_to>e.starts_at)
    ORDER BY s.class_id LIMIT 1
  ) teaching ON true
  WHERE p_end>p_start AND p_end-p_start<=interval '93 days'
    AND e.starts_at<p_end AND e.ends_at>p_start
    AND (p_after IS NULL OR e.id>p_after)
    AND (
      (c.owner_person_id IS NULL AND e.kind<>'community_event' AND EXISTS(
        SELECT 1 FROM public.class_sessions s
        JOIN public.class_enrollments ce ON ce.class_id=s.class_id
        WHERE s.event_id=e.id AND ce.person_id=becomuna_auth.actor()
          AND ce.operation_id=op.id AND ce.starts_at<=e.starts_at
          AND (ce.ends_at IS NULL OR e.starts_at<ce.ends_at)
          AND ((ce.state IN ('active','pending') AND ce.starts_at<=now()
              AND (ce.ends_at IS NULL OR ce.ends_at>now()))
            OR (ce.state IN ('completed','withdrawn','transferred')
              AND ce.ends_at IS NOT NULL AND e.ends_at<=now())))) OR
      (c.owner_person_id IS NULL AND e.kind='tutoring' AND op.status='active' AND EXISTS(
        SELECT 1 FROM public.study_group_sessions sg_session
        JOIN public.study_groups sg ON sg.id=sg_session.group_id
        JOIN public.classes cls ON cls.id=sg.class_id
        JOIN public.deployments dep ON dep.id=cls.deployment_id
        WHERE sg_session.event_id=e.id AND dep.operation_id=op.id
          AND sg.state='active'
          AND (
            EXISTS(
              SELECT 1 FROM public.study_group_members m
              JOIN public.class_enrollments ce ON ce.id=m.class_enrollment_id
              JOIN public.enrollments en ON en.id=ce.enrollment_id
              WHERE m.group_id=sg.id AND m.class_id=cls.id AND m.state='active'
                AND ce.class_id=cls.id AND ce.operation_id=op.id
                AND ce.person_id=becomuna_auth.actor() AND ce.state='active'
                AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
                AND ce.starts_at<=e.starts_at AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)
                AND en.state='active' AND en.starts_at<=now() AND (en.ends_at IS NULL OR en.ends_at>now())
                AND becomuna_auth.study_group_participation_allowed(sg.id,ce.id)
            ) OR (
              becomuna_auth.has_role_permission(op.id,dep.id,cls.id,'manage_delivery')
              AND EXISTS(
                SELECT 1 FROM public.class_staff_assignments a
                WHERE a.class_id=cls.id AND a.person_id=becomuna_auth.actor()
                  AND a.role IN ('teacher','instructor','facilitator')
                  AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now())
              )
            )
          ))) OR
      (c.owner_person_id IS NULL AND e.kind='community_event' AND EXISTS(
        SELECT 1 FROM public.interest_events i
        JOIN public.interest_event_registrations r ON r.event_id=i.id
        JOIN public.prospects p ON p.id=r.prospect_id
        WHERE i.event_id=e.id AND p.person_id=becomuna_auth.actor()
          AND p.owner_id=o.id AND r.state IN ('registered','attended','no_show'))) OR
      (c.owner_person_id IS NOT NULL AND EXISTS(
        SELECT 1 FROM public.calendar_participants cp
        WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor())) OR
      (c.owner_person_id IS NULL AND e.kind='community_event' AND EXISTS(
        SELECT 1 FROM public.calendar_participants cp
        JOIN public.interest_events i ON i.event_id=e.id AND i.publication_state='published'
        WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() AND cp.role='invitee')) OR
      teaching.class_id IS NOT NULL OR
      (c.owner_person_id IS NULL AND e.kind='conference' AND EXISTS(
        SELECT 1 FROM public.conference_slots cs
        JOIN public.conference_series sr ON sr.id=cs.series_id
        JOIN public.conference_bookings b ON b.slot_id=cs.id
        WHERE cs.event_id=e.id AND sr.operation_id=op.id
          AND b.state IN ('booked','completed','no_show')
          AND (sr.organizer_id=becomuna_auth.actor() OR b.booker_id=becomuna_auth.actor()
            OR b.learner_id=becomuna_auth.actor()))) OR
      (c.owner_person_id IS NULL AND e.kind='supervision' AND EXISTS(
        SELECT 1 FROM public.supervision_blocks b
        JOIN public.supervision_staff st ON st.block_id=b.id
        WHERE b.event_id=e.id AND b.operation_id=op.id
          AND st.person_id=becomuna_auth.actor() AND st.released_at IS NULL))
    )
  ORDER BY e.id
  LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

CREATE TABLE public.calendar_feeds (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  token_sha256 text NOT NULL UNIQUE CHECK (token_sha256 ~ '^[0-9a-f]{64}$'),
  revoked_at timestamptz,
  CHECK (revoked_at IS NULL OR revoked_at >= created_at)
);
CREATE UNIQUE INDEX calendar_feeds_one_active ON public.calendar_feeds(person_id)
  WHERE revoked_at IS NULL;
CREATE INDEX calendar_feeds_person ON public.calendar_feeds(person_id);
COMMENT ON TABLE public.calendar_feeds
  IS 'Private calendar subscription feed; only the token digest is stored';
REVOKE ALL ON public.calendar_feeds FROM PUBLIC, becomuna_app;

CREATE FUNCTION becomuna_auth.my_calendar_feed()
RETURNS TABLE(feed_id uuid,created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT f.id,f.created_at FROM public.calendar_feeds f
  WHERE f.person_id=becomuna_auth.actor() AND f.revoked_at IS NULL
$$;

CREATE FUNCTION becomuna_auth.replace_my_calendar_feed(
  p_session uuid,p_digest text,p_token_sha256 text
) RETURNS TABLE(feed_id uuid,created_at timestamptz)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; v_id uuid:=gen_random_uuid(); v_now timestamptz:=clock_timestamp();
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  IF p_token_sha256 IS NULL OR p_token_sha256 !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'invalid calendar feed token' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(173,hashtext('calendar-feed:'||actor_id::text));
  UPDATE public.calendar_feeds f SET revoked_at=v_now
  WHERE f.person_id=actor_id AND f.revoked_at IS NULL;
  INSERT INTO public.calendar_feeds(id,created_at,person_id,token_sha256)
  VALUES(v_id,v_now,actor_id,p_token_sha256);
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
  VALUES(gen_random_uuid(),actor_id,p_session,'calendar_feed.created','calendar_feed',v_id,v_now,'{}'::jsonb);
  RETURN QUERY SELECT v_id,v_now;
END $$;

CREATE FUNCTION becomuna_auth.revoke_my_calendar_feed(p_session uuid,p_digest text)
RETURNS boolean
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; v_id uuid;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM pg_advisory_xact_lock(173,hashtext('calendar-feed:'||actor_id::text));
  UPDATE public.calendar_feeds f SET revoked_at=clock_timestamp()
  WHERE f.person_id=actor_id AND f.revoked_at IS NULL
  RETURNING f.id INTO v_id;
  IF v_id IS NOT NULL THEN
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),actor_id,p_session,'calendar_feed.revoked','calendar_feed',v_id,clock_timestamp(),'{}'::jsonb);
  END IF;
  RETURN v_id IS NOT NULL;
END $$;

-- Anonymous feed read. The token digest is the only credential. The person's
-- own calendar read runs with the feed owner as actor for this call only.
CREATE FUNCTION becomuna_auth.calendar_feed_events(p_token_sha256 text)
RETURNS TABLE(
  event_id uuid,title text,source_kind text,event_state text,organization_name text,
  starts_at timestamptz,ends_at timestamptz,timezone text
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_person uuid; v_previous text; v_now timestamptz:=clock_timestamp();
  v_from timestamptz; v_after uuid; v_count integer; v_total integer:=0; r record;
BEGIN
  IF p_token_sha256 ~ '^[0-9a-f]{64}$' THEN
    SELECT f.person_id INTO v_person FROM public.calendar_feeds f
    JOIN public.persons p ON p.id=f.person_id AND p.status='active'
    WHERE f.token_sha256=p_token_sha256 AND f.revoked_at IS NULL;
  END IF;
  -- Unknown, replaced and revoked feeds read alike.
  IF v_person IS NULL THEN
    RAISE EXCEPTION 'calendar feed not found' USING ERRCODE='no_data_found';
  END IF;
  v_previous:=current_setting('becomuna.actor_person_id',true);
  PERFORM set_config('becomuna.actor_person_id',v_person::text,true);
  <<chunks>>
  FOR i IN 0..2 LOOP
    v_from:=v_now-interval '30 days'+i*interval '90 days';
    v_after:=NULL;
    LOOP
      v_count:=0;
      FOR r IN SELECT * FROM becomuna_auth.my_calendar_range(
          v_from,least(v_from+interval '90 days',v_now+interval '180 days'),100,v_after) LOOP
        v_count:=v_count+1;
        v_after:=r.event_id;
        -- An event across a window boundary was returned by the earlier window.
        IF i=0 OR r.starts_at>=v_from THEN
          event_id:=r.event_id; title:=r.title; source_kind:=r.source_kind;
          event_state:=r.event_state; organization_name:=r.organization_name;
          starts_at:=r.starts_at; ends_at:=r.ends_at; timezone:=r.timezone;
          v_total:=v_total+1;
          RETURN NEXT;
          EXIT chunks WHEN v_total>=1000;
        END IF;
      END LOOP;
      EXIT WHEN v_count<100;
    END LOOP;
  END LOOP;
  PERFORM set_config('becomuna.actor_person_id',coalesce(v_previous,''),true);
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.my_calendar_feed() FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.replace_my_calendar_feed(uuid,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_my_calendar_feed(uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.calendar_feed_events(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_calendar_feed() TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.replace_my_calendar_feed(uuid,text,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_my_calendar_feed(uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.calendar_feed_events(text) TO becomuna_app;
