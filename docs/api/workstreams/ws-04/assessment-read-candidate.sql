-- WS-04 candidate for WS-00 review; not an allocated or applied migration.
-- Self-context delivery only; never join item_secure_keys or score tables.
CREATE FUNCTION becomuna_auth.my_fixed_assessment_items(
  p_session uuid, p_digest text, p_attempt uuid,
  p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL
)
RETURNS TABLE (
  item_id uuid, position integer, max_points numeric,
  prompt jsonb, response_revision integer, response jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; after_position integer;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session,p_digest);
  IF NOT EXISTS (
    SELECT 1 FROM assessment_attempts a
    JOIN class_enrollments ce ON ce.id=a.class_enrollment_id
    JOIN assessment_administrations ad ON ad.id=a.administration_id
    JOIN classes c ON c.id=ce.class_id
    JOIN deployments d ON d.id=c.deployment_id
    JOIN enrollments e ON e.id=ce.enrollment_id
    WHERE a.id=p_attempt AND ce.person_id=actor_id
      AND ce.state='active' AND a.state='started'
      AND c.state='active' AND d.state='active' AND e.state='active'
      AND (c.starts_at IS NULL OR c.starts_at<=now())
      AND (c.ends_at IS NULL OR c.ends_at>now())
      AND (d.starts_at IS NULL OR d.starts_at<=now())
      AND (d.ends_at IS NULL OR d.ends_at>now())
      AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
      AND ad.state='open' AND ad.opens_at<=now()
      AND (ad.closes_at IS NULL OR ad.closes_at>now())
      AND (NOT a.requires_access_grant OR EXISTS (
        SELECT 1 FROM assessment_access_grants g
        WHERE g.id=a.access_grant_id AND g.administration_id=ad.id
          AND g.class_enrollment_id=ce.id AND g.revoked_at IS NULL
          AND g.valid_from<=now() AND g.valid_to>now()
      ))
  ) THEN
    RAISE EXCEPTION 'assessment attempt not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_after IS NOT NULL THEN
    SELECT ai.position INTO after_position FROM assessment_attempt_items ai
    WHERE ai.attempt_id=p_attempt AND ai.id=p_after;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'assessment cursor not found' USING ERRCODE='no_data_found';
    END IF;
  END IF;
  RETURN QUERY
    SELECT ai.id, ai.position, ai.max_points, iv.prompt,
      COALESCE(r.revision,0), r.response
    FROM assessment_attempt_items ai
    JOIN item_versions iv ON iv.id=ai.item_version_id
    LEFT JOIN LATERAL (
      SELECT ar.revision, ar.response FROM assessment_responses ar
      WHERE ar.attempt_id=p_attempt AND ar.attempt_item_id=ai.id
      ORDER BY ar.revision DESC LIMIT 1
    ) r ON true
    WHERE ai.attempt_id=p_attempt AND (p_after IS NULL OR ai.position>after_position)
    ORDER BY ai.position
    LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),101);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.my_fixed_assessment_items(uuid,text,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_fixed_assessment_items(uuid,text,uuid,integer,uuid) TO becomuna_app;
