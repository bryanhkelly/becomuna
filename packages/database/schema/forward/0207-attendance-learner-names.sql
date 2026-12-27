-- 0207: attendance records, absence notices and excuse requests carry the
-- learner's name.
--
-- Attendance staff saw a name only when the learner was in their organization
-- directory, so some records and requests had no name at all. The three lists
-- now return it as a last column. Who may read each row is unchanged. Callers
-- that name their columns are unaffected.

DROP FUNCTION becomuna_auth.list_attendance_excuse_requests(uuid,uuid,integer,uuid);
CREATE FUNCTION becomuna_auth.list_attendance_excuse_requests(
 p_subject uuid,p_operation uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(
 request_id uuid,attendance_id uuid,enrollment_id uuid,learner_id uuid,
 operation_id uuid,attendance_date date,request_actor_id uuid,request_reason text,
 review_id uuid,review_decision text,review_reason text,review_actor_id uuid,
 reviewable boolean,requested_at timestamptz,reviewed_at timestamptz,learner_name text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT x.id,a.id,e.id,e.person_id,d.operation_id,a.attendance_date,
   x.actor_id,x.reason,r.id,coalesce(r.decision,'pending'),r.reason,r.actor_id,
   a.is_current AND a.state='absent' AND r.id IS NULL,x.created_at,r.created_at,
   concat_ws(' ',learner.given_name,learner.family_name)
 FROM attendance_excuses x
 JOIN daily_attendance a ON a.id=x.attendance_id
 JOIN enrollments e ON e.id=a.enrollment_id
 JOIN deployments d ON d.id=e.deployment_id
 JOIN persons learner ON learner.id=e.person_id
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

DROP FUNCTION becomuna_auth.list_attendance_absence_notices(uuid,uuid,integer,uuid);
CREATE FUNCTION becomuna_auth.list_attendance_absence_notices(
 p_subject uuid,p_operation uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(notice_id uuid,enrollment_id uuid,learner_id uuid,operation_id uuid,program_name text,
 attendance_date date,reported_by uuid,reason text,state text,resolved_by uuid,resolved_at timestamptz,created_at timestamptz,learner_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT n.id,e.id,e.person_id,d.operation_id,d.name,n.attendance_date,n.reported_by,n.reason,n.state,n.resolved_by,n.resolved_at,n.created_at,
  concat_ws(' ',learner.given_name,learner.family_name)
 FROM attendance_absence_notices n JOIN enrollments e ON e.id=n.enrollment_id JOIN deployments d ON d.id=e.deployment_id
 JOIN persons learner ON learner.id=e.person_id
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

DROP FUNCTION becomuna_auth.my_daily_attendance(uuid,integer,uuid);
CREATE FUNCTION becomuna_auth.my_daily_attendance(
  p_operation uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL::uuid
) RETURNS TABLE(
  attendance_id uuid,
  enrollment_id uuid,
  learner_id uuid,
  attendance_date date,
  state text,
  recorded_by uuid,
  is_current boolean,
  supersedes_id uuid,
  learner_name text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id, a.enrollment_id, e.person_id, a.attendance_date, a.state,
    a.recorded_by, a.is_current, a.supersedes_id,
    concat_ws(' ', learner.given_name, learner.family_name)
  FROM daily_attendance a
  JOIN enrollments e ON e.id = a.enrollment_id
  JOIN deployments d ON d.id = e.deployment_id
  JOIN persons learner ON learner.id = e.person_id
  WHERE d.operation_id = p_operation
    AND becomuna_auth.require_workspace_operation(p_operation) = p_operation
    AND (
      e.person_id = becomuna_auth.actor()
      OR becomuna_auth.has_role_permission(
        p_operation, d.id, NULL, 'read_attendance'
      )
      OR becomuna_auth.effective_grant(
        e.person_id, p_operation, d.id, NULL, 'read_attendance'
      )
      OR EXISTS (
        SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id = becomuna_auth.actor()
          AND ga.dependent_id = e.person_id
          AND ga.valid_from <= now()
          AND (ga.valid_to IS NULL OR ga.valid_to > now())
          AND ga.revoked_at IS NULL
          AND ga.scope @> '{"attendance":true}'::jsonb
      )
    )
    AND (p_after IS NULL OR a.id > p_after)
  ORDER BY a.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;

REVOKE ALL ON FUNCTION becomuna_auth.my_daily_attendance(uuid,integer,uuid),
 becomuna_auth.list_attendance_excuse_requests(uuid,uuid,integer,uuid),
 becomuna_auth.list_attendance_absence_notices(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_daily_attendance(uuid,integer,uuid),
 becomuna_auth.list_attendance_excuse_requests(uuid,uuid,integer,uuid),
 becomuna_auth.list_attendance_absence_notices(uuid,uuid,integer,uuid) TO becomuna_app;
