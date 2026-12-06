-- Run only against the synthetic becomuna_test_core fixture database,
-- after canonical migration 0058 (admission application readback).
-- Do not run on primary or a shared integration database.
BEGIN;
DO $guard$
BEGIN
  IF current_database() <> 'becomuna_test_core' THEN
    RAISE EXCEPTION 'disposable synthetic test database required';
  END IF;
END
$guard$;

INSERT INTO public.applications(id,deployment_id,person_id,submitted_at,state) VALUES
('ad520000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-00000000000b',now()-interval '4 days','decided'),
('ad520000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-00000000000b',now()-interval '3 days','decided'),
('ad520000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-00000000000c',now(),'decided');

INSERT INTO public.admission_decisions(id,application_id,actor_id,decision,reason,decided_at) VALUES
('ad520000-0000-4000-8000-000000000011','ad520000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000d','admit','Synthetic initial decision',now()-interval '3 days'),
('ad520000-0000-4000-8000-000000000012','ad520000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000d','deny','Synthetic revised decision',now()-interval '1 day'),
('ad520000-0000-4000-8000-000000000013','ad520000-0000-4000-8000-000000000002','00000000-0000-4000-8000-00000000000d','admit','Synthetic offer',now()-interval '2 days');

INSERT INTO public.admission_offers(id,decision_id,expires_at,state) VALUES
('ad520000-0000-4000-8000-000000000021','ad520000-0000-4000-8000-000000000011',now()+interval '10 days','pending'),
('ad520000-0000-4000-8000-000000000022','ad520000-0000-4000-8000-000000000013',now()-interval '1 day','pending');

-- Guardian authority history is append-only: revoke the reserved fixture and
-- issue care-only successors inside this rollback test.
UPDATE public.guardian_authorities SET revoked_at=now()
WHERE id='00000000-0000-4000-8000-000000000040' AND revoked_at IS NULL;
INSERT INTO public.guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
VALUES('ad520000-0000-4000-8000-000000000041','00000000-0000-4000-8000-00000000000e','00000000-0000-4000-8000-00000000000b','{"kind":"care","conference":true}'::jsonb,'00000000-0000-4000-8000-00000000000c',now()-interval '1 day');

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
DO $self$
DECLARE
  dep constant uuid := '00000000-0000-4000-8000-000000000009';
  learner constant uuid := '00000000-0000-4000-8000-00000000000b';
  prior constant uuid := 'ad520000-0000-4000-8000-000000000000';
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.admission_application_readback(dep,learner,101,prior)) <> 2 THEN
    RAISE EXCEPTION 'self application readback mismatch';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM becomuna_auth.admission_application_readback(dep,learner,1,prior)
    WHERE application_id='ad520000-0000-4000-8000-000000000001'
      AND decision='deny' AND offer_id IS NULL
  ) THEN RAISE EXCEPTION 'superseded offer exposed'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM becomuna_auth.admission_application_readback(dep,learner,1,'ad520000-0000-4000-8000-000000000001')
    WHERE application_id='ad520000-0000-4000-8000-000000000002'
      AND decision='admit' AND offer_state='pending' AND offer_expires_at<=now()
  ) THEN RAISE EXCEPTION 'offer expiry or cursor mismatch'; END IF;
  IF EXISTS (
    SELECT 1 FROM becomuna_auth.admission_application_readback(dep,'00000000-0000-4000-8000-00000000000c',101,NULL)
  ) THEN RAISE EXCEPTION 'unrelated applicant exposed'; END IF;
  IF EXISTS (
    SELECT 1 FROM becomuna_auth.admission_application_readback('00000000-0000-4000-8000-000000001500',learner,101,NULL)
  ) THEN RAISE EXCEPTION 'unrelated deployment exposed'; END IF;
END
$self$;

SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000e',true);
DO $care$
BEGIN
  IF EXISTS (
    SELECT 1 FROM becomuna_auth.admission_application_readback('00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-00000000000b',101,NULL)
  ) THEN RAISE EXCEPTION 'care-only guardian exposed'; END IF;
END
$care$;

RESET ROLE;
UPDATE public.guardian_authorities SET revoked_at=now()
WHERE id='ad520000-0000-4000-8000-000000000041' AND revoked_at IS NULL;
INSERT INTO public.guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
VALUES('ad520000-0000-4000-8000-000000000042','00000000-0000-4000-8000-00000000000e','00000000-0000-4000-8000-00000000000b','{"kind":"care","conference":true,"enrollment":true}'::jsonb,'00000000-0000-4000-8000-00000000000c',now()-interval '1 day');

SET LOCAL ROLE becomuna_app;
DO $guardian$
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.admission_application_readback('00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-00000000000b',101,'ad520000-0000-4000-8000-000000000000')) <> 2 THEN
    RAISE EXCEPTION 'authorized guardian could not recover applications';
  END IF;
END
$guardian$;

RESET ROLE;
UPDATE public.guardian_authorities SET revoked_at=now()
WHERE id='ad520000-0000-4000-8000-000000000042';

SET LOCAL ROLE becomuna_app;
DO $revoked$
BEGIN
  IF EXISTS (
    SELECT 1 FROM becomuna_auth.admission_application_readback('00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-00000000000b',101,NULL)
  ) THEN RAISE EXCEPTION 'revoked authority exposed'; END IF;
  PERFORM set_config('becomuna.actor_person_id','',true);
  IF EXISTS (
    SELECT 1 FROM becomuna_auth.admission_application_readback('00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-00000000000b',101,NULL)
  ) THEN RAISE EXCEPTION 'anonymous authority exposed'; END IF;
END
$revoked$;

RESET ROLE;
DO $persisted$
BEGIN
  IF (SELECT count(*) FROM public.applications WHERE id::text LIKE 'ad520000-%') <> 3
    OR (SELECT count(*) FROM public.admission_decisions WHERE id::text LIKE 'ad520000-%') <> 3
    OR (SELECT count(*) FROM public.admission_offers WHERE id::text LIKE 'ad520000-%') <> 2
    OR has_function_privilege('public','becomuna_auth.admission_application_readback(uuid,uuid,integer,uuid)','EXECUTE')
    OR NOT has_function_privilege('becomuna_app','becomuna_auth.admission_application_readback(uuid,uuid,integer,uuid)','EXECUTE')
  THEN RAISE EXCEPTION 'independent persistence or privilege mismatch'; END IF;
END
$persisted$;
ROLLBACK;
