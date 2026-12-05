-- DB-01 unallocated structural candidate. Integrate with canonical model/compiler.
-- Existing invalid intervals cause validation failure; no historical backfill.
ALTER TABLE public.accommodations ADD CONSTRAINT accommodations_positive_validity
 CHECK (valid_to IS NULL OR valid_to > valid_from);
