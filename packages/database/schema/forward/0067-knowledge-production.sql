-- Knowledge packages, typed production requirements and candidates.
-- Owner-approved persistence for issue #118. Grants no role, admits no provider
-- and performs no native import, approval or release.
-- Structural statements support both fresh compiled schemas and historical upgrades.

CREATE TABLE IF NOT EXISTS "knowledge_packages" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "organization_id" uuid NOT NULL,
  "key" text NOT NULL,
  "title" text NOT NULL,
  "created_by" uuid NOT NULL,
  CONSTRAINT "knowledge_packages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "knowledge_packages_organization_id_key_key" UNIQUE ("organization_id", "key"),
  CONSTRAINT "knowledge_packages_id_organization_id_key" UNIQUE ("id", "organization_id"),
  CONSTRAINT "knowledge_packages_key_format" CHECK (key ~ '^[A-Za-z0-9_./:-]{1,128}$'),
  CONSTRAINT "knowledge_packages_title_length" CHECK (length(btrim(title)) BETWEEN 1 AND 300),
  CONSTRAINT "knowledge_packages_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "knowledge_packages_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "knowledge_packages" IS 'Organization-scoped reusable knowledge package identity';
ALTER TABLE public.knowledge_packages ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS "knowledge_package_revisions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "package_id" uuid NOT NULL,
  "organization_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "digest" text NOT NULL,
  "manifest_asset_id" uuid NOT NULL,
  "knowledge_profile" text NOT NULL,
  "document_extraction_digest" text,
  "document_coverage_digest" text,
  "engine" text,
  "engine_profile" text,
  "engine_version" text,
  "coverage_complete" boolean NOT NULL,
  "created_by" uuid NOT NULL,
  CONSTRAINT "knowledge_package_revisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "knowledge_package_revisions_package_id_revision_key" UNIQUE ("package_id", "revision"),
  CONSTRAINT "knowledge_package_revisions_package_id_digest_key" UNIQUE ("package_id", "digest"),
  CONSTRAINT "knowledge_package_revisions_id_organization_id_key" UNIQUE ("id", "organization_id"),
  CONSTRAINT "knowledge_package_revisions_revision_check" CHECK (revision >= 1),
  CONSTRAINT "knowledge_package_revisions_digest_format" CHECK (digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "knowledge_package_revisions_document_extraction_digest_format" CHECK (document_extraction_digest IS NULL OR document_extraction_digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "knowledge_package_revisions_document_coverage_digest_format" CHECK (document_coverage_digest IS NULL OR document_coverage_digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "knowledge_package_revisions_knowledge_profile_allowed" CHECK (knowledge_profile IN ('preserve', 'explain', 'enrich', 'extend')),
  CONSTRAINT "knowledge_package_revisions_document_lineage" CHECK (num_nonnulls(document_extraction_digest, document_coverage_digest, engine, engine_profile, engine_version) IN (0, 5)),
  CONSTRAINT "knowledge_package_revisions_engine_length" CHECK (engine IS NULL OR (length(engine) BETWEEN 1 AND 128 AND length(engine_profile) BETWEEN 1 AND 128 AND length(engine_version) BETWEEN 1 AND 500)),
  CONSTRAINT "knowledge_package_revisions_package_organization" FOREIGN KEY ("package_id", "organization_id") REFERENCES "knowledge_packages" ("id", "organization_id"),
  CONSTRAINT "knowledge_package_revisions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "knowledge_package_revisions_manifest_asset_id_fkey" FOREIGN KEY ("manifest_asset_id") REFERENCES "assets" ("id"),
  CONSTRAINT "knowledge_package_revisions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "knowledge_package_revisions" IS 'Immutable knowledge package revision with document coverage lineage';
CREATE INDEX IF NOT EXISTS "ix_knowledge_package_revisions_organization_id" ON "knowledge_package_revisions" ("organization_id");
ALTER TABLE public.knowledge_package_revisions ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS "knowledge_package_revision_sources" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "revision_id" uuid NOT NULL,
  "asset_id" uuid NOT NULL,
  "source_digest" text NOT NULL,
  "role" text NOT NULL,
  "rights_grant_id" uuid NOT NULL,
  "position" integer NOT NULL,
  CONSTRAINT "knowledge_package_revision_sources_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "knowledge_package_revision_sources_revision_id_position_key" UNIQUE ("revision_id", "position"),
  CONSTRAINT "knowledge_package_revision_sources_revision_id_asset_id_key" UNIQUE ("revision_id", "asset_id"),
  CONSTRAINT "knowledge_package_revision_sources_source_digest_format" CHECK (source_digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "knowledge_package_revision_sources_role_allowed" CHECK (role IN ('primary', 'supporting')),
  CONSTRAINT "knowledge_package_revision_sources_position_check" CHECK (position BETWEEN 0 AND 99),
  CONSTRAINT "knowledge_package_revision_sources_revision_id_fkey" FOREIGN KEY ("revision_id") REFERENCES "knowledge_package_revisions" ("id"),
  CONSTRAINT "knowledge_package_revision_sources_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets" ("id"),
  CONSTRAINT "knowledge_package_revision_sources_rights_grant_id_fkey" FOREIGN KEY ("rights_grant_id") REFERENCES "asset_rights_grants" ("id")
);
COMMENT ON TABLE "knowledge_package_revision_sources" IS 'Immutable primary or supporting source of a knowledge package revision with pinned rights';
CREATE UNIQUE INDEX IF NOT EXISTS "knowledge_package_revision_sources_one_primary" ON "knowledge_package_revision_sources" ("revision_id") WHERE (role = 'primary');
CREATE INDEX IF NOT EXISTS "ix_knowledge_package_revision_sources_asset_id" ON "knowledge_package_revision_sources" ("asset_id");
CREATE INDEX IF NOT EXISTS "ix_knowledge_package_revision_sources_rights_grant_id" ON "knowledge_package_revision_sources" ("rights_grant_id");
ALTER TABLE public.knowledge_package_revision_sources ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS "production_requirement_revisions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "package_revision_id" uuid NOT NULL,
  "organization_id" uuid NOT NULL,
  "instruction_digest" text NOT NULL,
  "kind" text NOT NULL,
  "schema" text NOT NULL,
  "digest" text NOT NULL,
  "spec_asset_id" uuid NOT NULL,
  "quality_policy" text NOT NULL,
  "created_by" uuid NOT NULL,
  CONSTRAINT "production_requirement_revisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "production_requirement_revisions_package_revision_id_digest_key" UNIQUE ("package_revision_id", "digest"),
  CONSTRAINT "production_requirement_revisions_id_organization_id_key" UNIQUE ("id", "organization_id"),
  CONSTRAINT "production_requirement_revisions_instruction_digest_format" CHECK (instruction_digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "production_requirement_revisions_digest_format" CHECK (digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "production_requirement_revisions_kind_allowed" CHECK (kind IN ('speech', 'study_guide', 'assessment')),
  CONSTRAINT "production_requirement_revisions_schema_format" CHECK (schema ~ '^[A-Za-z0-9_./:-]{1,80}$'),
  CONSTRAINT "production_requirement_revisions_quality_policy_format" CHECK (quality_policy ~ '^[A-Za-z0-9_./:-]{1,80}$'),
  CONSTRAINT "production_requirement_revisions_package_revision_organization" FOREIGN KEY ("package_revision_id", "organization_id") REFERENCES "knowledge_package_revisions" ("id", "organization_id"),
  CONSTRAINT "production_requirement_revisions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "production_requirement_revisions_spec_asset_id_fkey" FOREIGN KEY ("spec_asset_id") REFERENCES "assets" ("id"),
  CONSTRAINT "production_requirement_revisions_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "production_requirement_revisions" IS 'Typed production requirement pinned to a knowledge package revision and instruction digest';
CREATE INDEX IF NOT EXISTS "ix_production_requirement_revisions_organization_id" ON "production_requirement_revisions" ("organization_id");
ALTER TABLE public.production_requirement_revisions ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS "production_candidates" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "requirement_revision_id" uuid NOT NULL,
  "organization_id" uuid NOT NULL,
  "execution_id" uuid,
  "artifact_asset_id" uuid NOT NULL,
  "artifact_digest" text NOT NULL,
  "evaluation_digest" text NOT NULL,
  "findings_asset_id" uuid NOT NULL,
  "measured" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "blocking" boolean NOT NULL,
  "repair_of_id" uuid,
  "state" text NOT NULL DEFAULT 'candidate'::text,
  "revision" integer NOT NULL DEFAULT 0,
  "decided_by" uuid,
  "decided_at" timestamptz,
  "created_by" uuid NOT NULL,
  CONSTRAINT "production_candidates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "production_candidates_artifact_digest_format" CHECK (artifact_digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "production_candidates_evaluation_digest_format" CHECK (evaluation_digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "production_candidates_state_allowed" CHECK (state IN ('candidate', 'rejected', 'accepted_for_draft')),
  CONSTRAINT "production_candidates_revision_check" CHECK (revision >= 0),
  CONSTRAINT "production_candidates_measured_object" CHECK (jsonb_typeof(measured) = 'object'),
  CONSTRAINT "production_candidates_accepted_not_blocking" CHECK (state <> 'accepted_for_draft' OR NOT blocking),
  CONSTRAINT "production_candidates_decision" CHECK ((state = 'candidate') = (decided_by IS NULL AND decided_at IS NULL)),
  CONSTRAINT "production_candidates_repair_not_self" CHECK (repair_of_id IS NULL OR repair_of_id <> id),
  CONSTRAINT "production_candidates_requirement_organization" FOREIGN KEY ("requirement_revision_id", "organization_id") REFERENCES "production_requirement_revisions" ("id", "organization_id"),
  CONSTRAINT "production_candidates_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "production_candidates_execution_id_fkey" FOREIGN KEY ("execution_id") REFERENCES "generation_executions" ("id"),
  CONSTRAINT "production_candidates_artifact_asset_id_fkey" FOREIGN KEY ("artifact_asset_id") REFERENCES "assets" ("id"),
  CONSTRAINT "production_candidates_findings_asset_id_fkey" FOREIGN KEY ("findings_asset_id") REFERENCES "assets" ("id"),
  CONSTRAINT "production_candidates_repair_of_id_fkey" FOREIGN KEY ("repair_of_id") REFERENCES "production_candidates" ("id"),
  CONSTRAINT "production_candidates_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "persons" ("id"),
  CONSTRAINT "production_candidates_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "production_candidates" IS 'Generated or authored production candidate with evaluation findings and repair lineage';
CREATE INDEX IF NOT EXISTS "ix_production_candidates_requirement_revision_id" ON "production_candidates" ("requirement_revision_id");
CREATE INDEX IF NOT EXISTS "ix_production_candidates_organization_id" ON "production_candidates" ("organization_id");
CREATE INDEX IF NOT EXISTS "ix_production_candidates_repair_of_id" ON "production_candidates" ("repair_of_id");
ALTER TABLE public.production_candidates ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.knowledge_packages,public.knowledge_package_revisions,
  public.knowledge_package_revision_sources,public.production_requirement_revisions,
  public.production_candidates FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON public.knowledge_packages,public.knowledge_package_revisions,
      public.knowledge_package_revision_sources,public.production_requirement_revisions,
      public.production_candidates FROM becomuna_api_runtime;
  END IF;
END $runtime$;

-- Permission codes only. No role receives them in this migration.
DO $$
BEGIN
  PERFORM becomuna_auth.ensure_permission('author_knowledge_package');
  PERFORM becomuna_auth.ensure_permission('read_knowledge_package');
  PERFORM becomuna_auth.ensure_permission('evaluate_production_candidate');
END $$;

CREATE TRIGGER knowledge_package_revision_immutable
BEFORE UPDATE OR DELETE ON public.knowledge_package_revisions
FOR EACH ROW EXECUTE FUNCTION public.preserve_issued_evidence();
CREATE TRIGGER knowledge_package_revision_source_immutable
BEFORE UPDATE OR DELETE ON public.knowledge_package_revision_sources
FOR EACH ROW EXECUTE FUNCTION public.preserve_issued_evidence();
CREATE TRIGGER production_requirement_revision_immutable
BEFORE UPDATE OR DELETE ON public.production_requirement_revisions
FOR EACH ROW EXECUTE FUNCTION public.preserve_issued_evidence();

-- A candidate changes exactly once: from undecided to a recorded decision.
CREATE FUNCTION becomuna_auth.guard_production_candidate() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' OR OLD.state<>'candidate' OR NEW.state='candidate'
    OR NEW.revision<>OLD.revision+1
    OR (to_jsonb(NEW)-ARRAY['state','revision','decided_by','decided_at'])
      IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['state','revision','decided_by','decided_at']) THEN
    RAISE EXCEPTION 'production candidate evidence is immutable' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER production_candidate_decided_once
BEFORE UPDATE OR DELETE ON public.production_candidates
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_production_candidate();

-- Missing records and missing authority are deliberately indistinguishable.
CREATE FUNCTION becomuna_auth.require_knowledge_actor(
  p_session uuid,p_digest text,p_organization uuid,p_permission text
) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  IF p_organization IS NULL
    OR NOT becomuna_auth.actor_has_organization_permission(p_organization,p_permission)
    OR NOT EXISTS(SELECT 1 FROM organizations o WHERE o.id=p_organization AND o.status='active') THEN
    RAISE EXCEPTION 'knowledge production unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN actor_id;
END $$;

CREATE FUNCTION becomuna_auth.knowledge_source_rights_valid(
  p_organization uuid,p_asset uuid,p_source_digest text,p_grant uuid
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(
    SELECT 1 FROM assets a JOIN asset_rights_grants g ON g.asset_id=a.id
    WHERE a.id=p_asset AND a.owner_id=p_organization AND a.digest=p_source_digest
      AND g.id=p_grant AND g.grantee_id=p_organization AND g.purpose='instruction'
      AND g.revoked_at IS NULL AND g.valid_from<=statement_timestamp()
      AND (g.valid_to IS NULL OR g.valid_to>statement_timestamp())
  )
$$;

CREATE FUNCTION becomuna_auth.create_knowledge_package(
  p_session uuid,p_digest text,p_id uuid,p_organization uuid,p_key text,p_title text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; existing knowledge_packages%ROWTYPE;
BEGIN
  actor_id:=becomuna_auth.require_knowledge_actor(p_session,p_digest,p_organization,'author_knowledge_package');
  SELECT * INTO existing FROM knowledge_packages WHERE id=p_id;
  IF FOUND THEN
    IF existing.organization_id=p_organization AND existing.key=p_key AND existing.title=p_title THEN RETURN p_id; END IF;
    RAISE EXCEPTION 'knowledge package conflict' USING ERRCODE='serialization_failure';
  END IF;
  INSERT INTO knowledge_packages(id,organization_id,key,title,created_by)
  VALUES(p_id,p_organization,p_key,p_title,actor_id);
  INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'knowledge_package.created','knowledge_package',p_id,now(),jsonb_build_object('actorId',actor_id));
  RETURN p_id;
END $$;

-- p_sources: ordered [{"assetId","sourceDigest","role","rightsGrantId"}].
CREATE FUNCTION becomuna_auth.record_knowledge_package_revision(
  p_session uuid,p_digest text,p_id uuid,p_package uuid,p_revision integer,
  p_package_digest text,p_manifest_asset uuid,p_profile text,
  p_extraction_digest text,p_coverage_digest text,p_engine text,
  p_engine_profile text,p_engine_version text,p_coverage_complete boolean,p_sources jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; org uuid; existing knowledge_package_revisions%ROWTYPE; recorded jsonb; supplied jsonb;
BEGIN
  SELECT organization_id INTO org FROM knowledge_packages WHERE id=p_package;
  actor_id:=becomuna_auth.require_knowledge_actor(p_session,p_digest,org,'author_knowledge_package');
  IF p_sources IS NULL OR jsonb_typeof(p_sources)<>'array' OR jsonb_array_length(p_sources) NOT BETWEEN 1 AND 100 THEN
    RAISE EXCEPTION 'invalid knowledge package sources' USING ERRCODE='check_violation';
  END IF;
  SELECT jsonb_agg(jsonb_build_object('assetId',(e.s->>'assetId')::uuid,'sourceDigest',e.s->>'sourceDigest',
      'role',e.s->>'role','rightsGrantId',(e.s->>'rightsGrantId')::uuid) ORDER BY e.n)
    INTO supplied FROM jsonb_array_elements(p_sources) WITH ORDINALITY e(s,n);
  -- Serializes revision numbering for this package.
  PERFORM 1 FROM knowledge_packages WHERE id=p_package FOR UPDATE;
  SELECT * INTO existing FROM knowledge_package_revisions WHERE id=p_id;
  IF FOUND THEN
    SELECT jsonb_agg(jsonb_build_object('assetId',s.asset_id,'sourceDigest',s.source_digest,
        'role',s.role,'rightsGrantId',s.rights_grant_id) ORDER BY s.position)
      INTO recorded FROM knowledge_package_revision_sources s WHERE s.revision_id=p_id;
    IF existing.package_id=p_package AND existing.revision=p_revision AND existing.digest=p_package_digest
      AND existing.manifest_asset_id=p_manifest_asset AND existing.knowledge_profile=p_profile
      AND existing.document_extraction_digest IS NOT DISTINCT FROM p_extraction_digest
      AND existing.document_coverage_digest IS NOT DISTINCT FROM p_coverage_digest
      AND existing.engine IS NOT DISTINCT FROM p_engine
      AND existing.engine_profile IS NOT DISTINCT FROM p_engine_profile
      AND existing.engine_version IS NOT DISTINCT FROM p_engine_version
      AND existing.coverage_complete=p_coverage_complete AND recorded=supplied THEN RETURN p_id; END IF;
    RAISE EXCEPTION 'knowledge package revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  IF p_revision IS DISTINCT FROM
    (SELECT COALESCE(max(revision),0)+1 FROM knowledge_package_revisions WHERE package_id=p_package) THEN
    RAISE EXCEPTION 'knowledge package revision conflict' USING ERRCODE='serialization_failure';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM assets WHERE id=p_manifest_asset AND owner_id=org) THEN
    RAISE EXCEPTION 'knowledge package manifest unavailable' USING ERRCODE='check_violation';
  END IF;
  IF (SELECT count(*) FROM jsonb_array_elements(supplied) s WHERE s->>'role'='primary')<>1 THEN
    RAISE EXCEPTION 'exactly one primary source is required' USING ERRCODE='check_violation';
  END IF;
  PERFORM 1 FROM asset_rights_grants g WHERE g.id IN (
    SELECT (s->>'rightsGrantId')::uuid FROM jsonb_array_elements(supplied) s) ORDER BY g.id FOR SHARE;
  IF EXISTS(SELECT 1 FROM jsonb_array_elements(supplied) s
    WHERE becomuna_auth.knowledge_source_rights_valid(org,(s->>'assetId')::uuid,s->>'sourceDigest',(s->>'rightsGrantId')::uuid)
      IS DISTINCT FROM true) THEN
    RAISE EXCEPTION 'source rights denied' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO knowledge_package_revisions(id,package_id,organization_id,revision,digest,manifest_asset_id,
    knowledge_profile,document_extraction_digest,document_coverage_digest,engine,engine_profile,engine_version,
    coverage_complete,created_by)
  VALUES(p_id,p_package,org,p_revision,p_package_digest,p_manifest_asset,p_profile,p_extraction_digest,
    p_coverage_digest,p_engine,p_engine_profile,p_engine_version,p_coverage_complete,actor_id);
  INSERT INTO knowledge_package_revision_sources(id,revision_id,asset_id,source_digest,role,rights_grant_id,position)
  SELECT gen_random_uuid(),p_id,(e.s->>'assetId')::uuid,e.s->>'sourceDigest',e.s->>'role',
    (e.s->>'rightsGrantId')::uuid,(e.n-1)::integer
  FROM jsonb_array_elements(supplied) WITH ORDINALITY e(s,n);
  INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'knowledge_package.revision_recorded','knowledge_package_revision',p_id,now(),
    jsonb_build_object('actorId',actor_id,'packageId',p_package,'revision',p_revision,'digest',p_package_digest));
  RETURN p_id;
END $$;

CREATE FUNCTION becomuna_auth.record_production_requirement(
  p_session uuid,p_digest text,p_id uuid,p_package_revision uuid,p_instruction_digest text,
  p_kind text,p_schema text,p_requirement_digest text,p_spec_asset uuid,p_quality_policy text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; org uuid; existing production_requirement_revisions%ROWTYPE;
BEGIN
  SELECT organization_id INTO org FROM knowledge_package_revisions WHERE id=p_package_revision;
  actor_id:=becomuna_auth.require_knowledge_actor(p_session,p_digest,org,'author_knowledge_package');
  SELECT * INTO existing FROM production_requirement_revisions WHERE id=p_id;
  IF FOUND THEN
    IF existing.package_revision_id=p_package_revision AND existing.instruction_digest=p_instruction_digest
      AND existing.kind=p_kind AND existing.schema=p_schema AND existing.digest=p_requirement_digest
      AND existing.spec_asset_id=p_spec_asset AND existing.quality_policy=p_quality_policy THEN RETURN p_id; END IF;
    RAISE EXCEPTION 'production requirement conflict' USING ERRCODE='serialization_failure';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM assets WHERE id=p_spec_asset AND owner_id=org) THEN
    RAISE EXCEPTION 'production requirement specification unavailable' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO production_requirement_revisions(id,package_revision_id,organization_id,instruction_digest,kind,
    schema,digest,spec_asset_id,quality_policy,created_by)
  VALUES(p_id,p_package_revision,org,p_instruction_digest,p_kind,p_schema,p_requirement_digest,p_spec_asset,
    p_quality_policy,actor_id);
  INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'production_requirement.recorded','production_requirement_revision',p_id,now(),
    jsonb_build_object('actorId',actor_id,'packageRevisionId',p_package_revision,'kind',p_kind,'digest',p_requirement_digest));
  RETURN p_id;
END $$;

CREATE FUNCTION becomuna_auth.record_production_candidate(
  p_session uuid,p_digest text,p_id uuid,p_requirement uuid,p_execution uuid,p_artifact_asset uuid,
  p_artifact_digest text,p_evaluation_digest text,p_findings_asset uuid,p_measured jsonb,
  p_blocking boolean,p_repair_of uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; org uuid; existing production_candidates%ROWTYPE;
BEGIN
  SELECT organization_id INTO org FROM production_requirement_revisions WHERE id=p_requirement;
  actor_id:=becomuna_auth.require_knowledge_actor(p_session,p_digest,org,'evaluate_production_candidate');
  SELECT * INTO existing FROM production_candidates WHERE id=p_id;
  IF FOUND THEN
    IF existing.requirement_revision_id=p_requirement AND existing.execution_id IS NOT DISTINCT FROM p_execution
      AND existing.artifact_asset_id=p_artifact_asset AND existing.artifact_digest=p_artifact_digest
      AND existing.evaluation_digest=p_evaluation_digest AND existing.findings_asset_id=p_findings_asset
      AND existing.measured=p_measured AND existing.blocking=p_blocking
      AND existing.repair_of_id IS NOT DISTINCT FROM p_repair_of THEN RETURN p_id; END IF;
    RAISE EXCEPTION 'production candidate conflict' USING ERRCODE='serialization_failure';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM assets WHERE id=p_artifact_asset AND owner_id=org AND digest=p_artifact_digest)
    OR NOT EXISTS(SELECT 1 FROM assets WHERE id=p_findings_asset AND owner_id=org) THEN
    RAISE EXCEPTION 'production artifact unavailable' USING ERRCODE='check_violation';
  END IF;
  -- Generated output must be the recorded receipt of an execution for this
  -- package's primary source; authored or local output has no execution.
  IF p_execution IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM generation_executions x
    JOIN production_requirement_revisions q ON q.id=p_requirement
    JOIN knowledge_package_revision_sources s ON s.revision_id=q.package_revision_id AND s.role='primary'
    WHERE x.id=p_execution AND x.organization_id=org AND x.state IN ('submitted','settled')
      AND x.artifact_digest=p_artifact_digest AND x.source_asset_id=s.asset_id
      AND x.source_digest=s.source_digest) THEN
    RAISE EXCEPTION 'generation execution lineage mismatch' USING ERRCODE='check_violation';
  END IF;
  IF p_repair_of IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM production_candidates p WHERE p.id=p_repair_of
      AND p.requirement_revision_id=p_requirement AND p.state<>'accepted_for_draft') THEN
    RAISE EXCEPTION 'production repair lineage mismatch' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO production_candidates(id,requirement_revision_id,organization_id,execution_id,artifact_asset_id,
    artifact_digest,evaluation_digest,findings_asset_id,measured,blocking,repair_of_id,created_by)
  VALUES(p_id,p_requirement,org,p_execution,p_artifact_asset,p_artifact_digest,p_evaluation_digest,
    p_findings_asset,p_measured,p_blocking,p_repair_of,actor_id);
  INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'production_candidate.recorded','production_candidate',p_id,now(),
    jsonb_build_object('actorId',actor_id,'requirementId',p_requirement,'artifactDigest',p_artifact_digest,
      'blocking',p_blocking,'repairOfId',p_repair_of));
  RETURN p_id;
