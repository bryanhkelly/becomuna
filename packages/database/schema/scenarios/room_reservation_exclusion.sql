-- Requires migration 0102-room-reservation-exclusion and the core.sql fixtures.
-- Kept out of older scenario files because the reporting upgrade rehearsal
-- replays them on a catalog migrated only through 0035.
-- Held or confirmed reservations of one space cannot overlap in time.
BEGIN;

INSERT INTO spaces (id, site_id, name, capacity, kind, status) VALUES
  ('f9700000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003', 'Exclusion room A', 20, 'classroom', 'active'),
  ('f9700000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000003', 'Exclusion room B', 20, 'classroom', 'active');

INSERT INTO calendar_events (id, calendar_id, title, kind, starts_at, ends_at, state) VALUES
  ('f9700000-0000-4000-8000-000000000011', '00000000-0000-4000-8000-000000000090', 'Morning', 'meeting', '2026-07-01 10:00:00+00', '2026-07-01 11:00:00+00', 'scheduled'),
  ('f9700000-0000-4000-8000-000000000012', '00000000-0000-4000-8000-000000000090', 'Overlap', 'meeting', '2026-07-01 10:30:00+00', '2026-07-01 11:30:00+00', 'scheduled'),
  ('f9700000-0000-4000-8000-000000000013', '00000000-0000-4000-8000-000000000090', 'Next', 'meeting', '2026-07-01 11:00:00+00', '2026-07-01 12:00:00+00', 'scheduled');

-- The first booking of room A.
INSERT INTO resource_reservations (id, event_id, space_id, starts_at, ends_at, state) VALUES
  ('f9700000-0000-4000-8000-000000000021', 'f9700000-0000-4000-8000-000000000011', 'f9700000-0000-4000-8000-000000000001', '2026-07-01 10:00:00+00', '2026-07-01 11:00:00+00', 'confirmed');

-- An overlapping confirmed or held booking of the same room is refused.
DO $$
DECLARE overlap_state text;
BEGIN
  FOREACH overlap_state IN ARRAY ARRAY['confirmed', 'held'] LOOP
    BEGIN
      INSERT INTO resource_reservations (id, event_id, space_id, starts_at, ends_at, state) VALUES
        ('f9700000-0000-4000-8000-000000000022', 'f9700000-0000-4000-8000-000000000012', 'f9700000-0000-4000-8000-000000000001', '2026-07-01 10:30:00+00', '2026-07-01 11:30:00+00', overlap_state);
      RAISE EXCEPTION 'an overlapping % reservation of one room was accepted', overlap_state;
    EXCEPTION
      WHEN exclusion_violation THEN
        NULL;
    END;
  END LOOP;
END $$;

-- Back-to-back bookings, another room, and inactive rows are allowed.
INSERT INTO resource_reservations (id, event_id, space_id, starts_at, ends_at, state) VALUES
  ('f9700000-0000-4000-8000-000000000023', 'f9700000-0000-4000-8000-000000000013', 'f9700000-0000-4000-8000-000000000001', '2026-07-01 11:00:00+00', '2026-07-01 12:00:00+00', 'confirmed'),
  ('f9700000-0000-4000-8000-000000000024', 'f9700000-0000-4000-8000-000000000012', 'f9700000-0000-4000-8000-000000000002', '2026-07-01 10:30:00+00', '2026-07-01 11:30:00+00', 'confirmed'),
  ('f9700000-0000-4000-8000-000000000025', 'f9700000-0000-4000-8000-000000000012', 'f9700000-0000-4000-8000-000000000001', '2026-07-01 10:30:00+00', '2026-07-01 11:30:00+00', 'cancelled'),
  ('f9700000-0000-4000-8000-000000000026', 'f9700000-0000-4000-8000-000000000012', 'f9700000-0000-4000-8000-000000000001', '2026-07-01 10:15:00+00', '2026-07-01 10:45:00+00', 'released');

-- Reactivating an inactive row into an occupied slot, or moving an active row
-- into one, is refused. Each refusal leaves the stored row unchanged.
DO $$
BEGIN
  BEGIN
    UPDATE resource_reservations SET state = 'confirmed'
    WHERE id = 'f9700000-0000-4000-8000-000000000025';
    RAISE EXCEPTION 'a cancelled reservation was reactivated into an occupied room';
  EXCEPTION
    WHEN exclusion_violation THEN
      NULL;
  END;
  BEGIN
    UPDATE resource_reservations
    SET starts_at = '2026-07-01 10:30:00+00', ends_at = '2026-07-01 11:30:00+00'
    WHERE id = 'f9700000-0000-4000-8000-000000000023';
    RAISE EXCEPTION 'a reservation was moved into an occupied room';
  EXCEPTION
    WHEN exclusion_violation THEN
      NULL;
  END;
  IF (SELECT state FROM resource_reservations WHERE id = 'f9700000-0000-4000-8000-000000000025') <> 'cancelled' THEN
    RAISE EXCEPTION 'refused reactivation changed the stored state';
  END IF;
  IF (SELECT starts_at FROM resource_reservations WHERE id = 'f9700000-0000-4000-8000-000000000023') <> '2026-07-01 11:00:00+00' THEN
    RAISE EXCEPTION 'refused move changed the stored interval';
  END IF;
END $$;

-- Releasing the first booking frees its slot for another active booking.
UPDATE resource_reservations SET state = 'released'
WHERE id = 'f9700000-0000-4000-8000-000000000021';
UPDATE resource_reservations SET state = 'confirmed'
WHERE id = 'f9700000-0000-4000-8000-000000000026';

ROLLBACK;
