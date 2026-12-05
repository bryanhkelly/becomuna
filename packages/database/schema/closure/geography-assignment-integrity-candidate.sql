-- Unallocated Phase 04 shared component candidate. Reconcile with PR #47.
-- Existing area identity and version FK remain authoritative.
-- Preflight any reversed/overlapping legacy intervals before applying.
-- Different areas may legitimately classify one site at the same time.
-- No backfill, no implicit boundary version, no new runtime grants.
ALTER TABLE public.site_geographic_assignments
  ADD CONSTRAINT site_geo_assignment_interval_order
    CHECK (valid_to IS NULL OR valid_to > valid_from),
  ADD CONSTRAINT site_geo_assignment_no_overlap
    EXCLUDE USING gist (
      site_id WITH =,
      area_id WITH =,
      tstzrange(valid_from, valid_to, '[)') WITH &&
    );