END $$;

-- Acceptance permits a private native draft only. It is not approval or release.
CREATE FUNCTION becomuna_auth.decide_production_candidate(
  p_session uuid,p_digest text,p_candidate uuid,p_expected_revision integer,p_decision text
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; candidate production_candidates%ROWTYPE; org uuid; package_revision uuid;
BEGIN
  SELECT organization_id INTO org FROM production_candidates WHERE id=p_candidate;
  actor_id:=becomuna_auth.require_knowledge_actor(p_session,p_digest,org,'evaluate_production_candidate');
  IF p_decision IS NULL OR p_decision NOT IN ('accepted_for_draft','rejected') THEN
    RAISE EXCEPTION 'invalid production decision' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO candidate FROM production_candidates WHERE id=p_candidate FOR UPDATE;
  IF candidate.state=p_decision AND candidate.decided_by=actor_id
    AND candidate.revision=p_expected_revision+1 THEN RETURN candidate.revision; END IF;
  IF candidate.state<>'candidate' OR candidate.revision IS DISTINCT FROM p_expected_revision THEN
    RAISE EXCEPTION 'production candidate conflict' USING ERRCODE='serialization_failure';
  END IF;
  IF p_decision='accepted_for_draft' THEN
    SELECT q.package_revision_id INTO package_revision
    FROM production_requirement_revisions q WHERE q.id=candidate.requirement_revision_id;
    -- Hold every pinned grant so a concurrent revocation cannot interleave.
    PERFORM 1 FROM asset_rights_grants g WHERE g.id IN (
      SELECT s.rights_grant_id FROM knowledge_package_revision_sources s WHERE s.revision_id=package_revision)
      ORDER BY g.id FOR SHARE;
    IF candidate.blocking
      OR NOT EXISTS(SELECT 1 FROM knowledge_package_revisions r WHERE r.id=package_revision AND r.coverage_complete)
      OR EXISTS(SELECT 1 FROM knowledge_package_revision_sources s WHERE s.revision_id=package_revision
        AND NOT becomuna_auth.knowledge_source_rights_valid(org,s.asset_id,s.source_digest,s.rights_grant_id)) THEN
      RAISE EXCEPTION 'production candidate is not acceptable' USING ERRCODE='check_violation';
    END IF;
  END IF;
  UPDATE production_candidates SET state=p_decision,revision=revision+1,decided_by=actor_id,decided_at=now()
  WHERE id=p_candidate;
  INSERT INTO domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'production_candidate.'||p_decision,'production_candidate',p_candidate,now(),
    jsonb_build_object('actorId',actor_id,'revision',candidate.revision+1));
  RETURN candidate.revision+1;
