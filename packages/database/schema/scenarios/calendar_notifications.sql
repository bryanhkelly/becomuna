-- Requires migrations 0114-calendar-notifications and
-- 0120-calendar-invitations-and-schedule-email, 0122-notification-channel-policy
-- and the core.sql fixtures.
-- Reschedules and cancellations notify the audience except the actor and
-- archive stale notices; reminders are issued once per recipient and start
-- time; calendar changes and reminders are action_required, so email follows
-- the "alerts" choice. Guardian recipients use the
-- notification_guardians rule that the absence notice scenarios cover.
\set ON_ERROR_STOP on
BEGIN;

-- An appointment on Grace's personal calendar: Grace organizes, Ada is
-- invited, Nia declined. A class session of class ...10, where Ada is enrolled.
INSERT INTO calendars(id,operation_id,name,timezone,owner_person_id) VALUES
  ('fa100000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004','Grace personal','UTC','00000000-0000-4000-8000-00000000000c');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
  ('fa100000-0000-4000-8000-000000000002','fa100000-0000-4000-8000-000000000001','Check-in','meeting',now()+interval '23 hours',now()+interval '24 hours','scheduled'),
  ('fa100000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000090','Session','instruction',now()+interval '30 minutes',now()+interval '90 minutes','scheduled'),
  ('fa100000-0000-4000-8000-000000000004','fa100000-0000-4000-8000-000000000001','Next month','meeting',now()+interval '30 days',now()+interval '30 days 1 hour','scheduled');
INSERT INTO calendar_participants(id,event_id,person_id,role,response_state,responded_at) VALUES
  ('fa100000-0000-4000-8000-000000000011','fa100000-0000-4000-8000-000000000002','00000000-0000-4000-8000-00000000000c','organizer','accepted',now()),
  ('fa100000-0000-4000-8000-000000000012','fa100000-0000-4000-8000-000000000002','00000000-0000-4000-8000-00000000000b','invitee','invited',NULL),
  ('fa100000-0000-4000-8000-000000000013','fa100000-0000-4000-8000-000000000002','00000000-0000-4000-8000-00000000000d','invitee','declined',now());
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES
  ('fa100000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000010','online_live','fa100000-0000-4000-8000-000000000003','scheduled');
-- Alerts email is on unless turned off: Ada has no saved choice, Nia
-- turned it off.
DELETE FROM communication_preferences
WHERE person_id IN ('00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000d')
  AND channel='email' AND purpose='alerts';
INSERT INTO communication_preferences(id,person_id,channel,purpose,state) VALUES
  ('fa100000-0000-4000-8000-000000000031','00000000-0000-4000-8000-00000000000d','email','alerts','opted_out');

CREATE FUNCTION pg_temp.notices(p_person uuid,p_event uuid,p_state text DEFAULT 'unread')
RETURNS SETOF jsonb LANGUAGE sql AS $$
  SELECT n.payload||jsonb_build_object('kind',n.kind) FROM notifications n
  WHERE n.person_id=p_person AND n.payload->>'eventId'=p_event::text AND n.state=p_state
$$;

