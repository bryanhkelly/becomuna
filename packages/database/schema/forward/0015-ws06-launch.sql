-- WS-06 launch, task, requirement, qualification, and website commands.
-- Existing scope and session authority are reused. No table grants.
ALTER TABLE website_go_links ADD COLUMN IF NOT EXISTS expires_at timestamptz;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_launch_scope(
  p_organization uuid, p_operation uuid, p_site uuid
) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid;
BEGIN
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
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

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_record_event(
  p_session uuid, p_scope uuid, p_action text, p_object_type text,
  p_object_id uuid, p_details jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE event_id uuid;
BEGIN
  event_id := gen_random_uuid();
  INSERT INTO audit_events(
    id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id
  ) VALUES(
    event_id,becomuna_auth.actor(),p_scope,p_action,p_object_type,p_object_id,
    clock_timestamp(),p_details,p_session
  );
  RETURN event_id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_record_event(uuid,uuid,text,text,uuid,jsonb) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_create_launch(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_id uuid
) RETURNS TABLE(id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; existing launch_workflows%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization, p_operation, p_site);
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
    PERFORM becomuna_auth.ws06_record_event(
      p_session,target,'launch.created','launch_workflow',existing.id,
      jsonb_build_object('state',existing.state,'siteId',p_site,'operationId',p_operation)
    );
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
    UPDATE launch_workflows w SET state='in_progress'
    WHERE w.id=p_launch AND w.state='draft';
    PERFORM becomuna_auth.ws06_record_event(
      p_session,target,'launch_task.created','work_task',existing.id,
      jsonb_build_object('launchId',p_launch,'title',existing.title,'state',existing.state)
    );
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
  PERFORM becomuna_auth.ws06_record_event(
    p_session,target,'launch_task_dependency.created','work_task',p_task,
    jsonb_build_object('dependencyId',existing.id,'prerequisiteId',existing.prerequisite_id)
  );
  RETURN QUERY SELECT existing.id, existing.task_id, existing.prerequisite_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_complete_task(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_launch uuid, p_task uuid
) RETURNS TABLE(id uuid, state text, title text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; previous_state text; existing work_tasks%ROWTYPE;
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
    previous_state := existing.state;
    UPDATE work_tasks t SET state = 'completed' WHERE t.id = p_task RETURNING * INTO existing;
    PERFORM becomuna_auth.ws06_record_event(
      p_session,target,'launch_task.completed','work_task',existing.id,
      jsonb_build_object('previousState',previous_state,'state',existing.state)
    );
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
    PERFORM becomuna_auth.ws06_record_event(
      p_session,target,'launch_task.assignee_changed','work_task',existing.id,
      jsonb_build_object(
        'previousAssigneeId',p_expected_assignee,
        'assigneeId',existing.assignee_id
      )
    );
  END IF;
  RETURN QUERY SELECT existing.id, existing.state, existing.title, existing.assignee_id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_assign_task(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_assign_task(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;

-- Initial site requirement definition and immutable first published version.
-- Organization-wide authoring is intentionally distinct from site evaluation.
CREATE OR REPLACE FUNCTION becomuna_auth.ws06_publish_requirement(
  p_session uuid, p_digest text, p_organization uuid, p_requirement uuid,
  p_version uuid, p_code text, p_title text, p_criterion text
) RETURNS TABLE(id uuid, version_id uuid, state text, revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE existing requirements%ROWTYPE; v requirement_versions%ROWTYPE; scope_ref uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  IF p_code IS NULL OR p_code !~ '^[a-z][a-z0-9_-]{1,79}$'
    OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 200
    OR p_criterion IS NULL OR char_length(btrim(p_criterion)) NOT BETWEEN 1 AND 2000 THEN
    RAISE EXCEPTION 'invalid requirement' USING ERRCODE = '23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ws06:requirement:' || p_organization::text || ':' || p_code, 0));
  SELECT r.id INTO scope_ref FROM entity_refs r
  WHERE r.kind='organization' AND r.organization_id=p_organization;
  SELECT * INTO existing FROM requirements r
  WHERE r.owner_id=p_organization AND r.code=p_code;
  IF FOUND THEN
    IF existing.title IS DISTINCT FROM btrim(p_title) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = '23505';
    END IF;
    SELECT * INTO v FROM requirement_versions rv WHERE rv.id=p_version;
    IF FOUND THEN
      IF v.requirement_id IS DISTINCT FROM existing.id
        OR v.criteria IS DISTINCT FROM jsonb_build_object('description', btrim(p_criterion)) THEN
        RAISE EXCEPTION 'payload conflict' USING ERRCODE = '23505';
      END IF;
      RETURN QUERY SELECT existing.id,v.id,v.state,v.revision;
      RETURN;
    END IF;
    INSERT INTO requirement_versions(id,requirement_id,revision,criteria,state)
    VALUES(
      p_version,existing.id,
      (SELECT coalesce(max(rv.revision),0)+1 FROM requirement_versions rv WHERE rv.requirement_id=existing.id),
      jsonb_build_object('description',btrim(p_criterion)),'published'
    ) RETURNING * INTO v;
  ELSE
    IF EXISTS (SELECT 1 FROM requirements r WHERE r.id=p_requirement) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
    INSERT INTO requirements(id,owner_id,code,title)
      VALUES(p_requirement,p_organization,p_code,btrim(p_title)) RETURNING * INTO existing;
    INSERT INTO requirement_versions(id,requirement_id,revision,criteria,state)
      VALUES(p_version,p_requirement,1,jsonb_build_object('description',btrim(p_criterion)),'published')
      RETURNING * INTO v;
  END IF;
  PERFORM becomuna_auth.ws06_record_event(
    p_session,scope_ref,'site_requirement.published','requirement_version',v.id,
    jsonb_build_object('requirementId',existing.id,'revision',v.revision,'state',v.state)
  );
  RETURN QUERY SELECT existing.id,v.id,v.state,v.revision;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_evaluate_requirement(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_version uuid, p_id uuid, p_state text, p_documents uuid[]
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
  IF p_state IS NULL OR p_state NOT IN ('pending','satisfied','unsatisfied','waived','expired') THEN
    RAISE EXCEPTION 'invalid requirement evaluation' USING ERRCODE='23514';
  END IF;
  IF p_state='satisfied' AND coalesce(array_length(p_documents,1),0)=0 THEN
    RAISE EXCEPTION 'satisfied requirement requires evidence' USING ERRCODE='23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM unnest(coalesce(p_documents,ARRAY[]::uuid[])) d(document_id)
    WHERE NOT EXISTS (
      SELECT 1 FROM document_versions dv
      JOIN documents document ON document.id=dv.document_id
      WHERE dv.id=d.document_id AND document.owner_id=p_organization
    )
  ) THEN
    RAISE EXCEPTION 'evidence document not found' USING ERRCODE='23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ws06:evaluation:' || target::text || ':' || p_version::text,0));
  SELECT * INTO existing FROM requirement_evaluations e WHERE e.id=p_id;
  IF FOUND THEN
    IF existing.requirement_version_id IS DISTINCT FROM p_version OR existing.subject_id IS DISTINCT FROM target
      OR existing.actor_id IS DISTINCT FROM actor OR existing.state IS DISTINCT FROM p_state
      OR ARRAY(
        SELECT evidence.document_version_id
        FROM requirement_evidence evidence
        WHERE evidence.evaluation_id=existing.id
        ORDER BY evidence.document_version_id
      ) IS DISTINCT FROM ARRAY(
        SELECT value
        FROM unnest(coalesce(p_documents,ARRAY[]::uuid[])) value
        ORDER BY value
      )
    THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM requirement_versions v WHERE v.id=p_version AND v.state='published') THEN
      RAISE EXCEPTION 'requirement is not published' USING ERRCODE='23514';
    END IF;
    INSERT INTO requirement_evaluations(id,requirement_version_id,subject_id,actor_id,state,evaluated_at)
      VALUES(p_id,p_version,target,actor,p_state,clock_timestamp()) RETURNING * INTO existing;
    INSERT INTO requirement_evidence(evaluation_id,document_version_id,id)
    SELECT existing.id,d.document_id,gen_random_uuid()
    FROM unnest(coalesce(p_documents,ARRAY[]::uuid[])) d(document_id);
    PERFORM becomuna_auth.ws06_record_event(
      p_session,target,'site_requirement.evaluated','requirement_evaluation',existing.id,
      jsonb_build_object(
        'requirementVersionId',existing.requirement_version_id,
        'state',existing.state,
        'documentVersionIds',to_jsonb(coalesce(p_documents,ARRAY[]::uuid[]))
      )
    );
  END IF;
  RETURN QUERY SELECT existing.id,existing.requirement_version_id,existing.subject_id,existing.state,existing.actor_id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_publish_requirement(uuid,text,uuid,uuid,uuid,text,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_evaluate_requirement(uuid,text,uuid,uuid,uuid,uuid,uuid,text,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_publish_requirement(uuid,text,uuid,uuid,uuid,text,text,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_evaluate_requirement(uuid,text,uuid,uuid,uuid,uuid,uuid,text,uuid[]) TO becomuna_app;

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

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_list_task_history(
  p_organization uuid, p_operation uuid, p_site uuid, p_launch uuid,
  p_limit integer, p_after uuid
) RETURNS TABLE(
  id uuid, task_id uuid, action text, actor_id uuid, occurred_at timestamptz,
  details jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid;
BEGIN
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF NOT EXISTS (
    SELECT 1 FROM launch_workflows w
    WHERE w.id=p_launch AND w.owner_id=p_organization
      AND w.operation_id=p_operation AND w.site_id=p_site
  ) THEN
    RAISE EXCEPTION 'launch not found' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
  SELECT e.id,e.object_id,e.action,e.actor_id,e.occurred_at,e.details
  FROM audit_events e
  JOIN work_tasks t ON t.id=e.object_id
  WHERE e.scope_id=target AND t.launch_id=p_launch
    AND e.object_type='work_task'
    AND (p_after IS NULL OR e.id>p_after)
  ORDER BY e.id
  LIMIT least(greatest(p_limit,1),100);
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_list_task_history(uuid,uuid,uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_list_task_history(uuid,uuid,uuid,uuid,integer,uuid) TO becomuna_app;

INSERT INTO website_templates(id,code,name) VALUES
  ('f6000000-0000-4000-8000-000000000001','community-center','Community Center'),
  ('f6000000-0000-4000-8000-000000000002','licensed-school','Licensed School'),
  ('f6000000-0000-4000-8000-000000000003','learning-program','Learning Program'),
  ('f6000000-0000-4000-8000-000000000004','adult-learning','Adult Learning'),
  ('f6000000-0000-4000-8000-000000000005','older-adult-learning','Older Adult Learning'),
  ('f6000000-0000-4000-8000-000000000006','virtual-site','Virtual Site'),
  ('f6000000-0000-4000-8000-000000000007','interest-event','Interest Event')
ON CONFLICT (code) DO NOTHING;

INSERT INTO website_template_versions(id,template_id,revision,contract,state)
SELECT md5(t.id::text || ':contract:v1')::uuid,t.id,1,
  jsonb_build_object(
    'code',t.code,
    'version',1,
    'requiredSlots',ARRAY['identity','about','programs','audiences','contact','actions']
  ),
  'published'
FROM website_templates t
WHERE t.id BETWEEN 'f6000000-0000-4000-8000-000000000001'::uuid
  AND 'f6000000-0000-4000-8000-000000000007'::uuid
ON CONFLICT (template_id,revision) DO NOTHING;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_list_website_templates()
RETURNS TABLE(id uuid, code text, name text, version_id uuid, contract jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
  SELECT t.id,t.code,t.name,v.id,v.contract
  FROM website_templates t
  JOIN website_template_versions v ON v.template_id=t.id
  WHERE v.state='published'
  ORDER BY t.code
$$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_list_website_templates() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_list_website_templates() TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_publish_brand(
  p_session uuid, p_digest text, p_organization uuid, p_brand uuid,
  p_version uuid, p_name text, p_tokens jsonb, p_parent uuid
) RETURNS TABLE(id uuid, version_id uuid, revision integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE brand brands%ROWTYPE; version brand_versions%ROWTYPE; scope_ref uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  IF btrim(coalesce(p_name,''))='' OR coalesce(p_tokens,'null'::jsonb)='null'::jsonb THEN
    RAISE EXCEPTION 'invalid brand' USING ERRCODE='23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ws06:brand:' || p_organization::text || ':' || p_name,0));
  SELECT * INTO brand FROM brands WHERE owner_id=p_organization AND name=btrim(p_name);
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM brands b WHERE b.id=p_brand) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
    INSERT INTO brands(id,owner_id,name) VALUES(p_brand,p_organization,btrim(p_name)) RETURNING * INTO brand;
  END IF;
  SELECT * INTO version FROM brand_versions bv WHERE bv.id=p_version;
  IF FOUND THEN
    IF version.brand_id IS DISTINCT FROM brand.id
      OR version.tokens IS DISTINCT FROM p_tokens OR version.parent_version_id IS DISTINCT FROM p_parent THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1 FROM brand_versions bv
      WHERE bv.id=p_parent AND bv.brand_id=brand.id AND bv.state='published'
    ) IS DISTINCT FROM (p_parent IS NOT NULL) THEN
      RAISE EXCEPTION 'invalid brand predecessor' USING ERRCODE='23514';
    END IF;
    INSERT INTO brand_versions(id,brand_id,revision,parent_version_id,tokens,state)
    VALUES(
      p_version,brand.id,
      (SELECT coalesce(max(bv.revision),0)+1 FROM brand_versions bv WHERE bv.brand_id=brand.id),
      p_parent,p_tokens,'published'
    ) RETURNING * INTO version;
    SELECT r.id INTO scope_ref FROM entity_refs r
    WHERE r.kind='organization' AND r.organization_id=p_organization;
    PERFORM becomuna_auth.ws06_record_event(
      p_session,scope_ref,'brand_version.published','brand_version',version.id,
      jsonb_build_object('brandId',brand.id,'revision',version.revision,'tokens',version.tokens)
    );
  END IF;
  RETURN QUERY SELECT brand.id,version.id,version.revision,version.state;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_create_website(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_website uuid, p_binding uuid, p_name text
) RETURNS TABLE(id uuid, state text, site_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; existing websites%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF btrim(coalesce(p_name,''))='' THEN
    RAISE EXCEPTION 'invalid website' USING ERRCODE='23514';
  END IF;
  SELECT * INTO existing FROM websites w WHERE w.id=p_website;
  IF FOUND THEN
    IF existing.owner_id IS DISTINCT FROM p_organization OR existing.name IS DISTINCT FROM btrim(p_name)
      OR NOT EXISTS (
        SELECT 1 FROM website_bindings WHERE website_id=existing.id AND entity_id=target
      ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
  ELSE
    INSERT INTO websites(id,owner_id,name,status)
    VALUES(p_website,p_organization,btrim(p_name),'draft') RETURNING * INTO existing;
    INSERT INTO website_bindings(id,website_id,entity_id) VALUES(p_binding,p_website,target);
    PERFORM becomuna_auth.ws06_record_event(
      p_session,target,'website.created','website',existing.id,
      jsonb_build_object('siteId',p_site,'state',existing.status)
    );
  END IF;
  RETURN QUERY SELECT existing.id,existing.status,p_site;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_create_website_revision(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_website uuid, p_revision_id uuid, p_template_version uuid,
  p_brand_version uuid, p_content jsonb
) RETURNS TABLE(id uuid, revision integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; existing website_revisions%ROWTYPE; template website_template_versions%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF NOT EXISTS (
    SELECT 1 FROM websites w JOIN website_bindings b ON b.website_id=w.id
    WHERE w.id=p_website AND w.owner_id=p_organization AND b.entity_id=target
  ) THEN
    RAISE EXCEPTION 'website not found' USING ERRCODE='42501';
  END IF;
  SELECT * INTO template FROM website_template_versions v
  WHERE v.id=p_template_version AND v.state='published';
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM brand_versions bv JOIN brands b ON b.id=bv.brand_id
    WHERE bv.id=p_brand_version AND bv.state='published' AND b.owner_id=p_organization
  ) OR coalesce(p_content,'null'::jsonb)='null'::jsonb THEN
    RAISE EXCEPTION 'invalid website revision inputs' USING ERRCODE='23514';
  END IF;
  IF p_content ? 'siteStory' AND (
    (p_content->'siteStory'->>'consentId') IS NULL
    OR (p_content->'siteStory'->>'consentId') !~
      '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$'
    OR NOT EXISTS (
      SELECT 1 FROM consents c
      JOIN consent_scopes scope ON scope.id=c.consent_scope_id
      WHERE c.id=(p_content->'siteStory'->>'consentId')::uuid
        AND c.decision='granted' AND c.is_current
        AND scope.controller_id=p_organization
        AND c.subject_id::text=(p_content->'siteStory'->>'subjectId')
        AND c.purpose IN ('site_story','website_publication')
        AND (c.expires_at IS NULL OR c.expires_at>clock_timestamp())
    )
  ) THEN
    RAISE EXCEPTION 'site story requires current publication consent' USING ERRCODE='23514';
  END IF;
  PERFORM 1 FROM websites w WHERE w.id=p_website FOR UPDATE;
  SELECT * INTO existing FROM website_revisions r WHERE r.id=p_revision_id;
  IF FOUND THEN
    IF existing.website_id IS DISTINCT FROM p_website
      OR existing.template_version_id IS DISTINCT FROM p_template_version
      OR existing.brand_version_id IS DISTINCT FROM p_brand_version
      OR existing.content IS DISTINCT FROM p_content THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
  ELSE
    INSERT INTO website_revisions(
      id,website_id,revision,template_version_id,brand_version_id,content,state
    ) VALUES(
      p_revision_id,p_website,
      (SELECT coalesce(max(r.revision),0)+1 FROM website_revisions r WHERE r.website_id=p_website),
      p_template_version,p_brand_version,p_content,'draft'
    ) RETURNING * INTO existing;
    PERFORM becomuna_auth.ws06_record_event(
      p_session,target,'website_revision.created','website_revision',existing.id,
      jsonb_build_object('websiteId',p_website,'revision',existing.revision)
    );
  END IF;
  RETURN QUERY SELECT existing.id,existing.revision,existing.state;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_grant_website_preview(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_website uuid, p_revision_id uuid, p_grant uuid,
  p_token_digest text, p_grantee uuid, p_expires_at timestamptz
) RETURNS TABLE(id uuid, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; existing website_preview_grants%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF NOT EXISTS (
    SELECT 1 FROM website_revisions r JOIN website_bindings b ON b.website_id=r.website_id
    JOIN websites w ON w.id=r.website_id
    WHERE r.id=p_revision_id AND w.id=p_website AND w.owner_id=p_organization
      AND b.entity_id=target AND r.state='draft'
  ) OR p_expires_at<=clock_timestamp()
    OR num_nonnulls(p_token_digest,p_grantee)<>1 THEN
    RAISE EXCEPTION 'invalid preview grant' USING ERRCODE='23514';
  END IF;
  SELECT * INTO existing FROM website_preview_grants g WHERE g.id=p_grant;
  IF FOUND THEN
    IF existing.website_revision_id IS DISTINCT FROM p_revision_id
      OR existing.token_digest IS DISTINCT FROM p_token_digest
      OR existing.grantee_id IS DISTINCT FROM p_grantee
      OR existing.expires_at IS DISTINCT FROM p_expires_at THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
  ELSE
    INSERT INTO website_preview_grants(
      id,website_revision_id,grantee_id,token_digest,expires_at
    ) VALUES(p_grant,p_revision_id,p_grantee,p_token_digest,p_expires_at)
    RETURNING * INTO existing;
  END IF;
  RETURN QUERY SELECT existing.id,existing.expires_at;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_publish_website_form(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_website uuid, p_form uuid, p_version uuid, p_kind text,
  p_configuration jsonb, p_consent_text text
) RETURNS TABLE(id uuid, version_id uuid, revision integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; form website_forms%ROWTYPE; version website_form_versions%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF p_kind NOT IN ('inquiry','interest','registration','application','contact','other')
    OR coalesce(p_configuration,'null'::jsonb)='null'::jsonb THEN
    RAISE EXCEPTION 'invalid website form' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM websites w JOIN website_bindings b ON b.website_id=w.id
    WHERE w.id=p_website AND w.owner_id=p_organization AND b.entity_id=target
  ) THEN
    RAISE EXCEPTION 'website not found' USING ERRCODE='42501';
  END IF;
  SELECT * INTO form FROM website_forms f WHERE f.id=p_form;
  IF NOT FOUND THEN
    INSERT INTO website_forms(id,website_id,kind,configuration,state)
    VALUES(p_form,p_website,p_kind,p_configuration,'active') RETURNING * INTO form;
  ELSIF form.website_id IS DISTINCT FROM p_website OR form.kind IS DISTINCT FROM p_kind THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
  END IF;
  SELECT * INTO version FROM website_form_versions v WHERE v.id=p_version;
  IF NOT FOUND THEN
    INSERT INTO website_form_versions(id,form_id,revision,configuration,consent_text,state)
    VALUES(
      p_version,form.id,
      (SELECT coalesce(max(v.revision),0)+1 FROM website_form_versions v WHERE v.form_id=form.id),
      p_configuration,p_consent_text,'published'
    ) RETURNING * INTO version;
  ELSIF version.form_id IS DISTINCT FROM form.id
    OR version.configuration IS DISTINCT FROM p_configuration
    OR version.consent_text IS DISTINCT FROM p_consent_text THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
  END IF;
  RETURN QUERY SELECT form.id,version.id,version.revision,version.state;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_capture_website_interest(
  p_id uuid, p_form uuid, p_version uuid, p_prospect uuid,
  p_consent uuid, p_response jsonb
) RETURNS TABLE(id uuid, submitted_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE existing website_form_submissions%ROWTYPE; site_owner uuid; prospect_person uuid;
BEGIN
  SELECT w.owner_id,p.person_id INTO site_owner,prospect_person
  FROM website_forms f
  JOIN websites w ON w.id=f.website_id
  JOIN prospects p ON p.id=p_prospect
  WHERE f.id=p_form AND f.state='active' AND w.status='active'
    AND EXISTS (
      SELECT 1 FROM website_publications publication
      WHERE publication.website_id=w.id AND publication.withdrawn_at IS NULL
    )
    AND p.owner_id=w.owner_id;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM website_form_versions v
    WHERE v.id=p_version AND v.form_id=p_form AND v.state='published'
  ) OR NOT EXISTS (
    SELECT 1 FROM consents c
    WHERE c.id=p_consent AND c.is_current AND c.decision='granted'
      AND c.purpose IN ('marketing','interest','site_audience')
      AND (prospect_person IS NOT NULL AND c.subject_id=prospect_person)
      AND (c.expires_at IS NULL OR c.expires_at>clock_timestamp())
  ) OR coalesce(p_response,'null'::jsonb)='null'::jsonb THEN
    RAISE EXCEPTION 'approved audience capture prerequisites are unmet' USING ERRCODE='23514';
  END IF;
  SELECT * INTO existing FROM website_form_submissions s WHERE s.id=p_id;
  IF FOUND THEN
    IF existing.form_id IS DISTINCT FROM p_form
      OR existing.form_version_id IS DISTINCT FROM p_version
      OR existing.prospect_id IS DISTINCT FROM p_prospect
      OR existing.consent_id IS DISTINCT FROM p_consent
      OR existing.response IS DISTINCT FROM p_response THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
  ELSE
    INSERT INTO website_form_submissions(
      id,form_id,prospect_id,consent_id,response,submitted_at,form_version_id
    ) VALUES(p_id,p_form,p_prospect,p_consent,p_response,clock_timestamp(),p_version)
    RETURNING * INTO existing;
  END IF;
  RETURN QUERY SELECT existing.id,existing.submitted_at;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_resolve_website_preview(
  p_token_digest text
) RETURNS TABLE(
  grant_id uuid, website_id uuid, revision_id uuid, revision integer,
  content jsonb, template_contract jsonb, brand_tokens jsonb, expires_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
  SELECT g.id,r.website_id,r.id,r.revision,r.content,t.contract,b.tokens,g.expires_at
  FROM website_preview_grants g
  JOIN website_revisions r ON r.id=g.website_revision_id
  JOIN website_template_versions t ON t.id=r.template_version_id
  JOIN brand_versions b ON b.id=r.brand_version_id
  WHERE g.token_digest=p_token_digest AND g.revoked_at IS NULL
    AND g.expires_at>now() AND r.state IN ('draft','approved')
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_revoke_website_preview(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_website uuid, p_grant uuid
) RETURNS TABLE(id uuid, revoked_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; existing website_preview_grants%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  SELECT g.* INTO existing
  FROM website_preview_grants g
  JOIN website_revisions r ON r.id=g.website_revision_id
  JOIN website_bindings b ON b.website_id=r.website_id
  WHERE g.id=p_grant AND r.website_id=p_website AND b.entity_id=target
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'preview not found' USING ERRCODE='42501'; END IF;
  IF existing.revoked_at IS NULL THEN
    UPDATE website_preview_grants g SET revoked_at=clock_timestamp()
    WHERE g.id=existing.id RETURNING * INTO existing;
  END IF;
  RETURN QUERY SELECT existing.id,existing.revoked_at;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_approve_website_revision(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_website uuid, p_revision_id uuid, p_review_id uuid,
  p_evidence uuid
) RETURNS TABLE(id uuid, state text, review_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE actor uuid; target uuid; existing website_revisions%ROWTYPE;
        prior_review publication_review_decisions%ROWTYPE;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  SELECT r.* INTO existing
  FROM website_revisions r JOIN website_bindings b ON b.website_id=r.website_id
  JOIN websites w ON w.id=r.website_id
  WHERE r.id=p_revision_id AND r.website_id=p_website
    AND w.owner_id=p_organization AND b.entity_id=target
  FOR UPDATE;
  IF NOT FOUND OR existing.state NOT IN ('draft','approved') THEN
    RAISE EXCEPTION 'website revision cannot be approved' USING ERRCODE='23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM audit_events event
    WHERE event.object_type='website_revision'
      AND event.object_id=existing.id
      AND event.action='website_revision.created'
      AND event.actor_id=actor
  ) THEN
    RAISE EXCEPTION 'website approval requires an independent reviewer'
      USING ERRCODE='42501';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM document_versions version
    JOIN documents document ON document.id=version.document_id
    WHERE version.id=p_evidence AND document.owner_id=p_organization
  ) THEN
    RAISE EXCEPTION 'publication evidence is outside the organization'
      USING ERRCODE='23514';
  END IF;
  SELECT * INTO prior_review
  FROM publication_review_decisions decision
  WHERE decision.id=p_review_id;
  IF FOUND THEN
    IF prior_review.website_revision_id IS DISTINCT FROM existing.id
      OR prior_review.reviewer_id IS DISTINCT FROM actor
      OR prior_review.decision IS DISTINCT FROM 'approved'
      OR prior_review.claim_key IS DISTINCT FROM 'site_publication'
      OR prior_review.evidence_id IS DISTINCT FROM p_evidence
    THEN
      RAISE EXCEPTION 'publication review payload conflict'
        USING ERRCODE='23505';
    END IF;
  ELSE
    INSERT INTO publication_review_decisions(
    id,website_revision_id,reviewer_id,decision,claim_key,evidence_id,decided_at
    ) VALUES(
      p_review_id,existing.id,actor,'approved','site_publication',p_evidence,clock_timestamp()
    );
  END IF;
  UPDATE website_revisions r SET state='approved'
  WHERE r.id=existing.id RETURNING * INTO existing;
  RETURN QUERY SELECT existing.id,existing.state,p_review_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_publish_website(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_website uuid, p_revision_id uuid, p_publication uuid
) RETURNS TABLE(id uuid, website_revision_id uuid, published_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE actor uuid; target uuid; revision website_revisions%ROWTYPE; publication website_publications%ROWTYPE;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  PERFORM 1 FROM websites w JOIN website_bindings b ON b.website_id=w.id
  WHERE w.id=p_website AND w.owner_id=p_organization AND b.entity_id=target FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'website not found' USING ERRCODE='42501'; END IF;
  SELECT * INTO publication FROM website_publications p WHERE p.id=p_publication;
  IF FOUND THEN
    IF publication.website_id IS DISTINCT FROM p_website
      OR publication.website_revision_id IS DISTINCT FROM p_revision_id THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
    RETURN QUERY SELECT publication.id,publication.website_revision_id,publication.published_at;
    RETURN;
  END IF;
  SELECT * INTO revision FROM website_revisions r
  WHERE r.id=p_revision_id AND r.website_id=p_website AND r.state='approved' FOR UPDATE;
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM publication_review_decisions d
    WHERE d.website_revision_id=revision.id AND d.decision='approved'
      AND d.claim_key='site_publication'
  ) THEN
    RAISE EXCEPTION 'website revision is not approved' USING ERRCODE='23514';
  END IF;
  UPDATE website_publications p SET withdrawn_at=clock_timestamp()
  WHERE p.website_id=p_website AND p.withdrawn_at IS NULL;
  UPDATE website_revisions r SET state='published' WHERE r.id=revision.id;
  INSERT INTO website_publications(
    id,website_revision_id,published_by,published_at,website_id
  ) VALUES(p_publication,revision.id,actor,clock_timestamp(),p_website)
  RETURNING * INTO publication;
  UPDATE websites w SET status='active' WHERE w.id=p_website;
  RETURN QUERY SELECT publication.id,publication.website_revision_id,publication.published_at;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_withdraw_website(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_website uuid
) RETURNS TABLE(id uuid, withdrawn_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; publication website_publications%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  SELECT p.* INTO publication
  FROM website_publications p JOIN website_bindings b ON b.website_id=p.website_id
  JOIN websites w ON w.id=p.website_id
  WHERE p.website_id=p_website AND p.withdrawn_at IS NULL
    AND w.owner_id=p_organization AND b.entity_id=target
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'active publication not found' USING ERRCODE='42501'; END IF;
  UPDATE website_publications p SET withdrawn_at=clock_timestamp()
  WHERE p.id=publication.id RETURNING * INTO publication;
  UPDATE websites w SET status='draft' WHERE w.id=p_website;
  RETURN QUERY SELECT publication.id,publication.withdrawn_at;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_list_website_publications(
  p_organization uuid, p_operation uuid, p_site uuid, p_website uuid,
  p_limit integer, p_after uuid
) RETURNS TABLE(
  id uuid, revision_id uuid, revision integer, content jsonb,
  template_contract jsonb, brand_tokens jsonb, published_at timestamptz,
  withdrawn_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid;
BEGIN
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF NOT EXISTS (
    SELECT 1 FROM websites w JOIN website_bindings b ON b.website_id=w.id
    WHERE w.id=p_website AND w.owner_id=p_organization AND b.entity_id=target
  ) THEN
    RAISE EXCEPTION 'website not found' USING ERRCODE='42501';
  END IF;
  RETURN QUERY
  SELECT p.id,r.id,r.revision,r.content,t.contract,b.tokens,p.published_at,p.withdrawn_at
  FROM website_publications p
  JOIN website_revisions r ON r.id=p.website_revision_id
  JOIN website_template_versions t ON t.id=r.template_version_id
  JOIN brand_versions b ON b.id=r.brand_version_id
  WHERE p.website_id=p_website AND (p_after IS NULL OR p.id>p_after)
  ORDER BY p.id
  LIMIT least(greatest(p_limit,1),100);
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_resolve_public_website(
  p_hostname text
) RETURNS TABLE(
  website_id uuid, publication_id uuid, revision_id uuid, revision integer,
  content jsonb, template_contract jsonb, brand_tokens jsonb, published_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
  SELECT w.id,p.id,r.id,r.revision,r.content,t.contract,b.tokens,p.published_at
  FROM website_domains d
  JOIN websites w ON w.id=d.website_id AND w.status='active'
  JOIN website_publications p ON p.website_id=w.id AND p.withdrawn_at IS NULL
  JOIN website_revisions r ON r.id=p.website_revision_id AND r.state='published'
  JOIN website_template_versions t ON t.id=r.template_version_id
  JOIN brand_versions b ON b.id=r.brand_version_id
  WHERE d.hostname=lower(p_hostname) AND d.state='active'
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_create_go_link(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_website uuid, p_id uuid, p_code text, p_destination text,
  p_expires_at timestamptz
) RETURNS TABLE(id uuid, code text, destination text, expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; existing website_go_links%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF p_code !~ '^[A-Za-z0-9_-]{6,80}$'
    OR p_destination !~ '^/(api/v1|learn|apply|events|go)/'
    OR (p_expires_at IS NOT NULL AND p_expires_at<=clock_timestamp()) THEN
    RAISE EXCEPTION 'unsafe go link' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM websites w JOIN website_bindings b ON b.website_id=w.id
    WHERE w.id=p_website AND w.owner_id=p_organization AND b.entity_id=target
  ) THEN
    RAISE EXCEPTION 'website not found' USING ERRCODE='42501';
  END IF;
  SELECT * INTO existing FROM website_go_links l
  WHERE l.id=p_id OR l.code=p_code;
  IF FOUND THEN
    IF existing.id IS DISTINCT FROM p_id OR existing.website_id IS DISTINCT FROM p_website
      OR existing.destination IS DISTINCT FROM p_destination
      OR existing.expires_at IS DISTINCT FROM p_expires_at THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
  ELSE
    INSERT INTO website_go_links(id,website_id,code,destination,state,expires_at)
    VALUES(p_id,p_website,p_code,p_destination,'active',p_expires_at)
    RETURNING * INTO existing;
  END IF;
  RETURN QUERY SELECT existing.id,existing.code,existing.destination,existing.expires_at;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_request_website_domain(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_website uuid, p_id uuid, p_hostname text
) RETURNS TABLE(id uuid, hostname text, state text, verified_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; existing website_domains%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF lower(btrim(coalesce(p_hostname,''))) !~ '^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$' THEN
    RAISE EXCEPTION 'invalid hostname' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM websites w JOIN website_bindings b ON b.website_id=w.id
    WHERE w.id=p_website AND w.owner_id=p_organization AND b.entity_id=target
  ) THEN
    RAISE EXCEPTION 'website not found' USING ERRCODE='42501';
  END IF;
  SELECT * INTO existing FROM website_domains d
  WHERE d.id=p_id OR d.hostname=lower(btrim(p_hostname));
  IF FOUND THEN
    IF existing.id IS DISTINCT FROM p_id OR existing.website_id IS DISTINCT FROM p_website
      OR existing.hostname IS DISTINCT FROM lower(btrim(p_hostname)) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
    IF existing.state<>'active' THEN
      UPDATE website_domains d SET state='pending',verified_at=NULL
      WHERE d.id=existing.id RETURNING * INTO existing;
    END IF;
  ELSE
    INSERT INTO website_domains(id,website_id,hostname,state,verified_at)
    VALUES(p_id,p_website,lower(btrim(p_hostname)),'pending',NULL)
    RETURNING * INTO existing;
  END IF;
  RETURN QUERY SELECT existing.id,existing.hostname,existing.state,existing.verified_at;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_revoke_go_link(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_website uuid, p_link uuid
) RETURNS TABLE(id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; existing website_go_links%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  SELECT l.* INTO existing
  FROM website_go_links l JOIN website_bindings b ON b.website_id=l.website_id
  JOIN websites w ON w.id=l.website_id
  WHERE l.id=p_link AND l.website_id=p_website
    AND w.owner_id=p_organization AND b.entity_id=target
  FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'go link not found' USING ERRCODE='42501'; END IF;
  UPDATE website_go_links l SET state='disabled'
  WHERE l.id=existing.id RETURNING * INTO existing;
  RETURN QUERY SELECT existing.id,existing.state;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_resolve_go_link(
  p_code text
) RETURNS TABLE(id uuid, website_id uuid, destination text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
BEGIN
  UPDATE website_go_links
  SET state='expired'
  WHERE code=p_code AND state='active'
    AND expires_at IS NOT NULL AND expires_at<=clock_timestamp();
  RETURN QUERY
  SELECT l.id,l.website_id,l.destination
  FROM website_go_links l
  JOIN websites w ON w.id=l.website_id AND w.status='active'
  JOIN website_publications p ON p.website_id=w.id AND p.withdrawn_at IS NULL
  WHERE l.code=p_code AND l.state='active'
    AND (l.expires_at IS NULL OR l.expires_at>clock_timestamp());
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_publish_brand(uuid,text,uuid,uuid,uuid,text,jsonb,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_create_website(uuid,text,uuid,uuid,uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_create_website_revision(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_grant_website_preview(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,uuid,timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_publish_website_form(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,jsonb,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_capture_website_interest(uuid,uuid,uuid,uuid,uuid,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_resolve_website_preview(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_revoke_website_preview(uuid,text,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_approve_website_revision(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_publish_website(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_withdraw_website(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_list_website_publications(uuid,uuid,uuid,uuid,integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_resolve_public_website(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_create_go_link(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text,timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_request_website_domain(uuid,text,uuid,uuid,uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_revoke_go_link(uuid,text,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_resolve_go_link(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_publish_brand(uuid,text,uuid,uuid,uuid,text,jsonb,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_create_website(uuid,text,uuid,uuid,uuid,uuid,uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_create_website_revision(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_grant_website_preview(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,uuid,timestamptz) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_publish_website_form(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,jsonb,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_capture_website_interest(uuid,uuid,uuid,uuid,uuid,jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_resolve_website_preview(text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_revoke_website_preview(uuid,text,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_approve_website_revision(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_publish_website(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_withdraw_website(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_list_website_publications(uuid,uuid,uuid,uuid,integer,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_resolve_public_website(text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_create_go_link(uuid,text,uuid,uuid,uuid,uuid,uuid,text,text,timestamptz) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_request_website_domain(uuid,text,uuid,uuid,uuid,uuid,uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_revoke_go_link(uuid,text,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_resolve_go_link(text) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_publish_qualification(
  p_session uuid, p_digest text, p_organization uuid, p_definition uuid,
  p_version uuid, p_code text, p_title text, p_purpose text,
  p_survey_version uuid, p_requirement_versions uuid[]
) RETURNS TABLE(id uuid, version_id uuid, revision integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE definition qualification_definitions%ROWTYPE; version qualification_versions%ROWTYPE; requirement uuid; scope_ref uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  IF p_purpose NOT IN ('base','program_fit')
    OR btrim(coalesce(p_code,''))='' OR btrim(coalesce(p_title,''))='' THEN
    RAISE EXCEPTION 'invalid qualification' USING ERRCODE='23514';
  END IF;
  SELECT * INTO definition FROM qualification_definitions
  WHERE owner_id=p_organization AND code=p_code;
  IF NOT FOUND THEN
    INSERT INTO qualification_definitions(id,owner_id,code,title)
    VALUES(p_definition,p_organization,p_code,btrim(p_title)) RETURNING * INTO definition;
  ELSIF definition.title IS DISTINCT FROM btrim(p_title) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
  END IF;
  SELECT * INTO version FROM qualification_versions v WHERE v.id=p_version;
  IF NOT FOUND THEN
    IF p_survey_version IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM survey_versions v JOIN survey_definitions d ON d.id=v.survey_id
      WHERE v.id=p_survey_version AND v.state='published' AND d.owner_id=p_organization
        AND d.purpose='qualification'
    ) THEN
      RAISE EXCEPTION 'qualification survey is not published' USING ERRCODE='23514';
    END IF;
    INSERT INTO qualification_versions(
      id,definition_id,revision,survey_version_id,state,purpose
    ) VALUES(
      p_version,definition.id,
      (SELECT coalesce(max(v.revision),0)+1 FROM qualification_versions v WHERE v.definition_id=definition.id),
      p_survey_version,'published',p_purpose
    ) RETURNING * INTO version;
    FOREACH requirement IN ARRAY coalesce(p_requirement_versions,ARRAY[]::uuid[]) LOOP
      IF NOT EXISTS (
        SELECT 1 FROM requirement_versions v JOIN requirements r ON r.id=v.requirement_id
        WHERE v.id=requirement AND v.state='published' AND r.owner_id=p_organization
      ) THEN
        RAISE EXCEPTION 'qualification requirement is not published' USING ERRCODE='23514';
      END IF;
      INSERT INTO qualification_requirements(
        id,qualification_version_id,requirement_version_id,required,applicability
      ) VALUES(gen_random_uuid(),version.id,requirement,true,'{}'::jsonb);
    END LOOP;
    SELECT r.id INTO scope_ref FROM entity_refs r
    WHERE r.kind='organization' AND r.organization_id=p_organization;
    PERFORM becomuna_auth.ws06_record_event(
      p_session,scope_ref,'qualification.published','qualification_version',version.id,
      jsonb_build_object('definitionId',definition.id,'revision',version.revision,'purpose',version.purpose)
    );
  ELSIF version.definition_id IS DISTINCT FROM definition.id
    OR version.purpose IS DISTINCT FROM p_purpose
    OR version.survey_version_id IS DISTINCT FROM p_survey_version THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
  END IF;
  RETURN QUERY SELECT definition.id,version.id,version.revision,version.state;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_create_qualification_application(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_id uuid, p_version uuid, p_response uuid, p_deployment uuid,
  p_previous uuid
) RETURNS TABLE(id uuid, state text, version_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; existing qualification_applications%ROWTYPE; version qualification_versions%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  SELECT v.* INTO version
  FROM qualification_versions v JOIN qualification_definitions d ON d.id=v.definition_id
  WHERE v.id=p_version AND v.state='published' AND d.owner_id=p_organization;
  IF NOT FOUND THEN RAISE EXCEPTION 'qualification not found' USING ERRCODE='42501'; END IF;
  IF version.purpose='program_fit' AND p_deployment IS NULL THEN
    RAISE EXCEPTION 'program fit requires deployment' USING ERRCODE='23514';
  END IF;
  IF p_deployment IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM deployments deployment
    WHERE deployment.id=p_deployment AND deployment.operation_id=p_operation
  ) THEN
    RAISE EXCEPTION 'qualification deployment is outside the selected operation'
      USING ERRCODE='23514';
  END IF;
  SELECT * INTO existing FROM qualification_applications a WHERE a.id=p_id;
  IF FOUND THEN
    IF existing.version_id IS DISTINCT FROM p_version OR existing.subject_id IS DISTINCT FROM target
      OR existing.applicant_id IS DISTINCT FROM p_organization
      OR existing.response_id IS DISTINCT FROM p_response
      OR existing.deployment_id IS DISTINCT FROM p_deployment
      OR existing.previous_application_id IS DISTINCT FROM p_previous THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
  ELSE
    IF p_previous IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM qualification_applications a
      WHERE a.id=p_previous AND a.subject_id=target AND a.applicant_id=p_organization
    ) THEN
      RAISE EXCEPTION 'previous application is invalid' USING ERRCODE='23514';
    END IF;
    INSERT INTO qualification_applications(
      id,version_id,subject_id,applicant_id,response_id,deployment_id,state,previous_application_id
    ) VALUES(p_id,p_version,target,p_organization,p_response,p_deployment,'draft',p_previous)
    RETURNING * INTO existing;
  END IF;
  RETURN QUERY SELECT existing.id,existing.state,existing.version_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_submit_qualification_application(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_application uuid
) RETURNS TABLE(id uuid, state text, submitted_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; existing qualification_applications%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  SELECT * INTO existing FROM qualification_applications a
  WHERE a.id=p_application AND a.subject_id=target AND a.applicant_id=p_organization FOR UPDATE;
  IF NOT FOUND OR existing.state NOT IN ('draft','submitted') THEN
    RAISE EXCEPTION 'qualification application cannot be submitted' USING ERRCODE='23514';
  END IF;
  IF existing.state='draft' THEN
    UPDATE qualification_applications a
    SET state='submitted',submitted_at=clock_timestamp()
    WHERE a.id=existing.id RETURNING * INTO existing;
  END IF;
  RETURN QUERY SELECT existing.id,existing.state,existing.submitted_at;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_request_qualification_evidence(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_application uuid, p_requirement uuid, p_id uuid, p_due_at timestamptz
) RETURNS TABLE(id uuid, state text, requirement_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE actor uuid; target uuid; existing qualification_evidence_requests%ROWTYPE;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF NOT EXISTS (
    SELECT 1 FROM qualification_applications a
    JOIN qualification_requirements q ON q.qualification_version_id=a.version_id
    WHERE a.id=p_application AND a.subject_id=target AND a.applicant_id=p_organization
      AND a.state IN ('submitted','in_review') AND q.id=p_requirement
  ) THEN
    RAISE EXCEPTION 'qualification evidence request is invalid' USING ERRCODE='23514';
  END IF;
  SELECT * INTO existing FROM qualification_evidence_requests r WHERE r.id=p_id;
  IF NOT FOUND THEN
    INSERT INTO qualification_evidence_requests(
      id,application_id,requirement_id,requested_by,due_at,state
    ) VALUES(p_id,p_application,p_requirement,actor,p_due_at,'open') RETURNING * INTO existing;
  END IF;
  RETURN QUERY SELECT existing.id,existing.state,existing.requirement_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_submit_qualification_evidence(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_request uuid, p_id uuid, p_evaluation uuid, p_document uuid
) RETURNS TABLE(id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE actor uuid; target uuid; request qualification_evidence_requests%ROWTYPE; existing qualification_review_evidence%ROWTYPE;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  SELECT q.* INTO request
  FROM qualification_evidence_requests q
  JOIN qualification_applications a ON a.id=q.application_id
  WHERE q.id=p_request AND a.subject_id=target AND a.applicant_id=p_organization FOR UPDATE;
  IF NOT FOUND OR request.state NOT IN ('open','submitted') OR num_nonnulls(p_evaluation,p_document)<>1 THEN
    RAISE EXCEPTION 'qualification evidence cannot be submitted' USING ERRCODE='23514';
  END IF;
  IF (
    p_document IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM document_versions version
      JOIN documents document ON document.id=version.document_id
      WHERE version.id=p_document AND document.owner_id=p_organization
    )
  ) OR (
    p_evaluation IS NOT NULL
    AND NOT EXISTS (
      SELECT 1 FROM requirement_evaluations evaluation
      JOIN requirement_versions version
        ON version.id=evaluation.requirement_version_id
      JOIN requirements requirement ON requirement.id=version.requirement_id
      WHERE evaluation.id=p_evaluation
        AND evaluation.subject_id=target
        AND requirement.owner_id=p_organization
    )
  ) THEN
    RAISE EXCEPTION 'qualification evidence is outside the application scope'
      USING ERRCODE='23514';
  END IF;
  SELECT * INTO existing FROM qualification_review_evidence e WHERE e.id=p_id;
  IF FOUND THEN
    IF existing.request_id IS DISTINCT FROM p_request
      OR existing.evaluation_id IS DISTINCT FROM p_evaluation
      OR existing.document_version_id IS DISTINCT FROM p_document THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
    END IF;
  ELSE
    INSERT INTO qualification_review_evidence(
      id,request_id,evaluation_id,document_version_id,submitted_by,submitted_at
    ) VALUES(p_id,p_request,p_evaluation,p_document,actor,clock_timestamp()) RETURNING * INTO existing;
    UPDATE qualification_evidence_requests q SET state='submitted'
    WHERE q.id=p_request;
  END IF;
  RETURN QUERY SELECT existing.id,'submitted'::text;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_decide_qualification(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_application uuid, p_decision_id uuid, p_decision text,
  p_conditions jsonb, p_condition_requirements uuid[], p_valid_to timestamptz,
  p_evidence_ids uuid[], p_supersedes uuid
) RETURNS TABLE(id uuid, decision text, is_current boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE actor uuid; target uuid; app qualification_applications%ROWTYPE; existing qualification_decisions%ROWTYPE; evidence uuid; requirement uuid;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  PERFORM becomuna_auth.require_manager(p_organization);
  SELECT * INTO app FROM qualification_applications a
  WHERE a.id=p_application AND a.subject_id=target AND a.applicant_id=p_organization FOR UPDATE;
  IF NOT FOUND OR app.state NOT IN ('submitted','in_review','decided')
    OR p_decision NOT IN ('approved','conditional','denied','revoked')
    OR (p_decision='conditional' AND coalesce(p_conditions,'{}'::jsonb)='{}'::jsonb
      AND coalesce(array_length(p_condition_requirements,1),0)=0) THEN
    RAISE EXCEPTION 'invalid qualification decision' USING ERRCODE='23514';
  END IF;
  SELECT * INTO existing FROM qualification_decisions d WHERE d.id=p_decision_id;
  IF FOUND THEN
    IF existing.application_id IS DISTINCT FROM p_application
      OR existing.reviewer_id IS DISTINCT FROM actor
      OR existing.decision IS DISTINCT FROM p_decision
      OR existing.conditions IS DISTINCT FROM coalesce(p_conditions,'[]'::jsonb)
      OR existing.valid_to IS DISTINCT FROM p_valid_to
      OR existing.supersedes_id IS DISTINCT FROM p_supersedes
      OR ARRAY(
        SELECT evidence_id FROM qualification_decision_evidence
        WHERE decision_id=existing.id ORDER BY evidence_id
      ) IS DISTINCT FROM ARRAY(
        SELECT value FROM unnest(coalesce(p_evidence_ids,ARRAY[]::uuid[])) value
        ORDER BY value
      )
      OR ARRAY(
        SELECT requirement_id FROM qualification_decision_conditions
        WHERE decision_id=existing.id ORDER BY requirement_id
      ) IS DISTINCT FROM ARRAY(
        SELECT value
        FROM unnest(coalesce(p_condition_requirements,ARRAY[]::uuid[])) value
        ORDER BY value
      )
    THEN
      RAISE EXCEPTION 'qualification decision payload conflict'
        USING ERRCODE='23505';
    END IF;
  ELSE
    IF p_supersedes IS NULL AND EXISTS (
      SELECT 1 FROM qualification_decisions WHERE application_id=p_application
    ) THEN
      RAISE EXCEPTION 'revision predecessor required' USING ERRCODE='23514';
    END IF;
    IF p_supersedes IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM qualification_decisions d
      WHERE d.id=p_supersedes AND d.application_id=p_application AND d.is_current
    ) THEN
      RAISE EXCEPTION 'invalid qualification predecessor' USING ERRCODE='23514';
    END IF;
    UPDATE qualification_decisions d SET is_current=false
    WHERE d.application_id=p_application AND d.is_current;
    INSERT INTO qualification_decisions(
      id,application_id,reviewer_id,decision,conditions,decided_at,valid_to,supersedes_id,is_current
    ) VALUES(
      p_decision_id,p_application,actor,p_decision,coalesce(p_conditions,'[]'::jsonb),
      clock_timestamp(),p_valid_to,p_supersedes,true
    ) RETURNING * INTO existing;
    FOREACH evidence IN ARRAY coalesce(p_evidence_ids,ARRAY[]::uuid[]) LOOP
      IF NOT EXISTS (
        SELECT 1 FROM qualification_review_evidence e
        JOIN qualification_evidence_requests q ON q.id=e.request_id
        WHERE e.id=evidence AND q.application_id=p_application
      ) THEN
        RAISE EXCEPTION 'qualification evidence does not belong to application' USING ERRCODE='23514';
      END IF;
      INSERT INTO qualification_decision_evidence(id,decision_id,evidence_id)
      VALUES(gen_random_uuid(),existing.id,evidence);
    END LOOP;
    FOREACH requirement IN ARRAY coalesce(p_condition_requirements,ARRAY[]::uuid[]) LOOP
      IF NOT EXISTS (
        SELECT 1 FROM qualification_requirements q
        WHERE q.id=requirement AND q.qualification_version_id=app.version_id
      ) THEN
        RAISE EXCEPTION 'qualification condition is invalid' USING ERRCODE='23514';
      END IF;
      INSERT INTO qualification_decision_conditions(
        id,decision_id,requirement_id,due_at,state
      ) VALUES(gen_random_uuid(),existing.id,requirement,p_valid_to,'open');
    END LOOP;
    UPDATE qualification_applications a
    SET state='decided' WHERE a.id=p_application;
  END IF;
  RETURN QUERY SELECT existing.id,existing.decision,existing.is_current;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_grant_operating_authorization(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_id uuid, p_jurisdiction uuid, p_kind text,
  p_deployment uuid, p_qualification_decision uuid, p_valid_to timestamptz
) RETURNS TABLE(id uuid, state text, qualification_decision_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE existing operating_authorizations%ROWTYPE; decision qualification_decisions%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  PERFORM becomuna_auth.require_manager(p_organization);
  SELECT d.* INTO decision
  FROM qualification_decisions d JOIN qualification_applications a ON a.id=d.application_id
  JOIN entity_refs s ON s.id=a.subject_id
  WHERE d.id=p_qualification_decision AND d.is_current AND d.decision='approved'
    AND (d.valid_to IS NULL OR d.valid_to>clock_timestamp())
    AND s.site_id=p_site AND a.applicant_id=p_organization;
  IF NOT FOUND OR p_kind NOT IN ('institutional','regulatory','facility','program','other')
    OR (p_kind='program' AND p_deployment IS NULL)
    OR (p_deployment IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM deployments deployment
      WHERE deployment.id=p_deployment AND deployment.operation_id=p_operation
    ))
    OR (p_valid_to IS NOT NULL AND p_valid_to<=clock_timestamp()) THEN
    RAISE EXCEPTION 'operating authorization prerequisites are unmet' USING ERRCODE='23514';
  END IF;
  SELECT * INTO existing FROM operating_authorizations a WHERE a.id=p_id;
  IF NOT FOUND THEN
    INSERT INTO operating_authorizations(
      id,operation_id,issuer_id,jurisdiction_id,kind,valid_from,valid_to,state,
      deployment_id,qualification_decision_id
    ) VALUES(
      p_id,p_operation,p_organization,p_jurisdiction,p_kind,clock_timestamp(),
      p_valid_to,'approved',p_deployment,p_qualification_decision
    ) RETURNING * INTO existing;
  ELSIF existing.operation_id IS DISTINCT FROM p_operation
    OR existing.qualification_decision_id IS DISTINCT FROM p_qualification_decision
    OR existing.kind IS DISTINCT FROM p_kind THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
  END IF;
  RETURN QUERY SELECT existing.id,existing.state,existing.qualification_decision_id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_publish_qualification(uuid,text,uuid,uuid,uuid,text,text,text,uuid,uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_create_qualification_application(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_submit_qualification_application(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_request_qualification_evidence(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_submit_qualification_evidence(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_decide_qualification(uuid,text,uuid,uuid,uuid,uuid,uuid,text,jsonb,uuid[],timestamptz,uuid[],uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_grant_operating_authorization(uuid,text,uuid,uuid,uuid,uuid,uuid,text,uuid,uuid,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_publish_qualification(uuid,text,uuid,uuid,uuid,text,text,text,uuid,uuid[]) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_create_qualification_application(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_submit_qualification_application(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_request_qualification_evidence(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,timestamptz) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_submit_qualification_evidence(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_decide_qualification(uuid,text,uuid,uuid,uuid,uuid,uuid,text,jsonb,uuid[],timestamptz,uuid[],uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_grant_operating_authorization(uuid,text,uuid,uuid,uuid,uuid,uuid,text,uuid,uuid,timestamptz) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_launch_overview(
  p_organization uuid, p_operation uuid, p_site uuid, p_launch uuid
) RETURNS TABLE(id uuid, state text, stages jsonb, blockers jsonb, next_task_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE target uuid; workflow launch_workflows%ROWTYPE;
BEGIN
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  SELECT * INTO workflow FROM launch_workflows w
  WHERE w.id=p_launch AND w.owner_id=p_organization
    AND w.operation_id=p_operation AND w.site_id=p_site;
  IF NOT FOUND THEN RAISE EXCEPTION 'launch not found' USING ERRCODE='42501'; END IF;
  RETURN QUERY
  WITH facts AS (
    SELECT
      EXISTS (
        SELECT 1 FROM (
          SELECT DISTINCT ON (e.requirement_version_id) e.state
          FROM requirement_evaluations e
          WHERE e.subject_id=target
          ORDER BY e.requirement_version_id,e.evaluated_at DESC,e.id DESC
        ) current_evaluation
        WHERE current_evaluation.state='satisfied'
      ) AS requirements_ready,
      EXISTS (
        SELECT 1 FROM (
          SELECT DISTINCT ON (e.requirement_version_id) e.state
          FROM requirement_evaluations e
          WHERE e.subject_id=target
          ORDER BY e.requirement_version_id,e.evaluated_at DESC,e.id DESC
        ) current_evaluation
        WHERE current_evaluation.state IN ('pending','unsatisfied','expired')
      ) AS unmet_requirements,
      EXISTS (
        SELECT 1 FROM qualification_applications a
        JOIN qualification_decisions d ON d.application_id=a.id AND d.is_current
        WHERE a.subject_id=target AND d.decision IN ('approved','conditional')
          AND (d.valid_to IS NULL OR d.valid_to>now())
      ) AS qualified,
      EXISTS (
        SELECT 1 FROM website_bindings b
        JOIN website_publications p ON p.website_id=b.website_id AND p.withdrawn_at IS NULL
        WHERE b.entity_id=target
      ) AS published,
      EXISTS (
        SELECT 1 FROM operating_authorizations a
        WHERE a.operation_id=p_operation AND a.state='approved'
          AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now())
      ) AS authorized,
      EXISTS (
        SELECT 1 FROM registration_windows r
        JOIN deployments d ON d.id=r.deployment_id
        JOIN deployment_sites ds ON ds.deployment_id=d.id AND ds.site_id=p_site
        WHERE r.state='open' AND r.opens_at<=now()
          AND (r.closes_at IS NULL OR r.closes_at>now())
      ) AS enrollment_available
  )
  SELECT workflow.id,workflow.state,
    jsonb_build_object(
      'overview',jsonb_build_object('state',workflow.state),
      'establish',jsonb_build_object('ready',(f.requirements_ready OR f.qualified),'qualified',f.qualified),
      'introduce',jsonb_build_object('ready',f.published,'published',f.published),
      'prepare',jsonb_build_object('ready',f.authorized AND f.published),
      'open',jsonb_build_object('ready',f.authorized AND f.enrollment_available,'enrollmentAvailable',f.enrollment_available)
    ),
    (
      SELECT coalesce(jsonb_agg(label),'[]'::jsonb)
      FROM (
        SELECT 'requirements_unmet'::text AS label WHERE f.unmet_requirements
        UNION ALL SELECT 'qualification_required' WHERE NOT f.qualified
        UNION ALL SELECT 'website_not_published' WHERE NOT f.published
        UNION ALL SELECT 'operating_authorization_required' WHERE NOT f.authorized
        UNION ALL SELECT 'enrollment_not_enabled' WHERE NOT f.enrollment_available
        UNION ALL SELECT 'blocked_tasks' WHERE EXISTS (
          SELECT 1 FROM work_tasks t WHERE t.launch_id=workflow.id AND t.state='blocked'
        )
      ) blockers
    ),
    (
      SELECT t.id FROM work_tasks t WHERE t.launch_id=workflow.id
        AND t.state IN ('pending','in_progress') AND NOT EXISTS (
          SELECT 1 FROM work_task_dependencies d
          JOIN work_tasks prerequisite ON prerequisite.id=d.prerequisite_id
          WHERE d.task_id=t.id AND prerequisite.state<>'completed'
        )
      ORDER BY t.due_at NULLS LAST,t.id LIMIT 1
    )
  FROM facts f;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_launch_overview(uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_launch_overview(uuid,uuid,uuid,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_publish_launch_package(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_package uuid, p_release uuid, p_brand_version uuid,
  p_title text, p_content jsonb
) RETURNS TABLE(id uuid, release_id uuid, revision integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE actor uuid; target uuid; package marketing_packages%ROWTYPE; release marketing_package_releases%ROWTYPE;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF btrim(coalesce(p_title,''))=''
    OR NOT (p_content ? 'who' AND p_content ? 'what' AND p_content ? 'do' AND p_content ? 'how') THEN
    RAISE EXCEPTION 'launch package requires who, what, do, and how' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM brand_versions v JOIN brands b ON b.id=v.brand_id
    WHERE v.id=p_brand_version AND v.state='published' AND b.owner_id=p_organization
  ) THEN
    RAISE EXCEPTION 'brand version is not published' USING ERRCODE='23514';
  END IF;
  SELECT * INTO package FROM marketing_packages m WHERE m.id=p_package;
  IF NOT FOUND THEN
    INSERT INTO marketing_packages(id,owner_id,site_id,title)
    VALUES(p_package,p_organization,p_site,btrim(p_title)) RETURNING * INTO package;
  ELSIF package.owner_id IS DISTINCT FROM p_organization
    OR package.site_id IS DISTINCT FROM p_site
    OR package.title IS DISTINCT FROM btrim(p_title) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
  END IF;
  SELECT * INTO release FROM marketing_package_releases r WHERE r.id=p_release;
  IF NOT FOUND THEN
    INSERT INTO marketing_package_releases(
      id,package_id,brand_version_id,revision,approved_by,state,content
    ) VALUES(
      p_release,package.id,p_brand_version,
      (SELECT coalesce(max(r.revision),0)+1 FROM marketing_package_releases r WHERE r.package_id=package.id),
      actor,'published',p_content
    ) RETURNING * INTO release;
    PERFORM becomuna_auth.ws06_record_event(
      p_session,target,'launch_package.published','marketing_package_release',release.id,
      jsonb_build_object('packageId',package.id,'brandVersionId',p_brand_version)
    );
  ELSIF release.package_id IS DISTINCT FROM package.id
    OR release.brand_version_id IS DISTINCT FROM p_brand_version
    OR release.content IS DISTINCT FROM p_content THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
  END IF;
  RETURN QUERY SELECT package.id,release.id,release.revision,release.state;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_create_interest_event(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_id uuid, p_event uuid, p_deployment uuid, p_title text
) RETURNS TABLE(id uuid, event_id uuid, title text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE existing interest_events%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF btrim(coalesce(p_title,''))='' OR NOT EXISTS (
    SELECT 1 FROM calendar_events e
    JOIN calendars c ON c.id=e.calendar_id
    WHERE e.id=p_event AND e.kind='community_event' AND e.state='scheduled'
      AND c.operation_id=p_operation
  ) THEN
    RAISE EXCEPTION 'interest event is not scheduled in launch scope' USING ERRCODE='23514';
  END IF;
  SELECT * INTO existing FROM interest_events e
  WHERE e.id=p_id OR e.event_id=p_event;
  IF NOT FOUND THEN
    INSERT INTO interest_events(id,deployment_id,event_id,title)
    VALUES(p_id,p_deployment,p_event,btrim(p_title)) RETURNING * INTO existing;
  ELSIF existing.id IS DISTINCT FROM p_id
    OR existing.event_id IS DISTINCT FROM p_event
    OR existing.deployment_id IS DISTINCT FROM p_deployment
    OR existing.title IS DISTINCT FROM btrim(p_title) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='23505';
  END IF;
  RETURN QUERY SELECT existing.id,existing.event_id,existing.title;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_publish_launch_package(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_create_interest_event(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_publish_launch_package(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text,jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_create_interest_event(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text) TO becomuna_app;
