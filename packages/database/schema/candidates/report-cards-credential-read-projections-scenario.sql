-- Run after the unallocated read-projection candidate on a disposable
-- canonical database with the existing cross-domain synthetic fixtures.
-- This is an executable scenario, not evidence of an executed test.
BEGIN;
SELECT set_config('becomuna.test_report_grade', (
  SELECT id::text FROM public.official_academic_grades
  WHERE student_record_id='00000000-0000-4000-8000-000000001154'
    AND operation_id='00000000-0000-4000-8000-000000000004'
    AND grade_checkpoint_id='00000000-0000-4000-8000-00000000115a'
    AND is_current
), true);
DO $$ BEGIN
  IF nullif(current_setting('becomuna.test_report_grade',true),'') IS NULL THEN
    RAISE EXCEPTION 'canonical report card grade fixture missing';
  END IF;
END $$;
-- Create source-less records using the same owner-only fixture approach as
-- db01-credential-integrity-scenario.sql. No real issuance is authorized.
INSERT INTO public.credential_definitions(id,issuer_id,title)
VALUES ('cc000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000001','Synthetic private credential');
INSERT INTO public.credential_versions(id,definition_id,revision,requires_completion,requirements,state)
VALUES ('cc000000-0000-4000-8000-000000000002',
        'cc000000-0000-4000-8000-000000000001',1,true,'{}','published');
INSERT INTO public.credential_issuances(
  id,credential_version_id,person_id,issued_by,issued_at,snapshot,issuer_id,
  verification_code,expires_at,revoked_at,revoked_by,revocation_reason)
VALUES
  ('cc000000-0000-4000-8000-000000000003','cc000000-0000-4000-8000-000000000002',
   '00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000c',
   now()-interval '2 days','{}','00000000-0000-4000-8000-000000000001',
   'synthetic-credential-no-evidence',NULL,NULL,NULL,NULL),
  ('cc000000-0000-4000-8000-000000000004','cc000000-0000-4000-8000-000000000002',
   '00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000c',
   now()-interval '2 days','{}','00000000-0000-4000-8000-000000000001',
   'synthetic-credential-expired',now()-interval '1 day',NULL,NULL,NULL),
  ('cc000000-0000-4000-8000-000000000005','cc000000-0000-4000-8000-000000000002',
   '00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000c',
   now()-interval '2 days','{}','00000000-0000-4000-8000-000000000001',
   'synthetic-credential-revoked',NULL,now()-interval '1 day',
   '00000000-0000-4000-8000-00000000000c','Synthetic revocation');

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
DO $$ BEGIN
  IF NOT EXISTS(
    SELECT 1 FROM becomuna_auth.my_report_card_grades(
      '00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000000b',100,NULL)
    WHERE grade_id=current_setting('becomuna.test_report_grade')::uuid
      AND checkpoint_id='00000000-0000-4000-8000-00000000115a'
      AND result->>'grade' IS NOT NULL
  ) THEN RAISE EXCEPTION 'learner current official grade readback failed'; END IF;
  IF EXISTS(
    SELECT 1 FROM becomuna_auth.my_report_card_grades(
      '00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000000b',100,NULL)
    WHERE grade_id IS DISTINCT FROM current_setting('becomuna.test_report_grade')::uuid
      AND checkpoint_id='00000000-0000-4000-8000-00000000115a'
  ) THEN RAISE EXCEPTION 'superseded grade leaked'; END IF;
  IF EXISTS(
    SELECT 1 FROM becomuna_auth.my_report_card_grades(
      'cc000000-0000-4000-8000-000000000099','00000000-0000-4000-8000-00000000000b',100,NULL)
  ) THEN RAISE EXCEPTION 'wrong operation leaked grades'; END IF;
  IF EXISTS(
    SELECT 1 FROM becomuna_auth.my_report_card_grades(
      '00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000000b',100,
      'ffffffff-ffff-ffff-ffff-ffffffffffff')
  ) THEN RAISE EXCEPTION 'cursor boundary violated'; END IF;
  IF (SELECT count(*) FROM becomuna_auth.my_source_backed_credentials(
    '00000000-0000-4000-8000-000000000001',100,NULL)
    WHERE (issuance_id,status) IN (
      ('cc000000-0000-4000-8000-000000000003'::uuid,'source_invalid'),
      ('cc000000-0000-4000-8000-000000000004'::uuid,'expired'),
      ('cc000000-0000-4000-8000-000000000005'::uuid,'revoked')
    ))<>3 THEN RAISE EXCEPTION 'credential status readback failed'; END IF;
  IF EXISTS(SELECT 1 FROM becomuna_auth.my_source_backed_credentials(
    'cc000000-0000-4000-8000-000000000099',100,NULL))
  THEN RAISE EXCEPTION 'wrong issuer leaked credentials'; END IF;
END $$;

SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001300',true);
DO $$ BEGIN
  IF EXISTS(SELECT 1 FROM becomuna_auth.my_report_card_grades(
    '00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000000b',100,NULL))
  THEN RAISE EXCEPTION 'unrelated actor read official grades'; END IF;
  IF EXISTS(SELECT 1 FROM becomuna_auth.my_source_backed_credentials(
    '00000000-0000-4000-8000-000000000001',100,NULL)
    WHERE issuance_id IN ('cc000000-0000-4000-8000-000000000003',
                          'cc000000-0000-4000-8000-000000000004',
                          'cc000000-0000-4000-8000-000000000005'))
  THEN RAISE EXCEPTION 'unrelated actor read credential history'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