DO $$
DECLARE n integer; p jsonb;
BEGIN
  -- Grace reschedules her appointment.
  PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',true);
  UPDATE calendar_events SET starts_at=starts_at+interval '30 minutes',ends_at=ends_at+interval '30 minutes'
  WHERE id='fa100000-0000-4000-8000-000000000002';
  SELECT count(*) INTO n FROM pg_temp.notices('00000000-0000-4000-8000-00000000000c','fa100000-0000-4000-8000-000000000002');
  IF n<>0 THEN RAISE EXCEPTION 'the organizer was notified of their own change'; END IF;
  SELECT count(*) INTO n FROM pg_temp.notices('00000000-0000-4000-8000-00000000000d','fa100000-0000-4000-8000-000000000002');
  IF n<>0 THEN RAISE EXCEPTION 'a declined invitee was notified'; END IF;
  SELECT x INTO STRICT p FROM pg_temp.notices('00000000-0000-4000-8000-00000000000b','fa100000-0000-4000-8000-000000000002') x;
  IF p->>'kind'<>'workflow' OR p->>'change'<>'rescheduled' OR p->>'context'<>'appointment'
     OR p ? 'title' OR (p->>'family')::boolean THEN
    RAISE EXCEPTION 'unexpected reschedule notice %', p;
  END IF;
  IF becomuna_auth.notification_email_title('workflow',p-'kind')<>'Appointment rescheduled' THEN
    RAISE EXCEPTION 'reschedule email title is wrong';
  END IF;
  -- Alerts email is on by default, so one email decision exists.
  SELECT count(*) INTO n FROM notification_deliveries d JOIN notifications x ON x.id=d.notification_id
  WHERE x.person_id='00000000-0000-4000-8000-00000000000b' AND x.payload->>'eventId'='fa100000-0000-4000-8000-000000000002'
    AND d.state IN ('queued','suppressed');
  IF n<>1 THEN RAISE EXCEPTION 'expected one email decision for the invitee by default, got %', n; END IF;
  IF becomuna_auth.notification_email_wanted('00000000-0000-4000-8000-00000000000d','workflow',p-'kind')
     OR NOT becomuna_auth.notification_email_wanted('00000000-0000-4000-8000-00000000000b','workflow',p-'kind')
     OR becomuna_auth.notification_email_opted_in('00000000-0000-4000-8000-00000000000b','learning') IS DISTINCT FROM
        EXISTS (SELECT 1 FROM communication_preferences WHERE person_id='00000000-0000-4000-8000-00000000000b'
          AND channel='email' AND purpose='learning' AND state='opted_in') THEN
    RAISE EXCEPTION 'alerts email default or opt-out is wrong';
  END IF;

  -- Reminders: the appointment 23.5 hours out gets its one-day reminder for
  -- Grace and Ada; the session 30 minutes out gets its one-hour reminder for
  -- Ada. Nia declined, and next month's appointment is outside the window.
  n:=becomuna_auth.issue_calendar_reminders(1000);
  IF (SELECT count(*) FROM notifications WHERE kind='reminder' AND payload->>'source'='calendar_reminder'
      AND payload->>'eventId' IN ('fa100000-0000-4000-8000-000000000002','fa100000-0000-4000-8000-000000000003','fa100000-0000-4000-8000-000000000004')
      AND person_id IN ('00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000c','00000000-0000-4000-8000-00000000000d'))<>3 THEN
    RAISE EXCEPTION 'unexpected reminder recipients';
  END IF;
  SELECT x INTO STRICT p FROM pg_temp.notices('00000000-0000-4000-8000-00000000000b','fa100000-0000-4000-8000-000000000003') x;
  IF p->>'context'<>'class_session' OR p->>'classId'<>'00000000-0000-4000-8000-000000000010'
     OR p->>'lead'<>'PT1H' THEN
    RAISE EXCEPTION 'unexpected class session reminder %', p;
  END IF;
  -- The one-hour reminder is in-app only; the one-day reminder can email.
  IF EXISTS (SELECT 1 FROM notification_deliveries d JOIN notifications x ON x.id=d.notification_id
      WHERE x.kind='reminder' AND x.payload->>'lead'='PT1H') THEN
    RAISE EXCEPTION 'a one-hour reminder queued email';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM notification_deliveries d JOIN notifications x ON x.id=d.notification_id
      WHERE x.person_id='00000000-0000-4000-8000-00000000000b' AND x.kind='reminder' AND x.payload->>'lead'='P1D') THEN
    RAISE EXCEPTION 'the one-day reminder did not queue email';
  END IF;
  IF becomuna_auth.issue_calendar_reminders(1000)<>0 THEN RAISE EXCEPTION 'a reminder replay issued again'; END IF;

  -- Cancelling the session notifies Ada and archives her reminder.
  PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',true);
  UPDATE calendar_events SET state='cancelled' WHERE id='fa100000-0000-4000-8000-000000000003';
  SELECT x INTO STRICT p FROM pg_temp.notices('00000000-0000-4000-8000-00000000000b','fa100000-0000-4000-8000-000000000003') x;
  IF p->>'change'<>'cancelled' OR p->>'context'<>'class_session' THEN
    RAISE EXCEPTION 'unexpected session cancellation notice %', p;
  END IF;
  SELECT count(*) INTO n FROM pg_temp.notices('00000000-0000-4000-8000-00000000000b','fa100000-0000-4000-8000-000000000003','archived');
  IF n<>1 THEN RAISE EXCEPTION 'the stale session reminder was not archived'; END IF;

  -- Moving the appointment within the one-day window archives Ada's earlier
  -- notice and reminder, and the next pass reminds her of the new time.
  UPDATE calendar_events SET starts_at=starts_at-interval '1 hour',ends_at=ends_at-interval '1 hour'
  WHERE id='fa100000-0000-4000-8000-000000000002';
  SELECT count(*) INTO n FROM pg_temp.notices('00000000-0000-4000-8000-00000000000b','fa100000-0000-4000-8000-000000000002');
  IF n<>1 THEN RAISE EXCEPTION 'expected only the latest appointment notice open, got %', n; END IF;
  IF becomuna_auth.issue_calendar_reminders(1000)<>2 THEN
    RAISE EXCEPTION 'a moved appointment was not reminded at its new time';
  END IF;

  -- A one-day reminder that was already past when the event was created is
  -- skipped: an appointment five hours out gets only its one-hour reminder.
  INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
    ('fa100000-0000-4000-8000-000000000005','fa100000-0000-4000-8000-000000000001','Soon','meeting',now()+interval '5 hours',now()+interval '6 hours','scheduled');
  INSERT INTO calendar_participants(id,event_id,person_id,role,response_state,responded_at) VALUES
    ('fa100000-0000-4000-8000-000000000014','fa100000-0000-4000-8000-000000000005','00000000-0000-4000-8000-00000000000c','organizer','accepted',now());
  IF becomuna_auth.issue_calendar_reminders(1000)<>0 THEN
    RAISE EXCEPTION 'a late one-day reminder was sent';
  END IF;

  -- Adult learners are notified alone: guardians only follow minors and
  -- learners without a recorded birth date.
  IF becomuna_auth.calendar_person_is_adult('00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000000004',now(),'UTC') IS DISTINCT FROM
     EXISTS (SELECT 1 FROM person_operation_profiles WHERE person_id='00000000-0000-4000-8000-00000000000b'
       AND operation_id='00000000-0000-4000-8000-000000000004' AND birth_date<=current_date-interval '18 years') THEN
    RAISE EXCEPTION 'adult rule disagrees with the operation profile';
  END IF;
  IF becomuna_auth.calendar_person_is_adult('00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000000004',now(),'Not/AZone') THEN
    RAISE EXCEPTION 'an unresolvable time zone counted as adult';
  END IF;

  -- A title-only change notifies nobody.
  UPDATE calendar_events SET title='Renamed' WHERE id='fa100000-0000-4000-8000-000000000004';
  IF EXISTS (SELECT 1 FROM notifications WHERE payload->>'eventId'='fa100000-0000-4000-8000-000000000004') THEN
    RAISE EXCEPTION 'a title change produced a notice';
  END IF;
