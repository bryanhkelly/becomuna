-- Requires migration 0095-calendar-event-child and the sessions.sql fixtures.
-- Kept out of sessions.sql because the reporting upgrade rehearsal replays
-- sessions.sql on a catalog migrated only through 0035.
-- A calendar event has one class session and one interest event.
DO $$
BEGIN
  BEGIN
    INSERT INTO class_sessions (id, class_id, delivery_mode, event_id, state)
    VALUES (
      '00000000-0000-4000-8000-0000000000d1',
      '00000000-0000-4000-8000-000000000010',
      'online_live',
      '00000000-0000-4000-8000-000000000091',
      'scheduled'
    );
    RAISE EXCEPTION 'a second class session on one calendar event was accepted';
  EXCEPTION
    WHEN unique_violation THEN
      NULL;
  END;
END $$;

INSERT INTO calendar_events (
  id, calendar_id, title, kind, starts_at, ends_at, state
) VALUES (
  '00000000-0000-4000-8000-0000000000d2',
  '00000000-0000-4000-8000-000000000090',
  'Open house', 'community_event',
  '2026-06-03 16:00:00+00', '2026-06-03 17:00:00+00', 'scheduled'
);
INSERT INTO interest_events (id, event_id, title) VALUES (
  '00000000-0000-4000-8000-0000000000d3',
  '00000000-0000-4000-8000-0000000000d2',
  'Open house'
);
DO $$
BEGIN
  BEGIN
    INSERT INTO interest_events (id, event_id, title) VALUES (
      '00000000-0000-4000-8000-0000000000d4',
      '00000000-0000-4000-8000-0000000000d2',
      'Open house again'
    );
    RAISE EXCEPTION 'a second interest event on one calendar event was accepted';
  EXCEPTION
    WHEN unique_violation THEN
      NULL;
  END;
END $$;
