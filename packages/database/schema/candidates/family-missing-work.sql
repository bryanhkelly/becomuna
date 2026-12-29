-- Unregistered candidate: the work behind a family's Missing count.
--
-- class_current_grade counts work as missing once the class's own rule says so,
-- before anyone records it. The learner and family read listed recorded results
-- only, so the count could be higher than the list. This names the rest. It adds
-- one function and changes nothing that exists, so the running API keeps working.

-- Work counted as missing that has no recorded result. Its conditions are
-- class_current_grade's own: with the released results marked missing, these
-- rows add up to missing_count. An item with an unreleased result is in neither.
-- Who may read is learner_class_current_grade's decision.
CREATE FUNCTION becomuna_auth.learner_unrecorded_missing_work(
  p_learner uuid, p_class uuid, p_limit integer, p_after uuid
) RETURNS TABLE(
  work_id uuid, kind text, title text, due_at timestamptz, max_points numeric,
  counts_as text, counts_percent numeric
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  WITH ce AS (
    SELECT e.* FROM becomuna_auth.learner_class_current_grade(p_learner,p_class) g
    JOIN public.class_enrollments e ON e.id=g.class_enrollment_id),
  settings AS (
    SELECT coalesce((
      SELECT becomuna_auth.complete_grading_settings(v.rules)
      FROM public.class_grading_policies b JOIN public.grading_policy_versions v ON v.id=b.policy_version_id
      WHERE b.class_id=p_class
      ORDER BY (b.valid_from<=now() AND (b.valid_to IS NULL OR b.valid_to>now())) DESC,b.valid_from DESC LIMIT 1),
      becomuna_auth.complete_grading_settings('{}')) AS rules),
  missing AS (
    SELECT i.id AS work_id,'assignment'::text AS kind,i.title,ar.due_at,i.max_points
    FROM ce CROSS JOIN settings st
    JOIN public.evaluations e ON e.class_enrollment_id=ce.id
    JOIN public.gradebook_items i ON i.id=e.item_id
    CROSS JOIN LATERAL (
      SELECT r.id,r.due_at FROM public.assignment_revisions r
      WHERE r.assignment_id=i.assignment_id AND r.published_at IS NOT NULL
      ORDER BY r.revision DESC LIMIT 1) ar
    WHERE NOT EXISTS(SELECT 1 FROM public.evaluation_revisions h WHERE h.evaluation_id=e.id)
      AND becomuna_auth.assigned_work_is_missing(ar.id,ce.id,ar.due_at,(st.rules->>'missingGraceDays')::integer)
    UNION ALL
    SELECT ad.id,'assessment',a.title,ad.closes_at,becomuna_auth.assessment_total_points(ad.assessment_version_id)
    FROM ce CROSS JOIN settings st
    JOIN public.assessment_administrations ad ON ad.class_id=ce.class_id
    JOIN public.assessment_versions av ON av.id=ad.assessment_version_id
    JOIN public.assessments a ON a.id=av.assessment_id
    WHERE ad.state IN ('open','closed') AND becomuna_auth.assessment_applies(ad.id,ce.id)
      AND becomuna_auth.assessment_is_missing(ad.id,ce.id,(st.rules->>'missingGraceDays')::integer)
      AND NOT EXISTS(SELECT 1 FROM public.evaluations e JOIN public.gradebook_items i ON i.id=e.item_id
        WHERE i.administration_id=ad.id AND e.class_enrollment_id=ce.id))
  SELECT m.work_id,m.kind,m.title,m.due_at,m.max_points,
    st.rules->>'missing',(st.rules->>'missingPercent')::numeric
  FROM missing m CROSS JOIN settings st
  WHERE p_after IS NULL OR m.work_id>p_after
  ORDER BY m.work_id LIMIT greatest(1,least(coalesce(p_limit,50),101))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.learner_unrecorded_missing_work(uuid,uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.learner_unrecorded_missing_work(uuid,uuid,integer,uuid) TO becomuna_app;
