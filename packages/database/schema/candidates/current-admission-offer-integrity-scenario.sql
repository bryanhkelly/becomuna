-- Disposable synthetic core acceptance; rollback all fixture changes.
-- Run after installing current-admission-offer-integrity.sql.
BEGIN;
DO $guard$
BEGIN
  IF current_database() <> 'becomuna_test_core' THEN
    RAISE EXCEPTION 'disposable synthetic test database required';
  END IF;
END
$guard$;

UPDATE public.deployments SET ends_at=now()+interval '10 days'
WHERE id='00000000-0000-4000-8000-000000000009';
UPDATE public.classes SET ends_at=now()+interval '2 days', capacity=10
WHERE id='00000000-0000-4000-8000-000000000016';
UPDATE public.prices SET amount=0
WHERE offering_version_id=(SELECT offering_version_id FROM public.deployments
WHERE id='00000000-0000-4000-8000-000000000009');
-- Reactivate the reserved synthetic self session with a test-only digest.
UPDATE public.auth_sessions
SET expires_at=now()+interval '1 hour', token_digest=repeat('b',64)
WHERE id='00000000-0000-4000-8000-000000001702';

INSERT INTO public.applications(id,deployment_id,person_id,submitted_at,state) VALUES
('ad540000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-00000000000b',now()-interval '3 days','decided'),
('ad540000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-00000000000b',now()-interval '2 days','decided'),
('ad540000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000009','00000000-0000-4000-8000-00000000000b',now()-interval '2 days','decided');

INSERT INTO public.admission_decisions(id,application_id,actor_id,decision,reason,decided_at) VALUES
('ad540000-0000-4000-8000-000000000011','ad540000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000001800','admit','Synthetic initial decision',now()-interval '2 days'),
('ad540000-0000-4000-8000-000000000012','ad540000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000001800','deny','Synthetic revised decision',now()-interval '1 day'),
('ad540000-0000-4000-8000-000000000013','ad540000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000001800','admit','Synthetic current offer',now()-interval '1 day'),
('ad540000-0000-4000-8000-000000000014','ad540000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000001800','admit','Synthetic expired offer',now()-interval '1 day');

INSERT INTO public.admission_offers(id,decision_id,expires_at,state) VALUES
('ad540000-0000-4000-8000-000000000021','ad540000-0000-4000-8000-000000000011',now()+interval '10 days','pending'),
('ad540000-0000-4000-8000-000000000022','ad540000-0000-4000-8000-000000000013',now()+interval '10 days','pending'),
('ad540000-0000-4000-8000-000000000023','ad540000-0000-4000-8000-000000000014',now()-interval '1 day','pending');

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
DO $command$
DECLARE
  sess constant uuid := '00000000-0000-4000-8000-000000001702';
  learner constant uuid := '00000000-0000-4000-8000-00000000000b';
  cls constant uuid := '00000000-0000-4000-8000-000000000016';
  digest constant text := repeat('b',64);
  queue constant uuid := 'ad540000-0000-4000-8000-000000000031';
  reservation constant uuid := 'ad540000-0000-4000-8000-000000000041';
  stale_offer constant uuid := 'ad540000-0000-4000-8000-000000000021';
  current_offer constant uuid := 'ad540000-0000-4000-8000-000000000022';
  expired_offer constant uuid := 'ad540000-0000-4000-8000-000000000023';
  msg text;
  rejected boolean := false;
