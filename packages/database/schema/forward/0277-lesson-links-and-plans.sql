-- 0277-lesson-links-and-plans: a link of its own for an activity, and what the
-- imported plan says about a lesson for the people who teach it.
-- 1. An activity's link sits beside its instructions in its configuration, so
--    learners already receive it and a review already covers it.
-- 2. Objectives and planned sessions are read from the import record. Whoever
--    may read the teacher guides may read them; learners may not.
-- Existing tables; replaces one internal function and adds three.

-- The version token of a lesson now covers its links too.
CREATE OR REPLACE FUNCTION becomuna_auth.lesson_content_revision(p_lesson uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT md5(jsonb_build_array(g.body,COALESCE((
    SELECT jsonb_agg(jsonb_build_array(a.id,a.configuration->>'instructions',a.configuration->>'link') ORDER BY a.id)
    FROM activities a WHERE a.lesson_id=l.id
  ),'[]'::jsonb))::text)
  FROM lessons l LEFT JOIN lesson_teacher_guides g ON g.lesson_id=l.id WHERE l.id=p_lesson
$$;

-- As write_lesson_content_checked, with one link for each named activity. An
-- unknown link stays as it is; an empty one is removed.
CREATE FUNCTION becomuna_auth.write_lesson_details(
  p_session uuid,p_digest text,p_lesson uuid,p_guide text,p_activities uuid[],p_instructions text[],p_links text[],p_revision text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  -- Checks the actor, that the lesson may change, and the version read.
  PERFORM becomuna_auth.write_lesson_content_checked(
    p_session,p_digest,p_lesson,p_guide,p_activities,p_instructions,p_revision);
  IF p_links IS NULL OR cardinality(p_links)<>cardinality(p_activities)
    OR EXISTS(SELECT 1 FROM unnest(p_links) x
      WHERE x<>'' AND (length(x)>2000 OR x !~ '^https://[^[:space:]<>"]+$')) THEN
    RAISE EXCEPTION 'lesson content is not valid' USING ERRCODE='check_violation';
  END IF;
  UPDATE activities a
     SET configuration=CASE WHEN x.link='' THEN a.configuration-'link'
                            ELSE a.configuration||jsonb_build_object('link',x.link) END
    FROM unnest(p_activities,p_links) x(id,link)
   WHERE x.link IS NOT NULL AND a.id=x.id AND a.lesson_id=p_lesson
     AND jsonb_typeof(a.configuration)='object';
  RETURN p_lesson;
END $$;

-- The plan an imported course version came from, as its import compiled it.
CREATE FUNCTION becomuna_auth.course_version_plan(p_course_version uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT c.value FROM curriculum_external_refs r
    JOIN curriculum_imports i ON i.id=r.import_id
     AND i.format='curriculum-plan/v1' AND i.state='imported'
    CROSS JOIN LATERAL jsonb_array_elements(i.report->'compiled'->'candidates') c
   WHERE r.course_version_id=p_course_version
     AND c.value->>'courseVersionId'=p_course_version::text
   LIMIT 1
$$;

CREATE FUNCTION becomuna_auth.course_lesson_details(p_course_version uuid)
RETURNS TABLE (unit_title text,lesson_id uuid,lesson_title text,teacher_guide text,
  activity_id uuid,activity_title text,activity_kind text,instructions text,editable boolean,revision text,
  link text,objectives jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH planned AS MATERIALIZED (
    SELECT (l.value->>'id')::uuid AS id,l.value->'objectives' AS objectives
      FROM (SELECT becomuna_auth.course_version_plan(p_course_version) AS plan) p
      CROSS JOIN LATERAL jsonb_array_elements(p.plan->'units') u
      CROSS JOIN LATERAL jsonb_array_elements(u.value->'lessons') l
  )
  SELECT c.unit_title,c.lesson_id,c.lesson_title,c.teacher_guide,c.activity_id,c.activity_title,
         c.activity_kind,c.instructions,c.editable,c.revision,
         CASE WHEN jsonb_typeof(a.configuration)='object' THEN a.configuration->>'link' END,
         COALESCE(p.objectives,'[]'::jsonb)
    -- Decides who may read, and in which order.
    FROM becomuna_auth.course_lesson_content_with_revision(p_course_version) WITH ORDINALITY
      c(unit_title,lesson_id,lesson_title,teacher_guide,activity_id,activity_title,activity_kind,
        instructions,editable,revision,place)
    LEFT JOIN activities a ON a.id=c.activity_id
    LEFT JOIN planned p ON p.id=c.lesson_id
   ORDER BY c.place
$$;

-- Each way of delivering the course and its sessions, in plan order. Empty for
-- a course that was not imported, and for anyone who may not read its lessons.
CREATE FUNCTION becomuna_auth.course_delivery_plans(p_course_version uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH course AS MATERIALIZED (
    SELECT becomuna_auth.course_version_plan(p_course_version) AS plan
     WHERE EXISTS (SELECT 1 FROM becomuna_auth.course_lesson_content(p_course_version))
  ), lesson AS MATERIALIZED (
    SELECT l.value->>'externalKey' AS key,l.value->>'id' AS id,u.ordinality AS unit_place,l.ordinality AS place
      FROM course c
      CROSS JOIN LATERAL jsonb_array_elements(c.plan->'units') WITH ORDINALITY u
      CROSS JOIN LATERAL jsonb_array_elements(u.value->'lessons') WITH ORDINALITY l
  )
  SELECT COALESCE(jsonb_agg(jsonb_build_object('mode',d.value->>'mode','sessions',(
      SELECT COALESCE(jsonb_agg(jsonb_build_object('title',s.value->>'title','minutes',s.value->'minutes',
          'lessonIds',(SELECT COALESCE(jsonb_agg(l.id ORDER BY l.unit_place,l.place),'[]'::jsonb)
            FROM lesson l WHERE s.value->'lessonKeys' ? l.key)) ORDER BY s.ordinality),'[]'::jsonb)
        FROM jsonb_array_elements(d.value->'sessions') WITH ORDINALITY s)) ORDER BY d.ordinality),'[]'::jsonb)
    FROM course c CROSS JOIN LATERAL jsonb_array_elements(c.plan->'deliveryPlans') WITH ORDINALITY d
$$;

REVOKE ALL ON FUNCTION becomuna_auth.course_version_plan(uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.write_lesson_details(uuid,text,uuid,text,uuid[],text[],text[],text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.course_lesson_details(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.course_delivery_plans(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.write_lesson_details(uuid,text,uuid,text,uuid[],text[],text[],text),
  becomuna_auth.course_lesson_details(uuid),
  becomuna_auth.course_delivery_plans(uuid) TO becomuna_app;
