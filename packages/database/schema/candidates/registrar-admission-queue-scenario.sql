-- Run only on the isolated synthetic core fixture database (migration 0058 queue).
BEGIN;
DO $guard$
BEGIN
  IF current_database() <> 'becomuna_test_core' THEN
    RAISE EXCEPTION 'disposable synthetic test database required';
  END IF;
END
$guard$;

INSERT INTO public.applications(id,deployment_id,person_id,submitted_at,state) VALUES
('ad530000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-00000000000b',now()-interval '2 days','decided'),
('ad530000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-00000000000c',now(),'decided'),
('ad530000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-00000000000b',now(),'submitted');

INSERT INTO public.admission_decisions(id,application_id,actor_id,decision,reason,decided_at) VALUES
('ad530000-0000-4000-8000-000000000011','ad530000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000001800','admit','Synthetic initial decision',now()-interval '2 days'),
('ad530000-0000-4000-8000-000000000012','ad530000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000001800','deny','Synthetic revised decision',now()-interval '1 day'),
('ad530000-0000-4000-8000-000000000013','ad530000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000001800','admit','Synthetic offer',now()-interval '1 day');

INSERT INTO public.admission_offers(id,decision_id,expires_at,state) VALUES
('ad530000-0000-4000-8000-000000000021','ad530000-0000-4000-8000-000000000011',now()+interval '10 days','pending'),
('ad530000-0000-4000-8000-000000000022','ad530000-0000-4000-8000-000000000013',now()-interval '1 day','pending');

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000001800',true);
DO $registrar$
DECLARE
  op constant uuid := '00000000-0000-4000-8000-000000000004';
  dep constant uuid := '00000000-0000-4000-8000-000000000009';
  prior constant uuid := 'ad530000-0000-4000-8000-000000000000';
BEGIN
  IF (SELECT count(*) FROM becomuna_auth.registrar_admission_queue(op,NULL,101,prior)) <> 3 THEN
    RAISE EXCEPTION 'operation queue mismatch';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.registrar_admission_queue(op,dep,101,prior)) <> 2 THEN
    RAISE EXCEPTION 'deployment filter mismatch';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM becomuna_auth.registrar_admission_queue(op,dep,1,prior)
    WHERE application_id='ad530000-0000-4000-8000-000000000001'
      AND decision='deny' AND decision_reason='Synthetic revised decision'
      AND offer_id IS NULL
  ) THEN RAISE EXCEPTION 'latest decision or first page mismatch'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM becomuna_auth.registrar_admission_queue(op,dep,1,'ad530000-0000-4000-8000-000000000001')
    WHERE application_id='ad530000-0000-4000-8000-000000000002'
      AND decision='admit' AND offer_expires_at<=now()
  ) THEN RAISE EXCEPTION 'expired offer or cursor mismatch'; END IF;
  IF EXISTS (
    SELECT 1 FROM becomuna_auth.registrar_admission_queue('00000000-0000-4000-8000-000000009999',NULL,101,NULL)
  ) THEN RAISE EXCEPTION 'unrelated operation exposed'; END IF;
END
$registrar$;

DO $denied$
DECLARE
  actor_id text;
BEGIN
  FOREACH actor_id IN ARRAY ARRAY[
    '00000000-0000-4000-8000-00000000000b',
    '00000000-0000-4000-8000-00000000000c',
    '00000000-0000-4000-8000-00000000000e',
    ''
  ] LOOP
    PERFORM set_config('becomuna.actor_person_id',actor_id,true);
    IF EXISTS (
      SELECT 1 FROM becomuna_auth.registrar_admission_queue('00000000-0000-4000-8000-000000000004',NULL,101,NULL)
    ) THEN RAISE EXCEPTION 'unauthorized registrar queue access'; END IF;
  END LOOP;
END
$denied$;

RESET ROLE;
DO $persisted$
BEGIN
  IF (SELECT count(*) FROM public.applications WHERE id::text LIKE 'ad530000-%') <> 3
    OR (SELECT count(*) FROM public.admission_decisions WHERE id::text LIKE 'ad530000-%') <> 3
    OR (SELECT count(*) FROM public.admission_offers WHERE id::text LIKE 'ad530000-%') <> 2
    OR has_function_privilege('public','becomuna_auth.registrar_admission_queue(uuid,uuid,integer,uuid)','EXECUTE')
    OR NOT has_function_privilege('becomuna_app','becomuna_auth.registrar_admission_queue(uuid,uuid,integer,uuid)','EXECUTE')
  THEN RAISE EXCEPTION 'independent persistence or execute privilege mismatch'; END IF;
END
$persisted$;
ROLLBACK;
