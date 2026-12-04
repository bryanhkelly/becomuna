-- Disposable PostgreSQL 18 constraint probe. This deliberately uses a
-- transaction-local table cloned from the canonical catalog, not live rows.
-- LIKE INCLUDING ALL does not copy foreign keys; this is not FK/API acceptance.
BEGIN;

CREATE TEMP TABLE shared_geo_assignment_probe
  (LIKE public.site_geographic_assignments INCLUDING ALL)
  ON COMMIT DROP;

ALTER TABLE pg_temp.shared_geo_assignment_probe
  ADD CONSTRAINT site_geo_assignment_interval_order
    CHECK (valid_to IS NULL OR valid_to > valid_from),
  ADD CONSTRAINT site_geo_assignment_no_overlap
    EXCLUDE USING gist (
      site_id WITH =,
      area_id WITH =,
      tstzrange(valid_from, valid_to, '[)') WITH &&
    );

INSERT INTO pg_temp.shared_geo_assignment_probe
  (id, site_id, area_id, valid_from, valid_to) VALUES
  ('aa000000-0000-4000-8000-000000000001','aa000000-0000-4000-8000-000000000011','aa000000-0000-4000-8000-000000000021','2026-01-01Z','2026-02-01Z'),
  ('aa000000-0000-4000-8000-000000000002','aa000000-0000-4000-8000-000000000011','aa000000-0000-4000-8000-000000000021','2026-02-01Z',NULL),
  ('aa000000-0000-4000-8000-000000000003','aa000000-0000-4000-8000-000000000011','aa000000-0000-4000-8000-000000000022','2026-01-01Z',NULL),
  ('aa000000-0000-4000-8000-000000000004','aa000000-0000-4000-8000-000000000012','aa000000-0000-4000-8000-000000000021','2026-01-01Z',NULL);

DO $probe$ BEGIN
  BEGIN
    INSERT INTO pg_temp.shared_geo_assignment_probe
      (id,site_id,area_id,valid_from,valid_to)
    VALUES ('aa000000-0000-4000-8000-000000000005','aa000000-0000-4000-8000-000000000011','aa000000-0000-4000-8000-000000000021','2026-01-15Z','2026-02-15Z');
    RAISE EXCEPTION 'Overlap was accepted';
  EXCEPTION WHEN exclusion_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO pg_temp.shared_geo_assignment_probe
      (id,site_id,area_id,valid_from,valid_to)
    VALUES ('aa000000-0000-4000-8000-000000000006','aa000000-0000-4000-8000-000000000011','aa000000-0000-4000-8000-000000000023','2026-02-01Z','2026-02-01Z');
    RAISE EXCEPTION 'Empty interval was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  BEGIN
    INSERT INTO pg_temp.shared_geo_assignment_probe
      (id,site_id,area_id,valid_from,valid_to)
    VALUES ('aa000000-0000-4000-8000-000000000007','aa000000-0000-4000-8000-000000000011','aa000000-0000-4000-8000-000000000023','2026-03-01Z','2026-02-01Z');
    RAISE EXCEPTION 'Reversed interval was accepted';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  IF (SELECT count(*) FROM pg_temp.shared_geo_assignment_probe) <> 4 THEN
    RAISE EXCEPTION 'Invalid assignments persisted';
  END IF;
END $probe$;

COMMIT;
