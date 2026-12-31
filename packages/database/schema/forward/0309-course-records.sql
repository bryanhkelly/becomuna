-- 0309-course-records: what a course teaches, how, and with what work, as
-- records of the course version instead of a part of its import record.
-- 1. Tables for learning goals, ways to teach the course and their sessions,
--    planned assignments and quizzes, and recommended grading.
-- 2. An import writes them. Quizzes go to the question bank as drafts, and
--    publishing the course publishes them.
-- 3. course_version_plan builds the plan from the records in the shape it had,
--    so every read of it stays as it is.
-- 4. Every course imported so far is copied, published ones included. A plan
--    that would read differently afterwards stops the migration.
-- The import record stays as evidence of what was uploaded and still decides
-- which of its files a course waits for.

-- ---------------------------------------------------------------------------
-- 1. Records of a course version.
-- ---------------------------------------------------------------------------
CREATE TABLE public.lesson_objectives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id uuid NOT NULL REFERENCES public.lessons(id),
  position integer NOT NULL CHECK (position>=1),
  body text NOT NULL CHECK (length(body) BETWEEN 1 AND 2000),
  competency_version_id uuid REFERENCES public.competency_versions(id),
  UNIQUE (lesson_id,position)
);
CREATE INDEX lesson_objectives_competency_idx ON public.lesson_objectives(competency_version_id);
COMMENT ON TABLE public.lesson_objectives IS 'What a learner can do after a lesson, one goal per row';

CREATE TABLE public.course_delivery_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_version_id uuid NOT NULL REFERENCES public.course_versions(id),
  key text NOT NULL CHECK (key ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'),
  position integer NOT NULL CHECK (position>=1),
  mode text NOT NULL CHECK (mode IN ('onsite','online_live','self_paced','blended','facilitated')),
  required_asset_keys text[] NOT NULL DEFAULT '{}',
  optional_asset_keys text[] NOT NULL DEFAULT '{}',
  UNIQUE (course_version_id,key),
  UNIQUE (course_version_id,position)
);
COMMENT ON TABLE public.course_delivery_plans IS 'One way to teach a course version';

CREATE TABLE public.course_plan_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  delivery_plan_id uuid NOT NULL REFERENCES public.course_delivery_plans(id),
  key text NOT NULL CHECK (key ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'),
  position integer NOT NULL CHECK (position>=1),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  minutes integer NOT NULL CHECK (minutes BETWEEN 1 AND 1440),
  UNIQUE (delivery_plan_id,key),
  UNIQUE (delivery_plan_id,position)
);
COMMENT ON TABLE public.course_plan_sessions IS 'A planned session of one way to teach a course, without a date';

CREATE TABLE public.course_plan_session_lessons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  session_id uuid NOT NULL REFERENCES public.course_plan_sessions(id),
  lesson_id uuid NOT NULL REFERENCES public.lessons(id),
  position integer NOT NULL CHECK (position>=1),
  UNIQUE (session_id,lesson_id)
);
CREATE INDEX course_plan_session_lessons_lesson_idx ON public.course_plan_session_lessons(lesson_id);

-- planned_id is the same in every version and course of a package that has the
-- assignment, so a class is never given it twice.
CREATE TABLE public.lesson_planned_assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id uuid NOT NULL REFERENCES public.lessons(id),
  key text NOT NULL CHECK (key ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'),
  position integer NOT NULL CHECK (position>=1),
  planned_id uuid NOT NULL,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 300),
  instructions text NOT NULL CHECK (length(instructions) BETWEEN 1 AND 12000),
  points numeric NOT NULL CHECK (points>0 AND points<=1000000),
  grade_category text CHECK (grade_category ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  rubric jsonb CHECK (jsonb_typeof(rubric)='array'),
  UNIQUE (lesson_id,key),
  UNIQUE (lesson_id,position)
);
COMMENT ON TABLE public.lesson_planned_assignments IS 'Work a lesson calls for that a person hands in';

-- The questions are the form's own, in its order, and are kept in the bank.
CREATE TABLE public.lesson_planned_assessments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id uuid NOT NULL REFERENCES public.lessons(id),
  key text NOT NULL CHECK (key ~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'),
  position integer NOT NULL CHECK (position>=1),
  assessment_version_id uuid NOT NULL REFERENCES public.assessment_versions(id),
  purpose text NOT NULL CHECK (purpose IN ('assessed','formative')),
  grade_category text CHECK (grade_category ~ '^[a-z0-9][a-z0-9-]{0,39}$'),
  question_keys text[] NOT NULL CHECK (cardinality(question_keys) BETWEEN 1 AND 99),
  UNIQUE (lesson_id,key),
  UNIQUE (lesson_id,position),
  CHECK (purpose='assessed' OR grade_category IS NULL)
);
CREATE INDEX lesson_planned_assessments_version_idx ON public.lesson_planned_assessments(assessment_version_id);
COMMENT ON TABLE public.lesson_planned_assessments IS 'A quiz or test a lesson calls for';

CREATE TABLE public.course_grading_plans (
  course_version_id uuid PRIMARY KEY REFERENCES public.course_versions(id),
  rules jsonb NOT NULL CHECK (jsonb_typeof(rules)='object')
);
COMMENT ON TABLE public.course_grading_plans IS 'The grading rules a course recommends to its classes';

