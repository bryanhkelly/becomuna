-- What is waiting for the signed-in person, in one read. Adds functions, and
-- corrects three attendance reads the list relies on or sits beside.
--
-- Every row is worked out from its source record when it is read, by the rule
-- of the read or command that handles that record. Nothing is stored, so an
-- item goes as soon as its source changes, and an ended role, assignment or
-- guardianship takes its items with it. Titles hold names, programs and work;
-- never a reason, a health record or a custody detail.

-- These three check the selected workspace with a function that raises. In a
-- plain WHERE the planner may run it on other organizations' programs before it
-- finds the record, and refuse a teacher their own session. The record is found
-- first now; who may read it, and what is refused, does not change.
CREATE OR REPLACE FUNCTION becomuna_auth.session_attendance_verification_context(p_occurrence uuid)
RETURNS TABLE(requires_verification boolean, run_id uuid, closes_at timestamptz, verification_open boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH named AS MATERIALIZED (
    SELECT cs.id,cs.delivery_mode,cs.state,c.id AS class_id,d.id AS deployment_id,d.operation_id
    FROM class_sessions cs JOIN classes c ON c.id=cs.class_id JOIN deployments d ON d.id=c.deployment_id
    WHERE cs.id=p_occurrence
  )
  SELECT n.delivery_mode='facilitated',r.id,r.closes_at,
    n.state IN ('in_progress','completed') AND
    (n.delivery_mode<>'facilitated' OR (r.id IS NOT NULL AND now()>=r.started_at AND now()<r.closes_at))
  FROM named n
  LEFT JOIN LATERAL (
    SELECT run.id,run.started_at,
      least(coalesce(run.ended_at,run.started_at+interval '8 hours'),run.started_at+interval '8 hours')+interval '48 hours' closes_at
    FROM session_delivery_runs run
    WHERE run.session_id=n.id AND run.delivery_mode='facilitated'
      AND run.facilitator_id=becomuna_auth.actor() AND run.state IN ('running','ended') AND run.started_at IS NOT NULL
    ORDER BY run.started_at DESC,run.id LIMIT 1
  ) r ON true
  WHERE becomuna_auth.require_workspace_operation(n.operation_id)=n.operation_id
    AND EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=n.id AND ss.person_id=becomuna_auth.actor()
      AND ss.role IN ('teacher','instructor','facilitator'))
    AND (becomuna_auth.has_role_permission(n.operation_id,n.deployment_id,n.class_id,'manage_delivery')
      OR EXISTS(SELECT 1 FROM session_participants sp JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
        WHERE sp.session_id=n.id AND becomuna_auth.effective_grant(ce.person_id,n.operation_id,n.deployment_id,n.class_id,'write_attendance')))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.session_attendance_history(
  p_occurrence uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL,p_subject uuid DEFAULT NULL
) RETURNS TABLE(revision_id uuid, participant_id uuid, learner_id uuid, state text, recorded_by uuid,
  observed_at timestamptz, is_current boolean, supersedes_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH named AS MATERIALIZED (
    SELECT sp.id AS participant_id,sp.session_id,ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id
    FROM session_participants sp JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
    WHERE sp.session_id=p_occurrence AND (p_subject IS NULL OR ce.person_id=p_subject)
  )
  SELECT a.id,n.participant_id,n.person_id,a.state,a.recorded_by,a.observed_at,a.is_current,a.supersedes_id
  FROM named n JOIN session_attendance a ON a.participant_id=n.participant_id
  WHERE becomuna_auth.require_workspace_operation(n.operation_id)=n.operation_id
    AND (
      n.person_id=becomuna_auth.actor()
      OR (
        EXISTS (SELECT 1 FROM session_staff ss WHERE ss.session_id=n.session_id
          AND ss.person_id=becomuna_auth.actor() AND ss.role IN ('teacher','instructor','facilitator'))
        AND (becomuna_auth.has_role_permission(n.operation_id,n.deployment_id,n.class_id,'manage_delivery')
          OR becomuna_auth.effective_grant(n.person_id,n.operation_id,n.deployment_id,n.class_id,'write_attendance'))
      )
      OR becomuna_auth.effective_grant(n.person_id,n.operation_id,n.deployment_id,n.class_id,'read_attendance')
      OR EXISTS (SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id=becomuna_auth.actor() AND ga.dependent_id=n.person_id AND ga.revoked_at IS NULL
          AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now())
          AND ga.scope @> '{"attendance":true}'::jsonb)
    )
    AND (p_after IS NULL OR a.id>p_after)
  ORDER BY a.id
  LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.daily_attendance_receipt(p_session uuid,p_digest text,p_attendance uuid)
