-- File platform regression using the existing disposable PostgreSQL fixtures.
-- The compiled schema includes the canonical 0020 forward migration.
-- Scan and transfer attestations here are controlled test inputs, not live R2 evidence.
BEGIN;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);

DO $$
BEGIN
  IF has_function_privilege('becomuna_app',
    'becomuna_auth.claim_abandoned_file_uploads(uuid,integer)','EXECUTE') THEN
    RAISE EXCEPTION 'ordinary API role can claim cleanup';
  END IF;
  BEGIN
    PERFORM becomuna_auth.begin_file_upload('00000000-0000-4000-8000-000000001702','synthetic-command-0','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000f001','application/pdf',32,'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    RAISE EXCEPTION 'learner obtained catalog upload authority';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  PERFORM becomuna_auth.begin_file_upload('00000000-0000-4000-8000-000000001702','synthetic-command-0','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000f001','application/pdf',32,'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','00000000-0000-4000-8000-000000001102');
  PERFORM becomuna_auth.begin_file_upload('00000000-0000-4000-8000-000000001702','synthetic-command-0','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000f001','application/pdf',32,'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','00000000-0000-4000-8000-000000001102');
  BEGIN
    PERFORM becomuna_auth.begin_file_upload('00000000-0000-4000-8000-000000001702','synthetic-command-0','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000f001','application/pdf',33,'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','00000000-0000-4000-8000-000000001102');
    RAISE EXCEPTION 'changed upload declaration accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.activate_file_upload('00000000-0000-4000-8000-000000001702','synthetic-command-0','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000f001','fixture','fixture-clearance','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    RAISE EXCEPTION 'unverified object activated';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  PERFORM becomuna_auth.verify_file_upload('00000000-0000-4000-8000-000000001702','synthetic-command-0','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000f001');
  PERFORM becomuna_auth.verify_file_upload('00000000-0000-4000-8000-000000001702','synthetic-command-0','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000f001');
  PERFORM becomuna_auth.activate_file_upload('00000000-0000-4000-8000-000000001702','synthetic-command-0','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000f001','fixture','fixture-clearance','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
  PERFORM becomuna_auth.submit_assignment_with_files('00000000-0000-4000-8000-000000001702','synthetic-command-0','00000000-0000-4000-8000-000000001102','00000000-0000-4000-8000-00000000f002','00000000-0000-4000-8000-00000000f003','{"answer":"attachment scenario"}',ARRAY['00000000-0000-4000-8000-00000000f001'::uuid]);
  PERFORM becomuna_auth.submit_assignment_with_files('00000000-0000-4000-8000-000000001702','synthetic-command-0','00000000-0000-4000-8000-000000001102','00000000-0000-4000-8000-00000000f002','00000000-0000-4000-8000-00000000f003','{"answer":"attachment scenario"}',ARRAY['00000000-0000-4000-8000-00000000f001'::uuid]);
  BEGIN
    PERFORM becomuna_auth.submit_assignment_with_files('00000000-0000-4000-8000-000000001702','synthetic-command-0','00000000-0000-4000-8000-000000001102','00000000-0000-4000-8000-00000000f002','00000000-0000-4000-8000-00000000f003','{"answer":"attachment scenario"}',ARRAY[]::uuid[]);
    RAISE EXCEPTION 'attachment replay changed submitted evidence';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  BEGIN
    PERFORM * FROM public.file_upload_intents;
    RAISE EXCEPTION 'direct upload inventory disclosed';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;

-- Existing teacher fixture from grade_release.sql, with a current draft.
RESET ROLE;
INSERT INTO assignments(id,class_id,title,state)
  VALUES('00000000-0000-4000-8000-00000000f004','00000000-0000-4000-8000-000000000010','Platform attachment scenario','draft');
INSERT INTO assignment_revisions(id,assignment_id,revision,instructions)
  VALUES('00000000-0000-4000-8000-00000000f005','00000000-0000-4000-8000-00000000f004',1,'Read the attached resource.');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',true);
DO $$
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.read_teacher_submission_file(
    '00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-00000000f003','00000000-0000-4000-8000-00000000f001'))<>1 THEN
    RAISE EXCEPTION 'authorized teacher cannot read submitted attachment';
  END IF;
  IF EXISTS(SELECT 1 FROM becomuna_auth.read_teacher_submission_file(
    '00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000000017','00000000-0000-4000-8000-00000000f003','00000000-0000-4000-8000-00000000f001')) THEN
    RAISE EXCEPTION 'attachment visible through another class';
  END IF;
  PERFORM becomuna_auth.begin_file_upload('00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000f006','application/pdf',32,'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',NULL,'00000000-0000-4000-8000-00000000f005');
  PERFORM becomuna_auth.verify_file_upload('00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000f006');
  PERFORM becomuna_auth.activate_file_upload('00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000f006','fixture','fixture-teacher-clearance','bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb');
  PERFORM becomuna_auth.set_assignment_files(
    '00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-00000000f004','00000000-0000-4000-8000-00000000f005',
    ARRAY[]::uuid[],ARRAY['00000000-0000-4000-8000-00000000f006'::uuid]);
  PERFORM becomuna_auth.set_assignment_files(
    '00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-00000000f004','00000000-0000-4000-8000-00000000f005',
    ARRAY[]::uuid[],ARRAY['00000000-0000-4000-8000-00000000f006'::uuid]);
  BEGIN
    PERFORM becomuna_auth.set_assignment_files(
      '00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-00000000f004','00000000-0000-4000-8000-00000000f005',
      ARRAY[]::uuid[],ARRAY[]::uuid[]);
    RAISE EXCEPTION 'stale assignment attachment update accepted';
  EXCEPTION WHEN serialization_failure THEN NULL;
  END;
END $$;

SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
DO $$
BEGIN
  IF EXISTS(SELECT 1 FROM becomuna_auth.read_learner_assignment_files(
    '00000000-0000-4000-8000-000000001702','synthetic-command-0','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-00000000f004')) THEN
    RAISE EXCEPTION 'unpublished assignment files disclosed';
  END IF;
END $$;

SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',true);
SELECT * FROM becomuna_auth.publish_assignment(
  '00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-00000000f004','00000000-0000-4000-8000-00000000f005','00000000-0000-4000-8000-00000000f007',100,
  '[{"recipientId":"00000000-0000-4000-8000-00000000f008","classEnrollmentId":"00000000-0000-4000-8000-000000000012","evaluationId":"00000000-0000-4000-8000-00000000f009"}]'::jsonb);
DO $$
BEGIN
  BEGIN
    PERFORM becomuna_auth.set_assignment_files(
      '00000000-0000-4000-8000-000000001900','synthetic-grading','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-00000000f004','00000000-0000-4000-8000-00000000f005',
      ARRAY['00000000-0000-4000-8000-00000000f006'::uuid],ARRAY[]::uuid[]);
    RAISE EXCEPTION 'published assignment file mutated';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
END $$;

-- Publication uses clock_timestamp(); a new request observes it in a new
-- transaction. Commit the actual writes before independent learner readback.
RESET ROLE;
COMMIT;
BEGIN;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
DO $$
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.read_learner_assignment_files(
    '00000000-0000-4000-8000-000000001702','synthetic-command-0','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-00000000f004')
    WHERE asset_id='00000000-0000-4000-8000-00000000f006' AND position=1)<>1 THEN
    RAISE EXCEPTION 'published assignment resource unavailable';
  END IF;