ALTER TABLE public.lesson_objectives ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_delivery_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_plan_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_plan_session_lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_planned_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_planned_assessments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_grading_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lesson_objectives,public.course_delivery_plans,public.course_plan_sessions,
  public.course_plan_session_lessons,public.lesson_planned_assignments,
  public.lesson_planned_assessments,public.course_grading_plans FROM PUBLIC,becomuna_app;

-- ---------------------------------------------------------------------------
-- 2. Write the records of one compiled course.
-- ---------------------------------------------------------------------------
-- For an import and for the copy below; the caller has decided who may.
CREATE FUNCTION becomuna_auth.store_course_records(p_course_version uuid,p_course jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  publisher uuid; lesson jsonb; quiz jsonb; quiz_place bigint; item jsonb; delivery jsonb;
  delivery_place bigint; planned jsonb; planned_place bigint; plan_id uuid; session_id uuid; bank uuid;
BEGIN
  SELECT c.publisher_id INTO STRICT publisher FROM course_versions v JOIN courses c ON c.id=v.course_id
    WHERE v.id=p_course_version;
  IF p_course->'grading' IS NOT NULL THEN
    INSERT INTO course_grading_plans(course_version_id,rules) VALUES(p_course_version,p_course->'grading');
  END IF;
  bank:=(p_course#>>'{itemBank,id}')::uuid;
  IF bank IS NOT NULL THEN
    -- Two courses of one package can share a lesson and its quizzes.
    PERFORM pg_advisory_xact_lock(hashtextextended('curriculum-item-bank/'||bank::text,0));
    INSERT INTO item_banks(id,owner_id,name) VALUES(bank,publisher,p_course#>>'{itemBank,title}')
      ON CONFLICT(id) DO NOTHING;
    IF NOT EXISTS(SELECT 1 FROM item_banks b WHERE b.id=bank AND b.owner_id=publisher) THEN
      RAISE EXCEPTION 'curriculum assessments unavailable' USING ERRCODE='insufficient_privilege';
    END IF;
  END IF;
  FOR lesson IN
    SELECT l.value FROM jsonb_array_elements(p_course->'units') u
      CROSS JOIN LATERAL jsonb_array_elements(u.value->'lessons') l
  LOOP
    INSERT INTO lesson_objectives(lesson_id,position,body)
      SELECT (lesson->>'id')::uuid,o.ordinality,o.value
        FROM jsonb_array_elements_text(coalesce(lesson->'objectives','[]'::jsonb)) WITH ORDINALITY o;
    INSERT INTO lesson_planned_assignments(lesson_id,key,position,planned_id,title,instructions,points,grade_category,rubric)
      SELECT (lesson->>'id')::uuid,a.value->>'externalKey',a.ordinality,(a.value->>'id')::uuid,a.value->>'title',
             a.value->>'instructions',(a.value->>'points')::numeric,a.value->>'gradeCategory',a.value->'rubric'
        FROM jsonb_array_elements(coalesce(lesson->'assignments','[]'::jsonb)) WITH ORDINALITY a;
    FOR quiz,quiz_place IN
      SELECT q.value,q.ordinality FROM jsonb_array_elements(coalesce(lesson->'assessments','[]'::jsonb)) WITH ORDINALITY q
    LOOP
      -- The ids come from the content, so a quiz that is there is the same one.
      IF NOT EXISTS(SELECT 1 FROM assessment_versions v WHERE v.id=(quiz->>'assessmentVersionId')::uuid) THEN
        FOR item IN SELECT i.value FROM jsonb_array_elements(quiz->'items') i LOOP
          CONTINUE WHEN EXISTS(SELECT 1 FROM item_versions v WHERE v.id=(item->>'itemVersionId')::uuid);
          INSERT INTO assessment_items(id,bank_id,kind) VALUES((item->>'itemId')::uuid,bank,item->>'kind');
          INSERT INTO item_versions(id,item_id,revision,prompt,max_points,state)
            VALUES((item->>'itemVersionId')::uuid,(item->>'itemId')::uuid,1,item->'prompt',
              (item->>'maxPoints')::numeric,'draft');
          INSERT INTO item_secure_keys(id,item_version_id,scoring_key)
            VALUES((item->>'keyId')::uuid,(item->>'itemVersionId')::uuid,item->'scoringKey');
        END LOOP;
        INSERT INTO assessments(id,owner_id,title)
          VALUES((quiz->>'assessmentId')::uuid,publisher,quiz->>'title');
        INSERT INTO assessment_versions(id,assessment_id,revision,configuration,state)
          VALUES((quiz->>'assessmentVersionId')::uuid,(quiz->>'assessmentId')::uuid,1,
            jsonb_build_object('title',quiz->>'title','delivery','fixed'),'draft');
        INSERT INTO assessment_version_items(id,assessment_version_id,item_version_id,position)
          SELECT (i.value->>'versionItemId')::uuid,(quiz->>'assessmentVersionId')::uuid,
                 (i.value->>'itemVersionId')::uuid,i.ordinality
            FROM jsonb_array_elements(quiz->'items') WITH ORDINALITY i;
      END IF;
      INSERT INTO lesson_planned_assessments(lesson_id,key,position,assessment_version_id,purpose,grade_category,question_keys)
        VALUES((lesson->>'id')::uuid,quiz->>'externalKey',quiz_place,(quiz->>'assessmentVersionId')::uuid,
          quiz->>'purpose',quiz->>'gradeCategory',
          (SELECT array_agg(i.value->>'externalKey' ORDER BY i.ordinality)
             FROM jsonb_array_elements(quiz->'items') WITH ORDINALITY i));
    END LOOP;
  END LOOP;
  FOR delivery,delivery_place IN
    SELECT d.value,d.ordinality
      FROM jsonb_array_elements(coalesce(p_course->'deliveryPlans','[]'::jsonb)) WITH ORDINALITY d
  LOOP
    INSERT INTO course_delivery_plans(course_version_id,key,position,mode,required_asset_keys,optional_asset_keys)
      VALUES(p_course_version,delivery->>'key',delivery_place,delivery->>'mode',
        ARRAY(SELECT jsonb_array_elements_text(coalesce(delivery->'requiredAssetKeys','[]'::jsonb))),
        ARRAY(SELECT jsonb_array_elements_text(coalesce(delivery->'optionalAssetKeys','[]'::jsonb))))
      RETURNING id INTO plan_id;
    FOR planned,planned_place IN
      SELECT s.value,s.ordinality FROM jsonb_array_elements(delivery->'sessions') WITH ORDINALITY s
    LOOP
      INSERT INTO course_plan_sessions(delivery_plan_id,key,position,title,minutes)
        VALUES(plan_id,planned->>'key',planned_place,planned->>'title',(planned->>'minutes')::integer)
        RETURNING id INTO session_id;
      -- A lesson two units teach is one lesson of the plan and two records.
      INSERT INTO course_plan_session_lessons(session_id,lesson_id,position)
        SELECT session_id,(l.value->>'id')::uuid,k.ordinality
          FROM jsonb_array_elements_text(planned->'lessonKeys') WITH ORDINALITY k
          CROSS JOIN LATERAL jsonb_array_elements(p_course->'units') u
          CROSS JOIN LATERAL jsonb_array_elements(u.value->'lessons') l
         WHERE l.value->>'externalKey'=k.value;
    END LOOP;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.store_course_records(uuid,jsonb) FROM PUBLIC,becomuna_app;

-- ---------------------------------------------------------------------------
-- 3. Read them as the plan of a course version.
-- ---------------------------------------------------------------------------
-- Internal: it holds answer keys. NULL for a course without a plan.
CREATE FUNCTION becomuna_auth.course_record_plan(p_course_version uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  WITH lesson AS MATERIALIZED (
    SELECT l.id,l.unit_id,l.position,l.title,
           (SELECT split_part(r.external_key,'/',6) FROM curriculum_external_refs r WHERE r.lesson_id=l.id LIMIT 1) AS key,
           (SELECT split_part(r.external_key,'/',4) FROM curriculum_external_refs r WHERE r.lesson_id=l.id LIMIT 1) AS unit_key
      FROM lessons l JOIN course_units u ON u.id=l.unit_id
     WHERE u.course_version_id=p_course_version
  )
  SELECT jsonb_strip_nulls(jsonb_build_object(
      'externalKey',(SELECT split_part(r.external_key,'/',2) FROM curriculum_external_refs r
                      WHERE r.course_version_id=v.id LIMIT 1),
      'courseId',v.course_id,'courseVersionId',v.id,'title',v.title,'revision',v.revision,
      'grading',(SELECT g.rules FROM course_grading_plans g WHERE g.course_version_id=v.id)))
    ||jsonb_build_object(
      'deliveryPlans',(SELECT coalesce(jsonb_agg(jsonb_build_object('key',d.key,'mode',d.mode,
          'requiredAssetKeys',to_jsonb(d.required_asset_keys),'optionalAssetKeys',to_jsonb(d.optional_asset_keys),
          'sessions',(SELECT coalesce(jsonb_agg(jsonb_build_object('key',s.key,'title',s.title,'minutes',s.minutes,
              'lessonKeys',(SELECT coalesce(jsonb_agg(k.key ORDER BY k.position),'[]'::jsonb)
                FROM (SELECT DISTINCT lesson.key,x.position FROM course_plan_session_lessons x
                        JOIN lesson ON lesson.id=x.lesson_id WHERE x.session_id=s.id) k)) ORDER BY s.position),'[]'::jsonb)
            FROM course_plan_sessions s WHERE s.delivery_plan_id=d.id)) ORDER BY d.position),'[]'::jsonb)
        FROM course_delivery_plans d WHERE d.course_version_id=v.id),
      'units',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',u.id,'title',u.title,
          'externalKey',(SELECT lesson.unit_key FROM lesson WHERE lesson.unit_id=u.id LIMIT 1),
          'lessons',(SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',lesson.id,'title',lesson.title,
              'externalKey',lesson.key,
              'objectives',(SELECT coalesce(jsonb_agg(o.body ORDER BY o.position),'[]'::jsonb)
                FROM lesson_objectives o WHERE o.lesson_id=lesson.id),
              'assignments',(SELECT jsonb_agg(jsonb_build_object('externalKey',a.key,'id',a.planned_id,'title',a.title,
                  'instructions',a.instructions,'points',a.points,'gradeCategory',a.grade_category,
                  'rubric',a.rubric) ORDER BY a.position)
                FROM lesson_planned_assignments a WHERE a.lesson_id=lesson.id),
              'assessments',(SELECT jsonb_agg(jsonb_build_object('externalKey',q.key,'title',f.title,'purpose',q.purpose,
                  'gradeCategory',q.grade_category,'assessmentId',f.id,'assessmentVersionId',q.assessment_version_id,
                  'points',quiz.points,'items',quiz.items) ORDER BY q.position)
                FROM lesson_planned_assessments q
                JOIN assessment_versions fv ON fv.id=q.assessment_version_id
                JOIN assessments f ON f.id=fv.assessment_id
                CROSS JOIN LATERAL (
                  SELECT trim_scale(sum(iv.max_points)) AS points,jsonb_agg(jsonb_build_object(
                      'externalKey',q.question_keys[n.place],'versionItemId',n.id,'itemId',iv.item_id,
                      'itemVersionId',iv.id,'keyId',k.id,'kind',bi.kind,'prompt',iv.prompt,
                      'maxPoints',trim_scale(iv.max_points),'scoringKey',k.scoring_key) ORDER BY n.place) AS items
                    FROM (SELECT vi.*,row_number() OVER (ORDER BY vi.position) AS place
                            FROM assessment_version_items vi WHERE vi.assessment_version_id=q.assessment_version_id) n
                    JOIN item_versions iv ON iv.id=n.item_version_id
                    JOIN assessment_items bi ON bi.id=iv.item_id
                    JOIN item_secure_keys k ON k.item_version_id=iv.id) quiz
               WHERE q.lesson_id=lesson.id))) ORDER BY lesson.position),'[]'::jsonb)
            FROM lesson WHERE lesson.unit_id=u.id)) ORDER BY u.position),'[]'::jsonb)
        FROM course_units u WHERE u.course_version_id=v.id))
    FROM course_versions v
   WHERE v.id=p_course_version AND (
     EXISTS(SELECT 1 FROM course_delivery_plans d WHERE d.course_version_id=v.id)
     OR EXISTS(SELECT 1 FROM course_grading_plans g WHERE g.course_version_id=v.id)
     OR EXISTS(SELECT 1 FROM lesson JOIN lesson_objectives o ON o.lesson_id=lesson.id)
     OR EXISTS(SELECT 1 FROM lesson JOIN lesson_planned_assignments a ON a.lesson_id=lesson.id)
     OR EXISTS(SELECT 1 FROM lesson JOIN lesson_planned_assessments q ON q.lesson_id=lesson.id))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.course_record_plan(uuid) FROM PUBLIC,becomuna_app;

