-- Disposable scenario for admission-application-lifecycle candidate.
-- Run only when 0078-admission-application-lifecycle is applied.

DO $$
DECLARE
  dep uuid := '00000000-0000-4000-8000-000000001500';
  learner uuid := '00000000-0000-4000-8000-00000000000b';
  registrar uuid := '00000000-0000-4000-8000-000000000009';
  draft uuid := 'ad560000-0000-4000-8000-000000000001';
  submitted uuid := 'ad560000-0000-4000-8000-000000000002';
BEGIN
  PERFORM set_config('becomuna_auth.actor', learner::text, true);
  IF NOT EXISTS (
    SELECT 1 FROM becomuna_auth.admission_application_detail(draft) WHERE application_state = 'draft'
  ) THEN
    RAISE EXCEPTION 'draft detail readback failed';
  END IF;
  PERFORM set_config('becomuna_auth.actor', registrar::text, true);
  IF NOT EXISTS (
    SELECT 1 FROM becomuna_auth.admission_application_detail(submitted)
  ) THEN
    RAISE EXCEPTION 'registrar detail readback failed';
  END IF;
END $$;