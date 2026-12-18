-- Role-specific projections for the existing assignment/submission/gradebook
-- lifecycle. No learner receives a class-wide submission or unreleased grade.
CREATE FUNCTION becomuna_auth.my_class_submissions(
  p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL
) RETURNS TABLE (
  submission_id uuid, revision_id uuid, assignment_id uuid, state text,
  revision integer, submitted_at timestamptz
) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT s.id, sr.id, ar_rev.assignment_id, s.state, sr.revision, sr.submitted_at
  FROM public.submissions s
  JOIN public.assignment_recipients ar ON ar.id=s.recipient_id
  JOIN public.class_enrollments ce ON ce.id=ar.class_enrollment_id
  JOIN public.assignment_revisions ar_rev ON ar_rev.id=ar.assignment_revision_id
  JOIN LATERAL (
    SELECT r.* FROM public.submission_revisions r WHERE r.submission_id=s.id
    ORDER BY r.revision DESC LIMIT 1
  ) sr ON true
  WHERE ce.class_id=p_class AND ce.person_id=becomuna_auth.actor()
    AND (p_after IS NULL OR s.id>p_after)
  ORDER BY s.id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

CREATE FUNCTION becomuna_auth.staff_class_assignments(
  p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL
) RETURNS TABLE (
  assignment_id uuid, title text, state text, revision_id uuid,
  revision integer, instructions text, due_at timestamptz
) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT a.id,a.title,a.state,r.id,r.revision,r.instructions,r.due_at
  FROM public.assignments a
  JOIN LATERAL (
    SELECT ar.* FROM public.assignment_revisions ar WHERE ar.assignment_id=a.id
    ORDER BY ar.revision DESC LIMIT 1
  ) r ON true
  WHERE a.class_id=p_class AND (p_after IS NULL OR a.id>p_after)
    AND EXISTS (
      SELECT 1 FROM public.class_staff_assignments ca
      WHERE ca.class_id=p_class AND ca.person_id=becomuna_auth.actor()
        AND ca.role IN ('teacher','instructor','grader')
        AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
    )
  ORDER BY a.id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

CREATE FUNCTION becomuna_auth.staff_class_gradebook(
  p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL
) RETURNS TABLE (
  evaluation_id uuid, item_id uuid, title text, max_points numeric,
  learner_person_id uuid, given_name text, family_name text,
  revision_id uuid, revision integer, points numeric, feedback text,
  disposition text, state text, released_at timestamptz
) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT e.id,i.id,i.title,i.max_points,ce.person_id,p.given_name,p.family_name,
         v.id,v.revision,v.points,v.feedback,v.disposition,v.state,v.released_at
  FROM public.evaluations e
  JOIN public.gradebook_items i ON i.id=e.item_id
  JOIN public.class_enrollments ce ON ce.id=e.class_enrollment_id
  JOIN public.persons p ON p.id=ce.person_id
  JOIN LATERAL (
    SELECT r.* FROM public.evaluation_revisions r WHERE r.evaluation_id=e.id
    ORDER BY r.revision DESC LIMIT 1
  ) v ON true
  WHERE e.class_id=p_class AND (p_after IS NULL OR e.id>p_after)
    AND EXISTS (
      SELECT 1 FROM public.class_staff_assignments ca
      WHERE ca.class_id=p_class AND ca.person_id=becomuna_auth.actor()
        AND ca.role IN ('teacher','instructor','grader')
        AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
    )
    AND becomuna_auth.can_read_evaluation(ce.id,v.released_at)
  ORDER BY e.id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

-- Extend the existing teacher-only projection, preserving its class-staff
-- and pagination gates. Only actual submitted revisions expose work/assets.
CREATE FUNCTION becomuna_auth.staff_submission_review(
  p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL
) RETURNS TABLE (
  submission_id uuid, revision_id uuid, recipient_id uuid, assignment_id uuid,
  evaluation_id uuid, learner_person_id uuid, given_name text, family_name text,
  state text, revision integer, expected_head integer, points numeric,
  feedback text, released_at timestamptz, response jsonb, assignment_title text,
  submitted_at timestamptz, releasable_grade_revision_id uuid, attachments jsonb
) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT s.submission_id,s.revision_id,s.recipient_id,s.assignment_id,
         s.evaluation_id,s.learner_person_id,s.given_name,s.family_name,
         s.state,s.revision,s.expected_head,s.points,s.feedback,s.released_at,
         CASE WHEN sr.submitted_at IS NOT NULL AND s.state IN ('submitted','reviewed','returned')
              THEN s.response END,
         a.title,sr.submitted_at,
         CASE WHEN head.state='finalized' AND head.released_at IS NULL
                    AND head.submission_revision_id=s.revision_id THEN head.id END,
         CASE WHEN sr.submitted_at IS NOT NULL AND s.state IN ('submitted','reviewed','returned')
           THEN coalesce((
             SELECT jsonb_agg(jsonb_build_object('assetId',sa.asset_id,'contentType',f.content_type)
                              ORDER BY sa.id)
             FROM public.submission_assets sa
             JOIN public.file_upload_intents f ON f.activated_asset_id=sa.asset_id
             JOIN public.assignment_recipients ar ON ar.id=s.recipient_id
             JOIN public.class_enrollments ce ON ce.id=ar.class_enrollment_id
             WHERE sa.revision_id=s.revision_id AND f.state='verified'
               AND f.recipient_id=s.recipient_id AND f.actor_id=s.learner_person_id
               AND f.operation_id=ce.operation_id
           ),'[]'::jsonb) ELSE '[]'::jsonb END
  FROM becomuna_auth.class_submissions(p_class,p_limit,p_after) s
  JOIN public.assignments a ON a.id=s.assignment_id
  JOIN public.submission_revisions sr ON sr.id=s.revision_id
  LEFT JOIN LATERAL (
    SELECT r.* FROM public.evaluation_revisions r WHERE r.evaluation_id=s.evaluation_id
    ORDER BY r.revision DESC LIMIT 1
  ) head ON true
  ORDER BY s.submission_id
$$;

REVOKE ALL ON FUNCTION becomuna_auth.my_class_submissions(uuid,integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.staff_class_assignments(uuid,integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.staff_class_gradebook(uuid,integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.staff_submission_review(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_class_submissions(uuid,integer,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.staff_class_assignments(uuid,integer,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.staff_class_gradebook(uuid,integer,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.staff_submission_review(uuid,integer,uuid) TO becomuna_app;
