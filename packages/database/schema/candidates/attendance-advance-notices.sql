-- Unallocated model addition: a prospective notice has no attendance decision FK
-- because the official determination may not exist yet. It never creates one.
CREATE TABLE attendance_absence_notices (
 id uuid PRIMARY KEY,
 created_at timestamptz NOT NULL DEFAULT now(),
 enrollment_id uuid NOT NULL REFERENCES enrollments(id),
 attendance_date date NOT NULL,
 reported_by uuid NOT NULL REFERENCES persons(id),
 reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 2000),
 state text NOT NULL DEFAULT 'submitted' CHECK (state IN ('submitted','acknowledged','withdrawn')),
 resolution_id uuid UNIQUE,
 resolved_by uuid REFERENCES persons(id),
 resolved_at timestamptz,
 CONSTRAINT attendance_notice_resolution CHECK (
   (state='submitted' AND num_nonnulls(resolution_id,resolved_by,resolved_at)=0)
   OR (state IN ('acknowledged','withdrawn') AND num_nonnulls(resolution_id,resolved_by,resolved_at)=3)
 )
);
CREATE UNIQUE INDEX attendance_notice_one_open_day ON attendance_absence_notices(enrollment_id,attendance_date)
 WHERE state IN ('submitted','acknowledged');
CREATE INDEX attendance_notice_enrollment_date ON attendance_absence_notices(enrollment_id,attendance_date);
ALTER TABLE attendance_absence_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON attendance_absence_notices FROM PUBLIC,becomuna_app;

