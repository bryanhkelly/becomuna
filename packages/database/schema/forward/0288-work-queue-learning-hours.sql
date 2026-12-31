-- 0288-work-queue-learning-hours: a leader's work queue without a lookup for
-- every session. The queue lists the ended sessions whose learning hours wait
-- to be confirmed. It worked out the site, the hours and the permission one
-- session at a time, for every session of the organization. The two functions
-- below do the same for all of them together, by the same rules, and the queue
-- uses them. Two small indexes find corrected attendance and current hours.
-- staff_work_rows keeps its signature and its results. No rows change.

CREATE INDEX IF NOT EXISTS session_attendance_corrected
  ON public.session_attendance (participant_id) WHERE NOT is_current;
CREATE INDEX IF NOT EXISTS verified_learning_time_current_attendance
  ON public.verified_learning_time (attendance_id) WHERE is_current;

-- The ended sessions whose learning hours the signed-in person may confirm, and
-- the site each one counts for, by the rules of session_learning_site and
-- may_confirm_learning_hours. The rule is asked once for each operation and
-- site, not once for each session. No operations means every operation.
CREATE OR REPLACE FUNCTION becomuna_auth.confirmable_learning_sessions(p_operations uuid[])
RETURNS TABLE(session_id uuid, class_id uuid, operation_id uuid, site_id uuid, starts_at timestamptz, ends_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp SET plan_cache_mode=force_custom_plan AS $$
#variable_conflict use_column
BEGIN
  IF becomuna_auth.actor() IS NULL THEN RETURN; END IF;
  RETURN QUERY
  WITH ended AS MATERIALIZED (
    SELECT cs.id,cs.class_id,cs.event_id,cs.delivery_mode,c.deployment_id,d.operation_id,ev.starts_at,ev.ends_at
    FROM class_sessions cs JOIN classes c ON c.id=cs.class_id JOIN deployments d ON d.id=c.deployment_id
    JOIN calendar_events ev ON ev.id=cs.event_id
    WHERE (p_operations IS NULL OR d.operation_id=ANY(p_operations)) AND cs.state IN ('in_progress','completed')
      AND (cs.state='completed' OR ev.ends_at<=now())
  ), rooms AS (
    SELECT e.id,count(DISTINCT s.site_id) AS places,min(s.site_id::text)::uuid AS site_id
    FROM ended e JOIN resource_reservations rr ON rr.event_id=e.event_id AND rr.state IN ('confirmed','released')
    JOIN spaces s ON s.id=rr.space_id AND s.kind<>'virtual'
    GROUP BY e.id
  ), planned AS (
    SELECT ds.deployment_id,min(ds.site_id::text)::uuid AS site_id
    FROM deployment_sites ds JOIN sites s ON s.id=ds.site_id AND s.kind='physical'
    GROUP BY ds.deployment_id HAVING count(*)=1
  ), placed AS MATERIALIZED (
    SELECT e.*,CASE WHEN r.places=1 THEN r.site_id
      WHEN r.places IS NULL AND e.delivery_mode<>'online_live' THEN p.site_id END AS site_id
    FROM ended e LEFT JOIN rooms r ON r.id=e.id LEFT JOIN planned p ON p.deployment_id=e.deployment_id
  ), allowed AS MATERIALIZED (
    SELECT pair.operation_id,pair.site_id
    FROM (SELECT DISTINCT p.operation_id,p.site_id FROM placed p OFFSET 0) pair
    WHERE becomuna_auth.may_confirm_learning_hours(pair.operation_id,pair.site_id)
  )
  SELECT p.id,p.class_id,p.operation_id,p.site_id,p.starts_at,p.ends_at
  FROM placed p JOIN allowed a ON a.operation_id=p.operation_id AND a.site_id IS NOT DISTINCT FROM p.site_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.confirmable_learning_sessions(uuid[]) FROM PUBLIC;

-- What session_learning_time adds up to for many sessions at once: who attended,
-- who waits for a decision, the minutes decided and how many were decided. For
-- other functions only: it does not ask who is reading, so nobody may call it.
CREATE OR REPLACE FUNCTION becomuna_auth.learning_time_counts(p_sessions uuid[])
RETURNS TABLE(session_id uuid, attended integer, waiting integer, minutes integer, decided bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp SET plan_cache_mode=force_custom_plan AS $$
#variable_conflict use_column
BEGIN
  RETURN QUERY
  WITH marked AS NOT MATERIALIZED (
    SELECT sp.session_id,sp.id AS participant_id,ce.enrollment_id,a.id AS attendance_id,
      a.state IN ('present','late','partial') AND a.recorded_by<>ce.person_id AS attended
    FROM unnest(p_sessions) chosen(id) JOIN session_participants sp ON sp.session_id=chosen.id
    JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
    JOIN session_attendance a ON a.participant_id=sp.id AND a.is_current
  ), decisions AS (
    -- What was decided about the mark that stands now, if anything was.
    SELECT m.*,v.id,v.attendance_id AS decided_on,v.decision,v.minutes,v.verified_at
    FROM marked m LEFT JOIN verified_learning_time v ON v.attendance_id=m.attendance_id AND v.enrollment_id=m.enrollment_id AND v.is_current
    UNION ALL
    -- And about a mark that was corrected since.
    SELECT m.*,v.id,v.attendance_id,v.decision,v.minutes,v.verified_at
    FROM session_attendance prior JOIN marked m ON m.participant_id=prior.participant_id
    JOIN verified_learning_time v ON v.attendance_id=prior.id AND v.enrollment_id=m.enrollment_id AND v.is_current
    WHERE NOT prior.is_current
  ), latest AS (
    SELECT DISTINCT ON (d.session_id,d.participant_id) d.*
    FROM decisions d ORDER BY d.session_id,d.participant_id,d.verified_at DESC NULLS LAST,d.id
  )
  SELECT l.session_id,(count(*) FILTER (WHERE l.attended))::integer,
    (count(*) FILTER (WHERE CASE WHEN l.attended THEN l.decided_on IS DISTINCT FROM l.attendance_id
      ELSE coalesce(l.decision='verified',false) END))::integer,
    coalesce(sum(l.minutes),0)::integer,count(l.id)
  FROM latest l GROUP BY l.session_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.learning_time_counts(uuid[]) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.staff_work_rows(p_session uuid, p_digest text, p_operation uuid, p_site_only boolean, p_today date, p_day_start timestamp with time zone, p_day_end timestamp with time zone)
 RETURNS TABLE(item_key text, kind text, role text, record_id uuid, title text, context text, person_id uuid, state text, amount integer, total integer, due_at timestamp with time zone, due_on date, since timestamp with time zone, operation_id uuid, class_id uuid, deployment_id uuid, site_id uuid, launch_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  v_actor uuid := becomuna_auth.actor();
  v_organization uuid := nullif(current_setting('becomuna.workspace_organization_id',true),'')::uuid;
  v_operations uuid[]; v_roles text[]; v_permissions text[]; v_sites jsonb;
  v_leads boolean; v_registrar boolean; v_instructs boolean;
BEGIN
  IF v_organization IS NULL THEN
    SELECT o.operator_id INTO v_organization FROM operations o WHERE o.id=p_operation;
  END IF;
  IF v_organization IS NULL THEN RETURN; END IF;
  SELECT coalesce(array_agg(o.id),'{}') INTO v_operations FROM operations o
  WHERE o.operator_id=v_organization AND o.status='active' AND CASE
    WHEN p_operation IS NOT NULL THEN o.id=p_operation
    ELSE coalesce(current_setting('becomuna.workspace_organization_wide',true),'')='true'
      OR o.id::text=ANY(string_to_array(coalesce(current_setting('becomuna.workspace_operation_ids',true),''),',')) END;
  SELECT coalesce(array_agg(DISTINCT w.role_code),'{}'),coalesce(array_agg(DISTINCT w.permission_code),'{}')
    INTO v_roles,v_permissions
  FROM becomuna_auth.actor_workspaces() w
  WHERE w.organization_id=v_organization AND (w.operation_id IS NULL OR w.operation_id=ANY(v_operations));
  -- The pages these items open are offered by the same roles; the permission
  -- of each record is checked below as well.
  v_instructs := EXISTS (SELECT 1 FROM unnest(v_roles) r(code)
    WHERE r.code ~* '(teacher|instructor|educator|facilitator|scorer|assessor|supervisor)');
  v_leads := 'manage_organization'=ANY(v_permissions);
  v_registrar := EXISTS (SELECT 1 FROM unnest(v_roles) r(code) WHERE r.code ~* 'registrar')
    OR (NOT v_leads AND v_permissions && ARRAY['write_academic_record','issue_academic_record','write_enrollment']);

  IF v_instructs THEN
    -- Work to grade and grades to release, by the rule of the class's grader.
    -- A grade belongs to the assignment, so work sent after it was returned,
    -- or after the last released grade, is new.
    RETURN QUERY
    WITH mine AS MATERIALIZED (
      SELECT c.id,c.title,d.operation_id FROM classes c JOIN deployments d ON d.id=c.deployment_id
      WHERE d.operation_id=ANY(v_operations) AND becomuna_auth.is_class_grader(c.id)
        AND EXISTS (SELECT 1 FROM class_staff_assignments ca WHERE ca.class_id=c.id AND ca.person_id=v_actor)
    ), sent AS (
      SELECT s.id,s.state,s.recipient_id,m.id AS class_id,m.title AS class_title,m.operation_id,a.title,
        ce.person_id,sr.id AS revision_id,sr.submitted_at,e.id AS evaluation_id
      FROM mine m JOIN class_enrollments ce ON ce.class_id=m.id
      JOIN assignment_recipients ar ON ar.class_enrollment_id=ce.id
      JOIN assignment_revisions r ON r.id=ar.assignment_revision_id
      JOIN assignments a ON a.id=r.assignment_id AND a.state<>'withdrawn'
      JOIN submissions s ON s.recipient_id=ar.id
      JOIN LATERAL (SELECT x.id,x.submitted_at FROM submission_revisions x
        WHERE x.submission_id=s.id ORDER BY x.revision DESC LIMIT 1) sr ON true
      LEFT JOIN gradebook_items i ON i.assignment_id=a.id AND i.class_id=m.id AND i.administration_key='none'
      LEFT JOIN evaluations e ON e.item_id=i.id AND e.class_enrollment_id=ce.id
    ), judged AS (
      SELECT s.*,CASE
        WHEN head.state='finalized' AND head.released_at IS NULL AND head.submission_revision_id=s.revision_id THEN 'release'
        WHEN s.state<>'submitted' THEN NULL
        WHEN head.id IS NULL THEN 'grade'
        WHEN head.released_at IS NOT NULL THEN CASE WHEN s.submitted_at>head.released_at THEN 'grade' END
        WHEN EXISTS (SELECT 1 FROM sent o WHERE o.evaluation_id=s.evaluation_id AND o.state='returned'
          AND o.submitted_at<s.submitted_at) THEN 'grade' END AS need
      FROM sent s LEFT JOIN LATERAL (SELECT v.id,v.state,v.released_at,v.submission_revision_id
        FROM evaluation_revisions v WHERE v.evaluation_id=s.evaluation_id ORDER BY v.revision DESC LIMIT 1) head ON true
    )
    SELECT j.need||':'||j.id,j.need,'teacher',j.id,j.title,j.class_title,j.person_id,NULL::text,NULL::integer,NULL::integer,
      NULL::timestamptz,NULL::date,j.submitted_at,j.operation_id,j.class_id,NULL::uuid,NULL::uuid,NULL::uuid
    FROM judged j WHERE j.need IS NOT NULL;

    -- Learners who asked for a grade to be looked at again, by class.
    RETURN QUERY
    SELECT 'grade-reviews:'||c.id,'grade-reviews','teacher',c.id,c.title,NULL::text,NULL::uuid,NULL::text,count(*)::integer,NULL::integer,
      NULL::timestamptz,NULL::date,min(q.created_at),d.operation_id,c.id,NULL::uuid,NULL::uuid,NULL::uuid
    FROM learner_requests q JOIN classes c ON c.id=q.class_id JOIN deployments d ON d.id=c.deployment_id
    WHERE q.kind='grade_review' AND q.state='open' AND q.requested_by<>v_actor AND d.operation_id=ANY(v_operations)
      AND becomuna_auth.may_answer_learner_request(q.kind,q.operation_id,q.class_id)
      AND NOT becomuna_auth.may_request_for_learner(q.kind,q.learner_id,q.operation_id)
    GROUP BY c.id,c.title,d.operation_id;

    -- Ended sessions whose attendance this person can still record.
    RETURN QUERY
    WITH ended AS MATERIALIZED (
      SELECT cs.id,cs.class_id,c.title AS class_title,ev.title,ev.ends_at,d.id AS deployment_id,d.operation_id
      FROM class_sessions cs JOIN calendar_events ev ON ev.id=cs.event_id
      JOIN classes c ON c.id=cs.class_id JOIN deployments d ON d.id=c.deployment_id
      WHERE d.operation_id=ANY(v_operations) AND cs.state IN ('in_progress','completed')
        AND ev.ends_at<=now() AND ev.ends_at>now()-interval '14 days'
        AND EXISTS (SELECT 1 FROM session_staff ss WHERE ss.session_id=cs.id AND ss.person_id=v_actor AND ss.role='facilitator')
    )
    SELECT 'session-attendance:'||s.id,'session-attendance','facilitator',s.id,s.title,s.class_title,NULL::uuid,NULL::text,n.missing,n.learners,
      s.ends_at,NULL::date,s.ends_at,s.operation_id,s.class_id,NULL::uuid,NULL::uuid,NULL::uuid
    FROM ended s JOIN LATERAL becomuna_auth.session_attendance_verification_context(s.id) v ON v.verification_open
    CROSS JOIN LATERAL (
      SELECT count(*)::integer AS learners,
        (count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM session_attendance a WHERE a.participant_id=sp.id AND a.is_current)))::integer AS missing
      FROM session_participants sp JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
      WHERE sp.session_id=s.id AND becomuna_auth.effective_grant(ce.person_id,s.operation_id,s.deployment_id,s.class_id,'write_attendance')) n
    WHERE n.missing>0;

    -- Room duties for today that are not over or released.
    RETURN QUERY
    SELECT 'room-duties:'||ss.id,'room-duties','facilitator',ss.id,sp.name,NULL::text,NULL::uuid,NULL::text,NULL::integer,NULL::integer,
      greatest(ev.starts_at,p_day_start),NULL::date,ev.starts_at,b.operation_id,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
    FROM supervision_staff ss JOIN supervision_blocks b ON b.id=ss.block_id
    JOIN calendar_events ev ON ev.id=b.event_id JOIN spaces sp ON sp.id=b.space_id
    WHERE ss.person_id=v_actor AND ss.released_at IS NULL AND ev.state<>'cancelled'
      AND ev.ends_at>now() AND ev.starts_at<p_day_end AND b.operation_id=ANY(v_operations);
  END IF;

  -- Tutoring given and not yet marked as held. Anyone on staff can be a tutor.
  IF EXISTS (SELECT 1 FROM professional_service_engagements g WHERE g.provider_person_id=v_actor) THEN
    RETURN QUERY
    SELECT 'tutoring-sessions:'||s.session_id,'tutoring-sessions','tutor',s.event_id,b.title,NULL::text,b.learner_id,NULL::text,NULL::integer,NULL::integer,
      NULL::timestamptz,NULL::date,s.starts_at,b.operation_id,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
    FROM becomuna_auth.bought_tutoring() b CROSS JOIN LATERAL becomuna_auth.tutoring_sessions_of(b.entitlement_id) s
    WHERE s.tutor_id=v_actor AND s.state='planned' AND s.ends_at<now() AND s.starts_at>now()-interval '60 days'
      AND b.operation_id=ANY(v_operations);
  END IF;

  -- Requests for the registrar of one operation.
  IF v_registrar AND p_operation=ANY(v_operations) THEN
    IF NOT p_site_only AND 'write_enrollment'=ANY(v_permissions) THEN
      RETURN QUERY
      SELECT 'applications:'||a.id,'applications','registrar',a.id,d.name,NULL::text,a.person_id,NULL::text,NULL::integer,NULL::integer,
        NULL::timestamptz,NULL::date,a.submitted_at,d.operation_id,NULL::uuid,d.id,NULL::uuid,NULL::uuid
      FROM applications a JOIN deployments d ON d.id=a.deployment_id
      JOIN entity_refs scope ON scope.kind='operation' AND scope.operation_id=d.operation_id
      WHERE d.operation_id=p_operation AND a.state IN ('submitted','under_review')
        AND NOT EXISTS (SELECT 1 FROM admission_decisions x WHERE x.application_id=a.id)
        AND becomuna_auth.actor_covers(scope.id,'write_enrollment');

      -- A pending guardian decides first.
      IF becomuna_auth.school_ops_staff(p_operation,'write_enrollment') THEN
        RETURN QUERY
        SELECT 'course-changes:'||r.id,'course-changes','registrar',r.id,c.title,NULL::text,r.learner_id,r.kind,NULL::integer,NULL::integer,
          NULL::timestamptz,NULL::date,r.created_at,r.operation_id,r.class_id,NULL::uuid,NULL::uuid,NULL::uuid
        FROM course_change_requests r JOIN classes c ON c.id=r.class_id
        WHERE r.operation_id=p_operation AND r.state='open' AND r.guardian_state<>'pending';
      END IF;

      IF becomuna_auth.has_role_permission(p_operation,NULL,NULL,'write_enrollment') THEN
        -- Bought tutoring that needs a held session confirmed, a tutor or a time.
        RETURN QUERY
        SELECT 'tutoring:'||q.entitlement_id,'tutoring','registrar',q.entitlement_id,q.title,NULL::text,q.learner_id,
          CASE WHEN q.past>0 THEN 'confirm' WHEN q.tutor_id IS NULL THEN 'needs_tutor' ELSE 'needs_times' END,
          CASE WHEN q.past>0 THEN q.past WHEN q.tutor_id IS NULL THEN NULL ELSE q.session_count-q.planned END,NULL::integer,
          NULL::timestamptz,NULL::date,q.bought_at,q.operation_id,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
        FROM (
          SELECT b.*,n.past,n.planned,n.confirmed FROM becomuna_auth.bought_tutoring() b
          CROSS JOIN LATERAL (SELECT (count(*) FILTER (WHERE s.state='confirmed'))::integer AS confirmed,
              (count(*) FILTER (WHERE s.state='held' OR (s.state='planned' AND s.ends_at<now())))::integer AS past,
              count(*)::integer AS planned
            FROM becomuna_auth.tutoring_sessions_of(b.entitlement_id) s WHERE s.state<>'cancelled') n
          WHERE b.operation_id=p_operation
        ) q WHERE q.confirmed<q.session_count AND (q.past>0 OR q.tutor_id IS NULL OR q.planned<q.session_count);

        RETURN QUERY
        SELECT 'record-corrections:'||p_operation,'record-corrections','registrar',p_operation,o.name,NULL::text,NULL::uuid,NULL::text,
          count(*)::integer,NULL::integer,NULL::timestamptz,NULL::date,min(q.created_at),p_operation,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
        FROM learner_requests q JOIN operations o ON o.id=q.operation_id
        WHERE q.operation_id=p_operation AND q.kind='record_correction' AND q.state='open' AND q.requested_by<>v_actor
          AND NOT becomuna_auth.may_request_for_learner(q.kind,q.learner_id,q.operation_id)
        GROUP BY o.name;
      END IF;

      -- Only how many: who asks to be whose guardian stays on its own page.
      RETURN QUERY
      SELECT 'guardians:'||p_operation,'guardians','registrar',p_operation,o.name,NULL::text,NULL::uuid,NULL::text,
        count(*)::integer,NULL::integer,NULL::timestamptz,NULL::date,min(g.created_at),p_operation,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
      FROM guardian_declarations g JOIN guardian_authorities a ON a.id=g.authority_id AND a.revoked_at IS NULL
      JOIN operations o ON o.id=p_operation
      WHERE g.confirmed_at IS NULL AND g.guardian_id<>v_actor
        AND becomuna_auth.actor_confirms_guardian_of(v_organization,g.dependent_id,false)
      GROUP BY o.name;
    END IF;

    IF NOT p_site_only AND 'write_attendance'=ANY(v_permissions) THEN
      -- Absences are the school's own day, whatever the reader's clock says.
      IF becomuna_auth.has_role_permission(p_operation,NULL,NULL,'read_attendance') THEN
        RETURN QUERY
        SELECT 'absence-calls:'||r.enrollment_id,'absence-calls','registrar',r.enrollment_id,r.program_name,NULL::text,r.learner_id,r.status,
          r.contact_attempts,NULL::integer,p_day_start+interval '12 hours',p_today,NULL::timestamptz,p_operation,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
        FROM becomuna_auth.school_office_rows(p_operation,becomuna_auth.school_office_date(p_operation,NULL)) r
        WHERE r.needs_follow_up;
      END IF;

      RETURN QUERY
      SELECT 'absence-notices:'||n.id,'absence-notices','registrar',n.id,d.name,NULL::text,e.person_id,NULL::text,NULL::integer,NULL::integer,
        p_day_start+(n.attendance_date-p_today)*interval '24 hours'+interval '12 hours',n.attendance_date,n.created_at,
        d.operation_id,NULL::uuid,d.id,NULL::uuid,NULL::uuid
      FROM attendance_absence_notices n JOIN enrollments e ON e.id=n.enrollment_id JOIN deployments d ON d.id=e.deployment_id
      WHERE d.operation_id=p_operation AND n.state='submitted'
        AND becomuna_auth.has_role_permission(p_operation,d.id,NULL,'write_attendance');

      RETURN QUERY
      SELECT 'excuses:'||x.id,'excuses','registrar',x.id,d.name,NULL::text,e.person_id,NULL::text,NULL::integer,NULL::integer,
        NULL::timestamptz,a.attendance_date,x.created_at,d.operation_id,NULL::uuid,d.id,NULL::uuid,NULL::uuid
      FROM attendance_excuses x JOIN daily_attendance a ON a.id=x.attendance_id AND a.is_current AND a.state='absent'
      JOIN enrollments e ON e.id=a.enrollment_id JOIN deployments d ON d.id=e.deployment_id
      WHERE d.operation_id=p_operation AND x.decision='pending'
        AND NOT EXISTS (SELECT 1 FROM attendance_excuses z WHERE z.attendance_id=a.id AND z.decision IN ('approved','denied'))
        AND becomuna_auth.has_role_permission(p_operation,d.id,NULL,'write_attendance');
    END IF;

    IF becomuna_auth.school_ops_staff(p_operation,'write_academic_record')
      OR becomuna_auth.school_ops_staff(p_operation,'write_enrollment') THEN
      RETURN QUERY
      SELECT 'transfers:'||r.id,'transfers','registrar',r.id,r.destination_name,NULL::text,r.learner_id,
        CASE WHEN NOT EXISTS (SELECT 1 FROM academic_record_issuances i JOIN academic_student_records s ON s.id=i.student_record_id
          WHERE s.person_id=r.learner_id AND i.operation_id=r.operation_id AND i.kind='transcript'
            AND becomuna_auth.school_ops_issuance_current(i.id)) THEN 'needs_transcript' END,NULL::integer,NULL::integer,
        p_day_start+(r.last_day-p_today)*interval '24 hours'+interval '12 hours',r.last_day,r.created_at,
        r.operation_id,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
      FROM records_transfer_requests r WHERE r.operation_id=p_operation AND r.state IN ('open','handoff');
    END IF;
  END IF;

  IF v_leads THEN
    -- The person's own sites in this organization, as My sites lists them.
    SELECT coalesce(jsonb_agg(x.site),'[]') INTO v_sites
    FROM jsonb_array_elements(becomuna_auth.my_sites(p_session,p_digest)) x(site)
    WHERE x.site->>'organizationId'=v_organization::text;
    RETURN QUERY
    SELECT 'site-setup:'||s."siteId",'site-setup','site-leader',s."siteId",s."siteName",NULL::text,NULL::uuid,
      CASE WHEN s."openLaunchId" IS NULL THEN 'not_started' ELSE 'started' END,NULL::integer,NULL::integer,
      NULL::timestamptz,NULL::date,NULL::timestamptz,s."operationId",NULL::uuid,NULL::uuid,s."siteId",s."openLaunchId"
    FROM jsonb_to_recordset(v_sites) s("siteId" uuid,"siteName" text,"operationId" uuid,"openLaunchId" uuid,"launchCompleted" boolean)
    WHERE s."openLaunchId" IS NOT NULL OR NOT s."launchCompleted";
    RETURN QUERY
    WITH own AS MATERIALIZED (
      SELECT s.* FROM jsonb_to_recordset(v_sites) s("siteId" uuid,"siteName" text,"operationId" uuid)
      WHERE s."operationId"=ANY(v_operations)
    )
    SELECT 'websites:'||w.id||':'||own."siteId",'websites','site-leader',w.id,w.name,own."siteName",NULL::uuid,
      CASE WHEN w.published_revision IS NULL THEN 'not_published' ELSE 'changed' END,NULL::integer,NULL::integer,
      NULL::timestamptz,NULL::date,NULL::timestamptz,own."operationId",NULL::uuid,NULL::uuid,own."siteId",NULL::uuid
    FROM own CROSS JOIN LATERAL becomuna_auth.ws06_list_site_websites(v_organization,own."operationId",own."siteId",100,NULL) w
    WHERE w.latest_revision IS NOT NULL AND w.latest_revision IS DISTINCT FROM w.published_revision;

    IF p_operation=ANY(v_operations) AND becomuna_auth.has_role_permission(p_operation,NULL,NULL,'read_attendance') THEN
      RETURN QUERY
      SELECT 'attendance-gaps:'||g.attendance_date,'attendance-gaps','site-leader',NULL::uuid,NULL::text,NULL::text,NULL::uuid,NULL::text,
        g.unmarked::integer,g.expected::integer,
        p_day_start+(g.attendance_date-p_today)*interval '24 hours'+interval '12 hours',g.attendance_date,NULL::timestamptz,
        p_operation,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
      FROM becomuna_auth.attendance_period_summary(p_operation,least(p_today,current_date)-6,least(p_today,current_date)) g
      WHERE g.unmarked>0;
    END IF;

    RETURN QUERY
    WITH mine AS MATERIALIZED (
      SELECT * FROM becomuna_auth.confirmable_learning_sessions(v_operations)
    )
    SELECT 'learning-hours:'||s.session_id,'learning-hours','site-leader',s.session_id,c.title,NULL::text,NULL::uuid,NULL::text,n.waiting,NULL::integer,
      NULL::timestamptz,NULL::date,s.ends_at,s.operation_id,s.class_id,NULL::uuid,s.site_id,NULL::uuid
    FROM becomuna_auth.learning_time_counts(ARRAY(SELECT m.session_id FROM mine m)) n
    JOIN mine s ON s.session_id=n.session_id JOIN classes c ON c.id=s.class_id
    WHERE n.waiting>0;
  END IF;

  IF 'approve_site_launch'=ANY(v_permissions) AND becomuna_auth.actor_has_permission('approve_site_launch') THEN
    RETURN QUERY
    SELECT 'launch-approvals:'||s."siteId",'launch-approvals','platform',s."siteId",s."siteName",s."organizationName",NULL::uuid,NULL::text,
      NULL::integer,NULL::integer,NULL::timestamptz,NULL::date,s."requestedAt",s."operationId",NULL::uuid,NULL::uuid,s."siteId",NULL::uuid
    FROM jsonb_to_recordset(becomuna_auth.list_site_launch_approvals('pending',200))
      s("siteId" uuid,"siteName" text,"organizationName" text,"operationId" uuid,"requestedAt" timestamptz);
  END IF;
END $function$;
