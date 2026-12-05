-- Unallocated attendance workflow extension. Reuses attendance_excuses,
-- daily_attendance, domain_events and audit_events. No alternate decision ledger.
-- A pending request and its single review are immutable separate rows, linked
-- by the original absent revision. A subsequent independent attendance correction
-- invalidates a pending request; it cannot silently excuse a different revision.
CREATE FUNCTION becomuna_auth.submit_attendance_excuse(
 p_session uuid,p_digest text,p_request uuid,p_attendance uuid,p_reason text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
 v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 a daily_attendance%ROWTYPE; e enrollments%ROWTYPE; prior attendance_excuses%ROWTYPE;
BEGIN
 IF p_request IS NULL OR p_attendance IS NULL OR p_reason IS NULL
    OR length(btrim(p_reason)) NOT BETWEEN 1 AND 2000
 THEN RAISE EXCEPTION 'invalid excuse request' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO a FROM daily_attendance WHERE id=p_attendance;
 SELECT * INTO e FROM enrollments WHERE id=a.enrollment_id;
 IF e.id IS NULL OR NOT (e.person_id=v_actor OR EXISTS(
   SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=v_actor
    AND ga.dependent_id=e.person_id AND ga.revoked_at IS NULL
    AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now())
    AND ga.scope @> '{"attendance":true}'::jsonb
 )) THEN RAISE EXCEPTION 'excuse subject not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('attendance-excuse-id:'||p_request::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('attendance-excuse:'||a.id::text,0));
 SELECT * INTO prior FROM attendance_excuses WHERE id=p_request;
 IF FOUND THEN
   IF prior.attendance_id<>p_attendance OR prior.actor_id<>v_actor
      OR prior.reason<>btrim(p_reason) OR prior.decision<>'pending'
   THEN RAISE EXCEPTION 'excuse replay conflict' USING ERRCODE='unique_violation'; END IF;
   RETURN prior.id;
 END IF;
 -- The request never creates an absence for an unmarked day.
 SELECT * INTO a FROM daily_attendance WHERE id=p_attendance FOR UPDATE;
 IF NOT a.is_current OR a.state<>'absent' OR EXISTS(
   SELECT 1 FROM attendance_excuses x WHERE x.attendance_id=a.id
 ) THEN RAISE EXCEPTION 'attendance excuse unavailable' USING ERRCODE='check_violation'; END IF;
 INSERT INTO attendance_excuses(id,attendance_id,actor_id,reason,decision)
 VALUES(p_request,a.id,v_actor,btrim(p_reason),'pending');
 INSERT INTO audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(md5('excuse-submitted:'||p_request::text)::uuid,v_actor,'attendance.excuse.submitted',
   'attendance_excuse',p_request,clock_timestamp(),jsonb_build_object('attendanceId',a.id),p_session);
 RETURN p_request;
END $$;

