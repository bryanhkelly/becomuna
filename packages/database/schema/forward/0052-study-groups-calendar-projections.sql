-- Correct guardian queue variable attribution and expose authorized study group
-- occurrences through the existing personal calendar. Historical migration pins remain intact.
CREATE OR REPLACE FUNCTION becomuna_auth.list_study_group_guardian_consents(
 p_session uuid,p_digest text,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(member_id uuid,group_id uuid,enrollment_id uuid,dependent_id uuid,
 group_title text,policy_version text,consent_id uuid,decision text,participation_allowed boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest); op_id uuid;
BEGIN
 SELECT d.operation_id INTO op_id FROM classes c JOIN deployments d ON d.id=c.deployment_id WHERE c.id=p_class;
 IF op_id IS NULL THEN RETURN; END IF;
 PERFORM becomuna_auth.require_workspace_operation(op_id);
 RETURN QUERY SELECT m.id,g.id,ce.id,ce.person_id,g.title,cs.policy_version,head.id,head.decision,
  becomuna_auth.study_group_participation_allowed(g.id,ce.id)
 FROM study_group_members m JOIN study_groups g ON g.id=m.group_id
 JOIN class_enrollments ce ON ce.id=m.class_enrollment_id
 JOIN enrollments e ON e.id=ce.enrollment_id
 JOIN consent_scopes cs ON cs.id=g.guardian_consent_scope_id
 JOIN entity_refs er ON er.id=cs.scope_id AND er.kind='class' AND er.class_id=g.class_id
 JOIN operations op ON op.id=ce.operation_id AND op.operator_id=cs.controller_id
 LEFT JOIN consents head ON head.subject_id=ce.person_id AND head.consent_scope_id=cs.id AND head.is_current
 WHERE g.class_id=p_class AND g.state='active' AND m.state IN ('active','invited')
 AND cs.purpose='study_group_participation' AND (cs.recipient_id IS NULL OR cs.recipient_id=op.operator_id)
 AND ce.state='active' AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
 AND e.state='active' AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
 AND EXISTS(SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=v_actor_id AND ga.dependent_id=ce.person_id
  AND ga.scope @> '{"instruction":true}'::jsonb AND ga.valid_from<=now()
  AND (ga.valid_to IS NULL OR ga.valid_to>now()) AND ga.revoked_at IS NULL)
 AND (p_after IS NULL OR m.id>p_after)
 ORDER BY m.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

-- One occurrence per canonical calendar event, authorized by personal records.
CREATE OR REPLACE FUNCTION becomuna_auth.my_calendar_range(
  p_start timestamptz, p_end timestamptz,
  p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid
) RETURNS TABLE(
  event_id uuid, title text, source_kind text, event_state text,
  organization_id uuid, organization_name text, operation_id uuid,
  starts_at timestamptz, ends_at timestamptz, timezone text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp
AS $$
  SELECT e.id, e.title,
         CASE WHEN e.kind='community_event' THEN 'event' ELSE 'learning' END,
         e.state, o.id, o.name, op.id, e.starts_at, e.ends_at, c.timezone
  FROM public.calendar_events e
  JOIN public.calendars c ON c.id=e.calendar_id
  JOIN public.operations op ON op.id=c.operation_id
  JOIN public.organizations o ON o.id=op.operator_id
  WHERE p_end>p_start AND p_end-p_start<=interval '93 days'
    AND e.starts_at<p_end AND e.ends_at>p_start
    AND (p_after IS NULL OR e.id>p_after)
    AND (
      (e.kind<>'community_event' AND EXISTS (
        SELECT 1 FROM public.class_sessions s
        JOIN public.class_enrollments ce ON ce.class_id=s.class_id
        WHERE s.event_id=e.id AND ce.person_id=becomuna_auth.actor()
          AND ce.operation_id=op.id
          AND ce.starts_at<=e.starts_at
          AND (ce.ends_at IS NULL OR e.starts_at<ce.ends_at)
          AND (
            (ce.state IN ('active','pending') AND ce.starts_at<=now()
              AND (ce.ends_at IS NULL OR ce.ends_at>now()))
            OR (ce.state IN ('completed','withdrawn','transferred')
              AND ce.ends_at IS NOT NULL AND e.ends_at<=now())
          )
      )) OR
      (e.kind='tutoring' AND op.status='active' AND EXISTS (
        SELECT 1 FROM public.study_group_sessions sg_session
        JOIN public.study_groups sg ON sg.id=sg_session.group_id
        JOIN public.classes cls ON cls.id=sg.class_id
        JOIN public.deployments dep ON dep.id=cls.deployment_id
        WHERE sg_session.event_id=e.id AND dep.operation_id=op.id
          AND sg.state='active'
          AND (
            EXISTS (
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
              AND EXISTS (
                SELECT 1 FROM public.class_staff_assignments a
                WHERE a.class_id=cls.id AND a.person_id=becomuna_auth.actor()
                  AND a.role IN ('teacher','instructor','facilitator')
                  AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now())
              )
            )
          )
      )) OR
      (e.kind='community_event' AND EXISTS (
        SELECT 1 FROM public.interest_events i
        JOIN public.interest_event_registrations r ON r.event_id=i.id
        JOIN public.prospects p ON p.id=r.prospect_id
        WHERE i.event_id=e.id AND p.person_id=becomuna_auth.actor()
          AND p.owner_id=o.id AND r.state IN ('registered','attended','no_show')
      ))
    )
  ORDER BY e.id
  LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

REVOKE ALL ON FUNCTION becomuna_auth.my_calendar_range(timestamptz,timestamptz,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_calendar_range(timestamptz,timestamptz,integer,uuid) TO becomuna_app;
