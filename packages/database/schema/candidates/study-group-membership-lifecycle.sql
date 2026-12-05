-- Study Groups stage 2: membership lifecycle candidate.
-- Apply only after study-group-class-lifecycle on an isolated database.
-- Existing roster identities survive leaving or revocation; no row deletion.
-- Adult-only acceptance until the guardian consent owner supplies a purpose-bound
-- collaboration approval contract. Unknown age fails closed.

ALTER TABLE public.study_groups ADD COLUMN capacity integer NOT NULL DEFAULT 20
 CHECK (capacity BETWEEN 1 AND 200);
ALTER TABLE public.study_group_members ADD COLUMN state text NOT NULL DEFAULT 'active'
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

-- Staff may see the authorized roster; learners may only see their own
-- membership and invitation. No names, contact data or guardian details.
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

-- Invitation discovery is specifically scoped to the learner's own enrollment.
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
