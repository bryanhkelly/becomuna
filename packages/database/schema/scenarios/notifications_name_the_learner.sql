-- The bell names the learner in a person's own notices, while that person may
-- still read the record. Fixtures roll back.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('fa000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
-- Only the rows the read joins are written; the producers are called below.
SET LOCAL session_replication_role = replica;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Bell school','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(4),pg_temp.k(1),'Bell operation','school','active');
INSERT INTO entity_refs(id,operation_id,kind) VALUES (pg_temp.k(104),pg_temp.k(4),'operation');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  (pg_temp.k(10),'Grace','Bell','active'),(pg_temp.k(11),'Nora','Other','active'),
  (pg_temp.k(12),'Theo','Marsh','active'),(pg_temp.k(20),'Ada','Bell','active');
INSERT INTO roles(id,code,name) VALUES (pg_temp.k(30),'bell_staff','Bell staff');
INSERT INTO roles(id,code,name) VALUES (gen_random_uuid(),'guardian','guardian') ON CONFLICT (code) DO NOTHING;
SELECT becomuna_auth.ensure_role_permission(pg_temp.k(30),p) FROM unnest(ARRAY['write_safeguarding','write_student_support']) p;
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='guardian'),'guardian_relationship');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  (pg_temp.k(31),pg_temp.k(12),pg_temp.k(30),pg_temp.k(104),now()-interval '1 day'),
  (pg_temp.k(32),pg_temp.k(10),(SELECT id FROM roles WHERE code='guardian'),pg_temp.k(104),now()-interval '1 day');
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES
  (pg_temp.k(33),pg_temp.k(10),pg_temp.k(20),'{"academic_records":true,"credentials":true,"attendance":true}',pg_temp.k(12),now()-interval '1 day');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(54),pg_temp.k(4),pg_temp.k(53),'Bell','active');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES (pg_temp.k(56),pg_temp.k(54),'Pottery','active','onsite',20);
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
  VALUES (pg_temp.k(320),pg_temp.k(56),pg_temp.k(220),pg_temp.k(20),'active','noncredit',now()-interval '1 day',pg_temp.k(54),pg_temp.k(4));
INSERT INTO calendars(id,operation_id,name,timezone) VALUES (pg_temp.k(60),pg_temp.k(4),'Bell','UTC');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
  VALUES (pg_temp.k(61),pg_temp.k(60),'Pottery','instruction',now()+interval '1 day',now()+interval '25 hours','scheduled');
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES (pg_temp.k(62),pg_temp.k(56),'onsite',pg_temp.k(61),'scheduled');
INSERT INTO academic_student_records(id,person_id,institution_id,student_number,status)
  VALUES (pg_temp.k(70),pg_temp.k(20),pg_temp.k(1),'B-1','active');
INSERT INTO official_academic_grades(id,student_record_id,issuer_id,operation_id,operation_capability_id,capability_code,capability_enabled,outcome_id,actor_id,result,finalized_at,class_enrollment_id,grade_checkpoint_id)
  VALUES (pg_temp.k(71),pg_temp.k(70),pg_temp.k(1),pg_temp.k(4),pg_temp.k(72),'institutional_academic_record',true,pg_temp.k(73),pg_temp.k(12),'{}',now(),pg_temp.k(320),pg_temp.k(74));
INSERT INTO credential_versions(id,definition_id,revision,requires_completion,requirements,state,award_kind,award_class_id,award_author_id,award_approver_id)
  VALUES (pg_temp.k(80),pg_temp.k(81),1,true,'{}','published','digital_badge',pg_temp.k(56),pg_temp.k(12),pg_temp.k(12));
INSERT INTO credential_issuances(id,credential_version_id,person_id,issued_by,issued_at,snapshot,issuer_id,verification_code)
  VALUES (pg_temp.k(82),pg_temp.k(80),pg_temp.k(20),pg_temp.k(12),now(),'{"title":"Kiln safety"}',pg_temp.k(1),'bell-scenario');
INSERT INTO support_referrals(id,person_id,operation_id,referred_by,state,reason)
  VALUES (pg_temp.k(90),pg_temp.k(20),pg_temp.k(4),pg_temp.k(12),'open','Fixture');
INSERT INTO custody_holds(id,dependent_id,recorded_by,reason,valid_from,operation_id)
  VALUES (pg_temp.k(91),pg_temp.k(20),pg_temp.k(12),'Fixture',now()-interval '1 day',pg_temp.k(4));
