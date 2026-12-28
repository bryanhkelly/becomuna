-- Families see why a released result has no score.
--
-- A released result was scored, missing, excused, cleared or feedback only, but
-- the learner and family gradebook read returned only its points. This adds the
-- status beside them. It adds one function and changes nothing that exists, so
-- the running API keeps working. The teacher's reason stays with the teacher.

-- Who may read, and which revision they see, stay authorized_class_gradebook's.
CREATE FUNCTION becomuna_auth.released_gradebook(
  p_learner uuid, p_class uuid, p_limit integer, p_after uuid
) RETURNS TABLE(
  evaluation_id uuid, item_id uuid, title text, max_points numeric, revision_id uuid,
  points numeric, disposition text, feedback text, released_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT g.evaluation_id, g.item_id, g.title, g.max_points, g.revision_id,
    g.points, r.disposition::text, g.feedback, g.released_at
  FROM becomuna_auth.authorized_class_gradebook(p_learner, p_class, p_limit, p_after) g
  JOIN public.evaluation_revisions r ON r.id = g.revision_id
  ORDER BY g.evaluation_id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.released_gradebook(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.released_gradebook(uuid,uuid,integer,uuid) TO becomuna_app;
