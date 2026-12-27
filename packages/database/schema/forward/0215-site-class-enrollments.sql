-- 0215: staff see the class enrollments of the sites they work at.
--
-- Product owner, December 27: show staff their site's enrollments. The
-- Enrollment page listed only the reader's own classes and those of learners
-- they support. The same staff who find an organization's learners in People
-- (0208) now read those learners' class enrollments by name: those who manage
-- the organization or write enrollment, at the operation or at a site it runs.
--
-- Current enrollments come first, then learners by name. p_operation and p_site
-- narrow the list to the workspace the reader chose. A site keeps the programs
-- of operations there, except those offered only at other sites; a program with
-- no site, such as an online one, stays. This only adds a read.

CREATE FUNCTION becomuna_auth.staff_class_enrollments(
  p_organization uuid,
  p_operation uuid DEFAULT NULL,
  p_site uuid DEFAULT NULL,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE (
  class_enrollment_id uuid,
  enrollment_id uuid,
  person_id uuid,
  learner_name text,
  class_id uuid,
  class_title text,
  deployment_id uuid,
  deployment_name text,
  state text,
  credit_mode text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  readable uuid[];
BEGIN
  SELECT array_agg(operation.id) INTO readable
  FROM operations operation
  WHERE operation.id IN (SELECT becomuna_auth.actor_enrollment_operations(p_organization))
    AND operation.status = 'active'
    AND (p_operation IS NULL OR operation.id = p_operation)
    AND (p_site IS NULL OR EXISTS (
      SELECT 1 FROM operation_sites link
      WHERE link.operation_id = operation.id AND link.site_id = p_site AND link.valid_to IS NULL
    ));
  IF readable IS NULL THEN
    RAISE EXCEPTION 'class enrollments not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;

  RETURN QUERY
  WITH listed AS (
    SELECT placement.id, placement.enrollment_id, placement.person_id,
      coalesce(person.preferred_name, person.given_name) || ' ' || person.family_name AS learner,
      class.id AS class_id, class.title, deployment.id AS deployment_id, deployment.name,
      placement.state, placement.credit_mode,
      -- Sorted by family name, as People is.
      ROW(placement.state NOT IN ('pending', 'active'), lower(person.family_name),
        lower(person.given_name), lower(class.title), placement.id) AS position
    FROM class_enrollments placement
    JOIN persons person ON person.id = placement.person_id
    JOIN classes class ON class.id = placement.class_id
    JOIN deployments deployment ON deployment.id = placement.deployment_id
    WHERE placement.operation_id = ANY (readable)
      AND (
        p_site IS NULL
        OR NOT EXISTS (
          SELECT 1 FROM deployment_sites offered WHERE offered.deployment_id = deployment.id
        )
        OR EXISTS (
          SELECT 1 FROM deployment_sites offered
          WHERE offered.deployment_id = deployment.id AND offered.site_id = p_site
        )
      )
  )
  SELECT listed.id, listed.enrollment_id, listed.person_id, listed.learner,
    listed.class_id, listed.title, listed.deployment_id, listed.name,
    listed.state, listed.credit_mode
  FROM listed
  WHERE p_after IS NULL
    OR listed.position > (SELECT last.position FROM listed last WHERE last.id = p_after)
  ORDER BY listed.position
  LIMIT LEAST(GREATEST(COALESCE(p_limit, 50), 1), 101);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.staff_class_enrollments(uuid,uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.staff_class_enrollments(uuid,uuid,uuid,integer,uuid) TO becomuna_app;
