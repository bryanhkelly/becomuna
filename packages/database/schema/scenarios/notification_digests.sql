-- Requires migration 0138-notification-digests and the core.sql fixtures.
-- With a digest schedule, a person's activity email waits for one summary at
-- the scheduled time; other classes are still sent alone. The summary keeps
-- only items still unread, is sent through the lease, attempt, outcome and
-- receipt contract, and a bounce refuses the address for later email.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO person_contacts(id,person_id,kind,value,verified_at) VALUES
  ('fe100000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000b','email','ada.digest@example.org',now());
DELETE FROM communication_preferences WHERE person_id='00000000-0000-4000-8000-00000000000b';
INSERT INTO communication_preferences(id,person_id,channel,purpose,state) VALUES
  ('fe100000-0000-4000-8000-000000000011','00000000-0000-4000-8000-00000000000b','email','learning','opted_in'),
  ('fe100000-0000-4000-8000-000000000012','00000000-0000-4000-8000-00000000000b','email','communications','opted_in');

CREATE FUNCTION pg_temp.notify(p_id uuid,p_kind text,p_payload jsonb)
RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO notifications(id,person_id,kind,payload,state)
  VALUES(p_id,'00000000-0000-4000-8000-00000000000b',p_kind,p_payload,'unread');
  SELECT md5('notification-email:'||p_id::text)::uuid
$$;

DO $$
DECLARE
  ada uuid:='00000000-0000-4000-8000-00000000000b';
  grace uuid:='00000000-0000-4000-8000-00000000000c';
  any_id text:='550e8400-e29b-41d4-a716-446655440000';
  grade uuid; message uuid; receipt uuid; later uuid;
  c record; b record; digest uuid; n integer; boundary timestamptz; ok boolean;
