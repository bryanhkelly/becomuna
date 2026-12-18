-- Requires migration 0139-notification-delivery-controls and the core.sql
-- fixtures. One-click unsubscribe turns off only the email choice that sent
-- an optional notification email; mandatory email has no token. A person's
-- delivery readback is refused to an actor who does not manage them.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO person_contacts(id,person_id,kind,value,verified_at) VALUES
  ('fe200000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000b','email','ada.controls@example.org',now());
DELETE FROM communication_preferences WHERE person_id='00000000-0000-4000-8000-00000000000b';
DELETE FROM notification_quiet_hours WHERE person_id='00000000-0000-4000-8000-00000000000b';
INSERT INTO communication_preferences(id,person_id,channel,purpose,state) VALUES
  ('fe200000-0000-4000-8000-000000000011','00000000-0000-4000-8000-00000000000b','email','learning','opted_in'),
  ('fe200000-0000-4000-8000-000000000012','00000000-0000-4000-8000-00000000000b','email','communications','opted_in');

CREATE FUNCTION pg_temp.notify(p_id uuid,p_kind text,p_payload jsonb)
RETURNS uuid LANGUAGE sql AS $$
  INSERT INTO notifications(id,person_id,kind,payload,state)
  VALUES(p_id,'00000000-0000-4000-8000-00000000000b',p_kind,p_payload,'unread');
  UPDATE notification_deliveries SET created_at=now()-interval '1 hour'
  WHERE notification_id=p_id AND channel='email';
  SELECT id FROM notification_deliveries WHERE notification_id=p_id AND channel='email'
$$;

-- Claims until the given delivery is leased, then starts its attempt.
CREATE FUNCTION pg_temp.attempt(p_delivery uuid) RETURNS uuid LANGUAGE plpgsql AS $$
DECLARE c record; b record;
BEGIN
  FOR i IN 1..30 LOOP
    SELECT * INTO c FROM becomuna_auth.claim_notification_delivery(gen_random_uuid(),'resend');
    EXIT WHEN c.delivery_id IS NULL;
    IF c.delivery_id=p_delivery THEN
      SELECT * INTO b FROM becomuna_auth.begin_notification_delivery(p_delivery,c.claim_id,'resend');
      RETURN b.attempt_id;
    END IF;
  END LOOP;
  RAISE EXCEPTION 'delivery % was not claimable',p_delivery;
END $$;

DO $$
DECLARE
  ada uuid:='00000000-0000-4000-8000-00000000000b';
  grace uuid:='00000000-0000-4000-8000-00000000000c';
  any_id text:='550e8400-e29b-41d4-a716-446655440000';
  grade uuid; missing uuid; receipt uuid; attempt uuid; token uuid; n integer;
