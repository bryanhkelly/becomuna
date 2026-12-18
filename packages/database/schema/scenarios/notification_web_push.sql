-- Requires migration 0141-notification-web-push, the core.sql fixtures and
-- the command sessions from authorized_commands.sql and grade_release.sql.
-- A person registers a browser; needs-attention and update notifications are
-- pushed, receipts are not; a push choice turns a category off; the worker
-- leases, sends and records outcomes; a gone subscription is removed; a read
-- notification is not pushed; needs-attention email waits behind its push.
\set ON_ERROR_STOP on
BEGIN;

-- Ada's own command session for this scenario.
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
VALUES ('fe400000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000001700','synthetic-push',now()+interval '1 hour','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000001701',now()-interval '1 minute',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
VALUES ('fe400000-0000-4000-8000-000000000002','fe400000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000001700','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000001701','self','self',now()-interval '1 minute');
INSERT INTO person_contacts(id,person_id,kind,value,verified_at) VALUES
  ('fe400000-0000-4000-8000-000000000003','00000000-0000-4000-8000-00000000000b','email','ada.push@example.org',now());
DELETE FROM communication_preferences WHERE person_id='00000000-0000-4000-8000-00000000000b';
DELETE FROM notification_quiet_hours WHERE person_id='00000000-0000-4000-8000-00000000000b';
DELETE FROM notification_digest_schedules WHERE person_id='00000000-0000-4000-8000-00000000000b';

CREATE FUNCTION pg_temp.notify(p_id uuid,p_kind text,p_payload jsonb) RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO notifications(id,person_id,kind,payload,state)
  VALUES(p_id,'00000000-0000-4000-8000-00000000000b',p_kind,p_payload,'unread');
  SELECT id FROM notification_deliveries WHERE notification_id=p_id AND channel='push'
$$;

DO $$
DECLARE
  ada uuid:='00000000-0000-4000-8000-00000000000b';
  grace uuid:='00000000-0000-4000-8000-00000000000c';
  any_id text:='550e8400-e29b-41d4-a716-446655440000';
  p256 text:=repeat('B',87); auth text:=repeat('a',22);
  endpoint text:='https://push.example.test/send/ada-1';
  sub uuid; missing_push uuid; grade_push uuid; receipt_push uuid; c record; m record;
  v text; missing_email uuid; n integer;
BEGIN
  -- Registering this browser, replaying it, and refusing a bad endpoint.
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',ada::text,true);
  sub:=becomuna_auth.save_my_push_subscription('fe400000-0000-4000-8000-000000000001','synthetic-push',
    'fe400000-0000-4000-8000-000000000010',endpoint,p256,auth,'Test browser');
  IF becomuna_auth.save_my_push_subscription('fe400000-0000-4000-8000-000000000001','synthetic-push',
       'fe400000-0000-4000-8000-000000000011',endpoint,p256,auth,'Test browser')<>sub THEN
    RAISE EXCEPTION 'subscription replay created a second subscription';
  END IF;
  BEGIN
    PERFORM becomuna_auth.save_my_push_subscription('fe400000-0000-4000-8000-000000000001','synthetic-push',
      'fe400000-0000-4000-8000-000000000012','http://push.example.test/insecure',p256,auth,NULL);
    RAISE EXCEPTION 'insecure endpoint accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF (SELECT count(*) FROM becomuna_auth.my_push_subscriptions())<>1 THEN
    RAISE EXCEPTION 'unexpected subscriptions for the actor';
  END IF;
  PERFORM set_config('becomuna.actor_person_id',grace::text,true);
  IF EXISTS (SELECT 1 FROM becomuna_auth.my_push_subscriptions()) THEN
    RAISE EXCEPTION 'another person read the subscription';
  END IF;
  IF becomuna_auth.remove_my_push_subscription('00000000-0000-4000-8000-000000001900','synthetic-grading',endpoint) THEN
    RAISE EXCEPTION 'another person removed the subscription';
  END IF;
  BEGIN
    PERFORM * FROM becomuna_auth.claim_notification_push(gen_random_uuid());
    RAISE EXCEPTION 'application role claimed a push';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;

  -- Needs-attention and update notifications are pushed; receipts are not.
  missing_push:=pg_temp.notify('fe400000-0000-4000-8000-000000000101','academic',
    jsonb_build_object('source','grade','event','missing','evaluationId',any_id,'revisionId',any_id,'classId',any_id,'hasFeedback',false,'family',false));
  grade_push:=pg_temp.notify('fe400000-0000-4000-8000-000000000102','academic',
    jsonb_build_object('source','grade','event','released','evaluationId',any_id,'revisionId',any_id,'classId',any_id,'hasFeedback',false,'family',false));
  receipt_push:=pg_temp.notify('fe400000-0000-4000-8000-000000000103','workflow',
    jsonb_build_object('event','purchase.fulfilled','orderId',any_id,'fulfillmentId',any_id));
  IF missing_push IS NULL OR grade_push IS NULL OR receipt_push IS NOT NULL THEN
    RAISE EXCEPTION 'unexpected push deliveries (%, %, %)',missing_push,grade_push,receipt_push;
  END IF;

  -- Turning push off for learning stops update pushes but not needs-attention.
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',ada::text,true);
  PERFORM becomuna_auth.set_channel_choice('fe400000-0000-4000-8000-000000000001','synthetic-push',
    'fe400000-0000-4000-8000-000000000020','push','learning','opted_out');
  RESET ROLE;
  IF pg_temp.notify('fe400000-0000-4000-8000-000000000104','academic',
       jsonb_build_object('source','grade','event','feedback','evaluationId',any_id,'revisionId',any_id,'classId',any_id,'hasFeedback',true,'family',false)) IS NOT NULL
     OR pg_temp.notify('fe400000-0000-4000-8000-000000000105','academic',
       jsonb_build_object('source','grade','event','missing','evaluationId',gen_random_uuid(),'revisionId',any_id,'classId',any_id,'hasFeedback',false,'family',false)) IS NULL THEN
    RAISE EXCEPTION 'push choice did not apply to its category only';
  END IF;

  -- One transaction gives every row the same time; order them as created.
  UPDATE notification_deliveries SET created_at=now()-interval '3 minutes' WHERE id=missing_push;
  UPDATE notification_deliveries SET created_at=now()-interval '2 minutes' WHERE id=grade_push;

  -- The worker leases the oldest push, reads the message and records success.
  SET LOCAL ROLE becomuna_communications_worker;
  SELECT * INTO c FROM becomuna_auth.claim_notification_push('fe400000-0000-4000-8000-000000000201');
  IF c.delivery_id IS DISTINCT FROM missing_push THEN
    RAISE EXCEPTION 'unexpected first push %',c.delivery_id;
  END IF;
  SELECT * INTO m FROM becomuna_auth.notification_push_message(c.delivery_id,c.claim_id);
  IF m.title<>'Missing work' OR m.urgency<>'normal' OR m.message_class<>'action_required'
     OR jsonb_array_length(m.subscriptions)<>1 OR m.subscriptions->0->>'endpoint'<>endpoint THEN
    RAISE EXCEPTION 'unexpected push message %',row_to_json(m);
  END IF;
  v:=becomuna_auth.record_notification_push_outcome(c.delivery_id,c.claim_id,
    jsonb_build_array(jsonb_build_object('subscriptionId',sub,'outcome','accepted','status',201)));
  IF v<>'sent' OR becomuna_auth.record_notification_push_outcome(c.delivery_id,c.claim_id,
       jsonb_build_array(jsonb_build_object('subscriptionId',sub,'outcome','failed','status',500)))<>'sent' THEN
    RAISE EXCEPTION 'push outcome was not recorded once';
  END IF;
  BEGIN
    PERFORM becomuna_auth.notification_push_message(c.delivery_id,gen_random_uuid());
    RAISE EXCEPTION 'message read without the claim';
  EXCEPTION WHEN serialization_failure THEN NULL;
  END;
  RESET ROLE;
  IF (SELECT last_success_at FROM notification_push_subscriptions WHERE id=sub) IS NULL THEN
    RAISE EXCEPTION 'subscription success was not recorded';
  END IF;

  -- Escalation: the needs-attention email waits behind the push.
  SELECT id INTO missing_email FROM notification_deliveries
  WHERE notification_id='fe400000-0000-4000-8000-000000000101' AND channel='email';
  IF missing_email IS NULL THEN RAISE EXCEPTION 'needs-attention email was not queued'; END IF;
  FOR i IN 1..50 LOOP
    SELECT * INTO c FROM becomuna_auth.claim_notification_delivery(gen_random_uuid(),'resend');
    EXIT WHEN c.delivery_id IS NULL;
    IF c.delivery_id=missing_email THEN
      RAISE EXCEPTION 'needs-attention email was claimed before its push could be read';
    END IF;
  END LOOP;

  -- A read notification is not pushed.
  UPDATE notifications SET state='read' WHERE id='fe400000-0000-4000-8000-000000000102';
  SET LOCAL ROLE becomuna_communications_worker;
  SELECT * INTO c FROM becomuna_auth.claim_notification_push('fe400000-0000-4000-8000-000000000202');
  IF c.delivery_id IS DISTINCT FROM grade_push
     OR EXISTS (SELECT 1 FROM becomuna_auth.notification_push_message(c.delivery_id,c.claim_id)) THEN
    RAISE EXCEPTION 'read notification was pushed';
  END IF;

  -- A failure is retried later; a gone subscription is removed and the push fails.
  SELECT * INTO c FROM becomuna_auth.claim_notification_push('fe400000-0000-4000-8000-000000000203');
  IF c.delivery_id IS NULL THEN RAISE EXCEPTION 'second needs-attention push not claimable'; END IF;
  PERFORM 1 FROM becomuna_auth.notification_push_message(c.delivery_id,c.claim_id);
  IF becomuna_auth.record_notification_push_outcome(c.delivery_id,c.claim_id,
       jsonb_build_array(jsonb_build_object('subscriptionId',sub,'outcome','failed','status',503)))<>'queued'
     OR EXISTS (SELECT 1 FROM becomuna_auth.claim_notification_push('fe400000-0000-4000-8000-000000000204')) THEN
    RAISE EXCEPTION 'failed push was not held for retry';
  END IF;
  RESET ROLE;
  -- Make the retry due.
  UPDATE domain_events SET payload=payload||jsonb_build_object('retryAfter',now()-interval '1 second')
  WHERE aggregate_id=c.delivery_id AND event_kind='notification.push.outcome_recorded';
  SET LOCAL ROLE becomuna_communications_worker;
  SELECT * INTO c FROM becomuna_auth.claim_notification_push('fe400000-0000-4000-8000-000000000205');
  PERFORM 1 FROM becomuna_auth.notification_push_message(c.delivery_id,c.claim_id);
  IF becomuna_auth.record_notification_push_outcome(c.delivery_id,c.claim_id,
       jsonb_build_array(jsonb_build_object('subscriptionId',sub,'outcome','gone','status',410)))<>'failed' THEN
    RAISE EXCEPTION 'gone subscription did not fail the push';
  END IF;
  BEGIN
    PERFORM becomuna_auth.record_notification_push_outcome(c.delivery_id,c.claim_id,
      jsonb_build_array(jsonb_build_object('subscriptionId',sub,'outcome','lost')));
    RAISE EXCEPTION 'invalid push outcome accepted';
  EXCEPTION WHEN invalid_parameter_value THEN NULL;
  END;
  RESET ROLE;
  IF (SELECT revoked_at FROM notification_push_subscriptions WHERE id=sub) IS NULL THEN
    RAISE EXCEPTION 'gone subscription was not removed';
  END IF;
  -- With no browser left, nothing new is queued for push.
  IF pg_temp.notify('fe400000-0000-4000-8000-000000000106','academic',
       jsonb_build_object('source','grade','event','missing','evaluationId',gen_random_uuid(),'revisionId',any_id,'classId',any_id,'hasFeedback',false,'family',false)) IS NOT NULL THEN
    RAISE EXCEPTION 'push queued without a subscription';
  END IF;

  -- The application role cannot read subscriptions directly.
  SET LOCAL ROLE becomuna_app;
  BEGIN
    PERFORM 1 FROM notification_push_subscriptions;
    RAISE EXCEPTION 'application role read notification_push_subscriptions';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
  SELECT count(*) INTO n FROM domain_events WHERE event_kind='notification.push.closed'
    AND payload->>'reason'='read_in_app';
  IF n<>1 THEN RAISE EXCEPTION 'read push was not closed once (%)',n; END IF;
END $$;

ROLLBACK;
