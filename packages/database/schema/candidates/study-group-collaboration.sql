-- Study Groups stage 4: shared-calendar occurrences, discussions and attendance.
-- Candidate only. Requires lifecycle, membership, and guardian-consent candidates.
-- No parallel meeting/calendar engine; provider launch and recurrence remain
-- separate canonical integration work. The group lock serializes all writes.

CREATE FUNCTION becomuna_auth.study_group_access(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_manage boolean,p_active boolean
) RETURNS boolean LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE staff boolean; g study_groups%ROWTYPE;
BEGIN
 staff:=becomuna_auth.study_group_class_context(p_session,p_digest,p_class,p_manage);
 SELECT * INTO g FROM study_groups WHERE id=p_group AND class_id=p_class;
 IF g.id IS NULL OR (p_active AND g.state<>'active') OR (NOT staff AND NOT EXISTS(
  SELECT 1 FROM study_group_members m JOIN class_enrollments ce ON ce.id=m.class_enrollment_id
   JOIN enrollments e ON e.id=ce.enrollment_id
  WHERE m.group_id=g.id AND m.state='active' AND ce.person_id=becomuna_auth.actor()
   AND ce.state='active' AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
   AND e.state='active' AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
   AND becomuna_auth.study_group_participation_allowed(g.id,ce.id)
 )) THEN RAISE EXCEPTION 'study group unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN staff;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.study_group_access(uuid,text,uuid,uuid,boolean,boolean) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.list_study_group_sessions(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(session_id uuid,event_id uuid,title text,agenda text,starts_at timestamptz,ends_at timestamptz,state text,timezone text,head_event_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.study_group_access(p_session,p_digest,p_class,p_group,false,false);
 RETURN QUERY SELECT s.id,e.id,e.title,s.agenda,e.starts_at,e.ends_at,e.state,cal.timezone,
  (SELECT de.id FROM domain_events de WHERE de.aggregate_type='study_group_session' AND de.aggregate_id=s.id
   ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1)
 FROM study_group_sessions s JOIN calendar_events e ON e.id=s.event_id
 JOIN calendars cal ON cal.id=e.calendar_id
 JOIN study_groups g ON g.id=s.group_id JOIN classes c ON c.id=g.class_id
 JOIN deployments d ON d.id=c.deployment_id
 WHERE s.group_id=p_group AND g.class_id=p_class AND cal.operation_id=d.operation_id
  AND (p_after IS NULL OR s.id>p_after)
 ORDER BY s.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

CREATE FUNCTION becomuna_auth.schedule_study_group_session(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_calendar uuid,p_occurrence uuid,
 p_calendar_event uuid,p_event uuid,p_title text,p_agenda text,p_start timestamptz,p_end timestamptz
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 g study_groups%ROWTYPE; prior domain_events%ROWTYPE; payload jsonb; clean_title text:=btrim(p_title);
BEGIN
 SELECT * INTO g FROM study_groups WHERE id=p_group AND class_id=p_class FOR UPDATE;
 PERFORM becomuna_auth.study_group_access(p_session,p_digest,p_class,p_group,true,true);
 IF p_occurrence IS NULL OR p_calendar_event IS NULL OR p_event IS NULL
 OR clean_title IS NULL OR char_length(clean_title) NOT BETWEEN 1 AND 160
 OR char_length(coalesce(p_agenda,''))>4000 OR p_start IS NULL OR p_end IS NULL
 OR p_end<=p_start OR p_end-p_start>interval '24 hours'
 THEN RAISE EXCEPTION 'invalid study group session' USING ERRCODE='check_violation'; END IF;
 IF NOT EXISTS(SELECT 1 FROM calendars cal JOIN deployments d ON d.operation_id=cal.operation_id
  JOIN classes c ON c.deployment_id=d.id WHERE cal.id=p_calendar AND c.id=p_class
  AND c.state IN ('active','planned') AND d.state IN ('active','planned'))
 THEN RAISE EXCEPTION 'calendar unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 payload:=jsonb_build_object('actorId',actor_id,'groupId',p_group,'classId',p_class,
  'calendarId',p_calendar,'calendarEventId',p_calendar_event,'title',clean_title,'agenda',p_agenda,
  'startsAt',p_start AT TIME ZONE 'UTC','endsAt',p_end AT TIME ZONE 'UTC');
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='study_group_session' AND prior.aggregate_id=p_occurrence
   AND prior.event_kind='study_group_session_scheduled' AND prior.payload=payload
   AND EXISTS(SELECT 1 FROM study_group_sessions WHERE id=p_occurrence AND group_id=p_group AND event_id=p_calendar_event)
  THEN RETURN p_occurrence; END IF;
  RAISE EXCEPTION 'schedule replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF p_start<=now() THEN RAISE EXCEPTION 'session must be scheduled in the future' USING ERRCODE='check_violation'; END IF;
 INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
 VALUES(p_calendar_event,p_calendar,clean_title,'tutoring',p_start,p_end,'scheduled');
 INSERT INTO study_group_sessions(id,group_id,event_id,agenda) VALUES(p_occurrence,p_group,p_calendar_event,p_agenda);
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'study_group_session_scheduled','study_group_session',p_occurrence,clock_timestamp(),payload);
 RETURN p_occurrence;
