-- Canonical Study Groups lifecycle, membership, consent, collaboration and proposals.
-- Structural statements support both fresh compiled schemas and historical upgrades.

CREATE FUNCTION becomuna_auth.study_group_class_context(
 p_session uuid,p_digest text,p_class uuid,p_write boolean
) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; c classes%ROWTYPE; d deployments%ROWTYPE; staff boolean;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO c FROM classes WHERE id=p_class;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF c.id IS NULL OR d.id IS NULL OR NOT EXISTS(
  SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.status='active'
 ) THEN RAISE EXCEPTION 'study group class unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_workspace_operation(d.operation_id);
 staff:=COALESCE(becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'manage_delivery'),false)
  AND EXISTS(SELECT 1 FROM class_staff_assignments a
   WHERE a.class_id=c.id AND a.person_id=actor_id
    AND a.role IN ('teacher','instructor','facilitator')
    AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now()));
 IF staff THEN RETURN true; END IF;
 IF p_write IS DISTINCT FROM false OR NOT EXISTS(
  SELECT 1 FROM class_enrollments ce JOIN enrollments e ON e.id=ce.enrollment_id
  WHERE ce.class_id=c.id AND ce.person_id=actor_id AND ce.state='active'
   AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
   AND e.state='active' AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
   AND c.state='active' AND d.state='active'
   AND (c.starts_at IS NULL OR c.starts_at<=now()) AND (c.ends_at IS NULL OR c.ends_at>now())
   AND (d.starts_at IS NULL OR d.starts_at<=now()) AND (d.ends_at IS NULL OR d.ends_at>now())
 ) THEN RAISE EXCEPTION 'study group class unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN false;
END $$;

