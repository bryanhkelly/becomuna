-- Supervision block learner roster for room presence: current enrollees of the
-- Class session sharing the block's calendar event, with any open presence.

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_supervision_block_roster(
  p_block uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE(
  enrollment_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  presence_id uuid,
  arrived_at timestamptz,
  on_site boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT DISTINCT ON (e.id)
    e.id,
    pe.id,
    pe.given_name,
    pe.family_name,
    pp.id,
    pp.arrived_at,
    (pp.id IS NOT NULL AND pp.departed_at IS NULL) AS on_site
  FROM supervision_blocks b
  JOIN spaces block_space ON block_space.id = b.space_id
  JOIN class_sessions cs ON cs.event_id = b.event_id
  -- Learners arrive before the facilitator opens the run, so eligibility is
  -- the Class's current enrollment, not run-time session participants.
  JOIN class_enrollments ce
    ON ce.class_id = cs.class_id AND ce.state = 'active'
   AND ce.starts_at <= now() AND (ce.ends_at IS NULL OR ce.ends_at > now())
  JOIN enrollments e ON e.id = ce.enrollment_id AND e.state = 'active'
  JOIN deployments d ON d.id = e.deployment_id AND d.operation_id = b.operation_id
  JOIN persons pe ON pe.id = e.person_id
  LEFT JOIN physical_presence pp
    ON pp.block_id = b.id AND pp.enrollment_id = e.id AND pp.departed_at IS NULL
  WHERE b.id = p_block
    AND (p_after IS NULL OR e.id > p_after)
    AND becomuna_auth.effective_grant(
      e.person_id, b.operation_id, d.id, NULL, 'write_presence'
    )
    AND EXISTS (
      SELECT 1 FROM supervision_staff ss
      WHERE ss.block_id = b.id
        AND ss.person_id = becomuna_auth.actor()
        AND ss.released_at IS NULL
    )
    AND EXISTS (
      SELECT 1 FROM operation_sites os
      WHERE os.operation_id = b.operation_id
        AND os.site_id = block_space.site_id
        AND os.valid_from <= now()
        AND (os.valid_to IS NULL OR os.valid_to > now())
    )
  ORDER BY e.id, pp.arrived_at DESC NULLS LAST
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
$$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_supervision_block_roster(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_supervision_block_roster(uuid,integer,uuid) TO becomuna_app;