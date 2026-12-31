-- 0306-first-program-reads: two reads the first program needs.
--
-- 1. class_curriculum: the teacher of a class reads which course it follows.
--    Until now only staff with a catalog permission and learners could, so a
--    teacher found no lesson guides. The lessons themselves were already open
--    to them.
-- 2. list_prospects: a question nobody has answered stays under "Not answered
--    yet" when the person who asked goes on to apply or enroll.
-- Replaces two functions with the same signature. No stored row changes.

CREATE OR REPLACE FUNCTION becomuna_auth.class_curriculum(p_class uuid)
 RETURNS TABLE(class_id uuid, course_version_id uuid, course_title text, adoption_id uuid, class_adoption_id uuid, pinned boolean, withdrawn boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT c.id, cv.id, cv.title, ca.id, cca.id, true,
         EXISTS (
           SELECT 1 FROM content_withdrawals w
           JOIN content_manifests m ON m.id = w.manifest_id
           WHERE m.course_version_id = cv.id AND w.effective_at <= now()
         )
  FROM classes c
  JOIN deployments d ON d.id = c.deployment_id
  JOIN class_curriculum_adoptions cca ON cca.class_id = c.id AND cca.valid_to IS NULL
  JOIN course_adoptions ca ON ca.id = cca.adoption_id
  JOIN course_versions cv ON cv.id = ca.course_version_id
  WHERE c.id = p_class AND (
    becomuna_auth.has_role_permission(d.operation_id, d.id, c.id, 'read_catalog')
    OR becomuna_auth.has_role_permission(d.operation_id, d.id, c.id, 'write_catalog')
    OR becomuna_auth.actor_teaches_class(c.id)
    OR EXISTS (
      SELECT 1 FROM class_enrollments ce
      WHERE ce.class_id = c.id AND ce.person_id = becomuna_auth.actor()
    )
  )
  ORDER BY cca.valid_from DESC
  LIMIT 1;
$function$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_prospects(p_operation uuid, p_show text, p_search text, p_limit integer, p_after uuid)
 RETURNS TABLE(prospect_id uuid, name text, email text, status text, asked_at timestamp with time zone, times_asked integer, kind text, message text, program_title text, event_title text, source text, campaign text, next_on date, due boolean, last_follow_up_at timestamp with time zone, applied boolean, enrolled boolean, may_follow boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE v_owner uuid := becomuna_auth.assert_prospects_readable(p_operation); v_today date := (now() AT TIME ZONE becomuna_auth.school_office_timezone(p_operation))::date; v_may boolean := becomuna_auth.may_follow_prospects(p_operation);
BEGIN
  RETURN QUERY
  WITH asked AS MATERIALIZED (
    SELECT p.id, p.status, coalesce(p.contact_value, '') AS email, last.*, f.next_on, f.created_at AS followed_at
    FROM prospects p
    JOIN LATERAL (SELECT a.asked_at, a.kind, a.name, a.message, a.program_title, a.event_title, a.source, a.campaign, count(*) OVER ()::integer AS times
      FROM becomuna_auth.prospect_asked(p.id) a ORDER BY a.asked_at DESC, a.entry_id LIMIT 1) last ON true
    LEFT JOIN LATERAL (SELECT f.next_on, f.created_at FROM prospect_follow_ups f WHERE f.prospect_id = p.id ORDER BY f.created_at DESC, f.id DESC LIMIT 1) f ON true
    WHERE p.owner_id = v_owner
  ), page AS MATERIALIZED (
    SELECT a.*, progress.applied, progress.enrolled FROM asked a CROSS JOIN LATERAL becomuna_auth.prospect_progress(a.id, NULL) progress
    WHERE (p_after IS NULL OR (a.asked_at, a.id) < (SELECT x.asked_at, x.id FROM asked x WHERE x.id = p_after))
      AND (nullif(btrim(p_search), '') IS NULL OR position(lower(btrim(p_search)) IN lower(concat_ws(' ', a.name, a.email, a.program_title, a.event_title))) > 0)
      AND CASE p_show WHEN 'all' THEN true WHEN 'new' THEN a.status = 'new' AND ((NOT progress.applied AND NOT progress.enrolled)
          OR EXISTS (SELECT 1 FROM becomuna_auth.prospect_asked(a.id) q WHERE q.kind IN ('question', 'website')))
        WHEN 'due' THEN a.status <> 'closed' AND a.next_on <= v_today ELSE a.status NOT IN ('closed', 'converted') AND NOT progress.applied AND NOT progress.enrolled END
    ORDER BY a.asked_at DESC, a.id DESC LIMIT greatest(1, least(coalesce(p_limit, 25), 101)))
  SELECT x.id, x.name, x.email, x.status, x.asked_at, x.times, x.kind, x.message, x.program_title, x.event_title, x.source, x.campaign, x.next_on,
    coalesce(x.status <> 'closed' AND x.next_on <= v_today, false), x.followed_at, x.applied, x.enrolled, v_may
  FROM page x ORDER BY x.asked_at DESC, x.id DESC;
END $function$;
