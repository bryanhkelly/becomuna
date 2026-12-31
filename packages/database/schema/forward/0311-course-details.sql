-- 0311-course-details: what a person needs to know to choose, schedule and
-- learn from a course.
-- 1. A course version records its language, and can say whom it is for, what
--    to know first, how long it takes and whether AI helped write it. A way to
--    teach it can say how long it takes, and a blended one where each session
--    is. A lesson can be optional.
-- 2. A question can name the learning goals it checks and hold an explanation.
--    The explanation is kept with the answer key. A learner receives it only
--    with a released result.
-- 3. A class takes the language of the course it adopts.
-- Everything written so far is English and every lesson required, as before.

-- ---------------------------------------------------------------------------
-- 1. Records.
-- ---------------------------------------------------------------------------
ALTER TABLE public.course_versions ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'en'
  CONSTRAINT course_versions_language_check CHECK (length(language)<=35 AND language ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$');
ALTER TABLE public.classes ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'en'
  CONSTRAINT classes_language_check CHECK (length(language)<=35 AND language ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$');
ALTER TABLE public.assessments ADD COLUMN IF NOT EXISTS language text NOT NULL DEFAULT 'en'
  CONSTRAINT assessments_language_check CHECK (length(language)<=35 AND language ~ '^[a-z]{2,3}(-[A-Za-z0-9]{2,8})*$');
COMMENT ON COLUMN public.course_versions.language IS 'Language tag of what the course says, such as en or es';
COMMENT ON COLUMN public.classes.language IS 'Language tag of the class, taken from the course it adopts';
COMMENT ON COLUMN public.assessments.language IS 'Language tag of its questions';

ALTER TABLE public.lessons ADD COLUMN IF NOT EXISTS required boolean NOT NULL DEFAULT true;
COMMENT ON COLUMN public.lessons.required IS 'False when a class may leave the lesson out';

CREATE TABLE public.course_version_details (
  course_version_id uuid PRIMARY KEY REFERENCES public.course_versions(id),
  description text CHECK (length(description) BETWEEN 1 AND 5000),
  audience text CHECK (length(audience) BETWEEN 1 AND 500),
  prerequisites text CHECK (length(prerequisites) BETWEEN 1 AND 2000),
  minutes integer CHECK (minutes BETWEEN 1 AND 600000),
  recommended_credits numeric(8,2) CHECK (recommended_credits>0),
  ai_assisted boolean
);
COMMENT ON TABLE public.course_version_details IS 'Whom a course version is for, what to know first and how long it takes';
COMMENT ON COLUMN public.course_version_details.ai_assisted IS 'Whether AI helped write it; empty when nobody said';

ALTER TABLE public.course_delivery_plans ADD COLUMN minutes integer CHECK (minutes BETWEEN 1 AND 600000);
ALTER TABLE public.course_plan_sessions ADD COLUMN place text CHECK (place IN ('online','room'));
COMMENT ON COLUMN public.course_delivery_plans.minutes IS 'Estimated time a learner spends, sessions included';
COMMENT ON COLUMN public.course_plan_sessions.place IS 'In a blended plan: online, or together in a room';

CREATE TABLE public.question_objectives (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lesson_id uuid NOT NULL,
  assessment_key text NOT NULL,
  question_key text NOT NULL,
  objective_position integer NOT NULL,
  UNIQUE (lesson_id,assessment_key,question_key,objective_position),
  FOREIGN KEY (lesson_id,assessment_key) REFERENCES public.lesson_planned_assessments(lesson_id,key),
  FOREIGN KEY (lesson_id,objective_position) REFERENCES public.lesson_objectives(lesson_id,position)
);
CREATE INDEX question_objectives_goal_idx ON public.question_objectives(lesson_id,objective_position);
COMMENT ON TABLE public.question_objectives IS 'Which goals of its lesson a planned question checks';

ALTER TABLE public.course_version_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.question_objectives ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.course_version_details,public.question_objectives FROM PUBLIC,becomuna_app;

CREATE TRIGGER course_version_details_draft BEFORE INSERT OR UPDATE OR DELETE ON public.course_version_details
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_course_records('version');
CREATE TRIGGER question_objectives_draft BEFORE INSERT OR UPDATE OR DELETE ON public.question_objectives
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_course_records('lesson');

-- ---------------------------------------------------------------------------
-- 2. An import writes them, the plan reads them back, and a discard removes
--    them. A course without them reads as it did.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION becomuna_auth.guard_course_records() RETURNS trigger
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
  IF TG_TABLE_NAME='course_plan_sessions' AND held->>'place' IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM course_delivery_plans d WHERE d.id=(held->>'delivery_plan_id')::uuid AND d.mode='blended') THEN
    RAISE EXCEPTION 'only a blended course says where a session is' USING ERRCODE='check_violation';
  END IF;
  IF TG_ARGV[0]='session' AND NOT EXISTS(SELECT 1 FROM lessons l JOIN course_units u ON u.id=l.unit_id
    WHERE l.id=(held->>'lesson_id')::uuid AND u.course_version_id=version) THEN
    RAISE EXCEPTION 'a session teaches the lessons of its own course' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.store_course_records(p_course_version uuid,p_course jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE
  publisher uuid; lesson jsonb; quiz jsonb; quiz_place bigint; item jsonb; delivery jsonb;
  delivery_place bigint; planned jsonb; planned_place bigint; plan_id uuid; session_id uuid; bank uuid;
BEGIN
  SELECT c.publisher_id INTO STRICT publisher FROM course_versions v JOIN courses c ON c.id=v.course_id
    WHERE v.id=p_course_version;
  UPDATE course_versions v SET language=p_course->>'language'
    WHERE v.id=p_course_version AND v.language<>p_course->>'language';
  IF p_course->'details' IS NOT NULL THEN
    INSERT INTO course_version_details(course_version_id,description,audience,prerequisites,minutes,recommended_credits,ai_assisted)
      SELECT p_course_version,d.description,d.audience,d.prerequisites,d.minutes,d."recommendedCredits",d."aiAssisted"
        FROM jsonb_to_record(p_course->'details') AS d(description text,audience text,prerequisites text,
          minutes integer,"recommendedCredits" numeric,"aiAssisted" boolean);
  END IF;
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
    IF lesson->'required'='false'::jsonb THEN
      UPDATE lessons l SET required=false WHERE l.id=(lesson->>'id')::uuid;
    END IF;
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
        INSERT INTO assessments(id,owner_id,title,language)
          VALUES((quiz->>'assessmentId')::uuid,publisher,quiz->>'title',coalesce(p_course->>'language','en'));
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
      INSERT INTO question_objectives(lesson_id,assessment_key,question_key,objective_position)
        SELECT (lesson->>'id')::uuid,quiz->>'externalKey',i.value->>'externalKey',g.value::integer
          FROM jsonb_array_elements(quiz->'items') i
          CROSS JOIN LATERAL jsonb_array_elements_text(coalesce(i.value->'objectives','[]'::jsonb)) g;
    END LOOP;
  END LOOP;
  FOR delivery,delivery_place IN
    SELECT d.value,d.ordinality
      FROM jsonb_array_elements(coalesce(p_course->'deliveryPlans','[]'::jsonb)) WITH ORDINALITY d
  LOOP
    INSERT INTO course_delivery_plans(course_version_id,key,position,mode,minutes,required_asset_keys,optional_asset_keys)
      VALUES(p_course_version,delivery->>'key',delivery_place,delivery->>'mode',(delivery->>'minutes')::integer,
        ARRAY(SELECT jsonb_array_elements_text(coalesce(delivery->'requiredAssetKeys','[]'::jsonb))),
        ARRAY(SELECT jsonb_array_elements_text(coalesce(delivery->'optionalAssetKeys','[]'::jsonb))))
      RETURNING id INTO plan_id;
    FOR planned,planned_place IN
      SELECT s.value,s.ordinality FROM jsonb_array_elements(delivery->'sessions') WITH ORDINALITY s
    LOOP
      INSERT INTO course_plan_sessions(delivery_plan_id,key,position,title,minutes,place)
        VALUES(plan_id,planned->>'key',planned_place,planned->>'title',(planned->>'minutes')::integer,planned->>'place')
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

CREATE OR REPLACE FUNCTION becomuna_auth.course_record_plan(p_course_version uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  WITH lesson AS MATERIALIZED (
    SELECT l.id,l.unit_id,l.position,l.title,l.required,
           (SELECT split_part(r.external_key,'/',6) FROM curriculum_external_refs r WHERE r.lesson_id=l.id LIMIT 1) AS key,
           (SELECT split_part(r.external_key,'/',4) FROM curriculum_external_refs r WHERE r.lesson_id=l.id LIMIT 1) AS unit_key
      FROM lessons l JOIN course_units u ON u.id=l.unit_id
     WHERE u.course_version_id=p_course_version
  )
  SELECT jsonb_strip_nulls(jsonb_build_object(
      'externalKey',(SELECT split_part(r.external_key,'/',2) FROM curriculum_external_refs r
                      WHERE r.course_version_id=v.id LIMIT 1),
      'courseId',v.course_id,'courseVersionId',v.id,'title',v.title,'revision',v.revision,
      'language',nullif(v.language,'en'),
      'details',(SELECT jsonb_strip_nulls(jsonb_build_object('description',i.description,'audience',i.audience,
          'prerequisites',i.prerequisites,'minutes',i.minutes,'recommendedCredits',trim_scale(i.recommended_credits),
          'aiAssisted',i.ai_assisted)) FROM course_version_details i WHERE i.course_version_id=v.id),
      'grading',(SELECT g.rules FROM course_grading_plans g WHERE g.course_version_id=v.id)))
    ||jsonb_build_object(
      'deliveryPlans',(SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('key',d.key,'mode',d.mode,'minutes',d.minutes,
          'requiredAssetKeys',to_jsonb(d.required_asset_keys),'optionalAssetKeys',to_jsonb(d.optional_asset_keys),
          'sessions',(SELECT coalesce(jsonb_agg(jsonb_build_object('key',s.key,'title',s.title,'minutes',s.minutes,'place',s.place,
              'lessonKeys',(SELECT coalesce(jsonb_agg(k.key ORDER BY k.position),'[]'::jsonb)
                FROM (SELECT DISTINCT lesson.key,x.position FROM course_plan_session_lessons x
                        JOIN lesson ON lesson.id=x.lesson_id WHERE x.session_id=s.id) k)) ORDER BY s.position),'[]'::jsonb)
            FROM course_plan_sessions s WHERE s.delivery_plan_id=d.id))) ORDER BY d.position),'[]'::jsonb)
        FROM course_delivery_plans d WHERE d.course_version_id=v.id),
      'units',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',u.id,'title',u.title,
          'externalKey',(SELECT lesson.unit_key FROM lesson WHERE lesson.unit_id=u.id LIMIT 1),
          'lessons',(SELECT coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',lesson.id,'title',lesson.title,
              'externalKey',lesson.key,'required',CASE WHEN NOT lesson.required THEN false END,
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
                      'maxPoints',trim_scale(iv.max_points),'scoringKey',k.scoring_key,
                      'objectives',(SELECT jsonb_agg(c.objective_position ORDER BY c.objective_position)
                        FROM question_objectives c WHERE c.lesson_id=q.lesson_id AND c.assessment_key=q.key
                          AND c.question_key=q.question_keys[n.place])) ORDER BY n.place) AS items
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
     OR EXISTS(SELECT 1 FROM course_version_details i WHERE i.course_version_id=v.id)
     OR EXISTS(SELECT 1 FROM course_grading_plans g WHERE g.course_version_id=v.id)
     OR EXISTS(SELECT 1 FROM lesson JOIN lesson_objectives o ON o.lesson_id=lesson.id)
     OR EXISTS(SELECT 1 FROM lesson JOIN lesson_planned_assignments a ON a.lesson_id=lesson.id)
     OR EXISTS(SELECT 1 FROM lesson JOIN lesson_planned_assessments q ON q.lesson_id=lesson.id))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.course_delivery_plans(p_course_version uuid) RETURNS jsonb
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
  SELECT COALESCE(jsonb_agg(jsonb_build_object('mode',d.value->>'mode','minutes',d.value->'minutes','sessions',(
      SELECT COALESCE(jsonb_agg(jsonb_build_object('title',s.value->>'title','minutes',s.value->'minutes','place',s.value->'place',
          'lessonIds',(SELECT COALESCE(jsonb_agg(l.id ORDER BY l.unit_place,l.place),'[]'::jsonb)
            FROM lesson l WHERE s.value->'lessonKeys' ? l.key)) ORDER BY s.ordinality),'[]'::jsonb)
        FROM jsonb_array_elements(d.value->'sessions') WITH ORDINALITY s)) ORDER BY d.ordinality),'[]'::jsonb)
    FROM course c CROSS JOIN LATERAL jsonb_array_elements(c.plan->'deliveryPlans') WITH ORDINALITY d