BEGIN
  -- Transactional email has no unsubscribe token.
  receipt:=pg_temp.notify('fe200000-0000-4000-8000-000000000103','workflow',
    jsonb_build_object('event','purchase.fulfilled','orderId',any_id,'fulfillmentId',any_id));
  attempt:=pg_temp.attempt(receipt);
  IF attempt IS NULL OR becomuna_auth.notification_unsubscribe_token('notification_delivery',receipt,attempt) IS NOT NULL THEN
    RAISE EXCEPTION 'transactional email received an unsubscribe token';
  END IF;

  -- Activity email: the token turns off the learning category only.
  grade:=pg_temp.notify('fe200000-0000-4000-8000-000000000101','academic',
    jsonb_build_object('source','grade','event','released','evaluationId',any_id,'revisionId',any_id,'classId',any_id,'hasFeedback',false,'family',false));
  attempt:=pg_temp.attempt(grade);
  token:=becomuna_auth.notification_unsubscribe_token('notification_delivery',grade,attempt);
  IF token IS NULL OR token<>attempt
     OR becomuna_auth.notification_unsubscribe_token('notification_digest',grade,attempt) IS NOT NULL
     OR becomuna_auth.notification_unsubscribe_token('campaign_delivery',grade,attempt) IS NOT NULL THEN
    RAISE EXCEPTION 'unexpected activity unsubscribe token';
  END IF;
  SET LOCAL ROLE becomuna_app;
  IF (SELECT choice FROM becomuna_auth.unsubscribe_notification_email(token))<>'learning'
     OR (SELECT choice FROM becomuna_auth.unsubscribe_notification_email(token))<>'learning'
     OR EXISTS (SELECT 1 FROM becomuna_auth.unsubscribe_notification_email(gen_random_uuid()))
     OR EXISTS (SELECT 1 FROM becomuna_auth.unsubscribe_notification_email(NULL)) THEN
    RAISE EXCEPTION 'unexpected activity unsubscribe';
  END IF;
  RESET ROLE;
  IF (SELECT state FROM communication_preferences WHERE person_id=ada AND channel='email' AND purpose='learning')<>'opted_out'
     OR (SELECT state FROM communication_preferences WHERE person_id=ada AND channel='email' AND purpose='communications')<>'opted_in'
     OR (SELECT count(*) FROM domain_events WHERE event_kind='notification.email.unsubscribed' AND aggregate_id=grade)<>1 THEN
    RAISE EXCEPTION 'activity unsubscribe changed the wrong choice';
  END IF;

  -- Action-required email: the token turns off the alerts choice.
  missing:=pg_temp.notify('fe200000-0000-4000-8000-000000000102','academic',
    jsonb_build_object('source','grade','event','missing','evaluationId',any_id,'revisionId',any_id,'classId',any_id,'hasFeedback',false,'family',false));
  attempt:=pg_temp.attempt(missing);
  token:=becomuna_auth.notification_unsubscribe_token('notification_delivery',missing,attempt);
  IF (SELECT choice FROM becomuna_auth.unsubscribe_notification_email(token))<>'alerts'
     OR (SELECT state FROM communication_preferences WHERE person_id=ada AND channel='email' AND purpose='alerts')<>'opted_out' THEN
    RAISE EXCEPTION 'action-required unsubscribe did not turn off alerts';
  END IF;

  -- Email status: usable, then blocked after a suppression.
  IF becomuna_auth.notification_email_status(ada)<>'usable'
     OR becomuna_auth.notification_email_status('00000000-0000-4000-8000-0000000000ff')<>'none' THEN
    RAISE EXCEPTION 'unexpected email status';
  END IF;
  INSERT INTO contact_suppressions(id,organization_id,channel,address,reason,recorded_at)
  SELECT gen_random_uuid(),o.id,'email','ada.controls@example.org','bounced',now()
  FROM organizations o LIMIT 1;
  IF becomuna_auth.notification_email_status(ada)<>'blocked' THEN
    RAISE EXCEPTION 'a suppressed address was not reported blocked';
  END IF;

  -- Delivery readback is refused to an actor who does not manage Ada.
  PERFORM set_config('becomuna.actor_person_id',ada::text,true);
  BEGIN
    PERFORM * FROM becomuna_auth.organization_person_notification_deliveries(
      (SELECT o.id FROM organizations o LIMIT 1),ada);
    RAISE EXCEPTION 'a non-manager read delivery states';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  IF has_function_privilege('becomuna_app','becomuna_auth.notification_unsubscribe_token(text,uuid,uuid)','EXECUTE')
     OR NOT has_function_privilege('becomuna_communications_worker','becomuna_auth.notification_unsubscribe_token(text,uuid,uuid)','EXECUTE')
     OR NOT has_function_privilege('becomuna_app','becomuna_auth.unsubscribe_notification_email(uuid)','EXECUTE')
     OR has_function_privilege('becomuna_app','becomuna_auth.notification_email_status(uuid)','EXECUTE')
     OR NOT has_function_privilege('becomuna_app','becomuna_auth.record_missing_work(uuid,text,uuid,uuid,integer,text)','EXECUTE')
     OR has_function_privilege('public','becomuna_auth.staff_outstanding_work(uuid,integer,uuid)','EXECUTE') THEN
    RAISE EXCEPTION 'unexpected delivery control privileges';
  END IF;
END $$;

ROLLBACK;
\echo 'notification delivery control scenarios passed (rolled back)'
