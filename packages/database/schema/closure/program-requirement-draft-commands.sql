-- Unallocated, private PAP-01 draft command candidate.
-- Requires the reviewed model delta and guards; do not execute on primary.
-- Deliberately no application or runtime EXECUTE grants. Grant only after
-- canonical migration allocation, route integration and restricted-role tests.

-- Organization-wide program authoring must not derive authority from a site or
-- a deployment grant. Use the existing authenticated self-context and current
-- workspace projection, then verify the actual publisher.
CREATE FUNCTION becomuna_auth.require_program_requirement_author(
  p_session uuid,p_digest text,p_organization uuid,p_version uuid
) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE author uuid;
BEGIN
  author:=becomuna_auth.require_command_actor(p_session,p_digest);
  IF p_organization IS NULL OR p_version IS NULL
    OR current_setting('becomuna.workspace_organization_id',true)
      IS DISTINCT FROM p_organization::text
    OR current_setting('becomuna.workspace_organization_wide',true)
      IS DISTINCT FROM 'true'
    OR NOT becomuna_auth.actor_has_organization_permission(p_organization,'write_catalog')
    OR NOT EXISTS (
      SELECT 1 FROM public.program_versions v
      JOIN public.programs p ON p.id=v.program_id
      WHERE v.id=p_version AND p.publisher_id=p_organization
        AND p.status IN ('draft','active')
    ) THEN
    RAISE EXCEPTION 'program requirement authoring not authorized' USING ERRCODE='42501';
  END IF;
  RETURN author;
END $$;

-- Canonical readback for command comparison. Arrays have deterministic order;
-- no owner-sensitive requirement criteria or evidence enters the projection.
CREATE FUNCTION becomuna_auth.program_requirement_graph(p_version uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT jsonb_build_object(
    'nodes',coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'key',n.node_key,'kind',n.node_kind,'stage',n.stage,
        'participation',n.participation,'requirementVersionId',n.requirement_version_id,
        'groupMode',n.group_mode,'minimumCount',n.minimum_count
      ) ORDER BY n.node_key COLLATE "C")
      FROM public.program_requirement_nodes n WHERE n.program_version_id=p_version
    ),'[]'::jsonb),
    'edges',coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'sourceKey',s.node_key,'targetKey',t.node_key,'relation',e.relation
      ) ORDER BY s.node_key COLLATE "C",e.relation COLLATE "C",t.node_key COLLATE "C")
      FROM public.program_requirement_edges e
      JOIN public.program_requirement_nodes s ON s.id=e.source_node_id
      JOIN public.program_requirement_nodes t ON t.id=e.target_node_id
      WHERE e.program_version_id=p_version
    ),'[]'::jsonb)
  )
$$;

CREATE FUNCTION becomuna_auth.program_requirement_graph_digest(p_graph jsonb)
RETURNS text LANGUAGE sql IMMUTABLE STRICT
SET search_path=pg_catalog AS $$
  SELECT encode(sha256(convert_to(p_graph::text,'UTF8')),'hex')
$$;

CREATE FUNCTION becomuna_auth.read_program_requirement_draft(
  p_session uuid,p_digest text,p_organization uuid,p_version uuid
) RETURNS TABLE(program_version_id uuid,version_state text,graph jsonb,graph_digest text)
LANGUAGE plpgsql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE snapshot jsonb;
BEGIN
  PERFORM becomuna_auth.require_program_requirement_author(
    p_session,p_digest,p_organization,p_version);
  snapshot:=becomuna_auth.program_requirement_graph(p_version);
  RETURN QUERY SELECT v.id,v.state,snapshot,
    becomuna_auth.program_requirement_graph_digest(snapshot)
    FROM public.program_versions v WHERE v.id=p_version;
END $$;

CREATE FUNCTION becomuna_auth.save_program_requirement_draft(
  p_session uuid,p_digest text,p_organization uuid,p_version uuid,
  p_request uuid,p_expected_digest text,p_graph jsonb
) RETURNS TABLE(program_version_id uuid,graph_digest text,node_count integer,replayed boolean)
LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  author uuid;
  parent_state text;
  previous jsonb;
  saved jsonb;
  request_hash text;
  next_digest text;
  prior public.audit_events%ROWTYPE;
  total_nodes integer;
  scope_ref uuid;