$$;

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
    DELETE FROM course_version_details i WHERE i.course_version_id=ANY(versions);
    DELETE FROM course_grading_plans g WHERE g.course_version_id=ANY(versions);
    DELETE FROM lesson_staff_files s WHERE s.lesson_id=ANY(lesson_ids);
    DELETE FROM question_objectives c WHERE c.lesson_id=ANY(lesson_ids);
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
    DELETE FROM lesson_facilitator_guides g WHERE g.lesson_id=ANY(lesson_ids);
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

-- What a course says about itself, for the people who may read its lessons.
CREATE FUNCTION becomuna_auth.course_version_about(p_course_version uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT jsonb_build_object('language',v.language,'description',i.description,'audience',i.audience,
      'prerequisites',i.prerequisites,'minutes',i.minutes,
      'recommendedCredits',trim_scale(i.recommended_credits)::text,'aiAssisted',i.ai_assisted,
      'optionalLessonIds',(SELECT coalesce(jsonb_agg(l.id ORDER BY u.position,l.position),'[]'::jsonb)
        FROM course_units u JOIN lessons l ON l.unit_id=u.id
       WHERE u.course_version_id=v.id AND NOT l.required))
    FROM course_versions v LEFT JOIN course_version_details i ON i.course_version_id=v.id
   WHERE v.id=p_course_version AND becomuna_auth.may_read_course_staff_content(v.id)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.course_version_about(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.course_version_about(uuid) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 3. A class speaks the language of its course.
-- ---------------------------------------------------------------------------
CREATE FUNCTION becomuna_auth.class_takes_course_language() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  UPDATE classes c SET language=v.language
    FROM course_adoptions a JOIN course_versions v ON v.id=a.course_version_id
   WHERE a.id=NEW.adoption_id AND c.id=NEW.class_id AND c.language<>v.language;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.class_takes_course_language() FROM PUBLIC,becomuna_app;
CREATE TRIGGER class_curriculum_adoptions_language AFTER INSERT ON public.class_curriculum_adoptions
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.class_takes_course_language();

-- For anyone who can read what the class teaches.
CREATE FUNCTION becomuna_auth.class_language(p_class uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT c.language FROM classes c
   WHERE c.id=p_class AND EXISTS(SELECT 1 FROM becomuna_auth.class_curriculum(p_class))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_language(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_language(uuid) TO becomuna_app;

-- ---------------------------------------------------------------------------
-- 4. A learner's own released results, with what each question explains. A
--    graded quiz is released with its grade. A practice quiz has no grade, so
--    its result is released when it is final and, where a review is asked for,
--    accepted. The answer key itself is never part of it.
-- ---------------------------------------------------------------------------
CREATE FUNCTION becomuna_auth.my_assessment_results(p_class uuid)
RETURNS TABLE(attempt_id uuid,title text,purpose text,points numeric,max_points numeric,
  released_at timestamptz,questions jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  WITH released AS (
    SELECT graded.assessment_result_id AS result_id,graded.released_at
      FROM class_enrollments ce
      JOIN evaluations e ON e.class_enrollment_id=ce.id
      JOIN gradebook_items i ON i.id=e.item_id AND i.removed_at IS NULL
      CROSS JOIN LATERAL (SELECT x.assessment_result_id,x.released_at FROM evaluation_revisions x
        WHERE x.evaluation_id=e.id AND x.released_at<=now() ORDER BY x.revision DESC LIMIT 1) graded
     WHERE ce.class_id=p_class AND ce.person_id=becomuna_auth.actor() AND graded.assessment_result_id IS NOT NULL
    UNION ALL
    SELECT latest.id,coalesce(review.decided_at,latest.finalized_at)
      FROM class_enrollments ce
      JOIN assessment_attempts a ON a.class_enrollment_id=ce.id AND a.purpose='formative' AND a.state='evaluated'
      JOIN assessment_administrations ad ON ad.id=a.administration_id
      CROSS JOIN LATERAL (SELECT r.id,r.finalized_at FROM assessment_results r
        WHERE r.attempt_id=a.id ORDER BY r.revision DESC LIMIT 1) latest
      LEFT JOIN LATERAL (SELECT w.decision,w.decided_at FROM assessment_result_reviews w
        WHERE w.result_id=latest.id ORDER BY w.decided_at DESC,w.id DESC LIMIT 1) review ON true
     WHERE ce.class_id=p_class AND ce.person_id=becomuna_auth.actor()
       AND CASE WHEN review.decision IS NULL THEN NOT ad.requires_result_review ELSE review.decision='accepted' END
  )
  SELECT a.id,s.title,a.purpose,r.points,r.max_points,released.released_at,
         (SELECT jsonb_agg(jsonb_build_object('position',ai.position,'prompt',iv.prompt,
              'response',answered.response,'points',scored.points::text,'maxPoints',ai.max_points::text,
              'explanation',k.scoring_key->>'explanation') ORDER BY ai.position)
            FROM assessment_result_score_pins pin
            JOIN assessment_attempt_items ai ON ai.id=pin.attempt_item_id
            JOIN item_versions iv ON iv.id=ai.item_version_id
            JOIN assessment_item_scores scored ON scored.id=pin.item_score_id
            JOIN assessment_responses answered ON answered.id=scored.response_id
            LEFT JOIN item_secure_keys k ON k.item_version_id=iv.id
           WHERE pin.result_id=r.id)
    FROM released
    JOIN assessment_results r ON r.id=released.result_id
    JOIN assessment_attempts a ON a.id=r.attempt_id AND a.state<>'voided'
    JOIN assessment_administrations ad ON ad.id=a.administration_id
    JOIN assessment_versions v ON v.id=ad.assessment_version_id
    JOIN assessments s ON s.id=v.assessment_id
   ORDER BY released.released_at DESC,a.id LIMIT 100
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_assessment_results(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_assessment_results(uuid) TO becomuna_app;
