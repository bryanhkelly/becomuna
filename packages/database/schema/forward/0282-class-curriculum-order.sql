-- 0282-class-curriculum-order: list a class's activities in course order.
-- They were paged by activity id, so a course appeared out of order. They now
-- follow unit, lesson and activity position. The cursor is still an activity
-- id, so the signature, the API and its clients do not change.

CREATE OR REPLACE FUNCTION becomuna_auth.my_class_curriculum(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(activity_id uuid, lesson_id uuid, lesson_title text, unit_id uuid, unit_title text, activity_title text, kind text, configuration jsonb, lesson_position integer, activity_position integer, completed_at timestamp with time zone, asset_ids uuid[])
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT a.id,l.id,l.title,u.id,u.title,a.title,a.kind,a.configuration,l.position,a.position,
        (SELECT min(ac.completed_at) FROM activity_completions ac JOIN class_enrollments own
          ON own.id=ac.class_enrollment_id
         WHERE own.class_id=p_class AND own.person_id=becomuna_auth.actor() AND ac.activity_id=a.id),
        COALESCE((SELECT array_agg(aa.asset_id ORDER BY aa.position,aa.id)
          FROM activity_assets aa WHERE aa.activity_id=a.id),ARRAY[]::uuid[])
 FROM classes c
 JOIN deployments d ON d.id=c.deployment_id
 JOIN class_curriculum_adoptions cca ON cca.class_id=c.id
  AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
 JOIN course_adoptions ca ON ca.id=cca.adoption_id
 JOIN course_units u ON u.course_version_id=ca.course_version_id
 JOIN lessons l ON l.unit_id=u.id
 JOIN activities a ON a.lesson_id=l.id
 WHERE c.id=p_class AND (p_after IS NULL OR (u.position,u.id,l.position,l.id,a.position,a.id)>(
   SELECT au.position,au.id,al.position,al.id,aa.position,aa.id
   FROM activities aa JOIN lessons al ON al.id=aa.lesson_id JOIN course_units au ON au.id=al.unit_id
   WHERE aa.id=p_after))
 AND becomuna_auth.curriculum_adoption_accessible(ca.id,d.operation_id)
 AND (
   EXISTS(SELECT 1 FROM class_enrollments ce WHERE ce.class_id=c.id
     AND ce.person_id=becomuna_auth.actor() AND ce.state='active'
     AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now()))
   OR EXISTS(SELECT 1 FROM class_staff_assignments ca2 WHERE ca2.class_id=c.id
     AND ca2.person_id=becomuna_auth.actor()
     AND ca2.valid_from<=now() AND (ca2.valid_to IS NULL OR ca2.valid_to>now()))
 )
 ORDER BY u.position,u.id,l.position,l.id,a.position,a.id LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),101)
$function$;
