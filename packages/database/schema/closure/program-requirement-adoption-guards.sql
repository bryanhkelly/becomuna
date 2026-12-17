-- Unallocated PAP-01 behavioral candidate. Apply only after the canonical
-- compiler has materialized the reviewed model delta on an isolated target.
-- Never apply this file independently to a primary database.
ALTER TABLE public.program_requirement_nodes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.program_requirement_edges ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.program_requirement_nodes, public.program_requirement_edges
  FROM PUBLIC, becomuna_app;
DO $acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON public.program_requirement_nodes, public.program_requirement_edges
      FROM becomuna_api_runtime;
  END IF;
END $acl$;

-- Serialize definition edits with publication of the parent program version.
-- Reparenting is forbidden even in drafts: remove and recreate instead.
CREATE FUNCTION becomuna_auth.guard_program_requirement_draft()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  parent_id uuid;
  parent_state text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    parent_id := OLD.program_version_id;
  ELSE
    parent_id := NEW.program_version_id;
    IF TG_OP = 'UPDATE' THEN
      IF OLD.program_version_id <> NEW.program_version_id OR OLD.id <> NEW.id THEN
        RAISE EXCEPTION 'requirement graph identity is immutable' USING ERRCODE='23514';
      END IF;
    END IF;
  END IF;
  SELECT pv.state INTO parent_state FROM public.program_versions pv
    WHERE pv.id=parent_id FOR UPDATE;
  IF parent_state IS DISTINCT FROM 'draft' THEN
    RAISE EXCEPTION 'requirement graph is not an editable draft' USING ERRCODE='23514';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.guard_program_requirement_draft()
  FROM PUBLIC, becomuna_app;
DO $acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.guard_program_requirement_draft()
      FROM becomuna_api_runtime;
  END IF;
END $acl$;
CREATE TRIGGER program_requirement_nodes_draft
  BEFORE INSERT OR UPDATE OR DELETE ON public.program_requirement_nodes
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_program_requirement_draft();
CREATE TRIGGER program_requirement_edges_draft
  BEFORE INSERT OR UPDATE OR DELETE ON public.program_requirement_edges
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_program_requirement_draft();

