-- Unallocated lineage candidate. No independent publication rights or runtime grants.
CREATE TABLE public.asset_derivatives (
 id uuid PRIMARY KEY,
 created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
 source_asset_id uuid NOT NULL REFERENCES public.assets(id),
 derivative_asset_id uuid NOT NULL UNIQUE REFERENCES public.assets(id),
 source_sha256 text NOT NULL CHECK(source_sha256 ~ '^[0-9a-f]{64}$'),
 derivative_sha256 text NOT NULL CHECK(derivative_sha256 ~ '^[0-9a-f]{64}$'),
 processor text NOT NULL CHECK(processor='ffmpeg-thumbnail-v1'),
 maximum_dimension integer NOT NULL CHECK(maximum_dimension BETWEEN 32 AND 1024),
 width integer NOT NULL CHECK(width>0 AND width<=maximum_dimension),
 height integer NOT NULL CHECK(height>0 AND height<=maximum_dimension),
 CHECK(source_asset_id<>derivative_asset_id),
 UNIQUE(source_asset_id,source_sha256,processor,maximum_dimension)
);

ALTER TABLE public.asset_derivatives ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.asset_derivatives FROM PUBLIC,becomuna_app,becomuna_api_runtime;

CREATE FUNCTION becomuna_auth.guard_asset_derivative() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 IF TG_OP<>'INSERT' THEN RAISE EXCEPTION 'derivative lineage is immutable' USING ERRCODE='23514'; END IF;
 IF NOT EXISTS (
   SELECT 1 FROM public.assets s JOIN public.assets d ON d.id=NEW.derivative_asset_id
   JOIN public.file_upload_intents su ON su.activated_asset_id=s.id
   JOIN public.file_upload_intents du ON du.activated_asset_id=d.id
   WHERE s.id=NEW.source_asset_id AND s.owner_id=d.owner_id
     AND su.organization_id=s.owner_id AND du.organization_id=d.owner_id
     AND su.operation_id=du.operation_id
     AND su.recipient_id IS NOT DISTINCT FROM du.recipient_id
     AND su.assignment_revision_id IS NOT DISTINCT FROM du.assignment_revision_id
     AND su.state='verified' AND du.state='verified'
     AND su.activated_at IS NOT NULL AND du.activated_at IS NOT NULL
     AND s.digest=NEW.source_sha256 AND su.sha256=NEW.source_sha256
     AND d.digest=NEW.derivative_sha256 AND du.sha256=NEW.derivative_sha256
     AND s.mime_type IN ('image/png','image/jpeg','image/webp') AND su.content_type=s.mime_type
     AND d.mime_type='image/png' AND du.content_type=d.mime_type
     AND nullif(btrim(su.scan_provider),'') IS NOT NULL AND nullif(btrim(su.scan_reference),'') IS NOT NULL
     AND nullif(btrim(du.scan_provider),'') IS NOT NULL AND nullif(btrim(du.scan_reference),'') IS NOT NULL
 ) THEN RAISE EXCEPTION 'derivative clearance or lineage unavailable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.guard_asset_derivative() FROM PUBLIC,becomuna_app;

CREATE TRIGGER asset_derivatives_guard BEFORE INSERT OR UPDATE OR DELETE ON public.asset_derivatives
 FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_asset_derivative();