-- ---------------------------------------------------------------------------
-- 4. Copy every course imported so far, and compare before anything reads it.
-- ---------------------------------------------------------------------------
DO $$
DECLARE imported record; was jsonb; now_is jsonb;
BEGIN
  FOR imported IN
    SELECT DISTINCT v.id FROM public.course_versions v
      JOIN public.curriculum_external_refs r ON r.course_version_id=v.id
      JOIN public.curriculum_imports i ON i.id=r.import_id AND i.format='curriculum-plan/v1' AND i.state='imported'
     ORDER BY v.id
  LOOP
    was:=becomuna_auth.course_version_plan(imported.id);
    IF was IS NULL THEN CONTINUE; END IF;
    PERFORM becomuna_auth.store_course_records(imported.id,was);
    now_is:=becomuna_auth.course_record_plan(imported.id);
    -- Only what no read takes from the plan is left out: the files each lesson
    -- lists, the activities and guides, which have records of their own, the
    -- bank, and the course code. An old plan without goals has none.
    was:=(was-'itemBank'-'code'-'plannedAssetKeys')||jsonb_build_object(
      'deliveryPlans',coalesce(was->'deliveryPlans','[]'::jsonb),
      'units',(SELECT jsonb_agg(u.value||jsonb_build_object('lessons',
          (SELECT jsonb_agg(jsonb_build_object('objectives','[]'::jsonb)
              ||(l.value-'plannedAssetKeys'-'activities'-'teacherGuide') ORDER BY l.ordinality)
             FROM jsonb_array_elements(u.value->'lessons') WITH ORDINALITY l)) ORDER BY u.ordinality)
        FROM jsonb_array_elements(was->'units') WITH ORDINALITY u));
    IF now_is IS DISTINCT FROM was THEN
      RAISE EXCEPTION 'course version % would read differently from its records',imported.id
        USING ERRCODE='check_violation';
    END IF;
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.course_version_plan(p_course_version uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT becomuna_auth.course_record_plan(p_course_version)
$$;

-- ---------------------------------------------------------------------------
-- 5. A course that is no longer a draft does not change.
-- ---------------------------------------------------------------------------
CREATE FUNCTION becomuna_auth.guard_course_records() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE held jsonb; version uuid;
BEGIN
  FOR held IN SELECT x FROM unnest(ARRAY[
    CASE WHEN TG_OP<>'INSERT' THEN to_jsonb(OLD) END,
    CASE WHEN TG_OP<>'DELETE' THEN to_jsonb(NEW) END]) x WHERE x IS NOT NULL
  LOOP
    version:=CASE TG_ARGV[0]
      WHEN 'version' THEN (held->>'course_version_id')::uuid
      WHEN 'lesson' THEN (SELECT u.course_version_id FROM lessons l JOIN course_units u ON u.id=l.unit_id
        WHERE l.id=(held->>'lesson_id')::uuid)
      WHEN 'plan' THEN (SELECT d.course_version_id FROM course_delivery_plans d
        WHERE d.id=(held->>'delivery_plan_id')::uuid)
      WHEN 'session' THEN (SELECT d.course_version_id FROM course_plan_sessions s
        JOIN course_delivery_plans d ON d.id=s.delivery_plan_id WHERE s.id=(held->>'session_id')::uuid)
    END;
    IF NOT EXISTS(SELECT 1 FROM course_versions v WHERE v.id=version AND v.state='draft') THEN
      RAISE EXCEPTION 'a published course cannot change' USING ERRCODE='check_violation';
    END IF;
  END LOOP;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  IF TG_ARGV[0]='plan' AND EXISTS(SELECT 1 FROM course_delivery_plans d
    WHERE d.id=(held->>'delivery_plan_id')::uuid AND d.mode='self_paced') THEN
    RAISE EXCEPTION 'a self-paced course has no sessions' USING ERRCODE='check_violation';
  END IF;
  IF TG_ARGV[0]='session' AND NOT EXISTS(SELECT 1 FROM lessons l JOIN course_units u ON u.id=l.unit_id
    WHERE l.id=(held->>'lesson_id')::uuid AND u.course_version_id=version) THEN
    RAISE EXCEPTION 'a session teaches the lessons of its own course' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.guard_course_records() FROM PUBLIC,becomuna_app;
CREATE TRIGGER lesson_objectives_draft BEFORE INSERT OR UPDATE OR DELETE ON public.lesson_objectives
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_course_records('lesson');
CREATE TRIGGER lesson_planned_assignments_draft BEFORE INSERT OR UPDATE OR DELETE ON public.lesson_planned_assignments
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_course_records('lesson');
CREATE TRIGGER lesson_planned_assessments_draft BEFORE INSERT OR UPDATE OR DELETE ON public.lesson_planned_assessments
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_course_records('lesson');
CREATE TRIGGER course_delivery_plans_draft BEFORE INSERT OR UPDATE OR DELETE ON public.course_delivery_plans
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_course_records('version');
CREATE TRIGGER course_grading_plans_draft BEFORE INSERT OR UPDATE OR DELETE ON public.course_grading_plans
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_course_records('version');
CREATE TRIGGER course_plan_sessions_draft BEFORE INSERT OR UPDATE OR DELETE ON public.course_plan_sessions
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_course_records('plan');
CREATE TRIGGER course_plan_session_lessons_draft BEFORE INSERT OR UPDATE OR DELETE ON public.course_plan_session_lessons
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_course_records('session');

-- ---------------------------------------------------------------------------
-- 6. Publishing a course publishes its quizzes.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION becomuna_auth.publish_curriculum_assessments(
  p_session uuid,p_digest text,p_operation uuid,p_course_version uuid
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE publisher uuid; form uuid; item uuid; published integer:=0;
BEGIN
  PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
  SELECT o.operator_id INTO publisher FROM public.operations o
    JOIN public.courses c ON c.publisher_id=o.operator_id
    JOIN public.course_versions v ON v.course_id=c.id
    WHERE o.id=p_operation AND o.status='active' AND v.id=p_course_version AND v.state='published';
  IF publisher IS NULL THEN
    RAISE EXCEPTION 'curriculum assessments unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  FOR form IN
    SELECT v.id FROM public.assessment_versions v
     WHERE v.state='draft' AND v.id IN (
       SELECT q.assessment_version_id FROM public.lesson_planned_assessments q
         JOIN public.lessons l ON l.id=q.lesson_id JOIN public.course_units u ON u.id=l.unit_id
        WHERE u.course_version_id=p_course_version)
     ORDER BY v.id FOR UPDATE
  LOOP
    FOR item IN
      SELECT vi.item_version_id FROM public.assessment_version_items vi
       WHERE vi.assessment_version_id=form ORDER BY vi.item_version_id
    LOOP
      PERFORM becomuna_auth.publish_assessment_item(p_session,p_digest,item);
    END LOOP;
    PERFORM becomuna_auth.publish_assessment_form(p_session,p_digest,form);
    published:=published+1;
  END LOOP;
  RETURN published;
END $$;

-- ---------------------------------------------------------------------------
-- 7. An import writes the records, and a discard removes them.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION becomuna_auth.scaffold_curriculum_plan(
  p_session uuid,p_digest text,p_operation uuid,p_import uuid,
  p_source_asset uuid,p_source_digest text,p_rights_grant uuid,
  p_plan jsonb,p_compiled jsonb
) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
DECLARE
  actor_id uuid;
  publisher uuid;
  package_key text;
  source_system_key text;
  plan_revision integer;
  prior curriculum_imports%ROWTYPE;
  latest curriculum_imports%ROWTYPE;
  receipt jsonb;
  course jsonb;
  unit jsonb;
  lesson jsonb;
  activity jsonb;
  course_key text;
  lesson_key text;
  course_id uuid;
  version_id uuid;
  authored record;
BEGIN
  actor_id:=becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
  SELECT o.operator_id INTO publisher FROM operations o
    WHERE o.id=p_operation AND o.status='active';
  -- Scope cannot be supplied by the caller's plan; require organization authority.
  IF publisher IS NULL
    OR NOT becomuna_auth.actor_has_organization_permission(publisher,'write_catalog')
    OR NOT becomuna_auth.knowledge_source_rights_valid(
      publisher,p_source_asset,p_source_digest,p_rights_grant)
    OR NOT EXISTS(SELECT 1 FROM assets a WHERE a.id=p_source_asset
      AND a.mime_type='application/json') THEN
    RAISE EXCEPTION 'curriculum import unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_curriculum_record_workspace(publisher);
  PERFORM becomuna_auth.require_curriculum_managed_assets(publisher,
    jsonb_build_array(jsonb_build_object('assetId',p_source_asset,'digest',p_source_digest,
      'rightsGrantId',p_rights_grant,'operationId',p_operation)));
  IF p_import IS NULL OR p_source_digest IS NULL
    OR p_source_digest !~ '^[a-f0-9]{64}$'
    OR p_plan IS NULL OR p_compiled IS NULL
    OR octet_length(p_plan::text)>8000000 OR octet_length(p_compiled::text)>16000000
    OR p_plan->>'schemaVersion' IS DISTINCT FROM 'curriculum-plan/v1'
    OR COALESCE(p_plan->>'revision','') !~ '^[1-9][0-9]{0,8}$'
    OR p_compiled->>'revision' IS DISTINCT FROM p_plan->>'revision'
    OR p_compiled->>'structurallyComplete' IS DISTINCT FROM 'true'
    OR p_compiled->>'persisted' IS DISTINCT FROM 'false'
    OR p_compiled->>'publicationAuthorized' IS DISTINCT FROM 'false'
    OR COALESCE(p_compiled->>'planDigest','') !~ '^[a-f0-9]{64}$'
    OR jsonb_typeof(p_compiled->'candidates') IS DISTINCT FROM 'array'
    OR jsonb_typeof(p_plan->'courses') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'invalid curriculum scaffold' USING ERRCODE='check_violation';
  END IF;
  IF jsonb_array_length(p_compiled->'candidates') NOT BETWEEN 1 AND 200
    OR jsonb_array_length(p_compiled->'candidates')<>jsonb_array_length(p_plan->'courses') THEN
    RAISE EXCEPTION 'invalid course inventory' USING ERRCODE='check_violation';
  END IF;
  package_key:=p_plan->>'packageKey';
  plan_revision:=(p_plan->>'revision')::integer;
  IF COALESCE(package_key,'') !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
    OR p_compiled->>'packageKey' IS DISTINCT FROM package_key THEN
    RAISE EXCEPTION 'invalid package identity' USING ERRCODE='check_violation';
  END IF;
  source_system_key:='curriculum-plan/v1/'||package_key;
  -- Same publisher/package is serialized even when conflicting digests differ.
  PERFORM pg_advisory_xact_lock(hashtextextended(publisher::text||'/'||source_system_key,0));
  receipt:=jsonb_build_object(
    'packageKey',package_key,'revision',plan_revision,'planDigest',p_compiled->>'planDigest',
    'plan',p_plan,'compiled',p_compiled,'sourceRightsGrantId',p_rights_grant,
    'releaseBlocked',true);
  SELECT * INTO prior FROM curriculum_imports i
    WHERE i.owner_id=publisher AND i.source_system=source_system_key AND i.digest=p_source_digest;
  IF FOUND THEN
    IF prior.format='curriculum-plan/v1' AND prior.state='imported'
      AND prior.source_asset_id=p_source_asset AND prior.report=receipt THEN
      RETURN jsonb_build_object('importId',prior.id,'state','imported',
        'releaseBlocked',true,'replayed',true);
    END IF;
    RAISE EXCEPTION 'curriculum package revision conflict' USING ERRCODE='unique_violation';
  END IF;
  -- A revision follows the one before it, once that one has reached classes.
  -- Until then the earlier import is discarded and corrected instead.
  SELECT * INTO latest FROM curriculum_imports i
    WHERE i.owner_id=publisher AND i.source_system=source_system_key
    ORDER BY (i.report->>'revision')::integer DESC LIMIT 1;
  IF latest.id IS NULL AND plan_revision<>1 THEN
    RAISE EXCEPTION 'the first import of a package is revision 1' USING ERRCODE='check_violation';
  END IF;
  IF latest.id IS NOT NULL THEN
    IF plan_revision<>(latest.report->>'revision')::integer+1 THEN
      RAISE EXCEPTION 'curriculum package revision conflict' USING ERRCODE='unique_violation';
    END IF;
    IF NOT EXISTS(SELECT 1 FROM curriculum_external_refs r
      JOIN course_versions v ON v.id=r.course_version_id
      WHERE r.import_id=latest.id AND v.state<>'draft') THEN
      RAISE EXCEPTION 'the revision before is still a draft' USING ERRCODE='check_violation';
    END IF;
  END IF;
  INSERT INTO curriculum_imports(id,owner_id,source_asset_id,format,source_system,digest,state,report)
    VALUES(p_import,publisher,p_source_asset,'curriculum-plan/v1',source_system_key,
      p_source_digest,'validated',receipt);
  FOR course IN SELECT value FROM jsonb_array_elements(p_compiled->'candidates') LOOP
    IF COALESCE(course->>'externalKey','') !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
      OR course->>'revision' IS DISTINCT FROM plan_revision::text
      OR NOT EXISTS(SELECT 1 FROM jsonb_array_elements(p_plan->'courses') item
        WHERE item->>'key'=course->>'externalKey' AND item->>'title'=course->>'title') THEN
      RAISE EXCEPTION 'invalid compiled course' USING ERRCODE='check_violation';
    END IF;
    course_id:=(course->>'courseId')::uuid;
    version_id:=(course->>'courseVersionId')::uuid;
    -- Never adopt an arbitrary pre-existing native record or the old partial replay path.
    -- A course that is already here must come from this package.
    IF EXISTS(SELECT 1 FROM course_versions v WHERE v.id=version_id)
      OR (EXISTS(SELECT 1 FROM courses c WHERE c.id=course_id)
        AND NOT EXISTS(SELECT 1 FROM course_versions v
          JOIN curriculum_external_refs r ON r.course_version_id=v.id
          JOIN curriculum_imports i ON i.id=r.import_id
          WHERE v.course_id=(course->>'courseId')::uuid AND i.owner_id=publisher
            AND i.source_system=source_system_key AND i.state='imported')) THEN
      RAISE EXCEPTION 'native curriculum identity conflict' USING ERRCODE='unique_violation';
    END IF;
    IF jsonb_typeof(course->'units') IS DISTINCT FROM 'array' THEN
      RAISE EXCEPTION 'invalid compiled units' USING ERRCODE='check_violation';
    END IF;
    FOR unit IN SELECT value FROM jsonb_array_elements(course->'units') LOOP
      IF COALESCE(unit->>'externalKey','') !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
        OR jsonb_typeof(unit->'lessons') IS DISTINCT FROM 'array' THEN
        RAISE EXCEPTION 'invalid compiled unit' USING ERRCODE='check_violation';
      END IF;
      FOR lesson IN SELECT value FROM jsonb_array_elements(unit->'lessons') LOOP
        IF COALESCE(lesson->>'externalKey','') !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
          OR jsonb_typeof(lesson->'activities') IS DISTINCT FROM 'array' THEN
          RAISE EXCEPTION 'invalid compiled lesson' USING ERRCODE='check_violation';
        END IF;
        FOR activity IN SELECT value FROM jsonb_array_elements(lesson->'activities') LOOP
          IF COALESCE(activity->>'externalKey','') !~ '^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$'
            OR activity->>'assetId' IS NOT NULL OR activity->>'linkId' IS NOT NULL THEN
            RAISE EXCEPTION 'scaffold cannot attach content' USING ERRCODE='check_violation';
          END IF;
        END LOOP;
      END LOOP;
    END LOOP;
    SELECT * INTO STRICT authored FROM becomuna_auth.author_curriculum(
      p_session,p_digest,p_operation,course_id,version_id,
      course->>'title',course->>'code',plan_revision,course->'units');
    IF authored.course_version_id<>version_id OR authored.state<>'draft' THEN
      RAISE EXCEPTION 'native curriculum scaffold mismatch' USING ERRCODE='check_violation';
    END IF;
    course_key:='course/'||(course->>'externalKey');
    INSERT INTO curriculum_external_refs(id,import_id,external_key,course_version_id)
      VALUES(gen_random_uuid(),p_import,course_key,version_id);
    FOR unit IN SELECT value FROM jsonb_array_elements(course->'units') LOOP
      FOR lesson IN SELECT value FROM jsonb_array_elements(unit->'lessons') LOOP
        lesson_key:=course_key||'/module/'||(unit->>'externalKey')||'/lesson/'||(lesson->>'externalKey');
        INSERT INTO curriculum_external_refs(id,import_id,external_key,lesson_id)
          VALUES(gen_random_uuid(),p_import,lesson_key,(lesson->>'id')::uuid);
        FOR activity IN SELECT value FROM jsonb_array_elements(lesson->'activities') LOOP
          INSERT INTO curriculum_external_refs(id,import_id,external_key,activity_id)
            VALUES(gen_random_uuid(),p_import,lesson_key||'/activity/'||(activity->>'externalKey'),
              (activity->>'id')::uuid);
        END LOOP;
      END LOOP;
    END LOOP;
    PERFORM becomuna_auth.store_course_records(version_id,course);
  END LOOP;
  UPDATE curriculum_imports SET state='imported' WHERE id=p_import;
  INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'curriculum_plan.scaffolded','curriculum_import',p_import,now(),
      jsonb_build_object('actorId',actor_id,'publisherId',publisher,'packageKey',package_key,
        'revision',plan_revision));
  RETURN jsonb_build_object('importId',p_import,'state','imported',
    'releaseBlocked',true,'replayed',false);
END $fn$;

CREATE OR REPLACE FUNCTION becomuna_auth.discard_curriculum_plan_import(
  p_session uuid,p_digest text,p_operation uuid,p_import uuid
) RETURNS TABLE(import_id uuid,replayed boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  publisher uuid;
  package_key text;
  plan_row curriculum_imports%ROWTYPE;
  versions uuid[];
  course_ids uuid[];
  lesson_ids uuid[];
  activity_ids uuid[];
  forms uuid[];
  assessment_ids uuid[];
  items uuid[];
  item_ids uuid[];
  banks uuid[];
BEGIN
  actor_id:=becomuna_auth.require_operation_actor(
    p_session,p_digest,p_operation,NULL,NULL,'write_catalog');
  SELECT o.operator_id INTO publisher FROM operations o
    WHERE o.id=p_operation AND o.status='active';
  IF publisher IS NULL
    OR NOT becomuna_auth.actor_has_organization_permission(publisher,'write_catalog') THEN
    RAISE EXCEPTION 'curriculum import unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_curriculum_record_workspace(publisher);
  SELECT i.report->>'packageKey' INTO package_key FROM curriculum_imports i
    WHERE i.id=p_import AND i.owner_id=publisher AND i.format='curriculum-plan/v1';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'curriculum import unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  -- The lock an import of this package takes, then the order publication and
  -- review use: the course versions, then their import.
  PERFORM pg_advisory_xact_lock(hashtextextended(
    publisher::text||'/curriculum-plan/v1/'||package_key,0));
  PERFORM 1 FROM course_versions v WHERE v.id IN (
      SELECT r.course_version_id FROM curriculum_external_refs r WHERE r.import_id=p_import)
    ORDER BY v.id FOR UPDATE;
  SELECT i.* INTO plan_row FROM curriculum_imports i WHERE i.id=p_import FOR UPDATE;
  IF plan_row.state='rejected' THEN
    RETURN QUERY SELECT p_import,true;
    RETURN;
  END IF;
  IF plan_row.state<>'imported' THEN
    RAISE EXCEPTION 'curriculum import unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT array_agg(v.id),array_agg(v.course_id) INTO versions,course_ids
    FROM course_versions v WHERE v.id IN (
      SELECT r.course_version_id FROM curriculum_external_refs r WHERE r.import_id=p_import);
  IF EXISTS(SELECT 1 FROM course_versions v WHERE v.id=ANY(versions) AND v.state<>'draft') THEN
    RAISE EXCEPTION 'a course of this import was published' USING ERRCODE='check_violation';
  END IF;
  SELECT array_agg(l.id) INTO lesson_ids FROM lessons l
    JOIN course_units u ON u.id=l.unit_id WHERE u.course_version_id=ANY(versions);
  SELECT array_agg(a.id) INTO activity_ids FROM activities a WHERE a.lesson_id=ANY(lesson_ids);
  -- Its draft quizzes, unless another lesson plans the same one.
  SELECT array_agg(v.id),array_agg(v.assessment_id) INTO forms,assessment_ids FROM assessment_versions v
    WHERE v.state='draft'
      AND v.id IN (SELECT q.assessment_version_id FROM lesson_planned_assessments q WHERE q.lesson_id=ANY(lesson_ids))
      AND NOT EXISTS(SELECT 1 FROM lesson_planned_assessments q
        WHERE q.assessment_version_id=v.id AND q.lesson_id<>ALL(lesson_ids));
  SELECT array_agg(v.id),array_agg(v.item_id),array_agg(DISTINCT i.bank_id) INTO items,item_ids,banks
    FROM item_versions v JOIN assessment_items i ON i.id=v.item_id
    WHERE v.state='draft'
      AND v.id IN (SELECT x.item_version_id FROM assessment_version_items x WHERE x.assessment_version_id=ANY(forms))
      AND NOT EXISTS(SELECT 1 FROM assessment_version_items x
        WHERE x.item_version_id=v.id AND x.assessment_version_id<>ALL(forms));
  BEGIN
    DELETE FROM curriculum_external_refs r WHERE r.import_id=p_import;
    DELETE FROM activity_assets x WHERE x.activity_id=ANY(activity_ids);
    DELETE FROM activity_competencies x WHERE x.activity_id=ANY(activity_ids);
    DELETE FROM activities a WHERE a.id=ANY(activity_ids);
    DELETE FROM course_plan_session_lessons x WHERE x.lesson_id=ANY(lesson_ids);
    DELETE FROM course_plan_sessions s USING course_delivery_plans d
      WHERE d.id=s.delivery_plan_id AND d.course_version_id=ANY(versions);
    DELETE FROM course_delivery_plans d WHERE d.course_version_id=ANY(versions);
    DELETE FROM course_grading_plans g WHERE g.course_version_id=ANY(versions);
    DELETE FROM lesson_objectives o WHERE o.lesson_id=ANY(lesson_ids);
    DELETE FROM lesson_planned_assignments a WHERE a.lesson_id=ANY(lesson_ids);
    DELETE FROM lesson_planned_assessments q WHERE q.lesson_id=ANY(lesson_ids);
    DELETE FROM assessment_version_items x WHERE x.assessment_version_id=ANY(forms);
    DELETE FROM assessment_versions v WHERE v.id=ANY(forms);
    DELETE FROM assessments a WHERE a.id=ANY(assessment_ids);
    DELETE FROM item_secure_keys k WHERE k.item_version_id=ANY(items);
    DELETE FROM item_versions v WHERE v.id=ANY(items);
    DELETE FROM assessment_items i WHERE i.id=ANY(item_ids);
    DELETE FROM item_banks b WHERE b.id=ANY(banks)
      AND NOT EXISTS(SELECT 1 FROM assessment_items i WHERE i.bank_id=b.id);
    DELETE FROM lesson_teacher_guides g WHERE g.lesson_id=ANY(lesson_ids);
    DELETE FROM lessons l WHERE l.id=ANY(lesson_ids);
    DELETE FROM course_units u WHERE u.course_version_id=ANY(versions);
    DELETE FROM publication_review_decisions d WHERE d.course_version_id=ANY(versions);
    DELETE FROM course_versions v WHERE v.id=ANY(versions);
    -- Versions an earlier revision published keep their course.
    DELETE FROM courses c WHERE c.id=ANY(course_ids)
      AND NOT EXISTS(SELECT 1 FROM course_versions v WHERE v.course_id=c.id);
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE EXCEPTION 'a draft of this import is used elsewhere' USING ERRCODE='check_violation';
  END;
  UPDATE curriculum_imports i SET state='rejected'
    WHERE i.owner_id=publisher AND i.format='curriculum-content-batch/v1'
      AND i.state='imported' AND i.report->>'planImportId'=p_import::text;
  -- No package key contains '#', so the kept record cannot block a later import.
  UPDATE curriculum_imports i
    SET state='rejected',source_system=i.source_system||'#discarded/'||i.id::text
    WHERE i.id=p_import;
  INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'curriculum_plan.discarded','curriculum_import',p_import,now(),
      jsonb_build_object('actorId',actor_id,'publisherId',publisher,'packageKey',package_key,
        'courseVersionIds',to_jsonb(versions)));
  RETURN QUERY SELECT p_import,false;
END $fn$;