RETURNS TABLE(attendance_id uuid,state text,is_current boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
BEGIN
  RETURN QUERY
  WITH named AS MATERIALIZED (
    SELECT a.id,a.state,a.is_current,d.operation_id,d.id AS deployment_id
    FROM daily_attendance a JOIN enrollments e ON e.id=a.enrollment_id JOIN deployments d ON d.id=e.deployment_id
    WHERE a.id=p_attendance AND a.recorded_by=v_actor
  )
  SELECT n.id,n.state,n.is_current FROM named n
  WHERE becomuna_auth.require_workspace_operation(n.operation_id)=n.operation_id
    AND becomuna_auth.has_role_permission(n.operation_id,n.deployment_id,NULL,'write_attendance');
END $$;

-- Work of a staff role, a tutor or an approver in the selected workspace.
CREATE FUNCTION becomuna_auth.staff_work_rows(
  p_session uuid, p_digest text, p_operation uuid, p_site_only boolean,
  p_today date, p_day_start timestamptz, p_day_end timestamptz
) RETURNS TABLE(
  item_key text, kind text, role text, record_id uuid, title text, context text,
  person_id uuid, state text, amount integer, total integer,
  due_at timestamptz, due_on date, since timestamptz,
  operation_id uuid, class_id uuid, deployment_id uuid, site_id uuid, launch_id uuid
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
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
    OR v_permissions && ARRAY['write_academic_record','issue_academic_record']
    OR (NOT v_leads AND 'write_enrollment'=ANY(v_permissions));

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
    SELECT 'learning-hours:'||s.id,'learning-hours','site-leader',s.id,s.title,NULL::text,NULL::uuid,NULL::text,n.waiting,NULL::integer,
      NULL::timestamptz,NULL::date,s.ends_at,s.operation_id,s.class_id,NULL::uuid,s.site_id,NULL::uuid
    FROM (
      SELECT cs.id,cs.class_id,c.title,ev.ends_at,d.operation_id,becomuna_auth.session_learning_site(cs.id) AS site_id
      FROM class_sessions cs JOIN classes c ON c.id=cs.class_id JOIN deployments d ON d.id=c.deployment_id
      JOIN calendar_events ev ON ev.id=cs.event_id
      WHERE d.operation_id=ANY(v_operations) AND cs.state IN ('in_progress','completed')
        AND (cs.state='completed' OR ev.ends_at<=now())
        AND EXISTS (SELECT 1 FROM session_participants sp JOIN session_attendance a ON a.participant_id=sp.id AND a.is_current
          WHERE sp.session_id=cs.id)
    ) s CROSS JOIN LATERAL (SELECT (count(*) FILTER (WHERE t.waiting))::integer AS waiting
      FROM becomuna_auth.session_learning_time(s.id) t) n
    WHERE n.waiting>0 AND becomuna_auth.may_confirm_learning_hours(s.operation_id,s.site_id);
  END IF;

  IF 'approve_site_launch'=ANY(v_permissions) AND becomuna_auth.actor_has_permission('approve_site_launch') THEN
    RETURN QUERY
    SELECT 'launch-approvals:'||s."siteId",'launch-approvals','platform',s."siteId",s."siteName",s."organizationName",NULL::uuid,NULL::text,
      NULL::integer,NULL::integer,NULL::timestamptz,NULL::date,s."requestedAt",s."operationId",NULL::uuid,NULL::uuid,s."siteId",NULL::uuid
    FROM jsonb_to_recordset(becomuna_auth.list_site_launch_approvals('pending',200))
      s("siteId" uuid,"siteName" text,"organizationName" text,"operationId" uuid,"requestedAt" timestamptz);
  END IF;
END $$;

-- The person's own work, and work for the children they are guardian of.
CREATE FUNCTION becomuna_auth.personal_work_rows(
  p_session uuid, p_digest text, p_operation uuid,
  p_today date, p_day_start timestamptz, p_day_end timestamptz
) RETURNS TABLE(
  item_key text, kind text, role text, record_id uuid, title text, context text,
  person_id uuid, state text, amount integer, total integer,
  due_at timestamptz, due_on date, since timestamptz,
  operation_id uuid, class_id uuid, deployment_id uuid, site_id uuid, launch_id uuid
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_actor uuid := becomuna_auth.actor();
  v_organization uuid := nullif(current_setting('becomuna.workspace_organization_id',true),'')::uuid;
  v_operations uuid[];
BEGIN
  -- Class pages open inside the selected workspace, or anywhere without one.
  SELECT coalesce(array_agg(o.id),'{}') INTO v_operations FROM operations o
  WHERE o.status='active' AND (p_operation IS NULL OR o.id=p_operation) AND (v_organization IS NULL OR (
    o.operator_id=v_organization AND (coalesce(current_setting('becomuna.workspace_organization_wide',true),'')='true'
      OR o.id::text=ANY(string_to_array(coalesce(current_setting('becomuna.workspace_operation_ids',true),''),',')))));

  -- Assignments due in the next two weeks, missed in the last two, or opened
  -- again for this learner. Sent work is done unless the teacher returned it;
  -- work with a released result, or excused, asks for nothing more.
  RETURN QUERY
  WITH assigned AS (
    SELECT a.*,ar.id AS recipient_id,rev.id AS revision_id,o.submit_by,
      (SELECT s.state FROM submissions s JOIN assignment_recipients r2 ON r2.id=s.recipient_id
        JOIN assignment_revisions v2 ON v2.id=r2.assignment_revision_id
        LEFT JOIN LATERAL (SELECT x.submitted_at FROM submission_revisions x WHERE x.submission_id=s.id ORDER BY x.revision DESC LIMIT 1) sr ON true
        WHERE v2.assignment_id=a.assignment_id AND r2.class_enrollment_id=a.class_enrollment_id
          AND s.state IN ('submitted','reviewed','returned')
        ORDER BY sr.submitted_at DESC NULLS LAST,s.attempt_no DESC LIMIT 1) AS sent
    FROM becomuna_auth.person_assignment_due_dates(v_actor,p_day_start-interval '400 days',p_day_end+interval '14 days') a
    JOIN LATERAL (SELECT r.* FROM assignment_revisions r JOIN assignment_recipients rr ON rr.assignment_revision_id=r.id
      WHERE r.assignment_id=a.assignment_id AND rr.class_enrollment_id=a.class_enrollment_id AND r.published_at IS NOT NULL
      ORDER BY r.revision DESC LIMIT 1) rev ON true
    JOIN assignment_recipients ar ON ar.assignment_revision_id=rev.id AND ar.class_enrollment_id=a.class_enrollment_id
    LEFT JOIN work_reopenings o ON o.id=becomuna_auth.open_reopening(ar.id)
    WHERE a.operation_id=ANY(v_operations)
      AND NOT EXISTS (SELECT 1 FROM gradebook_items i JOIN evaluations e ON e.item_id=i.id AND e.class_enrollment_id=a.class_enrollment_id
        JOIN LATERAL (SELECT v.disposition FROM evaluation_revisions v WHERE v.evaluation_id=e.id AND v.released_at IS NOT NULL
          ORDER BY v.revision DESC LIMIT 1) h ON h.disposition<>'missing'
        WHERE i.assignment_id=a.assignment_id AND i.administration_key='none' AND o.id IS NULL)
  ), judged AS (
    SELECT a.*,CASE
      WHEN a.submit_by IS NOT NULL THEN 'reopened'
      WHEN a.sent IN ('submitted','reviewed') THEN NULL
      WHEN a.due_at<p_day_start-interval '14 days' THEN NULL
      WHEN a.sent='returned' THEN 'returned'
      WHEN a.due_at>=now() THEN 'due'
      WHEN becomuna_auth.assigned_work_is_missing(a.revision_id,a.class_enrollment_id,a.due_at,g.days) THEN 'missing'
      WHEN a.due_at+make_interval(days=>g.days)>=now() THEN 'past_due' END AS need
    FROM assigned a CROSS JOIN LATERAL (SELECT coalesce((
      SELECT (becomuna_auth.complete_grading_settings(v.rules)->>'missingGraceDays')::integer
      FROM class_grading_policies b JOIN grading_policy_versions v ON v.id=b.policy_version_id
      WHERE b.class_id=a.class_id
      ORDER BY (b.valid_from<=now() AND (b.valid_to IS NULL OR b.valid_to>now())) DESC,b.valid_from DESC LIMIT 1),0) AS days) g
  )
  SELECT 'assignments:'||j.assignment_id,'assignments','learner',j.assignment_id,j.title,c.title,NULL::uuid,j.need,NULL::integer,NULL::integer,
    coalesce(j.submit_by,j.due_at),NULL::date,NULL::timestamptz,j.operation_id,j.class_id,NULL::uuid,NULL::uuid,NULL::uuid
  FROM judged j JOIN classes c ON c.id=j.class_id WHERE j.need IS NOT NULL;

  -- Applications by the person or for their child: a question to answer, an
  -- offer to accept or decline while it is open, or a draft to finish.
  RETURN QUERY
  WITH mine AS (
    SELECT a.*,d.name,d.operation_id,offer.expires_at,CASE
      WHEN a.state IN ('submitted','under_review') AND EXISTS (SELECT 1 FROM admission_application_review_items i
        WHERE i.application_id=a.id AND i.item_kind='information_request' AND i.state='open') THEN 'information'
      WHEN offer.id IS NOT NULL THEN 'offer' WHEN a.state='draft' THEN 'draft' END AS need
    FROM applications a JOIN deployments d ON d.id=a.deployment_id
    LEFT JOIN LATERAL (
      SELECT x.id,x.decision FROM admission_decisions x WHERE x.application_id=a.id ORDER BY x.decided_at DESC,x.id DESC LIMIT 1
    ) decision ON true
    LEFT JOIN LATERAL (
      SELECT latest.* FROM (SELECT o.* FROM admission_offers o WHERE o.decision_id=decision.id AND decision.decision='admit'
        ORDER BY o.created_at DESC,o.id DESC LIMIT 1) latest
      WHERE latest.state='pending' AND (latest.expires_at IS NULL OR latest.expires_at>now())
    ) offer ON true
    WHERE becomuna_auth.actor_is_self_or_enrollment_guardian(a.person_id)
  )
  SELECT 'my-applications:'||m.id,'my-applications',CASE WHEN m.person_id=v_actor THEN 'learner' ELSE 'guardian' END,m.id,m.name,NULL::text,
    m.person_id,m.need,NULL::integer,NULL::integer,CASE WHEN m.need='offer' THEN m.expires_at END,NULL::date,
    coalesce(m.submitted_at,m.created_at),m.operation_id,NULL::uuid,m.deployment_id,NULL::uuid,NULL::uuid
  FROM mine m WHERE m.need IS NOT NULL;

  RETURN QUERY
  SELECT 'field-trips:'||p.id,'field-trips',CASE WHEN e.person_id=v_actor THEN 'learner' ELSE 'guardian' END,p.id,
    coalesce(t.title,ev.title),t.destination,e.person_id,NULL::text,NULL::integer,NULL::integer,ev.starts_at,NULL::date,p.created_at,
    t.operation_id,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
  FROM field_trip_participants p JOIN field_trips t ON t.id=p.trip_id JOIN calendar_events ev ON ev.id=t.event_id
  JOIN enrollments e ON e.id=p.enrollment_id
  WHERE t.state='authorized' AND p.state='invited' AND ev.starts_at>now()
    AND becomuna_auth.school_ops_may_consent(e.person_id,t.operation_id);

  RETURN QUERY
  SELECT 'family-course-changes:'||r.id,'family-course-changes','guardian',r.id,c.title,NULL::text,r.learner_id,r.kind,NULL::integer,NULL::integer,
    NULL::timestamptz,NULL::date,r.created_at,r.operation_id,r.class_id,NULL::uuid,NULL::uuid,NULL::uuid
  FROM course_change_requests r JOIN classes c ON c.id=r.class_id
  WHERE r.state='open' AND r.guardian_state='pending' AND becomuna_auth.school_ops_guardian(r.learner_id);

  -- Someone under 18 can answer neither of these.
  IF NOT becomuna_auth.declared_minor(v_actor) THEN
    RETURN QUERY
    SELECT 'guardian-requests:'||r.request_id,'guardian-requests','guardian',r.request_id,r.given_name,NULL::text,NULL::uuid,NULL::text,
      NULL::integer,NULL::integer,NULL::timestamptz,NULL::date,r.created_at,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
    FROM becomuna_auth.my_guardian_requests() r;
    RETURN QUERY
    SELECT 'program-approvals:'||a.id,'program-approvals','guardian',a.id,d.name,NULL::text,a.person_id,NULL::text,NULL::integer,NULL::integer,
      NULL::timestamptz,NULL::date,a.created_at,d.operation_id,NULL::uuid,d.id,NULL::uuid,NULL::uuid
    FROM program_approvals a JOIN deployments d ON d.id=a.deployment_id
    WHERE a.decision IS NULL AND a.person_id<>v_actor AND becomuna_auth.actor_is_self_or_enrollment_guardian(a.person_id);
  END IF;

  -- Study groups a child is in or invited to, with no decision recorded yet.
  RETURN QUERY
  SELECT 'study-groups:'||m.id,'study-groups','guardian',g.id,g.title,c.title,ce.person_id,NULL::text,NULL::integer,NULL::integer,
    NULL::timestamptz,NULL::date,m.created_at,ce.operation_id,c.id,NULL::uuid,NULL::uuid,NULL::uuid
  FROM guardian_authorities ga JOIN class_enrollments ce ON ce.person_id=ga.dependent_id
  JOIN enrollments e ON e.id=ce.enrollment_id JOIN study_group_members m ON m.class_enrollment_id=ce.id
  JOIN study_groups g ON g.id=m.group_id JOIN classes c ON c.id=g.class_id
  JOIN consent_scopes cs ON cs.id=g.guardian_consent_scope_id
  JOIN entity_refs er ON er.id=cs.scope_id AND er.kind='class' AND er.class_id=g.class_id
  JOIN operations op ON op.id=ce.operation_id AND op.operator_id=cs.controller_id
  WHERE ga.guardian_id=v_actor AND ga.scope @> '{"instruction":true}'::jsonb AND ga.revoked_at IS NULL
    AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now())
    AND ce.operation_id=ANY(v_operations) AND g.state='active' AND m.state IN ('active','invited')
    AND cs.purpose='study_group_participation' AND (cs.recipient_id IS NULL OR cs.recipient_id=op.operator_id)
    AND ce.state='active' AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
    AND e.state='active' AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
    AND NOT EXISTS (SELECT 1 FROM consents h WHERE h.subject_id=ce.person_id AND h.consent_scope_id=cs.id AND h.is_current)
    AND NOT becomuna_auth.study_group_participation_allowed(g.id,ce.id)
  GROUP BY m.id,g.id,g.title,c.title,ce.person_id,m.created_at,ce.operation_id,c.id;

  RETURN QUERY
  SELECT 'role-invitations:'||ra.id,'role-invitations','invitee',ra.id,r.name,o.name,NULL::uuid,NULL::text,NULL::integer,NULL::integer,
    NULL::timestamptz,NULL::date,ra.created_at,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
  FROM role_assignments ra JOIN roles r ON r.id=ra.role_id JOIN entity_refs er ON er.id=ra.scope_id
  JOIN organizations o ON o.id=becomuna_auth.organization_of_ref(er.id) AND o.status='active'
  WHERE ra.person_id=v_actor AND ra.valid_from='infinity'::timestamptz AND ra.revoked_at IS NULL
    AND (ra.valid_to IS NULL OR ra.valid_to>now()) AND er.kind IN ('organization','operation','site','network','class');
END $$;

-- One page of the signed-in person's work, dated work first and soonest first,
-- then undated work oldest first, and how much there is of each kind. The
-- caller's day decides what is overdue, for today or upcoming; work without a
-- date is waiting, however old. p_kind narrows the page, never the counts.
CREATE FUNCTION becomuna_auth.my_work_items(
  p_session uuid, p_digest text, p_operation uuid, p_site_only boolean,
  p_today date, p_day_start timestamptz, p_day_end timestamptz, p_kind text,
  p_limit integer, p_after_dated boolean, p_after_at timestamptz, p_after_key text
) RETURNS TABLE(items jsonb, counts jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  IF p_operation IS NOT NULL THEN PERFORM becomuna_auth.require_workspace_operation(p_operation); END IF;
  IF p_today IS NULL OR p_day_start IS NULL OR p_day_end IS NULL
    OR p_day_end-p_day_start NOT BETWEEN interval '22 hours' AND interval '26 hours'
    OR now() NOT BETWEEN p_day_start-interval '2 days' AND p_day_end+interval '2 days'
    OR abs(p_today-(p_day_start AT TIME ZONE 'UTC')::date)>1 THEN
    RAISE EXCEPTION 'the day is not valid' USING ERRCODE='check_violation';
  END IF;
  RETURN QUERY
  WITH found AS MATERIALIZED (
    SELECT * FROM becomuna_auth.staff_work_rows(p_session,p_digest,p_operation,coalesce(p_site_only,false),p_today,p_day_start,p_day_end)
    UNION ALL
    SELECT * FROM becomuna_auth.personal_work_rows(p_session,p_digest,p_operation,p_today,p_day_start,p_day_end)
  ), placed AS MATERIALIZED (
    SELECT f.*,f.due_at IS NOT NULL AS dated,coalesce(f.due_at,f.since,'-infinity') AS at,CASE
      WHEN f.due_at IS NULL THEN 'waiting' WHEN f.due_at<p_day_start THEN 'overdue'
      WHEN f.due_at<p_day_end THEN 'today' ELSE 'upcoming' END AS urgency
    FROM found f
  ), page AS (
    SELECT p.* FROM placed p
    WHERE (p_kind IS NULL OR p.kind=p_kind)
      AND (p_after_key IS NULL OR (NOT p.dated,p.at,p.item_key COLLATE "C")>(NOT p_after_dated,coalesce(p_after_at,'-infinity'),p_after_key COLLATE "C"))
    ORDER BY NOT p.dated,p.at,p.item_key COLLATE "C"
    LIMIT greatest(1,least(coalesce(p_limit,50),101))
  )
  SELECT coalesce((SELECT jsonb_agg(jsonb_build_object(
      'key',p.item_key,'kind',p.kind,'role',p.role,'urgency',p.urgency,'recordId',p.record_id,
      'title',p.title,'context',p.context,'state',p.state,'count',p.amount,'total',p.total,
      'dueAt',p.due_at,'dueOn',p.due_on,'since',p.since,
      'personId',p.person_id,'personName',nullif(concat_ws(' ',person.given_name,person.family_name),''),
      'organizationId',o.id,'organizationName',o.name,'operationId',p.operation_id,
      'classId',p.class_id,'deploymentId',p.deployment_id,'siteId',p.site_id,'launchId',p.launch_id,
      'dated',p.dated,'at',CASE WHEN isfinite(p.at) THEN to_char(p.at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') END)
      ORDER BY NOT p.dated,p.at,p.item_key COLLATE "C")
    FROM page p LEFT JOIN persons person ON person.id=p.person_id
    LEFT JOIN operations op ON op.id=p.operation_id LEFT JOIN sites place ON place.id=p.site_id
    LEFT JOIN organizations o ON o.id=coalesce(op.operator_id,place.owner_id)),'[]'::jsonb),
    coalesce((SELECT jsonb_agg(jsonb_build_object('kind',k.kind,'count',k.n,'overdue',k.overdue,'today',k.today,
        'upcoming',k.upcoming,'waiting',k.waiting) ORDER BY k.kind)
      FROM (SELECT p.kind,count(*) AS n,count(*) FILTER (WHERE p.urgency='overdue') AS overdue,
          count(*) FILTER (WHERE p.urgency='today') AS today,count(*) FILTER (WHERE p.urgency='upcoming') AS upcoming,
          count(*) FILTER (WHERE p.urgency='waiting') AS waiting
        FROM placed p GROUP BY p.kind) k),'[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION
  becomuna_auth.staff_work_rows(uuid,text,uuid,boolean,date,timestamptz,timestamptz),
  becomuna_auth.personal_work_rows(uuid,text,uuid,date,timestamptz,timestamptz),
  becomuna_auth.my_work_items(uuid,text,uuid,boolean,date,timestamptz,timestamptz,text,integer,boolean,timestamptz,text)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.my_work_items(uuid,text,uuid,boolean,date,timestamptz,timestamptz,text,integer,boolean,timestamptz,text)
TO becomuna_app;