BEGIN
  author:=becomuna_auth.require_program_requirement_author(
    p_session,p_digest,p_organization,p_version);
  IF p_request IS NULL OR p_expected_digest IS NULL
    OR p_expected_digest !~ '^[a-f0-9]{64}$'
    OR p_graph IS NULL OR jsonb_typeof(p_graph)<>'object'
    OR octet_length(p_graph::text)>2000000 THEN
    RAISE EXCEPTION 'invalid requirement draft payload' USING ERRCODE='23514';
  END IF;
  IF jsonb_typeof(p_graph->'nodes') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_graph->'edges') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'requirement nodes and edges are required' USING ERRCODE='23514';
  END IF;
  IF jsonb_array_length(p_graph->'nodes')>500
    OR jsonb_array_length(p_graph->'edges')>10000 THEN
    RAISE EXCEPTION 'requirement graph exceeds bounds' USING ERRCODE='23514';
  END IF;
  SELECT v.state INTO parent_state FROM public.program_versions v
    JOIN public.programs p ON p.id=v.program_id
    WHERE v.id=p_version AND p.publisher_id=p_organization
      AND p.status IN ('draft','active')
    FOR UPDATE OF v FOR SHARE OF p;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'program requirement authoring not authorized' USING ERRCODE='42501';
  END IF;
  -- Lock precedes idempotency lookup, so a same-version retry cannot race
  -- its initial save. Cross-target request collisions fail through audit PK.
  request_hash:=becomuna_auth.program_requirement_graph_digest(
    jsonb_build_object('programVersionId',p_version,'organizationId',p_organization,
      'expectedDigest',p_expected_digest,'graph',p_graph));
  SELECT * INTO prior FROM public.audit_events a WHERE a.id=p_request;
  IF FOUND THEN
    IF prior.actor_id IS DISTINCT FROM author
      OR prior.action<>'program.requirements_draft_saved'
      OR prior.object_type<>'program_version'
      OR prior.object_id IS DISTINCT FROM p_version
      OR prior.details->>'requestDigest' IS DISTINCT FROM request_hash THEN
      RAISE EXCEPTION 'requirement draft idempotency conflict' USING ERRCODE='23505';
    END IF;
    RETURN QUERY SELECT p_version,prior.details->>'graphDigest',
      (prior.details->>'nodeCount')::integer,true;
    RETURN;
  END IF;
  IF parent_state IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'program version is not a draft' USING ERRCODE='23514';
  END IF;
  previous:=becomuna_auth.program_requirement_graph(p_version);
  IF becomuna_auth.program_requirement_graph_digest(previous)
    IS DISTINCT FROM p_expected_digest THEN
    RAISE EXCEPTION 'requirement draft changed; reload before saving' USING ERRCODE='40001';
  END IF;

  -- Node keys are stable within the draft. There are no application/evaluation
  -- records for an unpublished graph. Replacing the graph is atomic; a failed
  -- constraint or readback check rolls back the original graph and audit.
  DELETE FROM public.program_requirement_edges e WHERE e.program_version_id=p_version;
  DELETE FROM public.program_requirement_nodes n WHERE n.program_version_id=p_version;
  INSERT INTO public.program_requirement_nodes(
    id,program_version_id,node_key,node_kind,stage,participation,
    requirement_version_id,group_mode,minimum_count
  )
  SELECT md5('program-requirement-node:'||p_version::text||':'||n.key)::uuid,
    p_version,n.key,n.kind,n.stage,n.participation,n."requirementVersionId",
    n."groupMode",n."minimumCount"
  FROM jsonb_to_recordset(p_graph->'nodes') AS n(
    key text,kind text,stage text,participation text,"requirementVersionId" uuid,
    "groupMode" text,"minimumCount" integer
  );
  -- Drafts can be incomplete but may not reference foreign or unavailable
  -- definitions. Publication rechecks authority under locks.
  IF EXISTS (
    SELECT 1 FROM public.program_requirement_nodes n
    JOIN public.requirement_versions rv ON rv.id=n.requirement_version_id
    JOIN public.requirements r ON r.id=rv.requirement_id
    WHERE n.program_version_id=p_version
      AND (rv.state<>'published' OR r.owner_id<>p_organization)
  ) THEN
    RAISE EXCEPTION 'requirement definition not available' USING ERRCODE='23514';
  END IF;
  INSERT INTO public.program_requirement_edges(
    id,program_version_id,source_node_id,target_node_id,relation
  )
  SELECT md5('program-requirement-edge:'||p_version::text||':'||
    s.id::text||':'||t.id::text||':'||e.relation)::uuid,
    p_version,s.id,t.id,e.relation
  FROM jsonb_to_recordset(p_graph->'edges') AS e(
    "sourceKey" text,"targetKey" text,relation text
  )
  JOIN public.program_requirement_nodes s ON s.program_version_id=p_version
    AND s.node_key=e."sourceKey"
  JOIN public.program_requirement_nodes t ON t.program_version_id=p_version
    AND t.node_key=e."targetKey";

  saved:=becomuna_auth.program_requirement_graph(p_version);
  -- Exact roundtrip rejects unknown keys, missing/foreign edge targets,
  -- coerced scalar types, and noncanonical order. It never silently drops
  -- data from a draft. The API must canonicalize before submitting.
  IF saved IS DISTINCT FROM p_graph THEN
    RAISE EXCEPTION 'noncanonical requirement graph' USING ERRCODE='23514';
  END IF;
  next_digest:=becomuna_auth.program_requirement_graph_digest(saved);
  total_nodes:=jsonb_array_length(saved->'nodes');
  scope_ref:=becomuna_auth.resolve_scope_ref(p_organization,'organization',p_organization);
  IF scope_ref IS NULL THEN
    RAISE EXCEPTION 'program publisher scope is missing' USING ERRCODE='23514';
  END IF;
  INSERT INTO public.audit_events(
    id,actor_id,scope_id,action,object_type,object_id,occurred_at,details,auth_session_id
  ) VALUES(
    p_request,author,scope_ref,'program.requirements_draft_saved','program_version',
    p_version,clock_timestamp(),jsonb_build_object(
      'requestDigest',request_hash,'previousDigest',p_expected_digest,
      'graphDigest',next_digest,'nodeCount',total_nodes),p_session
  );
  RETURN QUERY SELECT p_version,next_digest,total_nodes,false;
