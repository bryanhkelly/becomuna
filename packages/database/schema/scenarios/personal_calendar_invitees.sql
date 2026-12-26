-- Requires migration 0189-personal-calendar-invitees-and-future-starts and the
-- core.sql fixtures. New appointments and moved starts must be ahead, a passed
-- start stays correctable, and only the organizer adds or removes invitees.
-- Actor verification and the colleague rule are replaced inside this
-- rolled-back transaction; their own rules have separate scenarios.
\set ON_ERROR_STOP on
BEGIN;

CREATE OR REPLACE FUNCTION becomuna_auth.require_command_actor(p_session uuid,p_token_digest text)
RETURNS uuid LANGUAGE sql AS $$ SELECT becomuna_auth.actor() $$;
CREATE OR REPLACE FUNCTION becomuna_auth.calendar_colleague(p_person uuid)
RETURNS boolean LANGUAGE sql AS $$
  SELECT p_person IN ('00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000c') $$;

CREATE FUNCTION pg_temp.refused(p_sql text,p_message text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLERRM<>p_message THEN
      RAISE EXCEPTION 'expected "%", got "%"', p_message, SQLERRM;
    END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'expected refusal: %', p_message;
END $$;

DO $$
DECLARE
  grace constant uuid:='00000000-0000-4000-8000-00000000000c';
  ada constant uuid:='00000000-0000-4000-8000-00000000000b';
  nia constant uuid:='00000000-0000-4000-8000-00000000000d';
  appt constant uuid:='fb100000-0000-4000-8000-000000000001';
  starts constant timestamptz:=date_trunc('hour',now())+interval '2 days';
  invite constant text:='SELECT * FROM becomuna_auth.invite_my_calendar_event_person(NULL,NULL,%L,%L)';
  uninvite constant text:='SELECT * FROM becomuna_auth.remove_my_calendar_event_invitee(NULL,NULL,%L,%L)';
  move constant text:='SELECT * FROM becomuna_auth.change_my_calendar_event(NULL,NULL,%L,%L,%L,%L,%L,%L)';
  n integer;
BEGIN
  PERFORM set_config('becomuna.actor_person_id',grace::text,true);
  PERFORM pg_temp.refused(format(
    'SELECT * FROM becomuna_auth.create_my_calendar_event(NULL,NULL,NULL,%L,%L,%L,%L,%L,NULL)',
    appt,'Late',now()-interval '1 hour',now()+interval '1 hour','UTC'),
    'personal calendar start is in the past');
  PERFORM becomuna_auth.create_my_calendar_event(NULL,NULL,NULL,appt,'Planning',
    starts,starts+interval '1 hour','UTC',NULL);

  -- Inviting twice keeps one participant and one audit record.
  PERFORM becomuna_auth.invite_my_calendar_event_person(NULL,NULL,appt,ada);
  PERFORM becomuna_auth.invite_my_calendar_event_person(NULL,NULL,appt,ada);
  SELECT count(*) INTO n FROM calendar_participants
    WHERE event_id=appt AND person_id=ada AND role='invitee' AND response_state='invited';
  IF n<>1 THEN RAISE EXCEPTION 'expected one invitee, got %',n; END IF;
  SELECT count(*) INTO n FROM audit_events
    WHERE object_id=appt AND action='personal_calendar.invitee_added';
  IF n<>1 THEN RAISE EXCEPTION 'expected one invite audit, got %',n; END IF;

  PERFORM pg_temp.refused(format(invite,appt,nia),'personal calendar invitee not found');
  PERFORM pg_temp.refused(format(invite,appt,grace),'invalid personal calendar invitee');
  PERFORM pg_temp.refused(format(uninvite,appt,grace),'invalid personal calendar invitee');

  -- An invitee is not the organizer.
  PERFORM set_config('becomuna.actor_person_id',ada::text,true);
  PERFORM pg_temp.refused(format(invite,appt,grace),'personal calendar event not found');
  PERFORM pg_temp.refused(format(uninvite,appt,grace),'personal calendar event not found');
  PERFORM set_config('becomuna.actor_person_id',grace::text,true);

  -- Removing twice is the same as removing once; the organizer stays.
  PERFORM becomuna_auth.remove_my_calendar_event_invitee(NULL,NULL,appt,ada);
  PERFORM becomuna_auth.remove_my_calendar_event_invitee(NULL,NULL,appt,ada);
  SELECT count(*) INTO n FROM audit_events
    WHERE object_id=appt AND action='personal_calendar.invitee_removed';
  IF n<>1 THEN RAISE EXCEPTION 'expected one removal audit, got %',n; END IF;
  IF ARRAY(SELECT person_id FROM calendar_participants WHERE event_id=appt)<>ARRAY[grace] THEN
    RAISE EXCEPTION 'removal left the wrong participants';
  END IF;

  -- A start cannot move behind now, but a passed start can still be retitled.
  PERFORM pg_temp.refused(format(move,appt,starts,starts+interval '1 hour','Planning',
    now()-interval '1 hour',now()+interval '1 hour'),'personal calendar start is in the past');
  UPDATE calendar_events SET starts_at=now()-interval '1 hour',ends_at=now()+interval '1 hour' WHERE id=appt;
  PERFORM becomuna_auth.change_my_calendar_event(NULL,NULL,appt,
    now()-interval '1 hour',now()+interval '1 hour','Planning, corrected',
    now()-interval '1 hour',now()+interval '1 hour');
  IF (SELECT title FROM calendar_events WHERE id=appt)<>'Planning, corrected' THEN
    RAISE EXCEPTION 'a passed appointment could not be corrected';
  END IF;
  UPDATE calendar_events SET starts_at=now()-interval '2 hours',ends_at=now()-interval '1 hour' WHERE id=appt;
  PERFORM pg_temp.refused(format(invite,appt,ada),'personal calendar event is closed');
END $$;

ROLLBACK;
\echo 'personal calendar invitees and future starts passed (rolled back)'