-- No client catalog or arbitrary rule code. A same-owner catalog is the
-- initial supported adoption authority; cross-owner adoption requires an
-- explicit separately reviewed permission/rights contract.
CREATE FUNCTION becomuna_auth.assert_program_requirement_graph(
  p_version uuid, p_publisher uuid
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  stage_order text[] := ARRAY['before_application','submission','decision',
    'start','participation','completion'];
BEGIN
  IF p_version IS NULL OR p_publisher IS NULL THEN
    RAISE EXCEPTION 'requirement graph context is required' USING ERRCODE='23514';
  END IF;
  IF (SELECT count(*) FROM public.program_requirement_nodes n
      WHERE n.program_version_id=p_version) > 500 THEN
    RAISE EXCEPTION 'requirement definition exceeds node limit' USING ERRCODE='23514';
  END IF;
  -- Lock all referenced definitions and owners until publication commits.
  -- A concurrent retirement or owner change cannot interleave the check.
  PERFORM rv.id
    FROM public.program_requirement_nodes n
    JOIN public.requirement_versions rv ON rv.id=n.requirement_version_id
    JOIN public.requirements r ON r.id=rv.requirement_id
    WHERE n.program_version_id=p_version
    ORDER BY rv.id FOR SHARE OF rv,r;
  IF EXISTS (
    SELECT 1 FROM public.program_requirement_nodes n
    JOIN public.requirement_versions rv ON rv.id=n.requirement_version_id
    JOIN public.requirements r ON r.id=rv.requirement_id
    WHERE n.program_version_id=p_version
      AND (rv.state <> 'published' OR r.owner_id <> p_publisher)
  ) THEN
    RAISE EXCEPTION 'requirement version not available for publication' USING ERRCODE='23514';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.program_requirement_edges e
    JOIN public.program_requirement_nodes s ON s.id=e.source_node_id
    JOIN public.program_requirement_nodes t ON t.id=e.target_node_id
    WHERE e.program_version_id=p_version AND (
      (e.relation='member' AND (
        s.node_kind <> 'group' OR t.node_kind <> 'requirement'
        OR t.participation <> 'choice' OR s.stage <> t.stage
      )) OR
      (e.relation='depends_on' AND (
        array_position(stage_order,t.stage) > array_position(stage_order,s.stage)
        OR (s.participation <> 'optional' AND t.participation <> 'required')
      ))
    )
  ) THEN
    RAISE EXCEPTION 'invalid requirement graph relation' USING ERRCODE='23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.program_requirement_nodes n
    WHERE n.program_version_id=p_version AND n.participation='choice'
      AND NOT EXISTS (
        SELECT 1 FROM public.program_requirement_edges e
        WHERE e.program_version_id=p_version AND e.target_node_id=n.id
          AND e.relation='member'
      )
  ) THEN
    RAISE EXCEPTION 'choice requirement has no group' USING ERRCODE='23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.program_requirement_nodes g
    LEFT JOIN public.program_requirement_edges e
      ON e.program_version_id=g.program_version_id AND e.source_node_id=g.id
      AND e.relation='member'
    WHERE g.program_version_id=p_version AND g.node_kind='group'
    GROUP BY g.id,g.group_mode,g.minimum_count
    HAVING count(e.id)=0 OR
      (g.group_mode='choose_n' AND count(e.id)<g.minimum_count)
  ) THEN
    RAISE EXCEPTION 'requirement group has impossible minimum' USING ERRCODE='23514';
  END IF;

  -- UNION deduplicates reachability pairs, including in a cyclic graph.
  -- Member edges participate in cycle detection just like prerequisites.
  IF EXISTS (
    WITH RECURSIVE reach(source_id,target_id) AS (
      SELECT e.source_node_id,e.target_node_id
      FROM public.program_requirement_edges e WHERE e.program_version_id=p_version
      UNION
      SELECT reach.source_id,e.target_node_id FROM reach
      JOIN public.program_requirement_edges e ON e.source_node_id=reach.target_id
      WHERE e.program_version_id=p_version
    )
    SELECT 1 FROM reach WHERE source_id=target_id
  ) THEN
    RAISE EXCEPTION 'requirement dependency cycle' USING ERRCODE='23514';
  END IF;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.assert_program_requirement_graph(uuid,uuid)
  FROM PUBLIC, becomuna_app;

CREATE FUNCTION becomuna_auth.validate_program_requirement_publication()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE publisher uuid;
BEGIN
  -- Prevent a published graph from being reopened through a parent update.
  -- Legacy empty-graph versions retain the existing publication lifecycle.
  IF OLD.state <> 'draft' AND EXISTS (
    SELECT 1 FROM public.program_requirement_nodes n
    WHERE n.program_version_id=OLD.id
  ) THEN
    IF NEW.id IS DISTINCT FROM OLD.id
      OR NEW.program_id IS DISTINCT FROM OLD.program_id
      OR NEW.revision IS DISTINCT FROM OLD.revision
      OR NEW.description IS DISTINCT FROM OLD.description
      OR NEW.configuration IS DISTINCT FROM OLD.configuration
      OR NEW.published_at IS DISTINCT FROM OLD.published_at
      OR NEW.state NOT IN (OLD.state, 'retired') THEN
      RAISE EXCEPTION 'published program definition is immutable' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD.state <> 'draft' OR NEW.state <> 'published' THEN RETURN NEW; END IF;
  IF OLD.program_id <> NEW.program_id OR OLD.id <> NEW.id THEN
    RAISE EXCEPTION 'publication cannot reparent requirement graph' USING ERRCODE='23514';
  END IF;
  SELECT p.publisher_id INTO publisher FROM public.programs p
    WHERE p.id=NEW.program_id FOR SHARE;
  PERFORM becomuna_auth.assert_program_requirement_graph(NEW.id,publisher);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.validate_program_requirement_publication()
  FROM PUBLIC, becomuna_app;
DO $acl$ BEGIN
  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
    REVOKE ALL ON FUNCTION becomuna_auth.assert_program_requirement_graph(uuid,uuid),
      becomuna_auth.validate_program_requirement_publication()
      FROM becomuna_api_runtime;
  END IF;
END $acl$;
CREATE TRIGGER program_requirement_publication
  BEFORE UPDATE ON public.program_versions
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.validate_program_requirement_publication();
