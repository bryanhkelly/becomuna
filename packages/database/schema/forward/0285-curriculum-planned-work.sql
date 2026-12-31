-- 0285-curriculum-planned-work: the assignments, assessments, rubrics and
-- grading rules of an imported curriculum plan reach the classes that use it.
-- 1. Publishing a course publishes its assessments to the organization's item
--    bank through the existing authoring functions.
-- 2. Authors read the planned work with its answer keys. Class staff read it
--    without them, and learners do not read it at all.
-- 3. A teacher adds planned assignments to the class as drafts. Publishing one,
--    or opening a planned assessment, applies its rubric and grade category.
-- The plan stays in its import record. Existing tables; adds functions only.

-- Create and publish what the plan of a published course version calls for.
-- The import made every id from the content, so what is already there is the
-- same work and stays as it is.
CREATE FUNCTION becomuna_auth.publish_curriculum_assessments(
  p_session uuid,p_digest text,p_operation uuid,p_course_version uuid
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE publisher uuid; plan jsonb; bank uuid; quiz jsonb; item jsonb; published integer:=0;
BEGIN
  PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
  SELECT o.operator_id INTO publisher FROM public.operations o
    JOIN public.courses c ON c.publisher_id=o.operator_id
    JOIN public.course_versions v ON v.course_id=c.id
    WHERE o.id=p_operation AND o.status='active' AND v.id=p_course_version AND v.state='published';
  IF publisher IS NULL THEN
    RAISE EXCEPTION 'curriculum assessments unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  plan:=becomuna_auth.course_version_plan(p_course_version);
  bank:=(plan#>>'{itemBank,id}')::uuid;
  IF bank IS NULL THEN RETURN 0; END IF;
  IF NOT becomuna_auth.actor_has_organization_permission(publisher,'write_catalog') THEN
    RAISE EXCEPTION 'curriculum assessments unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  -- Two courses of one package can share a lesson and its assessments.
  PERFORM pg_advisory_xact_lock(hashtextextended('curriculum-item-bank/'||bank::text,0));
  INSERT INTO public.item_banks(id,owner_id,name)
    VALUES(bank,publisher,plan#>>'{itemBank,title}') ON CONFLICT(id) DO NOTHING;
  IF NOT EXISTS(SELECT 1 FROM public.item_banks b WHERE b.id=bank AND b.owner_id=publisher) THEN
    RAISE EXCEPTION 'curriculum assessments unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  FOR quiz IN
    SELECT q.value FROM jsonb_array_elements(plan->'units') u
      CROSS JOIN LATERAL jsonb_array_elements(u.value->'lessons') l
      CROSS JOIN LATERAL jsonb_array_elements(coalesce(l.value->'assessments','[]'::jsonb)) q
  LOOP
    CONTINUE WHEN EXISTS(SELECT 1 FROM public.assessment_versions v
      WHERE v.id=(quiz->>'assessmentVersionId')::uuid);
    FOR item IN SELECT i.value FROM jsonb_array_elements(quiz->'items') i LOOP
      CONTINUE WHEN EXISTS(SELECT 1 FROM public.item_versions v WHERE v.id=(item->>'itemVersionId')::uuid);
      PERFORM becomuna_auth.author_assessment_item(p_session,p_digest,bank,
        (item->>'itemId')::uuid,(item->>'itemVersionId')::uuid,(item->>'keyId')::uuid,
        item->>'kind',item->'prompt',(item->>'maxPoints')::numeric,item->'scoringKey');
      PERFORM becomuna_auth.publish_assessment_item(p_session,p_digest,(item->>'itemVersionId')::uuid);
    END LOOP;
    PERFORM becomuna_auth.author_assessment_form(p_session,p_digest,publisher,
      (quiz->>'assessmentId')::uuid,(quiz->>'assessmentVersionId')::uuid,quiz->>'title',
      jsonb_build_object('title',quiz->>'title','delivery','fixed'),
      (SELECT jsonb_agg(jsonb_build_object('versionItemId',i.value->'versionItemId',
          'itemVersionId',i.value->'itemVersionId','position',i.ordinality) ORDER BY i.ordinality)
        FROM jsonb_array_elements(quiz->'items') WITH ORDINALITY i));
    PERFORM becomuna_auth.publish_assessment_form(p_session,p_digest,(quiz->>'assessmentVersionId')::uuid);
    published:=published+1;
  END LOOP;
  RETURN published;
END $$;

-- What a plan calls for in a course version, with answer keys, for its authors.
CREATE FUNCTION becomuna_auth.course_planned_work(p_course_version uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT jsonb_build_object('grading',c.plan->'grading','lessons',(
      SELECT coalesce(jsonb_agg(jsonb_build_object('lessonId',l.value->'id','title',l.value->'title',
          'assignments',coalesce(l.value->'assignments','[]'::jsonb),
          'assessments',coalesce(l.value->'assessments','[]'::jsonb)) ORDER BY u.ordinality,l.ordinality),'[]'::jsonb)
        FROM jsonb_array_elements(c.plan->'units') WITH ORDINALITY u
        CROSS JOIN LATERAL jsonb_array_elements(u.value->'lessons') WITH ORDINALITY l
       WHERE l.value ?| ARRAY['assignments','assessments']))
    FROM (SELECT coalesce(becomuna_auth.course_version_plan(p_course_version),'{"units":[]}'::jsonb) AS plan
           WHERE becomuna_auth.may_write_course(p_course_version)) c
$$;

-- The plan of the course version a class uses now.
CREATE FUNCTION becomuna_auth.class_curriculum_plan(p_class uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT becomuna_auth.course_version_plan(ca.course_version_id)
    FROM public.class_curriculum_adoptions cca JOIN public.course_adoptions ca ON ca.id=cca.adoption_id
   WHERE cca.class_id=p_class AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
   ORDER BY cca.valid_from DESC LIMIT 1
$$;

-- The one assignment a class has for a planned assignment.
CREATE FUNCTION becomuna_auth.class_planned_assignment_id(p_class uuid,p_planned uuid) RETURNS uuid
LANGUAGE sql IMMUTABLE STRICT SET search_path=pg_catalog,pg_temp AS $$
  SELECT overlay(overlay(md5('class-planned-work/'||p_class::text||'/'||p_planned::text)
    placing '4' from 13) placing '8' from 17)::uuid
$$;

-- The planned assignments of a class in teaching order, each once.
CREATE FUNCTION becomuna_auth.class_planned_assignments(p_class uuid)
RETURNS TABLE(assignment_id uuid,lesson_title text,item jsonb,place bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT becomuna_auth.class_planned_assignment_id(p_class,x.planned),x.lesson_title,x.item,
         row_number() OVER (ORDER BY x.unit_place,x.lesson_place,x.item_place)
    FROM (
      SELECT DISTINCT ON ((a.value->>'id')::uuid) (a.value->>'id')::uuid AS planned,l.value->>'title' AS lesson_title,
             a.value AS item,u.ordinality AS unit_place,l.ordinality AS lesson_place,a.ordinality AS item_place
        FROM (SELECT becomuna_auth.class_curriculum_plan(p_class) AS plan) c
        CROSS JOIN LATERAL jsonb_array_elements(c.plan->'units') WITH ORDINALITY u
        CROSS JOIN LATERAL jsonb_array_elements(u.value->'lessons') WITH ORDINALITY l
        CROSS JOIN LATERAL jsonb_array_elements(coalesce(l.value->'assignments','[]'::jsonb)) WITH ORDINALITY a
       ORDER BY (a.value->>'id')::uuid,u.ordinality,l.ordinality,a.ordinality) x
$$;

-- The planned assessments of a class in teaching order, each once.
CREATE FUNCTION becomuna_auth.class_planned_assessments(p_class uuid)
RETURNS TABLE(assessment_version_id uuid,lesson_title text,item jsonb,place bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT x.version_id,x.lesson_title,x.item,row_number() OVER (ORDER BY x.unit_place,x.lesson_place,x.item_place)
    FROM (
      SELECT DISTINCT ON ((a.value->>'assessmentVersionId')::uuid) (a.value->>'assessmentVersionId')::uuid AS version_id,
             l.value->>'title' AS lesson_title,a.value AS item,
             u.ordinality AS unit_place,l.ordinality AS lesson_place,a.ordinality AS item_place
        FROM (SELECT becomuna_auth.class_curriculum_plan(p_class) AS plan) c
        CROSS JOIN LATERAL jsonb_array_elements(c.plan->'units') WITH ORDINALITY u
        CROSS JOIN LATERAL jsonb_array_elements(u.value->'lessons') WITH ORDINALITY l
        CROSS JOIN LATERAL jsonb_array_elements(coalesce(l.value->'assessments','[]'::jsonb)) WITH ORDINALITY a
       ORDER BY (a.value->>'assessmentVersionId')::uuid,u.ordinality,l.ordinality,a.ordinality) x
$$;

-- The work a class's course plans and how far the class is with it. For staff
-- who teach or grade the class and for whoever sets its grading rules.
-- Questions and answer keys are never part of it.
CREATE FUNCTION becomuna_auth.class_planned_work(p_class uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT jsonb_build_object(
    'grading',becomuna_auth.class_curriculum_plan(p_class)->'grading',
    'gradingConfigured',EXISTS(SELECT 1 FROM public.class_grading_policies g WHERE g.class_id=p_class),
    'assignments',(
      SELECT coalesce(jsonb_agg(jsonb_build_object('assignmentId',x.assignment_id,'lessonTitle',x.lesson_title,
          'title',x.item->'title','instructions',x.item->'instructions','points',x.item->'points',
          'gradeCategory',x.item->'gradeCategory','rubric',coalesce(x.item->'rubric','[]'::jsonb),
          'state',coalesce(a.state,'planned')) ORDER BY x.place),'[]'::jsonb)
        FROM becomuna_auth.class_planned_assignments(p_class) x
        LEFT JOIN public.assignments a ON a.id=x.assignment_id AND a.class_id=p_class),
    'assessments',(
      SELECT coalesce(jsonb_agg(jsonb_build_object('assessmentVersionId',x.assessment_version_id,
          'lessonTitle',x.lesson_title,'title',x.item->'title','purpose',x.item->'purpose','points',x.item->'points',
          'gradeCategory',x.item->'gradeCategory','questionCount',jsonb_array_length(x.item->'items'),
          'administrationCount',(SELECT count(*) FROM public.assessment_administrations ad
            WHERE ad.class_id=p_class AND ad.assessment_version_id=x.assessment_version_id)) ORDER BY x.place),'[]'::jsonb)
        FROM becomuna_auth.class_planned_assessments(p_class) x))
   FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id
  WHERE c.id=p_class AND (
    becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'issue_academic_record')
    OR EXISTS(SELECT 1 FROM public.class_staff_assignments s WHERE s.class_id=c.id
      AND s.person_id=becomuna_auth.actor() AND s.role IN ('teacher','instructor','grader')
      AND s.valid_from<=now() AND (s.valid_to IS NULL OR s.valid_to>now())))
$$;

-- Add planned assignments to the class as drafts. One the class already has,
-- in any state, stays as the teacher left it.
CREATE FUNCTION becomuna_auth.add_class_planned_assignments(
  p_session uuid,p_digest text,p_class uuid,p_assignments uuid[]
) RETURNS uuid[]
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE planned record; added uuid[]:='{}'; found_count integer:=0;
BEGIN
  PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,p_class);
  PERFORM 1 FROM public.classes WHERE id=p_class FOR UPDATE;
  FOR planned IN SELECT * FROM becomuna_auth.class_planned_assignments(p_class) x
    WHERE x.assignment_id=ANY(p_assignments) ORDER BY x.place
  LOOP
    found_count:=found_count+1;
    CONTINUE WHEN EXISTS(SELECT 1 FROM public.assignments a WHERE a.id=planned.assignment_id);
    PERFORM becomuna_auth.create_assignment(p_session,p_digest,p_class,planned.assignment_id,
      gen_random_uuid(),planned.item->>'title',planned.item->>'instructions',NULL);
    added:=added||planned.assignment_id;
  END LOOP;
  IF found_count=0 OR found_count<>(SELECT count(DISTINCT x) FROM unnest(p_assignments) x) THEN
    RAISE EXCEPTION 'planned assignment not found' USING ERRCODE='no_data_found';
  END IF;
  RETURN added;
END $$;

-- Give work that came from the plan its rubric and grade category, once it is
-- in the gradebook. What the teacher set by hand stays: a rubric needs the
-- planned points, and a category must be one the class's grading rules have.
CREATE FUNCTION becomuna_auth.apply_planned_grading(
  p_session uuid,p_digest text,p_class uuid,p_assignment uuid,p_administration uuid
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE planned jsonb; item public.gradebook_items%ROWTYPE; administration public.assessment_administrations%ROWTYPE;
  rubric uuid;
BEGIN
  PERFORM becomuna_auth.require_learning_staff(p_session,p_digest,p_class);
  IF p_assignment IS NOT NULL THEN
    SELECT x.item INTO planned FROM becomuna_auth.class_planned_assignments(p_class) x WHERE x.assignment_id=p_assignment;
    SELECT * INTO item FROM public.gradebook_items i
      WHERE i.class_id=p_class AND i.assignment_id=p_assignment AND i.administration_key='none';
    IF planned IS NULL OR item.id IS NULL THEN RETURN; END IF;
    -- Given once, so a repeated publication cannot undo a rubric the teacher
    -- has changed or removed since.
    rubric:=becomuna_auth.class_planned_assignment_id(p_class,item.id);
    IF planned ? 'rubric' AND item.rubric_version_id IS NULL AND item.max_points=(planned->>'points')::numeric
      AND NOT EXISTS(SELECT 1 FROM public.rubric_versions v WHERE v.id=rubric) THEN
      PERFORM becomuna_auth.set_gradebook_item_rubric(p_session,p_digest,p_class,item.id,rubric,planned->'rubric');
    END IF;
    IF item.category='assignment' AND becomuna_auth.class_has_grade_category(p_class,planned->>'gradeCategory') THEN
      PERFORM becomuna_auth.set_gradebook_item_category(p_session,p_digest,p_class,item.id,NULL,planned->>'gradeCategory');
    END IF;
  ELSE
    SELECT * INTO administration FROM public.assessment_administrations ad
      WHERE ad.id=p_administration AND ad.class_id=p_class AND ad.purpose='assessed' AND ad.state='open';
    SELECT x.item INTO planned FROM becomuna_auth.class_planned_assessments(p_class) x
      WHERE x.assessment_version_id=administration.assessment_version_id;
    IF planned IS NULL OR EXISTS(SELECT 1 FROM public.gradebook_items i WHERE i.administration_id=administration.id) THEN
      RETURN;
    END IF;
    IF becomuna_auth.class_has_grade_category(p_class,planned->>'gradeCategory') THEN
      PERFORM becomuna_auth.set_gradebook_item_category(p_session,p_digest,p_class,administration.id,
        gen_random_uuid(),planned->>'gradeCategory');
    END IF;
  END IF;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.class_curriculum_plan(uuid),
  becomuna_auth.class_planned_assignment_id(uuid,uuid),
  becomuna_auth.class_planned_assignments(uuid),
  becomuna_auth.class_planned_assessments(uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.publish_curriculum_assessments(uuid,text,uuid,uuid),
  becomuna_auth.course_planned_work(uuid),
  becomuna_auth.class_planned_work(uuid),
  becomuna_auth.add_class_planned_assignments(uuid,text,uuid,uuid[]),
  becomuna_auth.apply_planned_grading(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_curriculum_assessments(uuid,text,uuid,uuid),
  becomuna_auth.course_planned_work(uuid),
  becomuna_auth.class_planned_work(uuid),
  becomuna_auth.add_class_planned_assignments(uuid,text,uuid,uuid[]),
  becomuna_auth.apply_planned_grading(uuid,text,uuid,uuid,uuid) TO becomuna_app;
