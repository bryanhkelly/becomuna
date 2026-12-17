-- Held or confirmed reservations of one space cannot overlap in time.
-- The reserve and reschedule commands already check this and lock the space.
-- The exclusion constraint makes it a database invariant for every writer.
-- Fresh schema declares the constraint; upgrades add it when it is absent,
-- and refuse to continue when an overlap is already stored.

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM public.resource_reservations a
    JOIN public.resource_reservations b
      ON b.space_id = a.space_id
     AND b.id > a.id
     AND b.state IN ('held', 'confirmed')
     AND tstzrange(b.starts_at, b.ends_at, '[)') && tstzrange(a.starts_at, a.ends_at, '[)')
    WHERE a.state IN ('held', 'confirmed')
  ) THEN
    RAISE EXCEPTION 'active room reservations already overlap' USING ERRCODE = '23P01';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.resource_reservations'::regclass
      AND conname = 'resource_reservations_space_no_overlap'
  ) THEN
    ALTER TABLE public.resource_reservations
      ADD CONSTRAINT resource_reservations_space_no_overlap
      EXCLUDE USING gist (
        space_id WITH =,
        tstzrange(starts_at, ends_at, '[)') WITH &&
      ) WHERE (state IN ('held', 'confirmed'));
  END IF;
END $$;