END $$;

-- Organization event invitees: invited on publication, notified of changes,
-- reminded, and able to read and answer the event. Removing an invitee
-- archives their notices.
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
  ('fa100000-0000-4000-8000-000000000041','00000000-0000-4000-8000-000000000090','Open house','community_event',now()+interval '3 days',now()+interval '3 days 2 hours','scheduled');
INSERT INTO interest_events(id,event_id,title,purpose,visibility,publication_state) VALUES
  ('fa100000-0000-4000-8000-000000000042','fa100000-0000-4000-8000-000000000041','Open house','community','invited','draft');
INSERT INTO calendar_participants(id,event_id,person_id,role,response_state,responded_at) VALUES
  ('fa100000-0000-4000-8000-000000000043','fa100000-0000-4000-8000-000000000041','00000000-0000-4000-8000-00000000000b','invitee','invited',NULL);
DO $$
DECLARE n integer; p jsonb;
BEGIN
  PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000c',true);
  SELECT count(*) INTO n FROM pg_temp.notices('00000000-0000-4000-8000-00000000000b','fa100000-0000-4000-8000-000000000041');
  IF n<>0 THEN RAISE EXCEPTION 'a draft event invited someone'; END IF;
  UPDATE interest_events SET publication_state='published' WHERE id='fa100000-0000-4000-8000-000000000042';
  SELECT x INTO STRICT p FROM pg_temp.notices('00000000-0000-4000-8000-00000000000b','fa100000-0000-4000-8000-000000000041') x;
  IF p->>'change'<>'invited' OR p->>'context'<>'organization_event' THEN
    RAISE EXCEPTION 'unexpected invitation notice %', p;
  END IF;
  IF becomuna_auth.notification_email_title('workflow',p-'kind')<>'Event invitation' THEN
    RAISE EXCEPTION 'invitation email title is wrong';
  END IF;
  UPDATE calendar_events SET state='cancelled' WHERE id='fa100000-0000-4000-8000-000000000041';
  SELECT x INTO STRICT p FROM pg_temp.notices('00000000-0000-4000-8000-00000000000b','fa100000-0000-4000-8000-000000000041') x;
  IF p->>'change'<>'cancelled' THEN RAISE EXCEPTION 'the invitee was not told of the cancellation'; END IF;

  -- Ada reads the invited event like an appointment and sees only herself.
  UPDATE calendar_events SET state='scheduled' WHERE id='fa100000-0000-4000-8000-000000000041';
  PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
  SELECT x.participants INTO STRICT p FROM becomuna_auth.my_calendar_event('fa100000-0000-4000-8000-000000000041') x;
  IF jsonb_array_length(p)<>1 OR p->0->>'personId'<>'00000000-0000-4000-8000-00000000000b' THEN
    RAISE EXCEPTION 'an invitee read other participants: %', p;
  END IF;
  PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000d',true);
  IF EXISTS (SELECT 1 FROM becomuna_auth.my_calendar_event('fa100000-0000-4000-8000-000000000041')) THEN
    RAISE EXCEPTION 'a person who is not invited read the event';
  END IF;
END $$;

DO $$ BEGIN
  IF has_function_privilege('becomuna_app','becomuna_auth.issue_calendar_reminders(integer)','EXECUTE') THEN
    RAISE EXCEPTION 'the application role can issue reminders';
  END IF;
  IF NOT has_function_privilege('becomuna_communications_worker','becomuna_auth.issue_calendar_reminders(integer)','EXECUTE') THEN
    RAISE EXCEPTION 'the communications worker cannot issue reminders';
  END IF;
END $$;

ROLLBACK;
