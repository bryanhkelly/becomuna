-- What a course teaches changes only while its version is a draft, and the app role reads none of it directly. Prerequisites roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('fa000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.refuse(command text, want text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE command;
  EXCEPTION WHEN check_violation OR insufficient_privilege THEN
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

UPDATE course_versions SET state='published',published_at=now() WHERE id=pg_temp.k(4);
SELECT pg_temp.refuse(command,'published course cannot change') FROM unnest(ARRAY[
  $$INSERT INTO lesson_objectives(lesson_id,position,body) VALUES (pg_temp.k(8),2,'Do another')$$,
  $$UPDATE lesson_objectives SET body='Changed' WHERE lesson_id=pg_temp.k(8)$$,
  $$UPDATE lesson_objectives SET lesson_id=pg_temp.k(9) WHERE lesson_id=pg_temp.k(8)$$,
  $$DELETE FROM lesson_planned_assignments WHERE lesson_id=pg_temp.k(8)$$,
  $$UPDATE course_grading_plans SET rules='{"method":"weighted_categories"}' WHERE course_version_id=pg_temp.k(4)$$,
  $$UPDATE course_delivery_plans SET mode='blended' WHERE id=pg_temp.k(11)$$,
  $$UPDATE course_plan_sessions SET minutes=90 WHERE id=pg_temp.k(13)$$,
  $$DELETE FROM course_plan_session_lessons WHERE session_id=pg_temp.k(13)$$]) command;

SET LOCAL ROLE becomuna_app;
SELECT pg_temp.refuse('SELECT 1 FROM public.'||name,'permission denied') FROM unnest(ARRAY['lesson_objectives','lesson_planned_assignments',
  'lesson_planned_assessments','course_grading_plans','course_delivery_plans','course_plan_sessions','course_plan_session_lessons']) name;
SELECT pg_temp.refuse($$SELECT becomuna_auth.course_version_plan('fa000000-0000-4000-8000-000000000004')$$,'permission denied');
RESET ROLE;
ROLLBACK;
SELECT 'course records passed' AS result;
