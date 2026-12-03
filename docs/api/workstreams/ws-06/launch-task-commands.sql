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
