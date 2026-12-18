-- Requires migration 0126-notification-quiet-hours and the core.sql fixtures.
-- A person's quiet hours hold notification email until they end; clearing
-- them releases it. Only the person reads and changes their own setting.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO person_contacts(id,person_id,kind,value,verified_at) VALUES
  ('fd100000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000b','email','ada.quiet@example.org',now());

DO $$
DECLARE
  ada uuid:='00000000-0000-4000-8000-00000000000b';
  grace uuid:='00000000-0000-4000-8000-00000000000c';
  any_id text:='550e8400-e29b-41d4-a716-446655440000';
  delivery uuid:=md5('notification-email:fd100000-0000-4000-8000-000000000101')::uuid;
  c record; n integer; held boolean:=true;
BEGIN
  -- Invalid settings are refused.
  PERFORM set_config('becomuna.actor_person_id',ada::text,true);
  BEGIN
    PERFORM becomuna_auth.set_my_notification_quiet_hours('22:00','07:00','Mars/Olympus');
    RAISE EXCEPTION 'an unknown time zone was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.set_my_notification_quiet_hours('22:00','22:00','UTC');
    RAISE EXCEPTION 'an empty quiet period was accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;

  -- Ada's quiet hours cover now (in UTC, possibly across midnight).
  PERFORM becomuna_auth.set_my_notification_quiet_hours(
    (now() AT TIME ZONE 'UTC' - interval '1 hour')::time,
    (now() AT TIME ZONE 'UTC' + interval '1 hour')::time,'UTC');
  IF NOT becomuna_auth.in_quiet_hours(ada,now())
     OR becomuna_auth.in_quiet_hours(ada,now()+interval '3 hours')
     OR becomuna_auth.in_quiet_hours(grace,now()) THEN
    RAISE EXCEPTION 'unexpected quiet hours window';
  END IF;
  SELECT count(*) INTO n FROM becomuna_auth.my_notification_quiet_hours() WHERE time_zone='UTC';
  IF n<>1 THEN RAISE EXCEPTION 'Ada cannot read her quiet hours'; END IF;
  -- A second save replaces the first.
  PERFORM becomuna_auth.set_my_notification_quiet_hours(
    (now() AT TIME ZONE 'UTC' - interval '2 hours')::time,
    (now() AT TIME ZONE 'UTC' + interval '2 hours')::time,'UTC');
  IF (SELECT count(*) FROM notification_quiet_hours WHERE person_id=ada)<>1 THEN
    RAISE EXCEPTION 'quiet hours were not replaced';
  END IF;

  -- Grace sees none of Ada's setting.
  PERFORM set_config('becomuna.actor_person_id',grace::text,true);
  SELECT count(*) INTO n FROM becomuna_auth.my_notification_quiet_hours();
  IF n<>0 THEN RAISE EXCEPTION 'another person read Ada''s quiet hours'; END IF;

  -- A receipt for Ada is queued but held while her quiet hours last.
  INSERT INTO notifications(id,person_id,kind,payload,state)
  VALUES('fd100000-0000-4000-8000-000000000101',ada,'workflow',
    jsonb_build_object('event','purchase.fulfilled','orderId',any_id,'fulfillmentId',any_id),'unread');
  IF (SELECT state FROM notification_deliveries WHERE id=delivery)<>'queued' THEN
    RAISE EXCEPTION 'the receipt email was not queued';
  END IF;
  FOR n IN 1..20 LOOP
    SELECT * INTO c FROM becomuna_auth.claim_notification_delivery(gen_random_uuid(),'resend');
    EXIT WHEN c.delivery_id IS NULL;
    IF c.delivery_id=delivery THEN RAISE EXCEPTION 'email was claimed during quiet hours'; END IF;
  END LOOP;

  -- Clearing quiet hours releases it.
  PERFORM set_config('becomuna.actor_person_id',ada::text,true);
  PERFORM becomuna_auth.clear_my_notification_quiet_hours();
  FOR n IN 1..20 LOOP
    SELECT * INTO c FROM becomuna_auth.claim_notification_delivery(gen_random_uuid(),'resend');
    EXIT WHEN c.delivery_id IS NULL;
    IF c.delivery_id=delivery THEN held:=false; END IF;
  END LOOP;
  IF held THEN RAISE EXCEPTION 'email stayed held after quiet hours were cleared'; END IF;

  IF has_table_privilege('becomuna_app','notification_quiet_hours','SELECT')
     OR has_function_privilege('becomuna_app','becomuna_auth.in_quiet_hours(uuid,timestamptz)','EXECUTE')
     OR NOT has_function_privilege('becomuna_app','becomuna_auth.set_my_notification_quiet_hours(time,time,text)','EXECUTE')
     OR has_function_privilege('public','becomuna_auth.clear_my_notification_quiet_hours()','EXECUTE') THEN
    RAISE EXCEPTION 'unexpected quiet hours privileges';
  END IF;
END $$;

ROLLBACK;
\echo 'notification quiet hours scenarios passed (rolled back)'