INSERT INTO custody_hold_releases(id,hold_id,operation_id,requested_by,requested_at,basis,evidence,state)
  VALUES (pg_temp.k(92),pg_temp.k(91),pg_temp.k(4),pg_temp.k(12),now(),'court_order','Fixture evidence','requested');
INSERT INTO notifications(id,person_id,kind,payload,state) VALUES
  (pg_temp.k(501),pg_temp.k(12),'workflow',jsonb_build_object('event','support.referral.answered','itemId',pg_temp.k(90),'state','accepted'),'unread'),
  (pg_temp.k(502),pg_temp.k(12),'workflow',jsonb_build_object('event','custody.release.decided','itemId',pg_temp.k(92),'state','approved'),'unread'),
  (pg_temp.k(503),pg_temp.k(10),'reminder',jsonb_build_object('source','calendar_reminder','context','class_session','eventId',pg_temp.k(61),'classId',pg_temp.k(56),'family',true),'unread'),
  -- The same referral notice, wrongly held by someone who did not make it.
  (pg_temp.k(504),pg_temp.k(11),'workflow',jsonb_build_object('event','support.referral.answered','itemId',pg_temp.k(90),'state','accepted'),'unread');
SET LOCAL session_replication_role = origin;
SELECT becomuna_auth.notify_achievement_change(pg_temp.k(20),pg_temp.k(4),pg_temp.k(71),'report_card','published','academic_records');
SELECT becomuna_auth.notify_achievement_change(pg_temp.k(20),pg_temp.k(4),pg_temp.k(82),'learning_credential','issued','credentials');

-- What the reader is told of every notice here, their own or not.
CREATE FUNCTION pg_temp.told(p_reader integer) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v_all uuid[] := ARRAY(SELECT id FROM notifications WHERE person_id IN (pg_temp.k(10),pg_temp.k(11),pg_temp.k(12),pg_temp.k(20))); v_told text;
BEGIN
  PERFORM set_config('becomuna.actor_person_id',pg_temp.k(p_reader)::text,true);
  SET LOCAL ROLE becomuna_app;
  SELECT string_agg(concat_ws('/',learner_name,title,class_title),', ' ORDER BY concat_ws('/',learner_name,title,class_title))
    INTO v_told FROM becomuna_auth.my_notification_learners(v_all);
  RESET ROLE;
  RETURN v_told;
END $$;
CREATE FUNCTION pg_temp.opens(p_reader integer) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v_opens text;
BEGIN
  PERFORM set_config('becomuna.actor_person_id',pg_temp.k(p_reader)::text,true);
  SET LOCAL ROLE becomuna_app;
  SELECT string_agg(DISTINCT concat_ws('/',right(learner_id::text,2),right(class_id::text,2)),', ') INTO v_opens
    FROM becomuna_auth.my_notification_learners(ARRAY(SELECT pg_temp.k(n) FROM generate_series(501,504) n));
  RESET ROLE;
  RETURN v_opens;
END $$;
CREATE FUNCTION pg_temp.expect(p_reader integer,p_told text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE v_told text := pg_temp.told(p_reader);
BEGIN
  IF v_told IS DISTINCT FROM p_told THEN RAISE EXCEPTION 'reader % was told %, expected %',p_reader,v_told,p_told; END IF;
END $$;

SELECT pg_temp.expect(10,'Ada/Kiln safety, Ada/Pottery, Ada/Pottery');
SELECT pg_temp.expect(12,'Ada Bell, Ada Bell');
SELECT pg_temp.expect(11,NULL);
-- A guardian is taken to the one child and class, a coordinator to the student.
DO $$ BEGIN
  IF pg_temp.opens(10) IS DISTINCT FROM '20/56' OR pg_temp.opens(12) IS DISTINCT FROM '20' THEN
    RAISE EXCEPTION 'opens % and %',pg_temp.opens(10),pg_temp.opens(12);
  END IF;
END $$;
-- The names go with the access.
SET LOCAL session_replication_role = replica;
UPDATE guardian_authorities SET scope='{"credentials":true}' WHERE id=pg_temp.k(33);
SET LOCAL session_replication_role = origin;
SELECT pg_temp.expect(10,'Ada/Kiln safety');
UPDATE guardian_authorities SET revoked_at=now() WHERE id=pg_temp.k(33);
SELECT pg_temp.expect(10,NULL);
UPDATE role_assignments SET revoked_at=now() WHERE id=pg_temp.k(31);
SELECT pg_temp.expect(12,NULL);
ROLLBACK;
