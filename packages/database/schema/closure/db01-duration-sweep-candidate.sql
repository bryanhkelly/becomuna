-- Unallocated candidate; enrollment and actual session chronology require command compatibility review.
ALTER TABLE public.deployments ADD CONSTRAINT deployments_positive_duration CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at);
ALTER TABLE public.classes ADD CONSTRAINT classes_positive_duration CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at);
ALTER TABLE public.availability_windows ADD CONSTRAINT availability_windows_positive_duration CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at);
ALTER TABLE public.resource_reservations ADD CONSTRAINT resource_reservations_positive_duration CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at);
ALTER TABLE public.physical_presence ADD CONSTRAINT physical_presence_positive_duration CHECK (departed_at IS NULL OR arrived_at IS NULL OR departed_at > arrived_at);
