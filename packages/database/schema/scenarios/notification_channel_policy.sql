-- Requires migration 0122-notification-channel-policy and the core.sql
-- fixtures. Email follows the message class of the notification standard:
-- transactional is always emailed; action_required is emailed unless the
-- "alerts" choice is off; activity is emailed only with its category choice,
-- waits ten minutes, and is skipped once read in the app.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO person_contacts(id,person_id,kind,value,verified_at) VALUES
  ('fc100000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000b','email','ada@example.org',now()),
  ('fc100000-0000-4000-8000-000000000002','00000000-0000-4000-8000-00000000000c','email','grace@example.org',now());
DELETE FROM communication_preferences
WHERE person_id IN ('00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000c');
-- Ada turns on Messages email. Grace turns off alerts and turns on Learning
-- updates.
INSERT INTO communication_preferences(id,person_id,channel,purpose,state) VALUES
  ('fc100000-0000-4000-8000-000000000011','00000000-0000-4000-8000-00000000000b','email','communications','opted_in'),
  ('fc100000-0000-4000-8000-000000000012','00000000-0000-4000-8000-00000000000c','email','alerts','opted_out'),
  ('fc100000-0000-4000-8000-000000000013','00000000-0000-4000-8000-00000000000c','email','learning','opted_in');

CREATE FUNCTION pg_temp.notify(p_id uuid,p_person uuid,p_kind text,p_payload jsonb)
RETURNS void LANGUAGE sql AS $$
  INSERT INTO notifications(id,person_id,kind,payload,state) VALUES(p_id,p_person,p_kind,p_payload,'unread')
$$;
CREATE FUNCTION pg_temp.delivery(p_notification uuid) RETURNS text LANGUAGE sql AS $$
  SELECT d.state FROM notification_deliveries d WHERE d.notification_id=p_notification
$$;

DO $$
DECLARE
  ada uuid:='00000000-0000-4000-8000-00000000000b';
  grace uuid:='00000000-0000-4000-8000-00000000000c';
  any_id text:='550e8400-e29b-41d4-a716-446655440000';
  c record; r record; n integer; claimed uuid[]:='{}';
