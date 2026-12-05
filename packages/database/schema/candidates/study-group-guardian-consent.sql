-- Study Groups stage 3: purpose-bound guardian approval.
-- Candidate only; requires class lifecycle and membership lifecycle candidates.
-- The organization must provision an approved immutable consent scope with
-- purpose study_group_participation and an exact class reference before
-- enabling minors. Enrollment or a generic guardian relationship is not consent.
ALTER TABLE public.study_groups ADD COLUMN guardian_consent_scope_id uuid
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

-- Binding an existing approved policy is an institutional decision. A class
-- facilitator cannot invent a policy or authorize a dependent.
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

-- The guardian acts in their own authenticated context, naming the dependent
-- enrollment explicitly. The policy version must match the approved scope.
-- Revocation replaces the current immutable consent head, not the membership.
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

-- Guardian self-context queue: only active, explicitly authorized dependents
-- with a group invitation or membership; no peer roster or post disclosure.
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
