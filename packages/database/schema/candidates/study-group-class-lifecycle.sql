-- Study Groups vertical slice, stage 1.
-- Candidate only: do not apply to primary or register as a migration until
-- JOINT-03 allocates the next version and the authenticated scenario passes.
-- Reuses native Classes, active class enrollment and the shared event ledger.
-- No direct table privileges; no parallel Section, calendar, or identity model.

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

-- Only assigned staff see the class-wide group list. Learners see their own
-- already-authorized memberships; discovery/invites must wait for the explicit
-- visibility, membership lifecycle and guardian-consent contract.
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

-- Client-generated deterministic group and event identities provide exact
-- replay without overwriting another actor's command or reopening a group.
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

-- Closure preserves membership, sessions, posts and attendance. Exact replay
-- is distinct from a second close; no implicit calendar cancellation.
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
