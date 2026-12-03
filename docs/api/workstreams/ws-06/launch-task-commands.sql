-- WS-06 proposed forward commands. Migration allocation and application: WS-00.
-- Existing scope and session authority are reused. No table grants.
CREATE OR REPLACE FUNCTION becomuna_auth.ws06_launch_scope(
  p_organization uuid, p_operation uuid, p_site uuid
) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid;
BEGIN
  SELECT r.id INTO target FROM entity_refs r
  JOIN sites s ON s.id = r.site_id
  JOIN operation_sites l ON l.site_id = s.id
  JOIN operations o ON o.id = l.operation_id
  WHERE r.kind = 'site' AND s.id = p_site AND s.owner_id = p_organization
    AND o.id = p_operation AND o.operator_id = p_organization
    AND l.valid_from <= now() AND (l.valid_to IS NULL OR l.valid_to > now());
  IF target IS NULL OR NOT becomuna_auth.actor_covers(target, 'manage_organization') THEN
    RAISE EXCEPTION 'launch scope denied' USING ERRCODE = '42501';
  END IF;
  RETURN target;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_create_launch(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_id uuid
) RETURNS TABLE(id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE existing launch_workflows%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.ws06_launch_scope(p_organization, p_operation, p_site);
  PERFORM pg_advisory_xact_lock(hashtextextended('ws06:site:' || p_site::text, 0));
  SELECT * INTO existing FROM launch_workflows w WHERE w.id = p_id;
  IF FOUND THEN
    IF existing.owner_id IS DISTINCT FROM p_organization OR
       existing.operation_id IS DISTINCT FROM p_operation OR
       existing.site_id IS DISTINCT FROM p_site THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = '23505';
    END IF;
  ELSE
    IF EXISTS (SELECT 1 FROM launch_workflows w WHERE w.site_id = p_site
      AND w.operation_id = p_operation AND w.state IN ('draft','in_progress')) THEN
      RAISE EXCEPTION 'active launch already exists' USING ERRCODE = '23505';
    END IF;
    INSERT INTO launch_workflows(id, owner_id, operation_id, site_id, state)
      VALUES(p_id, p_organization, p_operation, p_site, 'draft')
      RETURNING * INTO existing;
  END IF;
  RETURN QUERY SELECT existing.id, existing.state;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_create_task(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_launch uuid, p_id uuid, p_title text
) RETURNS TABLE(id uuid, state text, title text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; workflow launch_workflows%ROWTYPE; existing work_tasks%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization, p_operation, p_site);
  SELECT * INTO workflow FROM launch_workflows w WHERE w.id = p_launch
    AND w.owner_id = p_organization AND w.operation_id = p_operation AND w.site_id = p_site FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'launch not found' USING ERRCODE = '42501'; END IF;
  IF p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 200 THEN
    RAISE EXCEPTION 'invalid title' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO existing FROM work_tasks t WHERE t.id = p_id;
  IF FOUND THEN
    IF existing.scope_id IS DISTINCT FROM target OR existing.launch_id IS DISTINCT FROM p_launch
      OR existing.title IS DISTINCT FROM btrim(p_title) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = '23505';
    END IF;
  ELSE
    IF workflow.state NOT IN ('draft','in_progress') THEN
      RAISE EXCEPTION 'launch is closed' USING ERRCODE = '23514';
    END IF;
    INSERT INTO work_tasks(id, scope_id, launch_id, title, state)
      VALUES(p_id, target, p_launch, btrim(p_title), 'pending') RETURNING * INTO existing;
  END IF;
  RETURN QUERY SELECT existing.id, existing.state, existing.title;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_list_tasks(
  p_organization uuid, p_operation uuid, p_site uuid, p_launch uuid,
  p_limit integer, p_after uuid
) RETURNS TABLE(id uuid, state text, title text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid;
BEGIN
  target := becomuna_auth.ws06_launch_scope(p_organization, p_operation, p_site);
  IF NOT EXISTS (SELECT 1 FROM launch_workflows w WHERE w.id = p_launch
    AND w.owner_id = p_organization AND w.operation_id = p_operation AND w.site_id = p_site) THEN
    RAISE EXCEPTION 'launch not found' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT t.id, t.state, t.title FROM work_tasks t
    WHERE t.launch_id = p_launch AND t.scope_id = target AND (p_after IS NULL OR t.id > p_after)
    ORDER BY t.id LIMIT least(greatest(p_limit,1),100);
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_launch_scope(uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_create_launch(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_create_task(uuid,text,uuid,uuid,uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_list_tasks(uuid,uuid,uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_create_launch(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_create_task(uuid,text,uuid,uuid,uuid,uuid,uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_list_tasks(uuid,uuid,uuid,uuid,integer,uuid) TO becomuna_app;

-- All task mutations serialize on the launch row, including dependency creation.
CREATE OR REPLACE FUNCTION becomuna_auth.ws06_add_task_dependency(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_launch uuid, p_task uuid, p_prerequisite uuid, p_id uuid
) RETURNS TABLE(id uuid, task_id uuid, prerequisite_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; existing work_task_dependencies%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization, p_operation, p_site);
  PERFORM 1 FROM launch_workflows w WHERE w.id = p_launch AND w.owner_id = p_organization
    AND w.operation_id = p_operation AND w.site_id = p_site FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'launch not found' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM work_tasks t WHERE t.id = p_task AND t.launch_id = p_launch AND t.scope_id = target)
    OR NOT EXISTS (SELECT 1 FROM work_tasks t WHERE t.id = p_prerequisite AND t.launch_id = p_launch AND t.scope_id = target) THEN
    RAISE EXCEPTION 'task not found' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO existing FROM work_task_dependencies d WHERE d.id = p_id;
  IF FOUND THEN
    IF existing.task_id IS DISTINCT FROM p_task OR existing.prerequisite_id IS DISTINCT FROM p_prerequisite THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = '23505';
    END IF;
    RETURN QUERY SELECT existing.id, existing.task_id, existing.prerequisite_id;
    RETURN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM launch_workflows w WHERE w.id = p_launch AND w.state IN ('draft','in_progress'))
    OR EXISTS (SELECT 1 FROM work_tasks t WHERE t.id = p_task AND t.state NOT IN ('pending','blocked')) THEN
    RAISE EXCEPTION 'task cannot accept prerequisites' USING ERRCODE = '23514';
  END IF;
  IF p_task = p_prerequisite OR EXISTS (
    WITH RECURSIVE upstream(id) AS (
      SELECT p_prerequisite UNION
      SELECT d.prerequisite_id FROM work_task_dependencies d JOIN upstream u ON d.task_id = u.id
    ) SELECT 1 FROM upstream WHERE upstream.id = p_task
  ) THEN RAISE EXCEPTION 'cyclic task dependency' USING ERRCODE = '23514'; END IF;
  INSERT INTO work_task_dependencies(id, task_id, prerequisite_id)
    VALUES(p_id,p_task,p_prerequisite) RETURNING * INTO existing;
  RETURN QUERY SELECT existing.id, existing.task_id, existing.prerequisite_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_complete_task(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_launch uuid, p_task uuid
) RETURNS TABLE(id uuid, state text, title text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; existing work_tasks%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization, p_operation, p_site);
  PERFORM 1 FROM launch_workflows w WHERE w.id = p_launch AND w.owner_id = p_organization
    AND w.operation_id = p_operation AND w.site_id = p_site FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'launch not found' USING ERRCODE = '42501'; END IF;
  SELECT * INTO existing FROM work_tasks t WHERE t.id = p_task AND t.launch_id = p_launch
    AND t.scope_id = target FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'task not found' USING ERRCODE = '42501'; END IF;
  IF existing.state <> 'completed' THEN
    IF existing.state NOT IN ('pending','in_progress','blocked')
      OR NOT EXISTS (SELECT 1 FROM launch_workflows w WHERE w.id = p_launch AND w.state IN ('draft','in_progress'))
      OR EXISTS (SELECT 1 FROM work_task_dependencies d JOIN work_tasks p ON p.id = d.prerequisite_id
        WHERE d.task_id = p_task AND p.state <> 'completed') THEN
      RAISE EXCEPTION 'task prerequisites not satisfied' USING ERRCODE = '23514';
    END IF;
    UPDATE work_tasks t SET state = 'completed' WHERE t.id = p_task RETURNING * INTO existing;
  END IF;
  RETURN QUERY SELECT existing.id, existing.state, existing.title;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_add_task_dependency(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_complete_task(uuid,text,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_add_task_dependency(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_complete_task(uuid,text,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_assign_task(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_launch uuid, p_task uuid, p_assignee uuid, p_expected_assignee uuid
) RETURNS TABLE(id uuid, state text, title text, assignee_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; existing work_tasks%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization, p_operation, p_site);
  PERFORM 1 FROM launch_workflows w WHERE w.id = p_launch AND w.owner_id = p_organization
    AND w.operation_id = p_operation AND w.site_id = p_site FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'launch not found' USING ERRCODE = '42501'; END IF;
  SELECT * INTO existing FROM work_tasks t WHERE t.id = p_task AND t.launch_id = p_launch
    AND t.scope_id = target FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'task not found' USING ERRCODE = '42501'; END IF;
  IF p_assignee IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM role_assignments ra WHERE ra.person_id = p_assignee
      AND ra.revoked_at IS NULL AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.scope_covers(ra.scope_id, target)
  ) THEN RAISE EXCEPTION 'assignee not in scope' USING ERRCODE = '23514'; END IF;
  IF existing.assignee_id IS DISTINCT FROM p_assignee THEN
    IF existing.assignee_id IS DISTINCT FROM p_expected_assignee THEN
      RAISE EXCEPTION 'revision conflict' USING ERRCODE = '40001';
    END IF;
    IF existing.state NOT IN ('pending','in_progress','blocked')
      OR NOT EXISTS (SELECT 1 FROM launch_workflows w WHERE w.id = p_launch AND w.state IN ('draft','in_progress')) THEN
      RAISE EXCEPTION 'task is closed' USING ERRCODE = '23514';
    END IF;
    UPDATE work_tasks t SET assignee_id = p_assignee WHERE t.id = p_task RETURNING * INTO existing;
  END IF;
  RETURN QUERY SELECT existing.id, existing.state, existing.title, existing.assignee_id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_assign_task(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_assign_task(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;

-- Initial site requirement definition and immutable first published version.
-- Organization-wide authoring is intentionally distinct from site evaluation.
CREATE OR REPLACE FUNCTION becomuna_auth.ws06_publish_requirement(
  p_session uuid, p_digest text, p_organization uuid, p_requirement uuid,
  p_version uuid, p_code text, p_title text, p_criterion text
) RETURNS TABLE(id uuid, version_id uuid, state text, revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE existing requirements%ROWTYPE; v requirement_versions%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  IF p_code IS NULL OR p_code !~ '^[a-z][a-z0-9_-]{1,79}$'
    OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 200
    OR p_criterion IS NULL OR char_length(btrim(p_criterion)) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'invalid requirement' USING ERRCODE = '23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ws06:requirement:' || p_organization::text || ':' || p_code, 0));
  SELECT * INTO existing FROM requirements r WHERE r.id = p_requirement;
  IF FOUND THEN
    SELECT * INTO v FROM requirement_versions rv WHERE rv.id = p_version AND rv.requirement_id = p_requirement;
    IF existing.owner_id IS DISTINCT FROM p_organization OR existing.code IS DISTINCT FROM p_code
      OR existing.title IS DISTINCT FROM btrim(p_title) OR v.id IS NULL
      OR v.criteria IS DISTINCT FROM jsonb_build_object('description', btrim(p_criterion)) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = '23505';
    END IF;
  ELSE
    INSERT INTO requirements(id,owner_id,code,title)
      VALUES(p_requirement,p_organization,p_code,btrim(p_title)) RETURNING * INTO existing;
    INSERT INTO requirement_versions(id,requirement_id,revision,criteria,state)
      VALUES(p_version,p_requirement,1,jsonb_build_object('description',btrim(p_criterion)),'published')
      RETURNING * INTO v;
  END IF;
  RETURN QUERY SELECT existing.id,v.id,v.state,v.revision;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_evaluate_requirement(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_version uuid, p_id uuid, p_state text
) RETURNS TABLE(id uuid, requirement_version_id uuid, subject_id uuid, state text, actor_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; actor uuid; existing requirement_evaluations%ROWTYPE;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  -- Only organization managers can make this manual review decision.
  PERFORM becomuna_auth.require_manager(p_organization);
  IF NOT EXISTS (SELECT 1 FROM requirement_versions v JOIN requirements r ON r.id=v.requirement_id
    WHERE v.id=p_version AND r.owner_id=p_organization) THEN
    RAISE EXCEPTION 'requirement not found' USING ERRCODE='42501';
  END IF;
  IF p_state IS NULL OR p_state NOT IN ('pending','unsatisfied') THEN
    RAISE EXCEPTION 'positive decisions require evidence review' USING ERRCODE='23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ws06:evaluation:' || target::text || ':' || p_version::text,0));
  SELECT * INTO existing FROM requirement_evaluations e WHERE e.id=p_id;
  IF FOUND THEN
    IF existing.requirement_version_id IS DISTINCT FROM p_version OR existing.subject_id IS DISTINCT FROM target
      OR existing.actor_id IS DISTINCT FROM actor OR existing.state IS DISTINCT FROM p_state THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM requirement_versions v WHERE v.id=p_version AND v.state='published') THEN
      RAISE EXCEPTION 'requirement is not published' USING ERRCODE='23514';
    END IF;
    INSERT INTO requirement_evaluations(id,requirement_version_id,subject_id,actor_id,state,evaluated_at)
      VALUES(p_id,p_version,target,actor,p_state,clock_timestamp()) RETURNING * INTO existing;
  END IF;
  RETURN QUERY SELECT existing.id,existing.requirement_version_id,existing.subject_id,existing.state,existing.actor_id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_publish_requirement(uuid,text,uuid,uuid,uuid,text,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_evaluate_requirement(uuid,text,uuid,uuid,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_publish_requirement(uuid,text,uuid,uuid,uuid,text,text,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_evaluate_requirement(uuid,text,uuid,uuid,uuid,uuid,uuid,text) TO becomuna_app;

-- Read the actual launch state and task counts; this is not operating authorization.
CREATE OR REPLACE FUNCTION becomuna_auth.ws06_launch_readiness(
  p_organization uuid, p_operation uuid, p_site uuid, p_launch uuid
) RETURNS TABLE(id uuid, state text, total_tasks integer, completed_tasks integer,
  blocked_tasks integer, next_task_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid;
BEGIN
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF NOT EXISTS (SELECT 1 FROM launch_workflows w WHERE w.id=p_launch
    AND w.owner_id=p_organization AND w.operation_id=p_operation AND w.site_id=p_site) THEN
    RAISE EXCEPTION 'launch not found' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT w.id,w.state,
    (SELECT count(*)::integer FROM work_tasks t WHERE t.launch_id=w.id AND t.scope_id=target),
    (SELECT count(*)::integer FROM work_tasks t WHERE t.launch_id=w.id AND t.scope_id=target AND t.state='completed'),
    (SELECT count(*)::integer FROM work_tasks t WHERE t.launch_id=w.id AND t.scope_id=target
      AND (t.state='blocked' OR (t.state IN ('pending','in_progress') AND EXISTS (
        SELECT 1 FROM work_task_dependencies d JOIN work_tasks p ON p.id=d.prerequisite_id
        WHERE d.task_id=t.id AND p.state<>'completed')))),
    (SELECT t.id FROM work_tasks t WHERE t.launch_id=w.id AND t.scope_id=target
      AND t.state IN ('pending','in_progress') AND NOT EXISTS (
        SELECT 1 FROM work_task_dependencies d JOIN work_tasks p ON p.id=d.prerequisite_id
        WHERE d.task_id=t.id AND p.state<>'completed')
      ORDER BY t.due_at NULLS LAST,t.id LIMIT 1)
  FROM launch_workflows w WHERE w.id=p_launch;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_list_requirement_evaluations(
  p_organization uuid, p_operation uuid, p_site uuid, p_version uuid,
  p_limit integer, p_after uuid
) RETURNS TABLE(id uuid, requirement_version_id uuid, subject_id uuid, state text,
  actor_id uuid, evaluated_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid;
BEGIN
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF NOT EXISTS (SELECT 1 FROM requirement_versions v JOIN requirements r ON r.id=v.requirement_id
    WHERE v.id=p_version AND r.owner_id=p_organization) THEN
    RAISE EXCEPTION 'requirement not found' USING ERRCODE='42501';
  END IF;
  RETURN QUERY SELECT e.id,e.requirement_version_id,e.subject_id,e.state,e.actor_id,e.evaluated_at
    FROM requirement_evaluations e WHERE e.subject_id=target AND e.requirement_version_id=p_version
    AND (p_after IS NULL OR e.id>p_after) ORDER BY e.id LIMIT least(greatest(p_limit,1),100);
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_launch_readiness(uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_list_requirement_evaluations(uuid,uuid,uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_launch_readiness(uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_list_requirement_evaluations(uuid,uuid,uuid,uuid,integer,uuid) TO becomuna_app;