CREATE FUNCTION becomuna_auth.review_attendance_excuse(
 p_session uuid,p_digest text,p_request uuid,p_review uuid,p_operation uuid,
 p_decision text,p_reason text,p_correction uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
 request_row attendance_excuses%ROWTYPE; review_row attendance_excuses%ROWTYPE;
 a daily_attendance%ROWTYPE; e enrollments%ROWTYPE; d deployments%ROWTYPE;
 v_actor uuid;
BEGIN
 IF p_request IS NULL OR p_review IS NULL OR p_review=p_request
   OR p_decision IS NULL OR p_decision NOT IN ('approved','denied')
   OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 2000
   OR ((p_decision='approved') IS DISTINCT FROM (p_correction IS NOT NULL))
 THEN RAISE EXCEPTION 'invalid excuse review' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO request_row FROM attendance_excuses WHERE id=p_request AND decision='pending';
 SELECT * INTO a FROM daily_attendance WHERE id=request_row.attendance_id;
 SELECT * INTO e FROM enrollments WHERE id=a.enrollment_id;
 SELECT * INTO d FROM deployments WHERE id=e.deployment_id;
 v_actor:=becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,NULL,'write_attendance');
 IF request_row.id IS NULL OR request_row.actor_id=v_actor OR d.operation_id IS DISTINCT FROM p_operation THEN
   RAISE EXCEPTION 'excuse review not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('attendance-excuse-id:'||p_review::text,0));
 PERFORM pg_advisory_xact_lock(hashtextextended('attendance-excuse:'||a.id::text,0));
 SELECT * INTO review_row FROM attendance_excuses WHERE id=p_review;
 IF FOUND THEN
   IF review_row.attendance_id<>a.id OR review_row.actor_id<>v_actor
      OR review_row.decision<>p_decision OR review_row.reason<>btrim(p_reason)
      OR (p_decision='approved' AND NOT EXISTS(
        SELECT 1 FROM daily_attendance c WHERE c.id=p_correction AND c.supersedes_id=a.id
         AND c.recorded_by=v_actor AND c.state='excused'))
   THEN RAISE EXCEPTION 'excuse review replay conflict' USING ERRCODE='unique_violation'; END IF;
   RETURN review_row.id;
 END IF;
 IF p_correction IS NOT NULL THEN
   PERFORM pg_advisory_xact_lock(hashtextextended('attendance-id:'||p_correction::text,0));
 END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('attendance-day:'||a.enrollment_id::text||':'||a.attendance_date::text,0));
 SELECT * INTO a FROM daily_attendance WHERE id=request_row.attendance_id FOR UPDATE;
 IF NOT a.is_current OR a.state<>'absent' OR EXISTS(
   SELECT 1 FROM attendance_excuses x WHERE x.attendance_id=a.id AND x.decision IN ('approved','denied')
 ) THEN RAISE EXCEPTION 'excuse request no longer reviewable' USING ERRCODE='check_violation'; END IF;
 IF p_decision='approved' THEN
   PERFORM becomuna_auth.record_daily_attendance_decision(
     p_session,p_digest,p_correction,a.enrollment_id,a.attendance_date,'excused',a.id,ARRAY[]::uuid[]);
 END IF;
 INSERT INTO attendance_excuses(id,attendance_id,actor_id,reason,decision)
 VALUES(p_review,a.id,v_actor,btrim(p_reason),p_decision);
 INSERT INTO audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(md5('excuse-reviewed:'||p_review::text)::uuid,v_actor,'attendance.excuse.reviewed',
   'attendance_excuse',p_request,clock_timestamp(),
   jsonb_build_object('reviewId',p_review,'decision',p_decision,'correctionId',p_correction),p_session);
 -- The notification contains no reason or sensitive narrative.
 INSERT INTO notifications(id,person_id,kind,payload,state)
 VALUES(md5('excuse-notification:'||p_review::text)::uuid,request_row.actor_id,'workflow',
   jsonb_build_object('event','attendance.excuse.reviewed','requestId',p_request,'decision',p_decision),'unread');
 RETURN p_review;
END $$;

CREATE FUNCTION becomuna_auth.list_attendance_excuse_requests(
 p_subject uuid,p_operation uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(
 request_id uuid,attendance_id uuid,enrollment_id uuid,learner_id uuid,
 operation_id uuid,attendance_date date,request_actor_id uuid,request_reason text,
 review_id uuid,review_decision text,review_reason text,review_actor_id uuid,
 reviewable boolean,requested_at timestamptz,reviewed_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT x.id,a.id,e.id,e.person_id,d.operation_id,a.attendance_date,
   x.actor_id,x.reason,r.id,coalesce(r.decision,'pending'),r.reason,r.actor_id,
   a.is_current AND a.state='absent' AND r.id IS NULL,x.created_at,r.created_at
 FROM attendance_excuses x
 JOIN daily_attendance a ON a.id=x.attendance_id
 JOIN enrollments e ON e.id=a.enrollment_id
 JOIN deployments d ON d.id=e.deployment_id
 LEFT JOIN LATERAL (
   SELECT z.id,z.decision,z.reason,z.actor_id,z.created_at FROM attendance_excuses z
   WHERE z.attendance_id=a.id AND z.decision IN ('approved','denied')
   ORDER BY z.created_at DESC,z.id DESC LIMIT 1
 ) r ON true
 WHERE x.decision='pending' AND (p_after IS NULL OR x.id>p_after)
   AND (p_operation IS NULL OR d.operation_id=p_operation)
   AND (
     (p_subject IS NOT NULL AND e.person_id=p_subject AND (
       e.person_id=becomuna_auth.actor() OR (
         x.actor_id=becomuna_auth.actor() AND EXISTS(
           SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=becomuna_auth.actor()
             AND ga.dependent_id=p_subject AND ga.revoked_at IS NULL AND ga.valid_from<=now()
             AND (ga.valid_to IS NULL OR ga.valid_to>now()) AND ga.scope @> '{"attendance":true}'::jsonb
         )
       )
     ))
     OR (p_subject IS NULL AND p_operation IS NOT NULL
       AND becomuna_auth.require_workspace_operation(p_operation)=p_operation
       AND becomuna_auth.has_role_permission(p_operation,d.id,NULL,'write_attendance'))
   )
 ORDER BY x.id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.submit_attendance_excuse(uuid,text,uuid,uuid,text),
 becomuna_auth.review_attendance_excuse(uuid,text,uuid,uuid,uuid,text,text,uuid),
 becomuna_auth.list_attendance_excuse_requests(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_attendance_excuse(uuid,text,uuid,uuid,text),
 becomuna_auth.review_attendance_excuse(uuid,text,uuid,uuid,uuid,text,text,uuid),
 becomuna_auth.list_attendance_excuse_requests(uuid,uuid,integer,uuid) TO becomuna_app;