BEGIN
  -- Boundaries: the latest scheduled moment at or before the given time.
  IF becomuna_auth.notification_digest_boundary('daily','08:00',NULL,'UTC','2026-12-18 09:00+00')
       <>'2026-12-18 08:00+00'
     OR becomuna_auth.notification_digest_boundary('daily','08:00',NULL,'UTC','2026-12-18 07:59+00')
       <>'2026-12-17 08:00+00'
     -- 2026-12-18 is a Friday (ISO 5).
     OR becomuna_auth.notification_digest_boundary('weekly','08:00',1::smallint,'UTC','2026-12-18 09:00+00')
       <>'2026-12-14 08:00+00'
     OR becomuna_auth.notification_digest_boundary('weekly','08:00',5::smallint,'UTC','2026-12-18 07:00+00')
       <>'2026-12-11 08:00+00'
     OR becomuna_auth.notification_digest_boundary('daily','08:00',NULL,'America/Chicago','2026-12-18 15:00+00')
       <>'2026-12-18 14:00+00' THEN
    RAISE EXCEPTION 'unexpected digest boundary';
  END IF;

  -- Invalid schedules are refused.
  PERFORM set_config('becomuna.actor_person_id',ada::text,true);
  BEGIN
    PERFORM becomuna_auth.set_my_notification_digest('weekly','08:00',NULL,'UTC');
    RAISE EXCEPTION 'a weekly schedule without a weekday was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.set_my_notification_digest('daily','08:00',2::smallint,'UTC');
    RAISE EXCEPTION 'a daily schedule with a weekday was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.set_my_notification_digest('hourly','08:00',NULL,'UTC');
    RAISE EXCEPTION 'an unknown cadence was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.set_my_notification_digest('daily','08:00',NULL,'Mars/Olympus');
    RAISE EXCEPTION 'an unknown time zone was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;

  -- Ada asks for a daily summary an hour ago, in UTC.
  PERFORM becomuna_auth.set_my_notification_digest('daily',
    (now() AT TIME ZONE 'UTC' - interval '1 hour')::time,NULL,'UTC');
  SELECT count(*) INTO n FROM becomuna_auth.my_notification_digest() WHERE cadence='daily';
  IF n<>1 THEN RAISE EXCEPTION 'Ada cannot read her digest schedule'; END IF;
  PERFORM set_config('becomuna.actor_person_id',grace::text,true);
  SELECT count(*) INTO n FROM becomuna_auth.my_notification_digest();
  IF n<>0 THEN RAISE EXCEPTION 'another person read Ada''s digest schedule'; END IF;

  grade:=pg_temp.notify('fe100000-0000-4000-8000-000000000101','academic',
    jsonb_build_object('source','grade','event','released','evaluationId',any_id,'revisionId',any_id,'classId',any_id,'hasFeedback',false,'family',false));
  message:=pg_temp.notify('fe100000-0000-4000-8000-000000000102','message',
    jsonb_build_object('source','private_class_message','classId',any_id,'threadId',any_id,'messageId',any_id));
  receipt:=pg_temp.notify('fe100000-0000-4000-8000-000000000103','workflow',
    jsonb_build_object('event','purchase.fulfilled','orderId',any_id,'fulfillmentId',any_id));
  -- Past the activity wait and before the scheduled time.
  UPDATE notification_deliveries SET created_at=now()-interval '3 hours'
  WHERE id IN (grade,message,receipt);

  -- The receipt is still sent alone; activity email is held for the digest.
  n:=0;
  FOR c IN SELECT * FROM generate_series(1,30) LOOP
    SELECT * INTO b FROM becomuna_auth.claim_notification_delivery(gen_random_uuid(),'resend');
    EXIT WHEN b.delivery_id IS NULL;
    IF b.delivery_id IN (grade,message) THEN RAISE EXCEPTION 'activity email was claimed alone'; END IF;
    IF b.delivery_id=receipt THEN n:=1; END IF;
  END LOOP;
  IF n<>1 THEN RAISE EXCEPTION 'the receipt was held for the digest'; END IF;

  -- The schedule was saved after today's time, so no digest yet.
  IF becomuna_auth.assemble_notification_digests(100)<>0 THEN
    RAISE EXCEPTION 'a digest was assembled before the first scheduled time';
  END IF;
  -- As if it had been saved yesterday.
  UPDATE notification_digest_schedules SET updated_at=now()-interval '2 days' WHERE person_id=ada;
  -- Activity after the scheduled time waits for the next digest.
  later:=pg_temp.notify('fe100000-0000-4000-8000-000000000104','academic',
    jsonb_build_object('source','grade','event','feedback','evaluationId',any_id,'revisionId',any_id,'classId',any_id,'hasFeedback',true,'family',false));
  n:=becomuna_auth.assemble_notification_digests(100);
  IF n<>1 OR becomuna_auth.assemble_notification_digests(100)<>0 THEN
    RAISE EXCEPTION 'expected exactly one digest';
  END IF;
  SELECT g.id,g.period_ends_at INTO digest,boundary FROM notification_digests g WHERE g.person_id=ada;
  IF (SELECT count(*) FROM notification_digest_items WHERE digest_id=digest)<>2
     OR (SELECT count(*) FROM notification_deliveries WHERE id IN (grade,message) AND state='digested')<>2
     OR (SELECT state FROM notification_deliveries WHERE id=later)<>'queued'
     OR boundary>now() THEN
    RAISE EXCEPTION 'the digest did not take the held activity email';
  END IF;

  -- Ada reads the grade in the app; the digest keeps only the message.
  UPDATE notifications SET state='read' WHERE id='fe100000-0000-4000-8000-000000000101';
  SELECT * INTO c FROM becomuna_auth.claim_notification_digest(gen_random_uuid(),'resend');
  IF c.digest_id IS DISTINCT FROM digest THEN RAISE EXCEPTION 'the digest was not claimable'; END IF;
  IF EXISTS (SELECT 1 FROM becomuna_auth.claim_notification_digest(gen_random_uuid(),'resend')) THEN
    RAISE EXCEPTION 'a leased digest was claimed twice';
  END IF;
  SELECT * INTO b FROM becomuna_auth.begin_notification_digest(digest,c.claim_id,'resend');
  IF b.attempt_id IS NULL OR b.destination<>'ada.digest@example.org' OR b.cadence<>'daily'
     OR cardinality(b.titles)<>1 OR b.remaining<>0
     OR b.idempotency_key<>'notification-digest/'||digest::text
     OR (SELECT state FROM notification_digests WHERE id=digest)<>'unconfirmed' THEN
    RAISE EXCEPTION 'unexpected digest attempt: %',row_to_json(b);
  END IF;
  -- A retryable rejection requeues it with the same items.
  ok:=becomuna_auth.record_notification_digest_outcome(digest,c.claim_id,b.attempt_id,'resend','rejected',NULL,true);
  IF NOT ok OR (SELECT state FROM notification_digests WHERE id=digest)<>'queued' THEN
    RAISE EXCEPTION 'a retryable rejection did not requeue the digest';
  END IF;
  UPDATE domain_events SET payload=payload||jsonb_build_object('retryAfter',now()-interval '1 second')
  WHERE aggregate_type='notification_digest' AND aggregate_id=digest
    AND event_kind='notification.digest.outcome_recorded';
  UPDATE domain_events SET payload=payload||jsonb_build_object('expiresAt',now()-interval '1 second')
  WHERE aggregate_type='notification_digest' AND aggregate_id=digest
    AND event_kind='notification.digest.claimed';
  -- Reading the message now does not change a digest already attempted.
  UPDATE notifications SET state='read' WHERE id='fe100000-0000-4000-8000-000000000102';
  SELECT * INTO c FROM becomuna_auth.claim_notification_digest(gen_random_uuid(),'resend');
  SELECT * INTO b FROM becomuna_auth.begin_notification_digest(digest,c.claim_id,'resend');
  IF b.attempt_id IS NULL OR cardinality(b.titles)<>1 THEN
    RAISE EXCEPTION 'the retry changed the digest content';
  END IF;
  ok:=becomuna_auth.record_notification_digest_outcome(digest,c.claim_id,b.attempt_id,'resend','accepted','digest-ref-1',false);
  IF NOT ok OR (SELECT state FROM notification_digests WHERE id=digest)<>'accepted' THEN
    RAISE EXCEPTION 'the accepted outcome was not recorded';
  END IF;

  -- A bounce refuses the address for later notification email.
  ok:=becomuna_auth.record_notification_digest_receipt(digest,'resend','evt-digest-1','digest-ref-1',now(),'bounced');
  IF NOT ok OR (SELECT state FROM notification_digests WHERE id=digest)<>'bounced'
     OR becomuna_auth.notification_email_destination(ada) IS NOT NULL THEN
    RAISE EXCEPTION 'a digest bounce did not refuse the address';
  END IF;

  -- Clearing the schedule releases held activity email to single email.
  PERFORM set_config('becomuna.actor_person_id',ada::text,true);
  PERFORM becomuna_auth.clear_my_notification_digest();
  IF becomuna_auth.notification_delivery_held_for_digest(later) THEN
    RAISE EXCEPTION 'activity email stayed held after the schedule was cleared';
  END IF;

  IF has_table_privilege('becomuna_app','notification_digests','SELECT')
     OR has_table_privilege('becomuna_app','notification_digest_schedules','SELECT')
     OR has_function_privilege('becomuna_app','becomuna_auth.assemble_notification_digests(integer)','EXECUTE')
     OR has_function_privilege('becomuna_app','becomuna_auth.begin_notification_digest(uuid,uuid,text)','EXECUTE')
     OR NOT has_function_privilege('becomuna_communications_worker','becomuna_auth.claim_notification_digest(uuid,text)','EXECUTE')
     OR NOT has_function_privilege('becomuna_app','becomuna_auth.set_my_notification_digest(text,time,smallint,text)','EXECUTE')
     OR has_function_privilege('public','becomuna_auth.clear_my_notification_digest()','EXECUTE') THEN
    RAISE EXCEPTION 'unexpected digest privileges';
  END IF;
END $$;

ROLLBACK;
\echo 'notification digest scenarios passed (rolled back)'
