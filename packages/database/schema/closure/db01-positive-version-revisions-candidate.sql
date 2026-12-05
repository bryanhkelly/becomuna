-- Unallocated candidate implementing canonical model revision >= 1 invariants.
ALTER TABLE public.deployment_blueprint_versions ADD CONSTRAINT deployment_blueprint_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.credential_versions ADD CONSTRAINT credential_versions_positive_revision CHECK (revision >= 1);
