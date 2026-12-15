-- Unallocated candidate rehearsal. Never execute on a primary database.
-- Requires canonical disposable scenario fixtures through grade_release.sql.
-- Run with psql -v ON_ERROR_STOP=1 -f indexed-learning-lookup-rehearsal.sql.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() !~ '^becomuna_test_' THEN
    RAISE EXCEPTION 'indexed learning rehearsal requires a disposable becomuna_test_* database';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM submissions WHERE id = '00000000-0000-4000-8000-000000001731'
  ) OR NOT EXISTS (
    SELECT 1 FROM evaluation_revisions WHERE id = '00000000-0000-4000-8000-000000001913'
  ) THEN
    RAISE EXCEPTION 'required authorized_commands and grade_release fixtures missing';
  END IF;
  IF to_regprocedure('becomuna_auth.my_assignment_recipient_by_id(uuid)') IS NOT NULL
    OR to_regprocedure('becomuna_auth.teacher_submission_by_id(uuid)') IS NOT NULL THEN
    RAISE EXCEPTION 'candidate projections already installed; use a clean disposable baseline';
  END IF;
END
$guard$;
\ir indexed-learning-lookup-candidate.sql

-- The two functions must use the restricted application execution grant,
-- not an implicit PUBLIC grant. The SQL body retains existing actor checks.
DO $acl$
DECLARE
  signature regprocedure;
BEGIN
  FOREACH signature IN ARRAY ARRAY[
    'becomuna_auth.my_assignment_recipient_by_id(uuid)'::regprocedure,
    'becomuna_auth.teacher_submission_by_id(uuid)'::regprocedure
  ]
  LOOP
    IF NOT has_function_privilege('becomuna_app', signature::oid, 'EXECUTE')
      OR NOT EXISTS (
        SELECT 1 FROM pg_proc p
        WHERE p.oid = signature::oid AND p.prosecdef AND p.provolatile = 's'
      )
      OR EXISTS (
        SELECT 1 FROM pg_proc p,
          LATERAL aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a
        WHERE p.oid = signature::oid AND a.grantee = 0
          AND a.privilege_type = 'EXECUTE'
      ) THEN
      RAISE EXCEPTION 'unexpected lookup execution authority: %', signature;
    END IF;
  END LOOP;
END
$acl$;

-- Seed 101 published recipients that sort before the existing target. The
-- assignment, revision and recipient keys are local to their tables.
INSERT INTO assignments(id,class_id,title,state)
SELECT ('00000000-0000-4000-8000-' || lpad((800+n)::text,12,'0'))::uuid,
       '00000000-0000-4000-8000-000000000010',
       'Indexed lookup filler ' || n, 'published'
FROM generate_series(1,101) n;
INSERT INTO assignment_revisions(id,assignment_id,revision,instructions,published_at)
SELECT id,id,1,'Synthetic lookup filler',now()-interval '1 day'
FROM assignments
WHERE id BETWEEN '00000000-0000-4000-8000-000000000801'
             AND '00000000-0000-4000-8000-000000000901';
INSERT INTO assignment_recipients(id,assignment_revision_id,class_enrollment_id)
SELECT id,id,'00000000-0000-4000-8000-000000000012'
FROM assignment_revisions
WHERE id BETWEEN '00000000-0000-4000-8000-000000000801'
             AND '00000000-0000-4000-8000-000000000901';

-- A scheduled publication is not yet visible even when an assignment
-- recipient exists. Mirror the predicate in the installed projection.
INSERT INTO assignments(id,class_id,title,state)
VALUES ('f1580000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000010','Future assignment','published');
INSERT INTO assignment_revisions(id,assignment_id,revision,instructions,published_at)
VALUES ('f1580000-0000-4000-8000-000000000002',
        'f1580000-0000-4000-8000-000000000001',1,'Future revision',now()+interval '1 day');
INSERT INTO assignment_recipients(id,assignment_revision_id,class_enrollment_id)
VALUES ('f1580000-0000-4000-8000-000000000003',
        'f1580000-0000-4000-8000-000000000002',
        '00000000-0000-4000-8000-000000000012');

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id', '00000000-0000-4000-8000-00000000000b', true);
DO $learner$
DECLARE
  old_result jsonb;
  new_result jsonb;
  class_cursor uuid;
  recipient_cursor uuid;
  class_row record;
  recipient_row record;
  target constant uuid := '00000000-0000-4000-8000-000000001100';
