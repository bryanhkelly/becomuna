-- Shared foundations: structural integrity, private thumbnail lineage, scoped indexed search.
-- Consent command reconciliation is owned by the separate operational closure.
-- No provider, HTTP route, worker or publication activation.
DO $geo$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.site_geographic_assignments'::regclass AND conname='site_geo_assignment_interval_order') THEN
    ALTER TABLE public.site_geographic_assignments ADD CONSTRAINT "site_geo_assignment_interval_order" CHECK (valid_to IS NULL OR valid_to > valid_from);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.site_geographic_assignments'::regclass AND conname='site_geo_assignment_no_overlap') THEN
    ALTER TABLE public.site_geographic_assignments ADD CONSTRAINT "site_geo_assignment_no_overlap" EXCLUDE USING gist ("site_id" WITH =, "area_id" WITH =, tstzrange(valid_from, valid_to, '[)') WITH &&);
  END IF;
END $geo$;

CREATE TABLE IF NOT EXISTS "asset_derivatives" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
  "source_asset_id" uuid NOT NULL,
  "derivative_asset_id" uuid NOT NULL,
  "source_sha256" text NOT NULL,
  "derivative_sha256" text NOT NULL,
  "processor" text NOT NULL,
  "maximum_dimension" integer NOT NULL,
  "width" integer NOT NULL,
  "height" integer NOT NULL,
  CONSTRAINT "asset_derivatives_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "asset_derivatives_derivative_asset_id_key" UNIQUE ("derivative_asset_id"),
  CONSTRAINT "asset_derivatives_source_asset_id_source_sha256_proc_cdfe33d1f8" UNIQUE ("source_asset_id", "source_sha256", "processor", "maximum_dimension"),
  CONSTRAINT "asset_derivatives_source_digest_check" CHECK (source_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "asset_derivatives_derivative_digest_check" CHECK (derivative_sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT "asset_derivatives_processor_check" CHECK (processor='ffmpeg-thumbnail-v1'),
  CONSTRAINT "asset_derivatives_dimension_check" CHECK (maximum_dimension BETWEEN 32 AND 1024),
  CONSTRAINT "asset_derivatives_width_check" CHECK (width>0 AND width<=maximum_dimension),
  CONSTRAINT "asset_derivatives_height_check" CHECK (height>0 AND height<=maximum_dimension),
  CONSTRAINT "asset_derivatives_distinct_assets_check" CHECK (source_asset_id<>derivative_asset_id),
  CONSTRAINT "asset_derivatives_source_asset_id_fkey" FOREIGN KEY ("source_asset_id") REFERENCES "assets" ("id"),
  CONSTRAINT "asset_derivatives_derivative_asset_id_fkey" FOREIGN KEY ("derivative_asset_id") REFERENCES "assets" ("id")
);
COMMENT ON TABLE "asset_derivatives" IS 'Immutable private thumbnail derivative lineage tied to scan-cleared canonical assets';

ALTER TABLE public.asset_derivatives ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.asset_derivatives FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON public.asset_derivatives FROM becomuna_api_runtime;
  END IF;
END $runtime$;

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
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON FUNCTION becomuna_auth.guard_asset_derivative() FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE TRIGGER asset_derivatives_guard BEFORE INSERT OR UPDATE OR DELETE ON public.asset_derivatives
 FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_asset_derivative();

CREATE INDEX shared_search_operation_name_idx ON public.operations USING gin (to_tsvector('simple'::regconfig,name));

CREATE INDEX shared_search_site_name_idx ON public.sites USING gin (to_tsvector('simple'::regconfig,name));

CREATE INDEX shared_search_tag_label_idx ON public.tags USING gin (to_tsvector('simple'::regconfig,label));

CREATE INDEX shared_search_person_name_idx ON public.persons USING gin
 (to_tsvector('simple'::regconfig, given_name || ' ' || family_name || ' ' || coalesce(preferred_name,'')));

CREATE INDEX shared_search_program_title_idx ON public.programs USING gin (to_tsvector('simple'::regconfig,title));

CREATE INDEX shared_search_class_title_idx ON public.classes USING gin (to_tsvector('simple'::regconfig,title));

CREATE OR REPLACE FUNCTION becomuna_auth.search_directory_page(
 p_session uuid, p_digest text, p_organization uuid, p_query text,
 p_limit integer DEFAULT 50, p_after_rank integer DEFAULT NULL,
 p_after_kind text DEFAULT NULL, p_after_id uuid DEFAULT NULL
) RETURNS TABLE(kind text,id uuid,title text,relevance integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE q tsquery; v_query text; v_actor uuid;
BEGIN
 v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_directory(p_organization);
 v_query:=btrim(p_query);
 IF v_query IS NULL OR length(v_query) NOT BETWEEN 2 AND 80
    OR v_query ~ '[[:cntrl:]]' OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 101
    OR num_nonnulls(p_after_rank,p_after_kind,p_after_id) NOT IN (0,3)
    OR p_after_rank<0 OR p_after_kind NOT IN ('operation','site','tag','person','program','class') THEN
   RAISE EXCEPTION 'invalid directory search page' USING ERRCODE='22023';
 END IF;
 q:=plainto_tsquery('simple'::regconfig,v_query);
 IF numnode(q)=0 THEN RETURN; END IF;
 RETURN QUERY
 WITH visible AS (
   SELECT 'operation'::text AS resource_kind,o.id AS resource_id,o.name AS resource_title,
     ts_rank(to_tsvector('simple'::regconfig,o.name),q) AS rank
   FROM public.operations o
   JOIN public.entity_refs r ON r.operation_id=o.id AND r.kind='operation'
   WHERE o.operator_id=p_organization AND to_tsvector('simple'::regconfig,o.name) @@ q
     AND becomuna_auth.actor_reads_scope(r.id)
   UNION ALL
   SELECT 'site',s.id,s.name,ts_rank(to_tsvector('simple'::regconfig,s.name),q)
   FROM public.sites s
   JOIN public.entity_refs r ON r.site_id=s.id AND r.kind='site'
   WHERE s.owner_id=p_organization AND to_tsvector('simple'::regconfig,s.name) @@ q
     AND becomuna_auth.actor_reads_scope(r.id)
   UNION ALL
   SELECT 'tag',t.id,t.label,ts_rank(to_tsvector('simple'::regconfig,t.label),q)
   FROM public.tags t
   WHERE t.owner_id=p_organization AND to_tsvector('simple'::regconfig,t.label) @@ q
   UNION ALL
   SELECT 'person',p.id,p.given_name || ' ' || p.family_name,
     ts_rank(to_tsvector('simple'::regconfig,p.given_name || ' ' || p.family_name || ' ' || coalesce(p.preferred_name,'')),q)
   FROM public.persons p
   WHERE to_tsvector('simple'::regconfig,p.given_name || ' ' || p.family_name || ' ' || coalesce(p.preferred_name,'')) @@ q
     AND EXISTS (SELECT 1 FROM public.role_assignments ra WHERE ra.person_id=p.id
       AND becomuna_auth.organization_of_ref(ra.scope_id)=p_organization
       AND becomuna_auth.actor_reads_scope(ra.scope_id) AND ra.revoked_at IS NULL
       AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now()))
   UNION ALL
   SELECT 'program',p.id,p.title,ts_rank(to_tsvector('simple'::regconfig,p.title),q)
   FROM public.programs p
   WHERE p.publisher_id=p_organization AND to_tsvector('simple'::regconfig,p.title) @@ q
     AND (EXISTS(SELECT 1 FROM public.operations o WHERE o.operator_id=p.publisher_id
       AND (becomuna_auth.has_role_permission(o.id,NULL,NULL,'read_catalog')
         OR becomuna_auth.has_role_permission(o.id,NULL,NULL,'write_catalog')))
       OR EXISTS(SELECT 1 FROM public.offerings off JOIN public.offering_versions ov ON ov.offering_id=off.id
         JOIN public.deployments d ON d.offering_version_id=ov.id JOIN public.enrollments e ON e.deployment_id=d.id
         WHERE off.program_id=p.id AND e.person_id=v_actor AND e.state IN ('pending','active','completed','withdrawn')))
   UNION ALL
   SELECT 'class',c.id,c.title,ts_rank(to_tsvector('simple'::regconfig,c.title),q)
   FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id
   JOIN public.operations o ON o.id=d.operation_id
   WHERE o.operator_id=p_organization AND to_tsvector('simple'::regconfig,c.title) @@ q
     AND (EXISTS(SELECT 1 FROM public.class_enrollments ce WHERE ce.class_id=c.id AND ce.person_id=v_actor)
       OR EXISTS(SELECT 1 FROM public.class_staff_assignments ca WHERE ca.class_id=c.id AND ca.person_id=v_actor
         AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now()))
       OR EXISTS(SELECT 1 FROM public.class_sessions cs JOIN public.session_staff ss ON ss.session_id=cs.id
         WHERE cs.class_id=c.id AND ss.person_id=v_actor))
 ), ranked AS (
   SELECT DISTINCT v.resource_kind,v.resource_id,v.resource_title,
     round(v.rank::numeric*1000000)::integer
       + CASE WHEN lower(v.resource_title)=lower(v_query) THEN 1000000 ELSE 0 END AS score
   FROM visible v
 )
 SELECT r.resource_kind,r.resource_id,r.resource_title,r.score
 FROM ranked r
 WHERE p_after_rank IS NULL OR r.score<p_after_rank
    OR (r.score=p_after_rank AND (r.resource_kind,r.resource_id)>(p_after_kind,p_after_id))
 ORDER BY r.score DESC,r.resource_kind,r.resource_id LIMIT p_limit;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.search_directory_page(uuid,text,uuid,text,integer,integer,text,uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION becomuna_auth.search_directory_page(uuid,text,uuid,text,integer,integer,text,uuid) TO becomuna_app;
