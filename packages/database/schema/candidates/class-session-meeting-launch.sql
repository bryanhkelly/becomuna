-- Unallocated candidate. Launch is scoped to the consuming Class Session,
-- not to possession of a resource, meeting, event, or grant identifier.
CREATE FUNCTION becomuna_auth.authorize_class_session_meeting_launch(
  p_session uuid,p_digest text,p_occurrence uuid,p_organization uuid,
  p_operation uuid,p_site uuid
) RETURNS TABLE(association_id uuid,meeting_id uuid,resource_id uuid,
  version_id uuid,owner_id uuid,provider text,canonical_url text,access_envelope text)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_now timestamptz := clock_timestamp();
  v_scope record;
  v_session record;
  v_launch record;
  v_is_learner boolean;
  v_is_staff boolean;
BEGIN
  SELECT * INTO v_scope FROM becomuna_auth.instruction_resource_scope('occurrence',p_occurrence);
  IF NOT FOUND OR v_scope.organization_id IS DISTINCT FROM p_organization
    OR (p_operation IS NOT NULL AND v_scope.operation_id IS DISTINCT FROM p_operation)
    OR (p_site IS NOT NULL AND v_scope.site_id IS DISTINCT FROM p_site) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  SELECT s.id,s.class_id,s.event_id,s.delivery_mode,d.id AS deployment_id
    INTO v_session
    FROM public.class_sessions s
    JOIN public.classes c ON c.id=s.class_id
    JOIN public.deployments d ON d.id=c.deployment_id
    JOIN public.operations o ON o.id=d.operation_id
    JOIN public.organizations org ON org.id=o.operator_id
    JOIN public.calendar_events e ON e.id=s.event_id
    JOIN public.calendars cal ON cal.id=e.calendar_id AND cal.operation_id=o.id
    WHERE s.id=p_occurrence AND s.state IN ('scheduled','in_progress')
      AND s.delivery_mode IN ('online_live','blended','facilitated')
      AND e.state='scheduled' AND e.starts_at<=v_now AND e.ends_at>v_now
      AND c.state='active' AND (c.ends_at IS NULL OR c.ends_at>v_now)
      AND d.state='active' AND (d.ends_at IS NULL OR d.ends_at>v_now)
      AND o.status='active' AND org.status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  -- Only active enrolled learners and assigned instructional staff may launch.
  -- Facilitated delivery uses the local staff-controlled shared launch.
  v_is_learner := v_session.delivery_mode IN ('online_live','blended') AND EXISTS(
    SELECT 1 FROM public.class_enrollments ce JOIN public.enrollments en ON en.id=ce.enrollment_id
    WHERE ce.class_id=v_session.class_id AND ce.person_id=v_actor
      AND ce.state='active' AND ce.starts_at<=v_now AND (ce.ends_at IS NULL OR ce.ends_at>v_now)
      AND en.state='active' AND en.starts_at<=v_now AND (en.ends_at IS NULL OR en.ends_at>v_now)
  );
  v_is_staff := EXISTS(
    SELECT 1 FROM public.session_staff ss
    WHERE ss.session_id=p_occurrence AND ss.person_id=v_actor
      AND ss.role IN ('teacher','instructor','facilitator')
  ) AND becomuna_auth.has_role_permission(v_scope.operation_id,v_session.deployment_id,v_session.class_id,'manage_delivery');
  IF NOT v_is_staff AND v_session.delivery_mode IN ('online_live','blended') THEN
    v_is_staff := EXISTS(
      SELECT 1 FROM public.class_staff_assignments a
      WHERE a.class_id=v_session.class_id AND a.person_id=v_actor
        AND a.role IN ('teacher','instructor','facilitator')
        AND a.valid_from<=v_now AND (a.valid_to IS NULL OR a.valid_to>v_now)
    );
  END IF;
  IF NOT COALESCE(v_is_learner,false) AND NOT COALESCE(v_is_staff,false) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  IF v_session.delivery_mode='facilitated' THEN
    PERFORM becomuna_auth.require_session_staff(p_occurrence,v_actor);
  END IF;
  SELECT a.id AS association_id,m.id AS meeting_id,r.id AS resource_id,
    v.id AS version_id,r.owner_id,r.provider,v.canonical_url,v.access_envelope
    INTO v_launch
    FROM public.event_virtual_meetings a
    JOIN public.virtual_meetings m ON m.id=a.meeting_id AND m.resource_id=a.resource_id
    JOIN public.external_resources r ON r.id=m.resource_id
    JOIN public.organizations own ON own.id=r.owner_id
    JOIN public.external_resource_versions v ON v.id=a.resource_version_id AND v.resource_id=r.id
    LEFT JOIN public.external_resource_grants g ON g.id=a.grant_id
      AND g.resource_id=r.id AND g.grantee_id=a.consumer_id
    WHERE a.event_id=v_session.event_id AND a.consumer_id=v_scope.organization_id
      AND a.detached_at IS NULL AND m.state='active' AND r.state='active'
      AND own.status='active' AND r.resource_kind='meeting'
      AND r.provider IN ('zoom','teams','google_meet')
      AND v.resolution_state IN ('recognized','resolved','restricted')
      AND ((r.owner_id=a.consumer_id AND a.grant_id IS NULL) OR
        (r.owner_id<>a.consumer_id AND g.purpose='meeting' AND g.revoked_at IS NULL
          AND g.valid_from<=v_now AND (g.valid_to IS NULL OR g.valid_to>v_now)));
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  -- This is a launch authorization fact, not provider attendance evidence.
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),v_actor,p_session,'meeting.launch.authorized','class_session',p_occurrence,v_now,
      jsonb_build_object('associationId',v_launch.association_id,'meetingId',v_launch.meeting_id,
        'versionId',v_launch.version_id,'consumerId',v_scope.organization_id));
  RETURN QUERY SELECT v_launch.association_id,v_launch.meeting_id,v_launch.resource_id,
    v_launch.version_id,v_launch.owner_id,v_launch.provider,v_launch.canonical_url,v_launch.access_envelope;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.authorize_class_session_meeting_launch(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.authorize_class_session_meeting_launch(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;