BEGIN
  IF EXISTS (
    SELECT 1 FROM becomuna_auth.my_assignments('00000000-0000-4000-8000-000000000010',100)
    WHERE assignment_id = target
  ) THEN
    RAISE EXCEPTION 'fixture did not move the target beyond the first page';
  END IF;
  IF EXISTS (
    SELECT 1 FROM becomuna_auth.my_assignment_recipient_by_id('f1580000-0000-4000-8000-000000000001')
  ) THEN
    RAISE EXCEPTION 'future assignment publication was exposed';
  END IF;
  -- Reproduce the old API's ordered two-level pagination, including
  -- historical enrollments. Do not substitute owner-level table reads.
  <<class_pages>>
  LOOP
    FOR class_row IN SELECT * FROM becomuna_auth.my_classes(100, class_cursor)
    LOOP
      class_cursor := class_row.class_enrollment_id;
      recipient_cursor := NULL;
      LOOP
        FOR recipient_row IN
          SELECT * FROM becomuna_auth.my_assignments(class_row.class_id, 100, recipient_cursor)
        LOOP
          recipient_cursor := recipient_row.recipient_id;
          IF recipient_row.assignment_id = target THEN
            old_result := to_jsonb(recipient_row);
            EXIT class_pages;
          END IF;
        END LOOP;
        EXIT WHEN NOT EXISTS (
          SELECT 1 FROM becomuna_auth.my_assignments(class_row.class_id, 1, recipient_cursor)
        );
      END LOOP;
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM becomuna_auth.my_classes(1, class_cursor));
  END LOOP;
  SELECT to_jsonb(r) INTO new_result
  FROM becomuna_auth.my_assignment_recipient_by_id(target) r;
  IF old_result IS NULL OR new_result IS DISTINCT FROM old_result THEN
    RAISE EXCEPTION 'learner recipient projection differs from traversal';
  END IF;
  IF EXISTS (
    SELECT 1 FROM becomuna_auth.my_assignment_recipient_by_id('ffffffff-ffff-4fff-8fff-ffffffffffff')
  ) THEN
    RAISE EXCEPTION 'unknown assignment returned a recipient';
  END IF;
  IF EXISTS (
    SELECT 1 FROM becomuna_auth.teacher_submission_by_id('00000000-0000-4000-8000-000000001731')
  ) THEN
    RAISE EXCEPTION 'learner obtained teacher-only submission projection';
  END IF;
END
$learner$;

SELECT set_config('becomuna.actor_person_id', '00000000-0000-4000-8000-00000000000c', true);
DO $teacher$
DECLARE
  old_result jsonb;
  new_result jsonb;
  class_cursor uuid;
  submission_cursor uuid;
  class_row record;
  submission_row record;
  target constant uuid := '00000000-0000-4000-8000-000000001731';
BEGIN
  <<class_pages>>
  LOOP
    FOR class_row IN SELECT * FROM becomuna_auth.my_teaching_classes(100, class_cursor)
    LOOP
      class_cursor := class_row.class_id;
      submission_cursor := NULL;
      LOOP
        FOR submission_row IN
          SELECT * FROM becomuna_auth.class_submissions(class_row.class_id, 100, submission_cursor)
        LOOP
          submission_cursor := submission_row.submission_id;
          IF submission_row.submission_id = target THEN
            old_result := to_jsonb(submission_row) || jsonb_build_object('class_id', class_row.class_id);
            EXIT class_pages;
          END IF;
        END LOOP;
        EXIT WHEN NOT EXISTS (
          SELECT 1 FROM becomuna_auth.class_submissions(class_row.class_id, 1, submission_cursor)
        );
      END LOOP;
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM becomuna_auth.my_teaching_classes(1, class_cursor));
  END LOOP;
  SELECT to_jsonb(r) INTO new_result FROM becomuna_auth.teacher_submission_by_id(target) r;
  IF old_result IS NULL OR new_result IS DISTINCT FROM old_result THEN
    RAISE EXCEPTION 'teacher submission and grade head differs from traversal';
  END IF;
  IF EXISTS (
    SELECT 1 FROM becomuna_auth.teacher_submission_by_id('ffffffff-ffff-4fff-8fff-ffffffffffff')
  ) THEN
    RAISE EXCEPTION 'unknown submission returned a projection';
  END IF;
END
$teacher$;

SELECT set_config('becomuna.actor_person_id', '00000000-0000-4000-8000-000000000014', true);
DO $unrelated$
BEGIN
  IF EXISTS (
    SELECT 1 FROM becomuna_auth.my_assignment_recipient_by_id('00000000-0000-4000-8000-000000001100')
  ) OR EXISTS (
    SELECT 1 FROM becomuna_auth.teacher_submission_by_id('00000000-0000-4000-8000-000000001731')
  ) THEN
    RAISE EXCEPTION 'unrelated actor obtained private learning records';
  END IF;
END
$unrelated$;

RESET ROLE;
-- End active class-level grading authority inside this transaction. The
-- same actor may retain other grants or session assignments; neither
-- should make a teacher-only submission visible.
UPDATE class_staff_assignments
SET valid_to = now()
WHERE class_id = '00000000-0000-4000-8000-000000000010'
  AND person_id = '00000000-0000-4000-8000-00000000000c'
  AND role IN ('teacher','instructor','grader')
  AND valid_from < now()
  AND (valid_to IS NULL OR valid_to > now());

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id', '00000000-0000-4000-8000-00000000000c', true);
DO $revoked$
BEGIN
  IF EXISTS (
    SELECT 1 FROM becomuna_auth.class_submissions('00000000-0000-4000-8000-000000000010',100)
  ) OR EXISTS (
    SELECT 1 FROM becomuna_auth.teacher_submission_by_id('00000000-0000-4000-8000-000000001731')
  ) THEN
    RAISE EXCEPTION 'revoked class staff retained submission visibility';
  END IF;
END
$revoked$;
RESET ROLE;
-- Fixture modifications and candidate DDL are rolled back.
ROLLBACK;
