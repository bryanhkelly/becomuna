-- Requires migration 0114-calendar-notifications and the core.sql fixtures.
-- Reschedules and cancellations notify the audience except the actor and
-- archive stale notices; reminders are issued once per recipient and start
-- time; email follows the Schedule preference. Guardian recipients use the
-- notification_guardians rule that the absence notice scenarios cover.
\set ON_ERROR_STOP on
BEGIN;

-- An appointment on Grace's personal calendar: Grace organizes, Ada is
-- invited, Nia declined. A class session of class ...10, where Ada is enrolled.
INSERT INTO calendars(id,operation_id,name,timezone,owner_person_id) VALUES
  ('fa100000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000004','Grace personal','UTC','00000000-0000-4000-8000-00000000000c');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES
  ('fa100000-0000-4000-8000-000000000002','fa100000-0000-4000-8000-000000000001','Check-in','meeting',now()+interval '2 hours',now()+interval '3 hours','scheduled'),
  ('fa100000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000000090','Session','instruction',now()+interval '4 hours',now()+interval '5 hours','scheduled'),
  ('fa100000-0000-4000-8000-000000000004','fa100000-0000-4000-8000-000000000001','Next month','meeting',now()+interval '30 days',now()+interval '30 days 1 hour','scheduled');
INSERT INTO calendar_participants(id,event_id,person_id,role,response_state,responded_at) VALUES
  ('fa100000-0000-4000-8000-000000000011','fa100000-0000-4000-8000-000000000002','00000000-0000-4000-8000-00000000000c','organizer','accepted',now()),
  ('fa100000-0000-4000-8000-000000000012','fa100000-0000-4000-8000-000000000002','00000000-0000-4000-8000-00000000000b','invitee','invited',NULL),
  ('fa100000-0000-4000-8000-000000000013','fa100000-0000-4000-8000-000000000002','00000000-0000-4000-8000-00000000000d','invitee','declined',now());
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES
  ('fa100000-0000-4000-8000-000000000021','00000000-0000-4000-8000-000000000010','online_live','fa100000-0000-4000-8000-000000000003','scheduled');
-- Ada wants Schedule email; Grace does not.
INSERT INTO communication_preferences(id,person_id,channel,purpose,state)
SELECT 'fa100000-0000-4000-8000-000000000031','00000000-0000-4000-8000-00000000000b','email','conference','opted_in'
WHERE NOT EXISTS (SELECT 1 FROM communication_preferences WHERE person_id='00000000-0000-4000-8000-00000000000b' AND channel='email' AND purpose='conference');
UPDATE communication_preferences SET state='opted_in'
WHERE person_id='00000000-0000-4000-8000-00000000000b' AND channel='email' AND purpose='conference';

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
  -- Ada opted in, so one Schedule email is queued for her notice.
  SELECT count(*) INTO n FROM notification_deliveries d JOIN notifications x ON x.id=d.notification_id
  WHERE x.person_id='00000000-0000-4000-8000-00000000000b' AND x.payload->>'eventId'='fa100000-0000-4000-8000-000000000002'
    AND d.state IN ('queued','suppressed');
  IF n<>1 THEN RAISE EXCEPTION 'expected one email decision for the opted-in invitee, got %', n; END IF;

  -- Reminders: Grace and Ada for the appointment, Ada for the class session.
  -- Nia declined, and next month's appointment is outside the window.
  n:=becomuna_auth.issue_calendar_reminders(1000);
  IF (SELECT count(*) FROM notifications WHERE kind='reminder' AND payload->>'source'='calendar_reminder'
      AND payload->>'eventId' IN ('fa100000-0000-4000-8000-000000000002','fa100000-0000-4000-8000-000000000003','fa100000-0000-4000-8000-000000000004')
      AND person_id IN ('00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000c','00000000-0000-4000-8000-00000000000d'))<>3 THEN
    RAISE EXCEPTION 'unexpected reminder recipients';
  END IF;
  SELECT x INTO STRICT p FROM pg_temp.notices('00000000-0000-4000-8000-00000000000b','fa100000-0000-4000-8000-000000000003') x;
  IF p->>'context'<>'class_session' OR p->>'classId'<>'00000000-0000-4000-8000-000000000010' THEN
    RAISE EXCEPTION 'unexpected class session reminder %', p;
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

  -- Moving the appointment again archives Ada's earlier notice and reminder,
  -- and the next pass reminds her of the new time.
  UPDATE calendar_events SET starts_at=starts_at+interval '1 hour',ends_at=ends_at+interval '1 hour'
  WHERE id='fa100000-0000-4000-8000-000000000002';
  SELECT count(*) INTO n FROM pg_temp.notices('00000000-0000-4000-8000-00000000000b','fa100000-0000-4000-8000-000000000002');
  IF n<>1 THEN RAISE EXCEPTION 'expected only the latest appointment notice open, got %', n; END IF;
  IF becomuna_auth.issue_calendar_reminders(1000)<>2 THEN
    RAISE EXCEPTION 'a moved appointment was not reminded at its new time';
  END IF;

  -- A title-only change notifies nobody.
  UPDATE calendar_events SET title='Renamed' WHERE id='fa100000-0000-4000-8000-000000000004';
  IF EXISTS (SELECT 1 FROM notifications WHERE payload->>'eventId'='fa100000-0000-4000-8000-000000000004') THEN
    RAISE EXCEPTION 'a title change produced a notice';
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