END $$;

CREATE FUNCTION becomuna_auth.read_knowledge_package_revision(
  p_session uuid,p_digest text,p_package_revision uuid
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE org uuid; result jsonb;
BEGIN
  SELECT organization_id INTO org FROM knowledge_package_revisions WHERE id=p_package_revision;
  PERFORM becomuna_auth.require_knowledge_actor(p_session,p_digest,org,'read_knowledge_package');
  SELECT jsonb_build_object(
    'id',r.id,'packageId',p.id,'key',p.key,'title',p.title,'revision',r.revision,'digest',r.digest,
    'manifestAssetId',r.manifest_asset_id,'knowledgeProfile',r.knowledge_profile,
    'documentExtractionDigest',r.document_extraction_digest,'documentCoverageDigest',r.document_coverage_digest,
    'engine',r.engine,'engineProfile',r.engine_profile,'engineVersion',r.engine_version,
    'coverageComplete',r.coverage_complete,
    'sources',(SELECT jsonb_agg(jsonb_build_object('assetId',s.asset_id,'sourceDigest',s.source_digest,
        'role',s.role,'rightsGrantId',s.rights_grant_id) ORDER BY s.position)
      FROM knowledge_package_revision_sources s WHERE s.revision_id=r.id),
    'candidates',(SELECT COALESCE(jsonb_agg(jsonb_build_object('id',c.id,'kind',q.kind,'state',c.state,
        'revision',c.revision,'blocking',c.blocking,'artifactDigest',c.artifact_digest,
        'measured',c.measured,'repairOfId',c.repair_of_id) ORDER BY c.created_at,c.id),'[]'::jsonb)
      FROM production_candidates c JOIN production_requirement_revisions q ON q.id=c.requirement_revision_id
      WHERE q.package_revision_id=r.id))
  INTO result FROM knowledge_package_revisions r JOIN knowledge_packages p ON p.id=r.package_id
  WHERE r.id=p_package_revision;
  RETURN result;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.guard_production_candidate() FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.require_knowledge_actor(uuid,text,uuid,text) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.knowledge_source_rights_valid(uuid,uuid,text,uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.create_knowledge_package(uuid,text,uuid,uuid,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.record_knowledge_package_revision(uuid,text,uuid,uuid,integer,text,uuid,text,text,text,text,text,text,boolean,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.record_production_requirement(uuid,text,uuid,uuid,text,text,text,text,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.record_production_candidate(uuid,text,uuid,uuid,uuid,uuid,text,text,uuid,jsonb,boolean,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.decide_production_candidate(uuid,text,uuid,integer,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.read_knowledge_package_revision(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_knowledge_package(uuid,text,uuid,uuid,text,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_knowledge_package_revision(uuid,text,uuid,uuid,integer,text,uuid,text,text,text,text,text,text,boolean,jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_production_requirement(uuid,text,uuid,uuid,text,text,text,text,uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_production_candidate(uuid,text,uuid,uuid,uuid,uuid,text,text,uuid,jsonb,boolean,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.decide_production_candidate(uuid,text,uuid,integer,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_knowledge_package_revision(uuid,text,uuid) TO becomuna_app;
