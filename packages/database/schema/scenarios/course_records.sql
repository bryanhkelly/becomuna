-- What a course teaches changes only while its version is a draft, only a blended course places its sessions, a question checks goals of its own lesson, a staff file is used nowhere learners get files, and the app role reads none of it directly. Prerequisites roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('fa000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.refuse(command text, want text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE command;
  EXCEPTION WHEN check_violation OR insufficient_privilege OR foreign_key_violation THEN
    IF position(want IN SQLERRM)=0 THEN RAISE; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'accepted: %', command;
END $$;

INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Course publisher','active');
INSERT INTO courses(id,publisher_id,title) VALUES (pg_temp.k(2),pg_temp.k(1),'Course'),(pg_temp.k(3),pg_temp.k(1),'Another course');
INSERT INTO course_versions(id,course_id,revision,title,state) VALUES
  (pg_temp.k(4),pg_temp.k(2),1,'Course','draft'),(pg_temp.k(5),pg_temp.k(3),1,'Another course','draft');
INSERT INTO course_units(id,course_version_id,title,position) VALUES (pg_temp.k(6),pg_temp.k(4),'Unit',1),(pg_temp.k(7),pg_temp.k(5),'Unit',1);
INSERT INTO lessons(id,unit_id,title,position) VALUES (pg_temp.k(8),pg_temp.k(6),'Lesson',1),(pg_temp.k(9),pg_temp.k(7),'Lesson',1);

DO $$ BEGIN
  IF becomuna_auth.course_version_plan(pg_temp.k(4)) IS NOT NULL THEN RAISE EXCEPTION 'a course without records has a plan'; END IF;
END $$;

-- A draft takes everything.
INSERT INTO lesson_objectives(lesson_id,position,body) VALUES (pg_temp.k(8),1,'Do one thing');
INSERT INTO lesson_planned_assignments(lesson_id,key,position,planned_id,title,instructions,points)
  VALUES (pg_temp.k(8),'task',1,pg_temp.k(10),'Task','Do it',10);
INSERT INTO course_grading_plans(course_version_id,rules) VALUES (pg_temp.k(4),'{"method":"total_points"}');
INSERT INTO course_delivery_plans(id,course_version_id,key,position,mode) VALUES
  (pg_temp.k(11),pg_temp.k(4),'room',1,'onsite'),(pg_temp.k(12),pg_temp.k(4),'alone',2,'self_paced');
INSERT INTO course_plan_sessions(id,delivery_plan_id,key,position,title,minutes) VALUES (pg_temp.k(13),pg_temp.k(11),'one',1,'One',60);
INSERT INTO course_plan_session_lessons(session_id,lesson_id,position) VALUES (pg_temp.k(13),pg_temp.k(8),1);
SELECT pg_temp.refuse($$INSERT INTO course_plan_sessions(delivery_plan_id,key,position,title,minutes) VALUES (pg_temp.k(12),'one',1,'One',60)$$,'self-paced');
SELECT pg_temp.refuse($$INSERT INTO course_plan_session_lessons(session_id,lesson_id,position) VALUES (pg_temp.k(13),pg_temp.k(9),2)$$,'its own course');
SELECT pg_temp.refuse($$UPDATE course_plan_sessions SET place='room' WHERE id=pg_temp.k(13)$$,'only a blended course');
INSERT INTO course_version_details(course_version_id,audience) VALUES (pg_temp.k(4),'Adults');
INSERT INTO assessments(id,owner_id,title) VALUES (pg_temp.k(20),pg_temp.k(1),'Quiz');
INSERT INTO assessment_versions(id,assessment_id,revision,configuration,state) VALUES (pg_temp.k(21),pg_temp.k(20),1,'{}','draft');
INSERT INTO lesson_planned_assessments(lesson_id,key,position,assessment_version_id,purpose,question_keys)
  VALUES (pg_temp.k(8),'quiz',1,pg_temp.k(21),'formative','{one}');
INSERT INTO question_objectives(lesson_id,assessment_key,question_key,objective_position) VALUES (pg_temp.k(8),'quiz','one',1);
SELECT pg_temp.refuse($$INSERT INTO question_objectives(lesson_id,assessment_key,question_key,objective_position) VALUES (pg_temp.k(8),'quiz','one',2)$$,'violates foreign key');

-- A staff file is refused wherever learners, families or the public get files, and the reverse.
INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES
  (pg_temp.k(14),pg_temp.k(1),'staff','text/plain',repeat('a',64),'restricted'),
  (pg_temp.k(15),pg_temp.k(1),'learner','text/plain',repeat('b',64),'restricted');
INSERT INTO lesson_staff_files(lesson_id,asset_id,position,title,kind) VALUES (pg_temp.k(8),pg_temp.k(14),1,'Answers','guide');
SELECT pg_temp.refuse(format('INSERT INTO %I(asset_id) VALUES (pg_temp.k(14))',name),'staff file cannot be used') FROM unnest(ARRAY[
  'activity_assets','assignment_revision_assets','material_listings','document_versions','website_revision_assets','brand_assets',
  'knowledge_package_revision_sources','instructional_presentations','curriculum_supplement_tasks']) name;
INSERT INTO activities(id,lesson_id,title,kind,configuration,position) VALUES (pg_temp.k(17),pg_temp.k(8),'Read','reading','{}',1);
INSERT INTO activity_assets(id,activity_id,asset_id,position) VALUES (pg_temp.k(18),pg_temp.k(17),pg_temp.k(15),1);
SELECT pg_temp.refuse($$INSERT INTO lesson_staff_files(lesson_id,asset_id,position,title,kind) VALUES (pg_temp.k(8),pg_temp.k(15),2,'Page','reading')$$,'learners can get');

UPDATE course_versions SET state='published',published_at=now() WHERE id=pg_temp.k(4);
SELECT pg_temp.refuse(command,'published course cannot change') FROM unnest(ARRAY[
  $$INSERT INTO lesson_objectives(lesson_id,position,body) VALUES (pg_temp.k(8),2,'Do another')$$,
  $$UPDATE lesson_objectives SET body='Changed' WHERE lesson_id=pg_temp.k(8)$$,
  $$UPDATE lesson_objectives SET lesson_id=pg_temp.k(9) WHERE lesson_id=pg_temp.k(8)$$,
  $$DELETE FROM lesson_planned_assignments WHERE lesson_id=pg_temp.k(8)$$,
  $$UPDATE course_grading_plans SET rules='{"method":"weighted_categories"}' WHERE course_version_id=pg_temp.k(4)$$,
  $$UPDATE course_delivery_plans SET mode='blended' WHERE id=pg_temp.k(11)$$,
  $$UPDATE course_plan_sessions SET minutes=90 WHERE id=pg_temp.k(13)$$,
  $$DELETE FROM course_plan_session_lessons WHERE session_id=pg_temp.k(13)$$,
  $$DELETE FROM lesson_staff_files WHERE lesson_id=pg_temp.k(8)$$,
  $$UPDATE course_version_details SET audience='Children' WHERE course_version_id=pg_temp.k(4)$$,
  $$DELETE FROM question_objectives WHERE lesson_id=pg_temp.k(8)$$]) command;

SET LOCAL ROLE becomuna_app;
SELECT pg_temp.refuse('SELECT 1 FROM public.'||name,'permission denied') FROM unnest(ARRAY['course_version_details','question_objectives','lesson_staff_files','lesson_teacher_guides','lesson_objectives','lesson_planned_assignments',
  'lesson_planned_assessments','course_grading_plans','course_delivery_plans','course_plan_sessions','course_plan_session_lessons']) name;
SELECT pg_temp.refuse($$SELECT becomuna_auth.course_version_plan('fa000000-0000-4000-8000-000000000004')$$,'permission denied');
RESET ROLE;
ROLLBACK;
SELECT 'course records passed' AS result;
