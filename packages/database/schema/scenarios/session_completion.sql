-- Continue the same persisted learner journey: live delivery, attendance correction,
-- completed instructional session, independently verified learning time.
-- IDs refer to core.sql and sessions.sql. No parallel fixture universe.
BEGIN;
INSERT INTO session_control_events (id,run_id,actor_id,sequence,command,occurred_at,request_key)
VALUES ('00000000-0000-4000-8000-000000001001','00000000-0000-4000-8000-000000000095','00000000-0000-4000-8000-00000000000c',1,'release','2026-06-02 16:10:00+00','00000000-0000-4000-8000-000000001011'),
       ('00000000-0000-4000-8000-000000001002','00000000-0000-4000-8000-000000000095','00000000-0000-4000-8000-00000000000c',2,'end','2026-06-02 17:00:00+00','00000000-0000-4000-8000-000000001012');
INSERT INTO session_activity_releases (id,run_id,released_by,prompt,released_at,closed_at)
VALUES ('00000000-0000-4000-8000-000000001003','00000000-0000-4000-8000-000000000095','00000000-0000-4000-8000-00000000000c','{"question":"Name one practical use of AI."}','2026-06-02 16:10:00+00','2026-06-02 16:55:00+00');
INSERT INTO session_activity_responses (id,release_id,participant_id,recorded_by,client_submission_id,response,assisted,submitted_at)
VALUES ('00000000-0000-4000-8000-000000001004','00000000-0000-4000-8000-000000001003','00000000-0000-4000-8000-000000000094','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000001014','{"answer":"Draft a lesson plan."}',false,'2026-06-02 16:20:00+00');
INSERT INTO session_presence_evidence (id,run_id,participant_id,asserted_by,kind,occurred_at)
VALUES ('00000000-0000-4000-8000-000000001005','00000000-0000-4000-8000-000000000095','00000000-0000-4000-8000-000000000094','00000000-0000-4000-8000-00000000000c','check_in','2026-06-02 16:05:00+00'),
       ('00000000-0000-4000-8000-000000001006','00000000-0000-4000-8000-000000000095','00000000-0000-4000-8000-000000000094','00000000-0000-4000-8000-00000000000c','check_out','2026-06-02 17:00:00+00');
UPDATE session_delivery_runs SET state='ended',ended_at='2026-06-02 17:00:00+00' WHERE id='00000000-0000-4000-8000-000000000095';
UPDATE class_sessions SET state='completed',actual_end='2026-06-02 17:00:00+00' WHERE id='00000000-0000-4000-8000-000000000092';
UPDATE calendar_events SET state='completed' WHERE id='00000000-0000-4000-8000-000000000091';
UPDATE session_attendance SET is_current=false WHERE id='00000000-0000-4000-8000-000000000096';
INSERT INTO session_attendance (id,participant_id,recorded_by,state,observed_at,supersedes_id,is_current)
VALUES ('00000000-0000-4000-8000-000000001007','00000000-0000-4000-8000-000000000094','00000000-0000-4000-8000-00000000000c','late','2026-06-02 17:05:00+00','00000000-0000-4000-8000-000000000096',true);
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM verified_learning_time WHERE class_enrollment_id='00000000-0000-4000-8000-000000000012') THEN
    RAISE EXCEPTION 'attendance or activity automatically created verified time';
  END IF;
END $$;
INSERT INTO verified_learning_time (id,enrollment_id,class_enrollment_id,source_key,occurred_on,minutes,methodology,attendance_id,verified_by,verified_at,decision)
VALUES ('00000000-0000-4000-8000-000000001008','00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000012','live-session-1','2026-06-02',55,'Instructor reviewed presence interval','00000000-0000-4000-8000-000000001007','00000000-0000-4000-8000-00000000000c','2026-06-02 17:10:00+00','verified');
DO $$
BEGIN
  BEGIN
    INSERT INTO verified_learning_time (id,enrollment_id,class_enrollment_id,source_key,occurred_on,minutes,methodology,attendance_id,verified_by,verified_at,decision)
    VALUES ('00000000-0000-4000-8000-000000001009','00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000012','duplicate-source','2026-06-02',55,'Duplicate attendance','00000000-0000-4000-8000-000000001007','00000000-0000-4000-8000-00000000000c','2026-06-02 17:11:00+00','verified');
    RAISE EXCEPTION 'duplicate verified attendance accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO verified_learning_time (id,enrollment_id,class_enrollment_id,source_key,occurred_on,minutes,methodology,verified_by,verified_at,decision)
    VALUES ('00000000-0000-4000-8000-00000000100a','00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000012','unsubstantiated','2026-06-02',55,'No evidence','00000000-0000-4000-8000-00000000000c','2026-06-02 17:11:00+00','verified');
    RAISE EXCEPTION 'unsupported verified time accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;
COMMIT;
-- Readback after commit, not merely successful INSERT statements.
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM verified_learning_time v
    JOIN session_attendance a ON a.id=v.attendance_id
    JOIN session_attendance prior ON prior.id=a.supersedes_id
    JOIN session_participants p ON p.id=a.participant_id
    JOIN class_sessions s ON s.id=p.session_id
    JOIN session_delivery_runs r ON r.session_id=s.id
    JOIN calendar_events e ON e.id=s.event_id
    JOIN session_activity_releases rel ON rel.run_id=r.id
    JOIN session_activity_responses resp ON resp.release_id=rel.id AND resp.participant_id=p.id
    WHERE v.id='00000000-0000-4000-8000-000000001008'
      AND v.class_enrollment_id=p.class_enrollment_id AND v.minutes=55 AND v.is_current
      AND a.is_current AND a.state='late' AND NOT prior.is_current AND prior.state='present'
      AND s.state='completed' AND r.state='ended' AND e.state='completed'
      AND resp.assisted=false AND resp.response->>'answer'='Draft a lesson plan.'
  ) THEN RAISE EXCEPTION 'completed session evidence chain failed readback'; END IF;
END $$;