END $$;

RESET ROLE;
DO $$
BEGIN
  IF (SELECT count(*) FROM file_upload_intents WHERE id='00000000-0000-4000-8000-00000000f001'
    AND activated_asset_id='00000000-0000-4000-8000-00000000f001' AND recipient_id='00000000-0000-4000-8000-000000001102')<>1
    OR (SELECT count(*) FROM submission_assets WHERE revision_id='00000000-0000-4000-8000-00000000f003'
      AND asset_id='00000000-0000-4000-8000-00000000f001')<>1
    OR (SELECT count(*) FROM assets WHERE id='00000000-0000-4000-8000-00000000f001' AND rights_state='restricted'
      AND digest='aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa')<>1 THEN
    RAISE EXCEPTION 'persisted attachment chain mismatch';
  END IF;
END $$;
DO $$
BEGIN
  IF (SELECT count(*) FROM assignment_revision_assets WHERE revision_id='00000000-0000-4000-8000-00000000f005'
    AND asset_id='00000000-0000-4000-8000-00000000f006' AND position=1)<>1 THEN
    RAISE EXCEPTION 'assignment attachment chain mismatch';
  END IF;
END $$;
COMMIT;
SELECT 'platform candidate learner and teacher attachment SQL scenarios passed' AS evidence;