END $$;

-- Optimistic version is the last session lifecycle event, rather than a
-- mutable copy of calendar time/state. An old replay cannot change the head.
CREATE FUNCTION becomuna_auth.change_study_group_session(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_occurrence uuid,p_event uuid,
 p_expected_head uuid,p_action text,p_start timestamptz,p_end timestamptz,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 e calendar_events%ROWTYPE; prior domain_events%ROWTYPE; head uuid; payload jsonb;
BEGIN
 PERFORM 1 FROM study_groups WHERE id=p_group AND class_id=p_class FOR UPDATE;
 PERFORM becomuna_auth.study_group_access(p_session,p_digest,p_class,p_group,true,false);
 SELECT ev.* INTO e FROM study_group_sessions s JOIN calendar_events ev ON ev.id=s.event_id
 WHERE s.id=p_occurrence AND s.group_id=p_group FOR UPDATE OF ev;
 IF e.id IS NULL THEN RAISE EXCEPTION 'session unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_event IS NULL OR p_action IS NULL OR p_action NOT IN ('reschedule','cancel','complete')
 OR btrim(coalesce(p_reason,''))='' OR char_length(p_reason)>1000
 OR (p_action='reschedule' AND (p_start IS NULL OR p_end IS NULL OR p_end<=p_start OR p_end-p_start>interval '24 hours'))
 OR (p_action<>'reschedule' AND (p_start IS NOT NULL OR p_end IS NOT NULL))
 THEN RAISE EXCEPTION 'invalid session change' USING ERRCODE='check_violation'; END IF;
 payload:=jsonb_build_object('actorId',actor_id,'classId',p_class,'groupId',p_group,
  'expectedHead',p_expected_head,'action',p_action,'startsAt',p_start AT TIME ZONE 'UTC',
  'endsAt',p_end AT TIME ZONE 'UTC','reason',btrim(p_reason));
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='study_group_session' AND prior.aggregate_id=p_occurrence
   AND prior.event_kind='study_group_session_'||p_action AND prior.payload=payload THEN RETURN p_occurrence; END IF;
  RAISE EXCEPTION 'session replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 SELECT id INTO head FROM domain_events WHERE aggregate_type='study_group_session' AND aggregate_id=p_occurrence
 ORDER BY occurred_at DESC,id DESC LIMIT 1;
 IF head IS DISTINCT FROM p_expected_head OR head IS NULL THEN
  RAISE EXCEPTION 'session revision conflict' USING ERRCODE='serialization_failure'; END IF;
 IF e.state<>'scheduled' THEN RAISE EXCEPTION 'session not scheduled' USING ERRCODE='check_violation'; END IF;
 IF p_action='reschedule' THEN
  IF e.starts_at<=now() OR p_start<=now() THEN RAISE EXCEPTION 'session has started' USING ERRCODE='check_violation'; END IF;
  UPDATE calendar_events SET starts_at=p_start,ends_at=p_end WHERE id=e.id;
 ELSIF p_action='cancel' THEN
  IF EXISTS(SELECT 1 FROM study_group_attendance WHERE session_id=p_occurrence)
  THEN RAISE EXCEPTION 'attendance already recorded' USING ERRCODE='check_violation'; END IF;
  UPDATE calendar_events SET state='cancelled' WHERE id=e.id;
 ELSE
  IF e.starts_at>now() THEN RAISE EXCEPTION 'session has not started' USING ERRCODE='check_violation'; END IF;
  UPDATE calendar_events SET state='completed' WHERE id=e.id;
 END IF;
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'study_group_session_'||p_action,'study_group_session',p_occurrence,clock_timestamp(),payload);
 RETURN p_occurrence;
