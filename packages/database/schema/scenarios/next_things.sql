-- 0316: the kinds the work list did not know, and My Learning's true totals.
-- Each item is with the person who can finish it and with nobody else, names
-- no learner where health, support, custody, reports, ages or check-ins are
-- meant, and is gone when its record is done. Fixtures roll back.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$ BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN RAISE EXCEPTION 'next things acceptance requires a disposable test database'; END IF;
END $guard$;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('31300000-0000-4000-8000-'||lpad(n::text,12,'0'))::uuid $$;

-- 10 learner, 11 teacher, 12 registrar, 13 leader, 14 student services,
-- 15 child, 16 guardian, 17 finance, 18 every right in another organization,
-- 19 a colleague.
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(n),'PRIVATE'||n,'Name','active' FROM generate_series(10,19) n;
INSERT INTO accounts(id,status) SELECT pg_temp.k(20+n),'active' FROM generate_series(10,19) n;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
SELECT pg_temp.k(40+n),pg_temp.k(20+n),pg_temp.k(n),'self',now()-interval '1 hour' FROM generate_series(10,19) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
SELECT pg_temp.k(60+n),pg_temp.k(20+n),'next-things-scenario-digest-value-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(40+n),now(),now(),'password' FROM generate_series(10,19) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,grant_kind,mode,valid_from)
SELECT pg_temp.k(80+n),pg_temp.k(60+n),pg_temp.k(20+n),pg_temp.k(n),pg_temp.k(40+n),'self','self',now() FROM generate_series(10,19) n;
INSERT INTO organizations(id,name,legal_name,status) SELECT pg_temp.k(n),'Next school '||n,'Next school '||n,'active' FROM generate_series(1,2) n;
INSERT INTO operations(id,operator_id,name,kind,status) SELECT pg_temp.k(n+2),pg_temp.k(n),'Next learning '||n,'school','active' FROM generate_series(1,2) n;
INSERT INTO entity_refs(id,operation_id,kind) VALUES (pg_temp.k(5),pg_temp.k(3),'operation'),(pg_temp.k(6),pg_temp.k(4),'operation');
INSERT INTO entity_refs(id,organization_id,kind) VALUES (pg_temp.k(7),pg_temp.k(1),'organization'),(pg_temp.k(8),pg_temp.k(2),'organization');
SELECT becomuna_auth.ensure_role('teacher','Teacher'),becomuna_auth.ensure_role('registrar','Registrar'),becomuna_auth.ensure_role('organization_administrator','Administrator'),
  becomuna_auth.ensure_role('next_leader','Leader'),becomuna_auth.ensure_role('next_services','Student services'),becomuna_auth.ensure_role('next_finance','Finance'),becomuna_auth.ensure_role('next_staff','Colleague') \g /dev/null
SELECT becomuna_auth.ensure_role_permission(r.id,p.code) FROM roles r JOIN (VALUES ('teacher','read_learner'),('teacher','manage_delivery'),('teacher','write_gradebook'),
  ('registrar','write_enrollment'),('registrar','write_attendance'),('registrar','read_attendance'),('next_leader','manage_organization'),
  ('next_services','write_student_health'),('next_services','write_student_support'),('next_services','read_student_support'),('next_services','write_safeguarding'),
  ('next_finance','write_finance')) p(role,code) ON p.role=r.code \g /dev/null
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
SELECT pg_temp.k(100+v.n),pg_temp.k(v.n),r.id,v.scope,now()-interval '1 day' FROM (VALUES (11,'teacher',pg_temp.k(5)),(12,'registrar',pg_temp.k(5)),
  (13,'next_leader',pg_temp.k(7)),(14,'next_services',pg_temp.k(5)),(17,'next_finance',pg_temp.k(7)),(19,'next_staff',pg_temp.k(7))) v(n,role,scope) JOIN roles r ON r.code=v.role;
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
SELECT gen_random_uuid(),pg_temp.k(18),r.id,s.id,now()-interval '1 day' FROM roles r CROSS JOIN (VALUES (pg_temp.k(6)),(pg_temp.k(8))) s(id)
WHERE r.code IN ('teacher','registrar','next_leader','next_services','next_finance');
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
VALUES (pg_temp.k(120),pg_temp.k(16),pg_temp.k(15),'{"kind":"care","enrollment":true,"instruction":true}',pg_temp.k(12),now()-interval '1 day');

INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(130),pg_temp.k(1),'Leadership','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(131),pg_temp.k(130),1,'Fixture','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(132),pg_temp.k(130),'Leadership','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(133),pg_temp.k(132),pg_temp.k(131),1,'{}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(134),pg_temp.k(3),pg_temp.k(133),'Winter run','active');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity,starts_at) VALUES
  (pg_temp.k(140),pg_temp.k(134),'Practice','active','self_paced',10,now()-interval '40 days'),(pg_temp.k(141),pg_temp.k(134),'Full class','active','self_paced',1,now()-interval '9 days');