-- Internal schedule projection: actual noncanceled native occurrences, in the
-- unique physical site timezone when available; remote sessions use calendar time.
-- Ambiguous physical/multisite delivery does not guess a learner's location.
CREATE FUNCTION becomuna_auth.attendance_notice_schedule(p_subject uuid,p_from date,p_to date)
RETURNS TABLE(enrollment_id uuid,operation_id uuid,operation_name text,program_name text,
 attendance_date date,occurrence_ids uuid[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 WITH locations AS (
   SELECT rr.event_id,count(DISTINCT s.id) AS site_count,min(s.timezone) AS timezone
   FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
   JOIN sites s ON s.id=sp.site_id
   WHERE rr.state IN ('confirmed','released') AND s.kind='physical' AND sp.kind<>'virtual'
   GROUP BY rr.event_id
 ), days AS (
   SELECT e.id AS en,d.operation_id AS op,o.name AS operation_name,d.name AS program_name,
     (ev.starts_at AT TIME ZONE CASE WHEN loc.site_count=1 THEN loc.timezone ELSE cal.timezone END)::date AS day,
     cs.id AS occurrence
   FROM enrollments e JOIN deployments d ON d.id=e.deployment_id JOIN operations o ON o.id=d.operation_id
   JOIN class_enrollments ce ON ce.enrollment_id=e.id AND ce.person_id=e.person_id
   JOIN classes c ON c.id=ce.class_id AND c.deployment_id=d.id
   JOIN class_sessions cs ON cs.class_id=c.id
   JOIN calendar_events ev ON ev.id=cs.event_id
   JOIN calendars cal ON cal.id=ev.calendar_id AND cal.operation_id=d.operation_id
   LEFT JOIN locations loc ON loc.event_id=ev.id
   WHERE e.person_id=p_subject AND e.state='active' AND ce.state='active'
     AND c.state='active' AND cs.state='scheduled' AND ev.state='scheduled'
     AND ev.kind='instruction'
     AND e.starts_at<ev.ends_at AND (e.ends_at IS NULL OR e.ends_at>ev.starts_at)
     AND ce.starts_at<ev.ends_at AND (ce.ends_at IS NULL OR ce.ends_at>ev.starts_at)
     AND ev.ends_at>now()
     AND (cs.delivery_mode='online_live' OR (cs.delivery_mode IN ('onsite','facilitated') AND loc.site_count=1))
 )
 SELECT en,op,operation_name,program_name,day,array_agg(DISTINCT occurrence ORDER BY occurrence)
 FROM days WHERE day BETWEEN p_from AND p_to
 GROUP BY en,op,operation_name,program_name,day
$$;
REVOKE ALL ON FUNCTION becomuna_auth.attendance_notice_schedule(uuid,date,date) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.personal_attendance_notice_days(p_subject uuid,p_from date,p_to date)
RETURNS TABLE(enrollment_id uuid,operation_id uuid,operation_name text,program_name text,
 attendance_date date,occurrence_ids uuid[])
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF p_from IS NULL OR p_to IS NULL OR p_to<p_from OR p_to-p_from>30
 THEN RAISE EXCEPTION 'select a date range of at most 31 days' USING ERRCODE='check_violation'; END IF;
 IF p_subject IS NULL OR NOT (p_subject=becomuna_auth.actor() OR EXISTS(
  SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=becomuna_auth.actor()
   AND ga.dependent_id=p_subject AND ga.revoked_at IS NULL AND ga.valid_from<=now()
   AND (ga.valid_to IS NULL OR ga.valid_to>now()) AND ga.scope @> '{"attendance":true}'::jsonb
 )) THEN RAISE EXCEPTION 'attendance notice subject not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN QUERY SELECT s.* FROM becomuna_auth.attendance_notice_schedule(p_subject,p_from,p_to) s
 ORDER BY s.attendance_date,s.enrollment_id;
END $$;

CREATE FUNCTION becomuna_auth.submit_attendance_absence_notice(
 p_session uuid,p_digest text,p_notice uuid,p_enrollment uuid,p_date date,p_reason text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
 v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 e enrollments%ROWTYPE; prior attendance_absence_notices%ROWTYPE;
BEGIN
 IF p_notice IS NULL OR p_date IS NULL OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 2000
 THEN RAISE EXCEPTION 'invalid absence notice' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO e FROM enrollments WHERE id=p_enrollment;
 IF e.id IS NULL OR NOT (e.person_id=v_actor OR EXISTS(
  SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=v_actor AND ga.dependent_id=e.person_id
   AND ga.revoked_at IS NULL AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now())
   AND ga.scope @> '{"attendance":true}'::jsonb
 )) THEN RAISE EXCEPTION 'absence notice not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('absence-notice-id:'||p_notice::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('attendance-day:'||p_enrollment::text||':'||p_date::text,0));
 SELECT * INTO prior FROM attendance_absence_notices WHERE id=p_notice;
 IF FOUND THEN
  IF prior.reported_by<>v_actor OR prior.enrollment_id<>p_enrollment OR prior.attendance_date<>p_date OR prior.reason<>btrim(p_reason)
  THEN RAISE EXCEPTION 'absence notice replay conflict' USING ERRCODE='unique_violation'; END IF;
  RETURN prior.id;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.attendance_notice_schedule(e.person_id,p_date,p_date) s WHERE s.enrollment_id=e.id)
 OR EXISTS(SELECT 1 FROM daily_attendance a WHERE a.enrollment_id=e.id AND a.attendance_date=p_date AND a.is_current)
 THEN RAISE EXCEPTION 'advance notice requires an upcoming scheduled day without an official decision' USING ERRCODE='check_violation'; END IF;
 INSERT INTO attendance_absence_notices(id,enrollment_id,attendance_date,reported_by,reason)
 VALUES(p_notice,p_enrollment,p_date,v_actor,btrim(p_reason));
 INSERT INTO audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(md5('absence-notice:'||p_notice::text)::uuid,v_actor,'attendance.notice.submitted','attendance_absence_notice',p_notice,clock_timestamp(),
 jsonb_build_object('enrollmentId',p_enrollment,'date',p_date),p_session);
 RETURN p_notice;
END $$;

CREATE FUNCTION becomuna_auth.resolve_attendance_absence_notice(
 p_session uuid,p_digest text,p_notice uuid,p_resolution uuid,p_state text,p_operation uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
 v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 n attendance_absence_notices%ROWTYPE; e enrollments%ROWTYPE; d deployments%ROWTYPE;
BEGIN
 IF p_resolution IS NULL OR p_state IS NULL OR p_state NOT IN ('acknowledged','withdrawn')
 THEN RAISE EXCEPTION 'invalid notice transition' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO n FROM attendance_absence_notices WHERE id=p_notice FOR UPDATE;
 SELECT * INTO e FROM enrollments WHERE id=n.enrollment_id;
 SELECT * INTO d FROM deployments WHERE id=e.deployment_id;
 IF n.id IS NULL THEN RAISE EXCEPTION 'notice unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_state='acknowledged' THEN
  IF p_operation IS DISTINCT FROM d.operation_id THEN RAISE EXCEPTION 'notice outside operation' USING ERRCODE='insufficient_privilege'; END IF;
  PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,NULL,'write_attendance');
 ELSE
  IF n.reported_by<>v_actor OR NOT (e.person_id=v_actor OR EXISTS(
   SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=v_actor AND ga.dependent_id=e.person_id
   AND ga.revoked_at IS NULL AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now())
   AND ga.scope @> '{"attendance":true}'::jsonb))
  THEN RAISE EXCEPTION 'notice withdrawal not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 END IF;
 IF n.resolution_id=p_resolution AND n.resolved_by=v_actor AND n.state=p_state THEN RETURN p_resolution; END IF;
 IF n.state<>'submitted' THEN RAISE EXCEPTION 'notice already resolved' USING ERRCODE='check_violation'; END IF;
 UPDATE attendance_absence_notices SET state=p_state,resolution_id=p_resolution,resolved_by=v_actor,resolved_at=clock_timestamp() WHERE id=n.id;
 INSERT INTO audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(md5('absence-notice-resolution:'||p_resolution::text)::uuid,v_actor,'attendance.notice.'||p_state,
 'attendance_absence_notice',n.id,clock_timestamp(),jsonb_build_object('resolutionId',p_resolution),p_session);
 IF p_state='acknowledged' THEN
  INSERT INTO notifications(id,person_id,kind,payload,state)
  VALUES(md5('absence-notice-notification:'||p_resolution::text)::uuid,n.reported_by,'workflow',
   jsonb_build_object('event','attendance.notice.acknowledged','noticeId',n.id),'unread');
 END IF;
 RETURN p_resolution;