END $$;

-- A validation receipt is NOT a publication or enrollment entitlement.
-- Lock the parent to serialize against saves and check the current digest.
CREATE FUNCTION becomuna_auth.validate_program_requirement_draft(
  p_session uuid,p_digest text,p_organization uuid,p_version uuid,p_expected_digest text
) RETURNS text LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actual_digest text;
BEGIN
  PERFORM becomuna_auth.require_program_requirement_author(
    p_session,p_digest,p_organization,p_version);
  PERFORM v.id FROM public.program_versions v
    JOIN public.programs p ON p.id=v.program_id
    WHERE v.id=p_version AND v.state='draft'
      AND p.publisher_id=p_organization AND p.status IN ('draft','active')
    FOR UPDATE OF v FOR SHARE OF p;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'program version is not an editable draft' USING ERRCODE='23514';
  END IF;
  actual_digest:=becomuna_auth.program_requirement_graph_digest(
    becomuna_auth.program_requirement_graph(p_version));
  IF actual_digest IS DISTINCT FROM p_expected_digest THEN
    RAISE EXCEPTION 'requirement draft changed; reload before validating' USING ERRCODE='40001';
  END IF;
  PERFORM becomuna_auth.assert_program_requirement_graph(p_version,p_organization);
  RETURN actual_digest;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.require_program_requirement_author(uuid,text,uuid,uuid),
  becomuna_auth.program_requirement_graph(uuid),
  becomuna_auth.program_requirement_graph_digest(jsonb),
  becomuna_auth.read_program_requirement_draft(uuid,text,uuid,uuid),
  becomuna_auth.save_program_requirement_draft(uuid,text,uuid,uuid,uuid,text,jsonb),
  becomuna_auth.validate_program_requirement_draft(uuid,text,uuid,uuid,text)
  FROM PUBLIC,becomuna_app;
DO $acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.require_program_requirement_author(uuid,text,uuid,uuid),
      becomuna_auth.program_requirement_graph(uuid),
      becomuna_auth.program_requirement_graph_digest(jsonb),
      becomuna_auth.read_program_requirement_draft(uuid,text,uuid,uuid),
      becomuna_auth.save_program_requirement_draft(uuid,text,uuid,uuid,uuid,text,jsonb),
      becomuna_auth.validate_program_requirement_draft(uuid,text,uuid,uuid,text)
      FROM becomuna_api_runtime;
  END IF;
END $acl$;