CREATE FUNCTION becomuna_auth.list_class_study_groups(
 p_session uuid,p_digest text,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(group_id uuid,class_id uuid,title text,state text,own_member_id uuid,can_manage boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE staff boolean; actor_id uuid:=becomuna_auth.actor();
BEGIN
 staff:=becomuna_auth.study_group_class_context(p_session,p_digest,p_class,false);
 RETURN QUERY
 SELECT g.id,g.class_id,g.title,g.state,CASE WHEN staff THEN NULL::uuid ELSE own.id END,staff
 FROM study_groups g
 LEFT JOIN LATERAL (
  SELECT m.id FROM study_group_members m JOIN class_enrollments ce ON ce.id=m.class_enrollment_id
  JOIN enrollments e ON e.id=ce.enrollment_id
  WHERE m.group_id=g.id AND m.class_id=g.class_id AND ce.class_id=g.class_id
   AND ce.person_id=actor_id AND ce.state='active'
   AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
   AND e.state='active' AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
  ORDER BY m.id LIMIT 1
 ) own ON true
 WHERE g.class_id=p_class AND (staff OR own.id IS NOT NULL)
  AND (p_after IS NULL OR g.id>p_after)
 ORDER BY g.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

CREATE FUNCTION becomuna_auth.create_class_study_group(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_event uuid,p_title text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 c classes%ROWTYPE; d deployments%ROWTYPE; prior domain_events%ROWTYPE; payload jsonb; clean_title text;
BEGIN
 PERFORM becomuna_auth.study_group_class_context(p_session,p_digest,p_class,true);
 clean_title:=btrim(p_title);
 IF p_group IS NULL OR p_event IS NULL OR clean_title IS NULL OR char_length(clean_title) NOT BETWEEN 1 AND 160
 THEN RAISE EXCEPTION 'invalid study group title or identity' USING ERRCODE='check_violation'; END IF;
 -- Serialize creation against the native class and exact replay.
 SELECT * INTO c FROM classes WHERE id=p_class FOR UPDATE;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 payload:=jsonb_build_object('actorId',actor_id,'classId',p_class,'title',clean_title);
 SELECT * INTO prior FROM domain_events de WHERE de.id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='study_group' AND prior.aggregate_id=p_group
   AND prior.event_kind='study_group_created' AND prior.payload=payload
   AND EXISTS(SELECT 1 FROM study_groups g WHERE g.id=p_group AND g.class_id=p_class)
  THEN RETURN p_group; END IF;
  RAISE EXCEPTION 'study group creation replay conflict' USING ERRCODE='unique_violation';
 END IF;
 IF c.state NOT IN ('planned','active') OR d.state NOT IN ('planned','active')
 THEN RAISE EXCEPTION 'class is closed to study group creation' USING ERRCODE='check_violation'; END IF;
 INSERT INTO study_groups(id,class_id,title,state) VALUES(p_group,p_class,clean_title,'active');
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'study_group_created','study_group',p_group,clock_timestamp(),payload);
 RETURN p_group;
END $$;

CREATE FUNCTION becomuna_auth.close_class_study_group(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_event uuid,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 g study_groups%ROWTYPE; prior domain_events%ROWTYPE; payload jsonb; reason text:=btrim(p_reason);
BEGIN
 PERFORM becomuna_auth.study_group_class_context(p_session,p_digest,p_class,true);
 IF p_event IS NULL OR reason IS NULL OR char_length(reason) NOT BETWEEN 1 AND 1000
 THEN RAISE EXCEPTION 'closure reason required' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO g FROM study_groups sg WHERE sg.id=p_group AND sg.class_id=p_class FOR UPDATE;
 IF g.id IS NULL THEN RAISE EXCEPTION 'study group unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 payload:=jsonb_build_object('actorId',actor_id,'classId',p_class,'reason',reason);
 SELECT * INTO prior FROM domain_events de WHERE de.id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='study_group' AND prior.aggregate_id=p_group
   AND prior.event_kind='study_group_closed' AND prior.payload=payload AND g.state='closed'
  THEN RETURN p_group; END IF;
  RAISE EXCEPTION 'study group closure replay conflict' USING ERRCODE='unique_violation';
 END IF;
 IF g.state<>'active' THEN RAISE EXCEPTION 'study group already closed' USING ERRCODE='check_violation'; END IF;
 -- Do not orphan upcoming scheduled sessions. Cancel/reschedule through
 -- the shared calendar lifecycle before closing this group.
 IF EXISTS(SELECT 1 FROM study_group_sessions s JOIN calendar_events e ON e.id=s.event_id
  WHERE s.group_id=g.id AND e.state='scheduled' AND e.ends_at>now())
 THEN RAISE EXCEPTION 'study group has outstanding sessions' USING ERRCODE='check_violation'; END IF;
 UPDATE study_groups SET state='closed' WHERE id=g.id;
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'study_group_closed','study_group',p_group,clock_timestamp(),payload);
 RETURN p_group;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.study_group_class_context(uuid,text,uuid,boolean) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.list_class_study_groups(uuid,text,uuid,integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.create_class_study_group(uuid,text,uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.close_class_study_group(uuid,text,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_class_study_groups(uuid,text,uuid,integer,uuid),
 becomuna_auth.create_class_study_group(uuid,text,uuid,uuid,uuid,text),
 becomuna_auth.close_class_study_group(uuid,text,uuid,uuid,uuid,text) TO becomuna_app;

ALTER TABLE public.study_groups ADD COLUMN IF NOT EXISTS capacity integer NOT NULL DEFAULT 20
 CHECK (capacity BETWEEN 1 AND 200);
ALTER TABLE public.study_group_members ADD COLUMN IF NOT EXISTS state text NOT NULL DEFAULT 'active'
 CHECK (state IN ('invited','active','left','revoked','declined'));

CREATE OR REPLACE FUNCTION becomuna_auth.list_class_study_groups(
 p_session uuid,p_digest text,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(group_id uuid,class_id uuid,title text,state text,own_member_id uuid,can_manage boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE staff boolean; actor_id uuid:=becomuna_auth.actor();
BEGIN
 staff:=becomuna_auth.study_group_class_context(p_session,p_digest,p_class,false);
 RETURN QUERY
 SELECT g.id,g.class_id,g.title,g.state,CASE WHEN staff THEN NULL::uuid ELSE own.id END,staff
 FROM study_groups g
 LEFT JOIN LATERAL (
  SELECT m.id FROM study_group_members m JOIN class_enrollments ce ON ce.id=m.class_enrollment_id
  JOIN enrollments e ON e.id=ce.enrollment_id
  WHERE m.group_id=g.id AND m.state='active' AND m.class_id=g.class_id AND ce.class_id=g.class_id
   AND ce.person_id=actor_id AND ce.state='active'
   AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
   AND e.state='active' AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
  ORDER BY m.id LIMIT 1
 ) own ON true
 WHERE g.class_id=p_class AND (staff OR own.id IS NOT NULL)
  AND (p_after IS NULL OR g.id>p_after)
 ORDER BY g.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

CREATE FUNCTION becomuna_auth.study_group_membership_action(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_enrollment uuid,
 p_member uuid,p_event uuid,p_action text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 staff boolean; g study_groups%ROWTYPE; m study_group_members%ROWTYPE;
 ce class_enrollments%ROWTYPE; prior domain_events%ROWTYPE; payload jsonb;
 next_state text; active_enrollment boolean;
BEGIN
 IF p_action IS NULL OR p_action NOT IN ('invite','accept','decline','leave','revoke')
  OR p_member IS NULL OR p_event IS NULL OR p_enrollment IS NULL
 THEN RAISE EXCEPTION 'invalid membership action' USING ERRCODE='check_violation'; END IF;
 staff:=becomuna_auth.study_group_class_context(p_session,p_digest,p_class,p_action IN ('invite','revoke'));
 SELECT * INTO g FROM study_groups sg WHERE sg.id=p_group AND sg.class_id=p_class FOR UPDATE;
 IF g.id IS NULL THEN RAISE EXCEPTION 'study group unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO ce FROM class_enrollments e WHERE e.id=p_enrollment AND e.class_id=p_class FOR SHARE;
 IF ce.id IS NULL OR (p_action IN ('invite','revoke') AND NOT staff)
  OR (p_action IN ('accept','decline','leave') AND ce.person_id IS DISTINCT FROM actor_id)
 THEN RAISE EXCEPTION 'membership action unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO m FROM study_group_members sm WHERE sm.group_id=g.id AND sm.class_enrollment_id=ce.id FOR UPDATE;
 IF m.id IS NOT NULL AND m.id<>p_member THEN
  RAISE EXCEPTION 'membership identity conflict' USING ERRCODE='unique_violation'; END IF;
 payload:=jsonb_build_object('actorId',actor_id,'classId',p_class,'groupId',p_group,
  'enrollmentId',p_enrollment,'memberId',p_member,'action',p_action);
 SELECT * INTO prior FROM domain_events de WHERE de.id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='study_group_member' AND prior.aggregate_id=p_member
   AND prior.event_kind='study_group_membership_'||p_action AND prior.payload=payload AND m.id=p_member
  THEN RETURN p_member; END IF;
  RAISE EXCEPTION 'membership replay conflict' USING ERRCODE='unique_violation';
 END IF;
 IF g.state<>'active' THEN RAISE EXCEPTION 'group is closed' USING ERRCODE='check_violation'; END IF;
 active_enrollment:=ce.state='active' AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
  AND EXISTS(SELECT 1 FROM enrollments e JOIN classes c ON c.id=ce.class_id
    JOIN deployments d ON d.id=c.deployment_id WHERE e.id=ce.enrollment_id
    AND e.person_id=ce.person_id AND e.state='active' AND e.starts_at<=now()
    AND (e.ends_at IS NULL OR e.ends_at>now()) AND c.state='active' AND d.state='active'
    AND (c.starts_at IS NULL OR c.starts_at<=now()) AND (c.ends_at IS NULL OR c.ends_at>now())
    AND (d.starts_at IS NULL OR d.starts_at<=now()) AND (d.ends_at IS NULL OR d.ends_at>now()));
 IF p_action IN ('invite','accept') AND NOT active_enrollment THEN
  RAISE EXCEPTION 'active class enrollment required' USING ERRCODE='insufficient_privilege'; END IF;
 CASE p_action
 WHEN 'invite' THEN
  IF m.id IS NOT NULL AND m.state NOT IN ('left','revoked','declined') THEN
   RAISE EXCEPTION 'membership already exists' USING ERRCODE='check_violation'; END IF;
  next_state:='invited';
 WHEN 'accept' THEN
  IF m.id IS NULL OR m.state<>'invited' THEN
   RAISE EXCEPTION 'active invitation required' USING ERRCODE='check_violation'; END IF;
  IF NOT EXISTS(SELECT 1 FROM person_operation_profiles pp WHERE pp.person_id=ce.person_id
   AND pp.operation_id=ce.operation_id AND pp.birth_date<=current_date-interval '18 years')
  THEN RAISE EXCEPTION 'verified adult or approved guardian consent required' USING ERRCODE='insufficient_privilege'; END IF;
  IF (SELECT count(*) FROM study_group_members sm WHERE sm.group_id=g.id AND sm.state='active')>=g.capacity
  THEN RAISE EXCEPTION 'study group capacity reached' USING ERRCODE='check_violation'; END IF;
  next_state:='active';
 WHEN 'decline' THEN
  IF m.id IS NULL OR m.state<>'invited' THEN RAISE EXCEPTION 'invitation required' USING ERRCODE='check_violation'; END IF;
  next_state:='declined';
 WHEN 'leave' THEN
  IF m.id IS NULL OR m.state<>'active' THEN RAISE EXCEPTION 'active membership required' USING ERRCODE='check_violation'; END IF;
  next_state:='left';
 WHEN 'revoke' THEN
  IF m.id IS NULL OR m.state NOT IN ('active','invited') THEN
   RAISE EXCEPTION 'active or invited membership required' USING ERRCODE='check_violation'; END IF;
  next_state:='revoked';
 END CASE;
 IF m.id IS NULL THEN
  INSERT INTO study_group_members(id,group_id,class_enrollment_id,class_id,state)
  VALUES(p_member,g.id,ce.id,p_class,next_state);
 ELSE
  UPDATE study_group_members SET state=next_state WHERE id=m.id;
 END IF;
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'study_group_membership_'||p_action,'study_group_member',p_member,clock_timestamp(),payload);
 RETURN p_member;
END $$;

CREATE FUNCTION becomuna_auth.list_study_group_memberships(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(member_id uuid,group_id uuid,enrollment_id uuid,state text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE staff boolean;
BEGIN
 staff:=becomuna_auth.study_group_class_context(p_session,p_digest,p_class,false);
 RETURN QUERY SELECT m.id,m.group_id,m.class_enrollment_id,m.state
 FROM study_group_members m JOIN study_groups g ON g.id=m.group_id
 JOIN class_enrollments ce ON ce.id=m.class_enrollment_id
 WHERE g.id=p_group AND g.class_id=p_class
  AND (staff OR ce.person_id=becomuna_auth.actor())
  AND (p_after IS NULL OR m.id>p_after)
 ORDER BY m.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

CREATE FUNCTION becomuna_auth.list_my_study_group_invitations(
 p_session uuid,p_digest text,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(member_id uuid,group_id uuid,enrollment_id uuid,title text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.study_group_class_context(p_session,p_digest,p_class,false);
 RETURN QUERY SELECT m.id,m.group_id,m.class_enrollment_id,g.title
 FROM study_group_members m JOIN study_groups g ON g.id=m.group_id
 JOIN class_enrollments ce ON ce.id=m.class_enrollment_id
 WHERE g.class_id=p_class AND g.state='active' AND m.state='invited'
  AND ce.person_id=becomuna_auth.actor() AND ce.state='active'
  AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
  AND (p_after IS NULL OR m.id>p_after)
 ORDER BY m.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.study_group_membership_action(uuid,text,uuid,uuid,uuid,uuid,uuid,text),
 becomuna_auth.list_study_group_memberships(uuid,text,uuid,uuid,integer,uuid),
 becomuna_auth.list_my_study_group_invitations(uuid,text,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.study_group_membership_action(uuid,text,uuid,uuid,uuid,uuid,uuid,text),
 becomuna_auth.list_study_group_memberships(uuid,text,uuid,uuid,integer,uuid),
 becomuna_auth.list_my_study_group_invitations(uuid,text,uuid,integer,uuid) TO becomuna_app;

ALTER TABLE public.study_groups ADD COLUMN IF NOT EXISTS guardian_consent_scope_id uuid
 REFERENCES public.consent_scopes(id);

CREATE FUNCTION becomuna_auth.study_group_participation_allowed(p_group uuid,p_enrollment uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS (
  SELECT 1 FROM study_groups g JOIN class_enrollments ce ON ce.class_id=g.class_id
  JOIN classes c ON c.id=g.class_id JOIN deployments d ON d.id=c.deployment_id
  JOIN operations op ON op.id=d.operation_id
  WHERE g.id=p_group AND ce.id=p_enrollment AND (
   EXISTS(SELECT 1 FROM person_operation_profiles pp
    WHERE pp.person_id=ce.person_id AND pp.operation_id=ce.operation_id
    AND pp.birth_date<=current_date-interval '18 years')
   OR EXISTS(
    SELECT 1 FROM consent_scopes cs JOIN entity_refs er ON er.id=cs.scope_id
    JOIN consents decision ON decision.consent_scope_id=cs.id
    JOIN guardian_authorities ga ON ga.guardian_id=decision.actor_id AND ga.dependent_id=decision.subject_id
    WHERE cs.id=g.guardian_consent_scope_id AND er.kind='class' AND er.class_id=g.class_id
     AND cs.controller_id=op.operator_id AND (cs.recipient_id IS NULL OR cs.recipient_id=op.operator_id)
     AND cs.purpose='study_group_participation' AND decision.purpose=cs.purpose
     AND decision.policy_revision=cs.policy_version AND decision.subject_id=ce.person_id
     AND decision.is_current AND decision.decision='granted' AND decision.recorded_at<=now()
     AND (decision.expires_at IS NULL OR decision.expires_at>now())
     AND ga.scope @> '{"instruction":true}'::jsonb AND ga.valid_from<=now()
     AND (ga.valid_to IS NULL OR ga.valid_to>now()) AND ga.revoked_at IS NULL
   )
  )
 )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.study_group_participation_allowed(uuid,uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.bind_study_group_consent_scope(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_scope uuid,p_event uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 g study_groups%ROWTYPE; d deployments%ROWTYPE; op operations%ROWTYPE;
 prior domain_events%ROWTYPE; payload jsonb;
BEGIN
 PERFORM becomuna_auth.study_group_class_context(p_session,p_digest,p_class,true);
 SELECT * INTO g FROM study_groups WHERE id=p_group AND class_id=p_class FOR UPDATE;
 SELECT dep.* INTO d FROM classes c JOIN deployments dep ON dep.id=c.deployment_id WHERE c.id=p_class;
 SELECT * INTO op FROM operations WHERE id=d.operation_id;
 IF g.id IS NULL OR p_event IS NULL OR NOT becomuna_auth.actor_has_organization_permission(op.operator_id,'manage_organization')
 OR NOT EXISTS(SELECT 1 FROM consent_scopes cs JOIN entity_refs er ON er.id=cs.scope_id
 WHERE cs.id=p_scope AND cs.controller_id=op.operator_id
 AND (cs.recipient_id IS NULL OR cs.recipient_id=op.operator_id)
 AND cs.purpose='study_group_participation' AND er.kind='class' AND er.class_id=p_class)
 THEN RAISE EXCEPTION 'approved study group policy unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 payload:=jsonb_build_object('actorId',actor_id,'classId',p_class,'scopeId',p_scope);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='study_group' AND prior.aggregate_id=p_group AND prior.event_kind='study_group_policy_bound'
   AND prior.payload=payload THEN RETURN p_group; END IF;
  RAISE EXCEPTION 'policy binding replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF g.state<>'active' THEN RAISE EXCEPTION 'group closed' USING ERRCODE='check_violation'; END IF;
 UPDATE study_groups SET guardian_consent_scope_id=p_scope WHERE id=g.id;
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'study_group_policy_bound','study_group',p_group,clock_timestamp(),payload);
 RETURN p_group;
END $$;

CREATE FUNCTION becomuna_auth.record_study_group_guardian_consent(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_enrollment uuid,
 p_consent uuid,p_expected_head uuid,p_policy_version text,p_decision text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 g study_groups%ROWTYPE; ce class_enrollments%ROWTYPE; cs consent_scopes%ROWTYPE;
 head consents%ROWTYPE; prior consents%ROWTYPE;
BEGIN
 SELECT * INTO g FROM study_groups WHERE id=p_group AND class_id=p_class FOR SHARE;
 SELECT * INTO ce FROM class_enrollments WHERE id=p_enrollment AND class_id=p_class FOR SHARE;
 SELECT * INTO cs FROM consent_scopes WHERE id=g.guardian_consent_scope_id;
 IF g.id IS NULL OR ce.id IS NULL OR cs.id IS NULL OR p_consent IS NULL
 OR p_decision IS NULL OR p_decision NOT IN ('granted','revoked')
 OR p_policy_version IS DISTINCT FROM cs.policy_version
 OR cs.purpose<>'study_group_participation'
 OR NOT EXISTS(SELECT 1 FROM entity_refs er JOIN operations op ON op.id=ce.operation_id
  WHERE er.id=cs.scope_id AND er.kind='class' AND er.class_id=p_class
   AND op.status='active' AND cs.controller_id=op.operator_id
   AND (cs.recipient_id IS NULL OR cs.recipient_id=op.operator_id))
 THEN RAISE EXCEPTION 'study group consent unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_workspace_operation(ce.operation_id);
 IF NOT ((p_decision='revoked' AND actor_id=ce.person_id) OR EXISTS(
  SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=actor_id AND ga.dependent_id=ce.person_id
   AND ga.scope @> '{"instruction":true}'::jsonb AND ga.valid_from<=now()
   AND (ga.valid_to IS NULL OR ga.valid_to>now()) AND ga.revoked_at IS NULL
 )) THEN RAISE EXCEPTION 'guardian authority unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_decision='granted' AND (g.state<>'active' OR ce.state<>'active'
  OR ce.starts_at>now() OR (ce.ends_at IS NOT NULL AND ce.ends_at<=now())
  OR NOT EXISTS(SELECT 1 FROM enrollments e WHERE e.id=ce.enrollment_id AND e.state='active'
   AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now()))
  OR NOT EXISTS(SELECT 1 FROM study_group_members m WHERE m.group_id=g.id AND m.class_enrollment_id=ce.id AND m.state IN ('invited','active')))
 THEN RAISE EXCEPTION 'active invitation or membership required' USING ERRCODE='check_violation'; END IF;
 PERFORM 1 FROM persons WHERE id=ce.person_id FOR UPDATE;
 SELECT * INTO prior FROM consents WHERE id=p_consent;
 IF prior.id IS NOT NULL THEN
  IF prior.subject_id=ce.person_id AND prior.actor_id=actor_id AND prior.consent_scope_id=cs.id
   AND prior.policy_revision=cs.policy_version AND prior.decision=p_decision
   AND prior.supersedes_id IS NOT DISTINCT FROM p_expected_head THEN RETURN p_consent; END IF;
  RAISE EXCEPTION 'guardian consent replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 SELECT * INTO head FROM consents WHERE subject_id=ce.person_id AND consent_scope_id=cs.id AND is_current FOR UPDATE;
 IF head.id IS DISTINCT FROM p_expected_head THEN RAISE EXCEPTION 'consent head conflict' USING ERRCODE='serialization_failure'; END IF;
 IF p_decision='revoked' AND (head.id IS NULL OR head.decision<>'granted')
 THEN RAISE EXCEPTION 'no active consent to revoke' USING ERRCODE='check_violation'; END IF;
 IF head.id IS NOT NULL THEN UPDATE consents SET is_current=false WHERE id=head.id; END IF;
 INSERT INTO consents(id,subject_id,actor_id,purpose,policy_revision,decision,recorded_at,is_current,consent_scope_id,supersedes_id)
 VALUES(p_consent,ce.person_id,actor_id,cs.purpose,cs.policy_version,p_decision,now(),true,cs.id,head.id);
 RETURN p_consent;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_class_study_groups(
 p_session uuid,p_digest text,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(group_id uuid,class_id uuid,title text,state text,own_member_id uuid,can_manage boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE staff boolean; actor_id uuid:=becomuna_auth.actor();
BEGIN
 staff:=becomuna_auth.study_group_class_context(p_session,p_digest,p_class,false);
 RETURN QUERY
 SELECT g.id,g.class_id,g.title,g.state,CASE WHEN staff THEN NULL::uuid ELSE own.id END,staff
 FROM study_groups g
 LEFT JOIN LATERAL (
  SELECT m.id FROM study_group_members m JOIN class_enrollments ce ON ce.id=m.class_enrollment_id
  JOIN enrollments e ON e.id=ce.enrollment_id
  WHERE m.group_id=g.id AND m.state='active' AND m.class_id=g.class_id AND ce.class_id=g.class_id
   AND ce.person_id=actor_id AND ce.state='active'
   AND becomuna_auth.study_group_participation_allowed(g.id,ce.id)
   AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
   AND e.state='active' AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
  ORDER BY m.id LIMIT 1
 ) own ON true
 WHERE g.class_id=p_class AND (staff OR own.id IS NOT NULL)
  AND (p_after IS NULL OR g.id>p_after)
 ORDER BY g.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.study_group_membership_action(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_enrollment uuid,
 p_member uuid,p_event uuid,p_action text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 staff boolean; g study_groups%ROWTYPE; m study_group_members%ROWTYPE;
 ce class_enrollments%ROWTYPE; prior domain_events%ROWTYPE; payload jsonb;
 next_state text; active_enrollment boolean;
BEGIN
 IF p_action IS NULL OR p_action NOT IN ('invite','accept','decline','leave','revoke')
  OR p_member IS NULL OR p_event IS NULL OR p_enrollment IS NULL
 THEN RAISE EXCEPTION 'invalid membership action' USING ERRCODE='check_violation'; END IF;
 staff:=becomuna_auth.study_group_class_context(p_session,p_digest,p_class,p_action IN ('invite','revoke'));
 SELECT * INTO g FROM study_groups sg WHERE sg.id=p_group AND sg.class_id=p_class FOR UPDATE;
 IF g.id IS NULL THEN RAISE EXCEPTION 'study group unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO ce FROM class_enrollments e WHERE e.id=p_enrollment AND e.class_id=p_class FOR SHARE;
 IF ce.id IS NULL OR (p_action IN ('invite','revoke') AND NOT staff)
  OR (p_action IN ('accept','decline','leave') AND ce.person_id IS DISTINCT FROM actor_id)
 THEN RAISE EXCEPTION 'membership action unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO m FROM study_group_members sm WHERE sm.group_id=g.id AND sm.class_enrollment_id=ce.id FOR UPDATE;
 IF m.id IS NOT NULL AND m.id<>p_member THEN
  RAISE EXCEPTION 'membership identity conflict' USING ERRCODE='unique_violation'; END IF;
 payload:=jsonb_build_object('actorId',actor_id,'classId',p_class,'groupId',p_group,
  'enrollmentId',p_enrollment,'memberId',p_member,'action',p_action);
 SELECT * INTO prior FROM domain_events de WHERE de.id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='study_group_member' AND prior.aggregate_id=p_member
   AND prior.event_kind='study_group_membership_'||p_action AND prior.payload=payload AND m.id=p_member
  THEN RETURN p_member; END IF;
  RAISE EXCEPTION 'membership replay conflict' USING ERRCODE='unique_violation';
 END IF;
 IF g.state<>'active' THEN RAISE EXCEPTION 'group is closed' USING ERRCODE='check_violation'; END IF;
 active_enrollment:=ce.state='active' AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
  AND EXISTS(SELECT 1 FROM enrollments e JOIN classes c ON c.id=ce.class_id
    JOIN deployments d ON d.id=c.deployment_id WHERE e.id=ce.enrollment_id
    AND e.person_id=ce.person_id AND e.state='active' AND e.starts_at<=now()
    AND (e.ends_at IS NULL OR e.ends_at>now()) AND c.state='active' AND d.state='active'
    AND (c.starts_at IS NULL OR c.starts_at<=now()) AND (c.ends_at IS NULL OR c.ends_at>now())
    AND (d.starts_at IS NULL OR d.starts_at<=now()) AND (d.ends_at IS NULL OR d.ends_at>now()));
 IF p_action IN ('invite','accept') AND NOT active_enrollment THEN
  RAISE EXCEPTION 'active class enrollment required' USING ERRCODE='insufficient_privilege'; END IF;
 CASE p_action
 WHEN 'invite' THEN
  IF m.id IS NOT NULL AND m.state NOT IN ('left','revoked','declined') THEN
   RAISE EXCEPTION 'membership already exists' USING ERRCODE='check_violation'; END IF;
  next_state:='invited';
 WHEN 'accept' THEN
  IF m.id IS NULL OR m.state<>'invited' THEN
   RAISE EXCEPTION 'active invitation required' USING ERRCODE='check_violation'; END IF;
  IF NOT becomuna_auth.study_group_participation_allowed(g.id,ce.id)
  THEN RAISE EXCEPTION 'verified adult or approved guardian consent required' USING ERRCODE='insufficient_privilege'; END IF;
  IF (SELECT count(*) FROM study_group_members sm WHERE sm.group_id=g.id AND sm.state='active')>=g.capacity
  THEN RAISE EXCEPTION 'study group capacity reached' USING ERRCODE='check_violation'; END IF;
  next_state:='active';
 WHEN 'decline' THEN
  IF m.id IS NULL OR m.state<>'invited' THEN RAISE EXCEPTION 'invitation required' USING ERRCODE='check_violation'; END IF;
  next_state:='declined';
 WHEN 'leave' THEN
  IF m.id IS NULL OR m.state<>'active' THEN RAISE EXCEPTION 'active membership required' USING ERRCODE='check_violation'; END IF;
  next_state:='left';
 WHEN 'revoke' THEN
  IF m.id IS NULL OR m.state NOT IN ('active','invited') THEN
   RAISE EXCEPTION 'active or invited membership required' USING ERRCODE='check_violation'; END IF;
  next_state:='revoked';
 END CASE;
 IF m.id IS NULL THEN
  INSERT INTO study_group_members(id,group_id,class_enrollment_id,class_id,state)
  VALUES(p_member,g.id,ce.id,p_class,next_state);
 ELSE
  UPDATE study_group_members SET state=next_state WHERE id=m.id;
 END IF;
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'study_group_membership_'||p_action,'study_group_member',p_member,clock_timestamp(),payload);
 RETURN p_member;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.bind_study_group_consent_scope(uuid,text,uuid,uuid,uuid,uuid),
 becomuna_auth.record_study_group_guardian_consent(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.bind_study_group_consent_scope(uuid,text,uuid,uuid,uuid,uuid),
 becomuna_auth.record_study_group_guardian_consent(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text) TO becomuna_app;

CREATE FUNCTION becomuna_auth.list_study_group_guardian_consents(
 p_session uuid,p_digest text,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(member_id uuid,group_id uuid,enrollment_id uuid,dependent_id uuid,
 group_title text,policy_version text,consent_id uuid,decision text,participation_allowed boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest); op_id uuid;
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
 AND EXISTS(SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=actor_id AND ga.dependent_id=ce.person_id
  AND ga.scope @> '{"instruction":true}'::jsonb AND ga.valid_from<=now()
  AND (ga.valid_to IS NULL OR ga.valid_to>now()) AND ga.revoked_at IS NULL)
 AND (p_after IS NULL OR m.id>p_after)
 ORDER BY m.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.list_study_group_guardian_consents(uuid,text,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_study_group_guardian_consents(uuid,text,uuid,integer,uuid) TO becomuna_app;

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

ALTER TABLE public.study_group_posts ADD COLUMN IF NOT EXISTS hidden_at timestamptz;
ALTER TABLE public.study_group_posts ADD COLUMN IF NOT EXISTS hidden_by uuid REFERENCES public.persons(id);
ALTER TABLE public.study_group_posts ADD COLUMN IF NOT EXISTS hidden_reason text;
DO $moderation$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.study_group_posts'::regclass AND conname='study_group_post_moderation_complete') THEN
  ALTER TABLE public.study_group_posts ADD CONSTRAINT study_group_post_moderation_complete
   CHECK ((hidden_at IS NULL AND hidden_by IS NULL AND hidden_reason IS NULL)
   OR (hidden_at IS NOT NULL AND hidden_by IS NOT NULL AND hidden_reason IS NOT NULL));
 END IF;
END $moderation$;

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

ALTER TABLE public.study_group_attendance ADD COLUMN IF NOT EXISTS revision integer NOT NULL DEFAULT 1 CHECK(revision>=1);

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
 becomuna_auth.change_study_group_session(uuid,text,uuid,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz,text),
 becomuna_auth.list_study_group_posts(uuid,text,uuid,uuid,integer,uuid),
 becomuna_auth.create_study_group_post(uuid,text,uuid,uuid,uuid,uuid,text),
 becomuna_auth.hide_study_group_post(uuid,text,uuid,uuid,uuid,uuid,text),
 becomuna_auth.record_study_group_attendance(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,integer,text,text),
 becomuna_auth.list_study_group_attendance(uuid,text,uuid,uuid,uuid,integer,uuid) TO becomuna_app;

ALTER TABLE public.study_groups ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '';
ALTER TABLE public.study_groups ADD COLUMN IF NOT EXISTS group_kind text NOT NULL DEFAULT 'study_circle'
 CHECK (group_kind IN ('study_circle','exam_preparation','tutoring','project_team','peer_learning'));
ALTER TABLE public.study_groups ADD COLUMN IF NOT EXISTS settings_revision integer NOT NULL DEFAULT 1
 CHECK (settings_revision>=1);

CREATE TABLE IF NOT EXISTS public.study_group_creation_requests (
 id uuid PRIMARY KEY,
 created_at timestamptz NOT NULL DEFAULT now(),
 class_id uuid NOT NULL REFERENCES public.classes(id),
 requester_enrollment_id uuid NOT NULL,
 title text NOT NULL CHECK(char_length(btrim(title)) BETWEEN 1 AND 160),
 description text NOT NULL CHECK(char_length(description)<=4000),
 group_kind text NOT NULL CHECK(group_kind IN ('study_circle','exam_preparation','tutoring','project_team','peer_learning')),
 capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 200),
 state text NOT NULL CHECK(state IN ('requested','approved','rejected','withdrawn')),
 group_id uuid UNIQUE,
 decided_by uuid REFERENCES public.persons(id),
 decided_at timestamptz,
 decision_reason text,
 CONSTRAINT study_group_request_enrollment_class FOREIGN KEY(requester_enrollment_id,class_id)
  REFERENCES public.class_enrollments(id,class_id),
 CONSTRAINT study_group_request_group_class FOREIGN KEY(group_id,class_id)
  REFERENCES public.study_groups(id,class_id),
 CONSTRAINT study_group_request_decision CHECK (
  (state='requested' AND group_id IS NULL AND decided_by IS NULL AND decided_at IS NULL AND decision_reason IS NULL)
  OR (state='approved' AND group_id IS NOT NULL AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND decision_reason IS NOT NULL)
  OR (state IN ('rejected','withdrawn') AND group_id IS NULL AND decided_by IS NOT NULL AND decided_at IS NOT NULL AND decision_reason IS NOT NULL)
 )
);
CREATE UNIQUE INDEX IF NOT EXISTS study_group_request_one_pending ON public.study_group_creation_requests(requester_enrollment_id)
 WHERE state='requested';
CREATE INDEX IF NOT EXISTS ix_study_group_creation_requests_class_id ON public.study_group_creation_requests(class_id);
REVOKE ALL ON public.study_group_creation_requests FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.request_study_group_creation(
 p_session uuid,p_digest text,p_class uuid,p_enrollment uuid,p_request uuid,p_event uuid,
 p_title text,p_description text,p_kind text,p_capacity integer
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 prior domain_events%ROWTYPE; payload jsonb; clean_title text:=btrim(p_title);
BEGIN
 PERFORM becomuna_auth.study_group_class_context(p_session,p_digest,p_class,false);
 PERFORM becomuna_auth.require_active_study_enrollment(p_session,p_digest,p_enrollment);
 IF NOT EXISTS(SELECT 1 FROM class_enrollments WHERE id=p_enrollment AND class_id=p_class AND person_id=actor_id)
 THEN RAISE EXCEPTION 'request enrollment unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_request IS NULL OR p_event IS NULL OR clean_title IS NULL OR char_length(clean_title) NOT BETWEEN 1 AND 160
 OR p_description IS NULL OR char_length(p_description)>4000 OR p_kind IS NULL
 OR p_kind NOT IN ('study_circle','exam_preparation','tutoring','project_team','peer_learning')
 OR p_capacity IS NULL OR p_capacity NOT BETWEEN 1 AND 200
 THEN RAISE EXCEPTION 'invalid study group proposal' USING ERRCODE='check_violation'; END IF;
 PERFORM 1 FROM class_enrollments WHERE id=p_enrollment FOR UPDATE;
 payload:=jsonb_build_object('actorId',actor_id,'classId',p_class,'enrollmentId',p_enrollment,
  'title',clean_title,'description',p_description,'groupKind',p_kind,'capacity',p_capacity);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='study_group_creation_request' AND prior.aggregate_id=p_request
   AND prior.event_kind='study_group_creation_requested' AND prior.payload=payload
   AND EXISTS(SELECT 1 FROM study_group_creation_requests WHERE id=p_request AND requester_enrollment_id=p_enrollment)
  THEN RETURN p_request; END IF;
  RAISE EXCEPTION 'study group proposal replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO study_group_creation_requests(id,class_id,requester_enrollment_id,title,description,group_kind,capacity,state)
 VALUES(p_request,p_class,p_enrollment,clean_title,p_description,p_kind,p_capacity,'requested');
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'study_group_creation_requested','study_group_creation_request',p_request,clock_timestamp(),payload);
 RETURN p_request;
END $$;

CREATE FUNCTION becomuna_auth.decide_study_group_creation(
 p_session uuid,p_digest text,p_class uuid,p_request uuid,p_event uuid,p_action text,p_reason text,
 p_group uuid,p_create_event uuid,p_member uuid,p_invite_event uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 staff boolean; req study_group_creation_requests%ROWTYPE; prior domain_events%ROWTYPE; payload jsonb;
BEGIN
 IF p_event IS NULL OR p_action IS NULL OR p_action NOT IN ('approve','reject','withdraw')
 OR btrim(coalesce(p_reason,''))='' OR char_length(p_reason)>1000
 OR (p_action='approve' AND (p_group IS NULL OR p_create_event IS NULL OR p_member IS NULL OR p_invite_event IS NULL))
 OR (p_action<>'approve' AND (p_group IS NOT NULL OR p_create_event IS NOT NULL OR p_member IS NOT NULL OR p_invite_event IS NOT NULL))
 THEN RAISE EXCEPTION 'invalid proposal decision' USING ERRCODE='check_violation'; END IF;
 staff:=becomuna_auth.study_group_class_context(p_session,p_digest,p_class,p_action<>'withdraw');
 SELECT * INTO req FROM study_group_creation_requests WHERE id=p_request AND class_id=p_class FOR UPDATE;
 IF req.id IS NULL OR (p_action<>'withdraw' AND NOT staff)
 OR (p_action='withdraw' AND NOT EXISTS(SELECT 1 FROM class_enrollments ce
  WHERE ce.id=req.requester_enrollment_id AND ce.person_id=actor_id))
 THEN RAISE EXCEPTION 'proposal unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 payload:=jsonb_build_object('actorId',actor_id,'classId',p_class,'action',p_action,'reason',btrim(p_reason),
  'groupId',p_group,'createEventId',p_create_event,'memberId',p_member,'inviteEventId',p_invite_event);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='study_group_creation_request' AND prior.aggregate_id=p_request
   AND prior.event_kind='study_group_creation_'||p_action AND prior.payload=payload THEN RETURN p_request; END IF;
  RAISE EXCEPTION 'proposal decision replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF req.state<>'requested' THEN RAISE EXCEPTION 'proposal already decided' USING ERRCODE='check_violation'; END IF;
 IF p_action='approve' THEN
  PERFORM becomuna_auth.create_class_study_group(p_session,p_digest,p_class,p_group,p_create_event,req.title);
  UPDATE study_groups SET description=req.description,group_kind=req.group_kind,capacity=req.capacity WHERE id=p_group;
  PERFORM becomuna_auth.study_group_membership_action(p_session,p_digest,p_class,p_group,req.requester_enrollment_id,p_member,p_invite_event,'invite');
 END IF;
 UPDATE study_group_creation_requests SET state=CASE p_action WHEN 'approve' THEN 'approved' WHEN 'reject' THEN 'rejected' ELSE 'withdrawn' END,
  group_id=p_group,decided_by=actor_id,decided_at=clock_timestamp(),decision_reason=btrim(p_reason) WHERE id=req.id;
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'study_group_creation_'||p_action,'study_group_creation_request',p_request,clock_timestamp(),payload);
 RETURN p_request;
END $$;

CREATE FUNCTION becomuna_auth.list_study_group_creation_requests(
 p_session uuid,p_digest text,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(request_id uuid,enrollment_id uuid,title text,description text,group_kind text,capacity integer,state text,group_id uuid,decision_reason text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE staff boolean;
BEGIN
 staff:=becomuna_auth.study_group_class_context(p_session,p_digest,p_class,false);
 RETURN QUERY SELECT req.id,req.requester_enrollment_id,req.title,req.description,req.group_kind,req.capacity,req.state,req.group_id,req.decision_reason
 FROM study_group_creation_requests req JOIN class_enrollments ce ON ce.id=req.requester_enrollment_id
 WHERE req.class_id=p_class AND (staff OR ce.person_id=becomuna_auth.actor())
 AND (p_after IS NULL OR req.id>p_after)
 ORDER BY req.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

CREATE FUNCTION becomuna_auth.update_study_group_settings(
 p_session uuid,p_digest text,p_class uuid,p_group uuid,p_event uuid,p_expected_revision integer,
 p_title text,p_description text,p_kind text,p_capacity integer
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid:=becomuna_auth.require_command_actor(p_session,p_digest);
 g study_groups%ROWTYPE; prior domain_events%ROWTYPE; payload jsonb;
BEGIN
 PERFORM becomuna_auth.study_group_class_context(p_session,p_digest,p_class,true);
 SELECT * INTO g FROM study_groups WHERE id=p_group AND class_id=p_class FOR UPDATE;
 IF g.id IS NULL THEN RAISE EXCEPTION 'group unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_event IS NULL OR p_expected_revision IS NULL OR p_expected_revision<1
 OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 160
 OR p_description IS NULL OR char_length(p_description)>4000 OR p_kind IS NULL
 OR p_kind NOT IN ('study_circle','exam_preparation','tutoring','project_team','peer_learning')
 OR p_capacity IS NULL OR p_capacity NOT BETWEEN 1 AND 200
 THEN RAISE EXCEPTION 'invalid group settings' USING ERRCODE='check_violation'; END IF;
 payload:=jsonb_build_object('actorId',actor_id,'classId',p_class,'expectedRevision',p_expected_revision,
  'title',btrim(p_title),'description',p_description,'groupKind',p_kind,'capacity',p_capacity);
 SELECT * INTO prior FROM domain_events WHERE id=p_event;
 IF prior.id IS NOT NULL THEN
  IF prior.aggregate_type='study_group' AND prior.aggregate_id=p_group AND prior.event_kind='study_group_settings_changed'
   AND prior.payload=payload THEN RETURN p_group; END IF;
  RAISE EXCEPTION 'group settings replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF g.settings_revision<>p_expected_revision THEN RAISE EXCEPTION 'group settings revision conflict' USING ERRCODE='serialization_failure'; END IF;
 IF g.state<>'active' OR p_capacity<(SELECT count(*) FROM study_group_members m WHERE m.group_id=g.id AND m.state='active')
 THEN RAISE EXCEPTION 'closed group or capacity below retained memberships' USING ERRCODE='check_violation'; END IF;
 UPDATE study_groups SET title=btrim(p_title),description=p_description,group_kind=p_kind,capacity=p_capacity,
  settings_revision=g.settings_revision+1 WHERE id=g.id;
 INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(p_event,'study_group_settings_changed','study_group',p_group,clock_timestamp(),payload);
 RETURN p_group;
END $$;

CREATE FUNCTION becomuna_auth.get_study_group_detail(
 p_session uuid,p_digest text,p_class uuid,p_group uuid
) RETURNS TABLE(group_id uuid,class_id uuid,title text,description text,group_kind text,capacity integer,state text,
 settings_revision integer,active_members integer,can_manage boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE staff boolean;
BEGIN
 staff:=becomuna_auth.study_group_access(p_session,p_digest,p_class,p_group,false,false);
 RETURN QUERY SELECT g.id,g.class_id,g.title,g.description,g.group_kind,g.capacity,g.state,g.settings_revision,
  (SELECT count(*)::integer FROM study_group_members m WHERE m.group_id=g.id AND m.state='active'),staff
 FROM study_groups g WHERE g.id=p_group AND g.class_id=p_class;
END $$;

CREATE FUNCTION becomuna_auth.list_study_group_calendars(
 p_session uuid,p_digest text,p_class uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(calendar_id uuid,name text,timezone text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.study_group_class_context(p_session,p_digest,p_class,true);
 RETURN QUERY SELECT cal.id,cal.name,cal.timezone FROM calendars cal
 JOIN deployments d ON d.operation_id=cal.operation_id JOIN classes c ON c.deployment_id=d.id
 WHERE c.id=p_class AND (p_after IS NULL OR cal.id>p_after)
 ORDER BY cal.id LIMIT greatest(1,least(coalesce(p_limit,50),100));
END $$;

REVOKE ALL ON FUNCTION
 becomuna_auth.request_study_group_creation(uuid,text,uuid,uuid,uuid,uuid,text,text,text,integer),
 becomuna_auth.decide_study_group_creation(uuid,text,uuid,uuid,uuid,text,text,uuid,uuid,uuid,uuid),
 becomuna_auth.list_study_group_creation_requests(uuid,text,uuid,integer,uuid),
 becomuna_auth.update_study_group_settings(uuid,text,uuid,uuid,uuid,integer,text,text,text,integer),
 becomuna_auth.get_study_group_detail(uuid,text,uuid,uuid),
 becomuna_auth.list_study_group_calendars(uuid,text,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
 becomuna_auth.request_study_group_creation(uuid,text,uuid,uuid,uuid,uuid,text,text,text,integer),
 becomuna_auth.decide_study_group_creation(uuid,text,uuid,uuid,uuid,text,text,uuid,uuid,uuid,uuid),
 becomuna_auth.list_study_group_creation_requests(uuid,text,uuid,integer,uuid),
 becomuna_auth.update_study_group_settings(uuid,text,uuid,uuid,uuid,integer,text,text,text,integer),
 becomuna_auth.get_study_group_detail(uuid,text,uuid,uuid),
 becomuna_auth.list_study_group_calendars(uuid,text,uuid,integer,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.get_study_group_creation_request(
 p_session uuid,p_digest text,p_class uuid,p_request uuid
) RETURNS TABLE(request_id uuid,enrollment_id uuid,state text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE staff boolean;
BEGIN
 staff:=becomuna_auth.study_group_class_context(p_session,p_digest,p_class,false);
 RETURN QUERY SELECT req.id,req.requester_enrollment_id,req.state
 FROM study_group_creation_requests req JOIN class_enrollments ce ON ce.id=req.requester_enrollment_id
 WHERE req.id=p_request AND req.class_id=p_class AND (staff OR ce.person_id=becomuna_auth.actor());
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.get_study_group_creation_request(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.get_study_group_creation_request(uuid,text,uuid,uuid) TO becomuna_app;

COMMENT ON TABLE public.study_group_creation_requests IS 'Learner study group proposal and staff decision';