INSERT INTO entity_refs(id,class_id,kind) VALUES (pg_temp.k(142),pg_temp.k(140),'class');
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES (pg_temp.k(143),pg_temp.k(140),pg_temp.k(11),'teacher',now()-interval '1 day');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) SELECT pg_temp.k(140+n),pg_temp.k(n),pg_temp.k(134),'active',now()-interval '40 days' FROM unnest(ARRAY[10,15]) n;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
SELECT pg_temp.k(150+n),pg_temp.k(140),pg_temp.k(140+n),pg_temp.k(n),'active','noncredit',now()-interval '40 days',pg_temp.k(134),pg_temp.k(3) FROM unnest(ARRAY[10,15]) n;

CREATE FUNCTION pg_temp.read(n integer, kind text DEFAULT NULL, operation uuid DEFAULT pg_temp.k(3), organization uuid DEFAULT pg_temp.k(1), site_only boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('becomuna.actor_person_id',pg_temp.k(n)::text,true),set_config('becomuna.workspace_organization_id',coalesce(organization::text,''),true),
    set_config('becomuna.workspace_operation_ids',coalesce(operation::text,''),true),set_config('becomuna.workspace_organization_wide',(organization IS NOT NULL)::text,true);
  RETURN (SELECT w.items FROM becomuna_auth.my_work_items(pg_temp.k(60+n),'next-things-scenario-digest-value-'||n,operation,site_only,
    current_date,current_date::timestamptz,(current_date+1)::timestamptz,kind,101,NULL,NULL,NULL) w);
END $$;
CREATE FUNCTION pg_temp.seen(n integer, operation uuid DEFAULT pg_temp.k(3), organization uuid DEFAULT pg_temp.k(1), site_only boolean DEFAULT false) RETURNS text LANGUAGE sql AS $$
  SELECT string_agg(concat_ws('/',i->>'kind',i->>'state',i->>'urgency',i->>'count'),' ' ORDER BY concat_ws('/',i->>'kind',i->>'state',i->>'urgency',i->>'count') COLLATE "C")
  FROM jsonb_array_elements(pg_temp.read(n,NULL,operation,organization,site_only)) i WHERE i->>'kind' NOT IN ('site-setup','absence-calls') $$;
CREATE FUNCTION pg_temp.expect(label text, seen text, wanted text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF seen IS DISTINCT FROM wanted THEN RAISE EXCEPTION '%: % instead of %',label,seen,wanted; END IF; END $$;
CREATE FUNCTION pg_temp.summary(n integer) RETURNS jsonb LANGUAGE sql AS $$ SELECT becomuna_auth.my_learning_summary(pg_temp.k(60+n),'next-things-scenario-digest-value-'||n) $$;
SELECT pg_temp.expect('nothing waits for '||n,pg_temp.seen(n),NULL) FROM generate_series(10,19) n \g /dev/null

-- Quizzes: 1 may be taken again, 2 is assessed and closes soon, 3 is closed.
INSERT INTO item_banks(id,owner_id,name) VALUES (pg_temp.k(170),pg_temp.k(1),'Bank');
INSERT INTO assessment_items(id,bank_id,kind) VALUES (pg_temp.k(171),pg_temp.k(170),'text');
INSERT INTO item_versions(id,item_id,revision,prompt,max_points,state) VALUES (pg_temp.k(172),pg_temp.k(171),1,'{"question":"Why?"}',10,'published');
INSERT INTO assessments(id,owner_id,title) SELECT pg_temp.k(172+n),pg_temp.k(1),'Quiz '||n FROM generate_series(1,3) n;
INSERT INTO assessment_versions(id,assessment_id,revision,configuration,state,published_at) SELECT pg_temp.k(175+n),pg_temp.k(172+n),1,jsonb_build_object('title','Quiz '||n),'published',now() FROM generate_series(1,3) n;
INSERT INTO assessment_version_items(id,assessment_version_id,item_version_id,position) SELECT pg_temp.k(178+n),pg_temp.k(175+n),pg_temp.k(172),1 FROM generate_series(1,3) n;
INSERT INTO assessment_administrations(id,assessment_version_id,class_id,opens_at,closes_at,state,purpose)
SELECT pg_temp.k(181+n),pg_temp.k(175+n),pg_temp.k(140),now()-interval '2 days',CASE n WHEN 2 THEN now()+interval '3 days' WHEN 3 THEN now()-interval '1 hour' END,'open',CASE n WHEN 1 THEN 'formative' ELSE 'assessed' END FROM generate_series(1,3) n;
SELECT pg_temp.expect('quizzes to take',pg_temp.seen(10),'assessments/upcoming assessments/waiting');
SELECT pg_temp.expect('without a workspace',pg_temp.seen(10,NULL,NULL),pg_temp.seen(10));
SELECT pg_temp.expect('the exact quiz and class',(SELECT string_agg(concat_ws('/',i->>'recordId',i->>'classId'),' ') FROM jsonb_array_elements(pg_temp.read(10)) i WHERE i->>'title'='Quiz 2'),concat_ws('/',pg_temp.k(183),pg_temp.k(140)));

INSERT INTO assessment_attempts(id,administration_id,class_enrollment_id,attempt_no,state,started_at,class_id,purpose,requires_access_grant)
SELECT pg_temp.k(190+n),pg_temp.k(181+n),pg_temp.k(160),1,'started',now()-n*interval '1 hour',pg_temp.k(140),CASE n WHEN 1 THEN 'formative' ELSE 'assessed' END,false FROM generate_series(1,2) n;
INSERT INTO assessment_attempt_items(id,attempt_id,item_version_id,position,max_points,version_item_id) SELECT pg_temp.k(193+n),pg_temp.k(190+n),pg_temp.k(172),1,10,pg_temp.k(178+n) FROM generate_series(1,2) n;
SELECT pg_temp.expect('started quizzes',pg_temp.seen(10),'assessments/started/upcoming assessments/started/waiting');
SELECT pg_temp.expect('the quiz started last',pg_temp.summary(10)#>>'{classes,0,lastAssessment,administrationId}',pg_temp.k(182)::text);
INSERT INTO assessment_responses(id,attempt_id,revision,response,recorded_at,attempt_item_id) SELECT pg_temp.k(196+n),pg_temp.k(190+n),1,'{"value":"Because"}',now()-(3-n)*interval '1 minute',pg_temp.k(193+n) FROM generate_series(1,2) n;
SELECT pg_temp.expect('the quiz answered last',pg_temp.summary(10)#>>'{classes,0,lastAssessment,administrationId}',pg_temp.k(183)::text);
INSERT INTO assessment_scoring_assignments(id,administration_id,scorer_id,appointing_organization_id,appointed_by,role_assignment_id,valid_from)
SELECT pg_temp.k(200+n),pg_temp.k(181+n),pg_temp.k(11),pg_temp.k(1),pg_temp.k(13),pg_temp.k(111),now()-interval '1 hour' FROM generate_series(1,2) n;
UPDATE assessment_attempts SET state='submitted',submitted_at=now() WHERE id IN (pg_temp.k(191),pg_temp.k(192));
SELECT pg_temp.expect('handed in, although one may be taken again',pg_temp.seen(10),NULL);
SELECT pg_temp.expect('and still open on the class page',(SELECT string_agg(q.title,' ' ORDER BY q.title) FROM becomuna_auth.my_open_assessments(pg_temp.k(140)) q),'Quiz 1 Quiz 2');
SELECT pg_temp.expect('no quiz to go on with',pg_temp.summary(10)#>>'{classes,0,lastAssessment}',NULL);
SELECT pg_temp.expect('work to score',pg_temp.seen(11),'scoring/waiting/1 scoring/waiting/1');
INSERT INTO assessment_item_scores(id,response_id,attempt_id,attempt_item_id,evaluator_id,points,revision,scored_at) SELECT pg_temp.k(203+n),pg_temp.k(196+n),pg_temp.k(190+n),pg_temp.k(193+n),pg_temp.k(11),8,1,now() FROM generate_series(1,2) n;
SELECT pg_temp.read(11) \g /dev/null
SELECT becomuna_auth.finalize_assessment_result(pg_temp.k(71),'next-things-scenario-digest-value-11',pg_temp.k(190+n),pg_temp.k(206+n),0) FROM generate_series(1,2) n \g /dev/null
-- The practice quiz asks for no review, so it is done.
SELECT pg_temp.expect('a result to review',pg_temp.seen(11),'results/review/waiting/1');
SELECT becomuna_auth.review_assessment_result(pg_temp.k(71),'next-things-scenario-digest-value-11',pg_temp.k(208),pg_temp.k(210),pg_temp.k(111),'accepted',NULL,NULL) \g /dev/null
SELECT pg_temp.expect('accepted, not yet in the gradebook',pg_temp.seen(11),'results/add/waiting/1');
SELECT becomuna_auth.adopt_assessment_result(pg_temp.k(71),'next-things-scenario-digest-value-11',pg_temp.k(208),pg_temp.k(210),pg_temp.k(211),pg_temp.k(212),pg_temp.k(213),0,NULL) \g /dev/null
SELECT pg_temp.expect('a result to release',pg_temp.seen(11),'results/release/waiting/1');
UPDATE evaluation_revisions SET released_at=now() WHERE id=pg_temp.k(213);
SELECT pg_temp.expect('released',pg_temp.seen(11),NULL);
-- Added again from another visit: the same grade, once.
SELECT pg_temp.expect('added once',(SELECT x.revision_id||'/'||x.revision FROM becomuna_auth.adopt_assessment_result(pg_temp.k(71),'next-things-scenario-digest-value-11',pg_temp.k(208),pg_temp.k(210),pg_temp.k(211),pg_temp.k(212),pg_temp.k(214),1,NULL) x),pg_temp.k(213)||'/1');
-- Returned after its release: the scorer corrects it, and it goes round again.
SELECT becomuna_auth.review_assessment_result(pg_temp.k(71),'next-things-scenario-digest-value-11',pg_temp.k(208),pg_temp.k(215),pg_temp.k(111),'returned','Read the last answer again.',NULL) \g /dev/null
SELECT pg_temp.expect('returned to correct',pg_temp.seen(11),'scoring/returned/waiting/1');
SELECT pg_temp.expect('what the scorer reads',(SELECT concat_ws('/',x.revision,x.step,x.reason,x.scores_changed) FROM becomuna_auth.scored_attempt_results(pg_temp.k(202),ARRAY[pg_temp.k(192)]) x),'1/returned/Read the last answer again./f');
SELECT pg_temp.expect('nothing for someone else',(SELECT count(*)::text FROM (SELECT pg_temp.read(18)) o,becomuna_auth.scored_attempt_results(pg_temp.k(202),ARRAY[pg_temp.k(192)])),'0');
SELECT pg_temp.expect('no results for someone else',(SELECT count(*)::text FROM becomuna_auth.class_assessment_results(pg_temp.k(140),50,NULL)),'0');
SELECT pg_temp.read(11) \g /dev/null
SELECT becomuna_auth.finalize_assessment_result(pg_temp.k(71),'next-things-scenario-digest-value-11',pg_temp.k(192),pg_temp.k(216),1) \g /dev/null
SELECT pg_temp.expect('corrected, to review',pg_temp.seen(11),'results/review/waiting/1');
SELECT becomuna_auth.review_assessment_result(pg_temp.k(71),'next-things-scenario-digest-value-11',pg_temp.k(216),pg_temp.k(217),pg_temp.k(111),'accepted',NULL,NULL) \g /dev/null
SELECT pg_temp.expect('to add to the grade there is',(SELECT string_agg(concat_ws('/',x.step,x.revision,x.grade_revision),' ' ORDER BY x.step) FROM becomuna_auth.class_assessment_results(pg_temp.k(140),50,NULL) x),'add/2/1 done/1/0');
-- Someone who neither scores it nor may read the grades gets no points.
SAVEPOINT unscored;
UPDATE assessment_scoring_assignments SET revoked_at=now() WHERE scorer_id=pg_temp.k(11);
SELECT pg_temp.expect('no points without a reason to see them',(SELECT string_agg(concat_ws('/',x.step,x.revision,coalesce(x.points::text,'-')),' ' ORDER BY x.step) FROM becomuna_auth.class_assessment_results(pg_temp.k(140),50,NULL) x),'add/2/-');
ROLLBACK TO SAVEPOINT unscored;
SELECT becomuna_auth.adopt_assessment_result(pg_temp.k(71),'next-things-scenario-digest-value-11',pg_temp.k(216),pg_temp.k(217),pg_temp.k(211),pg_temp.k(212),pg_temp.k(218),1,NULL) \g /dev/null
DO $old$ BEGIN
  PERFORM becomuna_auth.adopt_assessment_result(pg_temp.k(71),'next-things-scenario-digest-value-11',pg_temp.k(208),pg_temp.k(210),pg_temp.k(211),pg_temp.k(212),pg_temp.k(219),2,NULL);
  RAISE EXCEPTION 'an old result replaced a newer one';
EXCEPTION WHEN serialization_failure THEN NULL; END $old$;
SELECT pg_temp.expect('to release again',pg_temp.seen(11),'results/release/waiting/1');
UPDATE evaluation_revisions SET released_at=now() WHERE id=pg_temp.k(218);
SELECT pg_temp.expect('done again',pg_temp.seen(11),NULL);

-- A study group someone asked for, and a learner to look at again.
INSERT INTO study_group_creation_requests(id,class_id,requester_enrollment_id,title,description,group_kind,capacity,state) VALUES (pg_temp.k(220),pg_temp.k(140),pg_temp.k(160),'PRIVATE title','','study_circle',5,'requested');
INSERT INTO class_follow_ups(id,class_enrollment_id,author_id,kind,note,check_on) VALUES (pg_temp.k(221),pg_temp.k(165),pg_temp.k(11),'note','PRIVATE note',current_date-1);
SELECT pg_temp.expect('class work',pg_temp.seen(11),'class-check-ins/overdue/1 study-group-requests/waiting/1');
SELECT pg_temp.expect('names nobody',(pg_temp.read(11)::text LIKE '%PRIVATE%')::text,'false');
SELECT becomuna_auth.decide_study_group_creation(pg_temp.k(71),'next-things-scenario-digest-value-11',pg_temp.k(140),pg_temp.k(220),pg_temp.k(222),'reject','Join another',NULL,NULL,NULL,NULL) \g /dev/null
UPDATE class_follow_ups SET closed_at=now(),closed_by=pg_temp.k(11) WHERE id=pg_temp.k(221);
SELECT pg_temp.expect('class work done',pg_temp.seen(11),NULL);
UPDATE class_follow_ups SET closed_at=NULL,closed_by=NULL WHERE id=pg_temp.k(221);
UPDATE class_staff_assignments SET valid_to=now()-interval '1 second' WHERE id=pg_temp.k(143);
SELECT pg_temp.expect('former teacher',pg_temp.seen(11),NULL);

-- A free seat to offer, then the seat a guardian can take for the child.
INSERT INTO registration_windows(id,deployment_id,class_id,opens_at,audience,eligibility,state) VALUES (pg_temp.k(230),pg_temp.k(134),pg_temp.k(141),now()-interval '1 day','open','{}','open');
INSERT INTO waitlist_entries(id,window_id,person_id,state,queued_at) VALUES (pg_temp.k(231),pg_temp.k(230),pg_temp.k(15),'waiting',now()-interval '2 hours'),(pg_temp.k(232),pg_temp.k(230),pg_temp.k(10),'waiting',now()-interval '1 hour');
SELECT pg_temp.expect('a seat to offer',pg_temp.seen(12),'seats-to-offer/waiting/1');
SELECT pg_temp.expect('not for one site',pg_temp.seen(12,pg_temp.k(3),pg_temp.k(1),true),NULL);
SELECT becomuna_auth.offer_waitlist_seat(pg_temp.k(72),'next-things-scenario-digest-value-12',pg_temp.k(141),pg_temp.k(233),2) \g /dev/null
SELECT pg_temp.expect('no seat left',pg_temp.seen(12),NULL);
SELECT pg_temp.expect('the child''s seat',pg_temp.seen(16),'seat-offers/upcoming');
SELECT pg_temp.expect('nobody else''s',pg_temp.seen(10),NULL);
UPDATE seat_reservations SET state='expired' WHERE id=pg_temp.k(233);
SELECT pg_temp.expect('the offer ended',pg_temp.seen(16),NULL);
UPDATE registration_windows SET state='closed' WHERE id=pg_temp.k(230);

-- Enrollment's other queues.
INSERT INTO learning_requirements(id,offering_version_id,rule) VALUES (pg_temp.k(240),pg_temp.k(133),'{"title":"Writing"}');
INSERT INTO requirement_recognitions(id,person_id,requirement_id,operation_id,enrollment_id,requested_by,learned) VALUES (pg_temp.k(241),pg_temp.k(10),pg_temp.k(240),pg_temp.k(3),pg_temp.k(150),pg_temp.k(10),'PRIVATE reason');
INSERT INTO prospects(id,owner_id,contact_kind,contact_value,status) SELECT pg_temp.k(241+n),pg_temp.k(1),'email','private'||n||'@example.test','new' FROM generate_series(1,3) n;
INSERT INTO prospect_inquiries(id,prospect_id,operation_id,program_id,name,message,places_open,access_token) SELECT pg_temp.k(244+n),pg_temp.k(241+n),pg_temp.k(3),pg_temp.k(130),'PRIVATE','Question?',false,gen_random_uuid() FROM generate_series(1,3) n;
INSERT INTO prospect_follow_ups(id,prospect_id,author_id,kind,note,status,next_on) VALUES (pg_temp.k(248),pg_temp.k(242),pg_temp.k(12),'note','Later','contacted',current_date-1);
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) VALUES (pg_temp.k(249),pg_temp.k(19),pg_temp.k(134),'pending',now());
INSERT INTO enrollment_deferrals(id,enrollment_id,return_on,reason,recorded_by) VALUES (pg_temp.k(250),pg_temp.k(249),current_date+3,'PRIVATE reason',pg_temp.k(12));
INSERT INTO attendance_letter_levels(id,operation_id,name,counts,days,body,created_by) VALUES (pg_temp.k(251),pg_temp.k(3),'First letter','missed',1,'Dear family',pg_temp.k(12));
INSERT INTO daily_attendance(id,enrollment_id,attendance_date,state,recorded_by) VALUES (pg_temp.k(252),pg_temp.k(155),current_date-2,'absent',pg_temp.k(12));
SELECT pg_temp.expect('registrar',pg_temp.seen(12),'attendance-letters/waiting/1 deferrals/upcoming earlier-learning/waiting inquiries/due/overdue/1 inquiries/new/waiting/2');
SELECT pg_temp.expect('no reason and no contact',(pg_temp.read(12)::text ~ 'PRIVATE reason|example.test')::text,'false');
SELECT pg_temp.expect('the enrollment it is about',pg_temp.read(12,'earlier-learning')#>>'{0,recordId}',pg_temp.k(150)::text);
SELECT pg_temp.expect('the teacher has none of it',pg_temp.seen(11),NULL);
UPDATE prospects SET status='closed' WHERE owner_id=pg_temp.k(1);
UPDATE enrollment_deferrals SET ended_at=now(),ended_by=pg_temp.k(12) WHERE id=pg_temp.k(250);
UPDATE attendance_letter_levels SET retired_at=now(),retired_by=pg_temp.k(12) WHERE id=pg_temp.k(251);
SELECT pg_temp.read(12) \g /dev/null
SELECT becomuna_auth.decide_requirement_recognition(pg_temp.k(72),'next-things-scenario-digest-value-12',pg_temp.k(241),false,'Not the same',false) \g /dev/null
SELECT pg_temp.expect('registrar is done',pg_temp.seen(12),NULL);

-- Health, support and custody: counted for those who are told, never named.
INSERT INTO guardian_health_updates(id,operation_id,learner_id,actor_id,details,state) VALUES (pg_temp.k(260),pg_temp.k(3),pg_temp.k(15),pg_temp.k(16),'{"allergies":"PRIVATE"}','pending');
INSERT INTO support_referrals(id,person_id,operation_id,referred_by,state,reason) VALUES (pg_temp.k(261),pg_temp.k(15),pg_temp.k(3),pg_temp.k(11),'open','PRIVATE');
INSERT INTO custody_holds(id,dependent_id,operation_id,recorded_by,reason,valid_from) VALUES (pg_temp.k(262),pg_temp.k(15),pg_temp.k(3),pg_temp.k(14),'PRIVATE',now()-interval '1 day');
INSERT INTO custody_hold_releases(id,hold_id,operation_id,requested_by,requested_at,basis,evidence,state) VALUES (pg_temp.k(263),pg_temp.k(262),pg_temp.k(3),pg_temp.k(13),now(),'court_order','PRIVATE evidence text','requested');
SELECT pg_temp.expect('student services',pg_temp.seen(14),'care-requests/custody/waiting/1 care-requests/health/waiting/1 care-requests/support/waiting/1');
SELECT pg_temp.expect('no name and no detail',(pg_temp.read(14)::text ~ 'PRIVATE')::text,'false');
SELECT pg_temp.expect('no learner',(SELECT count(*)::text FROM jsonb_array_elements(pg_temp.read(14)) i WHERE i->>'personId' IS NOT NULL),'0');
SELECT pg_temp.expect('care stays with student services: '||n,pg_temp.read(n,'care-requests')::text,'[]') FROM unnest(ARRAY[10,11,12,13,15,16,17,19]) n \g /dev/null
UPDATE custody_hold_releases SET requested_by=pg_temp.k(14) WHERE id=pg_temp.k(263);
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES (pg_temp.k(264),pg_temp.k(14),pg_temp.k(15),'{"kind":"care"}',pg_temp.k(12),now());
SELECT pg_temp.expect('not about someone they look after',pg_temp.seen(14),NULL);
DELETE FROM guardian_authorities WHERE id=pg_temp.k(264);
SELECT pg_temp.expect('a second person decides',pg_temp.seen(14),'care-requests/health/waiting/1 care-requests/support/waiting/1');
UPDATE guardian_health_updates SET state='accepted' WHERE id=pg_temp.k(260);
UPDATE support_referrals SET state='accepted' WHERE id=pg_temp.k(261);
SELECT pg_temp.expect('student services are done',pg_temp.seen(14),NULL);

-- The leader's list.
INSERT INTO sites(id,owner_id,name,kind,timezone,status) VALUES (pg_temp.k(270),pg_temp.k(1),'Next site','physical','UTC','active');
INSERT INTO entity_refs(id,site_id,kind) VALUES (pg_temp.k(271),pg_temp.k(270),'site');
INSERT INTO program_version_settings(program_version_id,organization_id,audience,custom_min_age,min_age,age_exceptions_allowed,created_by,updated_by) VALUES (pg_temp.k(131),pg_temp.k(1),'adults',18,18,true,pg_temp.k(13),pg_temp.k(13));
INSERT INTO program_age_exceptions(id,organization_id,class_id,person_id,program_version_id,reason,requested_by) VALUES (pg_temp.k(272),pg_temp.k(1),pg_temp.k(140),pg_temp.k(15),pg_temp.k(131),'PRIVATE',pg_temp.k(12));
INSERT INTO professional_qualifications(id,person_id,organization_id,issuer,valid_from,kind,title,state,valid_to) VALUES (pg_temp.k(273),pg_temp.k(19),pg_temp.k(1),'Board',now()-interval '9 days','training','First aid','pending',NULL);
INSERT INTO professional_qualifications(id,person_id,organization_id,issuer,valid_from,kind,title,state,valid_to,verified_by,verified_at)
SELECT pg_temp.k(273+n),pg_temp.k(19),pg_temp.k(1),'Board',now()-interval '1 year','license','Teaching','verified',now()+v.days*interval '1 day',pg_temp.k(13),now() FROM (VALUES (1,-5),(2,20)) v(n,days);
INSERT INTO site_compliance_documents(id,site_id,organization_id,document_type,title,expires_on,remind_days,created_by,updated_by)
SELECT pg_temp.k(276+n),pg_temp.k(270),pg_temp.k(1),'fire_inspection','Fire check',current_date+v.days,30,pg_temp.k(13),pg_temp.k(13) FROM (VALUES (0,-9),(1,9)) v(n,days);
SET LOCAL session_replication_role=replica;
INSERT INTO communication_threads(id,scope_id,subject,thread_kind,created_by) VALUES (pg_temp.k(280),pg_temp.k(5),'PRIVATE','private',pg_temp.k(10));
INSERT INTO communication_messages(id,thread_id,sender_id,body,sent_at) VALUES (pg_temp.k(281),pg_temp.k(280),pg_temp.k(10),'PRIVATE',now());
INSERT INTO communication_message_reports(id,organization_id,message_id,reporter_id,reason,reported_at) VALUES (pg_temp.k(282),pg_temp.k(1),pg_temp.k(281),pg_temp.k(16),'PRIVATE',now());
INSERT INTO partner_payables(id,agreement_id,payee_id,payment_id,amount,currency,state) VALUES (pg_temp.k(283),pg_temp.k(284),pg_temp.k(2),pg_temp.k(285),5,'USD','pending');
SET LOCAL session_replication_role=origin;
SELECT pg_temp.expect('leader',pg_temp.seen(13),'age-exceptions/waiting/1 qualifications/check/waiting qualifications/ending/upcoming site-documents/expiring/upcoming');
UPDATE role_assignments SET role_id=(SELECT id FROM roles WHERE code='organization_administrator') WHERE id=pg_temp.k(119);
UPDATE program_age_exceptions SET state='declined',decided_by=pg_temp.k(13),decided_at=now() WHERE id=pg_temp.k(272);
UPDATE professional_qualifications SET state='revoked',revoked_at=now() WHERE id IN (pg_temp.k(273),pg_temp.k(275));
DELETE FROM professional_qualifications WHERE id=pg_temp.k(274);
UPDATE site_compliance_documents SET archived_at=now() WHERE site_id=pg_temp.k(270);
SELECT pg_temp.expect('leader is done',pg_temp.seen(13),NULL);
SELECT pg_temp.expect('a reported message',pg_temp.seen(19),'message-reports/waiting/1');
SELECT pg_temp.expect('says nothing about it',(pg_temp.read(19)::text ~ 'PRIVATE')::text,'false');
INSERT INTO communication_participants(id,thread_id,person_id) VALUES (pg_temp.k(286),pg_temp.k(280),pg_temp.k(19));
SELECT pg_temp.expect('not for someone in the conversation',pg_temp.seen(19),NULL);

-- Money: a dispute with its last day to answer, for finance only.
SET LOCAL session_replication_role=replica;
INSERT INTO purchase_orders(id,seller_organization_id,buyer_person_id,currency,request_key,state) VALUES (pg_temp.k(290),pg_temp.k(1),pg_temp.k(10),'USD',gen_random_uuid(),'completed');
INSERT INTO purchase_order_lines(id,order_id,offering_version_id,price_id,quantity,unit_amount,currency,state) VALUES (pg_temp.k(291),pg_temp.k(290),pg_temp.k(133),pg_temp.k(299),1,5,'USD','fulfilled');
INSERT INTO financial_obligations(id,issuer_id,payer_key,payer_person_id,reference,description,amount,currency,state) VALUES (pg_temp.k(292),pg_temp.k(1),'person:'||pg_temp.k(10),pg_temp.k(10),'purchase-line:'||pg_temp.k(291),'Class',5,'USD','open');
INSERT INTO invoice_lines(id,invoice_id,obligation_id,issuer_id,payer_key,invoice_state,description,amount,currency) VALUES (pg_temp.k(293),pg_temp.k(294),pg_temp.k(292),pg_temp.k(1),'person','issued','Class',5,'USD');
INSERT INTO payments(id,invoice_id,provider,external_id,amount,currency,state,provider_account,request_key,settled_at) VALUES (pg_temp.k(295),pg_temp.k(294),'stripe','next-1',5,'USD','settled','acct',gen_random_uuid(),now());
INSERT INTO payment_disputes(id,payment_id,provider,provider_account,external_id,amount,currency,reason,state,evidence_due_by,opened_at) VALUES (pg_temp.k(296),pg_temp.k(295),'stripe','acct','next-d',5,'USD','general','needs_response',now()+interval '4 days',now());
SET LOCAL session_replication_role=origin;
SELECT pg_temp.expect('finance',pg_temp.seen(17),'disputes/upcoming');
SELECT pg_temp.expect('not the leader',pg_temp.seen(13),NULL);
SELECT pg_temp.expect('every right elsewhere sees nothing here',pg_temp.seen(18,pg_temp.k(4),pg_temp.k(2)),NULL);
UPDATE payment_disputes SET state='under_review' WHERE id=pg_temp.k(296);
SELECT pg_temp.expect('answered',pg_temp.seen(17),NULL);

-- Totals count every class and every award, and lists hold the first of them.
UPDATE assessment_administrations SET state='closed' WHERE class_id=pg_temp.k(140);
SET LOCAL session_replication_role=replica;
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at) SELECT pg_temp.k(1000+n),pg_temp.k(134),'Class '||n,'active','self_paced',now()-interval '30 days' FROM generate_series(1,120) n;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
SELECT pg_temp.k(2000+n),pg_temp.k(1000+n),pg_temp.k(150),pg_temp.k(10),'active','noncredit',now()-interval '30 days',pg_temp.k(134),pg_temp.k(3) FROM generate_series(1,120) n;
INSERT INTO assignments(id,class_id,title,state) SELECT pg_temp.k(3000+n),pg_temp.k(1000+n),'Essay '||n,'published' FROM generate_series(1,120) n;
INSERT INTO assignment_revisions(id,assignment_id,revision,instructions,published_at) SELECT pg_temp.k(4000+n),pg_temp.k(3000+n),1,'Write',now()-interval '1 day' FROM generate_series(1,120) n;
INSERT INTO assignment_recipients(id,assignment_revision_id,class_enrollment_id) SELECT pg_temp.k(5000+n),pg_temp.k(4000+n),pg_temp.k(2000+n) FROM generate_series(1,120) n;
INSERT INTO credential_definitions(id,issuer_id,title) VALUES (pg_temp.k(300),pg_temp.k(1),'Certificate');
INSERT INTO credential_versions(id,definition_id,revision,requires_completion,requirements,state,award_kind,award_class_id,award_author_id,award_approver_id) VALUES (pg_temp.k(301),pg_temp.k(300),1,true,'{}','published','completion_certificate',pg_temp.k(1120),pg_temp.k(11),pg_temp.k(13));
INSERT INTO credential_issuances(id,credential_version_id,person_id,issued_by,issued_at,snapshot,issuer_id,verification_code)
SELECT pg_temp.k(6000+n),pg_temp.k(301),pg_temp.k(10),pg_temp.k(13),now()-(200-n)*interval '1 minute',jsonb_build_object('title','Award '||n,'kind','completion_certificate','issuerName','Next school','recipientName','Learner','classTitle','Class'),pg_temp.k(1),'next-things-'||n FROM generate_series(1,130) n;
UPDATE class_enrollments SET state='completed' WHERE id=pg_temp.k(2120);
INSERT INTO class_outcomes(id,class_enrollment_id,kind,result,actor_id,decided_at,completion_policy_version_id,class_id) VALUES (pg_temp.k(302),pg_temp.k(2120),'completion','{}',pg_temp.k(11),now()-interval '1 day',pg_temp.k(303),pg_temp.k(1120));
INSERT INTO credential_outcome_evidence(id,issuance_id,outcome_id) SELECT gen_random_uuid(),pg_temp.k(6000+n),pg_temp.k(302) FROM generate_series(1,130) n;
SET LOCAL session_replication_role=origin;
SELECT pg_temp.read(10) \g /dev/null
SELECT pg_temp.expect('one class more than the list shows',(SELECT concat_ws('/',s#>>'{totals,classes}',jsonb_array_length(s->'classes'),s#>>'{totals,work}',jsonb_array_length(s->'work')) FROM pg_temp.summary(10) s),'121/100/119/20');
SELECT pg_temp.expect('the latest award comes first',pg_temp.summary(10)#>>'{awards,0,title}','Award 130');
SELECT pg_temp.expect('every award',pg_temp.summary(10)#>>'{totals,awards}','130');

DO $privileges$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['my_waiting_assessments(uuid)','work_operations(uuid,boolean)','personal_next_rows(uuid)','teaching_review_rows(uuid,date,timestamptz)','assessment_result_steps(uuid[])',
    'enrollment_review_rows(uuid,boolean,date,timestamptz)','office_review_rows(uuid,text,uuid,date,timestamptz)'] LOOP
    IF has_function_privilege('public','becomuna_auth.'||f,'EXECUTE') OR has_function_privilege('becomuna_app','becomuna_auth.'||f,'EXECUTE') THEN
      RAISE EXCEPTION '% can be called directly',f;
    END IF;
  END LOOP;
  IF has_function_privilege('public','becomuna_auth.class_assessment_results(uuid,integer,uuid)','EXECUTE')
    OR has_function_privilege('public','becomuna_auth.scored_attempt_results(uuid,uuid[])','EXECUTE') THEN RAISE EXCEPTION 'results are readable by anyone'; END IF;
END $privileges$;
ROLLBACK;
\echo 'next things scenario passed'