END $$;

ALTER TABLE public.study_group_posts ADD COLUMN hidden_at timestamptz;
ALTER TABLE public.study_group_posts ADD COLUMN hidden_by uuid REFERENCES public.persons(id);
ALTER TABLE public.study_group_posts ADD COLUMN hidden_reason text;
ALTER TABLE public.study_group_posts ADD CONSTRAINT study_group_post_moderation_complete
 CHECK ((hidden_at IS NULL AND hidden_by IS NULL AND hidden_reason IS NULL)
 OR (hidden_at IS NOT NULL AND hidden_by IS NOT NULL AND hidden_reason IS NOT NULL));

CREATE FUNCTION becomuna_auth.list_study_group_posts(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(post_id uuid,author_name text,is_own boolean,body text,created_at timestamptz,hidden boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE staff boolean;
BEGIN
 staff:=becomuna_auth.study_group_access(p_session,p_digest,p_class,p_group,false,false);
 RETURN QUERY SELECT post.id,coalesce(profile.display_name,'Group participant'),post.author_id=becomuna_auth.actor(),
  post.body,post.created_at,post.hidden_at IS NOT NULL
 FROM study_group_posts post JOIN study_groups g ON g.id=post.group_id
 JOIN classes c ON c.id=g.class_id JOIN deployments d ON d.id=c.deployment_id
 LEFT JOIN person_operation_profiles profile ON profile.person_id=post.author_id AND profile.operation_id=d.operation_id
 WHERE post.group_id=p_group AND (staff OR post.hidden_at IS NULL)
  AND (p_after IS NULL OR post.id>p_after)
 ORDER BY post.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

CREATE FUNCTION becomuna_auth.create_study_group_post(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_post uuid,p_event uuid,p_body text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 existing study_group_posts%ROWTYPE; prior domain_events%ROWTYPE; clean_body text:=btrim(p_body);
BEGIN
 PERFORM 1 FROM study_groups WHERE id=p_group AND class_id=p_class FOR UPDATE;
 PERFORM becomuna_auth.study_group_access(p_session,p_digest,p_class,p_group,false,true);
 IF p_post IS NULL OR p_event IS NULL OR clean_body IS NULL OR char_length(clean_body) NOT BETWEEN 1 AND 4000
 THEN RAISE EXCEPTION 'invalid study group post' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO existing FROM study_group_posts WHERE id=p_post;
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL OR existing.id IS NOT NULL THEN
  IF existing.group_id=p_group AND existing.author_id=actor_id AND existing.body=clean_body
   AND prior.aggregate_type='study_group_post' AND prior.aggregate_id=p_post AND prior.event_kind='study_group_post_created'
  THEN RETURN p_post; END IF;
  RAISE EXCEPTION 'post replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO study_group_posts(id,group_id,author_id,body) VALUES(p_post,p_group,actor_id,clean_body);
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'study_group_post_created','study_group_post',p_post,clock_timestamp(),
 jsonb_build_object('actorId',actor_id,'classId',p_class,'groupId',p_group));
 RETURN p_post;
END $$;

CREATE FUNCTION becomuna_auth.hide_study_group_post(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_post uuid,p_event uuid,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 existing study_group_posts%ROWTYPE; prior domain_events%ROWTYPE; payload jsonb;
BEGIN
 PERFORM 1 FROM study_groups WHERE id=p_group AND class_id=p_class FOR UPDATE;
 PERFORM becomuna_auth.study_group_access(p_session,p_digest,p_class,p_group,true,false);
 SELECT * INTO existing FROM study_group_posts WHERE id=p_post AND group_id=p_group FOR UPDATE;
 IF existing.id IS NULL THEN RAISE EXCEPTION 'post unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_event IS NULL OR btrim(coalesce(p_reason,''))='' OR char_length(p_reason)>1000
 THEN RAISE EXCEPTION 'moderation reason required' USING ERRCODE='check_violation'; END IF;
 payload:=jsonb_build_object('actorId',actor_id,'classId',p_class,'groupId',p_group,'reason',btrim(p_reason));
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='study_group_post' AND prior.aggregate_id=p_post
   AND prior.event_kind='study_group_post_hidden' AND prior.payload=payload THEN RETURN p_post; END IF;
  RAISE EXCEPTION 'moderation replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF existing.hidden_at IS NOT NULL THEN RAISE EXCEPTION 'post already hidden' USING ERRCODE='check_violation'; END IF;
 UPDATE study_group_posts SET hidden_at=clock_timestamp(),hidden_by=actor_id,hidden_reason=btrim(p_reason) WHERE id=p_post;
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'study_group_post_hidden','study_group_post',p_post,clock_timestamp(),payload);
 RETURN p_post;
END $$;

ALTER TABLE public.study_group_attendance ADD COLUMN revision integer NOT NULL DEFAULT 1 CHECK(revision>=1);

CREATE FUNCTION becomuna_auth.record_study_group_attendance(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_occurrence uuid,p_member uuid,
 p_attendance uuid,p_event uuid,p_expected_revision integer,p_state text,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 e calendar_events%ROWTYPE; m study_group_members%ROWTYPE; a study_group_attendance%ROWTYPE;
 prior domain_events%ROWTYPE; payload jsonb;
BEGIN
 PERFORM 1 FROM study_groups WHERE id=p_group AND class_id=p_class FOR UPDATE;
 PERFORM becomuna_auth.study_group_access(p_session,p_digest,p_class,p_group,true,false);
 SELECT ev.* INTO e FROM study_group_sessions s JOIN calendar_events ev ON ev.id=s.event_id
 WHERE s.id=p_occurrence AND s.group_id=p_group FOR SHARE OF ev;
 SELECT * INTO m FROM study_group_members WHERE id=p_member AND group_id=p_group AND class_id=p_class FOR SHARE;
 IF e.id IS NULL OR m.id IS NULL THEN RAISE EXCEPTION 'attendance unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_attendance IS NULL OR p_event IS NULL OR p_expected_revision IS NULL OR p_expected_revision<0
 OR p_state IS NULL OR p_state NOT IN ('present','absent','excused')
 OR char_length(coalesce(p_reason,''))>1000 OR (p_expected_revision>0 AND btrim(coalesce(p_reason,''))='')
 THEN RAISE EXCEPTION 'invalid attendance command' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO a FROM study_group_attendance WHERE session_id=p_occurrence AND member_id=p_member FOR UPDATE;
 payload:=jsonb_build_object('actorId',actor_id,'classId',p_class,'groupId',p_group,'sessionId',p_occurrence,
  'memberId',p_member,'expectedRevision',p_expected_revision,'state',p_state,'reason',p_reason);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='study_group_attendance' AND prior.aggregate_id=p_attendance
   AND prior.event_kind='study_group_attendance_recorded' AND prior.payload=payload AND a.id=p_attendance
  THEN RETURN p_attendance; END IF;
  RAISE EXCEPTION 'attendance replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF coalesce(a.revision,0)<>p_expected_revision OR (a.id IS NOT NULL AND a.id<>p_attendance)
 THEN RAISE EXCEPTION 'attendance revision conflict' USING ERRCODE='serialization_failure'; END IF;
 IF e.state='cancelled' OR e.starts_at>now() THEN
  RAISE EXCEPTION 'session not eligible for observed attendance' USING ERRCODE='check_violation'; END IF;
 IF a.id IS NULL AND (m.state<>'active' OR NOT becomuna_auth.study_group_participation_allowed(p_group,m.class_enrollment_id)
 OR NOT EXISTS(SELECT 1 FROM class_enrollments ce WHERE ce.id=m.class_enrollment_id AND ce.starts_at<=e.starts_at
  AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)))
 THEN RAISE EXCEPTION 'membership not eligible for attendance' USING ERRCODE='insufficient_privilege'; END IF;
 IF a.id IS NULL THEN
  INSERT INTO study_group_attendance(id,session_id,member_id,recorded_by,state,group_id,revision)
  VALUES(p_attendance,p_occurrence,p_member,actor_id,p_state,p_group,1);
 ELSE
  UPDATE study_group_attendance SET state=p_state,recorded_by=actor_id,revision=a.revision+1 WHERE id=a.id;
 END IF;
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'study_group_attendance_recorded','study_group_attendance',p_attendance,clock_timestamp(),payload);
 RETURN p_attendance;
END $$;

CREATE FUNCTION becomuna_auth.list_study_group_attendance(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_occurrence uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(attendance_id uuid,session_id uuid,member_id uuid,state text,revision integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE staff boolean;
BEGIN
 staff:=becomuna_auth.study_group_access(p_session,p_digest,p_class,p_group,false,false);
 RETURN QUERY SELECT a.id,a.session_id,a.member_id,a.state,a.revision
 FROM study_group_attendance a JOIN study_group_members m ON m.id=a.member_id AND m.group_id=a.group_id
 JOIN class_enrollments ce ON ce.id=m.class_enrollment_id
 WHERE a.group_id=p_group AND a.session_id=p_occurrence AND (staff OR ce.person_id=becomuna_auth.actor())
  AND (p_after IS NULL OR a.id>p_after)
 ORDER BY a.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

REVOKE ALL ON FUNCTION
 becomuna_auth.list_study_group_sessions(uuid,text,uuid,uuid,integer,uuid),
 becomuna_auth.schedule_study_group_session(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,text,timestamptz,timestamptz),
 becomuna_auth.change_study_group_session(uuid,text,uuid,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz,text),
 becomuna_auth.list_study_group_posts(uuid,text,uuid,uuid,integer,uuid),
 becomuna_auth.create_study_group_post(uuid,text,uuid,uuid,uuid,uuid,text),
 becomuna_auth.hide_study_group_post(uuid,text,uuid,uuid,uuid,uuid,text),
 becomuna_auth.record_study_group_attendance(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,integer,text,text),
 becomuna_auth.list_study_group_attendance(uuid,text,uuid,uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
 becomuna_auth.list_study_group_sessions(uuid,text,uuid,uuid,integer,uuid),
 becomuna_auth.schedule_study_group_session(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,text,timestamptz,timestamptz),
 becomuna_auth.change_study_group_session(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz,text),
 becomuna_auth.list_study_group_posts(uuid,text,uuid,uuid,integer,uuid),
 becomuna_auth.create_study_group_post(uuid,text,uuid,uuid,uuid,uuid,text),
 becomuna_auth.hide_study_group_post(uuid,text,uuid,uuid,uuid,uuid,text),
 becomuna_auth.record_study_group_attendance(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,integer,text,text),
 becomuna_auth.list_study_group_attendance(uuid,text,uuid,uuid,uuid,integer,uuid) TO becomuna_app;