BEGIN
  -- Classes.
  IF becomuna_auth.notification_class('workflow',jsonb_build_object('event','purchase.fulfilled'))<>'transactional'
     OR becomuna_auth.notification_class('academic',jsonb_build_object('source','grade','event','missing'))<>'action_required'
     OR becomuna_auth.notification_class('academic',jsonb_build_object('source','grade','event','released'))<>'activity'
     OR becomuna_auth.notification_class('reminder',jsonb_build_object('source','conference_booking'))<>'transactional'
     OR becomuna_auth.notification_class('workflow',jsonb_build_object('event','unknown.event')) IS NOT NULL THEN
    RAISE EXCEPTION 'unexpected notification class';
  END IF;

  -- Transactional: emailed with no choice saved.
  PERFORM pg_temp.notify('fc100000-0000-4000-8000-000000000101',ada,'workflow',
    jsonb_build_object('event','purchase.fulfilled','orderId',any_id,'fulfillmentId',any_id));
  IF pg_temp.delivery('fc100000-0000-4000-8000-000000000101') IS DISTINCT FROM 'queued' THEN
    RAISE EXCEPTION 'a receipt was not emailed';
  END IF;
  -- Activity: Ada has no Learning choice, so a released grade is not emailed;
  -- her message is, because Messages email is on.
  PERFORM pg_temp.notify('fc100000-0000-4000-8000-000000000102',ada,'academic',
    jsonb_build_object('source','grade','event','released','evaluationId',any_id,'revisionId',any_id,'classId',any_id,'hasFeedback',false,'family',false));
  IF pg_temp.delivery('fc100000-0000-4000-8000-000000000102') IS NOT NULL THEN
    RAISE EXCEPTION 'activity email went out without a choice';
  END IF;
  PERFORM pg_temp.notify('fc100000-0000-4000-8000-000000000103',ada,'message',
    jsonb_build_object('source','private_class_message','classId',any_id,'threadId',any_id,'messageId',any_id));
  IF pg_temp.delivery('fc100000-0000-4000-8000-000000000103') IS DISTINCT FROM 'queued' THEN
    RAISE EXCEPTION 'an opted-in message email was not queued';
  END IF;
  -- Action required: on by default for Ada, off for Grace.
  PERFORM pg_temp.notify('fc100000-0000-4000-8000-000000000104',ada,'workflow',
    jsonb_build_object('event','attendance.absence.recorded','attendanceId',any_id,'attendanceDate','2026-12-17'));
  PERFORM pg_temp.notify('fc100000-0000-4000-8000-000000000105',grace,'workflow',
    jsonb_build_object('event','attendance.absence.recorded','attendanceId',any_id,'attendanceDate','2026-12-17'));
  IF pg_temp.delivery('fc100000-0000-4000-8000-000000000104') IS DISTINCT FROM 'queued'
     OR pg_temp.delivery('fc100000-0000-4000-8000-000000000105') IS NOT NULL THEN
    RAISE EXCEPTION 'alerts email did not follow the default and the opt-out';
  END IF;
  -- Grace's Learning updates choice is on, so her grade email is queued.
  PERFORM pg_temp.notify('fc100000-0000-4000-8000-000000000106',grace,'academic',
    jsonb_build_object('source','grade','event','released','evaluationId',any_id,'revisionId',any_id,'classId',any_id,'hasFeedback',false,'family',false));
  IF pg_temp.delivery('fc100000-0000-4000-8000-000000000106') IS DISTINCT FROM 'queued' THEN
    RAISE EXCEPTION 'an opted-in grade email was not queued';
  END IF;

  -- Claims: activity email waits ten minutes, so only the receipt and the
  -- absence notice are claimable now.
  FOR n IN 1..10 LOOP
    SELECT * INTO c FROM becomuna_auth.claim_notification_delivery(gen_random_uuid(),'resend');
    EXIT WHEN c.delivery_id IS NULL;
    claimed:=claimed||c.delivery_id;
    IF c.delivery_id=md5('notification-email:fc100000-0000-4000-8000-000000000101')::uuid THEN
      SELECT * INTO STRICT r FROM becomuna_auth.begin_notification_delivery(c.delivery_id,c.claim_id,'resend');
      IF r.message_class<>'transactional' OR r.category IS NOT NULL OR r.subject<>'Purchase complete' THEN
        RAISE EXCEPTION 'unexpected receipt attempt %', row_to_json(r);
      END IF;
    ELSIF c.delivery_id=md5('notification-email:fc100000-0000-4000-8000-000000000104')::uuid THEN
      -- Ada dismissed the absence notice before it was sent.
      UPDATE notifications SET state='archived' WHERE id='fc100000-0000-4000-8000-000000000104';
      PERFORM 1 FROM becomuna_auth.begin_notification_delivery(c.delivery_id,c.claim_id,'resend');
      IF FOUND OR pg_temp.delivery('fc100000-0000-4000-8000-000000000104')<>'suppressed' THEN
        RAISE EXCEPTION 'a dismissed alert was emailed';
      END IF;
    END IF;
  END LOOP;
  IF md5('notification-email:fc100000-0000-4000-8000-000000000103')::uuid=ANY(claimed)
     OR md5('notification-email:fc100000-0000-4000-8000-000000000106')::uuid=ANY(claimed) THEN
    RAISE EXCEPTION 'activity email was claimed inside its wait';
  END IF;

  -- After the wait: Ada read her message in the app, so it is skipped; Grace
  -- did not read her grade, so it is sent with its preference named.
  UPDATE notification_deliveries SET created_at=now()-interval '11 minutes'
  WHERE notification_id IN ('fc100000-0000-4000-8000-000000000103','fc100000-0000-4000-8000-000000000106');
  UPDATE notifications SET state='read' WHERE id='fc100000-0000-4000-8000-000000000103';
  FOR n IN 1..10 LOOP
    SELECT * INTO c FROM becomuna_auth.claim_notification_delivery(gen_random_uuid(),'resend');
    EXIT WHEN c.delivery_id IS NULL;
    SELECT * INTO r FROM becomuna_auth.begin_notification_delivery(c.delivery_id,c.claim_id,'resend');
    IF c.delivery_id=md5('notification-email:fc100000-0000-4000-8000-000000000106')::uuid
       AND (r.message_class IS DISTINCT FROM 'activity' OR r.category IS DISTINCT FROM 'Learning updates') THEN
      RAISE EXCEPTION 'unexpected grade attempt %', row_to_json(r);
    END IF;
  END LOOP;
  IF pg_temp.delivery('fc100000-0000-4000-8000-000000000103')<>'suppressed' OR NOT EXISTS (
    SELECT 1 FROM domain_events e
    WHERE e.aggregate_id=md5('notification-email:fc100000-0000-4000-8000-000000000103')::uuid
      AND e.event_kind='notification.delivery.invalidated' AND e.payload->>'reason'='read_in_app') THEN
    RAISE EXCEPTION 'an activity email read in the app was not skipped';
  END IF;
  IF pg_temp.delivery('fc100000-0000-4000-8000-000000000106')<>'unconfirmed' THEN
    RAISE EXCEPTION 'the unread grade email was not sent';
  END IF;

  -- Only the worker begins deliveries; the application role cannot read the
  -- class function or the email decision.
  IF has_function_privilege('becomuna_app','becomuna_auth.begin_notification_delivery(uuid,uuid,text)','EXECUTE')
     OR NOT has_function_privilege('becomuna_communications_worker','becomuna_auth.begin_notification_delivery(uuid,uuid,text)','EXECUTE')
     OR has_function_privilege('becomuna_app','becomuna_auth.notification_email_wanted(uuid,text,jsonb)','EXECUTE') THEN
    RAISE EXCEPTION 'unexpected delivery function privileges';
  END IF;
END $$;

ROLLBACK;
\echo 'notification channel policy scenarios passed (rolled back)'