END $$;

CREATE FUNCTION becomuna_auth.list_attendance_absence_notices(
 p_subject uuid,p_operation uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(notice_id uuid,enrollment_id uuid,learner_id uuid,operation_id uuid,program_name text,
 attendance_date date,reported_by uuid,reason text,state text,resolved_by uuid,resolved_at timestamptz,created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT n.id,e.id,e.person_id,d.operation_id,d.name,n.attendance_date,n.reported_by,n.reason,n.state,n.resolved_by,n.resolved_at,n.created_at
 FROM attendance_absence_notices n JOIN enrollments e ON e.id=n.enrollment_id JOIN deployments d ON d.id=e.deployment_id
 WHERE (p_operation IS NULL OR d.operation_id=p_operation) AND (p_after IS NULL OR n.id>p_after)
 AND ((p_subject IS NOT NULL AND e.person_id=p_subject AND
  (e.person_id=becomuna_auth.actor() OR (n.reported_by=becomuna_auth.actor() AND EXISTS(
   SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=becomuna_auth.actor() AND ga.dependent_id=p_subject
   AND ga.revoked_at IS NULL AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now())
   AND ga.scope @> '{"attendance":true}'::jsonb))))
 OR (p_subject IS NULL AND p_operation IS NOT NULL
  AND becomuna_auth.require_workspace_operation(p_operation)=p_operation
  AND becomuna_auth.has_role_permission(p_operation,d.id,NULL,'write_attendance')))
 ORDER BY n.id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.personal_attendance_notice_days(uuid,date,date),
 becomuna_auth.submit_attendance_absence_notice(uuid,text,uuid,uuid,date,text),
 becomuna_auth.resolve_attendance_absence_notice(uuid,text,uuid,uuid,text,uuid),
 becomuna_auth.list_attendance_absence_notices(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.personal_attendance_notice_days(uuid,date,date),
 becomuna_auth.submit_attendance_absence_notice(uuid,text,uuid,uuid,date,text),
 becomuna_auth.resolve_attendance_absence_notice(uuid,text,uuid,uuid,text,uuid),
 becomuna_auth.list_attendance_absence_notices(uuid,uuid,integer,uuid) TO becomuna_app;
