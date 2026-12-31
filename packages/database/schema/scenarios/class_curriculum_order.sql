-- 0276-class-curriculum-order: a class's activities page in unit, lesson and
-- activity order, each once, whatever their ids. On the synthetic core
-- fixture, as the application role. Rolls back.
\set ON_ERROR_STOP on
BEGIN;
INSERT INTO persons(id,given_name,family_name,status) VALUES
 ('27600000-0000-4000-8000-000000000001','Order','Teacher','active'),
 ('27600000-0000-4000-8000-000000000002','Order','Outsider','active');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity,starts_at) VALUES
 ('27600000-0000-4000-8000-000000000010','00000000-0000-4000-8000-000000000009','Order practice','active','self_paced',10,now()-interval '1 day');
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES
 (gen_random_uuid(),'27600000-0000-4000-8000-000000000010','27600000-0000-4000-8000-000000000001','teacher',now()-interval '1 hour');
INSERT INTO courses(id,publisher_id,title,code) VALUES
 ('27600000-0000-4000-8000-000000000020','00000000-0000-4000-8000-000000000001','Order course','ORDER-276');
INSERT INTO course_versions(id,course_id,revision,title,state,published_at) VALUES
 ('27600000-0000-4000-8000-000000000021','27600000-0000-4000-8000-000000000020',1,'Order course','published',now());
-- Ids run against the course order, so ordering by id would reverse it.
INSERT INTO course_units(id,course_version_id,title,position)
SELECT ('27600000-0000-4000-8000-00000000010'||(9-u))::uuid,'27600000-0000-4000-8000-000000000021','Unit '||u,u
FROM generate_series(1,3) u;
INSERT INTO lessons(id,unit_id,title,position)
SELECT ('27600000-0000-4000-8000-0000000002'||(9-u)||(9-l))::uuid,('27600000-0000-4000-8000-00000000010'||(9-u))::uuid,'Lesson '||u||l,l
FROM generate_series(1,3) u,generate_series(1,2) l;
INSERT INTO activities(id,lesson_id,title,kind,position,configuration)
SELECT ('27600000-0000-4000-8000-000000000'||(9-u)||(9-l)||(9-a))::uuid,('27600000-0000-4000-8000-0000000002'||(9-u)||(9-l))::uuid,
  u||'.'||l||'.'||a,'practice',a,'{}'
FROM generate_series(1,3) u,generate_series(1,2) l,generate_series(1,2) a;
INSERT INTO course_adoptions(id,operation_id,course_version_id,approved_by,valid_from) VALUES
 ('27600000-0000-4000-8000-000000000030','00000000-0000-4000-8000-000000000004','27600000-0000-4000-8000-000000000021','27600000-0000-4000-8000-000000000001',now()-interval '1 hour');
INSERT INTO class_curriculum_adoptions(id,class_id,adoption_id,valid_from) VALUES
 (gen_random_uuid(),'27600000-0000-4000-8000-000000000010','27600000-0000-4000-8000-000000000030',now()-interval '1 hour');

SET LOCAL ROLE becomuna_app;
DO $scenario$
DECLARE
  expected text[]:=ARRAY['1.1.1','1.1.2','1.2.1','1.2.2','2.1.1','2.1.2','2.2.1','2.2.2','3.1.1','3.1.2','3.2.1','3.2.2'];
  listed text[]; page record; cursor_id uuid; seen integer; size integer;
BEGIN
  PERFORM set_config('becomuna.actor_person_id','27600000-0000-4000-8000-000000000001',true);
  -- Page sizes that end inside a lesson, at a lesson and past the end.
  FOREACH size IN ARRAY ARRAY[1,2,5,50] LOOP
    listed:='{}'; cursor_id:=NULL;
    LOOP
      seen:=0;
      FOR page IN SELECT * FROM becomuna_auth.my_class_curriculum('27600000-0000-4000-8000-000000000010',size,cursor_id) LOOP
        listed:=listed||page.activity_title; cursor_id:=page.activity_id; seen:=seen+1;
      END LOOP;
      EXIT WHEN seen=0;
    END LOOP;
    IF listed IS DISTINCT FROM expected THEN
      RAISE EXCEPTION 'activities out of order with pages of %: %',size,listed;
    END IF;
  END LOOP;
  PERFORM set_config('becomuna.actor_person_id','27600000-0000-4000-8000-000000000002',true);
  IF EXISTS(SELECT 1 FROM becomuna_auth.my_class_curriculum('27600000-0000-4000-8000-000000000010',50,NULL)) THEN
    RAISE EXCEPTION 'a person outside the class listed its activities';
  END IF;
END $scenario$;
ROLLBACK;
