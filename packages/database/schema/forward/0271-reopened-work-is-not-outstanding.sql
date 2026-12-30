-- Work a teacher reopened is not outstanding while the learner may still hand
-- it in. It returns to the list when the new time passes with nothing
-- submitted, as automatic missing work already treats it.

CREATE OR REPLACE FUNCTION becomuna_auth.staff_outstanding_work(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(evaluation_id uuid, title text, learner_person_id uuid, given_name text, family_name text, due_at timestamp with time zone, expected_head integer, disposition text, released_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  SELECT e.id,i.title,ce.person_id,p.given_name,p.family_name,ar.due_at,
         COALESCE(v.revision,0),v.disposition,v.released_at
  FROM public.evaluations e
  JOIN public.gradebook_items i ON i.id=e.item_id AND i.assignment_id IS NOT NULL AND i.removed_at IS NULL
  JOIN public.class_enrollments ce ON ce.id=e.class_enrollment_id AND ce.state='active'
  JOIN public.persons p ON p.id=ce.person_id
  JOIN LATERAL (
    SELECT r.id AS recipient_id,rev.due_at
    FROM public.assignment_recipients r
    JOIN public.assignment_revisions rev ON rev.id=r.assignment_revision_id
    WHERE rev.assignment_id=i.assignment_id AND r.class_enrollment_id=ce.id
      AND rev.published_at IS NOT NULL
    ORDER BY rev.revision DESC LIMIT 1
  ) ar ON true
  LEFT JOIN LATERAL (
    SELECT r.revision,r.disposition,r.released_at FROM public.evaluation_revisions r
    WHERE r.evaluation_id=e.id ORDER BY r.revision DESC LIMIT 1
  ) v ON true
  WHERE e.class_id=p_class AND e.administration_key='none'
    AND (p_after IS NULL OR e.id>p_after)
    AND ar.due_at IS NOT NULL AND ar.due_at<now()
    AND (v.disposition IS NULL OR v.disposition='missing')
    AND NOT EXISTS (
      SELECT 1 FROM public.submissions s
      WHERE s.recipient_id=ar.recipient_id
        AND s.state IN ('submitted','reviewed','returned'))
    AND becomuna_auth.open_reopening(ar.recipient_id) IS NULL
    AND EXISTS (
      SELECT 1 FROM public.class_staff_assignments ca
      WHERE ca.class_id=p_class AND ca.person_id=becomuna_auth.actor()
        AND ca.role IN ('teacher','instructor','grader')
        AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now()))
  ORDER BY e.id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$function$;