BEGIN
  BEGIN
    PERFORM becomuna_auth.hold_seat(sess,digest,learner,cls,queue,reservation,
      now()+interval '20 minutes','noncredit',stale_offer,NULL);
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;
    IF msg <> 'admission offer is not current' THEN RAISE; END IF;
    rejected:=true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'superseded pending offer accepted'; END IF;
  rejected:=false;
  BEGIN
    PERFORM becomuna_auth.join_waitlist(sess,digest,learner,cls,
      'ad540000-0000-4000-8000-000000000032','noncredit',stale_offer,NULL);
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;
    IF msg <> 'admission offer is not current' THEN RAISE; END IF;
    rejected:=true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'superseded offer joined waitlist'; END IF;
  rejected:=false;
  BEGIN
    PERFORM becomuna_auth.enroll_class(sess,digest,learner,cls,
      'ad540000-0000-4000-8000-000000000051',
      'ad540000-0000-4000-8000-000000000061','noncredit',stale_offer,NULL);
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;
    IF msg <> 'admission offer is not current' THEN RAISE; END IF;
    rejected:=true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'superseded offer enrolled directly'; END IF;
  rejected:=false;
  BEGIN
    PERFORM becomuna_auth.hold_seat(sess,digest,learner,cls,queue,reservation,
      now()+interval '20 minutes','noncredit',expired_offer,NULL);
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;
    IF msg <> 'admission offer is expired' THEN RAISE; END IF;
    rejected:=true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'expired pending offer accepted'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM becomuna_auth.hold_seat(sess,digest,learner,cls,queue,reservation,
      now()+interval '20 minutes','noncredit',current_offer,NULL)
    WHERE reservation_id=reservation AND state='held'
  ) THEN RAISE EXCEPTION 'current offer failed to reserve a seat'; END IF;
  IF NOT EXISTS (
    SELECT 1 FROM becomuna_auth.hold_seat(sess,digest,learner,cls,queue,reservation,
      now()+interval '20 minutes','noncredit',current_offer,NULL)
    WHERE reservation_id=reservation AND state='held'
  ) THEN RAISE EXCEPTION 'current offer hold replay failed'; END IF;
END
$command$;

RESET ROLE;
-- A registrar decision after the hold must be respected at claim time.
INSERT INTO public.admission_decisions(id,application_id,actor_id,decision,reason,decided_at)
VALUES ('ad540000-0000-4000-8000-000000000015',
  'ad540000-0000-4000-8000-000000000002',
  '00000000-0000-4000-8000-000000001800','deny','Synthetic denial after hold',now());

SET LOCAL ROLE becomuna_app;
DO $claim$
DECLARE
  rejected boolean:=false;
  msg text;
BEGIN
  BEGIN
    PERFORM becomuna_auth.claim_reserved_seat(
      '00000000-0000-4000-8000-000000001702',repeat('b',64),
      'ad540000-0000-4000-8000-000000000041',
      '00000000-0000-4000-8000-00000000000b',
      'ad540000-0000-4000-8000-000000000051',
      'ad540000-0000-4000-8000-000000000061',
      'noncredit','ad540000-0000-4000-8000-000000000022',NULL);
  EXCEPTION WHEN check_violation THEN
    GET STACKED DIAGNOSTICS msg=MESSAGE_TEXT;
    IF msg <> 'admission offer is not current' THEN RAISE; END IF;
    rejected:=true;
  END;
  IF NOT rejected THEN RAISE EXCEPTION 'superseded held offer claimed'; END IF;
END
$claim$;

RESET ROLE;
DO $persisted$
BEGIN
  IF (SELECT count(*) FROM public.seat_reservations
      WHERE id='ad540000-0000-4000-8000-000000000041' AND state='held') <> 1
    OR (SELECT count(*) FROM public.waitlist_entries
      WHERE id='ad540000-0000-4000-8000-000000000031' AND state='offered') <> 1
    OR (SELECT count(*) FROM public.waitlist_entries
      WHERE id='ad540000-0000-4000-8000-000000000032') <> 0
    OR (SELECT count(*) FROM public.class_enrollments
      WHERE id='ad540000-0000-4000-8000-000000000061') <> 0
    OR (SELECT count(*) FROM public.admission_offers WHERE id::text LIKE 'ad540000-%' AND state='pending') <> 3
    OR has_function_privilege('becomuna_app','becomuna_auth.assert_class_enrollment_eligible(uuid,uuid,uuid,text,uuid,uuid,uuid,text)','EXECUTE')
  THEN RAISE EXCEPTION 'independent reservation or private-helper check failed'; END IF;
END
$persisted$;
ROLLBACK;
