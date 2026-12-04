-- Becomuna PostgreSQL schema V0.4.7
-- Source: model-v0.4.7/logical-model.json
-- SHA256: e569e549f339ecbfb39463a56a375ef1949b3157fd4b33e917ca1e89feb206b8
-- Compiled by schema/compile_schema.py. Do not edit by hand.
--
-- Scoped row-level security is partial; see security.sql.
-- This schema is not production-ready.
-- Integrity includes declarative constraints and business triggers.
--
-- Apply to an empty database:
--   psql -v ON_ERROR_STOP=1 -f schema/v0.4.7.sql

BEGIN;

CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE "accounts" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "status" text NOT NULL,
  "disabled_at" timestamptz,
  CONSTRAINT "accounts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "accounts_status_allowed" CHECK (status IN ('pending', 'active', 'disabled'))
);
COMMENT ON TABLE "accounts" IS 'Authentication principal';

CREATE TABLE "auth_identities" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "account_id" uuid NOT NULL,
  "issuer" text NOT NULL,
  "subject" text NOT NULL,
  CONSTRAINT "auth_identities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "auth_identities_issuer_subject_key" UNIQUE ("issuer", "subject"),
  CONSTRAINT "auth_identities_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts" ("id")
);
COMMENT ON TABLE "auth_identities" IS 'External identity binding';

CREATE TABLE "capabilities" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "code" text NOT NULL,
  "name" text NOT NULL,
  CONSTRAINT "capabilities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "capabilities_code_key" UNIQUE ("code"),
  CONSTRAINT "capabilities_id_code_key" UNIQUE ("id", "code")
);
COMMENT ON TABLE "capabilities" IS 'Controlled product capability';

CREATE TABLE "currencies" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "code" text NOT NULL,
  "minor_units" smallint NOT NULL,
  CONSTRAINT "currencies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "currencies_code_key" UNIQUE ("code")
);
COMMENT ON TABLE "currencies" IS 'Supported ISO 4217 currency reference data';

CREATE TABLE "funding_cost_groups" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "code" text NOT NULL,
  "name" text NOT NULL,
  CONSTRAINT "funding_cost_groups_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_cost_groups_code_key" UNIQUE ("code")
);
COMMENT ON TABLE "funding_cost_groups" IS 'Controlled cost group used by budgets, costs and caps';

CREATE TABLE "geographic_areas" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "code" text NOT NULL,
  "kind" text NOT NULL,
  "name" text NOT NULL,
  CONSTRAINT "geographic_areas_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "geographic_areas_kind_code_key" UNIQUE ("kind", "code"),
  CONSTRAINT "geographic_areas_kind_allowed" CHECK (kind IN ('country', 'state', 'county', 'city', 'postal_area', 'market', 'district', 'region', 'other'))
);
COMMENT ON TABLE "geographic_areas" IS 'Named geographic unit';

CREATE TABLE "geographic_relationships" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "source_id" uuid NOT NULL,
  "target_id" uuid NOT NULL,
  "kind" text NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "geographic_relationships_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "geographic_relationships_kind_allowed" CHECK (kind IN ('contains', 'overlaps', 'belongs_to')),
  CONSTRAINT "geographic_relationships_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "geographic_areas" ("id"),
  CONSTRAINT "geographic_relationships_target_id_fkey" FOREIGN KEY ("target_id") REFERENCES "geographic_areas" ("id")
);
COMMENT ON TABLE "geographic_relationships" IS 'Effective geographic containment or overlap';

CREATE TABLE "households" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "name" text NOT NULL,
  CONSTRAINT "households_pkey" PRIMARY KEY ("id")
);
COMMENT ON TABLE "households" IS 'Family grouping';

CREATE TABLE "jurisdictions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "name" text NOT NULL,
  "code" text NOT NULL,
  CONSTRAINT "jurisdictions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "jurisdictions_code_key" UNIQUE ("code")
);
COMMENT ON TABLE "jurisdictions" IS 'Regulatory authority scope';

CREATE TABLE "metric_definitions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "code" text NOT NULL,
  "name" text NOT NULL,
  CONSTRAINT "metric_definitions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "metric_definitions_code_key" UNIQUE ("code")
);
COMMENT ON TABLE "metric_definitions" IS 'Stable metric identity';

CREATE TABLE "metric_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "metric_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "grain" text NOT NULL,
  "calculation" jsonb NOT NULL,
  "state" text NOT NULL,
  "unit" text NOT NULL,
  "eligible_population" jsonb NOT NULL,
  "aggregation_method" text NOT NULL,
  CONSTRAINT "metric_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "metric_versions_metric_id_revision_key" UNIQUE ("metric_id", "revision"),
  CONSTRAINT "metric_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "metric_versions_aggregation_method_allowed" CHECK (aggregation_method IN ('count', 'distinct_count', 'sum', 'mean', 'rate', 'median', 'other')),
  CONSTRAINT "metric_versions_metric_id_fkey" FOREIGN KEY ("metric_id") REFERENCES "metric_definitions" ("id")
);
COMMENT ON TABLE "metric_versions" IS 'Pinned metric definition and grain';

CREATE TABLE "organizations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "name" text NOT NULL,
  "legal_name" text,
  "status" text NOT NULL,
  CONSTRAINT "organizations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "organizations_status_allowed" CHECK (status IN ('draft', 'active', 'suspended', 'retired'))
);
COMMENT ON TABLE "organizations" IS 'Institutional identity';

CREATE TABLE "academic_frameworks" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "code" text NOT NULL,
  "title" text NOT NULL,
  CONSTRAINT "academic_frameworks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "academic_frameworks_owner_id_code_key" UNIQUE ("owner_id", "code"),
  CONSTRAINT "academic_frameworks_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "academic_frameworks" IS 'Named standards or competency framework';

CREATE TABLE "academic_framework_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "framework_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "academic_framework_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "academic_framework_versions_framework_id_revision_key" UNIQUE ("framework_id", "revision"),
  CONSTRAINT "academic_framework_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "academic_framework_versions_framework_id_fkey" FOREIGN KEY ("framework_id") REFERENCES "academic_frameworks" ("id")
);
COMMENT ON TABLE "academic_framework_versions" IS 'Published standards release';

CREATE TABLE "academic_gpa_policies" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "institution_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "rules" jsonb NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "academic_gpa_policies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "academic_gpa_policies_institution_id_revision_key" UNIQUE ("institution_id", "revision"),
  CONSTRAINT "academic_gpa_policies_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "academic_gpa_policies_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "academic_gpa_policies" IS 'Versioned institution-specific GPA and repeated-course policy';

CREATE TABLE "assessments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "title" text NOT NULL,
  CONSTRAINT "assessments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assessments_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "assessments" IS 'Reusable evaluation instrument';

CREATE TABLE "assessment_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "assessment_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "configuration" jsonb NOT NULL,
  "state" text NOT NULL,
  "published_at" timestamptz,
  CONSTRAINT "assessment_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assessment_versions_assessment_id_revision_key" UNIQUE ("assessment_id", "revision"),
  CONSTRAINT "assessment_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "assessment_versions_assessment_id_fkey" FOREIGN KEY ("assessment_id") REFERENCES "assessments" ("id")
);
COMMENT ON TABLE "assessment_versions" IS 'Published assessment definition';

CREATE TABLE "assessment_form_groups" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "assessment_version_id" uuid NOT NULL,
  "title" text NOT NULL,
  "position" integer NOT NULL,
  "rules" jsonb NOT NULL,
  CONSTRAINT "assessment_form_groups_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assessment_form_groups_assessment_version_id_position_key" UNIQUE ("assessment_version_id", "position"),
  CONSTRAINT "assessment_form_groups_assessment_version_id_id_key" UNIQUE ("assessment_version_id", "id"),
  CONSTRAINT "assessment_form_groups_assessment_version_id_fkey" FOREIGN KEY ("assessment_version_id") REFERENCES "assessment_versions" ("id")
);
COMMENT ON TABLE "assessment_form_groups" IS 'Ordered sections of a pinned assessment version (not instructional Sections)';

CREATE TABLE "assets" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "storage_key" text NOT NULL,
  "mime_type" text NOT NULL,
  "digest" text NOT NULL,
  "rights_state" text NOT NULL,
  CONSTRAINT "assets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assets_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "assets" IS 'Managed binary object and ownership';

CREATE TABLE "brands" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "name" text NOT NULL,
  CONSTRAINT "brands_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "brands_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "brands" IS 'Reusable identity';

CREATE TABLE "brand_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "brand_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "parent_version_id" uuid,
  "tokens" jsonb NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "brand_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "brand_versions_brand_id_revision_key" UNIQUE ("brand_id", "revision"),
  CONSTRAINT "brand_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "brand_versions_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands" ("id"),
  CONSTRAINT "brand_versions_parent_version_id_fkey" FOREIGN KEY ("parent_version_id") REFERENCES "brand_versions" ("id")
);
COMMENT ON TABLE "brand_versions" IS 'Pinned visual identity';

CREATE TABLE "brand_assets" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "brand_version_id" uuid NOT NULL,
  "asset_id" uuid NOT NULL,
  "purpose" text NOT NULL,
  CONSTRAINT "brand_assets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "brand_assets_brand_version_id_fkey" FOREIGN KEY ("brand_version_id") REFERENCES "brand_versions" ("id"),
  CONSTRAINT "brand_assets_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets" ("id")
);
COMMENT ON TABLE "brand_assets" IS 'Media used by brand release';

CREATE TABLE "campaign_lists" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "name" text NOT NULL,
  CONSTRAINT "campaign_lists_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "campaign_lists_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "campaign_lists" IS 'Reusable contact audience';

CREATE TABLE "competencies" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "code" text NOT NULL,
  "title" text NOT NULL,
  CONSTRAINT "competencies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "competencies_owner_id_code_key" UNIQUE ("owner_id", "code"),
  CONSTRAINT "competencies_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "competencies" IS 'Stable learning objective';

CREATE TABLE "competency_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "competency_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "criteria" jsonb NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "competency_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "competency_versions_competency_id_revision_key" UNIQUE ("competency_id", "revision"),
  CONSTRAINT "competency_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "competency_versions_competency_id_fkey" FOREIGN KEY ("competency_id") REFERENCES "competencies" ("id")
);
COMMENT ON TABLE "competency_versions" IS 'Published objective criteria';

CREATE TABLE "competency_prerequisites" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "competency_version_id" uuid NOT NULL,
  "required_version_id" uuid NOT NULL,
  CONSTRAINT "competency_prerequisites_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "competency_prerequisites_competency_version_id_requi_11df993a65" UNIQUE ("competency_version_id", "required_version_id"),
  CONSTRAINT "competency_prerequisites_competency_version_id_fkey" FOREIGN KEY ("competency_version_id") REFERENCES "competency_versions" ("id"),
  CONSTRAINT "competency_prerequisites_required_version_id_fkey" FOREIGN KEY ("required_version_id") REFERENCES "competency_versions" ("id")
);
COMMENT ON TABLE "competency_prerequisites" IS 'Prerequisite competency within a defined release';

CREATE TABLE "completion_policy_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "code" text NOT NULL,
  "revision" integer NOT NULL,
  "requires_course_completion" boolean NOT NULL,
  "requires_verified_time" boolean NOT NULL,
  "minimum_verified_minutes" integer,
  "rules" jsonb NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "completion_policy_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "completion_policy_versions_owner_id_code_revision_key" UNIQUE ("owner_id", "code", "revision"),
  CONSTRAINT "completion_policy_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "completion_policy_versions_time" CHECK ((requires_verified_time = true AND minimum_verified_minutes IS NOT NULL AND minimum_verified_minutes >= 0) OR (requires_verified_time = false AND minimum_verified_minutes IS NULL)),
  CONSTRAINT "completion_policy_versions_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "completion_policy_versions" IS 'Published completion and participation criteria independent of grade/credit';

CREATE TABLE "contact_suppressions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "organization_id" uuid NOT NULL,
  "channel" text NOT NULL,
  "address" text NOT NULL,
  "reason" text NOT NULL,
  "recorded_at" timestamptz NOT NULL,
  CONSTRAINT "contact_suppressions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "contact_suppressions_organization_id_channel_address_key" UNIQUE ("organization_id", "channel", "address"),
  CONSTRAINT "contact_suppressions_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "contact_suppressions" IS 'Address-based unsubscribe and bounce';

CREATE TABLE "courses" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "publisher_id" uuid NOT NULL,
  "title" text NOT NULL,
  "code" text,
  CONSTRAINT "courses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "courses_publisher_id_code_key" UNIQUE ("publisher_id", "code"),
  CONSTRAINT "courses_publisher_id_fkey" FOREIGN KEY ("publisher_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "courses" IS 'Reusable curriculum identity';

CREATE TABLE "course_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "course_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "title" text NOT NULL,
  "state" text NOT NULL,
  "published_at" timestamptz,
  CONSTRAINT "course_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "course_versions_course_id_revision_key" UNIQUE ("course_id", "revision"),
  CONSTRAINT "course_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "course_versions_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses" ("id")
);
COMMENT ON TABLE "course_versions" IS 'Published instructional definition';

CREATE TABLE "academic_course_specifications" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "course_version_id" uuid NOT NULL,
  "institution_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "subject_code" text NOT NULL,
  "credit_value" numeric(18,6) NOT NULL,
  "framework_version_id" uuid,
  "rules" jsonb NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "academic_course_specifications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "academic_course_specifications_course_version_id_ins_6a30e64afe" UNIQUE ("course_version_id", "institution_id", "revision"),
  CONSTRAINT "academic_course_specifications_credit_nonnegative" CHECK (credit_value >= 0),
  CONSTRAINT "academic_course_specifications_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "academic_course_specifications_course_version_id_fkey" FOREIGN KEY ("course_version_id") REFERENCES "course_versions" ("id"),
  CONSTRAINT "academic_course_specifications_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "academic_course_specifications_framework_version_id_fkey" FOREIGN KEY ("framework_version_id") REFERENCES "academic_framework_versions" ("id")
);
COMMENT ON TABLE "academic_course_specifications" IS 'Institution-approved academic mapping of a published course version';

CREATE TABLE "content_licenses" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "course_version_id" uuid NOT NULL,
  "licensee_id" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "terms" jsonb NOT NULL,
  "status" text NOT NULL,
  CONSTRAINT "content_licenses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "content_licenses_status_allowed" CHECK (status IN ('pending', 'active', 'expired', 'revoked')),
  CONSTRAINT "content_licenses_course_version_id_fkey" FOREIGN KEY ("course_version_id") REFERENCES "course_versions" ("id"),
  CONSTRAINT "content_licenses_licensee_id_fkey" FOREIGN KEY ("licensee_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "content_licenses" IS 'Explicit curriculum use rights';

CREATE TABLE "course_units" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "course_version_id" uuid NOT NULL,
  "title" text NOT NULL,
  "position" integer NOT NULL,
  CONSTRAINT "course_units_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "course_units_course_version_id_position_key" UNIQUE ("course_version_id", "position"),
  CONSTRAINT "course_units_course_version_id_fkey" FOREIGN KEY ("course_version_id") REFERENCES "course_versions" ("id")
);
COMMENT ON TABLE "course_units" IS 'Ordered unit';

CREATE TABLE "credential_definitions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "issuer_id" uuid NOT NULL,
  "title" text NOT NULL,
  CONSTRAINT "credential_definitions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "credential_definitions_issuer_id_fkey" FOREIGN KEY ("issuer_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "credential_definitions" IS 'General credential identity';

CREATE TABLE "credential_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "definition_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "requires_completion" boolean NOT NULL,
  "requirements" jsonb NOT NULL,
  "state" text NOT NULL,
  "minimum_verified_minutes" numeric(18,6),
  CONSTRAINT "credential_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "credential_versions_definition_id_revision_key" UNIQUE ("definition_id", "revision"),
  CONSTRAINT "credential_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "credential_versions_minutes_nonnegative" CHECK (minimum_verified_minutes IS NULL OR minimum_verified_minutes >= 0),
  CONSTRAINT "credential_versions_definition_id_fkey" FOREIGN KEY ("definition_id") REFERENCES "credential_definitions" ("id")
);
COMMENT ON TABLE "credential_versions" IS 'Published credential requirements';

CREATE TABLE "curriculum_imports" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "source_asset_id" uuid NOT NULL,
  "format" text NOT NULL,
  "source_system" text NOT NULL,
  "digest" text NOT NULL,
  "state" text NOT NULL,
  "report" jsonb NOT NULL,
  CONSTRAINT "curriculum_imports_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "curriculum_imports_owner_id_source_system_digest_key" UNIQUE ("owner_id", "source_system", "digest"),
  CONSTRAINT "curriculum_imports_state_allowed" CHECK (state IN ('pending', 'validated', 'imported', 'rejected')),
  CONSTRAINT "curriculum_imports_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "curriculum_imports_source_asset_id_fkey" FOREIGN KEY ("source_asset_id") REFERENCES "assets" ("id")
);
COMMENT ON TABLE "curriculum_imports" IS 'Rights-aware curriculum interchange/import job';

CREATE TABLE "curriculum_packs" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "code" text NOT NULL,
  "title" text NOT NULL,
  CONSTRAINT "curriculum_packs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "curriculum_packs_owner_id_code_key" UNIQUE ("owner_id", "code"),
  CONSTRAINT "curriculum_packs_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "curriculum_packs" IS 'Reusable bundle of courses/resources';

CREATE TABLE "deployment_blueprints" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "code" text NOT NULL,
  "title" text NOT NULL,
  CONSTRAINT "deployment_blueprints_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "deployment_blueprints_owner_id_code_key" UNIQUE ("owner_id", "code"),
  CONSTRAINT "deployment_blueprints_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "deployment_blueprints" IS 'Repeatable establishment configuration';

CREATE TABLE "deployment_blueprint_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "blueprint_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "state" text NOT NULL,
  "configuration" jsonb NOT NULL,
  CONSTRAINT "deployment_blueprint_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "deployment_blueprint_versions_blueprint_id_revision_key" UNIQUE ("blueprint_id", "revision"),
  CONSTRAINT "deployment_blueprint_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "deployment_blueprint_versions_blueprint_id_fkey" FOREIGN KEY ("blueprint_id") REFERENCES "deployment_blueprints" ("id")
);
COMMENT ON TABLE "deployment_blueprint_versions" IS 'Published setup plan for offerings, requirements and launch tasks';

CREATE TABLE "documents" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "title" text NOT NULL,
  "classification" text NOT NULL,
  CONSTRAINT "documents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "documents_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "documents" IS 'Managed information asset';

CREATE TABLE "document_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "document_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "asset_id" uuid NOT NULL,
  "digest" text NOT NULL,
  CONSTRAINT "document_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "document_versions_document_id_revision_key" UNIQUE ("document_id", "revision"),
  CONSTRAINT "document_versions_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "documents" ("id"),
  CONSTRAINT "document_versions_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets" ("id")
);
COMMENT ON TABLE "document_versions" IS 'Immutable document content';

CREATE TABLE "commercial_contracts" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "code" text NOT NULL,
  "evidence_id" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "state" text NOT NULL,
  CONSTRAINT "commercial_contracts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "commercial_contracts_owner_id_code_key" UNIQUE ("owner_id", "code"),
  CONSTRAINT "commercial_contracts_state_allowed" CHECK (state IN ('draft', 'active', 'ended', 'terminated')),
  CONSTRAINT "commercial_contracts_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "commercial_contracts_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "commercial_contracts" IS 'Accepted economic/service agreement distinct from affiliation';

CREATE TABLE "commercial_contract_parties" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "contract_id" uuid NOT NULL,
  "organization_id" uuid NOT NULL,
  "role" text NOT NULL,
  CONSTRAINT "commercial_contract_parties_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "commercial_contract_parties_contract_id_organization_178ffb9102" UNIQUE ("contract_id", "organization_id", "role"),
  CONSTRAINT "commercial_contract_parties_contract_id_id_key" UNIQUE ("contract_id", "id"),
  CONSTRAINT "commercial_contract_parties_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "commercial_contracts" ("id"),
  CONSTRAINT "commercial_contract_parties_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "commercial_contract_parties" IS 'Contract participant and economic role';

CREATE TABLE "equipment_assets" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "serial_number" text,
  "asset_tag" text NOT NULL,
  "title" text NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "equipment_assets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "equipment_assets_owner_id_asset_tag_key" UNIQUE ("owner_id", "asset_tag"),
  CONSTRAINT "equipment_assets_state_allowed" CHECK (state IN ('available', 'assigned', 'maintenance', 'retired')),
  CONSTRAINT "equipment_assets_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "equipment_assets" IS 'Trackable technology or physical equipment';

CREATE TABLE "framework_competencies" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "framework_version_id" uuid NOT NULL,
  "competency_version_id" uuid NOT NULL,
  CONSTRAINT "framework_competencies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "framework_competencies_framework_version_id_competen_f121f83f57" UNIQUE ("framework_version_id", "competency_version_id"),
  CONSTRAINT "framework_competencies_framework_version_id_fkey" FOREIGN KEY ("framework_version_id") REFERENCES "academic_framework_versions" ("id"),
  CONSTRAINT "framework_competencies_competency_version_id_fkey" FOREIGN KEY ("competency_version_id") REFERENCES "competency_versions" ("id")
);
COMMENT ON TABLE "framework_competencies" IS 'Competency in a framework release';

CREATE TABLE "funding_programs" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "sponsor_id" uuid NOT NULL,
  "title" text NOT NULL,
  "eligibility" jsonb NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "funding_programs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_programs_state_allowed" CHECK (state IN ('draft', 'active', 'closed', 'retired')),
  CONSTRAINT "funding_programs_sponsor_id_fkey" FOREIGN KEY ("sponsor_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "funding_programs" IS 'Sponsor funding mechanism';

CREATE TABLE "funding_program_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "program_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "eligibility_policy" jsonb NOT NULL,
  "terms" jsonb NOT NULL,
  "source_id" uuid,
  "state" text NOT NULL,
  "published_at" timestamptz,
  CONSTRAINT "funding_program_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_program_versions_program_id_revision_key" UNIQUE ("program_id", "revision"),
  CONSTRAINT "funding_program_versions_id_program_id_key" UNIQUE ("id", "program_id"),
  CONSTRAINT "funding_program_versions_revision" CHECK (revision >= 1),
  CONSTRAINT "funding_program_versions_release" CHECK (state = 'draft' OR published_at IS NOT NULL),
  CONSTRAINT "funding_program_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "funding_program_versions_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "funding_programs" ("id"),
  CONSTRAINT "funding_program_versions_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "funding_program_versions" IS 'Published eligibility and funding terms';

CREATE TABLE "funding_opportunities" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "program_id" uuid NOT NULL,
  "funder_id" uuid NOT NULL,
  "reference" text NOT NULL,
  "title" text NOT NULL,
  "opens_on" date,
  "deadline" date,
  "state" text NOT NULL,
  "source_id" uuid,
  "program_version_id" uuid NOT NULL,
  CONSTRAINT "funding_opportunities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_opportunities_funder_id_reference_key" UNIQUE ("funder_id", "reference"),
  CONSTRAINT "funding_opportunities_state_allowed" CHECK (state IN ('planned', 'open', 'closed', 'withdrawn')),
  CONSTRAINT "funding_opportunities_program_version" FOREIGN KEY ("program_version_id", "program_id") REFERENCES "funding_program_versions" ("id", "program_id"),
  CONSTRAINT "funding_opportunities_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "funding_programs" ("id"),
  CONSTRAINT "funding_opportunities_funder_id_fkey" FOREIGN KEY ("funder_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "funding_opportunities_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "funding_opportunities_program_version_id_fkey" FOREIGN KEY ("program_version_id") REFERENCES "funding_program_versions" ("id")
);
COMMENT ON TABLE "funding_opportunities" IS 'Funder opportunity and application window';

CREATE TABLE "geographic_area_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "area_id" uuid NOT NULL,
  "source" text NOT NULL,
  "vintage" text NOT NULL,
  "name" text NOT NULL,
  "boundary_asset_id" uuid,
  "valid_from" date NOT NULL,
  "valid_to" date,
  CONSTRAINT "geographic_area_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "geographic_area_versions_area_id_source_vintage_key" UNIQUE ("area_id", "source", "vintage"),
  CONSTRAINT "geographic_area_versions_area_id_id_key" UNIQUE ("area_id", "id"),
  CONSTRAINT "geographic_area_versions_date_order" CHECK (valid_to IS NULL OR valid_to > valid_from),
  CONSTRAINT "geographic_area_versions_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "geographic_areas" ("id"),
  CONSTRAINT "geographic_area_versions_boundary_asset_id_fkey" FOREIGN KEY ("boundary_asset_id") REFERENCES "assets" ("id")
);
COMMENT ON TABLE "geographic_area_versions" IS 'Historical boundary and source vintage for a stable area';

CREATE TABLE "geographic_profiles" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "area_id" uuid NOT NULL,
  "source" text NOT NULL,
  "reference_period" text NOT NULL,
  "retrieved_at" timestamptz NOT NULL,
  "indicators" jsonb NOT NULL,
  "source_id" uuid,
  CONSTRAINT "geographic_profiles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "geographic_profiles_area_id_source_reference_period__476700e6f0" UNIQUE ("area_id", "source", "reference_period", "retrieved_at"),
  CONSTRAINT "geographic_profiles_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "geographic_areas" ("id"),
  CONSTRAINT "geographic_profiles_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "geographic_profiles" IS 'Historical sourced community demographic indicators';

CREATE TABLE "grading_policies" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "name" text NOT NULL,
  CONSTRAINT "grading_policies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "grading_policies_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "grading_policies" IS 'Reusable calculation policy';

CREATE TABLE "grading_scales" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "name" text NOT NULL,
  "kind" text NOT NULL,
  CONSTRAINT "grading_scales_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "grading_scales_kind_allowed" CHECK (kind IN ('points', 'percentage', 'letter', 'pass_fail', 'proficiency', 'rubric', 'qualitative')),
  CONSTRAINT "grading_scales_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "grading_scales" IS 'Reusable scale definition';

CREATE TABLE "grading_scale_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "scale_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "rules" jsonb NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "grading_scale_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "grading_scale_versions_scale_id_revision_key" UNIQUE ("scale_id", "revision"),
  CONSTRAINT "grading_scale_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "grading_scale_versions_scale_id_fkey" FOREIGN KEY ("scale_id") REFERENCES "grading_scales" ("id")
);
COMMENT ON TABLE "grading_scale_versions" IS 'Immutable interpretation rules';

CREATE TABLE "grading_policy_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "policy_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "scale_version_id" uuid,
  "rules" jsonb NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "grading_policy_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "grading_policy_versions_policy_id_revision_key" UNIQUE ("policy_id", "revision"),
  CONSTRAINT "grading_policy_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "grading_policy_versions_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "grading_policies" ("id"),
  CONSTRAINT "grading_policy_versions_scale_version_id_fkey" FOREIGN KEY ("scale_version_id") REFERENCES "grading_scale_versions" ("id")
);
COMMENT ON TABLE "grading_policy_versions" IS 'Pinned calculation and rounding rules';

CREATE TABLE "initiatives" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "title" text NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "initiatives_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "initiatives_state_allowed" CHECK (state IN ('planned', 'active', 'completed', 'cancelled')),
  CONSTRAINT "initiatives_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "initiatives" IS 'Coordinated educational objective';

CREATE TABLE "funding_applications" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "opportunity_id" uuid NOT NULL,
  "applicant_id" uuid NOT NULL,
  "initiative_id" uuid,
  "amount" numeric(18,6) NOT NULL,
  "currency" text NOT NULL,
  "state" text NOT NULL,
  "submitted_at" timestamptz,
  CONSTRAINT "funding_applications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_applications_id_opportunity_id_key" UNIQUE ("id", "opportunity_id"),
  CONSTRAINT "funding_applications_id_applicant_id_currency_key" UNIQUE ("id", "applicant_id", "currency"),
  CONSTRAINT "funding_applications_state_allowed" CHECK (state IN ('draft', 'submitted', 'approved', 'denied', 'withdrawn')),
  CONSTRAINT "funding_applications_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "funding_opportunities" ("id"),
  CONSTRAINT "funding_applications_applicant_id_fkey" FOREIGN KEY ("applicant_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "funding_applications_initiative_id_fkey" FOREIGN KEY ("initiative_id") REFERENCES "initiatives" ("id"),
  CONSTRAINT "funding_applications_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code")
);
COMMENT ON TABLE "funding_applications" IS 'Requested funding for an organization or initiative';

CREATE TABLE "funding_awards" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "program_id" uuid NOT NULL,
  "recipient_id" uuid NOT NULL,
  "amount" numeric(18,6) NOT NULL,
  "currency" text NOT NULL,
  "terms" jsonb NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "state" text NOT NULL,
  "application_id" uuid,
  "program_version_id" uuid NOT NULL,
  CONSTRAINT "funding_awards_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_awards_id_currency_key" UNIQUE ("id", "currency"),
  CONSTRAINT "funding_awards_id_application_id_key" UNIQUE ("id", "application_id"),
  CONSTRAINT "funding_awards_state_allowed" CHECK (state IN ('pending', 'active', 'completed', 'revoked')),
  CONSTRAINT "funding_awards_program_version" FOREIGN KEY ("program_version_id", "program_id") REFERENCES "funding_program_versions" ("id", "program_id"),
  CONSTRAINT "funding_awards_application_context" FOREIGN KEY ("application_id", "recipient_id", "currency") REFERENCES "funding_applications" ("id", "applicant_id", "currency"),
  CONSTRAINT "funding_awards_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "funding_programs" ("id"),
  CONSTRAINT "funding_awards_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "funding_awards_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code"),
  CONSTRAINT "funding_awards_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "funding_applications" ("id"),
  CONSTRAINT "funding_awards_program_version_id_fkey" FOREIGN KEY ("program_version_id") REFERENCES "funding_program_versions" ("id")
);
COMMENT ON TABLE "funding_awards" IS 'Award terms';

CREATE TABLE "item_banks" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "name" text NOT NULL,
  CONSTRAINT "item_banks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "item_banks_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "item_banks" IS 'Reusable assessment item collection';

CREATE TABLE "assessment_items" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "bank_id" uuid NOT NULL,
  "kind" text NOT NULL,
  CONSTRAINT "assessment_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assessment_items_kind_allowed" CHECK (kind IN ('single_choice', 'multiple_choice', 'text', 'numeric', 'file', 'practical', 'other')),
  CONSTRAINT "assessment_items_bank_id_fkey" FOREIGN KEY ("bank_id") REFERENCES "item_banks" ("id")
);
COMMENT ON TABLE "assessment_items" IS 'Stable assessment item';

CREATE TABLE "item_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "item_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "prompt" jsonb NOT NULL,
  "max_points" numeric(18,6) NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "item_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "item_versions_item_id_revision_key" UNIQUE ("item_id", "revision"),
  CONSTRAINT "item_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "item_versions_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "assessment_items" ("id")
);
COMMENT ON TABLE "item_versions" IS 'Versioned prompt and maximum score';

CREATE TABLE "assessment_version_items" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "assessment_version_id" uuid NOT NULL,
  "item_version_id" uuid NOT NULL,
  "position" integer NOT NULL,
  "group_id" uuid,
  CONSTRAINT "assessment_version_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assessment_version_items_assessment_version_id_position_key" UNIQUE ("assessment_version_id", "position"),
  CONSTRAINT "assessment_version_items_group_same_version" FOREIGN KEY ("assessment_version_id", "group_id") REFERENCES "assessment_form_groups" ("assessment_version_id", "id"),
  CONSTRAINT "assessment_version_items_assessment_version_id_fkey" FOREIGN KEY ("assessment_version_id") REFERENCES "assessment_versions" ("id"),
  CONSTRAINT "assessment_version_items_item_version_id_fkey" FOREIGN KEY ("item_version_id") REFERENCES "item_versions" ("id"),
  CONSTRAINT "assessment_version_items_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "assessment_form_groups" ("id")
);
COMMENT ON TABLE "assessment_version_items" IS 'Pinned ordered item selection';

CREATE TABLE "item_secure_keys" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "item_version_id" uuid NOT NULL,
  "scoring_key" jsonb NOT NULL,
  CONSTRAINT "item_secure_keys_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "item_secure_keys_item_version_id_key" UNIQUE ("item_version_id"),
  CONSTRAINT "item_secure_keys_item_version_id_fkey" FOREIGN KEY ("item_version_id") REFERENCES "item_versions" ("id")
);
COMMENT ON TABLE "item_secure_keys" IS 'Restricted scoring material';

CREATE TABLE "lessons" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "unit_id" uuid NOT NULL,
  "title" text NOT NULL,
  "position" integer NOT NULL,
  CONSTRAINT "lessons_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "lessons_unit_id_position_key" UNIQUE ("unit_id", "position"),
  CONSTRAINT "lessons_unit_id_fkey" FOREIGN KEY ("unit_id") REFERENCES "course_units" ("id")
);
COMMENT ON TABLE "lessons" IS 'Ordered lesson';

CREATE TABLE "activities" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "lesson_id" uuid NOT NULL,
  "title" text NOT NULL,
  "kind" text NOT NULL,
  "position" integer NOT NULL,
  "configuration" jsonb NOT NULL,
  CONSTRAINT "activities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "activities_lesson_id_position_key" UNIQUE ("lesson_id", "position"),
  CONSTRAINT "activities_kind_allowed" CHECK (kind IN ('reading', 'video', 'exercise', 'discussion', 'project', 'practice', 'other')),
  CONSTRAINT "activities_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons" ("id")
);
COMMENT ON TABLE "activities" IS 'Learning task definition';

CREATE TABLE "activity_assets" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "activity_id" uuid NOT NULL,
  "asset_id" uuid NOT NULL,
  "position" integer NOT NULL,
  CONSTRAINT "activity_assets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "activity_assets_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities" ("id"),
  CONSTRAINT "activity_assets_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets" ("id")
);
COMMENT ON TABLE "activity_assets" IS 'Resources attached to activity';

CREATE TABLE "activity_competencies" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "activity_id" uuid NOT NULL,
  "competency_version_id" uuid NOT NULL,
  CONSTRAINT "activity_competencies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "activity_competencies_activity_id_competency_version_id_key" UNIQUE ("activity_id", "competency_version_id"),
  CONSTRAINT "activity_competencies_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities" ("id"),
  CONSTRAINT "activity_competencies_competency_version_id_fkey" FOREIGN KEY ("competency_version_id") REFERENCES "competency_versions" ("id")
);
COMMENT ON TABLE "activity_competencies" IS 'Objective alignment';

CREATE TABLE "curriculum_external_refs" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "import_id" uuid NOT NULL,
  "external_key" text NOT NULL,
  "course_version_id" uuid,
  "lesson_id" uuid,
  "activity_id" uuid,
  CONSTRAINT "curriculum_external_refs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "curriculum_external_refs_import_id_external_key_key" UNIQUE ("import_id", "external_key"),
  CONSTRAINT "curriculum_external_refs_one_target" CHECK (num_nonnulls(course_version_id, lesson_id, activity_id) = 1),
  CONSTRAINT "curriculum_external_refs_import_id_fkey" FOREIGN KEY ("import_id") REFERENCES "curriculum_imports" ("id"),
  CONSTRAINT "curriculum_external_refs_course_version_id_fkey" FOREIGN KEY ("course_version_id") REFERENCES "course_versions" ("id"),
  CONSTRAINT "curriculum_external_refs_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons" ("id"),
  CONSTRAINT "curriculum_external_refs_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities" ("id")
);
COMMENT ON TABLE "curriculum_external_refs" IS 'External course/version/lesson/activity identifiers with typed endpoints';

CREATE TABLE "networks" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "name" text NOT NULL,
  "status" text NOT NULL,
  CONSTRAINT "networks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "networks_status_allowed" CHECK (status IN ('draft', 'active', 'retired')),
  CONSTRAINT "networks_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "networks" IS 'Named governed collaboration';

CREATE TABLE "operations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operator_id" uuid NOT NULL,
  "name" text NOT NULL,
  "kind" text NOT NULL,
  "status" text NOT NULL,
  CONSTRAINT "operations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "operations_id_operator_id_key" UNIQUE ("id", "operator_id"),
  CONSTRAINT "operations_kind_allowed" CHECK (kind IN ('school', 'community_learning', 'workforce_training', 'adult_learning', 'youth_learning', 'online_learning', 'other')),
  CONSTRAINT "operations_status_allowed" CHECK (status IN ('proposed', 'authorized', 'active', 'suspended', 'closed')),
  CONSTRAINT "operations_operator_id_fkey" FOREIGN KEY ("operator_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "operations" IS 'Accountable educational operation';

CREATE TABLE "academic_years" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid NOT NULL,
  "name" text NOT NULL,
  "starts_on" date NOT NULL,
  "ends_on" date NOT NULL,
  CONSTRAINT "academic_years_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "academic_years_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id")
);
COMMENT ON TABLE "academic_years" IS 'Formal academic period';

CREATE TABLE "academic_terms" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "year_id" uuid NOT NULL,
  "name" text NOT NULL,
  "starts_on" date NOT NULL,
  "ends_on" date NOT NULL,
  CONSTRAINT "academic_terms_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "academic_terms_year_id_fkey" FOREIGN KEY ("year_id") REFERENCES "academic_years" ("id")
);
COMMENT ON TABLE "academic_terms" IS 'Subperiod of academic year';

CREATE TABLE "calendars" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid NOT NULL,
  "name" text NOT NULL,
  "timezone" text NOT NULL,
  CONSTRAINT "calendars_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "calendars_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id")
);
COMMENT ON TABLE "calendars" IS 'Shared scheduling context';

CREATE TABLE "grading_periods" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "term_id" uuid NOT NULL,
  "code" text NOT NULL,
  "title" text NOT NULL,
  "starts_on" date NOT NULL,
  "ends_on" date NOT NULL,
  "posting_opens_at" timestamptz,
  "posting_closes_at" timestamptz,
  CONSTRAINT "grading_periods_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "grading_periods_term_id_code_key" UNIQUE ("term_id", "code"),
  CONSTRAINT "grading_periods_date_order" CHECK (ends_on >= starts_on),
  CONSTRAINT "grading_periods_posting_order" CHECK (posting_opens_at IS NULL OR posting_closes_at IS NULL OR posting_closes_at > posting_opens_at),
  CONSTRAINT "grading_periods_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "academic_terms" ("id")
);
COMMENT ON TABLE "grading_periods" IS 'Optional reporting period within an academic term';

CREATE TABLE "graduation_requirements" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "graduation_requirements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "graduation_requirements_operation_id_revision_key" UNIQUE ("operation_id", "revision"),
  CONSTRAINT "graduation_requirements_id_operation_id_key" UNIQUE ("id", "operation_id"),
  CONSTRAINT "graduation_requirements_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "graduation_requirements_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id")
);
COMMENT ON TABLE "graduation_requirements" IS 'Versioned graduation policy';

CREATE TABLE "operation_authorities" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid NOT NULL,
  "organization_id" uuid NOT NULL,
  "role" text NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "operation_authorities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "operation_authorities_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "operation_authorities_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "operation_authorities" IS 'Institutional responsibility assignment';

CREATE TABLE "operation_capabilities" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid NOT NULL,
  "capability_id" uuid NOT NULL,
  "capability_code" text NOT NULL,
  "enabled" boolean NOT NULL,
  CONSTRAINT "operation_capabilities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "operation_capabilities_operation_id_capability_id_key" UNIQUE ("operation_id", "capability_id"),
  CONSTRAINT "operation_capabilities_id_operation_id_capability_co_80a9b9f9d0" UNIQUE ("id", "operation_id", "capability_code", "enabled"),
  CONSTRAINT "operation_capabilities_code" FOREIGN KEY ("capability_id", "capability_code") REFERENCES "capabilities" ("id", "code"),
  CONSTRAINT "operation_capabilities_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "operation_capabilities_capability_id_fkey" FOREIGN KEY ("capability_id") REFERENCES "capabilities" ("id")
);
COMMENT ON TABLE "operation_capabilities" IS 'Capability activation independent of approval';

CREATE TABLE "permissions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "code" text NOT NULL,
  CONSTRAINT "permissions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "permissions_code_key" UNIQUE ("code")
);
COMMENT ON TABLE "permissions" IS 'Controlled action vocabulary';

CREATE TABLE "persons" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "given_name" text NOT NULL,
  "family_name" text NOT NULL,
  "preferred_name" text,
  "status" text NOT NULL,
  CONSTRAINT "persons_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "persons_status_allowed" CHECK (status IN ('active', 'inactive', 'anonymized'))
);
COMMENT ON TABLE "persons" IS 'Canonical legal identity';

CREATE TABLE "academic_student_records" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "institution_id" uuid NOT NULL,
  "student_number" text NOT NULL,
  "status" text NOT NULL,
  CONSTRAINT "academic_student_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "academic_student_records_institution_id_student_number_key" UNIQUE ("institution_id", "student_number"),
  CONSTRAINT "academic_student_records_id_person_id_key" UNIQUE ("id", "person_id"),
  CONSTRAINT "academic_student_records_status_allowed" CHECK (status IN ('active', 'inactive', 'graduated', 'withdrawn')),
  CONSTRAINT "academic_student_records_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "academic_student_records_institution_id_fkey" FOREIGN KEY ("institution_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "academic_student_records" IS 'Institution-specific student record';

CREATE TABLE "academic_recognition_decisions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "student_record_id" uuid NOT NULL,
  "course_version_id" uuid,
  "evidence_id" uuid NOT NULL,
  "decided_by" uuid NOT NULL,
  "kind" text NOT NULL,
  "state" text NOT NULL,
  "decided_at" timestamptz NOT NULL,
  "reason" text NOT NULL,
  CONSTRAINT "academic_recognition_decisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "academic_recognition_decisions_kind_allowed" CHECK (kind IN ('prior_learning', 'transfer', 'substitution', 'waiver')),
  CONSTRAINT "academic_recognition_decisions_state_allowed" CHECK (state IN ('approved', 'denied', 'revoked')),
  CONSTRAINT "academic_recognition_decisions_student_record_id_fkey" FOREIGN KEY ("student_record_id") REFERENCES "academic_student_records" ("id"),
  CONSTRAINT "academic_recognition_decisions_course_version_id_fkey" FOREIGN KEY ("course_version_id") REFERENCES "course_versions" ("id"),
  CONSTRAINT "academic_recognition_decisions_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "academic_recognition_decisions_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "academic_recognition_decisions" IS 'Authorized prior learning, transfer credit or substitution decision';

CREATE TABLE "academic_record_issuances" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "student_record_id" uuid NOT NULL,
  "issuer_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "operation_capability_id" uuid NOT NULL,
  "capability_code" text NOT NULL,
  "capability_enabled" boolean NOT NULL,
  "kind" text NOT NULL,
  "snapshot" jsonb NOT NULL,
  "issued_at" timestamptz NOT NULL,
  "supersedes_id" uuid,
  "gpa_policy_id" uuid,
  "grading_period_id" uuid,
  CONSTRAINT "academic_record_issuances_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "academic_record_issuances_supersedes_id_key" UNIQUE ("supersedes_id"),
  CONSTRAINT "academic_record_issuances_kind_allowed" CHECK (kind IN ('transcript', 'report_card', 'diploma')),
  CONSTRAINT "academic_record_issuances_capability" CHECK (capability_code = 'institutional_academic_record' AND capability_enabled = true),
  CONSTRAINT "academic_record_issuances_capability_fk" FOREIGN KEY ("operation_capability_id", "operation_id", "capability_code", "capability_enabled") REFERENCES "operation_capabilities" ("id", "operation_id", "capability_code", "enabled"),
  CONSTRAINT "academic_record_issuances_issuer_operator" FOREIGN KEY ("operation_id", "issuer_id") REFERENCES "operations" ("id", "operator_id"),
  CONSTRAINT "academic_record_issuances_student_record_id_fkey" FOREIGN KEY ("student_record_id") REFERENCES "academic_student_records" ("id"),
  CONSTRAINT "academic_record_issuances_issuer_id_fkey" FOREIGN KEY ("issuer_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "academic_record_issuances_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "academic_record_issuances_operation_capability_id_fkey" FOREIGN KEY ("operation_capability_id") REFERENCES "operation_capabilities" ("id"),
  CONSTRAINT "academic_record_issuances_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "academic_record_issuances" ("id"),
  CONSTRAINT "academic_record_issuances_gpa_policy_id_fkey" FOREIGN KEY ("gpa_policy_id") REFERENCES "academic_gpa_policies" ("id"),
  CONSTRAINT "academic_record_issuances_grading_period_id_fkey" FOREIGN KEY ("grading_period_id") REFERENCES "grading_periods" ("id")
);
COMMENT ON TABLE "academic_record_issuances" IS 'Immutable transcript/report card/diploma';

CREATE TABLE "accommodations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "details" jsonb NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "accommodations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "accommodations_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "accommodations_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id")
);
COMMENT ON TABLE "accommodations" IS 'Approved learner accommodations';

CREATE TABLE "account_person_grants" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "account_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "grant_kind" text NOT NULL,
  "purpose" text,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "revoked_at" timestamptz,
  CONSTRAINT "account_person_grants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "account_person_grants_id_account_id_person_id_key" UNIQUE ("id", "account_id", "person_id"),
  CONSTRAINT "account_person_grants_id_account_id_person_id_grant_kind_key" UNIQUE ("id", "account_id", "person_id", "grant_kind"),
  CONSTRAINT "account_person_grants_grant_kind_allowed" CHECK (grant_kind IN ('self', 'delegated_representation')),
  CONSTRAINT "account_person_grants_valid_period" CHECK (valid_to IS NULL OR valid_to > valid_from),
  CONSTRAINT "account_person_grants_purpose" CHECK ((grant_kind = 'self' AND purpose IS NULL) OR (grant_kind = 'delegated_representation' AND purpose IS NOT NULL AND valid_to IS NOT NULL)),
  CONSTRAINT "account_person_grants_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts" ("id"),
  CONSTRAINT "account_person_grants_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "account_person_grants" IS 'Explicit account access to person context';

CREATE TABLE "asset_rights_grants" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "asset_id" uuid NOT NULL,
  "grantee_id" uuid NOT NULL,
  "purpose" text NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "evidence_id" uuid,
  "revoked_at" timestamptz,
  "revoked_by" uuid,
  CONSTRAINT "asset_rights_grants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "asset_rights_grants_purpose_allowed" CHECK (purpose IN ('instruction', 'website', 'marketing', 'distribution')),
  CONSTRAINT "asset_rights_grants_revocation_actor" CHECK ((revoked_at IS NULL) = (revoked_by IS NULL)),
  CONSTRAINT "asset_rights_grants_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets" ("id"),
  CONSTRAINT "asset_rights_grants_grantee_id_fkey" FOREIGN KEY ("grantee_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "asset_rights_grants_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "asset_rights_grants_revoked_by_fkey" FOREIGN KEY ("revoked_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "asset_rights_grants" IS 'Explicit authorization for distribution and use of a content asset';

CREATE TABLE "availability_windows" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz NOT NULL,
  CONSTRAINT "availability_windows_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "availability_windows_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "availability_windows" IS 'Staff availability';

CREATE TABLE "communication_preferences" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "channel" text NOT NULL,
  "purpose" text NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "communication_preferences_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "communication_preferences_person_id_channel_purpose_key" UNIQUE ("person_id", "channel", "purpose"),
  CONSTRAINT "communication_preferences_state_allowed" CHECK (state IN ('opted_in', 'opted_out')),
  CONSTRAINT "communication_preferences_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "communication_preferences" IS 'Channel preferences and suppression';

CREATE TABLE "conference_series" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid NOT NULL,
  "organizer_id" uuid NOT NULL,
  "title" text NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "conference_series_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "conference_series_state_allowed" CHECK (state IN ('draft', 'published', 'closed', 'cancelled')),
  CONSTRAINT "conference_series_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "conference_series_organizer_id_fkey" FOREIGN KEY ("organizer_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "conference_series" IS 'Booking context';

CREATE TABLE "course_adoptions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid NOT NULL,
  "course_version_id" uuid NOT NULL,
  "license_id" uuid,
  "approved_by" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "course_adoptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "course_adoptions_same_key_no_overlap" EXCLUDE USING gist ("operation_id" WITH =, "course_version_id" WITH =, tstzrange(valid_from, valid_to, '[)') WITH &&),
  CONSTRAINT "course_adoptions_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "course_adoptions_course_version_id_fkey" FOREIGN KEY ("course_version_id") REFERENCES "course_versions" ("id"),
  CONSTRAINT "course_adoptions_license_id_fkey" FOREIGN KEY ("license_id") REFERENCES "content_licenses" ("id"),
  CONSTRAINT "course_adoptions_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "course_adoptions" IS 'Institutional approved curriculum adoption';

CREATE TABLE "credential_issuances" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "credential_version_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "issued_by" uuid NOT NULL,
  "issued_at" timestamptz NOT NULL,
  "snapshot" jsonb NOT NULL,
  "revoked_at" timestamptz,
  "issuer_id" uuid NOT NULL,
  "verification_code" text NOT NULL,
  "supersedes_id" uuid,
  "revoked_by" uuid,
  "revocation_reason" text,
  "expires_at" timestamptz,
  CONSTRAINT "credential_issuances_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "credential_issuances_verification_code_key" UNIQUE ("verification_code"),
  CONSTRAINT "credential_issuances_supersedes_id_key" UNIQUE ("supersedes_id"),
  CONSTRAINT "credential_issuances_revocation_evidence" CHECK ((revoked_at IS NULL AND revoked_by IS NULL AND revocation_reason IS NULL) OR (revoked_at IS NOT NULL AND revoked_by IS NOT NULL AND revocation_reason IS NOT NULL)),
  CONSTRAINT "credential_issuances_expiry_order" CHECK (expires_at IS NULL OR expires_at > issued_at),
  CONSTRAINT "credential_issuances_no_self" CHECK (supersedes_id IS NULL OR supersedes_id <> id),
  CONSTRAINT "credential_issuances_credential_version_id_fkey" FOREIGN KEY ("credential_version_id") REFERENCES "credential_versions" ("id"),
  CONSTRAINT "credential_issuances_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "credential_issuances_issued_by_fkey" FOREIGN KEY ("issued_by") REFERENCES "persons" ("id"),
  CONSTRAINT "credential_issuances_issuer_id_fkey" FOREIGN KEY ("issuer_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "credential_issuances_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "credential_issuances" ("id"),
  CONSTRAINT "credential_issuances_revoked_by_fkey" FOREIGN KEY ("revoked_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "credential_issuances" IS 'Issued credential snapshot';

CREATE TABLE "credential_artifacts" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "issuance_id" uuid NOT NULL,
  "document_version_id" uuid NOT NULL,
  "format" text NOT NULL,
  CONSTRAINT "credential_artifacts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "credential_artifacts_issuance_id_format_document_version_id_key" UNIQUE ("issuance_id", "format", "document_version_id"),
  CONSTRAINT "credential_artifacts_issuance_id_fkey" FOREIGN KEY ("issuance_id") REFERENCES "credential_issuances" ("id"),
  CONSTRAINT "credential_artifacts_document_version_id_fkey" FOREIGN KEY ("document_version_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "credential_artifacts" IS 'Immutable rendered artifact of issued learning credential';

CREATE TABLE "curriculum_pack_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "pack_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "state" text NOT NULL,
  "approved_by" uuid,
  CONSTRAINT "curriculum_pack_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "curriculum_pack_versions_pack_id_revision_key" UNIQUE ("pack_id", "revision"),
  CONSTRAINT "curriculum_pack_versions_state_allowed" CHECK (state IN ('draft', 'in_review', 'published', 'retired')),
  CONSTRAINT "curriculum_pack_versions_pack_id_fkey" FOREIGN KEY ("pack_id") REFERENCES "curriculum_packs" ("id"),
  CONSTRAINT "curriculum_pack_versions_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "curriculum_pack_versions" IS 'Published curriculum bundle';

CREATE TABLE "curriculum_pack_adoptions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "pack_version_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "academic_year_id" uuid,
  "approved_by" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "curriculum_pack_adoptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "curriculum_pack_adoptions_pack_version_id_fkey" FOREIGN KEY ("pack_version_id") REFERENCES "curriculum_pack_versions" ("id"),
  CONSTRAINT "curriculum_pack_adoptions_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "curriculum_pack_adoptions_academic_year_id_fkey" FOREIGN KEY ("academic_year_id") REFERENCES "academic_years" ("id"),
  CONSTRAINT "curriculum_pack_adoptions_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "curriculum_pack_adoptions" IS 'Institutional adoption of a published bundle';

CREATE TABLE "curriculum_pack_courses" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "pack_version_id" uuid NOT NULL,
  "course_version_id" uuid NOT NULL,
  "position" integer NOT NULL,
  CONSTRAINT "curriculum_pack_courses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "curriculum_pack_courses_pack_version_id_course_version_id_key" UNIQUE ("pack_version_id", "course_version_id"),
  CONSTRAINT "curriculum_pack_courses_pack_version_id_position_key" UNIQUE ("pack_version_id", "position"),
  CONSTRAINT "curriculum_pack_courses_pack_version_id_fkey" FOREIGN KEY ("pack_version_id") REFERENCES "curriculum_pack_versions" ("id"),
  CONSTRAINT "curriculum_pack_courses_course_version_id_fkey" FOREIGN KEY ("course_version_id") REFERENCES "course_versions" ("id")
);
COMMENT ON TABLE "curriculum_pack_courses" IS 'Pinned course in a curriculum bundle';

CREATE TABLE "custody_holds" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "dependent_id" uuid NOT NULL,
  "recorded_by" uuid NOT NULL,
  "reason" text NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "custody_holds_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "custody_holds_dependent_id_fkey" FOREIGN KEY ("dependent_id") REFERENCES "persons" ("id"),
  CONSTRAINT "custody_holds_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "custody_holds" IS 'Restricted custody restrictions';

CREATE TABLE "equipment_events" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "equipment_id" uuid NOT NULL,
  "actor_id" uuid NOT NULL,
  "kind" text NOT NULL,
  "occurred_at" timestamptz NOT NULL,
  "details" jsonb NOT NULL,
  CONSTRAINT "equipment_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "equipment_events_kind_allowed" CHECK (kind IN ('acquired', 'assigned', 'returned', 'serviced', 'transferred', 'retired')),
  CONSTRAINT "equipment_events_equipment_id_fkey" FOREIGN KEY ("equipment_id") REFERENCES "equipment_assets" ("id"),
  CONSTRAINT "equipment_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "equipment_events" IS 'Equipment custody, service or transfer evidence';

CREATE TABLE "funding_budget_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "award_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "state" text NOT NULL,
  "approved_by" uuid,
  CONSTRAINT "funding_budget_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_budget_versions_award_id_revision_key" UNIQUE ("award_id", "revision"),
  CONSTRAINT "funding_budget_versions_id_award_id_key" UNIQUE ("id", "award_id"),
  CONSTRAINT "funding_budget_versions_state_allowed" CHECK (state IN ('draft', 'approved', 'superseded')),
  CONSTRAINT "funding_budget_versions_award_id_fkey" FOREIGN KEY ("award_id") REFERENCES "funding_awards" ("id"),
  CONSTRAINT "funding_budget_versions_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "funding_budget_versions" IS 'Approved award budget and spending limits';

CREATE TABLE "funding_budget_lines" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "budget_version_id" uuid NOT NULL,
  "category" text NOT NULL,
  "limit_amount" numeric(18,6) NOT NULL,
  "cost_group" text NOT NULL,
  CONSTRAINT "funding_budget_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_budget_lines_budget_version_id_category_key" UNIQUE ("budget_version_id", "category"),
  CONSTRAINT "funding_budget_lines_id_budget_version_id_key" UNIQUE ("id", "budget_version_id"),
  CONSTRAINT "funding_budget_lines_budget_version_id_fkey" FOREIGN KEY ("budget_version_id") REFERENCES "funding_budget_versions" ("id"),
  CONSTRAINT "funding_budget_lines_cost_group_fkey" FOREIGN KEY ("cost_group") REFERENCES "funding_cost_groups" ("code")
);
COMMENT ON TABLE "funding_budget_lines" IS 'Eligible category and limit in award budget';

CREATE TABLE "funding_spending_limits" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "budget_version_id" uuid NOT NULL,
  "award_id" uuid NOT NULL,
  "cost_group" text NOT NULL,
  "basis" text NOT NULL,
  "maximum_fraction" numeric(18,6),
  "maximum_amount" numeric(18,6),
  "source_id" uuid NOT NULL,
  CONSTRAINT "funding_spending_limits_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_spending_limits_award_id_cost_group_basis_key" UNIQUE ("award_id", "cost_group", "basis"),
  CONSTRAINT "funding_spending_limits_basis" CHECK ((basis = 'absolute' AND maximum_amount IS NOT NULL AND maximum_amount >= 0 AND maximum_fraction IS NULL) OR (basis <> 'absolute' AND maximum_fraction IS NOT NULL AND maximum_fraction BETWEEN 0 AND 1 AND maximum_amount IS NULL)),
  CONSTRAINT "funding_spending_limits_basis_allowed" CHECK (basis IN ('award_total', 'eligible_spend', 'absolute')),
  CONSTRAINT "funding_spending_limits_budget_award" FOREIGN KEY ("budget_version_id", "award_id") REFERENCES "funding_budget_versions" ("id", "award_id"),
  CONSTRAINT "funding_spending_limits_budget_version_id_fkey" FOREIGN KEY ("budget_version_id") REFERENCES "funding_budget_versions" ("id"),
  CONSTRAINT "funding_spending_limits_award_id_fkey" FOREIGN KEY ("award_id") REFERENCES "funding_awards" ("id"),
  CONSTRAINT "funding_spending_limits_cost_group_fkey" FOREIGN KEY ("cost_group") REFERENCES "funding_cost_groups" ("code"),
  CONSTRAINT "funding_spending_limits_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "funding_spending_limits" IS 'Approved budget cost group proportional or absolute limit';

CREATE TABLE "graduation_decisions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "student_record_id" uuid NOT NULL,
  "requirement_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "operation_capability_id" uuid NOT NULL,
  "capability_code" text NOT NULL,
  "capability_enabled" boolean NOT NULL,
  "actor_id" uuid NOT NULL,
  "decision" text NOT NULL,
  "decided_at" timestamptz NOT NULL,
  "supersedes_id" uuid,
  "is_current" boolean NOT NULL DEFAULT true,
  CONSTRAINT "graduation_decisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "graduation_decisions_supersedes_id_key" UNIQUE ("supersedes_id"),
  CONSTRAINT "graduation_decisions_student_record_id_requirement_id_id_key" UNIQUE ("student_record_id", "requirement_id", "id"),
  CONSTRAINT "graduation_decisions_not_self_superseding" CHECK (supersedes_id IS NULL OR supersedes_id <> id),
  CONSTRAINT "graduation_decisions_predecessor_same_key" FOREIGN KEY ("student_record_id", "requirement_id", "supersedes_id") REFERENCES "graduation_decisions" ("student_record_id", "requirement_id", "id"),
  CONSTRAINT "graduation_decisions_decision_allowed" CHECK (decision IN ('approved', 'denied', 'deferred')),
  CONSTRAINT "graduation_decisions_requirement_operation" FOREIGN KEY ("requirement_id", "operation_id") REFERENCES "graduation_requirements" ("id", "operation_id"),
  CONSTRAINT "graduation_decisions_capability" CHECK (capability_code = 'institutional_academic_record' AND capability_enabled = true),
  CONSTRAINT "graduation_decisions_capability_fk" FOREIGN KEY ("operation_capability_id", "operation_id", "capability_code", "capability_enabled") REFERENCES "operation_capabilities" ("id", "operation_id", "capability_code", "enabled"),
  CONSTRAINT "graduation_decisions_student_record_id_fkey" FOREIGN KEY ("student_record_id") REFERENCES "academic_student_records" ("id"),
  CONSTRAINT "graduation_decisions_requirement_id_fkey" FOREIGN KEY ("requirement_id") REFERENCES "graduation_requirements" ("id"),
  CONSTRAINT "graduation_decisions_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "graduation_decisions_operation_capability_id_fkey" FOREIGN KEY ("operation_capability_id") REFERENCES "operation_capabilities" ("id"),
  CONSTRAINT "graduation_decisions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id"),
  CONSTRAINT "graduation_decisions_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "graduation_decisions" ("id")
);
COMMENT ON TABLE "graduation_decisions" IS 'Graduation determination';

CREATE TABLE "guardian_authorities" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "guardian_id" uuid NOT NULL,
  "dependent_id" uuid NOT NULL,
  "scope" jsonb NOT NULL,
  "verified_by" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "revoked_at" timestamptz,
  CONSTRAINT "guardian_authorities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "guardian_authorities_guardian_id_fkey" FOREIGN KEY ("guardian_id") REFERENCES "persons" ("id"),
  CONSTRAINT "guardian_authorities_dependent_id_fkey" FOREIGN KEY ("dependent_id") REFERENCES "persons" ("id"),
  CONSTRAINT "guardian_authorities_verified_by_fkey" FOREIGN KEY ("verified_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "guardian_authorities" IS 'Verified guardian authority';

CREATE TABLE "health_profiles" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "details" jsonb NOT NULL,
  CONSTRAINT "health_profiles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "health_profiles_person_id_key" UNIQUE ("person_id"),
  CONSTRAINT "health_profiles_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "health_profiles" IS 'Restricted learner health record';

CREATE TABLE "health_visits" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "actor_id" uuid NOT NULL,
  "occurred_at" timestamptz NOT NULL,
  "details" jsonb NOT NULL,
  CONSTRAINT "health_visits_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "health_visits_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "health_visits_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "health_visits_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "health_visits" IS 'Restricted health event';

CREATE TABLE "household_memberships" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "household_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "household_memberships_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "household_memberships_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households" ("id"),
  CONSTRAINT "household_memberships_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "household_memberships" IS 'Family grouping membership';

CREATE TABLE "incidents" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid NOT NULL,
  "person_id" uuid,
  "reporter_id" uuid NOT NULL,
  "occurred_at" timestamptz NOT NULL,
  "details" jsonb NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "incidents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "incidents_state_allowed" CHECK (state IN ('open', 'under_review', 'resolved', 'closed')),
  CONSTRAINT "incidents_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "incidents_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "incidents_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "incidents" IS 'Restricted incident record';

CREATE TABLE "instructional_capacity_offers" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "availability_id" uuid NOT NULL,
  "capability_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "max_seats" integer NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "instructional_capacity_offers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "instructional_capacity_offers_positive_seats" CHECK (max_seats > 0),
  CONSTRAINT "instructional_capacity_offers_state_allowed" CHECK (state IN ('available', 'closed', 'cancelled')),
  CONSTRAINT "instructional_capacity_offers_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "instructional_capacity_offers_availability_id_fkey" FOREIGN KEY ("availability_id") REFERENCES "availability_windows" ("id"),
  CONSTRAINT "instructional_capacity_offers_capability_id_fkey" FOREIGN KEY ("capability_id") REFERENCES "capabilities" ("id"),
  CONSTRAINT "instructional_capacity_offers_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id")
);
COMMENT ON TABLE "instructional_capacity_offers" IS 'Provider offered capacity in a dated availability window';

CREATE TABLE "instructional_presentations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "lesson_id" uuid NOT NULL,
  "presenter_id" uuid NOT NULL,
  "asset_id" uuid NOT NULL,
  "status" text NOT NULL,
  CONSTRAINT "instructional_presentations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "instructional_presentations_status_allowed" CHECK (status IN ('draft', 'published', 'retired')),
  CONSTRAINT "instructional_presentations_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons" ("id"),
  CONSTRAINT "instructional_presentations_presenter_id_fkey" FOREIGN KEY ("presenter_id") REFERENCES "persons" ("id"),
  CONSTRAINT "instructional_presentations_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets" ("id")
);
COMMENT ON TABLE "instructional_presentations" IS 'Reusable presenter-produced lesson option';

CREATE TABLE "instructional_track_policies" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "course_adoption_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "authoring_enabled" boolean NOT NULL,
  "learner_choice_enabled" boolean NOT NULL,
  "switching_enabled" boolean NOT NULL,
  "practice_enabled" boolean NOT NULL,
  "delivery_enabled" boolean NOT NULL,
  "selection_rules" jsonb NOT NULL,
  "state" text NOT NULL,
  "approved_by" uuid,
  "published_at" timestamptz,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "withdrawn_at" timestamptz,
  "withdrawn_by" uuid,
  "withdrawal_reason" text,
  CONSTRAINT "instructional_track_policies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "instructional_track_policies_course_adoption_id_revision_key" UNIQUE ("course_adoption_id", "revision"),
  CONSTRAINT "instructional_track_policies_id_course_adoption_id_key" UNIQUE ("id", "course_adoption_id"),
  CONSTRAINT "instructional_track_policies_revision" CHECK (revision >= 1),
  CONSTRAINT "instructional_track_policies_period" CHECK (valid_to IS NULL OR valid_to > valid_from),
  CONSTRAINT "instructional_track_policies_publication" CHECK (state = 'draft' OR (approved_by IS NOT NULL AND published_at IS NOT NULL)),
  CONSTRAINT "instructional_track_policies_withdrawal" CHECK ((withdrawn_at IS NULL AND withdrawn_by IS NULL AND withdrawal_reason IS NULL) OR (withdrawn_at IS NOT NULL AND withdrawn_by IS NOT NULL AND withdrawal_reason IS NOT NULL)),
  CONSTRAINT "instructional_track_policies_nonoverlap" EXCLUDE USING gist ("course_adoption_id" WITH =, tstzrange(valid_from, valid_to, '[)') WITH &&) WHERE (state = 'published'),
  CONSTRAINT "instructional_track_policies_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "instructional_track_policies_course_adoption_id_fkey" FOREIGN KEY ("course_adoption_id") REFERENCES "course_adoptions" ("id"),
  CONSTRAINT "instructional_track_policies_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "persons" ("id"),
  CONSTRAINT "instructional_track_policies_withdrawn_by_fkey" FOREIGN KEY ("withdrawn_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "instructional_track_policies" IS 'Published effective-dated instructional choice and delivery policy for an institutional course adoption';

CREATE TABLE "instructional_tracks" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "course_id" uuid NOT NULL,
  "presenter_id" uuid NOT NULL,
  "producer_id" uuid NOT NULL,
  "title" text NOT NULL,
  CONSTRAINT "instructional_tracks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "instructional_tracks_course_id_fkey" FOREIGN KEY ("course_id") REFERENCES "courses" ("id"),
  CONSTRAINT "instructional_tracks_presenter_id_fkey" FOREIGN KEY ("presenter_id") REFERENCES "persons" ("id"),
  CONSTRAINT "instructional_tracks_producer_id_fkey" FOREIGN KEY ("producer_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "instructional_tracks" IS 'Coherent presenter-produced pathway for a course';

CREATE TABLE "instructional_track_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "track_id" uuid NOT NULL,
  "course_version_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "state" text NOT NULL,
  "approved_by" uuid,
  "published_at" timestamptz,
  CONSTRAINT "instructional_track_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "instructional_track_versions_track_id_revision_key" UNIQUE ("track_id", "revision"),
  CONSTRAINT "instructional_track_versions_state_allowed" CHECK (state IN ('draft', 'in_review', 'published', 'retired')),
  CONSTRAINT "instructional_track_versions_track_id_fkey" FOREIGN KEY ("track_id") REFERENCES "instructional_tracks" ("id"),
  CONSTRAINT "instructional_track_versions_course_version_id_fkey" FOREIGN KEY ("course_version_id") REFERENCES "course_versions" ("id"),
  CONSTRAINT "instructional_track_versions_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "instructional_track_versions" IS 'Approved release of a coherent instructional pathway';

CREATE TABLE "instructional_track_presentations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "track_version_id" uuid NOT NULL,
  "presentation_id" uuid NOT NULL,
  "lesson_id" uuid NOT NULL,
  CONSTRAINT "instructional_track_presentations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "instructional_track_presentations_track_version_id_l_722ef1fc3b" UNIQUE ("track_version_id", "lesson_id"),
  CONSTRAINT "instructional_track_presentations_track_version_id_fkey" FOREIGN KEY ("track_version_id") REFERENCES "instructional_track_versions" ("id"),
  CONSTRAINT "instructional_track_presentations_presentation_id_fkey" FOREIGN KEY ("presentation_id") REFERENCES "instructional_presentations" ("id"),
  CONSTRAINT "instructional_track_presentations_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons" ("id")
);
COMMENT ON TABLE "instructional_track_presentations" IS 'Lesson presentation included in a pathway release';

CREATE TABLE "invoices" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "issuer_id" uuid NOT NULL,
  "payer_id" uuid,
  "payer_person_id" uuid,
  "payer_key" text NOT NULL,
  "currency" text NOT NULL,
  "state" text NOT NULL,
  "issued_at" timestamptz,
  CONSTRAINT "invoices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "invoices_id_currency_key" UNIQUE ("id", "currency"),
  CONSTRAINT "invoices_id_currency_issuer_id_payer_key_key" UNIQUE ("id", "currency", "issuer_id", "payer_key"),
  CONSTRAINT "invoices_id_currency_issuer_id_payer_key_state_key" UNIQUE ("id", "currency", "issuer_id", "payer_key", "state"),
  CONSTRAINT "invoices_state_allowed" CHECK (state IN ('draft', 'issued', 'void')),
  CONSTRAINT "invoices_one_payer" CHECK (num_nonnulls(payer_id, payer_person_id) = 1),
  CONSTRAINT "invoices_payer_key" CHECK ((payer_person_id IS NOT NULL AND payer_id IS NULL AND payer_key = 'person:' || payer_person_id::text) OR (payer_id IS NOT NULL AND payer_person_id IS NULL AND payer_key = 'org:' || payer_id::text)),
  CONSTRAINT "invoices_issued_timestamp" CHECK ((state = 'draft' AND issued_at IS NULL) OR (state <> 'draft' AND issued_at IS NOT NULL)),
  CONSTRAINT "invoices_issuer_id_fkey" FOREIGN KEY ("issuer_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "invoices_payer_id_fkey" FOREIGN KEY ("payer_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "invoices_payer_person_id_fkey" FOREIGN KEY ("payer_person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "invoices_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code")
);
COMMENT ON TABLE "invoices" IS 'Receivable from organization or individual';

CREATE TABLE "jurisdiction_profiles" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "jurisdiction_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "profile" jsonb NOT NULL,
  "evidence_id" uuid NOT NULL,
  "reviewer_id" uuid NOT NULL,
  "effective_at" timestamptz NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "jurisdiction_profiles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "jurisdiction_profiles_jurisdiction_id_revision_key" UNIQUE ("jurisdiction_id", "revision"),
  CONSTRAINT "jurisdiction_profiles_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "jurisdiction_profiles_jurisdiction_id_fkey" FOREIGN KEY ("jurisdiction_id") REFERENCES "jurisdictions" ("id"),
  CONSTRAINT "jurisdiction_profiles_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "jurisdiction_profiles_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "jurisdiction_profiles" IS 'Versioned reviewed jurisdiction requirements and source evidence';

CREATE TABLE "learner_competency_decisions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "competency_version_id" uuid NOT NULL,
  "issuer_id" uuid NOT NULL,
  "actor_id" uuid NOT NULL,
  "state" text NOT NULL,
  "decided_at" timestamptz NOT NULL,
  "supersedes_id" uuid,
  "is_current" boolean NOT NULL,
  CONSTRAINT "learner_competency_decisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "learner_competency_decisions_supersedes_id_key" UNIQUE ("supersedes_id"),
  CONSTRAINT "learner_competency_decisions_person_id_competency_ve_17b4294352" UNIQUE ("person_id", "competency_version_id", "issuer_id", "id"),
  CONSTRAINT "learner_competency_decisions_not_self_superseding" CHECK (supersedes_id IS NULL OR supersedes_id <> id),
  CONSTRAINT "learner_competency_decisions_predecessor_same_key" FOREIGN KEY ("person_id", "competency_version_id", "issuer_id", "supersedes_id") REFERENCES "learner_competency_decisions" ("person_id", "competency_version_id", "issuer_id", "id"),
  CONSTRAINT "learner_competency_decisions_state_allowed" CHECK (state IN ('developing', 'proficient', 'mastered', 'revoked')),
  CONSTRAINT "learner_competency_decisions_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "learner_competency_decisions_competency_version_id_fkey" FOREIGN KEY ("competency_version_id") REFERENCES "competency_versions" ("id"),
  CONSTRAINT "learner_competency_decisions_issuer_id_fkey" FOREIGN KEY ("issuer_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "learner_competency_decisions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id"),
  CONSTRAINT "learner_competency_decisions_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "learner_competency_decisions" ("id")
);
COMMENT ON TABLE "learner_competency_decisions" IS 'Cross-Class competency recognition for the learner';

CREATE TABLE "notifications" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "kind" text NOT NULL,
  "payload" jsonb NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "notifications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notifications_kind_allowed" CHECK (kind IN ('announcement', 'reminder', 'message', 'workflow', 'academic', 'safety', 'other')),
  CONSTRAINT "notifications_state_allowed" CHECK (state IN ('unread', 'read', 'archived')),
  CONSTRAINT "notifications_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "notifications" IS 'Recipient notification';

CREATE TABLE "notification_deliveries" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "notification_id" uuid NOT NULL,
  "channel" text NOT NULL,
  "provider_ref" text,
  "state" text NOT NULL,
  "attempted_at" timestamptz NOT NULL,
  CONSTRAINT "notification_deliveries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "notification_deliveries_state_allowed" CHECK (state IN ('queued', 'sent', 'delivered', 'failed', 'suppressed')),
  CONSTRAINT "notification_deliveries_notification_id_fkey" FOREIGN KEY ("notification_id") REFERENCES "notifications" ("id")
);
COMMENT ON TABLE "notification_deliveries" IS 'Notification delivery attempt';

CREATE TABLE "payments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "invoice_id" uuid NOT NULL,
  "provider" text NOT NULL,
  "external_id" text NOT NULL,
  "amount" numeric(18,6) NOT NULL,
  "currency" text NOT NULL,
  "state" text NOT NULL,
  "settled_at" timestamptz,
  "provider_account" text NOT NULL,
  "request_key" uuid NOT NULL,
  CONSTRAINT "payments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payments_provider_provider_account_external_id_key" UNIQUE ("provider", "provider_account", "external_id"),
  CONSTRAINT "payments_invoice_id_request_key_key" UNIQUE ("invoice_id", "request_key"),
  CONSTRAINT "payments_id_invoice_id_currency_key" UNIQUE ("id", "invoice_id", "currency"),
  CONSTRAINT "payments_invoice_currency" FOREIGN KEY ("invoice_id", "currency") REFERENCES "invoices" ("id", "currency"),
  CONSTRAINT "payments_state_allowed" CHECK (state IN ('pending', 'authorized', 'settled', 'failed', 'cancelled')),
  CONSTRAINT "payments_positive" CHECK (amount > 0),
  CONSTRAINT "payments_settlement_timestamp" CHECK (state <> 'settled' OR settled_at IS NOT NULL),
  CONSTRAINT "payments_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices" ("id"),
  CONSTRAINT "payments_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code")
);
COMMENT ON TABLE "payments" IS 'Settlement transaction';

CREATE TABLE "person_contacts" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "kind" text NOT NULL,
  "value" text NOT NULL,
  "verified_at" timestamptz,
  CONSTRAINT "person_contacts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "person_contacts_person_id_kind_value_key" UNIQUE ("person_id", "kind", "value"),
  CONSTRAINT "person_contacts_id_person_id_key" UNIQUE ("id", "person_id"),
  CONSTRAINT "person_contacts_kind_allowed" CHECK (kind IN ('email', 'phone', 'mailing_address')),
  CONSTRAINT "person_contacts_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "person_contacts" IS 'Verified contact point';

CREATE TABLE "auth_challenges" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "account_id" uuid NOT NULL,
  "person_id" uuid,
  "self_grant_id" uuid,
  "grant_kind" text,
  "contact_id" uuid,
  "purpose" text NOT NULL,
  "token_digest" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "consumed_at" timestamptz,
  "revoked_at" timestamptz,
  "failed_attempts" integer NOT NULL DEFAULT 0,
  "max_attempts" integer NOT NULL,
  "provider_reference" text,
  CONSTRAINT "auth_challenges_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "auth_challenges_token_digest_key" UNIQUE ("token_digest"),
  CONSTRAINT "auth_challenges_attempts" CHECK (failed_attempts >= 0 AND max_attempts > 0 AND failed_attempts <= max_attempts),
  CONSTRAINT "auth_challenges_expiry" CHECK (expires_at > created_at),
  CONSTRAINT "auth_challenges_consumption" CHECK (consumed_at IS NULL OR (consumed_at >= created_at AND consumed_at < expires_at)),
  CONSTRAINT "auth_challenges_purpose_allowed" CHECK (purpose IN ('signup', 'contact_verification', 'recovery', 'step_up')),
  CONSTRAINT "auth_challenges_grant_kind_allowed" CHECK (grant_kind IS NULL OR grant_kind = 'self'),
  CONSTRAINT "auth_challenges_self_grant" CHECK ((self_grant_id IS NULL AND person_id IS NULL AND grant_kind IS NULL) OR (self_grant_id IS NOT NULL AND person_id IS NOT NULL AND grant_kind = 'self')),
  CONSTRAINT "auth_challenges_signup_or_grant" CHECK (purpose = 'signup' OR self_grant_id IS NOT NULL),
  CONSTRAINT "auth_challenges_contact_person" CHECK (contact_id IS NULL OR person_id IS NOT NULL),
  CONSTRAINT "auth_challenges_consume_or_revoke" CHECK (consumed_at IS NULL OR revoked_at IS NULL),
  CONSTRAINT "auth_challenges_contact_person_fk" FOREIGN KEY ("contact_id", "person_id") REFERENCES "person_contacts" ("id", "person_id"),
  CONSTRAINT "auth_challenges_self" FOREIGN KEY ("self_grant_id", "account_id", "person_id", "grant_kind") REFERENCES "account_person_grants" ("id", "account_id", "person_id", "grant_kind"),
  CONSTRAINT "auth_challenges_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts" ("id"),
  CONSTRAINT "auth_challenges_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "auth_challenges_self_grant_id_fkey" FOREIGN KEY ("self_grant_id") REFERENCES "account_person_grants" ("id"),
  CONSTRAINT "auth_challenges_contact_id_fkey" FOREIGN KEY ("contact_id") REFERENCES "person_contacts" ("id")
);
COMMENT ON TABLE "auth_challenges" IS 'Short-lived single-use verification or recovery challenge';

CREATE TABLE "person_operation_profiles" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "display_name" text NOT NULL,
  "birth_date" date,
  "local_identifier" text,
  CONSTRAINT "person_operation_profiles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "person_operation_profiles_person_id_operation_id_key" UNIQUE ("person_id", "operation_id"),
  CONSTRAINT "person_operation_profiles_birth_past" CHECK (birth_date IS NULL OR birth_date <= CURRENT_DATE),
  CONSTRAINT "person_operation_profiles_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "person_operation_profiles_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id")
);
COMMENT ON TABLE "person_operation_profiles" IS 'Operation-scoped name, birth date and local identifier';

CREATE TABLE "person_relationships" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "related_person_id" uuid NOT NULL,
  "kind" text NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "person_relationships_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "person_relationships_kind_allowed" CHECK (kind IN ('parent', 'guardian', 'sibling', 'spouse', 'dependent', 'emergency_contact', 'other')),
  CONSTRAINT "person_relationships_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "person_relationships_related_person_id_fkey" FOREIGN KEY ("related_person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "person_relationships" IS 'Personal relationship, not access';

CREATE TABLE "pickup_authorizations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "dependent_id" uuid NOT NULL,
  "collector_id" uuid NOT NULL,
  "guardian_authority_id" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "revoked_at" timestamptz,
  CONSTRAINT "pickup_authorizations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pickup_authorizations_id_collector_id_dependent_id_key" UNIQUE ("id", "collector_id", "dependent_id"),
  CONSTRAINT "pickup_authorizations_dependent_id_fkey" FOREIGN KEY ("dependent_id") REFERENCES "persons" ("id"),
  CONSTRAINT "pickup_authorizations_collector_id_fkey" FOREIGN KEY ("collector_id") REFERENCES "persons" ("id"),
  CONSTRAINT "pickup_authorizations_guardian_authority_id_fkey" FOREIGN KEY ("guardian_authority_id") REFERENCES "guardian_authorities" ("id")
);
COMMENT ON TABLE "pickup_authorizations" IS 'Verified authorized collector';

CREATE TABLE "presentation_approvals" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "adoption_id" uuid NOT NULL,
  "presentation_id" uuid NOT NULL,
  "approved_by" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "presentation_approvals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "presentation_approvals_same_key_no_overlap" EXCLUDE USING gist ("adoption_id" WITH =, "presentation_id" WITH =, tstzrange(valid_from, valid_to, '[)') WITH &&),
  CONSTRAINT "presentation_approvals_adoption_id_fkey" FOREIGN KEY ("adoption_id") REFERENCES "course_adoptions" ("id"),
  CONSTRAINT "presentation_approvals_presentation_id_fkey" FOREIGN KEY ("presentation_id") REFERENCES "instructional_presentations" ("id"),
  CONSTRAINT "presentation_approvals_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "presentation_approvals" IS 'Eligible presentation within adoption';

CREATE TABLE "professional_qualifications" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "issuer" text NOT NULL,
  "kind" text NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "state" text NOT NULL,
  CONSTRAINT "professional_qualifications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "professional_qualifications_kind_allowed" CHECK (kind IN ('license', 'certification', 'degree', 'clearance', 'training', 'other')),
  CONSTRAINT "professional_qualifications_state_allowed" CHECK (state IN ('pending', 'verified', 'rejected', 'expired', 'revoked')),
  CONSTRAINT "professional_qualifications_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "professional_qualifications" IS 'Verified professional credential';

CREATE TABLE "professional_service_offerings" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "provider_id" uuid NOT NULL,
  "owner_id" uuid NOT NULL,
  "capability_id" uuid NOT NULL,
  "title" text NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "professional_service_offerings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "professional_service_offerings_state_allowed" CHECK (state IN ('draft', 'available', 'retired')),
  CONSTRAINT "professional_service_offerings_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "persons" ("id"),
  CONSTRAINT "professional_service_offerings_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "professional_service_offerings_capability_id_fkey" FOREIGN KEY ("capability_id") REFERENCES "capabilities" ("id")
);
COMMENT ON TABLE "professional_service_offerings" IS 'Available qualified instructional or support service';

CREATE TABLE "professional_compensation_terms" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "service_id" uuid NOT NULL,
  "payer_id" uuid NOT NULL,
  "rate" numeric(18,6) NOT NULL,
  "currency" text NOT NULL,
  "basis" text NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "professional_compensation_terms_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "professional_compensation_terms_basis_allowed" CHECK (basis IN ('hour', 'session', 'engagement', 'learner')),
  CONSTRAINT "professional_compensation_terms_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "professional_service_offerings" ("id"),
  CONSTRAINT "professional_compensation_terms_payer_id_fkey" FOREIGN KEY ("payer_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "professional_compensation_terms_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code")
);
COMMENT ON TABLE "professional_compensation_terms" IS 'Effective compensation terms for contracted service';

CREATE TABLE "programs" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "publisher_id" uuid NOT NULL,
  "title" text NOT NULL,
  "status" text NOT NULL,
  CONSTRAINT "programs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "programs_status_allowed" CHECK (status IN ('draft', 'active', 'retired')),
  CONSTRAINT "programs_publisher_id_fkey" FOREIGN KEY ("publisher_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "programs" IS 'Educational purpose and structure';

CREATE TABLE "offerings" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "program_id" uuid NOT NULL,
  "title" text NOT NULL,
  "status" text NOT NULL,
  CONSTRAINT "offerings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "offerings_status_allowed" CHECK (status IN ('draft', 'available', 'withdrawn')),
  CONSTRAINT "offerings_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "programs" ("id")
);
COMMENT ON TABLE "offerings" IS 'Distributable package, including free products';

CREATE TABLE "program_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "program_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "description" text NOT NULL,
  "configuration" jsonb NOT NULL,
  "state" text NOT NULL,
  "published_at" timestamptz,
  CONSTRAINT "program_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "program_versions_program_id_revision_key" UNIQUE ("program_id", "revision"),
  CONSTRAINT "program_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "program_versions_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "programs" ("id")
);
COMMENT ON TABLE "program_versions" IS 'Released program definition';

CREATE TABLE "offering_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "offering_id" uuid NOT NULL,
  "program_version_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "configuration" jsonb NOT NULL,
  "state" text NOT NULL,
  "published_at" timestamptz,
  CONSTRAINT "offering_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "offering_versions_offering_id_revision_key" UNIQUE ("offering_id", "revision"),
  CONSTRAINT "offering_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "offering_versions_offering_id_fkey" FOREIGN KEY ("offering_id") REFERENCES "offerings" ("id"),
  CONSTRAINT "offering_versions_program_version_id_fkey" FOREIGN KEY ("program_version_id") REFERENCES "program_versions" ("id")
);
COMMENT ON TABLE "offering_versions" IS 'Pinned package release';

CREATE TABLE "blueprint_offerings" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "blueprint_version_id" uuid NOT NULL,
  "offering_version_id" uuid NOT NULL,
  CONSTRAINT "blueprint_offerings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "blueprint_offerings_blueprint_version_id_offering_ve_024f755094" UNIQUE ("blueprint_version_id", "offering_version_id"),
  CONSTRAINT "blueprint_offerings_blueprint_version_id_fkey" FOREIGN KEY ("blueprint_version_id") REFERENCES "deployment_blueprint_versions" ("id"),
  CONSTRAINT "blueprint_offerings_offering_version_id_fkey" FOREIGN KEY ("offering_version_id") REFERENCES "offering_versions" ("id")
);
COMMENT ON TABLE "blueprint_offerings" IS 'Pinned offering included in a blueprint';

CREATE TABLE "deployments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid NOT NULL,
  "offering_version_id" uuid NOT NULL,
  "name" text NOT NULL,
  "state" text NOT NULL,
  "starts_at" timestamptz,
  "ends_at" timestamptz,
  CONSTRAINT "deployments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "deployments_id_operation_id_key" UNIQUE ("id", "operation_id"),
  CONSTRAINT "deployments_state_allowed" CHECK (state IN ('planned', 'active', 'completed', 'cancelled')),
  CONSTRAINT "deployments_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "deployments_offering_version_id_fkey" FOREIGN KEY ("offering_version_id") REFERENCES "offering_versions" ("id")
);
COMMENT ON TABLE "deployments" IS 'Operational realization of offering';

CREATE TABLE "applications" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "deployment_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "submitted_at" timestamptz,
  "state" text NOT NULL,
  CONSTRAINT "applications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "applications_state_allowed" CHECK (state IN ('draft', 'submitted', 'under_review', 'decided', 'withdrawn')),
  CONSTRAINT "applications_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id"),
  CONSTRAINT "applications_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "applications" IS 'Optional formal admission request';

CREATE TABLE "admission_decisions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "application_id" uuid NOT NULL,
  "actor_id" uuid NOT NULL,
  "decision" text NOT NULL,
  "reason" text NOT NULL,
  "decided_at" timestamptz NOT NULL,
  CONSTRAINT "admission_decisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "admission_decisions_decision_allowed" CHECK (decision IN ('admit', 'deny', 'waitlist', 'defer')),
  CONSTRAINT "admission_decisions_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "applications" ("id"),
  CONSTRAINT "admission_decisions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "admission_decisions" IS 'Admission decision evidence';

CREATE TABLE "admission_offers" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "decision_id" uuid NOT NULL,
  "expires_at" timestamptz,
  "state" text NOT NULL,
  CONSTRAINT "admission_offers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "admission_offers_state_allowed" CHECK (state IN ('pending', 'accepted', 'declined', 'expired', 'withdrawn')),
  CONSTRAINT "admission_offers_decision_id_fkey" FOREIGN KEY ("decision_id") REFERENCES "admission_decisions" ("id")
);
COMMENT ON TABLE "admission_offers" IS 'Admission offer terms and expiry';

CREATE TABLE "classes" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "deployment_id" uuid NOT NULL,
  "title" text NOT NULL,
  "state" text NOT NULL,
  "delivery_mode" text NOT NULL,
  "capacity" integer,
  "starts_at" timestamptz,
  "ends_at" timestamptz,
  CONSTRAINT "classes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "classes_id_deployment_id_key" UNIQUE ("id", "deployment_id"),
  CONSTRAINT "classes_id_delivery_mode_key" UNIQUE ("id", "delivery_mode"),
  CONSTRAINT "classes_state_allowed" CHECK (state IN ('planned', 'active', 'completed', 'cancelled')),
  CONSTRAINT "classes_delivery_mode_allowed" CHECK (delivery_mode IN ('onsite', 'online_live', 'self_paced', 'blended', 'facilitated')),
  CONSTRAINT "classes_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id")
);
COMMENT ON TABLE "classes" IS 'Stable instructional group, no version';

CREATE TABLE "assessment_administrations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "assessment_version_id" uuid NOT NULL,
  "class_id" uuid NOT NULL,
  "opens_at" timestamptz NOT NULL,
  "closes_at" timestamptz,
  "state" text NOT NULL,
  "purpose" text NOT NULL,
  "course_unit_id" uuid,
  "track_policy_id" uuid,
  "requires_access_grant" boolean NOT NULL DEFAULT false,
  "requires_result_review" boolean NOT NULL DEFAULT false,
  CONSTRAINT "assessment_administrations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assessment_administrations_id_class_id_key" UNIQUE ("id", "class_id"),
  CONSTRAINT "assessment_administrations_id_purpose_key" UNIQUE ("id", "purpose"),
  CONSTRAINT "assessment_administrations_id_class_id_purpose_key" UNIQUE ("id", "class_id", "purpose"),
  CONSTRAINT "assessment_administrations_id_requires_access_grant_key" UNIQUE ("id", "requires_access_grant"),
  CONSTRAINT "assessment_administrations_state_allowed" CHECK (state IN ('draft', 'open', 'closed', 'cancelled')),
  CONSTRAINT "assessment_administrations_window" CHECK (closes_at IS NULL OR closes_at > opens_at),
  CONSTRAINT "assessment_administrations_purpose_allowed" CHECK (purpose IN ('formative', 'assessed')),
  CONSTRAINT "assessment_administrations_assessment_version_id_fkey" FOREIGN KEY ("assessment_version_id") REFERENCES "assessment_versions" ("id"),
  CONSTRAINT "assessment_administrations_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id"),
  CONSTRAINT "assessment_administrations_course_unit_id_fkey" FOREIGN KEY ("course_unit_id") REFERENCES "course_units" ("id"),
  CONSTRAINT "assessment_administrations_track_policy_id_fkey" FOREIGN KEY ("track_policy_id") REFERENCES "instructional_track_policies" ("id")
);
COMMENT ON TABLE "assessment_administrations" IS 'Class-specific release and availability';

CREATE TABLE "assignments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_id" uuid NOT NULL,
  "title" text NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "assignments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assignments_state_allowed" CHECK (state IN ('draft', 'published', 'closed', 'withdrawn')),
  CONSTRAINT "assignments_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id")
);
COMMENT ON TABLE "assignments" IS 'Allocated class work identity';

CREATE TABLE "assignment_revisions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "assignment_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "instructions" text NOT NULL,
  "due_at" timestamptz,
  "published_at" timestamptz,
  CONSTRAINT "assignment_revisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assignment_revisions_assignment_id_revision_key" UNIQUE ("assignment_id", "revision"),
  CONSTRAINT "assignment_revisions_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "assignments" ("id")
);
COMMENT ON TABLE "assignment_revisions" IS 'Published instructions and deadline';

CREATE TABLE "class_completion_policies" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_id" uuid NOT NULL,
  "policy_version_id" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "class_completion_policies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "class_completion_policies_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id"),
  CONSTRAINT "class_completion_policies_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "completion_policy_versions" ("id")
);
COMMENT ON TABLE "class_completion_policies" IS 'Effective applicable completion policy';

CREATE TABLE "class_curriculum_adoptions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_id" uuid NOT NULL,
  "adoption_id" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "class_curriculum_adoptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "class_curriculum_adoptions_id_class_id_adoption_id_key" UNIQUE ("id", "class_id", "adoption_id"),
  CONSTRAINT "class_curriculum_adoptions_same_key_no_overlap" EXCLUDE USING gist ("class_id" WITH =, "adoption_id" WITH =, tstzrange(valid_from, valid_to, '[)') WITH &&),
  CONSTRAINT "class_curriculum_adoptions_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id"),
  CONSTRAINT "class_curriculum_adoptions_adoption_id_fkey" FOREIGN KEY ("adoption_id") REFERENCES "course_adoptions" ("id")
);
COMMENT ON TABLE "class_curriculum_adoptions" IS 'Effective curriculum selection';

CREATE TABLE "class_grade_checkpoints" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_id" uuid NOT NULL,
  "code" text NOT NULL,
  "title" text NOT NULL,
  "kind" text NOT NULL,
  "window_start" timestamptz,
  "window_end" timestamptz,
  "grading_period_id" uuid,
  CONSTRAINT "class_grade_checkpoints_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "class_grade_checkpoints_class_id_code_key" UNIQUE ("class_id", "code"),
  CONSTRAINT "class_grade_checkpoints_id_class_id_key" UNIQUE ("id", "class_id"),
  CONSTRAINT "class_grade_checkpoints_window_order" CHECK (window_start IS NULL OR window_end IS NULL OR window_end > window_start),
  CONSTRAINT "class_grade_checkpoints_kind_allowed" CHECK (kind IN ('interim', 'final')),
  CONSTRAINT "class_grade_checkpoints_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id"),
  CONSTRAINT "class_grade_checkpoints_grading_period_id_fkey" FOREIGN KEY ("grading_period_id") REFERENCES "grading_periods" ("id")
);
COMMENT ON TABLE "class_grade_checkpoints" IS 'Class-specific grading checkpoint available to any credit or noncredit class';

CREATE TABLE "class_grading_policies" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_id" uuid NOT NULL,
  "policy_version_id" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "class_grading_policies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "class_grading_policies_no_overlap" EXCLUDE USING gist ("class_id" WITH =, tstzrange(valid_from, valid_to, '[)') WITH &&),
  CONSTRAINT "class_grading_policies_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id"),
  CONSTRAINT "class_grading_policies_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "grading_policy_versions" ("id")
);
COMMENT ON TABLE "class_grading_policies" IS 'Optional effective-dated gradebook policy';

CREATE TABLE "class_staff_assignments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "role" text NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "class_staff_assignments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "class_staff_assignments_id_person_id_key" UNIQUE ("id", "person_id"),
  CONSTRAINT "class_staff_assignments_same_key_no_overlap" EXCLUDE USING gist ("class_id" WITH =, "person_id" WITH =, "role" WITH =, tstzrange(valid_from, valid_to, '[)') WITH &&),
  CONSTRAINT "class_staff_assignments_role_allowed" CHECK (role IN ('teacher', 'instructor', 'facilitator', 'tutor', 'assistant', 'grader')),
  CONSTRAINT "class_staff_assignments_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id"),
  CONSTRAINT "class_staff_assignments_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "class_staff_assignments" IS 'Instructional accountability independent of presenter';

CREATE TABLE "cohorts" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "deployment_id" uuid NOT NULL,
  "code" text NOT NULL,
  "title" text NOT NULL,
  "capacity" integer,
  "starts_on" date,
  "ends_on" date,
  "state" text NOT NULL,
  CONSTRAINT "cohorts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cohorts_deployment_id_code_key" UNIQUE ("deployment_id", "code"),
  CONSTRAINT "cohorts_id_deployment_id_key" UNIQUE ("id", "deployment_id"),
  CONSTRAINT "cohorts_capacity_positive" CHECK (capacity IS NULL OR capacity > 0),
  CONSTRAINT "cohorts_date_order" CHECK (starts_on IS NULL OR ends_on IS NULL OR ends_on >= starts_on),
  CONSTRAINT "cohorts_state_allowed" CHECK (state IN ('planned', 'active', 'completed', 'cancelled')),
  CONSTRAINT "cohorts_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id")
);
COMMENT ON TABLE "cohorts" IS 'Optional operational learner grouping across Classes within a deployment';

CREATE TABLE "cohort_classes" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "cohort_id" uuid NOT NULL,
  "class_id" uuid NOT NULL,
  "deployment_id" uuid NOT NULL,
  CONSTRAINT "cohort_classes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cohort_classes_cohort_id_class_id_key" UNIQUE ("cohort_id", "class_id"),
  CONSTRAINT "cohort_classes_cohort_deployment" FOREIGN KEY ("cohort_id", "deployment_id") REFERENCES "cohorts" ("id", "deployment_id"),
  CONSTRAINT "cohort_classes_class_deployment" FOREIGN KEY ("class_id", "deployment_id") REFERENCES "classes" ("id", "deployment_id"),
  CONSTRAINT "cohort_classes_cohort_id_fkey" FOREIGN KEY ("cohort_id") REFERENCES "cohorts" ("id"),
  CONSTRAINT "cohort_classes_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id"),
  CONSTRAINT "cohort_classes_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id")
);
COMMENT ON TABLE "cohort_classes" IS 'Optional association of canonical Classes with a cohort';

CREATE TABLE "contractual_milestones" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "contract_id" uuid NOT NULL,
  "deployment_id" uuid,
  "responsible_party_id" uuid NOT NULL,
  "code" text NOT NULL,
  "amount" numeric(18,6),
  "currency" text,
  "evidence_id" uuid,
  "state" text NOT NULL,
  CONSTRAINT "contractual_milestones_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "contractual_milestones_contract_id_code_key" UNIQUE ("contract_id", "code"),
  CONSTRAINT "contractual_milestones_party_same_contract" FOREIGN KEY ("contract_id", "responsible_party_id") REFERENCES "commercial_contract_parties" ("contract_id", "id"),
  CONSTRAINT "contractual_milestones_money_pair" CHECK ((amount IS NULL) = (currency IS NULL)),
  CONSTRAINT "contractual_milestones_state_allowed" CHECK (state IN ('planned', 'submitted', 'accepted', 'rejected')),
  CONSTRAINT "contractual_milestones_contract_id_fkey" FOREIGN KEY ("contract_id") REFERENCES "commercial_contracts" ("id"),
  CONSTRAINT "contractual_milestones_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id"),
  CONSTRAINT "contractual_milestones_responsible_party_id_fkey" FOREIGN KEY ("responsible_party_id") REFERENCES "commercial_contract_parties" ("id"),
  CONSTRAINT "contractual_milestones_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code"),
  CONSTRAINT "contractual_milestones_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "contractual_milestones" IS 'Contract delivery or payment milestone';

CREATE TABLE "curriculum_supplements" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_id" uuid,
  "operation_id" uuid NOT NULL,
  "course_version_id" uuid NOT NULL,
  "lesson_id" uuid,
  "author_id" uuid NOT NULL,
  "title" text NOT NULL,
  CONSTRAINT "curriculum_supplements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "curriculum_supplements_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id"),
  CONSTRAINT "curriculum_supplements_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "curriculum_supplements_course_version_id_fkey" FOREIGN KEY ("course_version_id") REFERENCES "course_versions" ("id"),
  CONSTRAINT "curriculum_supplements_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons" ("id"),
  CONSTRAINT "curriculum_supplements_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "curriculum_supplements" IS 'Scoped instructional additions without altering published curriculum';

CREATE TABLE "curriculum_supplement_revisions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "supplement_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "content" jsonb NOT NULL,
  "state" text NOT NULL,
  "approved_by" uuid,
  "track_version_id" uuid,
  "published_at" timestamptz,
  CONSTRAINT "curriculum_supplement_revisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "curriculum_supplement_revisions_supplement_id_revision_key" UNIQUE ("supplement_id", "revision"),
  CONSTRAINT "curriculum_supplement_revisions_state_allowed" CHECK (state IN ('draft', 'in_review', 'published', 'retired')),
  CONSTRAINT "curriculum_supplement_revisions_supplement_id_fkey" FOREIGN KEY ("supplement_id") REFERENCES "curriculum_supplements" ("id"),
  CONSTRAINT "curriculum_supplement_revisions_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "persons" ("id"),
  CONSTRAINT "curriculum_supplement_revisions_track_version_id_fkey" FOREIGN KEY ("track_version_id") REFERENCES "instructional_track_versions" ("id")
);
COMMENT ON TABLE "curriculum_supplement_revisions" IS 'Approved revision of local supplement';

CREATE TABLE "content_manifests" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "course_version_id" uuid,
  "track_version_id" uuid,
  "offering_version_id" uuid,
  "digest" text NOT NULL,
  "approved_by" uuid NOT NULL,
  "published_at" timestamptz NOT NULL,
  "supplement_revision_id" uuid,
  CONSTRAINT "content_manifests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "content_manifests_one_owner" CHECK (num_nonnulls(course_version_id, track_version_id, offering_version_id) = 1),
  CONSTRAINT "content_manifests_one_release" CHECK (num_nonnulls(course_version_id,track_version_id,offering_version_id,supplement_revision_id) = 1),
  CONSTRAINT "content_manifests_course_version_id_fkey" FOREIGN KEY ("course_version_id") REFERENCES "course_versions" ("id"),
  CONSTRAINT "content_manifests_track_version_id_fkey" FOREIGN KEY ("track_version_id") REFERENCES "instructional_track_versions" ("id"),
  CONSTRAINT "content_manifests_offering_version_id_fkey" FOREIGN KEY ("offering_version_id") REFERENCES "offering_versions" ("id"),
  CONSTRAINT "content_manifests_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "persons" ("id"),
  CONSTRAINT "content_manifests_supplement_revision_id_fkey" FOREIGN KEY ("supplement_revision_id") REFERENCES "curriculum_supplement_revisions" ("id")
);
COMMENT ON TABLE "content_manifests" IS 'Frozen content/rights manifest for a released definition';

CREATE TABLE "content_manifest_items" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "manifest_id" uuid NOT NULL,
  "asset_id" uuid NOT NULL,
  "rights_grant_id" uuid NOT NULL,
  "digest" text NOT NULL,
  "usage_kind" text NOT NULL,
  CONSTRAINT "content_manifest_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "content_manifest_items_manifest_id_asset_id_usage_kind_key" UNIQUE ("manifest_id", "asset_id", "usage_kind"),
  CONSTRAINT "content_manifest_items_manifest_id_id_key" UNIQUE ("manifest_id", "id"),
  CONSTRAINT "content_manifest_items_manifest_id_fkey" FOREIGN KEY ("manifest_id") REFERENCES "content_manifests" ("id"),
  CONSTRAINT "content_manifest_items_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets" ("id"),
  CONSTRAINT "content_manifest_items_rights_grant_id_fkey" FOREIGN KEY ("rights_grant_id") REFERENCES "asset_rights_grants" ("id")
);
COMMENT ON TABLE "content_manifest_items" IS 'Pinned asset and rights evidence';

CREATE TABLE "content_withdrawals" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "manifest_id" uuid NOT NULL,
  "item_id" uuid,
  "actor_id" uuid NOT NULL,
  "effective_at" timestamptz NOT NULL,
  "access_until" timestamptz,
  "reason" text NOT NULL,
  CONSTRAINT "content_withdrawals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "content_withdrawals_item_manifest" FOREIGN KEY ("manifest_id", "item_id") REFERENCES "content_manifest_items" ("manifest_id", "id"),
  CONSTRAINT "content_withdrawals_access_limit" CHECK (access_until IS NULL OR access_until >= effective_at),
  CONSTRAINT "content_withdrawals_manifest_id_fkey" FOREIGN KEY ("manifest_id") REFERENCES "content_manifests" ("id"),
  CONSTRAINT "content_withdrawals_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "content_manifest_items" ("id"),
  CONSTRAINT "content_withdrawals_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "content_withdrawals" IS 'Effective rights or safety withdrawal independent of historical release';

CREATE TABLE "curriculum_supplement_tasks" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "supplement_revision_id" uuid NOT NULL,
  "lesson_id" uuid NOT NULL,
  "task_key" text NOT NULL,
  "position" integer NOT NULL,
  "kind" text NOT NULL,
  "spec" jsonb NOT NULL,
  "asset_id" uuid,
  "assessment_version_id" uuid,
  CONSTRAINT "curriculum_supplement_tasks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "curriculum_supplement_tasks_supplement_revision_id_task_key_key" UNIQUE ("supplement_revision_id", "task_key"),
  CONSTRAINT "curriculum_supplement_tasks_supplement_revision_id_position_key" UNIQUE ("supplement_revision_id", "position"),
  CONSTRAINT "curriculum_supplement_tasks_position" CHECK (position >= 1),
  CONSTRAINT "curriculum_supplement_tasks_assessment" CHECK ((kind = 'assessment') = (assessment_version_id IS NOT NULL)),
  CONSTRAINT "curriculum_supplement_tasks_kind_allowed" CHECK (kind IN ('reading', 'video', 'exercise', 'discussion', 'project', 'practice', 'assessment')),
  CONSTRAINT "curriculum_supplement_tasks_supplement_revision_id_fkey" FOREIGN KEY ("supplement_revision_id") REFERENCES "curriculum_supplement_revisions" ("id"),
  CONSTRAINT "curriculum_supplement_tasks_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons" ("id"),
  CONSTRAINT "curriculum_supplement_tasks_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets" ("id"),
  CONSTRAINT "curriculum_supplement_tasks_assessment_version_id_fkey" FOREIGN KEY ("assessment_version_id") REFERENCES "assessment_versions" ("id")
);
COMMENT ON TABLE "curriculum_supplement_tasks" IS 'Ordered supplemental instructional tasks within an approved revision';

CREATE TABLE "distribution_agreements" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "offering_version_id" uuid NOT NULL,
  "distributor_id" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "terms" jsonb NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "distribution_agreements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "distribution_agreements_state_allowed" CHECK (state IN ('draft', 'active', 'expired', 'terminated')),
  CONSTRAINT "distribution_agreements_offering_version_id_fkey" FOREIGN KEY ("offering_version_id") REFERENCES "offering_versions" ("id"),
  CONSTRAINT "distribution_agreements_distributor_id_fkey" FOREIGN KEY ("distributor_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "distribution_agreements" IS 'Right to deploy package';

CREATE TABLE "enrollments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "deployment_id" uuid NOT NULL,
  "admission_offer_id" uuid,
  "state" text NOT NULL,
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz,
  "previous_enrollment_id" uuid,
  CONSTRAINT "enrollments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "enrollments_id_deployment_id_key" UNIQUE ("id", "deployment_id"),
  CONSTRAINT "enrollments_id_person_id_key" UNIQUE ("id", "person_id"),
  CONSTRAINT "enrollments_id_person_id_deployment_id_key" UNIQUE ("id", "person_id", "deployment_id"),
  CONSTRAINT "enrollments_state_allowed" CHECK (state IN ('pending', 'active', 'withdrawn', 'transferred', 'completed', 'cancelled')),
  CONSTRAINT "enrollments_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "enrollments_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id"),
  CONSTRAINT "enrollments_admission_offer_id_fkey" FOREIGN KEY ("admission_offer_id") REFERENCES "admission_offers" ("id"),
  CONSTRAINT "enrollments_previous_enrollment_id_fkey" FOREIGN KEY ("previous_enrollment_id") REFERENCES "enrollments" ("id")
);
COMMENT ON TABLE "enrollments" IS 'Common credit or noncredit deployment participation';

CREATE TABLE "academic_placements" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "student_record_id" uuid NOT NULL,
  "enrollment_id" uuid NOT NULL,
  "year_id" uuid NOT NULL,
  "grade_level" text NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "academic_placements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "academic_placements_student_record_id_fkey" FOREIGN KEY ("student_record_id") REFERENCES "academic_student_records" ("id"),
  CONSTRAINT "academic_placements_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "academic_placements_year_id_fkey" FOREIGN KEY ("year_id") REFERENCES "academic_years" ("id")
);
COMMENT ON TABLE "academic_placements" IS 'Grade-level placement';

CREATE TABLE "academic_progression_decisions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "student_record_id" uuid NOT NULL,
  "placement_id" uuid NOT NULL,
  "decided_by" uuid NOT NULL,
  "decision" text NOT NULL,
  "decided_at" timestamptz NOT NULL,
  "evidence_id" uuid,
  CONSTRAINT "academic_progression_decisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "academic_progression_decisions_decision_allowed" CHECK (decision IN ('promote', 'retain', 'advance', 'defer')),
  CONSTRAINT "academic_progression_decisions_student_record_id_fkey" FOREIGN KEY ("student_record_id") REFERENCES "academic_student_records" ("id"),
  CONSTRAINT "academic_progression_decisions_placement_id_fkey" FOREIGN KEY ("placement_id") REFERENCES "academic_placements" ("id"),
  CONSTRAINT "academic_progression_decisions_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "persons" ("id"),
  CONSTRAINT "academic_progression_decisions_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "academic_progression_decisions" IS 'Promotion or placement decision independent of class completion';

CREATE TABLE "class_enrollments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_id" uuid NOT NULL,
  "enrollment_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "state" text NOT NULL,
  "credit_mode" text NOT NULL,
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz,
  "previous_id" uuid,
  "deployment_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  CONSTRAINT "class_enrollments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "class_enrollments_id_enrollment_id_key" UNIQUE ("id", "enrollment_id"),
  CONSTRAINT "class_enrollments_id_class_id_key" UNIQUE ("id", "class_id"),
  CONSTRAINT "class_enrollments_id_person_id_key" UNIQUE ("id", "person_id"),
  CONSTRAINT "class_enrollments_id_person_id_previous_id_key" UNIQUE ("id", "person_id", "previous_id"),
  CONSTRAINT "class_enrollments_id_operation_id_key" UNIQUE ("id", "operation_id"),
  CONSTRAINT "class_enrollments_id_person_id_operation_id_key" UNIQUE ("id", "person_id", "operation_id"),
  CONSTRAINT "class_enrollments_class_deployment" FOREIGN KEY ("class_id", "deployment_id") REFERENCES "classes" ("id", "deployment_id"),
  CONSTRAINT "class_enrollments_enrollment_deployment" FOREIGN KEY ("enrollment_id", "deployment_id") REFERENCES "enrollments" ("id", "deployment_id"),
  CONSTRAINT "class_enrollments_state_allowed" CHECK (state IN ('pending', 'active', 'withdrawn', 'transferred', 'completed', 'cancelled')),
  CONSTRAINT "class_enrollments_credit_mode_allowed" CHECK (credit_mode IN ('credit', 'noncredit', 'audit')),
  CONSTRAINT "class_enrollments_person" FOREIGN KEY ("enrollment_id", "person_id", "deployment_id") REFERENCES "enrollments" ("id", "person_id", "deployment_id"),
  CONSTRAINT "class_enrollments_operation" FOREIGN KEY ("deployment_id", "operation_id") REFERENCES "deployments" ("id", "operation_id"),
  CONSTRAINT "class_enrollments_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id"),
  CONSTRAINT "class_enrollments_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "class_enrollments_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "class_enrollments_previous_id_fkey" FOREIGN KEY ("previous_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "class_enrollments_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id"),
  CONSTRAINT "class_enrollments_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id")
);
COMMENT ON TABLE "class_enrollments" IS 'Class roster and repeated participation';

CREATE TABLE "activity_completions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_enrollment_id" uuid NOT NULL,
  "activity_id" uuid NOT NULL,
  "completed_at" timestamptz NOT NULL,
  "basis" jsonb NOT NULL,
  CONSTRAINT "activity_completions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "activity_completions_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "activity_completions_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities" ("id")
);
COMMENT ON TABLE "activity_completions" IS 'Verified learning progress fact';

CREATE TABLE "assessment_access_grants" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "administration_id" uuid NOT NULL,
  "class_enrollment_id" uuid NOT NULL,
  "class_id" uuid NOT NULL,
  "granted_by" uuid NOT NULL,
  "evidence_id" uuid,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  CONSTRAINT "assessment_access_grants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assessment_access_grants_id_administration_id_class__ce9fb32dcb" UNIQUE ("id", "administration_id", "class_enrollment_id"),
  CONSTRAINT "assessment_access_grants_admin_class" FOREIGN KEY ("administration_id", "class_id") REFERENCES "assessment_administrations" ("id", "class_id"),
  CONSTRAINT "assessment_access_grants_learner_class" FOREIGN KEY ("class_enrollment_id", "class_id") REFERENCES "class_enrollments" ("id", "class_id"),
  CONSTRAINT "assessment_access_grants_period" CHECK (valid_to > valid_from),
  CONSTRAINT "assessment_access_grants_revocation" CHECK (revoked_at IS NULL OR (revoked_at >= valid_from AND revoked_at <= valid_to)),
  CONSTRAINT "assessment_access_grants_no_overlap" EXCLUDE USING gist ("administration_id" WITH =, "class_enrollment_id" WITH =, tstzrange(valid_from, valid_to, '[)') WITH &&) WHERE (revoked_at IS NULL),
  CONSTRAINT "assessment_access_grants_administration_id_fkey" FOREIGN KEY ("administration_id") REFERENCES "assessment_administrations" ("id"),
  CONSTRAINT "assessment_access_grants_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "assessment_access_grants_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id"),
  CONSTRAINT "assessment_access_grants_granted_by_fkey" FOREIGN KEY ("granted_by") REFERENCES "persons" ("id"),
  CONSTRAINT "assessment_access_grants_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "assessment_access_grants" IS 'Time-limited learner permission to start restricted assessment';

CREATE TABLE "assessment_accommodation_decisions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "administration_id" uuid NOT NULL,
  "class_enrollment_id" uuid NOT NULL,
  "accommodation_id" uuid,
  "approved_by" uuid NOT NULL,
  "decision" text NOT NULL,
  "configuration" jsonb NOT NULL,
  "decided_at" timestamptz NOT NULL,
  CONSTRAINT "assessment_accommodation_decisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assessment_accommodation_decisions_decision_allowed" CHECK (decision IN ('approved', 'denied', 'revoked')),
  CONSTRAINT "assessment_accommodation_decisions_administration_id_fkey" FOREIGN KEY ("administration_id") REFERENCES "assessment_administrations" ("id"),
  CONSTRAINT "assessment_accommodation_decisions_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "assessment_accommodation_decisions_accommodation_id_fkey" FOREIGN KEY ("accommodation_id") REFERENCES "accommodations" ("id"),
  CONSTRAINT "assessment_accommodation_decisions_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "assessment_accommodation_decisions" IS 'Authorized assessment-specific accommodation';

CREATE TABLE "assignment_recipients" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "assignment_revision_id" uuid NOT NULL,
  "class_enrollment_id" uuid NOT NULL,
  CONSTRAINT "assignment_recipients_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assignment_recipients_assignment_revision_id_class_e_61e12341f2" UNIQUE ("assignment_revision_id", "class_enrollment_id"),
  CONSTRAINT "assignment_recipients_assignment_revision_id_fkey" FOREIGN KEY ("assignment_revision_id") REFERENCES "assignment_revisions" ("id"),
  CONSTRAINT "assignment_recipients_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id")
);
COMMENT ON TABLE "assignment_recipients" IS 'Eligible recipient and pinned instructions';

CREATE TABLE "class_outcomes" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_enrollment_id" uuid NOT NULL,
  "kind" text NOT NULL,
  "result" jsonb NOT NULL,
  "policy_version_id" uuid,
  "actor_id" uuid NOT NULL,
  "decided_at" timestamptz NOT NULL,
  "supersedes_id" uuid,
  "is_current" boolean NOT NULL DEFAULT true,
  "completion_policy_version_id" uuid,
  "grade_checkpoint_id" uuid,
  "class_id" uuid NOT NULL,
  CONSTRAINT "class_outcomes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "class_outcomes_supersedes_id_key" UNIQUE ("supersedes_id"),
  CONSTRAINT "class_outcomes_class_enrollment_id_kind_id_key" UNIQUE ("class_enrollment_id", "kind", "id"),
  CONSTRAINT "class_outcomes_class_enrollment_id_id_key" UNIQUE ("class_enrollment_id", "id"),
  CONSTRAINT "class_outcomes_class_enrollment_id_grade_checkpoint_id_id_key" UNIQUE ("class_enrollment_id", "grade_checkpoint_id", "id"),
  CONSTRAINT "class_outcomes_class_enrollment_id_kind_grade_checkp_c2d2156f79" UNIQUE ("class_enrollment_id", "kind", "grade_checkpoint_id", "id"),
  CONSTRAINT "class_outcomes_id_supersedes_id_key" UNIQUE ("id", "supersedes_id"),
  CONSTRAINT "class_outcomes_not_self_superseding" CHECK (supersedes_id IS NULL OR supersedes_id <> id),
  CONSTRAINT "class_outcomes_kind_allowed" CHECK (kind IN ('grade', 'completion', 'pass_fail', 'mastery_summary')),
  CONSTRAINT "class_outcomes_checkpoint_kind" CHECK ((kind = 'grade') = (grade_checkpoint_id IS NOT NULL)),
  CONSTRAINT "class_outcomes_grade_policy" CHECK (kind <> 'grade' OR policy_version_id IS NOT NULL),
  CONSTRAINT "class_outcomes_enrollment_class" FOREIGN KEY ("class_enrollment_id", "class_id") REFERENCES "class_enrollments" ("id", "class_id"),
  CONSTRAINT "class_outcomes_checkpoint_class" FOREIGN KEY ("grade_checkpoint_id", "class_id") REFERENCES "class_grade_checkpoints" ("id", "class_id"),
  CONSTRAINT "class_outcomes_predecessor_kind" FOREIGN KEY ("class_enrollment_id", "kind", "supersedes_id") REFERENCES "class_outcomes" ("class_enrollment_id", "kind", "id"),
  CONSTRAINT "class_outcomes_grade_predecessor" FOREIGN KEY ("class_enrollment_id", "kind", "grade_checkpoint_id", "supersedes_id") REFERENCES "class_outcomes" ("class_enrollment_id", "kind", "grade_checkpoint_id", "id"),
  CONSTRAINT "class_outcomes_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "class_outcomes_policy_version_id_fkey" FOREIGN KEY ("policy_version_id") REFERENCES "grading_policy_versions" ("id"),
  CONSTRAINT "class_outcomes_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id"),
  CONSTRAINT "class_outcomes_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "class_outcomes" ("id"),
  CONSTRAINT "class_outcomes_completion_policy_version_id_fkey" FOREIGN KEY ("completion_policy_version_id") REFERENCES "completion_policy_versions" ("id"),
  CONSTRAINT "class_outcomes_grade_checkpoint_id_fkey" FOREIGN KEY ("grade_checkpoint_id") REFERENCES "class_grade_checkpoints" ("id"),
  CONSTRAINT "class_outcomes_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id")
);
COMMENT ON TABLE "class_outcomes" IS 'Independent grade/completion/pass decisions';

CREATE TABLE "class_repeat_authorizations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "prior_enrollment_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "prior_outcome_id" uuid,
  "approved_by" uuid NOT NULL,
  "evidence_id" uuid,
  "approved_at" timestamptz NOT NULL,
  "expires_at" timestamptz,
  "consumed_by_enrollment_id" uuid,
  "revoked_at" timestamptz,
  CONSTRAINT "class_repeat_authorizations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "class_repeat_authorizations_consumed_by_enrollment_id_key" UNIQUE ("consumed_by_enrollment_id"),
  CONSTRAINT "class_repeat_authorizations_expiry" CHECK (expires_at IS NULL OR expires_at > approved_at),
  CONSTRAINT "class_repeat_authorizations_distinct" CHECK (consumed_by_enrollment_id IS NULL OR consumed_by_enrollment_id <> prior_enrollment_id),
  CONSTRAINT "class_repeat_authorizations_prior_person" FOREIGN KEY ("prior_enrollment_id", "person_id") REFERENCES "class_enrollments" ("id", "person_id"),
  CONSTRAINT "class_repeat_authorizations_consumed_predecessor" FOREIGN KEY ("consumed_by_enrollment_id", "person_id", "prior_enrollment_id") REFERENCES "class_enrollments" ("id", "person_id", "previous_id"),
  CONSTRAINT "class_repeat_authorizations_prior_outcome" FOREIGN KEY ("prior_enrollment_id", "prior_outcome_id") REFERENCES "class_outcomes" ("class_enrollment_id", "id"),
  CONSTRAINT "class_repeat_authorizations_revocation" CHECK (revoked_at IS NULL OR revoked_at >= approved_at),
  CONSTRAINT "class_repeat_authorizations_prior_enrollment_id_fkey" FOREIGN KEY ("prior_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "class_repeat_authorizations_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "class_repeat_authorizations_prior_outcome_id_fkey" FOREIGN KEY ("prior_outcome_id") REFERENCES "class_outcomes" ("id"),
  CONSTRAINT "class_repeat_authorizations_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "persons" ("id"),
  CONSTRAINT "class_repeat_authorizations_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "class_repeat_authorizations_consumed_by_enrollment_id_fkey" FOREIGN KEY ("consumed_by_enrollment_id") REFERENCES "class_enrollments" ("id")
);
COMMENT ON TABLE "class_repeat_authorizations" IS 'Approval to enroll again after a prior class enrollment';

CREATE TABLE "cohort_members" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "cohort_id" uuid NOT NULL,
  "enrollment_id" uuid NOT NULL,
  "deployment_id" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "cohort_members_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "cohort_members_cohort_id_enrollment_id_valid_from_key" UNIQUE ("cohort_id", "enrollment_id", "valid_from"),
  CONSTRAINT "cohort_members_cohort_deployment" FOREIGN KEY ("cohort_id", "deployment_id") REFERENCES "cohorts" ("id", "deployment_id"),
  CONSTRAINT "cohort_members_enrollment_deployment" FOREIGN KEY ("enrollment_id", "deployment_id") REFERENCES "enrollments" ("id", "deployment_id"),
  CONSTRAINT "cohort_members_period_order" CHECK (valid_to IS NULL OR valid_to > valid_from),
  CONSTRAINT "cohort_members_no_overlap" EXCLUDE USING gist ("cohort_id" WITH =, "enrollment_id" WITH =, tstzrange(valid_from, valid_to, '[)') WITH &&),
  CONSTRAINT "cohort_members_cohort_id_fkey" FOREIGN KEY ("cohort_id") REFERENCES "cohorts" ("id"),
  CONSTRAINT "cohort_members_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "cohort_members_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id")
);
COMMENT ON TABLE "cohort_members" IS 'Effective-dated participation of an enrolled learner in an optional cohort';

CREATE TABLE "competency_determinations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_enrollment_id" uuid NOT NULL,
  "competency_version_id" uuid NOT NULL,
  "state" text NOT NULL,
  "actor_id" uuid NOT NULL,
  "decided_at" timestamptz NOT NULL,
  "supersedes_id" uuid,
  "is_current" boolean NOT NULL DEFAULT true,
  CONSTRAINT "competency_determinations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "competency_determinations_supersedes_id_key" UNIQUE ("supersedes_id"),
  CONSTRAINT "competency_determinations_class_enrollment_id_compet_cd317b887c" UNIQUE ("class_enrollment_id", "competency_version_id", "id"),
  CONSTRAINT "competency_determinations_not_self_superseding" CHECK (supersedes_id IS NULL OR supersedes_id <> id),
  CONSTRAINT "competency_determinations_predecessor_same_key" FOREIGN KEY ("class_enrollment_id", "competency_version_id", "supersedes_id") REFERENCES "competency_determinations" ("class_enrollment_id", "competency_version_id", "id"),
  CONSTRAINT "competency_determinations_state_allowed" CHECK (state IN ('not_assessed', 'developing', 'proficient', 'mastered')),
  CONSTRAINT "competency_determinations_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "competency_determinations_competency_version_id_fkey" FOREIGN KEY ("competency_version_id") REFERENCES "competency_versions" ("id"),
  CONSTRAINT "competency_determinations_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id"),
  CONSTRAINT "competency_determinations_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "competency_determinations" ("id")
);
COMMENT ON TABLE "competency_determinations" IS 'Authorized mastery decision';

CREATE TABLE "course_attempts" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_enrollment_id" uuid NOT NULL,
  "class_id" uuid NOT NULL,
  "class_curriculum_adoption_id" uuid NOT NULL,
  "course_adoption_id" uuid NOT NULL,
  "attempt_no" integer NOT NULL,
  "state" text NOT NULL,
  "started_at" timestamptz NOT NULL,
  "ended_at" timestamptz,
  CONSTRAINT "course_attempts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "course_attempts_class_enrollment_id_course_adoption__bd269bc4da" UNIQUE ("class_enrollment_id", "course_adoption_id", "attempt_no"),
  CONSTRAINT "course_attempts_id_class_enrollment_id_key" UNIQUE ("id", "class_enrollment_id"),
  CONSTRAINT "course_attempts_enrollment_class" FOREIGN KEY ("class_enrollment_id", "class_id") REFERENCES "class_enrollments" ("id", "class_id"),
  CONSTRAINT "course_attempts_curriculum" FOREIGN KEY ("class_curriculum_adoption_id", "class_id", "course_adoption_id") REFERENCES "class_curriculum_adoptions" ("id", "class_id", "adoption_id"),
  CONSTRAINT "course_attempts_number" CHECK (attempt_no >= 1),
  CONSTRAINT "course_attempts_end" CHECK ((state = 'started' AND ended_at IS NULL) OR (state <> 'started' AND ended_at IS NOT NULL AND ended_at >= started_at)),
  CONSTRAINT "course_attempts_state_allowed" CHECK (state IN ('started', 'completed', 'abandoned', 'voided')),
  CONSTRAINT "course_attempts_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "course_attempts_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id"),
  CONSTRAINT "course_attempts_class_curriculum_adoption_id_fkey" FOREIGN KEY ("class_curriculum_adoption_id") REFERENCES "class_curriculum_adoptions" ("id"),
  CONSTRAINT "course_attempts_course_adoption_id_fkey" FOREIGN KEY ("course_adoption_id") REFERENCES "course_adoptions" ("id")
);
COMMENT ON TABLE "course_attempts" IS 'In-enrollment retry of an adopted course';

CREATE TABLE "credential_outcome_evidence" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "issuance_id" uuid NOT NULL,
  "outcome_id" uuid NOT NULL,
  CONSTRAINT "credential_outcome_evidence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "credential_outcome_evidence_issuance_id_fkey" FOREIGN KEY ("issuance_id") REFERENCES "credential_issuances" ("id"),
  CONSTRAINT "credential_outcome_evidence_outcome_id_fkey" FOREIGN KEY ("outcome_id") REFERENCES "class_outcomes" ("id")
);
COMMENT ON TABLE "credential_outcome_evidence" IS 'Outcome supporting issuance';

CREATE TABLE "daily_attendance" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "enrollment_id" uuid NOT NULL,
  "attendance_date" date NOT NULL,
  "state" text NOT NULL,
  "recorded_by" uuid NOT NULL,
  "supersedes_id" uuid,
  "is_current" boolean NOT NULL DEFAULT true,
  CONSTRAINT "daily_attendance_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "daily_attendance_supersedes_id_key" UNIQUE ("supersedes_id"),
  CONSTRAINT "daily_attendance_enrollment_id_attendance_date_id_key" UNIQUE ("enrollment_id", "attendance_date", "id"),
  CONSTRAINT "daily_attendance_id_enrollment_id_key" UNIQUE ("id", "enrollment_id"),
  CONSTRAINT "daily_attendance_not_self_superseding" CHECK (supersedes_id IS NULL OR supersedes_id <> id),
  CONSTRAINT "daily_attendance_predecessor_same_key" FOREIGN KEY ("enrollment_id", "attendance_date", "supersedes_id") REFERENCES "daily_attendance" ("enrollment_id", "attendance_date", "id"),
  CONSTRAINT "daily_attendance_state_allowed" CHECK (state IN ('present', 'absent', 'late', 'excused', 'partial')),
  CONSTRAINT "daily_attendance_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "daily_attendance_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "persons" ("id"),
  CONSTRAINT "daily_attendance_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "daily_attendance" ("id")
);
COMMENT ON TABLE "daily_attendance" IS 'Formal school-day attendance determination';

CREATE TABLE "attendance_excuses" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "attendance_id" uuid NOT NULL,
  "actor_id" uuid NOT NULL,
  "reason" text NOT NULL,
  "decision" text NOT NULL,
  CONSTRAINT "attendance_excuses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "attendance_excuses_decision_allowed" CHECK (decision IN ('approved', 'denied', 'pending')),
  CONSTRAINT "attendance_excuses_attendance_id_fkey" FOREIGN KEY ("attendance_id") REFERENCES "daily_attendance" ("id"),
  CONSTRAINT "attendance_excuses_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "attendance_excuses" IS 'Excuse decision independent of presence';

CREATE TABLE "entitlements" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "offering_version_id" uuid NOT NULL,
  "organization_id" uuid,
  "person_id" uuid,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "state" text NOT NULL,
  CONSTRAINT "entitlements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "entitlements_state_allowed" CHECK (state IN ('pending', 'active', 'expired', 'revoked')),
  CONSTRAINT "entitlements_one_beneficiary" CHECK (num_nonnulls(organization_id, person_id) = 1),
  CONSTRAINT "entitlements_valid_interval" CHECK (valid_to IS NULL OR valid_to > valid_from),
  CONSTRAINT "entitlements_offering_version_id_fkey" FOREIGN KEY ("offering_version_id") REFERENCES "offering_versions" ("id"),
  CONSTRAINT "entitlements_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "entitlements_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "entitlements" IS 'Granted package access';

CREATE TABLE "financial_obligations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "issuer_id" uuid NOT NULL,
  "payer_person_id" uuid,
  "payer_organization_id" uuid,
  "payer_key" text NOT NULL,
  "household_id" uuid,
  "enrollment_id" uuid,
  "reference" text NOT NULL,
  "description" text NOT NULL,
  "amount" numeric(18,6) NOT NULL,
  "currency" text NOT NULL,
  "due_at" timestamptz,
  "state" text NOT NULL,
  "evidence_id" uuid,
  CONSTRAINT "financial_obligations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "financial_obligations_issuer_id_reference_key" UNIQUE ("issuer_id", "reference"),
  CONSTRAINT "financial_obligations_id_currency_key" UNIQUE ("id", "currency"),
  CONSTRAINT "financial_obligations_id_currency_issuer_id_payer_key_key" UNIQUE ("id", "currency", "issuer_id", "payer_key"),
  CONSTRAINT "financial_obligations_payer" CHECK (num_nonnulls(payer_person_id,payer_organization_id) = 1),
  CONSTRAINT "financial_obligations_positive" CHECK (amount > 0),
  CONSTRAINT "financial_obligations_state_allowed" CHECK (state IN ('open', 'cancelled')),
  CONSTRAINT "financial_obligations_payer_key" CHECK ((payer_person_id IS NOT NULL AND payer_organization_id IS NULL AND payer_key = 'person:' || payer_person_id::text) OR (payer_organization_id IS NOT NULL AND payer_person_id IS NULL AND payer_key = 'org:' || payer_organization_id::text)),
  CONSTRAINT "financial_obligations_household_context" CHECK (household_id IS NULL OR payer_person_id IS NOT NULL),
  CONSTRAINT "financial_obligations_issuer_id_fkey" FOREIGN KEY ("issuer_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "financial_obligations_payer_person_id_fkey" FOREIGN KEY ("payer_person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "financial_obligations_payer_organization_id_fkey" FOREIGN KEY ("payer_organization_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "financial_obligations_household_id_fkey" FOREIGN KEY ("household_id") REFERENCES "households" ("id"),
  CONSTRAINT "financial_obligations_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "financial_obligations_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code"),
  CONSTRAINT "financial_obligations_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "financial_obligations" IS 'Identified amount owed before or independently of invoice';

CREATE TABLE "funding_allocations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "award_id" uuid NOT NULL,
  "deployment_id" uuid NOT NULL,
  "amount" numeric(18,6) NOT NULL,
  CONSTRAINT "funding_allocations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_allocations_id_award_id_deployment_id_key" UNIQUE ("id", "award_id", "deployment_id"),
  CONSTRAINT "funding_allocations_award_id_fkey" FOREIGN KEY ("award_id") REFERENCES "funding_awards" ("id"),
  CONSTRAINT "funding_allocations_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id")
);
COMMENT ON TABLE "funding_allocations" IS 'Award budget assigned to deployment';

CREATE TABLE "funding_award_eligible_deployments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "award_id" uuid NOT NULL,
  "deployment_id" uuid NOT NULL,
  "evidence_id" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "funding_award_eligible_deployments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_award_eligible_deployments_award_id_deployme_34c09e5772" UNIQUE ("award_id", "deployment_id", "valid_from"),
  CONSTRAINT "funding_award_deployment_period" CHECK (valid_to IS NULL OR valid_to > valid_from),
  CONSTRAINT "funding_award_deployment_nonoverlap" EXCLUDE USING gist ("award_id" WITH =, "deployment_id" WITH =, tstzrange(valid_from, valid_to, '[)') WITH &&),
  CONSTRAINT "funding_award_eligible_deployments_award_id_fkey" FOREIGN KEY ("award_id") REFERENCES "funding_awards" ("id"),
  CONSTRAINT "funding_award_eligible_deployments_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id"),
  CONSTRAINT "funding_award_eligible_deployments_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "funding_award_eligible_deployments" IS 'Explicit approved deployment scope for award';

CREATE TABLE "funding_claims" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "allocation_id" uuid NOT NULL,
  "amount" numeric(18,6) NOT NULL,
  "state" text NOT NULL,
  "submitted_at" timestamptz,
  "award_id" uuid NOT NULL,
  "deployment_id" uuid NOT NULL,
  "currency" text NOT NULL,
  "budget_version_id" uuid NOT NULL,
  CONSTRAINT "funding_claims_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_claims_id_budget_version_id_deployment_id_currency_key" UNIQUE ("id", "budget_version_id", "deployment_id", "currency"),
  CONSTRAINT "funding_claims_id_award_id_currency_key" UNIQUE ("id", "award_id", "currency"),
  CONSTRAINT "funding_claims_state_allowed" CHECK (state IN ('draft', 'submitted', 'approved', 'rejected')),
  CONSTRAINT "funding_claims_allocation" FOREIGN KEY ("allocation_id", "award_id", "deployment_id") REFERENCES "funding_allocations" ("id", "award_id", "deployment_id"),
  CONSTRAINT "funding_claims_award_currency" FOREIGN KEY ("award_id", "currency") REFERENCES "funding_awards" ("id", "currency"),
  CONSTRAINT "funding_claims_budget" FOREIGN KEY ("budget_version_id", "award_id") REFERENCES "funding_budget_versions" ("id", "award_id"),
  CONSTRAINT "funding_claims_positive" CHECK (amount > 0),
  CONSTRAINT "funding_claims_allocation_id_fkey" FOREIGN KEY ("allocation_id") REFERENCES "funding_allocations" ("id"),
  CONSTRAINT "funding_claims_award_id_fkey" FOREIGN KEY ("award_id") REFERENCES "funding_awards" ("id"),
  CONSTRAINT "funding_claims_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id"),
  CONSTRAINT "funding_claims_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code"),
  CONSTRAINT "funding_claims_budget_version_id_fkey" FOREIGN KEY ("budget_version_id") REFERENCES "funding_budget_versions" ("id")
);
COMMENT ON TABLE "funding_claims" IS 'Claim against allocation';

CREATE TABLE "funding_claim_evidence" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "claim_id" uuid NOT NULL,
  "enrollment_id" uuid,
  "document_version_id" uuid,
  "outcome_id" uuid,
  CONSTRAINT "funding_claim_evidence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_claim_evidence_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "funding_claims" ("id"),
  CONSTRAINT "funding_claim_evidence_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "funding_claim_evidence_document_version_id_fkey" FOREIGN KEY ("document_version_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "funding_claim_evidence_outcome_id_fkey" FOREIGN KEY ("outcome_id") REFERENCES "class_outcomes" ("id")
);
COMMENT ON TABLE "funding_claim_evidence" IS 'Evidence for funding claim';

CREATE TABLE "funding_disbursements" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "award_id" uuid NOT NULL,
  "claim_id" uuid,
  "amount" numeric(18,6) NOT NULL,
  "reference" text NOT NULL,
  "received_at" timestamptz NOT NULL,
  "state" text NOT NULL,
  "currency" text NOT NULL,
  "reconciliation_evidence_id" uuid,
  "reconciled_by" uuid,
  "reconciled_at" timestamptz,
  CONSTRAINT "funding_disbursements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_disbursements_award_id_reference_key" UNIQUE ("award_id", "reference"),
  CONSTRAINT "funding_disbursements_state_allowed" CHECK (state IN ('pending', 'received', 'reconciled', 'reversed')),
  CONSTRAINT "funding_disbursements_award_currency" FOREIGN KEY ("award_id", "currency") REFERENCES "funding_awards" ("id", "currency"),
  CONSTRAINT "funding_disbursements_claim_context" FOREIGN KEY ("claim_id", "award_id", "currency") REFERENCES "funding_claims" ("id", "award_id", "currency"),
  CONSTRAINT "funding_disbursements_reconciliation" CHECK (state <> 'reconciled' OR (reconciliation_evidence_id IS NOT NULL AND reconciled_by IS NOT NULL AND reconciled_at IS NOT NULL)),
  CONSTRAINT "funding_disbursements_award_id_fkey" FOREIGN KEY ("award_id") REFERENCES "funding_awards" ("id"),
  CONSTRAINT "funding_disbursements_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "funding_claims" ("id"),
  CONSTRAINT "funding_disbursements_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code"),
  CONSTRAINT "funding_disbursements_reconciliation_evidence_id_fkey" FOREIGN KEY ("reconciliation_evidence_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "funding_disbursements_reconciled_by_fkey" FOREIGN KEY ("reconciled_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "funding_disbursements" IS 'Received funding settlement and reconciliation';

CREATE TABLE "initiative_deployments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "initiative_id" uuid NOT NULL,
  "deployment_id" uuid NOT NULL,
  CONSTRAINT "initiative_deployments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "initiative_deployments_initiative_id_deployment_id_key" UNIQUE ("initiative_id", "deployment_id"),
  CONSTRAINT "initiative_deployments_initiative_id_fkey" FOREIGN KEY ("initiative_id") REFERENCES "initiatives" ("id"),
  CONSTRAINT "initiative_deployments_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id")
);
COMMENT ON TABLE "initiative_deployments" IS 'Participating operational deliveries';

CREATE TABLE "instructional_capacity_commitments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "capacity_offer_id" uuid NOT NULL,
  "class_id" uuid NOT NULL,
  "seats" integer NOT NULL,
  "expires_at" timestamptz,
  "state" text NOT NULL,
  CONSTRAINT "instructional_capacity_commitments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "instructional_capacity_commitments_positive_seats" CHECK (seats > 0),
  CONSTRAINT "instructional_capacity_commitments_state_allowed" CHECK (state IN ('held', 'committed', 'released', 'expired')),
  CONSTRAINT "instructional_capacity_commitments_capacity_offer_id_fkey" FOREIGN KEY ("capacity_offer_id") REFERENCES "instructional_capacity_offers" ("id"),
  CONSTRAINT "instructional_capacity_commitments_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id")
);
COMMENT ON TABLE "instructional_capacity_commitments" IS 'Seats committed against provider capacity and canonical Class';

CREATE TABLE "learner_benefits" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "entitlement_id" uuid,
  "award_id" uuid,
  "unit" text NOT NULL,
  "currency" text,
  "authorized_quantity" numeric(18,6) NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "learner_benefits_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "learner_benefits_unit_allowed" CHECK (unit IN ('money', 'session', 'class', 'credit')),
  CONSTRAINT "learner_benefits_positive_quantity" CHECK (authorized_quantity > 0),
  CONSTRAINT "learner_benefits_currency_unit" CHECK ((unit = 'money') = (currency IS NOT NULL)),
  CONSTRAINT "learner_benefits_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "learner_benefits_entitlement_id_fkey" FOREIGN KEY ("entitlement_id") REFERENCES "entitlements" ("id"),
  CONSTRAINT "learner_benefits_award_id_fkey" FOREIGN KEY ("award_id") REFERENCES "funding_awards" ("id"),
  CONSTRAINT "learner_benefits_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code")
);
COMMENT ON TABLE "learner_benefits" IS 'Funded or purchased learner entitlement balance';

CREATE TABLE "learner_benefit_entries" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "benefit_id" uuid NOT NULL,
  "enrollment_id" uuid,
  "kind" text NOT NULL,
  "quantity" numeric(18,6) NOT NULL,
  "request_key" uuid NOT NULL,
  "occurred_at" timestamptz NOT NULL,
  "predecessor_id" uuid,
  "adjusted_by" uuid,
  "adjustment_evidence_id" uuid,
  "adjustment_direction" text,
  CONSTRAINT "learner_benefit_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "learner_benefit_entries_benefit_id_request_key_key" UNIQUE ("benefit_id", "request_key"),
  CONSTRAINT "learner_benefit_entries_benefit_id_id_key" UNIQUE ("benefit_id", "id"),
  CONSTRAINT "learner_benefit_entries_kind_allowed" CHECK (kind IN ('reserve', 'release', 'consume', 'reverse', 'adjust')),
  CONSTRAINT "learner_benefit_entries_predecessor" FOREIGN KEY ("benefit_id", "predecessor_id") REFERENCES "learner_benefit_entries" ("benefit_id", "id"),
  CONSTRAINT "learner_benefit_entries_positive" CHECK (quantity > 0),
  CONSTRAINT "learner_benefit_entries_predecessor_required" CHECK (kind NOT IN ('release','reverse') OR predecessor_id IS NOT NULL),
  CONSTRAINT "learner_benefit_entries_adjustment" CHECK ((kind = 'adjust' AND adjusted_by IS NOT NULL AND adjustment_evidence_id IS NOT NULL AND adjustment_direction IS NOT NULL AND adjustment_direction IN ('increase','decrease')) OR (kind <> 'adjust' AND adjustment_direction IS NULL AND adjusted_by IS NULL AND adjustment_evidence_id IS NULL)),
  CONSTRAINT "learner_benefit_entries_benefit_id_fkey" FOREIGN KEY ("benefit_id") REFERENCES "learner_benefits" ("id"),
  CONSTRAINT "learner_benefit_entries_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "learner_benefit_entries_predecessor_id_fkey" FOREIGN KEY ("predecessor_id") REFERENCES "learner_benefit_entries" ("id"),
  CONSTRAINT "learner_benefit_entries_adjusted_by_fkey" FOREIGN KEY ("adjusted_by") REFERENCES "persons" ("id"),
  CONSTRAINT "learner_benefit_entries_adjustment_evidence_id_fkey" FOREIGN KEY ("adjustment_evidence_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "learner_benefit_entries" IS 'Append-only reserve, consume and reverse benefit ledger';

CREATE TABLE "learner_competency_sources" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "decision_id" uuid NOT NULL,
  "source_id" uuid NOT NULL,
  CONSTRAINT "learner_competency_sources_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "learner_competency_sources_decision_id_source_id_key" UNIQUE ("decision_id", "source_id"),
  CONSTRAINT "learner_competency_sources_decision_id_fkey" FOREIGN KEY ("decision_id") REFERENCES "learner_competency_decisions" ("id"),
  CONSTRAINT "learner_competency_sources_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "competency_determinations" ("id")
);
COMMENT ON TABLE "learner_competency_sources" IS 'Class evidence adopted into a cross-Class determination';

CREATE TABLE "learner_lesson_notes" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_enrollment_id" uuid NOT NULL,
  "lesson_id" uuid NOT NULL,
  "body" text NOT NULL,
  "revision" integer NOT NULL DEFAULT 1,
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "learner_lesson_notes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "learner_lesson_notes_class_enrollment_id_lesson_id_key" UNIQUE ("class_enrollment_id", "lesson_id"),
  CONSTRAINT "learner_lesson_notes_revision_positive" CHECK (revision >= 1),
  CONSTRAINT "learner_lesson_notes_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "learner_lesson_notes_lesson_id_fkey" FOREIGN KEY ("lesson_id") REFERENCES "lessons" ("id")
);
COMMENT ON TABLE "learner_lesson_notes" IS 'Private learner-authored note for a lesson in a Class';

CREATE TABLE "learning_outcome_correction_requests" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_enrollment_id" uuid NOT NULL,
  "expected_outcome_id" uuid NOT NULL,
  "credential_issuance_id" uuid,
  "evidence_id" uuid NOT NULL,
  "requested_by" uuid NOT NULL,
  "reason" text NOT NULL,
  "state" text NOT NULL,
  "reviewed_by" uuid,
  "reviewed_at" timestamptz,
  "replacement_outcome_id" uuid,
  "replacement_credential_id" uuid,
  CONSTRAINT "learning_outcome_correction_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "learning_correction_expected_context" FOREIGN KEY ("class_enrollment_id", "expected_outcome_id") REFERENCES "class_outcomes" ("class_enrollment_id", "id"),
  CONSTRAINT "learning_correction_replacement_context" FOREIGN KEY ("class_enrollment_id", "replacement_outcome_id") REFERENCES "class_outcomes" ("class_enrollment_id", "id"),
  CONSTRAINT "learning_correction_review" CHECK (state NOT IN ('approved','rejected','applied') OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)),
  CONSTRAINT "learning_correction_applied" CHECK (state <> 'applied' OR replacement_outcome_id IS NOT NULL),
  CONSTRAINT "learning_outcome_correction_requests_state_allowed" CHECK (state IN ('submitted', 'approved', 'rejected', 'applied', 'cancelled')),
  CONSTRAINT "learning_correction_replacement_only_when_applied" CHECK (replacement_outcome_id IS NULL OR state = 'applied'),
  CONSTRAINT "learning_correction_successor" FOREIGN KEY ("replacement_outcome_id", "expected_outcome_id") REFERENCES "class_outcomes" ("id", "supersedes_id"),
  CONSTRAINT "learning_outcome_correction_requests_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "learning_outcome_correction_requests_expected_outcome_id_fkey" FOREIGN KEY ("expected_outcome_id") REFERENCES "class_outcomes" ("id"),
  CONSTRAINT "learning_outcome_correction_requests_credential_issu_86524d3d93" FOREIGN KEY ("credential_issuance_id") REFERENCES "credential_issuances" ("id"),
  CONSTRAINT "learning_outcome_correction_requests_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "learning_outcome_correction_requests_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "persons" ("id"),
  CONSTRAINT "learning_outcome_correction_requests_reviewed_by_fkey" FOREIGN KEY ("reviewed_by") REFERENCES "persons" ("id"),
  CONSTRAINT "learning_outcome_correction_requests_replacement_out_6714c68272" FOREIGN KEY ("replacement_outcome_id") REFERENCES "class_outcomes" ("id"),
  CONSTRAINT "learning_outcome_correction_requests_replacement_cre_e38cbac653" FOREIGN KEY ("replacement_credential_id") REFERENCES "credential_issuances" ("id")
);
COMMENT ON TABLE "learning_outcome_correction_requests" IS 'Review supplemental evidence for correction of exact learning decision';

CREATE TABLE "learning_requirements" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "offering_version_id" uuid NOT NULL,
  "course_version_id" uuid,
  "competency_version_id" uuid,
  "required_course_version_id" uuid,
  "refresh_after_days" integer,
  "rule" jsonb NOT NULL,
  CONSTRAINT "learning_requirements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "learning_requirements_offering_version_id_fkey" FOREIGN KEY ("offering_version_id") REFERENCES "offering_versions" ("id"),
  CONSTRAINT "learning_requirements_course_version_id_fkey" FOREIGN KEY ("course_version_id") REFERENCES "course_versions" ("id"),
  CONSTRAINT "learning_requirements_competency_version_id_fkey" FOREIGN KEY ("competency_version_id") REFERENCES "competency_versions" ("id"),
  CONSTRAINT "learning_requirements_required_course_version_id_fkey" FOREIGN KEY ("required_course_version_id") REFERENCES "course_versions" ("id")
);
COMMENT ON TABLE "learning_requirements" IS 'Prerequisite or refresher rule for an offering/course';

CREATE TABLE "learner_requirement_assignments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "enrollment_id" uuid NOT NULL,
  "requirement_id" uuid NOT NULL,
  "assigned_by" uuid,
  "due_at" timestamptz,
  "state" text NOT NULL,
  "outcome_id" uuid,
  CONSTRAINT "learner_requirement_assignments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "learner_requirement_assignments_state_allowed" CHECK (state IN ('assigned', 'satisfied', 'waived', 'expired', 'cancelled')),
  CONSTRAINT "learner_requirement_assignments_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "learner_requirement_assignments_requirement_id_fkey" FOREIGN KEY ("requirement_id") REFERENCES "learning_requirements" ("id"),
  CONSTRAINT "learner_requirement_assignments_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "persons" ("id"),
  CONSTRAINT "learner_requirement_assignments_outcome_id_fkey" FOREIGN KEY ("outcome_id") REFERENCES "class_outcomes" ("id")
);
COMMENT ON TABLE "learner_requirement_assignments" IS 'Required foundation or refresher learning for a participant';

CREATE TABLE "offering_courses" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "offering_version_id" uuid NOT NULL,
  "course_version_id" uuid NOT NULL,
  "required" boolean NOT NULL,
  "position" integer NOT NULL,
  CONSTRAINT "offering_courses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "offering_courses_offering_version_id_course_version_id_key" UNIQUE ("offering_version_id", "course_version_id"),
  CONSTRAINT "offering_courses_offering_version_id_fkey" FOREIGN KEY ("offering_version_id") REFERENCES "offering_versions" ("id"),
  CONSTRAINT "offering_courses_course_version_id_fkey" FOREIGN KEY ("course_version_id") REFERENCES "course_versions" ("id")
);
COMMENT ON TABLE "offering_courses" IS 'Course releases included in package';

CREATE TABLE "official_academic_grades" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "student_record_id" uuid NOT NULL,
  "outcome_id" uuid NOT NULL,
  "term_id" uuid,
  "issuer_id" uuid NOT NULL,
  "actor_id" uuid NOT NULL,
  "result" jsonb NOT NULL,
  "finalized_at" timestamptz NOT NULL,
  "supersedes_id" uuid,
  "class_enrollment_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "operation_capability_id" uuid NOT NULL,
  "capability_code" text NOT NULL,
  "capability_enabled" boolean NOT NULL,
  "is_current" boolean NOT NULL DEFAULT true,
  "grade_checkpoint_id" uuid NOT NULL,
  CONSTRAINT "official_academic_grades_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "official_academic_grades_supersedes_id_key" UNIQUE ("supersedes_id"),
  CONSTRAINT "official_academic_grades_student_record_id_class_enr_55234927bc" UNIQUE ("student_record_id", "class_enrollment_id", "grade_checkpoint_id", "id"),
  CONSTRAINT "official_academic_grades_not_self_superseding" CHECK (supersedes_id IS NULL OR supersedes_id <> id),
  CONSTRAINT "official_academic_grades_predecessor_same_key" FOREIGN KEY ("student_record_id", "class_enrollment_id", "grade_checkpoint_id", "supersedes_id") REFERENCES "official_academic_grades" ("student_record_id", "class_enrollment_id", "grade_checkpoint_id", "id"),
  CONSTRAINT "official_academic_grades_outcome_checkpoint" FOREIGN KEY ("class_enrollment_id", "grade_checkpoint_id", "outcome_id") REFERENCES "class_outcomes" ("class_enrollment_id", "grade_checkpoint_id", "id"),
  CONSTRAINT "official_academic_grades_enrollment_operation" FOREIGN KEY ("class_enrollment_id", "operation_id") REFERENCES "class_enrollments" ("id", "operation_id"),
  CONSTRAINT "official_academic_grades_capability" CHECK (capability_code = 'institutional_academic_record' AND capability_enabled = true),
  CONSTRAINT "official_academic_grades_capability_fk" FOREIGN KEY ("operation_capability_id", "operation_id", "capability_code", "capability_enabled") REFERENCES "operation_capabilities" ("id", "operation_id", "capability_code", "enabled"),
  CONSTRAINT "official_academic_grades_issuer_operator" FOREIGN KEY ("operation_id", "issuer_id") REFERENCES "operations" ("id", "operator_id"),
  CONSTRAINT "official_academic_grades_student_record_id_fkey" FOREIGN KEY ("student_record_id") REFERENCES "academic_student_records" ("id"),
  CONSTRAINT "official_academic_grades_outcome_id_fkey" FOREIGN KEY ("outcome_id") REFERENCES "class_outcomes" ("id"),
  CONSTRAINT "official_academic_grades_term_id_fkey" FOREIGN KEY ("term_id") REFERENCES "academic_terms" ("id"),
  CONSTRAINT "official_academic_grades_issuer_id_fkey" FOREIGN KEY ("issuer_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "official_academic_grades_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id"),
  CONSTRAINT "official_academic_grades_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "official_academic_grades" ("id"),
  CONSTRAINT "official_academic_grades_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "official_academic_grades_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "official_academic_grades_operation_capability_id_fkey" FOREIGN KEY ("operation_capability_id") REFERENCES "operation_capabilities" ("id"),
  CONSTRAINT "official_academic_grades_grade_checkpoint_id_fkey" FOREIGN KEY ("grade_checkpoint_id") REFERENCES "class_grade_checkpoints" ("id")
);
COMMENT ON TABLE "official_academic_grades" IS 'Authorized adoption of common class grade';

CREATE TABLE "academic_record_grade_pins" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "issuance_id" uuid NOT NULL,
  "grade_id" uuid NOT NULL,
  CONSTRAINT "academic_record_grade_pins_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "academic_record_grade_pins_issuance_id_grade_id_key" UNIQUE ("issuance_id", "grade_id"),
  CONSTRAINT "academic_record_grade_pins_issuance_id_fkey" FOREIGN KEY ("issuance_id") REFERENCES "academic_record_issuances" ("id"),
  CONSTRAINT "academic_record_grade_pins_grade_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "official_academic_grades" ("id")
);
COMMENT ON TABLE "academic_record_grade_pins" IS 'Exact official grade revision included in an issued academic record';

CREATE TABLE "credit_awards" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "student_record_id" uuid NOT NULL,
  "grade_id" uuid,
  "issuer_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "operation_capability_id" uuid NOT NULL,
  "capability_code" text NOT NULL,
  "capability_enabled" boolean NOT NULL,
  "credits" numeric(18,6) NOT NULL,
  "subject" text NOT NULL,
  "awarded_at" timestamptz NOT NULL,
  "recognition_id" uuid,
  CONSTRAINT "credit_awards_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "credit_awards_capability" CHECK (capability_code = 'institutional_academic_record' AND capability_enabled = true),
  CONSTRAINT "credit_awards_capability_fk" FOREIGN KEY ("operation_capability_id", "operation_id", "capability_code", "capability_enabled") REFERENCES "operation_capabilities" ("id", "operation_id", "capability_code", "enabled"),
  CONSTRAINT "credit_awards_issuer_operator" FOREIGN KEY ("operation_id", "issuer_id") REFERENCES "operations" ("id", "operator_id"),
  CONSTRAINT "credit_awards_student_record_id_fkey" FOREIGN KEY ("student_record_id") REFERENCES "academic_student_records" ("id"),
  CONSTRAINT "credit_awards_grade_id_fkey" FOREIGN KEY ("grade_id") REFERENCES "official_academic_grades" ("id"),
  CONSTRAINT "credit_awards_issuer_id_fkey" FOREIGN KEY ("issuer_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "credit_awards_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "credit_awards_operation_capability_id_fkey" FOREIGN KEY ("operation_capability_id") REFERENCES "operation_capabilities" ("id"),
  CONSTRAINT "credit_awards_recognition_id_fkey" FOREIGN KEY ("recognition_id") REFERENCES "academic_recognition_decisions" ("id")
);
COMMENT ON TABLE "credit_awards" IS 'Formal academic credit decision';

CREATE TABLE "academic_requirement_fulfillments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "student_record_id" uuid NOT NULL,
  "requirement_set_id" uuid NOT NULL,
  "requirement_key" text NOT NULL,
  "credit_award_id" uuid,
  "recognition_id" uuid,
  "decided_by" uuid NOT NULL,
  "decided_at" timestamptz NOT NULL,
  CONSTRAINT "academic_requirement_fulfillments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "academic_requirement_fulfillments_student_record_id_fkey" FOREIGN KEY ("student_record_id") REFERENCES "academic_student_records" ("id"),
  CONSTRAINT "academic_requirement_fulfillments_requirement_set_id_fkey" FOREIGN KEY ("requirement_set_id") REFERENCES "graduation_requirements" ("id"),
  CONSTRAINT "academic_requirement_fulfillments_credit_award_id_fkey" FOREIGN KEY ("credit_award_id") REFERENCES "credit_awards" ("id"),
  CONSTRAINT "academic_requirement_fulfillments_recognition_id_fkey" FOREIGN KEY ("recognition_id") REFERENCES "academic_recognition_decisions" ("id"),
  CONSTRAINT "academic_requirement_fulfillments_decided_by_fkey" FOREIGN KEY ("decided_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "academic_requirement_fulfillments" IS 'Evidence satisfying a published graduation or progression requirement';

CREATE TABLE "prices" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "offering_version_id" uuid NOT NULL,
  "amount" numeric(18,6) NOT NULL,
  "currency" text NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "prices_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "prices_nonnegative" CHECK (amount >= 0),
  CONSTRAINT "prices_valid_interval" CHECK (valid_to IS NULL OR valid_to > valid_from),
  CONSTRAINT "prices_offering_version_id_fkey" FOREIGN KEY ("offering_version_id") REFERENCES "offering_versions" ("id"),
  CONSTRAINT "prices_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code")
);
COMMENT ON TABLE "prices" IS 'Offering price and currency';

CREATE TABLE "invoice_lines" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "invoice_id" uuid NOT NULL,
  "issuer_id" uuid NOT NULL,
  "payer_key" text NOT NULL,
  "invoice_state" text NOT NULL,
  "price_id" uuid,
  "enrollment_id" uuid,
  "description" text NOT NULL,
  "amount" numeric(18,6) NOT NULL,
  "obligation_id" uuid,
  "currency" text NOT NULL,
  CONSTRAINT "invoice_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "invoice_lines_id_invoice_id_currency_key" UNIQUE ("id", "invoice_id", "currency"),
  CONSTRAINT "invoice_lines_invoice_currency" FOREIGN KEY ("invoice_id", "currency") REFERENCES "invoices" ("id", "currency"),
  CONSTRAINT "invoice_lines_obligation_currency" FOREIGN KEY ("obligation_id", "currency") REFERENCES "financial_obligations" ("id", "currency"),
  CONSTRAINT "invoice_lines_state_allowed" CHECK (invoice_state IN ('draft', 'issued', 'void')),
  CONSTRAINT "invoice_lines_amount" CHECK (amount >= 0),
  CONSTRAINT "invoice_lines_invoice_payer" FOREIGN KEY ("invoice_id", "currency", "issuer_id", "payer_key", "invoice_state") REFERENCES "invoices" ("id", "currency", "issuer_id", "payer_key", "state"),
  CONSTRAINT "invoice_lines_obligation_payer" FOREIGN KEY ("obligation_id", "currency", "issuer_id", "payer_key") REFERENCES "financial_obligations" ("id", "currency", "issuer_id", "payer_key"),
  CONSTRAINT "invoice_lines_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices" ("id"),
  CONSTRAINT "invoice_lines_issuer_id_fkey" FOREIGN KEY ("issuer_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "invoice_lines_price_id_fkey" FOREIGN KEY ("price_id") REFERENCES "prices" ("id"),
  CONSTRAINT "invoice_lines_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "invoice_lines_obligation_id_fkey" FOREIGN KEY ("obligation_id") REFERENCES "financial_obligations" ("id"),
  CONSTRAINT "invoice_lines_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code")
);
COMMENT ON TABLE "invoice_lines" IS 'Itemized obligation';

CREATE TABLE "professional_service_requests" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid NOT NULL,
  "deployment_id" uuid,
  "learner_id" uuid,
  "class_enrollment_id" uuid,
  "capability_id" uuid NOT NULL,
  "requested_by" uuid NOT NULL,
  "requested_at" timestamptz NOT NULL,
  "request_summary" text,
  "state" text NOT NULL,
  CONSTRAINT "professional_service_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "professional_service_requests_id_operation_id_key" UNIQUE ("id", "operation_id"),
  CONSTRAINT "professional_service_requests_state_allowed" CHECK (state IN ('open', 'matched', 'fulfilled', 'cancelled')),
  CONSTRAINT "professional_service_requests_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "professional_service_requests_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id"),
  CONSTRAINT "professional_service_requests_learner_id_fkey" FOREIGN KEY ("learner_id") REFERENCES "persons" ("id"),
  CONSTRAINT "professional_service_requests_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "professional_service_requests_capability_id_fkey" FOREIGN KEY ("capability_id") REFERENCES "capabilities" ("id"),
  CONSTRAINT "professional_service_requests_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "professional_service_requests" IS 'Demand for an instructional or support service before a provider is selected';

CREATE TABLE "prospects" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "person_id" uuid,
  "contact_kind" text,
  "contact_value" text,
  "status" text NOT NULL,
  CONSTRAINT "prospects_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "prospects_status_allowed" CHECK (status IN ('new', 'contacted', 'qualified', 'converted', 'closed')),
  CONSTRAINT "prospects_contact_kind_allowed" CHECK (contact_kind IS NULL OR contact_kind IN ('email', 'phone')),
  CONSTRAINT "prospects_converted_person" CHECK (status <> 'converted' OR person_id IS NOT NULL),
  CONSTRAINT "prospects_reachable" CHECK (person_id IS NOT NULL OR (contact_kind IS NOT NULL AND contact_value IS NOT NULL)),
  CONSTRAINT "prospects_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "prospects_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "prospects" IS 'Interest that converts to a person';

CREATE TABLE "campaign_list_members" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "list_id" uuid NOT NULL,
  "prospect_id" uuid NOT NULL,
  CONSTRAINT "campaign_list_members_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "campaign_list_members_list_id_prospect_id_key" UNIQUE ("list_id", "prospect_id"),
  CONSTRAINT "campaign_list_members_list_id_fkey" FOREIGN KEY ("list_id") REFERENCES "campaign_lists" ("id"),
  CONSTRAINT "campaign_list_members_prospect_id_fkey" FOREIGN KEY ("prospect_id") REFERENCES "prospects" ("id")
);
COMMENT ON TABLE "campaign_list_members" IS 'Audience membership';

CREATE TABLE "purchase_orders" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "buyer_person_id" uuid,
  "buyer_organization_id" uuid,
  "seller_organization_id" uuid NOT NULL,
  "currency" text NOT NULL,
  "request_key" uuid NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_orders_request_key_key" UNIQUE ("request_key"),
  CONSTRAINT "purchase_orders_id_currency_seller_organization_id_key" UNIQUE ("id", "currency", "seller_organization_id"),
  CONSTRAINT "purchase_orders_one_buyer" CHECK (num_nonnulls(buyer_person_id,buyer_organization_id)=1),
  CONSTRAINT "purchase_orders_state_allowed" CHECK (state IN ('draft','submitted','accepted','cancelled','completed')),
  CONSTRAINT "purchase_orders_buyer_person_id_fkey" FOREIGN KEY ("buyer_person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "purchase_orders_buyer_organization_id_fkey" FOREIGN KEY ("buyer_organization_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "purchase_orders_seller_organization_id_fkey" FOREIGN KEY ("seller_organization_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "purchase_orders_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code")
);
COMMENT ON TABLE "purchase_orders" IS 'Canonical commercial purchase commitment';

CREATE TABLE "purchase_order_lines" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "order_id" uuid NOT NULL,
  "offering_version_id" uuid NOT NULL,
  "price_id" uuid NOT NULL,
  "quantity" integer NOT NULL,
  "unit_amount" numeric(18,6) NOT NULL,
  "currency" text NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "purchase_order_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_order_lines_id_order_id_currency_key" UNIQUE ("id", "order_id", "currency"),
  CONSTRAINT "purchase_order_lines_quantity" CHECK (quantity>0),
  CONSTRAINT "purchase_order_lines_amount" CHECK (unit_amount>=0),
  CONSTRAINT "purchase_order_lines_state_allowed" CHECK (state IN ('open','fulfilled','cancelled','refunded')),
  CONSTRAINT "purchase_order_lines_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "purchase_orders" ("id"),
  CONSTRAINT "purchase_order_lines_offering_version_id_fkey" FOREIGN KEY ("offering_version_id") REFERENCES "offering_versions" ("id"),
  CONSTRAINT "purchase_order_lines_price_id_fkey" FOREIGN KEY ("price_id") REFERENCES "prices" ("id"),
  CONSTRAINT "purchase_order_lines_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code")
);
COMMENT ON TABLE "purchase_order_lines" IS 'Pinned purchase offer line and quantity';

CREATE TABLE "qualification_definitions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "code" text NOT NULL,
  "title" text NOT NULL,
  CONSTRAINT "qualification_definitions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "qualification_definitions_owner_id_code_key" UNIQUE ("owner_id", "code"),
  CONSTRAINT "qualification_definitions_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "qualification_definitions" IS 'Reusable qualification framework';

CREATE TABLE "refunds" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "payment_id" uuid NOT NULL,
  "external_id" text NOT NULL,
  "amount" numeric(18,6) NOT NULL,
  "state" text NOT NULL,
  "occurred_at" timestamptz NOT NULL,
  CONSTRAINT "refunds_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "refunds_payment_id_external_id_key" UNIQUE ("payment_id", "external_id"),
  CONSTRAINT "refunds_id_payment_id_key" UNIQUE ("id", "payment_id"),
  CONSTRAINT "refunds_state_allowed" CHECK (state IN ('pending', 'settled', 'failed', 'cancelled')),
  CONSTRAINT "refunds_positive" CHECK (amount > 0),
  CONSTRAINT "refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments" ("id")
);
COMMENT ON TABLE "refunds" IS 'Payment reversal';

CREATE TABLE "financial_receipts" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "payment_id" uuid,
  "refund_id" uuid,
  "issuer_id" uuid NOT NULL,
  "receipt_number" text NOT NULL,
  "issued_at" timestamptz NOT NULL,
  "snapshot" jsonb NOT NULL,
  CONSTRAINT "financial_receipts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "financial_receipts_issuer_id_receipt_number_key" UNIQUE ("issuer_id", "receipt_number"),
  CONSTRAINT "financial_receipts_one_transaction" CHECK (num_nonnulls(payment_id, refund_id) = 1),
  CONSTRAINT "financial_receipts_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments" ("id"),
  CONSTRAINT "financial_receipts_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "refunds" ("id"),
  CONSTRAINT "financial_receipts_issuer_id_fkey" FOREIGN KEY ("issuer_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "financial_receipts" IS 'Immutable issued receipt for settled payment or refund';

CREATE TABLE "payment_line_allocations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "payment_id" uuid NOT NULL,
  "refund_id" uuid,
  "invoice_id" uuid NOT NULL,
  "invoice_line_id" uuid NOT NULL,
  "currency" text NOT NULL,
  "amount" numeric(18,6) NOT NULL,
  "allocated_at" timestamptz NOT NULL,
  "allocated_by" uuid NOT NULL,
  "request_key" uuid NOT NULL,
  CONSTRAINT "payment_line_allocations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_line_allocations_payment_id_request_key_key" UNIQUE ("payment_id", "request_key"),
  CONSTRAINT "payment_line_allocations_payment" FOREIGN KEY ("payment_id", "invoice_id", "currency") REFERENCES "payments" ("id", "invoice_id", "currency"),
  CONSTRAINT "payment_line_allocations_line" FOREIGN KEY ("invoice_line_id", "invoice_id", "currency") REFERENCES "invoice_lines" ("id", "invoice_id", "currency"),
  CONSTRAINT "payment_line_allocations_refund" FOREIGN KEY ("refund_id", "payment_id") REFERENCES "refunds" ("id", "payment_id"),
  CONSTRAINT "payment_line_allocations_positive" CHECK (amount > 0),
  CONSTRAINT "payment_line_allocations_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments" ("id"),
  CONSTRAINT "payment_line_allocations_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "refunds" ("id"),
  CONSTRAINT "payment_line_allocations_invoice_id_fkey" FOREIGN KEY ("invoice_id") REFERENCES "invoices" ("id"),
  CONSTRAINT "payment_line_allocations_invoice_line_id_fkey" FOREIGN KEY ("invoice_line_id") REFERENCES "invoice_lines" ("id"),
  CONSTRAINT "payment_line_allocations_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code"),
  CONSTRAINT "payment_line_allocations_allocated_by_fkey" FOREIGN KEY ("allocated_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "payment_line_allocations" IS 'Settled payment or refund applied to invoice line';

CREATE TABLE "payment_provider_events" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "provider" text NOT NULL,
  "provider_account" text NOT NULL,
  "external_event_id" text NOT NULL,
  "payment_id" uuid,
  "refund_id" uuid,
  "verified_at" timestamptz NOT NULL,
  "event_kind" text NOT NULL,
  "payload_digest" text NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "payment_provider_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "payment_provider_events_provider_provider_account_ex_24bb86f4da" UNIQUE ("provider", "provider_account", "external_event_id"),
  CONSTRAINT "payment_provider_events_state_allowed" CHECK (state IN ('received', 'applied', 'rejected')),
  CONSTRAINT "payment_provider_events_at_most_one_target" CHECK (num_nonnulls(payment_id,refund_id) <= 1),
  CONSTRAINT "payment_provider_events_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments" ("id"),
  CONSTRAINT "payment_provider_events_refund_id_fkey" FOREIGN KEY ("refund_id") REFERENCES "refunds" ("id")
);
COMMENT ON TABLE "payment_provider_events" IS 'Verified provider event for payment/refund reconciliation';

CREATE TABLE "registration_windows" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "deployment_id" uuid NOT NULL,
  "class_id" uuid,
  "opens_at" timestamptz NOT NULL,
  "closes_at" timestamptz,
  "capacity" integer,
  "audience" text NOT NULL,
  "eligibility" jsonb NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "registration_windows_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "registration_windows_class_deployment" FOREIGN KEY ("class_id", "deployment_id") REFERENCES "classes" ("id", "deployment_id"),
  CONSTRAINT "registration_windows_state_allowed" CHECK (state IN ('draft', 'open', 'closed', 'cancelled')),
  CONSTRAINT "registration_windows_audience_allowed" CHECK (audience IN ('enrolled', 'invited', 'open')),
  CONSTRAINT "registration_windows_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id"),
  CONSTRAINT "registration_windows_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id")
);
COMMENT ON TABLE "registration_windows" IS 'Enrollment availability, no Class duplicate';

CREATE TABLE "relationship_types" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "code" text NOT NULL,
  "source_kind" text NOT NULL,
  "target_kind" text NOT NULL,
  "requires_acyclic" boolean NOT NULL DEFAULT false,
  CONSTRAINT "relationship_types_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "relationship_types_code_source_kind_target_kind_key" UNIQUE ("code", "source_kind", "target_kind"),
  CONSTRAINT "relationship_types_source_kind_allowed" CHECK (source_kind IN ('organization', 'site', 'operation', 'network', 'program', 'offering', 'deployment', 'class', 'initiative')),
  CONSTRAINT "relationship_types_target_kind_allowed" CHECK (target_kind IN ('organization', 'site', 'operation', 'network', 'program', 'offering', 'deployment', 'class', 'initiative'))
);
COMMENT ON TABLE "relationship_types" IS 'Allowed endpoint kinds and semantics';

CREATE TABLE "requirements" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "jurisdiction_id" uuid,
  "code" text NOT NULL,
  "title" text NOT NULL,
  CONSTRAINT "requirements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "requirements_owner_id_code_key" UNIQUE ("owner_id", "code"),
  CONSTRAINT "requirements_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "requirements_jurisdiction_id_fkey" FOREIGN KEY ("jurisdiction_id") REFERENCES "jurisdictions" ("id")
);
COMMENT ON TABLE "requirements" IS 'Controlled readiness or compliance requirement';

CREATE TABLE "requirement_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "requirement_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "criteria" jsonb NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "requirement_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "requirement_versions_requirement_id_revision_key" UNIQUE ("requirement_id", "revision"),
  CONSTRAINT "requirement_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "requirement_versions_requirement_id_fkey" FOREIGN KEY ("requirement_id") REFERENCES "requirements" ("id")
);
COMMENT ON TABLE "requirement_versions" IS 'Published requirements';

CREATE TABLE "funding_eligibility_requirements" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "opportunity_id" uuid NOT NULL,
  "requirement_version_id" uuid NOT NULL,
  "verifying_organization_id" uuid NOT NULL,
  "scope_kind" text NOT NULL,
  "source_id" uuid,
  CONSTRAINT "funding_eligibility_requirements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_eligibility_requirements_opportunity_id_requ_0f0ba8286f" UNIQUE ("opportunity_id", "requirement_version_id"),
  CONSTRAINT "funding_eligibility_requirements_id_opportunity_id_key" UNIQUE ("id", "opportunity_id"),
  CONSTRAINT "funding_eligibility_requirements_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "funding_opportunities" ("id"),
  CONSTRAINT "funding_eligibility_requirements_requirement_version_id_fkey" FOREIGN KEY ("requirement_version_id") REFERENCES "requirement_versions" ("id"),
  CONSTRAINT "funding_eligibility_requirements_verifying_organization_id_fkey" FOREIGN KEY ("verifying_organization_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "funding_eligibility_requirements_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "funding_eligibility_requirements" IS 'Opportunity-specific eligibility criterion';

CREATE TABLE "funding_eligibility_evaluations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "application_id" uuid NOT NULL,
  "requirement_id" uuid NOT NULL,
  "opportunity_id" uuid NOT NULL,
  "evaluated_by" uuid NOT NULL,
  "evidence_id" uuid NOT NULL,
  "decision" text NOT NULL,
  "evaluated_at" timestamptz NOT NULL,
  "supersedes_id" uuid,
  "is_current" boolean NOT NULL DEFAULT true,
  CONSTRAINT "funding_eligibility_evaluations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_eligibility_evaluations_supersedes_id_key" UNIQUE ("supersedes_id"),
  CONSTRAINT "funding_eligibility_evaluations_application_id_requi_89a8f12572" UNIQUE ("application_id", "requirement_id", "id"),
  CONSTRAINT "funding_eligibility_evaluations_id_application_id_decision_key" UNIQUE ("id", "application_id", "decision"),
  CONSTRAINT "funding_eligibility_evaluations_application" FOREIGN KEY ("application_id", "opportunity_id") REFERENCES "funding_applications" ("id", "opportunity_id"),
  CONSTRAINT "funding_eligibility_evaluations_criterion" FOREIGN KEY ("requirement_id", "opportunity_id") REFERENCES "funding_eligibility_requirements" ("id", "opportunity_id"),
  CONSTRAINT "funding_eligibility_evaluations_decision_allowed" CHECK (decision IN ('eligible', 'ineligible', 'waived')),
  CONSTRAINT "funding_eligibility_evaluations_no_self" CHECK (supersedes_id IS NULL OR supersedes_id <> id),
  CONSTRAINT "funding_eligibility_evaluations_predecessor" FOREIGN KEY ("application_id", "requirement_id", "supersedes_id") REFERENCES "funding_eligibility_evaluations" ("application_id", "requirement_id", "id"),
  CONSTRAINT "funding_eligibility_evaluations_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "funding_applications" ("id"),
  CONSTRAINT "funding_eligibility_evaluations_requirement_id_fkey" FOREIGN KEY ("requirement_id") REFERENCES "funding_eligibility_requirements" ("id"),
  CONSTRAINT "funding_eligibility_evaluations_opportunity_id_fkey" FOREIGN KEY ("opportunity_id") REFERENCES "funding_opportunities" ("id"),
  CONSTRAINT "funding_eligibility_evaluations_evaluated_by_fkey" FOREIGN KEY ("evaluated_by") REFERENCES "persons" ("id"),
  CONSTRAINT "funding_eligibility_evaluations_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "funding_eligibility_evaluations_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "funding_eligibility_evaluations" ("id")
);
COMMENT ON TABLE "funding_eligibility_evaluations" IS 'Evidence-backed eligibility decision per application criterion';

CREATE TABLE "funding_award_eligibility_pins" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "award_id" uuid NOT NULL,
  "application_id" uuid NOT NULL,
  "evaluation_id" uuid NOT NULL,
  "decision" text NOT NULL,
  CONSTRAINT "funding_award_eligibility_pins_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_award_eligibility_pins_award_id_evaluation_id_key" UNIQUE ("award_id", "evaluation_id"),
  CONSTRAINT "funding_award_eligibility_pins_decision_allowed" CHECK (decision IN ('eligible', 'waived')),
  CONSTRAINT "funding_award_eligibility_pins_application" FOREIGN KEY ("award_id", "application_id") REFERENCES "funding_awards" ("id", "application_id"),
  CONSTRAINT "funding_award_eligibility_pins_evaluation" FOREIGN KEY ("evaluation_id", "application_id", "decision") REFERENCES "funding_eligibility_evaluations" ("id", "application_id", "decision"),
  CONSTRAINT "funding_award_eligibility_pins_award_id_fkey" FOREIGN KEY ("award_id") REFERENCES "funding_awards" ("id"),
  CONSTRAINT "funding_award_eligibility_pins_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "funding_applications" ("id"),
  CONSTRAINT "funding_award_eligibility_pins_evaluation_id_fkey" FOREIGN KEY ("evaluation_id") REFERENCES "funding_eligibility_evaluations" ("id")
);
COMMENT ON TABLE "funding_award_eligibility_pins" IS 'Exact eligibility decisions relied on for award';

CREATE TABLE "graduation_requirement_lines" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "graduation_requirement_id" uuid NOT NULL,
  "requirement_version_id" uuid NOT NULL,
  "required" boolean NOT NULL,
  CONSTRAINT "graduation_requirement_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "graduation_requirement_lines_graduation_requirement__2d50ad2893" UNIQUE ("graduation_requirement_id", "requirement_version_id"),
  CONSTRAINT "graduation_requirement_lines_graduation_requirement_id_fkey" FOREIGN KEY ("graduation_requirement_id") REFERENCES "graduation_requirements" ("id"),
  CONSTRAINT "graduation_requirement_lines_requirement_version_id_fkey" FOREIGN KEY ("requirement_version_id") REFERENCES "requirement_versions" ("id")
);
COMMENT ON TABLE "graduation_requirement_lines" IS 'Requirement version included in a published graduation policy';

CREATE TABLE "health_compliance_records" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "requirement_version_id" uuid NOT NULL,
  "evidence_id" uuid,
  "reviewer_id" uuid,
  "state" text NOT NULL,
  "due_on" date,
  "expires_on" date,
  "reviewed_at" timestamptz,
  CONSTRAINT "health_compliance_records_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "health_compliance_records_state_allowed" CHECK (state IN ('pending', 'verified', 'rejected', 'expired')),
  CONSTRAINT "health_compliance_records_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "health_compliance_records_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "health_compliance_records_requirement_version_id_fkey" FOREIGN KEY ("requirement_version_id") REFERENCES "requirement_versions" ("id"),
  CONSTRAINT "health_compliance_records_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "health_compliance_records_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "health_compliance_records" IS 'Restricted health requirement evidence and review';

CREATE TABLE "return_to_participation_clearances" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "visit_id" uuid,
  "evidence_id" uuid,
  "reviewer_id" uuid NOT NULL,
  "decision" text NOT NULL,
  "effective_at" timestamptz NOT NULL,
  "expires_at" timestamptz,
  CONSTRAINT "return_to_participation_clearances_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "return_to_participation_clearances_decision_allowed" CHECK (decision IN ('cleared', 'restricted', 'denied')),
  CONSTRAINT "return_to_participation_clearances_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "return_to_participation_clearances_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "return_to_participation_clearances_visit_id_fkey" FOREIGN KEY ("visit_id") REFERENCES "health_visits" ("id"),
  CONSTRAINT "return_to_participation_clearances_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "return_to_participation_clearances_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "return_to_participation_clearances" IS 'Health clearance applicable to school and non-school operations';

CREATE TABLE "roles" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "code" text NOT NULL,
  "name" text NOT NULL,
  CONSTRAINT "roles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "roles_code_key" UNIQUE ("code")
);
COMMENT ON TABLE "roles" IS 'Reusable responsibility definition';

CREATE TABLE "role_permissions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "role_id" uuid NOT NULL,
  "permission_id" uuid NOT NULL,
  CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "role_permissions_role_id_permission_id_key" UNIQUE ("role_id", "permission_id"),
  CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles" ("id"),
  CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions" ("id")
);
COMMENT ON TABLE "role_permissions" IS 'Permission membership';

CREATE TABLE "rubrics" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "title" text NOT NULL,
  CONSTRAINT "rubrics_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "rubrics_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "rubrics" IS 'Reusable evaluation criteria identity';

CREATE TABLE "rubric_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "rubric_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "rubric_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "rubric_versions_rubric_id_revision_key" UNIQUE ("rubric_id", "revision"),
  CONSTRAINT "rubric_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "rubric_versions_rubric_id_fkey" FOREIGN KEY ("rubric_id") REFERENCES "rubrics" ("id")
);
COMMENT ON TABLE "rubric_versions" IS 'Pinned rubric release';

CREATE TABLE "gradebook_items" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_id" uuid NOT NULL,
  "assignment_id" uuid,
  "administration_id" uuid,
  "administration_purpose" text,
  "administration_key" text NOT NULL,
  "activity_id" uuid,
  "title" text NOT NULL,
  "category" text NOT NULL,
  "max_points" numeric(18,6),
  "weight" numeric(18,6),
  "rubric_version_id" uuid,
  CONSTRAINT "gradebook_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "gradebook_items_id_administration_key_key" UNIQUE ("id", "administration_key"),
  CONSTRAINT "gradebook_items_id_class_id_administration_key_key" UNIQUE ("id", "class_id", "administration_key"),
  CONSTRAINT "gradebook_items_administration_purpose_allowed" CHECK (administration_purpose IS NULL OR administration_purpose = 'assessed'),
  CONSTRAINT "gradebook_items_administration_key" CHECK ((administration_id IS NULL AND administration_purpose IS NULL AND administration_key = 'none') OR (administration_id IS NOT NULL AND administration_purpose = 'assessed' AND administration_key = administration_id::text)),
  CONSTRAINT "gradebook_items_assessed_administration" FOREIGN KEY ("administration_id", "class_id", "administration_purpose") REFERENCES "assessment_administrations" ("id", "class_id", "purpose"),
  CONSTRAINT "gradebook_items_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id"),
  CONSTRAINT "gradebook_items_assignment_id_fkey" FOREIGN KEY ("assignment_id") REFERENCES "assignments" ("id"),
  CONSTRAINT "gradebook_items_administration_id_fkey" FOREIGN KEY ("administration_id") REFERENCES "assessment_administrations" ("id"),
  CONSTRAINT "gradebook_items_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities" ("id"),
  CONSTRAINT "gradebook_items_rubric_version_id_fkey" FOREIGN KEY ("rubric_version_id") REFERENCES "rubric_versions" ("id")
);
COMMENT ON TABLE "gradebook_items" IS 'One graded work column, source explicitly typed';

CREATE TABLE "evaluations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "item_id" uuid NOT NULL,
  "administration_key" text NOT NULL,
  "class_enrollment_id" uuid NOT NULL,
  "class_id" uuid NOT NULL,
  CONSTRAINT "evaluations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "evaluations_item_id_class_enrollment_id_key" UNIQUE ("item_id", "class_enrollment_id"),
  CONSTRAINT "evaluations_id_class_enrollment_id_administration_key_key" UNIQUE ("id", "class_enrollment_id", "administration_key"),
  CONSTRAINT "evaluations_item_administration" FOREIGN KEY ("item_id", "administration_key") REFERENCES "gradebook_items" ("id", "administration_key"),
  CONSTRAINT "evaluations_enrollment_class" FOREIGN KEY ("class_enrollment_id", "class_id") REFERENCES "class_enrollments" ("id", "class_id"),
  CONSTRAINT "evaluations_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "gradebook_items" ("id"),
  CONSTRAINT "evaluations_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "evaluations_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id")
);
COMMENT ON TABLE "evaluations" IS 'Authoritative gradebook result identity';

CREATE TABLE "rubric_criteria" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "rubric_version_id" uuid NOT NULL,
  "title" text NOT NULL,
  "max_points" numeric(18,6) NOT NULL,
  "position" integer NOT NULL,
  CONSTRAINT "rubric_criteria_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "rubric_criteria_rubric_version_id_fkey" FOREIGN KEY ("rubric_version_id") REFERENCES "rubric_versions" ("id")
);
COMMENT ON TABLE "rubric_criteria" IS 'Criteria within rubric release';

CREATE TABLE "safeguarding_cases" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid NOT NULL,
  "subject_id" uuid NOT NULL,
  "case_owner_id" uuid NOT NULL,
  "state" text NOT NULL,
  "details" jsonb NOT NULL,
  CONSTRAINT "safeguarding_cases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "safeguarding_cases_state_allowed" CHECK (state IN ('open', 'triaged', 'investigating', 'resolved', 'closed')),
  CONSTRAINT "safeguarding_cases_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "safeguarding_cases_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "persons" ("id"),
  CONSTRAINT "safeguarding_cases_case_owner_id_fkey" FOREIGN KEY ("case_owner_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "safeguarding_cases" IS 'Restricted safeguarding investigation';

CREATE TABLE "safeguarding_case_access" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "case_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "granted_by" uuid NOT NULL,
  "purpose" text NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "revoked_at" timestamptz,
  CONSTRAINT "safeguarding_case_access_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "safeguarding_case_access_purpose_allowed" CHECK (purpose IN ('case_owner', 'investigator', 'reviewer', 'support')),
  CONSTRAINT "safeguarding_case_access_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "safeguarding_cases" ("id"),
  CONSTRAINT "safeguarding_case_access_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "safeguarding_case_access_granted_by_fkey" FOREIGN KEY ("granted_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "safeguarding_case_access" IS 'Purpose-specific case assignment/access grant';

CREATE TABLE "safeguarding_events" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "case_id" uuid NOT NULL,
  "actor_id" uuid NOT NULL,
  "kind" text NOT NULL,
  "occurred_at" timestamptz NOT NULL,
  "details" jsonb NOT NULL,
  CONSTRAINT "safeguarding_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "safeguarding_events_kind_allowed" CHECK (kind IN ('report', 'triage', 'assignment', 'review', 'escalation', 'external_report', 'resolution', 'other')),
  CONSTRAINT "safeguarding_events_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "safeguarding_cases" ("id"),
  CONSTRAINT "safeguarding_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "safeguarding_events" IS 'Restricted case history';

CREATE TABLE "safeguarding_evidence" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "case_id" uuid NOT NULL,
  "document_version_id" uuid NOT NULL,
  "recorded_by" uuid NOT NULL,
  "recorded_at" timestamptz NOT NULL,
  CONSTRAINT "safeguarding_evidence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "safeguarding_evidence_case_id_document_version_id_key" UNIQUE ("case_id", "document_version_id"),
  CONSTRAINT "safeguarding_evidence_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "safeguarding_cases" ("id"),
  CONSTRAINT "safeguarding_evidence_document_version_id_fkey" FOREIGN KEY ("document_version_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "safeguarding_evidence_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "safeguarding_evidence" IS 'Restricted case evidence with document version lineage';

CREATE TABLE "safeguarding_external_reports" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "case_id" uuid NOT NULL,
  "reporter_id" uuid NOT NULL,
  "agency" text NOT NULL,
  "reference" text,
  "occurred_at" timestamptz NOT NULL,
  "status" text NOT NULL,
  "evidence_id" uuid,
  CONSTRAINT "safeguarding_external_reports_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "safeguarding_external_reports_status_allowed" CHECK (status IN ('prepared', 'submitted', 'acknowledged', 'corrected')),
  CONSTRAINT "safeguarding_external_reports_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "safeguarding_cases" ("id"),
  CONSTRAINT "safeguarding_external_reports_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "persons" ("id"),
  CONSTRAINT "safeguarding_external_reports_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "safeguarding_external_reports" IS 'External agency reporting record and follow-up';

CREATE TABLE "safeguarding_reports" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid NOT NULL,
  "case_id" uuid,
  "reporter_id" uuid,
  "mode" text NOT NULL,
  "report" jsonb NOT NULL,
  "received_at" timestamptz NOT NULL,
  CONSTRAINT "safeguarding_reports_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "safeguarding_reports_mode_allowed" CHECK (mode IN ('identified', 'confidential', 'anonymous')),
  CONSTRAINT "safeguarding_reports_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "safeguarding_reports_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "safeguarding_cases" ("id"),
  CONSTRAINT "safeguarding_reports_reporter_id_fkey" FOREIGN KEY ("reporter_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "safeguarding_reports" IS 'Confidential intake, including anonymous reporting';

CREATE TABLE "safeguarding_report_identity" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "report_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  CONSTRAINT "safeguarding_report_identity_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "safeguarding_report_identity_report_id_key" UNIQUE ("report_id"),
  CONSTRAINT "safeguarding_report_identity_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "safeguarding_reports" ("id"),
  CONSTRAINT "safeguarding_report_identity_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "safeguarding_report_identity" IS 'Separately protected identity of confidential reporter';

CREATE TABLE "schedule_templates" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "calendar_id" uuid NOT NULL,
  "title" text NOT NULL,
  "starts_on" date NOT NULL,
  "ends_on" date,
  CONSTRAINT "schedule_templates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "schedule_templates_date_order" CHECK (ends_on IS NULL OR ends_on >= starts_on),
  CONSTRAINT "schedule_templates_calendar_id_fkey" FOREIGN KEY ("calendar_id") REFERENCES "calendars" ("id")
);
COMMENT ON TABLE "schedule_templates" IS 'Reusable local-time timetable pattern, not another calendar';

CREATE TABLE "schedule_template_periods" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "template_id" uuid NOT NULL,
  "weekday" smallint NOT NULL,
  "position" integer NOT NULL,
  "label" text NOT NULL,
  "starts_local" time NOT NULL,
  "ends_local" time NOT NULL,
  CONSTRAINT "schedule_template_periods_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "schedule_template_periods_template_id_weekday_position_key" UNIQUE ("template_id", "weekday", "position"),
  CONSTRAINT "schedule_template_periods_weekday_range" CHECK (weekday BETWEEN 1 AND 7),
  CONSTRAINT "schedule_template_periods_local_order" CHECK (ends_local > starts_local),
  CONSTRAINT "schedule_template_periods_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "schedule_templates" ("id")
);
COMMENT ON TABLE "schedule_template_periods" IS 'Recurring timetable block';

CREATE TABLE "calendar_events" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "calendar_id" uuid NOT NULL,
  "title" text NOT NULL,
  "kind" text NOT NULL,
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz NOT NULL,
  "state" text NOT NULL,
  "recurrence" jsonb,
  "template_period_id" uuid,
  "occurrence_local_date" date,
  CONSTRAINT "calendar_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "calendar_events_template_occurrence_pair" CHECK ((template_period_id IS NULL) = (occurrence_local_date IS NULL)),
  CONSTRAINT "calendar_events_kind_allowed" CHECK (kind IN ('instruction', 'conference', 'tutoring', 'field_trip', 'meeting', 'community_event', 'supervision', 'other')),
  CONSTRAINT "calendar_events_state_allowed" CHECK (state IN ('scheduled', 'cancelled', 'completed')),
  CONSTRAINT "calendar_events_calendar_id_fkey" FOREIGN KEY ("calendar_id") REFERENCES "calendars" ("id"),
  CONSTRAINT "calendar_events_template_period_id_fkey" FOREIGN KEY ("template_period_id") REFERENCES "schedule_template_periods" ("id")
);
COMMENT ON TABLE "calendar_events" IS 'Scheduled occurrence, independent from attendance';

CREATE TABLE "calendar_participants" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "event_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "role" text NOT NULL,
  CONSTRAINT "calendar_participants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "calendar_participants_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "calendar_events" ("id"),
  CONSTRAINT "calendar_participants_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "calendar_participants" IS 'Expected event participant';

CREATE TABLE "class_sessions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_id" uuid NOT NULL,
  "delivery_mode" text NOT NULL,
  "event_id" uuid NOT NULL,
  "state" text NOT NULL,
  "actual_start" timestamptz,
  "actual_end" timestamptz,
  CONSTRAINT "class_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "class_sessions_id_delivery_mode_key" UNIQUE ("id", "delivery_mode"),
  CONSTRAINT "class_sessions_state_allowed" CHECK (state IN ('scheduled', 'in_progress', 'completed', 'cancelled')),
  CONSTRAINT "class_sessions_delivery_mode_allowed" CHECK (delivery_mode IN ('onsite', 'online_live', 'blended', 'facilitated')),
  CONSTRAINT "class_sessions_mode" FOREIGN KEY ("class_id", "delivery_mode") REFERENCES "classes" ("id", "delivery_mode"),
  CONSTRAINT "class_sessions_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id"),
  CONSTRAINT "class_sessions_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "calendar_events" ("id")
);
COMMENT ON TABLE "class_sessions" IS 'Scheduled instructional occurrence';

CREATE TABLE "conference_slots" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "series_id" uuid NOT NULL,
  "event_id" uuid NOT NULL,
  "capacity" integer NOT NULL,
  CONSTRAINT "conference_slots_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "conference_slots_series_id_fkey" FOREIGN KEY ("series_id") REFERENCES "conference_series" ("id"),
  CONSTRAINT "conference_slots_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "calendar_events" ("id")
);
COMMENT ON TABLE "conference_slots" IS 'Bookable availability';

CREATE TABLE "conference_bookings" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "slot_id" uuid NOT NULL,
  "booker_id" uuid NOT NULL,
  "learner_id" uuid,
  "state" text NOT NULL,
  CONSTRAINT "conference_bookings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "conference_bookings_state_allowed" CHECK (state IN ('booked', 'completed', 'cancelled', 'no_show')),
  CONSTRAINT "conference_bookings_slot_id_fkey" FOREIGN KEY ("slot_id") REFERENCES "conference_slots" ("id"),
  CONSTRAINT "conference_bookings_booker_id_fkey" FOREIGN KEY ("booker_id") REFERENCES "persons" ("id"),
  CONSTRAINT "conference_bookings_learner_id_fkey" FOREIGN KEY ("learner_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "conference_bookings" IS 'Reserved participant conference';

CREATE TABLE "conference_notes" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "booking_id" uuid NOT NULL,
  "author_id" uuid NOT NULL,
  "body" text NOT NULL,
  "visibility" text NOT NULL,
  CONSTRAINT "conference_notes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "conference_notes_visibility_allowed" CHECK (visibility IN ('staff_private', 'authorized_participants')),
  CONSTRAINT "conference_notes_booking_id_fkey" FOREIGN KEY ("booking_id") REFERENCES "conference_bookings" ("id"),
  CONSTRAINT "conference_notes_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "conference_notes" IS 'Scoped conference record';

CREATE TABLE "field_trips" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid NOT NULL,
  "event_id" uuid NOT NULL,
  "destination" text NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "field_trips_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "field_trips_state_allowed" CHECK (state IN ('planned', 'authorized', 'completed', 'cancelled')),
  CONSTRAINT "field_trips_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "field_trips_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "calendar_events" ("id")
);
COMMENT ON TABLE "field_trips" IS 'School or community excursion';

CREATE TABLE "interest_events" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "deployment_id" uuid,
  "event_id" uuid NOT NULL,
  "title" text NOT NULL,
  CONSTRAINT "interest_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "interest_events_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id"),
  CONSTRAINT "interest_events_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "calendar_events" ("id")
);
COMMENT ON TABLE "interest_events" IS 'Recruitment event';

CREATE TABLE "interest_event_registrations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "event_id" uuid NOT NULL,
  "prospect_id" uuid NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "interest_event_registrations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "interest_event_registrations_state_allowed" CHECK (state IN ('registered', 'attended', 'cancelled', 'no_show')),
  CONSTRAINT "interest_event_registrations_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "interest_events" ("id"),
  CONSTRAINT "interest_event_registrations_prospect_id_fkey" FOREIGN KEY ("prospect_id") REFERENCES "prospects" ("id")
);
COMMENT ON TABLE "interest_event_registrations" IS 'Interest event participation';

CREATE TABLE "participation_visits" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "deployment_id" uuid NOT NULL,
  "session_id" uuid,
  "person_id" uuid,
  "recorded_by" uuid,
  "occurred_at" timestamptz NOT NULL,
  "count" integer NOT NULL,
  CONSTRAINT "participation_visits_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "participation_visits_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id"),
  CONSTRAINT "participation_visits_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "class_sessions" ("id"),
  CONSTRAINT "participation_visits_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "participation_visits_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "participation_visits" IS 'Optional walk-in or open attendance outside registered Class participation';

CREATE TABLE "scheduled_reminders" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "event_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "send_at" timestamptz NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "scheduled_reminders_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "scheduled_reminders_state_allowed" CHECK (state IN ('scheduled', 'sent', 'failed', 'cancelled')),
  CONSTRAINT "scheduled_reminders_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "calendar_events" ("id"),
  CONSTRAINT "scheduled_reminders_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "scheduled_reminders" IS 'Scheduled message intent';

CREATE TABLE "sender_identities" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "organization_id" uuid NOT NULL,
  "channel" text NOT NULL,
  "address" text NOT NULL,
  "verified_at" timestamptz,
  CONSTRAINT "sender_identities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sender_identities_organization_id_channel_address_key" UNIQUE ("organization_id", "channel", "address"),
  CONSTRAINT "sender_identities_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "sender_identities" IS 'Verified organization sender';

CREATE TABLE "campaigns" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "sender_id" uuid NOT NULL,
  "title" text NOT NULL,
  "state" text NOT NULL,
  "scheduled_at" timestamptz,
  CONSTRAINT "campaigns_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "campaigns_state_allowed" CHECK (state IN ('draft', 'scheduled', 'sending', 'completed', 'cancelled')),
  CONSTRAINT "campaigns_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "campaigns_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "sender_identities" ("id")
);
COMMENT ON TABLE "campaigns" IS 'Recruitment or engagement campaign';

CREATE TABLE "campaign_recipients" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "campaign_id" uuid NOT NULL,
  "prospect_id" uuid NOT NULL,
  "address" text NOT NULL,
  "normalized_destination" text NOT NULL,
  CONSTRAINT "campaign_recipients_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "campaign_recipients_campaign_id_prospect_id_key" UNIQUE ("campaign_id", "prospect_id"),
  CONSTRAINT "campaign_recipients_campaign_id_normalized_destination_key" UNIQUE ("campaign_id", "normalized_destination"),
  CONSTRAINT "campaign_recipients_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "campaigns" ("id"),
  CONSTRAINT "campaign_recipients_prospect_id_fkey" FOREIGN KEY ("prospect_id") REFERENCES "prospects" ("id")
);
COMMENT ON TABLE "campaign_recipients" IS 'Frozen campaign audience';

CREATE TABLE "campaign_deliveries" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "recipient_id" uuid NOT NULL,
  "provider_ref" text,
  "state" text NOT NULL,
  "attempted_at" timestamptz NOT NULL,
  CONSTRAINT "campaign_deliveries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "campaign_deliveries_state_allowed" CHECK (state IN ('queued', 'sent', 'delivered', 'failed', 'suppressed', 'bounced')),
  CONSTRAINT "campaign_deliveries_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "campaign_recipients" ("id")
);
COMMENT ON TABLE "campaign_deliveries" IS 'Delivery attempt and provider evidence';

CREATE TABLE "session_activities" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "session_id" uuid NOT NULL,
  "activity_id" uuid NOT NULL,
  "position" integer NOT NULL,
  CONSTRAINT "session_activities_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "session_activities_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "class_sessions" ("id"),
  CONSTRAINT "session_activities_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities" ("id")
);
COMMENT ON TABLE "session_activities" IS 'Planned session learning tasks';

CREATE TABLE "session_delivery_runs" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "session_id" uuid NOT NULL,
  "delivery_mode" text NOT NULL,
  "facilitator_id" uuid NOT NULL,
  "state" text NOT NULL,
  "started_at" timestamptz,
  "ended_at" timestamptz,
  "pairing_digest" text,
  "pairing_expires_at" timestamptz,
  CONSTRAINT "session_delivery_runs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "session_delivery_runs_state_allowed" CHECK (state IN ('ready', 'running', 'ended', 'cancelled')),
  CONSTRAINT "session_delivery_runs_delivery_mode_allowed" CHECK (delivery_mode IN ('onsite', 'online_live', 'blended', 'facilitated')),
  CONSTRAINT "session_delivery_runs_mode" FOREIGN KEY ("session_id", "delivery_mode") REFERENCES "class_sessions" ("id", "delivery_mode"),
  CONSTRAINT "session_delivery_runs_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "class_sessions" ("id"),
  CONSTRAINT "session_delivery_runs_facilitator_id_fkey" FOREIGN KEY ("facilitator_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "session_delivery_runs" IS 'Actual execution attempt of a scheduled session';

CREATE TABLE "session_activity_releases" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "run_id" uuid NOT NULL,
  "session_activity_id" uuid,
  "released_by" uuid NOT NULL,
  "prompt" jsonb NOT NULL,
  "released_at" timestamptz NOT NULL,
  "closed_at" timestamptz,
  CONSTRAINT "session_activity_releases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "session_activity_releases_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "session_delivery_runs" ("id"),
  CONSTRAINT "session_activity_releases_session_activity_id_fkey" FOREIGN KEY ("session_activity_id") REFERENCES "session_activities" ("id"),
  CONSTRAINT "session_activity_releases_released_by_fkey" FOREIGN KEY ("released_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "session_activity_releases" IS 'Explicit in-room release of pinned activity or prompt';

CREATE TABLE "session_control_events" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "run_id" uuid NOT NULL,
  "actor_id" uuid NOT NULL,
  "sequence" bigint NOT NULL,
  "command" text NOT NULL,
  "asset_id" uuid,
  "position_seconds" numeric(18,6),
  "occurred_at" timestamptz NOT NULL,
  "request_key" uuid NOT NULL,
  CONSTRAINT "session_control_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "session_control_events_run_id_sequence_key" UNIQUE ("run_id", "sequence"),
  CONSTRAINT "session_control_events_run_id_request_key_key" UNIQUE ("run_id", "request_key"),
  CONSTRAINT "session_control_events_command_allowed" CHECK (command IN ('play', 'pause', 'seek', 'release', 'close', 'advance', 'end')),
  CONSTRAINT "session_control_events_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "session_delivery_runs" ("id"),
  CONSTRAINT "session_control_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id"),
  CONSTRAINT "session_control_events_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets" ("id")
);
COMMENT ON TABLE "session_control_events" IS 'Ordered facilitator playback and control commands';

CREATE TABLE "session_participants" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "session_id" uuid NOT NULL,
  "class_enrollment_id" uuid NOT NULL,
  CONSTRAINT "session_participants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "session_participants_session_id_class_enrollment_id_key" UNIQUE ("session_id", "class_enrollment_id"),
  CONSTRAINT "session_participants_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "class_sessions" ("id"),
  CONSTRAINT "session_participants_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id")
);
COMMENT ON TABLE "session_participants" IS 'Expected class participant';

CREATE TABLE "session_activity_responses" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "release_id" uuid NOT NULL,
  "participant_id" uuid NOT NULL,
  "recorded_by" uuid NOT NULL,
  "client_submission_id" uuid NOT NULL,
  "response" jsonb NOT NULL,
  "assisted" boolean NOT NULL,
  "submitted_at" timestamptz NOT NULL,
  CONSTRAINT "session_activity_responses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "session_activity_responses_release_id_participant_id_4acfcb0cfb" UNIQUE ("release_id", "participant_id", "client_submission_id"),
  CONSTRAINT "session_activity_responses_release_id_fkey" FOREIGN KEY ("release_id") REFERENCES "session_activity_releases" ("id"),
  CONSTRAINT "session_activity_responses_participant_id_fkey" FOREIGN KEY ("participant_id") REFERENCES "session_participants" ("id"),
  CONSTRAINT "session_activity_responses_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "session_activity_responses" IS 'Individual or assisted response to released activity';

CREATE TABLE "session_attendance" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "participant_id" uuid NOT NULL,
  "recorded_by" uuid NOT NULL,
  "state" text NOT NULL,
  "observed_at" timestamptz NOT NULL,
  "supersedes_id" uuid,
  "is_current" boolean NOT NULL DEFAULT true,
  CONSTRAINT "session_attendance_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "session_attendance_supersedes_id_key" UNIQUE ("supersedes_id"),
  CONSTRAINT "session_attendance_participant_id_id_key" UNIQUE ("participant_id", "id"),
  CONSTRAINT "session_attendance_not_self_superseding" CHECK (supersedes_id IS NULL OR supersedes_id <> id),
  CONSTRAINT "session_attendance_predecessor_same_key" FOREIGN KEY ("participant_id", "supersedes_id") REFERENCES "session_attendance" ("participant_id", "id"),
  CONSTRAINT "session_attendance_state_allowed" CHECK (state IN ('present', 'absent', 'late', 'excused', 'partial')),
  CONSTRAINT "session_attendance_participant_id_fkey" FOREIGN KEY ("participant_id") REFERENCES "session_participants" ("id"),
  CONSTRAINT "session_attendance_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "persons" ("id"),
  CONSTRAINT "session_attendance_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "session_attendance" ("id")
);
COMMENT ON TABLE "session_attendance" IS 'Attested instructional attendance revision';

CREATE TABLE "session_presence_evidence" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "run_id" uuid NOT NULL,
  "participant_id" uuid NOT NULL,
  "asserted_by" uuid NOT NULL,
  "kind" text NOT NULL,
  "occurred_at" timestamptz NOT NULL,
  CONSTRAINT "session_presence_evidence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "session_presence_evidence_kind_allowed" CHECK (kind IN ('observed', 'check_in', 'check_out', 'assisted')),
  CONSTRAINT "session_presence_evidence_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "session_delivery_runs" ("id"),
  CONSTRAINT "session_presence_evidence_participant_id_fkey" FOREIGN KEY ("participant_id") REFERENCES "session_participants" ("id"),
  CONSTRAINT "session_presence_evidence_asserted_by_fkey" FOREIGN KEY ("asserted_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "session_presence_evidence" IS 'Independent presence evidence supporting attendance decision';

CREATE TABLE "session_staff" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "session_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "role" text NOT NULL,
  CONSTRAINT "session_staff_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "session_staff_session_id_person_id_role_key" UNIQUE ("session_id", "person_id", "role"),
  CONSTRAINT "session_staff_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "class_sessions" ("id"),
  CONSTRAINT "session_staff_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "session_staff" IS 'Staff responsible for occurrence';

CREATE TABLE "sites" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "name" text NOT NULL,
  "kind" text NOT NULL,
  "timezone" text NOT NULL,
  "address" jsonb,
  "status" text NOT NULL,
  "owner_id" uuid NOT NULL,
  CONSTRAINT "sites_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "sites_kind_allowed" CHECK (kind IN ('physical', 'virtual')),
  CONSTRAINT "sites_status_allowed" CHECK (status IN ('draft', 'active', 'suspended', 'closed')),
  CONSTRAINT "sites_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "sites" IS 'Physical or virtual delivery location';

CREATE TABLE "deployment_sites" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "deployment_id" uuid NOT NULL,
  "site_id" uuid NOT NULL,
  CONSTRAINT "deployment_sites_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "deployment_sites_deployment_id_site_id_key" UNIQUE ("deployment_id", "site_id"),
  CONSTRAINT "deployment_sites_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id"),
  CONSTRAINT "deployment_sites_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites" ("id")
);
COMMENT ON TABLE "deployment_sites" IS 'Delivery site assignment';

CREATE TABLE "entity_refs" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "organization_id" uuid,
  "site_id" uuid,
  "operation_id" uuid,
  "network_id" uuid,
  "program_id" uuid,
  "offering_id" uuid,
  "deployment_id" uuid,
  "class_id" uuid,
  "initiative_id" uuid,
  "kind" text NOT NULL,
  CONSTRAINT "entity_refs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "entity_refs_exactly_one_endpoint" CHECK (num_nonnulls(organization_id, site_id, operation_id, network_id, program_id, offering_id, deployment_id, class_id, initiative_id) = 1),
  CONSTRAINT "entity_refs_kind_matches_endpoint" CHECK ((kind = 'organization' AND organization_id IS NOT NULL) OR (kind = 'site' AND site_id IS NOT NULL) OR (kind = 'operation' AND operation_id IS NOT NULL) OR (kind = 'network' AND network_id IS NOT NULL) OR (kind = 'program' AND program_id IS NOT NULL) OR (kind = 'offering' AND offering_id IS NOT NULL) OR (kind = 'deployment' AND deployment_id IS NOT NULL) OR (kind = 'class' AND class_id IS NOT NULL) OR (kind = 'initiative' AND initiative_id IS NOT NULL)),
  CONSTRAINT "entity_refs_kind_allowed" CHECK (kind IN ('organization', 'site', 'operation', 'network', 'program', 'offering', 'deployment', 'class', 'initiative')),
  CONSTRAINT "entity_refs_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "entity_refs_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites" ("id"),
  CONSTRAINT "entity_refs_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "entity_refs_network_id_fkey" FOREIGN KEY ("network_id") REFERENCES "networks" ("id"),
  CONSTRAINT "entity_refs_program_id_fkey" FOREIGN KEY ("program_id") REFERENCES "programs" ("id"),
  CONSTRAINT "entity_refs_offering_id_fkey" FOREIGN KEY ("offering_id") REFERENCES "offerings" ("id"),
  CONSTRAINT "entity_refs_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id"),
  CONSTRAINT "entity_refs_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id"),
  CONSTRAINT "entity_refs_initiative_id_fkey" FOREIGN KEY ("initiative_id") REFERENCES "initiatives" ("id")
);
COMMENT ON TABLE "entity_refs" IS 'Typed registry for flexible association only';

CREATE TABLE "communication_threads" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "scope_id" uuid NOT NULL,
  "subject" text NOT NULL,
  CONSTRAINT "communication_threads_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "communication_threads_scope_id_fkey" FOREIGN KEY ("scope_id") REFERENCES "entity_refs" ("id")
);
COMMENT ON TABLE "communication_threads" IS 'Scoped correspondence';

CREATE TABLE "communication_messages" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "thread_id" uuid NOT NULL,
  "sender_id" uuid NOT NULL,
  "body" text NOT NULL,
  "sent_at" timestamptz NOT NULL,
  CONSTRAINT "communication_messages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "communication_messages_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "communication_threads" ("id"),
  CONSTRAINT "communication_messages_sender_id_fkey" FOREIGN KEY ("sender_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "communication_messages" IS 'Sent message';

CREATE TABLE "communication_participants" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "thread_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  CONSTRAINT "communication_participants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "communication_participants_thread_id_person_id_key" UNIQUE ("thread_id", "person_id"),
  CONSTRAINT "communication_participants_thread_id_fkey" FOREIGN KEY ("thread_id") REFERENCES "communication_threads" ("id"),
  CONSTRAINT "communication_participants_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "communication_participants" IS 'Authorized thread member';

CREATE TABLE "consent_scopes" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "controller_id" uuid NOT NULL,
  "recipient_id" uuid,
  "scope_id" uuid,
  "purpose" text NOT NULL,
  "policy_version" text NOT NULL,
  CONSTRAINT "consent_scopes_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "consent_scopes_controller_id_fkey" FOREIGN KEY ("controller_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "consent_scopes_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "consent_scopes_scope_id_fkey" FOREIGN KEY ("scope_id") REFERENCES "entity_refs" ("id")
);
COMMENT ON TABLE "consent_scopes" IS 'Explicit processing purpose, controller and recipient';

CREATE TABLE "consents" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "subject_id" uuid NOT NULL,
  "actor_id" uuid NOT NULL,
  "purpose" text NOT NULL,
  "policy_revision" text NOT NULL,
  "decision" text NOT NULL,
  "recorded_at" timestamptz NOT NULL,
  "is_current" boolean NOT NULL DEFAULT true,
  "supersedes_id" uuid,
  "expires_at" timestamptz,
  "consent_scope_id" uuid NOT NULL,
  CONSTRAINT "consents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "consents_supersedes_id_key" UNIQUE ("supersedes_id"),
  CONSTRAINT "consents_subject_id_consent_scope_id_id_key" UNIQUE ("subject_id", "consent_scope_id", "id"),
  CONSTRAINT "consents_expiry_order" CHECK (expires_at IS NULL OR expires_at > recorded_at),
  CONSTRAINT "consents_not_self_superseding" CHECK (supersedes_id IS NULL OR supersedes_id <> id),
  CONSTRAINT "consents_predecessor_same_key" FOREIGN KEY ("subject_id", "consent_scope_id", "supersedes_id") REFERENCES "consents" ("subject_id", "consent_scope_id", "id"),
  CONSTRAINT "consents_decision_allowed" CHECK (decision IN ('granted', 'denied', 'revoked')),
  CONSTRAINT "consents_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "persons" ("id"),
  CONSTRAINT "consents_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id"),
  CONSTRAINT "consents_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "consents" ("id"),
  CONSTRAINT "consents_consent_scope_id_fkey" FOREIGN KEY ("consent_scope_id") REFERENCES "consent_scopes" ("id")
);
COMMENT ON TABLE "consents" IS 'Purpose-specific consent decision';

CREATE TABLE "domain_events" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "scope_id" uuid,
  "event_kind" text NOT NULL,
  "aggregate_type" text NOT NULL,
  "aggregate_id" uuid NOT NULL,
  "occurred_at" timestamptz NOT NULL,
  "payload" jsonb NOT NULL,
  "published_at" timestamptz,
  CONSTRAINT "domain_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "domain_events_scope_id_fkey" FOREIGN KEY ("scope_id") REFERENCES "entity_refs" ("id")
);
COMMENT ON TABLE "domain_events" IS 'Business event and transactional outbox';

CREATE TABLE "equipment_assignments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "equipment_id" uuid NOT NULL,
  "site_id" uuid,
  "person_id" uuid,
  "assigned_by" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "equipment_assignments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "equipment_assignments_equipment_id_fkey" FOREIGN KEY ("equipment_id") REFERENCES "equipment_assets" ("id"),
  CONSTRAINT "equipment_assignments_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites" ("id"),
  CONSTRAINT "equipment_assignments_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "equipment_assignments_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "equipment_assignments" IS 'Effective-dated equipment custody';

CREATE TABLE "field_trip_participants" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "trip_id" uuid NOT NULL,
  "enrollment_id" uuid NOT NULL,
  "consent_id" uuid,
  "state" text NOT NULL,
  CONSTRAINT "field_trip_participants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "field_trip_participants_state_allowed" CHECK (state IN ('invited', 'confirmed', 'attended', 'absent', 'withdrawn')),
  CONSTRAINT "field_trip_participants_trip_id_fkey" FOREIGN KEY ("trip_id") REFERENCES "field_trips" ("id"),
  CONSTRAINT "field_trip_participants_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "field_trip_participants_consent_id_fkey" FOREIGN KEY ("consent_id") REFERENCES "consents" ("id")
);
COMMENT ON TABLE "field_trip_participants" IS 'Trip roster and consent';

CREATE TABLE "field_trip_attendance" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "participant_id" uuid NOT NULL,
  "recorded_by" uuid NOT NULL,
  "state" text NOT NULL,
  "occurred_at" timestamptz NOT NULL,
  CONSTRAINT "field_trip_attendance_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "field_trip_attendance_state_allowed" CHECK (state IN ('present', 'absent', 'excused')),
  CONSTRAINT "field_trip_attendance_participant_id_fkey" FOREIGN KEY ("participant_id") REFERENCES "field_trip_participants" ("id"),
  CONSTRAINT "field_trip_attendance_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "field_trip_attendance" IS 'Actual trip participation evidence';

CREATE TABLE "launch_workflows" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid,
  "site_id" uuid NOT NULL,
  "owner_id" uuid NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "launch_workflows_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "launch_workflows_state_allowed" CHECK (state IN ('draft', 'in_progress', 'completed', 'cancelled')),
  CONSTRAINT "launch_workflows_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "launch_workflows_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites" ("id"),
  CONSTRAINT "launch_workflows_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "launch_workflows" IS 'Durable establishment workflow';

CREATE TABLE "blueprint_launches" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "version_id" uuid NOT NULL,
  "launch_id" uuid NOT NULL,
  "applied_by" uuid NOT NULL,
  "applied_at" timestamptz NOT NULL,
  CONSTRAINT "blueprint_launches_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "blueprint_launches_version_id_launch_id_key" UNIQUE ("version_id", "launch_id"),
  CONSTRAINT "blueprint_launches_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "deployment_blueprint_versions" ("id"),
  CONSTRAINT "blueprint_launches_launch_id_fkey" FOREIGN KEY ("launch_id") REFERENCES "launch_workflows" ("id"),
  CONSTRAINT "blueprint_launches_applied_by_fkey" FOREIGN KEY ("applied_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "blueprint_launches" IS 'Application of a blueprint to existing canonical launch workflow';

CREATE TABLE "marketing_packages" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "site_id" uuid,
  "title" text NOT NULL,
  CONSTRAINT "marketing_packages_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "marketing_packages_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "marketing_packages_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites" ("id")
);
COMMENT ON TABLE "marketing_packages" IS 'Branded recruitment collateral collection';

CREATE TABLE "marketing_package_releases" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "package_id" uuid NOT NULL,
  "brand_version_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "approved_by" uuid,
  "state" text NOT NULL,
  "content" jsonb NOT NULL,
  CONSTRAINT "marketing_package_releases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "marketing_package_releases_package_id_revision_key" UNIQUE ("package_id", "revision"),
  CONSTRAINT "marketing_package_releases_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "marketing_package_releases_package_id_fkey" FOREIGN KEY ("package_id") REFERENCES "marketing_packages" ("id"),
  CONSTRAINT "marketing_package_releases_brand_version_id_fkey" FOREIGN KEY ("brand_version_id") REFERENCES "brand_versions" ("id"),
  CONSTRAINT "marketing_package_releases_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "marketing_package_releases" IS 'Approved branded collateral and output manifest';

CREATE TABLE "marketing_package_artifacts" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "release_id" uuid NOT NULL,
  "asset_id" uuid NOT NULL,
  "format" text NOT NULL,
  CONSTRAINT "marketing_package_artifacts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "marketing_package_artifacts_release_id_asset_id_key" UNIQUE ("release_id", "asset_id"),
  CONSTRAINT "marketing_package_artifacts_format_allowed" CHECK (format IN ('pdf', 'image', 'document', 'presentation', 'other')),
  CONSTRAINT "marketing_package_artifacts_release_id_fkey" FOREIGN KEY ("release_id") REFERENCES "marketing_package_releases" ("id"),
  CONSTRAINT "marketing_package_artifacts_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets" ("id")
);
COMMENT ON TABLE "marketing_package_artifacts" IS 'Generated artifact in a released package';

CREATE TABLE "media_releases" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "asset_id" uuid NOT NULL,
  "consent_id" uuid,
  "rights_basis" text NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "media_releases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "media_releases_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets" ("id"),
  CONSTRAINT "media_releases_consent_id_fkey" FOREIGN KEY ("consent_id") REFERENCES "consents" ("id")
);
COMMENT ON TABLE "media_releases" IS 'Rights or subject release evidence';

CREATE TABLE "medication_authorizations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "consent_id" uuid NOT NULL,
  "details" jsonb NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "medication_authorizations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "medication_authorizations_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "medication_authorizations_consent_id_fkey" FOREIGN KEY ("consent_id") REFERENCES "consents" ("id")
);
COMMENT ON TABLE "medication_authorizations" IS 'Restricted consent and medication terms';

CREATE TABLE "medication_administrations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "authorization_id" uuid NOT NULL,
  "actor_id" uuid NOT NULL,
  "administered_at" timestamptz NOT NULL,
  "details" jsonb NOT NULL,
  CONSTRAINT "medication_administrations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "medication_administrations_authorization_id_fkey" FOREIGN KEY ("authorization_id") REFERENCES "medication_authorizations" ("id"),
  CONSTRAINT "medication_administrations_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "medication_administrations" IS 'Actual medication record';

CREATE TABLE "metric_observations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "metric_version_id" uuid NOT NULL,
  "scope_id" uuid NOT NULL,
  "value" numeric(18,6) NOT NULL,
  "period_start" date NOT NULL,
  "period_end" date NOT NULL,
  "evidence_id" uuid,
  "computed_at" timestamptz NOT NULL,
  "source_cutoff_at" timestamptz NOT NULL,
  "population_count" bigint NOT NULL,
  "input_digest" text NOT NULL,
  CONSTRAINT "metric_observations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "metric_observations_id_metric_version_id_key" UNIQUE ("id", "metric_version_id"),
  CONSTRAINT "metric_observations_population_count" CHECK (population_count >= 0),
  CONSTRAINT "metric_observations_cutoff" CHECK (source_cutoff_at <= computed_at),
  CONSTRAINT "metric_observations_period" CHECK (period_end >= period_start),
  CONSTRAINT "metric_observations_metric_version_id_fkey" FOREIGN KEY ("metric_version_id") REFERENCES "metric_versions" ("id"),
  CONSTRAINT "metric_observations_scope_id_fkey" FOREIGN KEY ("scope_id") REFERENCES "entity_refs" ("id"),
  CONSTRAINT "metric_observations_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "metric_observations" IS 'External or manually verified metric fact, not duplicate operational counts';

CREATE TABLE "operation_sites" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid NOT NULL,
  "site_id" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "operation_sites_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "operation_sites_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "operation_sites_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites" ("id")
);
COMMENT ON TABLE "operation_sites" IS 'Approved delivery locations';

CREATE TABLE "qualification_site_proposals" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "applicant_id" uuid NOT NULL,
  "title" text NOT NULL,
  "location_context" jsonb NOT NULL,
  "converted_site_id" uuid,
  "state" text NOT NULL,
  CONSTRAINT "qualification_site_proposals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "qualification_site_proposals_id_applicant_id_key" UNIQUE ("id", "applicant_id"),
  CONSTRAINT "qualification_site_proposals_conversion" CHECK ((state = 'converted') = (converted_site_id IS NOT NULL)),
  CONSTRAINT "qualification_site_proposals_state_allowed" CHECK (state IN ('proposed', 'converted', 'withdrawn')),
  CONSTRAINT "qualification_site_proposals_applicant_id_fkey" FOREIGN KEY ("applicant_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "qualification_site_proposals_converted_site_id_fkey" FOREIGN KEY ("converted_site_id") REFERENCES "sites" ("id")
);
COMMENT ON TABLE "qualification_site_proposals" IS 'Prospective facility context before a real Site is established';

CREATE TABLE "relationships" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "source_id" uuid NOT NULL,
  "target_id" uuid NOT NULL,
  "type_id" uuid NOT NULL,
  "state" text NOT NULL,
  "proposed_by" uuid NOT NULL,
  "accepted_by" uuid,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "relationships_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "relationships_distinct_endpoints" CHECK (source_id <> target_id),
  CONSTRAINT "relationships_accepted_actor" CHECK (state <> 'accepted' OR accepted_by IS NOT NULL),
  CONSTRAINT "relationships_state_allowed" CHECK (state IN ('proposed', 'accepted', 'rejected', 'expired', 'revoked')),
  CONSTRAINT "relationships_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "entity_refs" ("id"),
  CONSTRAINT "relationships_target_id_fkey" FOREIGN KEY ("target_id") REFERENCES "entity_refs" ("id"),
  CONSTRAINT "relationships_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "relationship_types" ("id"),
  CONSTRAINT "relationships_proposed_by_fkey" FOREIGN KEY ("proposed_by") REFERENCES "persons" ("id"),
  CONSTRAINT "relationships_accepted_by_fkey" FOREIGN KEY ("accepted_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "relationships" IS 'Proposed or accepted institutional association';

CREATE TABLE "attribution_rules" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "relationship_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "rule" jsonb NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "attribution_rules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "attribution_rules_relationship_id_revision_key" UNIQUE ("relationship_id", "revision"),
  CONSTRAINT "attribution_rules_id_relationship_id_key" UNIQUE ("id", "relationship_id"),
  CONSTRAINT "attribution_rules_relationship_id_fkey" FOREIGN KEY ("relationship_id") REFERENCES "relationships" ("id")
);
COMMENT ON TABLE "attribution_rules" IS 'Effective attribution terms';

CREATE TABLE "authority_grants" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "relationship_id" uuid NOT NULL,
  "grantee_id" uuid NOT NULL,
  "permission_id" uuid NOT NULL,
  "scope_id" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "revoked_at" timestamptz,
  CONSTRAINT "authority_grants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "authority_grants_relationship_id_fkey" FOREIGN KEY ("relationship_id") REFERENCES "relationships" ("id"),
  CONSTRAINT "authority_grants_grantee_id_fkey" FOREIGN KEY ("grantee_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "authority_grants_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions" ("id"),
  CONSTRAINT "authority_grants_scope_id_fkey" FOREIGN KEY ("scope_id") REFERENCES "entity_refs" ("id")
);
COMMENT ON TABLE "authority_grants" IS 'Explicit delegated business authority';

CREATE TABLE "outcome_attributions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "rule_id" uuid NOT NULL,
  "relationship_id" uuid NOT NULL,
  "attendance_id" uuid,
  "outcome_id" uuid,
  "attributed_at" timestamptz NOT NULL,
  "fact_at" timestamptz NOT NULL,
  CONSTRAINT "outcome_attributions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "outcome_attributions_rule_id_attendance_id_key" UNIQUE ("rule_id", "attendance_id"),
  CONSTRAINT "outcome_attributions_rule_id_outcome_id_key" UNIQUE ("rule_id", "outcome_id"),
  CONSTRAINT "outcome_attributions_rule_relationship" FOREIGN KEY ("rule_id", "relationship_id") REFERENCES "attribution_rules" ("id", "relationship_id"),
  CONSTRAINT "outcome_attributions_one_source" CHECK (num_nonnulls(attendance_id,outcome_id) = 1),
  CONSTRAINT "outcome_attributions_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "attribution_rules" ("id"),
  CONSTRAINT "outcome_attributions_relationship_id_fkey" FOREIGN KEY ("relationship_id") REFERENCES "relationships" ("id"),
  CONSTRAINT "outcome_attributions_attendance_id_fkey" FOREIGN KEY ("attendance_id") REFERENCES "session_attendance" ("id"),
  CONSTRAINT "outcome_attributions_outcome_id_fkey" FOREIGN KEY ("outcome_id") REFERENCES "class_outcomes" ("id")
);
COMMENT ON TABLE "outcome_attributions" IS 'Governed attribution of individual attendance or outcomes';

CREATE TABLE "participation_attributions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "enrollment_id" uuid NOT NULL,
  "rule_id" uuid NOT NULL,
  "relationship_id" uuid NOT NULL,
  "attributed_at" timestamptz NOT NULL,
  "fact_at" timestamptz NOT NULL,
  CONSTRAINT "participation_attributions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "participation_attributions_enrollment_id_rule_id_key" UNIQUE ("enrollment_id", "rule_id"),
  CONSTRAINT "participation_attributions_rule_relationship" FOREIGN KEY ("rule_id", "relationship_id") REFERENCES "attribution_rules" ("id", "relationship_id"),
  CONSTRAINT "participation_attributions_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "participation_attributions_rule_id_fkey" FOREIGN KEY ("rule_id") REFERENCES "attribution_rules" ("id"),
  CONSTRAINT "participation_attributions_relationship_id_fkey" FOREIGN KEY ("relationship_id") REFERENCES "relationships" ("id")
);
COMMENT ON TABLE "participation_attributions" IS 'Evidence-backed attribution of enrollment';

CREATE TABLE "relationship_agreements" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "relationship_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "terms" jsonb NOT NULL,
  "accepted_at" timestamptz NOT NULL,
  "accepted_by" uuid NOT NULL,
  CONSTRAINT "relationship_agreements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "relationship_agreements_relationship_id_revision_key" UNIQUE ("relationship_id", "revision"),
  CONSTRAINT "relationship_agreements_relationship_id_fkey" FOREIGN KEY ("relationship_id") REFERENCES "relationships" ("id"),
  CONSTRAINT "relationship_agreements_accepted_by_fkey" FOREIGN KEY ("accepted_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "relationship_agreements" IS 'Accepted terms revisions';

CREATE TABLE "reporting_grants" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "relationship_id" uuid NOT NULL,
  "grantee_id" uuid NOT NULL,
  "scope_id" uuid NOT NULL,
  "aggregation" text NOT NULL,
  "min_cell_size" integer NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "revoked_at" timestamptz,
  CONSTRAINT "reporting_grants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "reporting_grants_aggregation_allowed" CHECK (aggregation IN ('aggregate_only', 'pseudonymous', 'identifiable')),
  CONSTRAINT "reporting_grants_relationship_id_fkey" FOREIGN KEY ("relationship_id") REFERENCES "relationships" ("id"),
  CONSTRAINT "reporting_grants_grantee_id_fkey" FOREIGN KEY ("grantee_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "reporting_grants_scope_id_fkey" FOREIGN KEY ("scope_id") REFERENCES "entity_refs" ("id")
);
COMMENT ON TABLE "reporting_grants" IS 'Explicit partner disclosure scope';

CREATE TABLE "report_issuances" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "grant_id" uuid NOT NULL,
  "metric_version_id" uuid NOT NULL,
  "period_start" date NOT NULL,
  "period_end" date NOT NULL,
  "snapshot" jsonb NOT NULL,
  "issued_at" timestamptz NOT NULL,
  "issued_by" uuid NOT NULL,
  "disclosure_policy_snapshot" jsonb NOT NULL,
  "input_digest" text NOT NULL,
  "revoked_at" timestamptz,
  CONSTRAINT "report_issuances_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "report_issuances_period_order" CHECK (period_end >= period_start),
  CONSTRAINT "report_issuances_grant_id_fkey" FOREIGN KEY ("grant_id") REFERENCES "reporting_grants" ("id"),
  CONSTRAINT "report_issuances_metric_version_id_fkey" FOREIGN KEY ("metric_version_id") REFERENCES "metric_versions" ("id"),
  CONSTRAINT "report_issuances_issued_by_fkey" FOREIGN KEY ("issued_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "report_issuances" IS 'Governed point-in-time aggregate snapshot';

CREATE TABLE "funding_reporting_obligations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "award_id" uuid NOT NULL,
  "title" text NOT NULL,
  "due_on" date NOT NULL,
  "report_id" uuid,
  "state" text NOT NULL,
  CONSTRAINT "funding_reporting_obligations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_reporting_obligations_state_allowed" CHECK (state IN ('pending', 'submitted', 'accepted', 'overdue', 'waived')),
  CONSTRAINT "funding_reporting_obligations_award_id_fkey" FOREIGN KEY ("award_id") REFERENCES "funding_awards" ("id"),
  CONSTRAINT "funding_reporting_obligations_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "report_issuances" ("id")
);
COMMENT ON TABLE "funding_reporting_obligations" IS 'Required funding reporting and fulfillment';

CREATE TABLE "report_observation_pins" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "report_id" uuid NOT NULL,
  "observation_id" uuid NOT NULL,
  CONSTRAINT "report_observation_pins_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "report_observation_pins_report_id_observation_id_key" UNIQUE ("report_id", "observation_id"),
  CONSTRAINT "report_observation_pins_report_id_fkey" FOREIGN KEY ("report_id") REFERENCES "report_issuances" ("id"),
  CONSTRAINT "report_observation_pins_observation_id_fkey" FOREIGN KEY ("observation_id") REFERENCES "metric_observations" ("id")
);
COMMENT ON TABLE "report_observation_pins" IS 'Immutable set of observations included in a specific issued report';

CREATE TABLE "reporting_grant_metrics" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "grant_id" uuid NOT NULL,
  "metric_id" uuid NOT NULL,
  CONSTRAINT "reporting_grant_metrics_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "reporting_grant_metrics_grant_id_metric_id_key" UNIQUE ("grant_id", "metric_id"),
  CONSTRAINT "reporting_grant_metrics_grant_id_fkey" FOREIGN KEY ("grant_id") REFERENCES "reporting_grants" ("id"),
  CONSTRAINT "reporting_grant_metrics_metric_id_fkey" FOREIGN KEY ("metric_id") REFERENCES "metric_definitions" ("id")
);
COMMENT ON TABLE "reporting_grant_metrics" IS 'Approved metric allowlist';

CREATE TABLE "requirement_evaluations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "requirement_version_id" uuid NOT NULL,
  "subject_id" uuid NOT NULL,
  "actor_id" uuid NOT NULL,
  "state" text NOT NULL,
  "evaluated_at" timestamptz NOT NULL,
  CONSTRAINT "requirement_evaluations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "requirement_evaluations_state_allowed" CHECK (state IN ('pending', 'satisfied', 'unsatisfied', 'waived', 'expired')),
  CONSTRAINT "requirement_evaluations_requirement_version_id_fkey" FOREIGN KEY ("requirement_version_id") REFERENCES "requirement_versions" ("id"),
  CONSTRAINT "requirement_evaluations_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "entity_refs" ("id"),
  CONSTRAINT "requirement_evaluations_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "requirement_evaluations" IS 'Evidence-based readiness determination';

CREATE TABLE "assurance_cases" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "subject_id" uuid NOT NULL,
  "requirement_version_id" uuid,
  "evaluation_id" uuid,
  "state" text NOT NULL,
  "severity" text NOT NULL,
  "summary" text NOT NULL,
  CONSTRAINT "assurance_cases_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assurance_cases_state_allowed" CHECK (state IN ('open', 'investigating', 'remediating', 'resolved', 'closed')),
  CONSTRAINT "assurance_cases_severity_allowed" CHECK (severity IN ('low', 'medium', 'high', 'critical')),
  CONSTRAINT "assurance_cases_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "assurance_cases_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "entity_refs" ("id"),
  CONSTRAINT "assurance_cases_requirement_version_id_fkey" FOREIGN KEY ("requirement_version_id") REFERENCES "requirement_versions" ("id"),
  CONSTRAINT "assurance_cases_evaluation_id_fkey" FOREIGN KEY ("evaluation_id") REFERENCES "requirement_evaluations" ("id")
);
COMMENT ON TABLE "assurance_cases" IS 'Operational quality/control finding and remediation context';

CREATE TABLE "requirement_evidence" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "evaluation_id" uuid NOT NULL,
  "document_version_id" uuid NOT NULL,
  CONSTRAINT "requirement_evidence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "requirement_evidence_evaluation_id_fkey" FOREIGN KEY ("evaluation_id") REFERENCES "requirement_evaluations" ("id"),
  CONSTRAINT "requirement_evidence_document_version_id_fkey" FOREIGN KEY ("document_version_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "requirement_evidence" IS 'Supporting document';

CREATE TABLE "requirement_exceptions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "requirement_version_id" uuid NOT NULL,
  "subject_id" uuid NOT NULL,
  "actor_id" uuid NOT NULL,
  "evidence_id" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz NOT NULL,
  "reason" text NOT NULL,
  CONSTRAINT "requirement_exceptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "requirement_exceptions_requirement_version_id_fkey" FOREIGN KEY ("requirement_version_id") REFERENCES "requirement_versions" ("id"),
  CONSTRAINT "requirement_exceptions_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "entity_refs" ("id"),
  CONSTRAINT "requirement_exceptions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id"),
  CONSTRAINT "requirement_exceptions_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "requirement_exceptions" IS 'Authorized and time-bound exception to requirement applicability';

CREATE TABLE "revenue_share_agreements" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "relationship_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "terms" jsonb NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "revenue_share_agreements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "revenue_share_agreements_relationship_id_revision_key" UNIQUE ("relationship_id", "revision"),
  CONSTRAINT "revenue_share_agreements_relationship_id_fkey" FOREIGN KEY ("relationship_id") REFERENCES "relationships" ("id")
);
COMMENT ON TABLE "revenue_share_agreements" IS 'Partner share terms';

CREATE TABLE "partner_payables" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "agreement_id" uuid NOT NULL,
  "payment_id" uuid NOT NULL,
  "payee_id" uuid NOT NULL,
  "amount" numeric(18,6) NOT NULL,
  "currency" text NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "partner_payables_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "partner_payables_state_allowed" CHECK (state IN ('pending', 'approved', 'paid', 'cancelled')),
  CONSTRAINT "partner_payables_agreement_id_fkey" FOREIGN KEY ("agreement_id") REFERENCES "revenue_share_agreements" ("id"),
  CONSTRAINT "partner_payables_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments" ("id"),
  CONSTRAINT "partner_payables_payee_id_fkey" FOREIGN KEY ("payee_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "partner_payables_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code")
);
COMMENT ON TABLE "partner_payables" IS 'Earned payable with source payment';

CREATE TABLE "role_assignments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "role_id" uuid NOT NULL,
  "scope_id" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "revoked_at" timestamptz,
  CONSTRAINT "role_assignments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "role_assignments_id_person_id_key" UNIQUE ("id", "person_id"),
  CONSTRAINT "role_assignments_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "role_assignments_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles" ("id"),
  CONSTRAINT "role_assignments_scope_id_fkey" FOREIGN KEY ("scope_id") REFERENCES "entity_refs" ("id")
);
COMMENT ON TABLE "role_assignments" IS 'Scoped operational role';

CREATE TABLE "assessment_scoring_assignments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "administration_id" uuid NOT NULL,
  "scorer_id" uuid NOT NULL,
  "appointing_organization_id" uuid NOT NULL,
  "appointed_by" uuid NOT NULL,
  "role_assignment_id" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "revoked_at" timestamptz,
  CONSTRAINT "assessment_scoring_assignments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assessment_scoring_assignments_id_scorer_id_key" UNIQUE ("id", "scorer_id"),
  CONSTRAINT "assessment_scoring_assignments_period_order" CHECK (valid_to IS NULL OR valid_to > valid_from),
  CONSTRAINT "assessment_scoring_assignments_revocation_order" CHECK (revoked_at IS NULL OR revoked_at >= valid_from),
  CONSTRAINT "assessment_scoring_assignments_administration_id_fkey" FOREIGN KEY ("administration_id") REFERENCES "assessment_administrations" ("id"),
  CONSTRAINT "assessment_scoring_assignments_scorer_id_fkey" FOREIGN KEY ("scorer_id") REFERENCES "persons" ("id"),
  CONSTRAINT "assessment_scoring_assignments_appointing_organization_id_fkey" FOREIGN KEY ("appointing_organization_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "assessment_scoring_assignments_appointed_by_fkey" FOREIGN KEY ("appointed_by") REFERENCES "persons" ("id"),
  CONSTRAINT "assessment_scoring_assignments_role_assignment_id_fkey" FOREIGN KEY ("role_assignment_id") REFERENCES "role_assignments" ("id")
);
COMMENT ON TABLE "assessment_scoring_assignments" IS 'Scoped appointment of a qualified scorer to an assessment administration';

CREATE TABLE "individual_access_grants" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "subject_id" uuid NOT NULL,
  "grantee_id" uuid NOT NULL,
  "scope_id" uuid NOT NULL,
  "role_assignment_id" uuid NOT NULL,
  "permission_id" uuid NOT NULL,
  "granted_by" uuid NOT NULL,
  "purpose" text NOT NULL,
  "basis" text NOT NULL,
  "consent_id" uuid,
  "guardian_authority_id" uuid,
  "evidence_id" uuid,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  "revoked_by" uuid,
  CONSTRAINT "individual_access_grants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "individual_access_grants_role_person" FOREIGN KEY ("role_assignment_id", "grantee_id") REFERENCES "role_assignments" ("id", "person_id"),
  CONSTRAINT "individual_access_grants_period" CHECK (valid_to > valid_from),
  CONSTRAINT "individual_access_grants_consent_basis" CHECK ((basis = 'consent') = (consent_id IS NOT NULL)),
  CONSTRAINT "individual_access_grants_guardian_basis" CHECK ((basis = 'guardian_authority') = (guardian_authority_id IS NOT NULL)),
  CONSTRAINT "individual_access_grants_evidence" CHECK (basis IN ('consent','guardian_authority') OR evidence_id IS NOT NULL),
  CONSTRAINT "individual_access_grants_revocation" CHECK ((revoked_at IS NULL) = (revoked_by IS NULL)),
  CONSTRAINT "individual_access_grants_basis_allowed" CHECK (basis IN ('consent', 'guardian_authority', 'statutory', 'institutional_duty', 'emergency')),
  CONSTRAINT "individual_access_grants_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "persons" ("id"),
  CONSTRAINT "individual_access_grants_grantee_id_fkey" FOREIGN KEY ("grantee_id") REFERENCES "persons" ("id"),
  CONSTRAINT "individual_access_grants_scope_id_fkey" FOREIGN KEY ("scope_id") REFERENCES "entity_refs" ("id"),
  CONSTRAINT "individual_access_grants_role_assignment_id_fkey" FOREIGN KEY ("role_assignment_id") REFERENCES "role_assignments" ("id"),
  CONSTRAINT "individual_access_grants_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions" ("id"),
  CONSTRAINT "individual_access_grants_granted_by_fkey" FOREIGN KEY ("granted_by") REFERENCES "persons" ("id"),
  CONSTRAINT "individual_access_grants_consent_id_fkey" FOREIGN KEY ("consent_id") REFERENCES "consents" ("id"),
  CONSTRAINT "individual_access_grants_guardian_authority_id_fkey" FOREIGN KEY ("guardian_authority_id") REFERENCES "guardian_authorities" ("id"),
  CONSTRAINT "individual_access_grants_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "individual_access_grants_revoked_by_fkey" FOREIGN KEY ("revoked_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "individual_access_grants" IS 'Explicit purpose-limited access to an individual''s records within an institutional scope';

CREATE TABLE "individual_data_disclosures" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "subject_id" uuid NOT NULL,
  "actor_id" uuid NOT NULL,
  "recipient_organization_id" uuid,
  "recipient_person_id" uuid,
  "scope_id" uuid NOT NULL,
  "access_grant_id" uuid,
  "consent_id" uuid,
  "basis_evidence_id" uuid,
  "purpose" text NOT NULL,
  "data_categories" jsonb NOT NULL,
  "disclosed_at" timestamptz NOT NULL,
  "delivery_reference" text,
  CONSTRAINT "individual_data_disclosures_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "individual_data_disclosures_recipient" CHECK (num_nonnulls(recipient_organization_id,recipient_person_id) = 1),
  CONSTRAINT "individual_data_disclosures_basis" CHECK (num_nonnulls(access_grant_id,consent_id,basis_evidence_id) >= 1),
  CONSTRAINT "individual_data_disclosures_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "persons" ("id"),
  CONSTRAINT "individual_data_disclosures_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id"),
  CONSTRAINT "individual_data_disclosures_recipient_organization_id_fkey" FOREIGN KEY ("recipient_organization_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "individual_data_disclosures_recipient_person_id_fkey" FOREIGN KEY ("recipient_person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "individual_data_disclosures_scope_id_fkey" FOREIGN KEY ("scope_id") REFERENCES "entity_refs" ("id"),
  CONSTRAINT "individual_data_disclosures_access_grant_id_fkey" FOREIGN KEY ("access_grant_id") REFERENCES "individual_access_grants" ("id"),
  CONSTRAINT "individual_data_disclosures_consent_id_fkey" FOREIGN KEY ("consent_id") REFERENCES "consents" ("id"),
  CONSTRAINT "individual_data_disclosures_basis_evidence_id_fkey" FOREIGN KEY ("basis_evidence_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "individual_data_disclosures" IS 'Restricted evidence of an authorized individual-record disclosure to an explicit recipient';

CREATE TABLE "site_device_policies" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "site_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "shared_device_required" boolean NOT NULL,
  "managed_assessments_required" boolean NOT NULL,
  "idle_timeout_minutes" integer NOT NULL,
  "allowed_categories" jsonb NOT NULL,
  "approved_by" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "site_device_policies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "site_device_policies_site_id_revision_key" UNIQUE ("site_id", "revision"),
  CONSTRAINT "site_device_policies_id_site_id_key" UNIQUE ("id", "site_id"),
  CONSTRAINT "site_device_policies_values" CHECK (revision >= 1 AND idle_timeout_minutes > 0),
  CONSTRAINT "site_device_policies_period" CHECK (valid_to IS NULL OR valid_to > valid_from),
  CONSTRAINT "site_device_policies_nonoverlap" EXCLUDE USING gist ("site_id" WITH =, tstzrange(valid_from, valid_to, '[)') WITH &&),
  CONSTRAINT "site_device_policies_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites" ("id"),
  CONSTRAINT "site_device_policies_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "site_device_policies" IS 'Effective site rules for shared and managed device use';

CREATE TABLE "site_device_registrations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "site_id" uuid NOT NULL,
  "equipment_id" uuid,
  "device_key_digest" text NOT NULL,
  "label" text NOT NULL,
  "category" text NOT NULL,
  "managed" boolean NOT NULL,
  "state" text NOT NULL,
  "registered_at" timestamptz NOT NULL,
  "last_seen_at" timestamptz,
  CONSTRAINT "site_device_registrations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "site_device_registrations_site_id_device_key_digest_key" UNIQUE ("site_id", "device_key_digest"),
  CONSTRAINT "site_device_registrations_id_site_id_key" UNIQUE ("id", "site_id"),
  CONSTRAINT "site_device_registrations_state_allowed" CHECK (state IN ('active', 'suspended', 'retired')),
  CONSTRAINT "site_device_registrations_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites" ("id"),
  CONSTRAINT "site_device_registrations_equipment_id_fkey" FOREIGN KEY ("equipment_id") REFERENCES "equipment_assets" ("id")
);
COMMENT ON TABLE "site_device_registrations" IS 'Registered managed/shared device independent of user';

CREATE TABLE "auth_sessions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "account_id" uuid NOT NULL,
  "token_digest" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  "actor_person_id" uuid NOT NULL,
  "self_grant_id" uuid NOT NULL,
  "authenticated_at" timestamptz NOT NULL,
  "last_activity_at" timestamptz NOT NULL,
  "authentication_method" text NOT NULL,
  "registered_device_id" uuid,
  "site_id" uuid,
  "device_policy_id" uuid,
  "shared_device" boolean NOT NULL DEFAULT false,
  CONSTRAINT "auth_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "auth_sessions_token_digest_key" UNIQUE ("token_digest"),
  CONSTRAINT "auth_sessions_id_account_id_key" UNIQUE ("id", "account_id"),
  CONSTRAINT "auth_sessions_id_actor_person_id_key" UNIQUE ("id", "actor_person_id"),
  CONSTRAINT "auth_sessions_self_grant" FOREIGN KEY ("self_grant_id", "account_id", "actor_person_id") REFERENCES "account_person_grants" ("id", "account_id", "person_id"),
  CONSTRAINT "auth_sessions_time" CHECK (expires_at > authenticated_at AND last_activity_at >= authenticated_at AND last_activity_at <= expires_at),
  CONSTRAINT "auth_sessions_method_allowed" CHECK (authentication_method IN ('password', 'oidc', 'email_otp', 'recovery')),
  CONSTRAINT "auth_sessions_device_bundle" CHECK ((registered_device_id IS NULL AND device_policy_id IS NULL AND site_id IS NULL) OR (registered_device_id IS NOT NULL AND device_policy_id IS NOT NULL AND site_id IS NOT NULL)),
  CONSTRAINT "auth_sessions_shared_device" CHECK (shared_device = false OR (registered_device_id IS NOT NULL AND device_policy_id IS NOT NULL AND site_id IS NOT NULL)),
  CONSTRAINT "auth_sessions_device_site" FOREIGN KEY ("registered_device_id", "site_id") REFERENCES "site_device_registrations" ("id", "site_id"),
  CONSTRAINT "auth_sessions_policy_site" FOREIGN KEY ("device_policy_id", "site_id") REFERENCES "site_device_policies" ("id", "site_id"),
  CONSTRAINT "auth_sessions_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts" ("id"),
  CONSTRAINT "auth_sessions_actor_person_id_fkey" FOREIGN KEY ("actor_person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "auth_sessions_self_grant_id_fkey" FOREIGN KEY ("self_grant_id") REFERENCES "account_person_grants" ("id"),
  CONSTRAINT "auth_sessions_registered_device_id_fkey" FOREIGN KEY ("registered_device_id") REFERENCES "site_device_registrations" ("id"),
  CONSTRAINT "auth_sessions_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites" ("id"),
  CONSTRAINT "auth_sessions_device_policy_id_fkey" FOREIGN KEY ("device_policy_id") REFERENCES "site_device_policies" ("id")
);
COMMENT ON TABLE "auth_sessions" IS 'Revocable session metadata';

CREATE TABLE "auth_session_contexts" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "session_id" uuid NOT NULL,
  "account_id" uuid NOT NULL,
  "represented_person_id" uuid NOT NULL,
  "representation_grant_id" uuid NOT NULL,
  "mode" text NOT NULL,
  "grant_kind" text NOT NULL,
  "reason" text,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "ended_at" timestamptz,
  CONSTRAINT "auth_session_contexts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "auth_session_contexts_session_id_valid_from_key" UNIQUE ("session_id", "valid_from"),
  CONSTRAINT "auth_session_contexts_id_session_id_represented_person_id_key" UNIQUE ("id", "session_id", "represented_person_id"),
  CONSTRAINT "auth_session_contexts_account" FOREIGN KEY ("session_id", "account_id") REFERENCES "auth_sessions" ("id", "account_id"),
  CONSTRAINT "auth_session_contexts_grant" FOREIGN KEY ("representation_grant_id", "account_id", "represented_person_id") REFERENCES "account_person_grants" ("id", "account_id", "person_id"),
  CONSTRAINT "auth_session_contexts_period" CHECK ((valid_to IS NULL OR valid_to > valid_from) AND (ended_at IS NULL OR ended_at >= valid_from)),
  CONSTRAINT "auth_session_contexts_delegation" CHECK (mode <> 'delegated' OR (valid_to IS NOT NULL AND reason IS NOT NULL)),
  CONSTRAINT "auth_session_contexts_mode_allowed" CHECK (mode IN ('self', 'delegated')),
  CONSTRAINT "auth_session_contexts_grant_kind_allowed" CHECK (grant_kind IN ('self', 'delegated_representation')),
  CONSTRAINT "auth_session_contexts_mode_kind" CHECK ((mode = 'self' AND grant_kind = 'self') OR (mode = 'delegated' AND grant_kind = 'delegated_representation')),
  CONSTRAINT "auth_session_contexts_grant_kind" FOREIGN KEY ("representation_grant_id", "account_id", "represented_person_id", "grant_kind") REFERENCES "account_person_grants" ("id", "account_id", "person_id", "grant_kind"),
  CONSTRAINT "auth_session_contexts_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "auth_sessions" ("id"),
  CONSTRAINT "auth_session_contexts_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts" ("id"),
  CONSTRAINT "auth_session_contexts_represented_person_id_fkey" FOREIGN KEY ("represented_person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "auth_session_contexts_representation_grant_id_fkey" FOREIGN KEY ("representation_grant_id") REFERENCES "account_person_grants" ("id")
);
COMMENT ON TABLE "auth_session_contexts" IS 'Explicit time-limited representation within authenticated session';

CREATE TABLE "audit_events" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "actor_id" uuid,
  "scope_id" uuid,
  "action" text NOT NULL,
  "object_type" text NOT NULL,
  "object_id" uuid NOT NULL,
  "occurred_at" timestamptz NOT NULL,
  "details" jsonb NOT NULL,
  "auth_session_id" uuid,
  "represented_person_id" uuid,
  "session_context_id" uuid,
  CONSTRAINT "audit_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "audit_events_session_actor" CHECK (auth_session_id IS NULL OR actor_id IS NOT NULL),
  CONSTRAINT "audit_events_context_complete" CHECK (session_context_id IS NULL OR (auth_session_id IS NOT NULL AND represented_person_id IS NOT NULL AND actor_id IS NOT NULL)),
  CONSTRAINT "audit_events_delegation_context" CHECK (represented_person_id IS NULL OR actor_id IS NULL OR represented_person_id = actor_id OR session_context_id IS NOT NULL),
  CONSTRAINT "audit_events_session_actor_fk" FOREIGN KEY ("auth_session_id", "actor_id") REFERENCES "auth_sessions" ("id", "actor_person_id"),
  CONSTRAINT "audit_events_context_fk" FOREIGN KEY ("session_context_id", "auth_session_id", "represented_person_id") REFERENCES "auth_session_contexts" ("id", "session_id", "represented_person_id"),
  CONSTRAINT "audit_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id"),
  CONSTRAINT "audit_events_scope_id_fkey" FOREIGN KEY ("scope_id") REFERENCES "entity_refs" ("id"),
  CONSTRAINT "audit_events_auth_session_id_fkey" FOREIGN KEY ("auth_session_id") REFERENCES "auth_sessions" ("id"),
  CONSTRAINT "audit_events_represented_person_id_fkey" FOREIGN KEY ("represented_person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "audit_events_session_context_id_fkey" FOREIGN KEY ("session_context_id") REFERENCES "auth_session_contexts" ("id")
);
COMMENT ON TABLE "audit_events" IS 'Consequential change evidence';

CREATE TABLE "learner_study_sessions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_enrollment_id" uuid NOT NULL,
  "auth_session_id" uuid,
  "client_instance_id" uuid NOT NULL,
  "started_at" timestamptz NOT NULL,
  "last_activity_at" timestamptz NOT NULL,
  "ended_at" timestamptz,
  "estimated_active_seconds" integer NOT NULL DEFAULT 0,
  "state" text NOT NULL,
  CONSTRAINT "learner_study_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "learner_study_sessions_id_class_enrollment_id_key" UNIQUE ("id", "class_enrollment_id"),
  CONSTRAINT "learner_study_sessions_activity_order" CHECK (last_activity_at >= started_at AND (ended_at IS NULL OR ended_at >= last_activity_at)),
  CONSTRAINT "learner_study_sessions_active_duration" CHECK (estimated_active_seconds >= 0 AND estimated_active_seconds <= EXTRACT(EPOCH FROM (last_activity_at - started_at))),
  CONSTRAINT "learner_study_sessions_end_state" CHECK ((state = 'active' AND ended_at IS NULL) OR (state IN ('ended','abandoned') AND ended_at IS NOT NULL)),
  CONSTRAINT "learner_study_sessions_state_allowed" CHECK (state IN ('active', 'ended', 'abandoned')),
  CONSTRAINT "learner_study_sessions_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "learner_study_sessions_auth_session_id_fkey" FOREIGN KEY ("auth_session_id") REFERENCES "auth_sessions" ("id")
);
COMMENT ON TABLE "learner_study_sessions" IS 'Client-observed asynchronous study interval, distinct from verified attendance and contact time';

CREATE TABLE "learner_activity_events" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_enrollment_id" uuid NOT NULL,
  "activity_id" uuid NOT NULL,
  "event_kind" text NOT NULL,
  "occurred_at" timestamptz NOT NULL,
  "payload" jsonb NOT NULL,
  "study_session_id" uuid,
  "client_event_key" text,
  CONSTRAINT "learner_activity_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "learner_activity_events_study_context" FOREIGN KEY ("study_session_id", "class_enrollment_id") REFERENCES "learner_study_sessions" ("id", "class_enrollment_id"),
  CONSTRAINT "learner_activity_events_session_event_key" CHECK (study_session_id IS NULL OR client_event_key IS NOT NULL),
  CONSTRAINT "learner_activity_events_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "learner_activity_events_activity_id_fkey" FOREIGN KEY ("activity_id") REFERENCES "activities" ("id"),
  CONSTRAINT "learner_activity_events_study_session_id_fkey" FOREIGN KEY ("study_session_id") REFERENCES "learner_study_sessions" ("id")
);
COMMENT ON TABLE "learner_activity_events" IS 'Activity telemetry, not proof of mastery';

CREATE TABLE "session_device_connections" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "run_id" uuid NOT NULL,
  "participant_id" uuid NOT NULL,
  "client_id" uuid NOT NULL,
  "connected_at" timestamptz NOT NULL,
  "disconnected_at" timestamptz,
  "registered_device_id" uuid,
  "device_policy_id" uuid,
  CONSTRAINT "session_device_connections_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "session_device_connections_run_id_client_id_connected_at_key" UNIQUE ("run_id", "client_id", "connected_at"),
  CONSTRAINT "session_device_connections_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "session_delivery_runs" ("id"),
  CONSTRAINT "session_device_connections_participant_id_fkey" FOREIGN KEY ("participant_id") REFERENCES "session_participants" ("id"),
  CONSTRAINT "session_device_connections_registered_device_id_fkey" FOREIGN KEY ("registered_device_id") REFERENCES "site_device_registrations" ("id"),
  CONSTRAINT "session_device_connections_device_policy_id_fkey" FOREIGN KEY ("device_policy_id") REFERENCES "site_device_policies" ("id")
);
COMMENT ON TABLE "session_device_connections" IS 'Authorized device connection for a participant';

CREATE TABLE "site_geographic_assignments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "site_id" uuid NOT NULL,
  "area_id" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "area_version_id" uuid,
  CONSTRAINT "site_geographic_assignments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "site_geographic_assignments_version_same_area" FOREIGN KEY ("area_id", "area_version_id") REFERENCES "geographic_area_versions" ("area_id", "id"),
  CONSTRAINT "site_geographic_assignments_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites" ("id"),
  CONSTRAINT "site_geographic_assignments_area_id_fkey" FOREIGN KEY ("area_id") REFERENCES "geographic_areas" ("id"),
  CONSTRAINT "site_geographic_assignments_area_version_id_fkey" FOREIGN KEY ("area_version_id") REFERENCES "geographic_area_versions" ("id")
);
COMMENT ON TABLE "site_geographic_assignments" IS 'Effective location classification';

CREATE TABLE "site_organizations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "site_id" uuid NOT NULL,
  "organization_id" uuid NOT NULL,
  "role" text NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "site_organizations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "site_organizations_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites" ("id"),
  CONSTRAINT "site_organizations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "site_organizations" IS 'Site ownership or host relationship';

CREATE TABLE "spaces" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "site_id" uuid NOT NULL,
  "name" text NOT NULL,
  "capacity" integer,
  "kind" text NOT NULL,
  "status" text NOT NULL,
  CONSTRAINT "spaces_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "spaces_kind_allowed" CHECK (kind IN ('classroom', 'hall', 'lab', 'office', 'outdoor', 'virtual', 'other')),
  CONSTRAINT "spaces_status_allowed" CHECK (status IN ('active', 'unavailable', 'retired')),
  CONSTRAINT "spaces_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites" ("id")
);
COMMENT ON TABLE "spaces" IS 'Physical facility resource';

CREATE TABLE "resource_reservations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "event_id" uuid NOT NULL,
  "space_id" uuid NOT NULL,
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "resource_reservations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "resource_reservations_state_allowed" CHECK (state IN ('held', 'confirmed', 'released', 'cancelled')),
  CONSTRAINT "resource_reservations_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "calendar_events" ("id"),
  CONSTRAINT "resource_reservations_space_id_fkey" FOREIGN KEY ("space_id") REFERENCES "spaces" ("id")
);
COMMENT ON TABLE "resource_reservations" IS 'Scheduled space commitment';

CREATE TABLE "staff_assignments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "role" text NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "staff_assignments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "staff_assignments_id_person_id_operation_id_key" UNIQUE ("id", "person_id", "operation_id"),
  CONSTRAINT "staff_assignments_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "staff_assignments_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "staff_assignments" IS 'Operation staffing responsibility';

CREATE TABLE "room_coverage_rules" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid NOT NULL,
  "space_id" uuid NOT NULL,
  "primary_staff_id" uuid NOT NULL,
  "backup_staff_id" uuid,
  "schedule" jsonb NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "room_coverage_rules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "room_coverage_rules_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "room_coverage_rules_space_id_fkey" FOREIGN KEY ("space_id") REFERENCES "spaces" ("id"),
  CONSTRAINT "room_coverage_rules_primary_staff_id_fkey" FOREIGN KEY ("primary_staff_id") REFERENCES "staff_assignments" ("id"),
  CONSTRAINT "room_coverage_rules_backup_staff_id_fkey" FOREIGN KEY ("backup_staff_id") REFERENCES "staff_assignments" ("id")
);
COMMENT ON TABLE "room_coverage_rules" IS 'Recurring physical supervision staffing requirement';

CREATE TABLE "staffing_eligibility_decisions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "staff_assignment_id" uuid NOT NULL,
  "requirement_version_id" uuid NOT NULL,
  "evaluated_by" uuid NOT NULL,
  "evidence_id" uuid NOT NULL,
  "decision" text NOT NULL,
  "evaluated_at" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "supersedes_id" uuid,
  "is_current" boolean NOT NULL DEFAULT true,
  CONSTRAINT "staffing_eligibility_decisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "staffing_eligibility_decisions_supersedes_id_key" UNIQUE ("supersedes_id"),
  CONSTRAINT "staffing_eligibility_decisions_staff_assignment_id_r_16fc165e22" UNIQUE ("staff_assignment_id", "requirement_version_id", "id"),
  CONSTRAINT "staffing_eligibility_decisions_id_staff_assignment_i_464916c6d3" UNIQUE ("id", "staff_assignment_id", "decision"),
  CONSTRAINT "staffing_eligibility_decisions_period" CHECK (valid_to IS NULL OR valid_to > evaluated_at),
  CONSTRAINT "staffing_eligibility_decisions_decision_allowed" CHECK (decision IN ('eligible', 'ineligible', 'conditional')),
  CONSTRAINT "staffing_eligibility_decisions_no_self" CHECK (supersedes_id IS NULL OR supersedes_id <> id),
  CONSTRAINT "staffing_eligibility_decisions_predecessor" FOREIGN KEY ("staff_assignment_id", "requirement_version_id", "supersedes_id") REFERENCES "staffing_eligibility_decisions" ("staff_assignment_id", "requirement_version_id", "id"),
  CONSTRAINT "staffing_eligibility_decisions_staff_assignment_id_fkey" FOREIGN KEY ("staff_assignment_id") REFERENCES "staff_assignments" ("id"),
  CONSTRAINT "staffing_eligibility_decisions_requirement_version_id_fkey" FOREIGN KEY ("requirement_version_id") REFERENCES "requirement_versions" ("id"),
  CONSTRAINT "staffing_eligibility_decisions_evaluated_by_fkey" FOREIGN KEY ("evaluated_by") REFERENCES "persons" ("id"),
  CONSTRAINT "staffing_eligibility_decisions_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "staffing_eligibility_decisions_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "staffing_eligibility_decisions" ("id")
);
COMMENT ON TABLE "staffing_eligibility_decisions" IS 'Evidence-backed decision for staff assignment requirement';

CREATE TABLE "study_groups" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_id" uuid NOT NULL,
  "title" text NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "study_groups_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "study_groups_state_allowed" CHECK (state IN ('active', 'closed')),
  CONSTRAINT "study_groups_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id")
);
COMMENT ON TABLE "study_groups" IS 'Learner collaboration scope';

CREATE TABLE "study_group_members" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "group_id" uuid NOT NULL,
  "class_enrollment_id" uuid NOT NULL,
  CONSTRAINT "study_group_members_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "study_group_members_group_id_class_enrollment_id_key" UNIQUE ("group_id", "class_enrollment_id"),
  CONSTRAINT "study_group_members_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "study_groups" ("id"),
  CONSTRAINT "study_group_members_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id")
);
COMMENT ON TABLE "study_group_members" IS 'Group roster';

CREATE TABLE "study_group_posts" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "group_id" uuid NOT NULL,
  "author_id" uuid NOT NULL,
  "body" text NOT NULL,
  CONSTRAINT "study_group_posts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "study_group_posts_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "study_groups" ("id"),
  CONSTRAINT "study_group_posts_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "study_group_posts" IS 'Collaborative message';

CREATE TABLE "study_group_sessions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "group_id" uuid NOT NULL,
  "event_id" uuid NOT NULL,
  "agenda" text,
  CONSTRAINT "study_group_sessions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "study_group_sessions_event_id_key" UNIQUE ("event_id"),
  CONSTRAINT "study_group_sessions_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "study_groups" ("id"),
  CONSTRAINT "study_group_sessions_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "calendar_events" ("id")
);
COMMENT ON TABLE "study_group_sessions" IS 'Study group meeting linked to common calendar event';

CREATE TABLE "study_group_attendance" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "session_id" uuid NOT NULL,
  "member_id" uuid NOT NULL,
  "recorded_by" uuid NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "study_group_attendance_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "study_group_attendance_session_id_member_id_key" UNIQUE ("session_id", "member_id"),
  CONSTRAINT "study_group_attendance_state_allowed" CHECK (state IN ('present', 'absent', 'excused')),
  CONSTRAINT "study_group_attendance_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "study_group_sessions" ("id"),
  CONSTRAINT "study_group_attendance_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "study_group_members" ("id"),
  CONSTRAINT "study_group_attendance_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "study_group_attendance" IS 'Observed study group participation';

CREATE TABLE "submissions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "recipient_id" uuid NOT NULL,
  "attempt_no" integer NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "submissions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "submissions_recipient_id_attempt_no_key" UNIQUE ("recipient_id", "attempt_no"),
  CONSTRAINT "submissions_state_allowed" CHECK (state IN ('draft', 'submitted', 'returned', 'reviewed', 'withdrawn')),
  CONSTRAINT "submissions_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "assignment_recipients" ("id")
);
COMMENT ON TABLE "submissions" IS 'Learner work attempt';

CREATE TABLE "submission_revisions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "submission_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "response" jsonb NOT NULL,
  "submitted_at" timestamptz,
  CONSTRAINT "submission_revisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "submission_revisions_submission_id_revision_key" UNIQUE ("submission_id", "revision"),
  CONSTRAINT "submission_revisions_submission_id_fkey" FOREIGN KEY ("submission_id") REFERENCES "submissions" ("id")
);
COMMENT ON TABLE "submission_revisions" IS 'Submitted work evidence';

CREATE TABLE "submission_annotations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "submission_revision_id" uuid NOT NULL,
  "author_id" uuid NOT NULL,
  "anchor" jsonb NOT NULL,
  "comment" text NOT NULL,
  CONSTRAINT "submission_annotations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "submission_annotations_submission_revision_id_fkey" FOREIGN KEY ("submission_revision_id") REFERENCES "submission_revisions" ("id"),
  CONSTRAINT "submission_annotations_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "submission_annotations" IS 'Instructor feedback anchored to a submitted revision';

CREATE TABLE "submission_assets" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "revision_id" uuid NOT NULL,
  "asset_id" uuid NOT NULL,
  CONSTRAINT "submission_assets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "submission_assets_revision_id_fkey" FOREIGN KEY ("revision_id") REFERENCES "submission_revisions" ("id"),
  CONSTRAINT "submission_assets_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets" ("id")
);
COMMENT ON TABLE "submission_assets" IS 'Attachments to submitted revision';

CREATE TABLE "subscriptions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "payer_id" uuid,
  "payer_person_id" uuid,
  "price_id" uuid NOT NULL,
  "state" text NOT NULL,
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz,
  CONSTRAINT "subscriptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "subscriptions_state_allowed" CHECK (state IN ('pending', 'active', 'past_due', 'paused', 'cancelled', 'expired')),
  CONSTRAINT "subscriptions_one_payer" CHECK (num_nonnulls(payer_id, payer_person_id) = 1),
  CONSTRAINT "subscriptions_valid_interval" CHECK (ends_at IS NULL OR ends_at > starts_at),
  CONSTRAINT "subscriptions_payer_id_fkey" FOREIGN KEY ("payer_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "subscriptions_payer_person_id_fkey" FOREIGN KEY ("payer_person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "subscriptions_price_id_fkey" FOREIGN KEY ("price_id") REFERENCES "prices" ("id")
);
COMMENT ON TABLE "subscriptions" IS 'Recurring commercial agreement';

CREATE TABLE "purchase_fulfillments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "line_id" uuid NOT NULL,
  "entitlement_id" uuid,
  "content_license_id" uuid,
  "subscription_id" uuid,
  "quantity" integer NOT NULL,
  "request_key" uuid NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "purchase_fulfillments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "purchase_fulfillments_request_key_key" UNIQUE ("request_key"),
  CONSTRAINT "purchase_fulfillments_line_id_request_key_key" UNIQUE ("line_id", "request_key"),
  CONSTRAINT "purchase_fulfillments_quantity" CHECK (quantity>0),
  CONSTRAINT "purchase_fulfillments_one_target" CHECK (num_nonnulls(entitlement_id,content_license_id,subscription_id)=1),
  CONSTRAINT "purchase_fulfillments_state_allowed" CHECK (state IN ('pending','active','cancelled','refunded')),
  CONSTRAINT "purchase_fulfillments_line_id_fkey" FOREIGN KEY ("line_id") REFERENCES "purchase_order_lines" ("id"),
  CONSTRAINT "purchase_fulfillments_entitlement_id_fkey" FOREIGN KEY ("entitlement_id") REFERENCES "entitlements" ("id"),
  CONSTRAINT "purchase_fulfillments_content_license_id_fkey" FOREIGN KEY ("content_license_id") REFERENCES "content_licenses" ("id"),
  CONSTRAINT "purchase_fulfillments_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscriptions" ("id")
);
COMMENT ON TABLE "purchase_fulfillments" IS 'Entitlement, license or subscription caused by a purchase line';

CREATE TABLE "supervision_blocks" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid NOT NULL,
  "event_id" uuid NOT NULL,
  "space_id" uuid NOT NULL,
  "coverage_rule_id" uuid,
  "occurrence_local_date" date,
  CONSTRAINT "supervision_blocks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "supervision_blocks_event_id_space_id_key" UNIQUE ("event_id", "space_id"),
  CONSTRAINT "supervision_blocks_id_operation_id_key" UNIQUE ("id", "operation_id"),
  CONSTRAINT "supervision_blocks_occurrence" CHECK ((coverage_rule_id IS NULL) = (occurrence_local_date IS NULL)),
  CONSTRAINT "supervision_blocks_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "supervision_blocks_event_id_fkey" FOREIGN KEY ("event_id") REFERENCES "calendar_events" ("id"),
  CONSTRAINT "supervision_blocks_space_id_fkey" FOREIGN KEY ("space_id") REFERENCES "spaces" ("id"),
  CONSTRAINT "supervision_blocks_coverage_rule_id_fkey" FOREIGN KEY ("coverage_rule_id") REFERENCES "room_coverage_rules" ("id")
);
COMMENT ON TABLE "supervision_blocks" IS 'Physical room supervision independent of Class';

CREATE TABLE "physical_presence" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "block_id" uuid NOT NULL,
  "enrollment_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "recorded_by" uuid NOT NULL,
  "arrived_at" timestamptz NOT NULL,
  "departed_at" timestamptz,
  CONSTRAINT "physical_presence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "physical_presence_id_person_id_key" UNIQUE ("id", "person_id"),
  CONSTRAINT "physical_presence_id_enrollment_id_person_id_key" UNIQUE ("id", "enrollment_id", "person_id"),
  CONSTRAINT "physical_presence_person" FOREIGN KEY ("enrollment_id", "person_id") REFERENCES "enrollments" ("id", "person_id"),
  CONSTRAINT "physical_presence_block_id_fkey" FOREIGN KEY ("block_id") REFERENCES "supervision_blocks" ("id"),
  CONSTRAINT "physical_presence_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "physical_presence_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "physical_presence_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "physical_presence" IS 'Actual physical arrival and departure';

CREATE TABLE "daily_attendance_presence_pins" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "attendance_id" uuid NOT NULL,
  "presence_id" uuid NOT NULL,
  "enrollment_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  CONSTRAINT "daily_attendance_presence_pins_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "daily_attendance_presence_pins_attendance_id_presence_id_key" UNIQUE ("attendance_id", "presence_id"),
  CONSTRAINT "daily_attendance_presence_pins_attendance" FOREIGN KEY ("attendance_id", "enrollment_id") REFERENCES "daily_attendance" ("id", "enrollment_id"),
  CONSTRAINT "daily_attendance_presence_pins_presence" FOREIGN KEY ("presence_id", "enrollment_id", "person_id") REFERENCES "physical_presence" ("id", "enrollment_id", "person_id"),
  CONSTRAINT "daily_attendance_presence_pins_attendance_id_fkey" FOREIGN KEY ("attendance_id") REFERENCES "daily_attendance" ("id"),
  CONSTRAINT "daily_attendance_presence_pins_presence_id_fkey" FOREIGN KEY ("presence_id") REFERENCES "physical_presence" ("id"),
  CONSTRAINT "daily_attendance_presence_pins_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "daily_attendance_presence_pins_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "daily_attendance_presence_pins" IS 'Physical presence intervals cited by a school-day attendance decision';

CREATE TABLE "pickup_events" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "presence_id" uuid NOT NULL,
  "dependent_person_id" uuid NOT NULL,
  "collector_id" uuid NOT NULL,
  "authorization_id" uuid,
  "actor_id" uuid NOT NULL,
  "decision" text NOT NULL,
  "occurred_at" timestamptz NOT NULL,
  CONSTRAINT "pickup_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "pickup_events_released_has_authority" CHECK (decision <> 'released' OR authorization_id IS NOT NULL),
  CONSTRAINT "pickup_events_decision_allowed" CHECK (decision IN ('released', 'denied', 'deferred')),
  CONSTRAINT "pickup_events_presence_person" FOREIGN KEY ("presence_id", "dependent_person_id") REFERENCES "physical_presence" ("id", "person_id"),
  CONSTRAINT "pickup_events_authorization_person" FOREIGN KEY ("authorization_id", "collector_id", "dependent_person_id") REFERENCES "pickup_authorizations" ("id", "collector_id", "dependent_id"),
  CONSTRAINT "pickup_events_presence_id_fkey" FOREIGN KEY ("presence_id") REFERENCES "physical_presence" ("id"),
  CONSTRAINT "pickup_events_dependent_person_id_fkey" FOREIGN KEY ("dependent_person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "pickup_events_collector_id_fkey" FOREIGN KEY ("collector_id") REFERENCES "persons" ("id"),
  CONSTRAINT "pickup_events_authorization_id_fkey" FOREIGN KEY ("authorization_id") REFERENCES "pickup_authorizations" ("id"),
  CONSTRAINT "pickup_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "pickup_events" IS 'Actual release decision';

CREATE TABLE "supervision_staff" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "block_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "role" text NOT NULL,
  "staff_assignment_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "assigned_by" uuid NOT NULL,
  "assigned_at" timestamptz NOT NULL,
  "released_at" timestamptz,
  "replaces_id" uuid,
  "reason" text,
  CONSTRAINT "supervision_staff_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "supervision_staff_id_block_id_key" UNIQUE ("id", "block_id"),
  CONSTRAINT "supervision_staff_id_block_id_person_id_key" UNIQUE ("id", "block_id", "person_id"),
  CONSTRAINT "supervision_staff_id_person_id_operation_id_key" UNIQUE ("id", "person_id", "operation_id"),
  CONSTRAINT "supervision_staff_id_block_id_person_id_staff_assignment_id_key" UNIQUE ("id", "block_id", "person_id", "staff_assignment_id"),
  CONSTRAINT "supervision_staff_assignment" FOREIGN KEY ("staff_assignment_id", "person_id", "operation_id") REFERENCES "staff_assignments" ("id", "person_id", "operation_id"),
  CONSTRAINT "supervision_staff_replacement" FOREIGN KEY ("replaces_id", "block_id") REFERENCES "supervision_staff" ("id", "block_id"),
  CONSTRAINT "supervision_staff_release" CHECK (released_at IS NULL OR released_at >= assigned_at),
  CONSTRAINT "supervision_staff_substitute" CHECK (replaces_id IS NULL OR (replaces_id <> id AND reason IS NOT NULL)),
  CONSTRAINT "supervision_staff_role_allowed" CHECK (role IN ('primary', 'backup', 'additional')),
  CONSTRAINT "supervision_staff_block_operation" FOREIGN KEY ("block_id", "operation_id") REFERENCES "supervision_blocks" ("id", "operation_id"),
  CONSTRAINT "supervision_staff_block_id_fkey" FOREIGN KEY ("block_id") REFERENCES "supervision_blocks" ("id"),
  CONSTRAINT "supervision_staff_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "supervision_staff_staff_assignment_id_fkey" FOREIGN KEY ("staff_assignment_id") REFERENCES "staff_assignments" ("id"),
  CONSTRAINT "supervision_staff_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "supervision_staff_assigned_by_fkey" FOREIGN KEY ("assigned_by") REFERENCES "persons" ("id"),
  CONSTRAINT "supervision_staff_replaces_id_fkey" FOREIGN KEY ("replaces_id") REFERENCES "supervision_staff" ("id")
);
COMMENT ON TABLE "supervision_staff" IS 'Adult supervision coverage';

CREATE TABLE "professional_service_engagements" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "service_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "provider_person_id" uuid,
  "class_staff_assignment_id" uuid,
  "supervision_staff_id" uuid,
  "learner_id" uuid,
  "reservation_id" uuid,
  "requested_by" uuid NOT NULL,
  "state" text NOT NULL,
  "evidence_id" uuid,
  "request_id" uuid,
  CONSTRAINT "professional_service_engagements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "professional_service_engagements_state_allowed" CHECK (state IN ('requested', 'accepted', 'scheduled', 'delivered', 'cancelled')),
  CONSTRAINT "professional_service_engagements_request_operation" FOREIGN KEY ("request_id", "operation_id") REFERENCES "professional_service_requests" ("id", "operation_id"),
  CONSTRAINT "professional_service_engagements_one_roster" CHECK (num_nonnulls(class_staff_assignment_id, supervision_staff_id) <= 1),
  CONSTRAINT "professional_service_engagements_provider_for_roster" CHECK (num_nonnulls(class_staff_assignment_id, supervision_staff_id) = 0 OR provider_person_id IS NOT NULL),
  CONSTRAINT "professional_service_engagements_class_staff" FOREIGN KEY ("class_staff_assignment_id", "provider_person_id") REFERENCES "class_staff_assignments" ("id", "person_id"),
  CONSTRAINT "professional_service_engagements_supervision" FOREIGN KEY ("supervision_staff_id", "provider_person_id", "operation_id") REFERENCES "supervision_staff" ("id", "person_id", "operation_id"),
  CONSTRAINT "professional_service_engagements_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "professional_service_offerings" ("id"),
  CONSTRAINT "professional_service_engagements_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "professional_service_engagements_provider_person_id_fkey" FOREIGN KEY ("provider_person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "professional_service_engagements_class_staff_assignment_id_fkey" FOREIGN KEY ("class_staff_assignment_id") REFERENCES "class_staff_assignments" ("id"),
  CONSTRAINT "professional_service_engagements_supervision_staff_id_fkey" FOREIGN KEY ("supervision_staff_id") REFERENCES "supervision_staff" ("id"),
  CONSTRAINT "professional_service_engagements_learner_id_fkey" FOREIGN KEY ("learner_id") REFERENCES "persons" ("id"),
  CONSTRAINT "professional_service_engagements_reservation_id_fkey" FOREIGN KEY ("reservation_id") REFERENCES "resource_reservations" ("id"),
  CONSTRAINT "professional_service_engagements_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "persons" ("id"),
  CONSTRAINT "professional_service_engagements_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "professional_service_engagements_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "professional_service_requests" ("id")
);
COMMENT ON TABLE "professional_service_engagements" IS 'Contracted service delivery';

CREATE TABLE "fundable_costs" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "deployment_id" uuid NOT NULL,
  "paying_organization_id" uuid NOT NULL,
  "expense_reference" text NOT NULL,
  "service_engagement_id" uuid,
  "milestone_id" uuid,
  "incurred_amount" numeric(18,6) NOT NULL,
  "maximum_eligible_amount" numeric(18,6) NOT NULL,
  "currency" text NOT NULL,
  "incurred_on" date NOT NULL,
  "evidence_id" uuid NOT NULL,
  "classified_by" uuid NOT NULL,
  "cost_category" text NOT NULL,
  "cost_group" text NOT NULL,
  CONSTRAINT "fundable_costs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "fundable_costs_paying_organization_id_expense_reference_key" UNIQUE ("paying_organization_id", "expense_reference"),
  CONSTRAINT "fundable_costs_id_deployment_id_currency_key" UNIQUE ("id", "deployment_id", "currency"),
  CONSTRAINT "fundable_costs_id_deployment_id_currency_cost_group_key" UNIQUE ("id", "deployment_id", "currency", "cost_group"),
  CONSTRAINT "fundable_costs_amount" CHECK (incurred_amount > 0 AND maximum_eligible_amount >= 0 AND maximum_eligible_amount <= incurred_amount),
  CONSTRAINT "fundable_costs_origin" CHECK (num_nonnulls(service_engagement_id,milestone_id) <= 1),
  CONSTRAINT "fundable_costs_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id"),
  CONSTRAINT "fundable_costs_paying_organization_id_fkey" FOREIGN KEY ("paying_organization_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "fundable_costs_service_engagement_id_fkey" FOREIGN KEY ("service_engagement_id") REFERENCES "professional_service_engagements" ("id"),
  CONSTRAINT "fundable_costs_milestone_id_fkey" FOREIGN KEY ("milestone_id") REFERENCES "contractual_milestones" ("id"),
  CONSTRAINT "fundable_costs_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code"),
  CONSTRAINT "fundable_costs_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "fundable_costs_classified_by_fkey" FOREIGN KEY ("classified_by") REFERENCES "persons" ("id"),
  CONSTRAINT "fundable_costs_cost_group_fkey" FOREIGN KEY ("cost_group") REFERENCES "funding_cost_groups" ("code")
);
COMMENT ON TABLE "fundable_costs" IS 'Identifiable incurred cost or service/milestone eligible for funding evaluation';

CREATE TABLE "funding_claim_lines" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "claim_id" uuid NOT NULL,
  "budget_line_id" uuid NOT NULL,
  "amount" numeric(18,6) NOT NULL,
  "evidence_id" uuid,
  "fundable_cost_id" uuid NOT NULL,
  "cost_group" text NOT NULL,
  "budget_version_id" uuid NOT NULL,
  "deployment_id" uuid NOT NULL,
  "currency" text NOT NULL,
  CONSTRAINT "funding_claim_lines_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_claim_lines_claim_id_fundable_cost_id_budget_de1c836043" UNIQUE ("claim_id", "fundable_cost_id", "budget_line_id"),
  CONSTRAINT "funding_claim_lines_id_fundable_cost_id_currency_dep_8780346659" UNIQUE ("id", "fundable_cost_id", "currency", "deployment_id", "cost_group"),
  CONSTRAINT "funding_claim_lines_claim" FOREIGN KEY ("claim_id", "budget_version_id", "deployment_id", "currency") REFERENCES "funding_claims" ("id", "budget_version_id", "deployment_id", "currency"),
  CONSTRAINT "funding_claim_lines_budget" FOREIGN KEY ("budget_line_id", "budget_version_id") REFERENCES "funding_budget_lines" ("id", "budget_version_id"),
  CONSTRAINT "funding_claim_lines_cost" FOREIGN KEY ("fundable_cost_id", "deployment_id", "currency") REFERENCES "fundable_costs" ("id", "deployment_id", "currency"),
  CONSTRAINT "funding_claim_lines_positive" CHECK (amount > 0),
  CONSTRAINT "funding_claim_lines_cost_group" FOREIGN KEY ("fundable_cost_id", "deployment_id", "currency", "cost_group") REFERENCES "fundable_costs" ("id", "deployment_id", "currency", "cost_group"),
  CONSTRAINT "funding_claim_lines_claim_id_fkey" FOREIGN KEY ("claim_id") REFERENCES "funding_claims" ("id"),
  CONSTRAINT "funding_claim_lines_budget_line_id_fkey" FOREIGN KEY ("budget_line_id") REFERENCES "funding_budget_lines" ("id"),
  CONSTRAINT "funding_claim_lines_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "funding_claim_lines_fundable_cost_id_fkey" FOREIGN KEY ("fundable_cost_id") REFERENCES "fundable_costs" ("id"),
  CONSTRAINT "funding_claim_lines_cost_group_fkey" FOREIGN KEY ("cost_group") REFERENCES "funding_cost_groups" ("code"),
  CONSTRAINT "funding_claim_lines_budget_version_id_fkey" FOREIGN KEY ("budget_version_id") REFERENCES "funding_budget_versions" ("id"),
  CONSTRAINT "funding_claim_lines_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id"),
  CONSTRAINT "funding_claim_lines_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code")
);
COMMENT ON TABLE "funding_claim_lines" IS 'Claim line against approved category and evidence';

CREATE TABLE "funding_cost_reservations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "award_id" uuid NOT NULL,
  "fundable_cost_id" uuid NOT NULL,
  "claim_line_id" uuid,
  "cost_group" text NOT NULL,
  "currency" text NOT NULL,
  "deployment_id" uuid NOT NULL,
  "budget_version_id" uuid,
  "kind" text NOT NULL,
  "amount" numeric(18,6) NOT NULL,
  "predecessor_id" uuid,
  "request_key" uuid NOT NULL,
  "recorded_by" uuid NOT NULL,
  CONSTRAINT "funding_cost_reservations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "funding_cost_reservations_award_id_request_key_key" UNIQUE ("award_id", "request_key"),
  CONSTRAINT "funding_cost_reservations_id_award_id_fundable_cost__78842000b5" UNIQUE ("id", "award_id", "fundable_cost_id", "cost_group", "currency"),
  CONSTRAINT "funding_cost_reservations_kind_allowed" CHECK (kind IN ('reserve', 'release', 'approve', 'reverse')),
  CONSTRAINT "funding_cost_reservations_positive" CHECK (amount > 0),
  CONSTRAINT "funding_cost_reservations_predecessor" CHECK (kind NOT IN ('release', 'reverse') OR predecessor_id IS NOT NULL),
  CONSTRAINT "funding_cost_reservations_claim_required" CHECK (kind NOT IN ('reserve', 'approve') OR claim_line_id IS NOT NULL),
  CONSTRAINT "funding_cost_reservations_claim" FOREIGN KEY ("claim_line_id", "fundable_cost_id", "currency", "deployment_id", "cost_group") REFERENCES "funding_claim_lines" ("id", "fundable_cost_id", "currency", "deployment_id", "cost_group"),
  CONSTRAINT "funding_cost_reservations_cost" FOREIGN KEY ("fundable_cost_id", "deployment_id", "currency", "cost_group") REFERENCES "fundable_costs" ("id", "deployment_id", "currency", "cost_group"),
  CONSTRAINT "funding_cost_reservations_budget" FOREIGN KEY ("budget_version_id", "award_id") REFERENCES "funding_budget_versions" ("id", "award_id"),
  CONSTRAINT "funding_cost_reservations_predecessor_fk" FOREIGN KEY ("predecessor_id", "award_id", "fundable_cost_id", "cost_group", "currency") REFERENCES "funding_cost_reservations" ("id", "award_id", "fundable_cost_id", "cost_group", "currency"),
  CONSTRAINT "funding_cost_reservations_award_id_fkey" FOREIGN KEY ("award_id") REFERENCES "funding_awards" ("id"),
  CONSTRAINT "funding_cost_reservations_fundable_cost_id_fkey" FOREIGN KEY ("fundable_cost_id") REFERENCES "fundable_costs" ("id"),
  CONSTRAINT "funding_cost_reservations_claim_line_id_fkey" FOREIGN KEY ("claim_line_id") REFERENCES "funding_claim_lines" ("id"),
  CONSTRAINT "funding_cost_reservations_cost_group_fkey" FOREIGN KEY ("cost_group") REFERENCES "funding_cost_groups" ("code"),
  CONSTRAINT "funding_cost_reservations_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code"),
  CONSTRAINT "funding_cost_reservations_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id"),
  CONSTRAINT "funding_cost_reservations_budget_version_id_fkey" FOREIGN KEY ("budget_version_id") REFERENCES "funding_budget_versions" ("id"),
  CONSTRAINT "funding_cost_reservations_predecessor_id_fkey" FOREIGN KEY ("predecessor_id") REFERENCES "funding_cost_reservations" ("id"),
  CONSTRAINT "funding_cost_reservations_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "funding_cost_reservations" IS 'Append-only reservation of a fundable cost against an award and cost group';

CREATE TABLE "professional_service_earnings" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "engagement_id" uuid NOT NULL,
  "terms_id" uuid NOT NULL,
  "quantity" numeric(18,6) NOT NULL,
  "amount" numeric(18,6) NOT NULL,
  "approved_by" uuid NOT NULL,
  "payable_id" uuid,
  CONSTRAINT "professional_service_earnings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "professional_service_earnings_engagement_id_fkey" FOREIGN KEY ("engagement_id") REFERENCES "professional_service_engagements" ("id"),
  CONSTRAINT "professional_service_earnings_terms_id_fkey" FOREIGN KEY ("terms_id") REFERENCES "professional_compensation_terms" ("id"),
  CONSTRAINT "professional_service_earnings_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "persons" ("id"),
  CONSTRAINT "professional_service_earnings_payable_id_fkey" FOREIGN KEY ("payable_id") REFERENCES "partner_payables" ("id")
);
COMMENT ON TABLE "professional_service_earnings" IS 'Authorized payable evidence for delivered work';

CREATE TABLE "supervision_duty_events" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "block_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "kind" text NOT NULL,
  "occurred_at" timestamptz NOT NULL,
  "recorded_by" uuid NOT NULL,
  "supervision_staff_id" uuid NOT NULL,
  "staff_assignment_id" uuid NOT NULL,
  "handoff_to_id" uuid,
  "request_key" uuid NOT NULL,
  CONSTRAINT "supervision_duty_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "supervision_duty_events_block_id_request_key_key" UNIQUE ("block_id", "request_key"),
  CONSTRAINT "supervision_duty_events_id_staff_assignment_id_key" UNIQUE ("id", "staff_assignment_id"),
  CONSTRAINT "supervision_duty_events_kind_allowed" CHECK (kind IN ('check_in', 'check_out', 'handoff', 'absence')),
  CONSTRAINT "supervision_duty_events_staff" FOREIGN KEY ("supervision_staff_id", "block_id", "person_id") REFERENCES "supervision_staff" ("id", "block_id", "person_id"),
  CONSTRAINT "supervision_duty_events_handoff_block" FOREIGN KEY ("handoff_to_id", "block_id") REFERENCES "supervision_staff" ("id", "block_id"),
  CONSTRAINT "supervision_duty_events_handoff" CHECK ((kind = 'handoff') = (handoff_to_id IS NOT NULL)),
  CONSTRAINT "supervision_duty_events_distinct" CHECK (handoff_to_id IS NULL OR handoff_to_id <> supervision_staff_id),
  CONSTRAINT "supervision_duty_events_assignment" FOREIGN KEY ("supervision_staff_id", "block_id", "person_id", "staff_assignment_id") REFERENCES "supervision_staff" ("id", "block_id", "person_id", "staff_assignment_id"),
  CONSTRAINT "supervision_duty_events_block_id_fkey" FOREIGN KEY ("block_id") REFERENCES "supervision_blocks" ("id"),
  CONSTRAINT "supervision_duty_events_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "supervision_duty_events_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "persons" ("id"),
  CONSTRAINT "supervision_duty_events_supervision_staff_id_fkey" FOREIGN KEY ("supervision_staff_id") REFERENCES "supervision_staff" ("id"),
  CONSTRAINT "supervision_duty_events_staff_assignment_id_fkey" FOREIGN KEY ("staff_assignment_id") REFERENCES "staff_assignments" ("id"),
  CONSTRAINT "supervision_duty_events_handoff_to_id_fkey" FOREIGN KEY ("handoff_to_id") REFERENCES "supervision_staff" ("id")
);
COMMENT ON TABLE "supervision_duty_events" IS 'Actual staff duty check-in and handoff';

CREATE TABLE "supervision_duty_eligibility_pins" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "duty_event_id" uuid NOT NULL,
  "decision_id" uuid NOT NULL,
  "staff_assignment_id" uuid NOT NULL,
  "decision" text NOT NULL,
  CONSTRAINT "supervision_duty_eligibility_pins_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "supervision_duty_eligibility_pins_duty_event_id_decision_id_key" UNIQUE ("duty_event_id", "decision_id"),
  CONSTRAINT "supervision_duty_eligibility_pins_decision_allowed" CHECK (decision = 'eligible'),
  CONSTRAINT "supervision_duty_eligibility_pins_duty" FOREIGN KEY ("duty_event_id", "staff_assignment_id") REFERENCES "supervision_duty_events" ("id", "staff_assignment_id"),
  CONSTRAINT "supervision_duty_eligibility_pins_decision_fk" FOREIGN KEY ("decision_id", "staff_assignment_id", "decision") REFERENCES "staffing_eligibility_decisions" ("id", "staff_assignment_id", "decision"),
  CONSTRAINT "supervision_duty_eligibility_pins_duty_event_id_fkey" FOREIGN KEY ("duty_event_id") REFERENCES "supervision_duty_events" ("id"),
  CONSTRAINT "supervision_duty_eligibility_pins_decision_id_fkey" FOREIGN KEY ("decision_id") REFERENCES "staffing_eligibility_decisions" ("id"),
  CONSTRAINT "supervision_duty_eligibility_pins_staff_assignment_id_fkey" FOREIGN KEY ("staff_assignment_id") REFERENCES "staff_assignments" ("id")
);
COMMENT ON TABLE "supervision_duty_eligibility_pins" IS 'Eligible staffing decision cited by a duty event';

CREATE TABLE "support_plans" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "owner_id" uuid NOT NULL,
  "state" text NOT NULL,
  "goals" jsonb NOT NULL,
  CONSTRAINT "support_plans_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "support_plans_state_allowed" CHECK (state IN ('draft', 'active', 'completed', 'closed')),
  CONSTRAINT "support_plans_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "support_plans_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "support_plans_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "support_plans" IS 'Learner support case';

CREATE TABLE "support_actions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "plan_id" uuid NOT NULL,
  "actor_id" uuid NOT NULL,
  "action" text NOT NULL,
  "due_at" timestamptz,
  "state" text NOT NULL,
  CONSTRAINT "support_actions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "support_actions_state_allowed" CHECK (state IN ('pending', 'in_progress', 'completed', 'cancelled')),
  CONSTRAINT "support_actions_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "support_plans" ("id"),
  CONSTRAINT "support_actions_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "support_actions" IS 'Planned intervention';

CREATE TABLE "support_referrals" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "plan_id" uuid,
  "referred_by" uuid NOT NULL,
  "assigned_to" uuid,
  "state" text NOT NULL,
  "reason" text NOT NULL,
  CONSTRAINT "support_referrals_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "support_referrals_state_allowed" CHECK (state IN ('open', 'accepted', 'in_progress', 'completed', 'declined', 'closed')),
  CONSTRAINT "support_referrals_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "support_referrals_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "support_referrals_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "support_plans" ("id"),
  CONSTRAINT "support_referrals_referred_by_fkey" FOREIGN KEY ("referred_by") REFERENCES "persons" ("id"),
  CONSTRAINT "support_referrals_assigned_to_fkey" FOREIGN KEY ("assigned_to") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "support_referrals" IS 'Referral for intervention, tutoring or other support';

CREATE TABLE "survey_definitions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "code" text NOT NULL,
  "title" text NOT NULL,
  "purpose" text NOT NULL,
  CONSTRAINT "survey_definitions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "survey_definitions_owner_id_code_key" UNIQUE ("owner_id", "code"),
  CONSTRAINT "survey_definitions_purpose_allowed" CHECK (purpose IN ('feedback', 'qualification', 'needs', 'impact', 'other')),
  CONSTRAINT "survey_definitions_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "survey_definitions" IS 'Reusable feedback, needs, qualification or impact questionnaire';

CREATE TABLE "survey_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "survey_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "locale" text NOT NULL,
  "state" text NOT NULL,
  "published_at" timestamptz,
  CONSTRAINT "survey_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "survey_versions_survey_id_revision_key" UNIQUE ("survey_id", "revision"),
  CONSTRAINT "survey_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "survey_versions_survey_id_fkey" FOREIGN KEY ("survey_id") REFERENCES "survey_definitions" ("id")
);
COMMENT ON TABLE "survey_versions" IS 'Immutable published questionnaire';

CREATE TABLE "qualification_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "definition_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "survey_version_id" uuid,
  "state" text NOT NULL,
  "purpose" text NOT NULL,
  CONSTRAINT "qualification_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "qualification_versions_definition_id_revision_key" UNIQUE ("definition_id", "revision"),
  CONSTRAINT "qualification_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "qualification_versions_purpose_allowed" CHECK (purpose IN ('base', 'program_fit')),
  CONSTRAINT "qualification_versions_definition_id_fkey" FOREIGN KEY ("definition_id") REFERENCES "qualification_definitions" ("id"),
  CONSTRAINT "qualification_versions_survey_version_id_fkey" FOREIGN KEY ("survey_version_id") REFERENCES "survey_versions" ("id")
);
COMMENT ON TABLE "qualification_versions" IS 'Versioned qualification criteria';

CREATE TABLE "qualification_requirements" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "qualification_version_id" uuid NOT NULL,
  "requirement_version_id" uuid NOT NULL,
  "required" boolean NOT NULL,
  "applicability" jsonb NOT NULL,
  CONSTRAINT "qualification_requirements_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "qualification_requirements_qualification_version_id__be4597f49e" UNIQUE ("qualification_version_id", "requirement_version_id"),
  CONSTRAINT "qualification_requirements_qualification_version_id_fkey" FOREIGN KEY ("qualification_version_id") REFERENCES "qualification_versions" ("id"),
  CONSTRAINT "qualification_requirements_requirement_version_id_fkey" FOREIGN KEY ("requirement_version_id") REFERENCES "requirement_versions" ("id")
);
COMMENT ON TABLE "qualification_requirements" IS 'Required condition of qualification';

CREATE TABLE "survey_campaigns" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "version_id" uuid NOT NULL,
  "scope_id" uuid NOT NULL,
  "owner_id" uuid NOT NULL,
  "mode" text NOT NULL,
  "state" text NOT NULL,
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz,
  "min_cell_size" integer NOT NULL,
  CONSTRAINT "survey_campaigns_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "survey_campaigns_mode_allowed" CHECK (mode IN ('identified', 'anonymous', 'confidential')),
  CONSTRAINT "survey_campaigns_state_allowed" CHECK (state IN ('draft', 'open', 'closed', 'cancelled')),
  CONSTRAINT "survey_campaigns_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "survey_versions" ("id"),
  CONSTRAINT "survey_campaigns_scope_id_fkey" FOREIGN KEY ("scope_id") REFERENCES "entity_refs" ("id"),
  CONSTRAINT "survey_campaigns_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "survey_campaigns" IS 'Scoped delivery of a published survey';

CREATE TABLE "survey_invitations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "campaign_id" uuid NOT NULL,
  "recipient_id" uuid NOT NULL,
  "token_digest" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "redeemed_at" timestamptz,
  CONSTRAINT "survey_invitations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "survey_invitations_token_digest_key" UNIQUE ("token_digest"),
  CONSTRAINT "survey_invitations_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "survey_campaigns" ("id"),
  CONSTRAINT "survey_invitations_recipient_id_fkey" FOREIGN KEY ("recipient_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "survey_invitations" IS 'Restricted delivery and redemption eligibility';

CREATE TABLE "survey_questions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "version_id" uuid NOT NULL,
  "key" text NOT NULL,
  "position" integer NOT NULL,
  "prompt" text NOT NULL,
  "kind" text NOT NULL,
  "required" boolean NOT NULL,
  "configuration" jsonb NOT NULL,
  CONSTRAINT "survey_questions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "survey_questions_version_id_key_key" UNIQUE ("version_id", "key"),
  CONSTRAINT "survey_questions_version_id_position_key" UNIQUE ("version_id", "position"),
  CONSTRAINT "survey_questions_kind_allowed" CHECK (kind IN ('text', 'number', 'single_choice', 'multiple_choice', 'rating', 'boolean')),
  CONSTRAINT "survey_questions_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "survey_versions" ("id")
);
COMMENT ON TABLE "survey_questions" IS 'Ordered question and response contract';

CREATE TABLE "survey_branch_rules" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "version_id" uuid NOT NULL,
  "source_question_id" uuid NOT NULL,
  "target_question_id" uuid NOT NULL,
  "predicate" jsonb NOT NULL,
  CONSTRAINT "survey_branch_rules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "survey_branch_rules_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "survey_versions" ("id"),
  CONSTRAINT "survey_branch_rules_source_question_id_fkey" FOREIGN KEY ("source_question_id") REFERENCES "survey_questions" ("id"),
  CONSTRAINT "survey_branch_rules_target_question_id_fkey" FOREIGN KEY ("target_question_id") REFERENCES "survey_questions" ("id")
);
COMMENT ON TABLE "survey_branch_rules" IS 'Conditional question visibility';

CREATE TABLE "survey_responses" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "campaign_id" uuid NOT NULL,
  "person_id" uuid,
  "receipt_key" uuid NOT NULL,
  "submitted_at" timestamptz NOT NULL,
  CONSTRAINT "survey_responses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "survey_responses_campaign_id_receipt_key_key" UNIQUE ("campaign_id", "receipt_key"),
  CONSTRAINT "survey_responses_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "survey_campaigns" ("id"),
  CONSTRAINT "survey_responses_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "survey_responses" IS 'Submitted response without compulsory identity';

CREATE TABLE "metric_observation_sources" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "observation_id" uuid NOT NULL,
  "enrollment_id" uuid,
  "session_attendance_id" uuid,
  "outcome_id" uuid,
  "survey_response_id" uuid,
  "funding_disbursement_id" uuid,
  "fact_at" timestamptz NOT NULL,
  "fact_projection" jsonb NOT NULL,
  "deduplication_key" text NOT NULL,
  "deduplication_namespace" text NOT NULL,
  CONSTRAINT "metric_observation_sources_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "metric_observation_sources_observation_id_enrollment_id_key" UNIQUE ("observation_id", "enrollment_id"),
  CONSTRAINT "metric_observation_sources_observation_id_session_at_8fa3b62af2" UNIQUE ("observation_id", "session_attendance_id"),
  CONSTRAINT "metric_observation_sources_observation_id_outcome_id_key" UNIQUE ("observation_id", "outcome_id"),
  CONSTRAINT "metric_observation_sources_observation_id_survey_res_9fdc1f2859" UNIQUE ("observation_id", "survey_response_id"),
  CONSTRAINT "metric_observation_sources_observation_id_funding_di_94a9c1fd19" UNIQUE ("observation_id", "funding_disbursement_id"),
  CONSTRAINT "metric_observation_sources_exactly_one" CHECK (num_nonnulls(enrollment_id,session_attendance_id,outcome_id,survey_response_id,funding_disbursement_id) = 1),
  CONSTRAINT "metric_observation_sources_observation_id_fkey" FOREIGN KEY ("observation_id") REFERENCES "metric_observations" ("id"),
  CONSTRAINT "metric_observation_sources_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "metric_observation_sources_session_attendance_id_fkey" FOREIGN KEY ("session_attendance_id") REFERENCES "session_attendance" ("id"),
  CONSTRAINT "metric_observation_sources_outcome_id_fkey" FOREIGN KEY ("outcome_id") REFERENCES "class_outcomes" ("id"),
  CONSTRAINT "metric_observation_sources_survey_response_id_fkey" FOREIGN KEY ("survey_response_id") REFERENCES "survey_responses" ("id"),
  CONSTRAINT "metric_observation_sources_funding_disbursement_id_fkey" FOREIGN KEY ("funding_disbursement_id") REFERENCES "funding_disbursements" ("id")
);
COMMENT ON TABLE "metric_observation_sources" IS 'Pinned fact lineage for governed metric observations';

CREATE TABLE "metric_source_attributions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "source_id" uuid NOT NULL,
  "participation_attribution_id" uuid,
  "outcome_attribution_id" uuid,
  CONSTRAINT "metric_source_attributions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "metric_source_attributions_source_id_participation_a_769d38c8a5" UNIQUE ("source_id", "participation_attribution_id"),
  CONSTRAINT "metric_source_attributions_source_id_outcome_attribution_id_key" UNIQUE ("source_id", "outcome_attribution_id"),
  CONSTRAINT "metric_source_attributions_one_path" CHECK (num_nonnulls(participation_attribution_id,outcome_attribution_id) = 1),
  CONSTRAINT "metric_source_attributions_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "metric_observation_sources" ("id"),
  CONSTRAINT "metric_source_attributions_participation_attribution_id_fkey" FOREIGN KEY ("participation_attribution_id") REFERENCES "participation_attributions" ("id"),
  CONSTRAINT "metric_source_attributions_outcome_attribution_id_fkey" FOREIGN KEY ("outcome_attribution_id") REFERENCES "outcome_attributions" ("id")
);
COMMENT ON TABLE "metric_source_attributions" IS 'Exact rule-backed attribution paths for an observation source';

CREATE TABLE "qualification_applications" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "version_id" uuid NOT NULL,
  "subject_id" uuid NOT NULL,
  "applicant_id" uuid NOT NULL,
  "response_id" uuid,
  "deployment_id" uuid,
  "state" text NOT NULL,
  "submitted_at" timestamptz,
  "site_proposal_id" uuid,
  "previous_application_id" uuid,
  CONSTRAINT "qualification_applications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "qualification_applications_state_allowed" CHECK (state IN ('draft', 'submitted', 'in_review', 'decided', 'withdrawn')),
  CONSTRAINT "qualification_applications_proposal_applicant" FOREIGN KEY ("site_proposal_id", "applicant_id") REFERENCES "qualification_site_proposals" ("id", "applicant_id"),
  CONSTRAINT "qualification_applications_no_self" CHECK (previous_application_id IS NULL OR previous_application_id <> id),
  CONSTRAINT "qualification_applications_version_id_fkey" FOREIGN KEY ("version_id") REFERENCES "qualification_versions" ("id"),
  CONSTRAINT "qualification_applications_subject_id_fkey" FOREIGN KEY ("subject_id") REFERENCES "entity_refs" ("id"),
  CONSTRAINT "qualification_applications_applicant_id_fkey" FOREIGN KEY ("applicant_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "qualification_applications_response_id_fkey" FOREIGN KEY ("response_id") REFERENCES "survey_responses" ("id"),
  CONSTRAINT "qualification_applications_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id"),
  CONSTRAINT "qualification_applications_site_proposal_id_fkey" FOREIGN KEY ("site_proposal_id") REFERENCES "qualification_site_proposals" ("id"),
  CONSTRAINT "qualification_applications_previous_application_id_fkey" FOREIGN KEY ("previous_application_id") REFERENCES "qualification_applications" ("id")
);
COMMENT ON TABLE "qualification_applications" IS 'Applicant review for site, organization or operation suitability';

CREATE TABLE "qualification_decisions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "application_id" uuid NOT NULL,
  "reviewer_id" uuid NOT NULL,
  "decision" text NOT NULL,
  "conditions" jsonb NOT NULL,
  "decided_at" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "supersedes_id" uuid,
  "is_current" boolean NOT NULL,
  CONSTRAINT "qualification_decisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "qualification_decisions_supersedes_id_key" UNIQUE ("supersedes_id"),
  CONSTRAINT "qualification_decisions_application_id_id_key" UNIQUE ("application_id", "id"),
  CONSTRAINT "qualification_decisions_decision_allowed" CHECK (decision IN ('approved', 'conditional', 'denied', 'revoked')),
  CONSTRAINT "qualification_decisions_no_self" CHECK (supersedes_id IS NULL OR supersedes_id <> id),
  CONSTRAINT "qualification_decisions_same_predecessor" FOREIGN KEY ("application_id", "supersedes_id") REFERENCES "qualification_decisions" ("application_id", "id"),
  CONSTRAINT "qualification_decisions_validity" CHECK (valid_to IS NULL OR valid_to > decided_at),
  CONSTRAINT "qualification_decisions_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "qualification_applications" ("id"),
  CONSTRAINT "qualification_decisions_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "persons" ("id"),
  CONSTRAINT "qualification_decisions_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "qualification_decisions" ("id")
);
COMMENT ON TABLE "qualification_decisions" IS 'Authorized qualification and program fit decision';

CREATE TABLE "operating_authorizations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "operation_id" uuid NOT NULL,
  "issuer_id" uuid NOT NULL,
  "jurisdiction_id" uuid,
  "kind" text NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "state" text NOT NULL,
  "deployment_id" uuid,
  "qualification_decision_id" uuid,
  CONSTRAINT "operating_authorizations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "operating_authorizations_kind_allowed" CHECK (kind IN ('institutional', 'regulatory', 'facility', 'program', 'other')),
  CONSTRAINT "operating_authorizations_state_allowed" CHECK (state IN ('pending', 'approved', 'denied', 'suspended', 'expired', 'revoked')),
  CONSTRAINT "operating_authorizations_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "operating_authorizations_issuer_id_fkey" FOREIGN KEY ("issuer_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "operating_authorizations_jurisdiction_id_fkey" FOREIGN KEY ("jurisdiction_id") REFERENCES "jurisdictions" ("id"),
  CONSTRAINT "operating_authorizations_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id"),
  CONSTRAINT "operating_authorizations_qualification_decision_id_fkey" FOREIGN KEY ("qualification_decision_id") REFERENCES "qualification_decisions" ("id")
);
COMMENT ON TABLE "operating_authorizations" IS 'Independent authorization to operate';

CREATE TABLE "qualification_evidence_requests" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "application_id" uuid NOT NULL,
  "requirement_id" uuid NOT NULL,
  "requested_by" uuid NOT NULL,
  "due_at" timestamptz,
  "state" text NOT NULL,
  CONSTRAINT "qualification_evidence_requests_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "qualification_evidence_requests_state_allowed" CHECK (state IN ('open', 'submitted', 'accepted', 'rejected', 'cancelled')),
  CONSTRAINT "qualification_evidence_requests_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "qualification_applications" ("id"),
  CONSTRAINT "qualification_evidence_requests_requirement_id_fkey" FOREIGN KEY ("requirement_id") REFERENCES "qualification_requirements" ("id"),
  CONSTRAINT "qualification_evidence_requests_requested_by_fkey" FOREIGN KEY ("requested_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "qualification_evidence_requests" IS 'Evidence request against specific qualification criterion';

CREATE TABLE "qualification_fit_contexts" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "application_id" uuid NOT NULL,
  "offering_version_id" uuid NOT NULL,
  "base_decision_id" uuid,
  "geographic_area_version_id" uuid,
  "population" jsonb NOT NULL,
  "delivery_context" jsonb NOT NULL,
  "expected_concurrent_learners" integer NOT NULL,
  "population_evidence_id" uuid,
  CONSTRAINT "qualification_fit_contexts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "qualification_fit_contexts_application_id_key" UNIQUE ("application_id"),
  CONSTRAINT "qualification_fit_contexts_positive_capacity" CHECK (expected_concurrent_learners > 0),
  CONSTRAINT "qualification_fit_contexts_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "qualification_applications" ("id"),
  CONSTRAINT "qualification_fit_contexts_offering_version_id_fkey" FOREIGN KEY ("offering_version_id") REFERENCES "offering_versions" ("id"),
  CONSTRAINT "qualification_fit_contexts_base_decision_id_fkey" FOREIGN KEY ("base_decision_id") REFERENCES "qualification_decisions" ("id"),
  CONSTRAINT "qualification_fit_contexts_geographic_area_version_id_fkey" FOREIGN KEY ("geographic_area_version_id") REFERENCES "geographic_area_versions" ("id"),
  CONSTRAINT "qualification_fit_contexts_population_evidence_id_fkey" FOREIGN KEY ("population_evidence_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "qualification_fit_contexts" IS 'Specific program suitability context for an application';

CREATE TABLE "qualification_review_evidence" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "request_id" uuid NOT NULL,
  "evaluation_id" uuid,
  "document_version_id" uuid,
  "submitted_by" uuid NOT NULL,
  "submitted_at" timestamptz NOT NULL,
  CONSTRAINT "qualification_review_evidence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "qualification_review_evidence_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "qualification_evidence_requests" ("id"),
  CONSTRAINT "qualification_review_evidence_evaluation_id_fkey" FOREIGN KEY ("evaluation_id") REFERENCES "requirement_evaluations" ("id"),
  CONSTRAINT "qualification_review_evidence_document_version_id_fkey" FOREIGN KEY ("document_version_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "qualification_review_evidence_submitted_by_fkey" FOREIGN KEY ("submitted_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "qualification_review_evidence" IS 'Submission or verification for requested qualification evidence';

CREATE TABLE "qualification_decision_evidence" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "decision_id" uuid NOT NULL,
  "evidence_id" uuid NOT NULL,
  CONSTRAINT "qualification_decision_evidence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "qualification_decision_evidence_decision_id_evidence_id_key" UNIQUE ("decision_id", "evidence_id"),
  CONSTRAINT "qualification_decision_evidence_decision_id_fkey" FOREIGN KEY ("decision_id") REFERENCES "qualification_decisions" ("id"),
  CONSTRAINT "qualification_decision_evidence_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "qualification_review_evidence" ("id")
);
COMMENT ON TABLE "qualification_decision_evidence" IS 'Evidence pinned by qualification review';

CREATE TABLE "survey_answers" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "response_id" uuid NOT NULL,
  "question_id" uuid NOT NULL,
  "value" jsonb NOT NULL,
  CONSTRAINT "survey_answers_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "survey_answers_response_id_question_id_key" UNIQUE ("response_id", "question_id"),
  CONSTRAINT "survey_answers_response_id_fkey" FOREIGN KEY ("response_id") REFERENCES "survey_responses" ("id"),
  CONSTRAINT "survey_answers_question_id_fkey" FOREIGN KEY ("question_id") REFERENCES "survey_questions" ("id")
);
COMMENT ON TABLE "survey_answers" IS 'Typed question answer tied to pinned survey';

CREATE TABLE "survey_confidential_links" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "response_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "consent_id" uuid,
  CONSTRAINT "survey_confidential_links_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "survey_confidential_links_response_id_key" UNIQUE ("response_id"),
  CONSTRAINT "survey_confidential_links_response_id_fkey" FOREIGN KEY ("response_id") REFERENCES "survey_responses" ("id"),
  CONSTRAINT "survey_confidential_links_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "survey_confidential_links_consent_id_fkey" FOREIGN KEY ("consent_id") REFERENCES "consents" ("id")
);
COMMENT ON TABLE "survey_confidential_links" IS 'Separately restricted confidential respondent identity';

CREATE TABLE "survey_trigger_rules" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "campaign_id" uuid NOT NULL,
  "event_kind" text NOT NULL,
  "cooldown_days" integer NOT NULL,
  "max_invites" integer NOT NULL,
  "enabled" boolean NOT NULL,
  CONSTRAINT "survey_trigger_rules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "survey_trigger_rules_campaign_id_fkey" FOREIGN KEY ("campaign_id") REFERENCES "survey_campaigns" ("id")
);
COMMENT ON TABLE "survey_trigger_rules" IS 'Rule to invite eligible participants after business event';

CREATE TABLE "tags" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "label" text NOT NULL,
  CONSTRAINT "tags_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "tags_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "tags" IS 'Descriptive taxonomy';

CREATE TABLE "entity_tags" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "entity_id" uuid NOT NULL,
  "tag_id" uuid NOT NULL,
  CONSTRAINT "entity_tags_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "entity_tags_entity_id_tag_id_key" UNIQUE ("entity_id", "tag_id"),
  CONSTRAINT "entity_tags_entity_id_fkey" FOREIGN KEY ("entity_id") REFERENCES "entity_refs" ("id"),
  CONSTRAINT "entity_tags_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "tags" ("id")
);
COMMENT ON TABLE "entity_tags" IS 'Classification only';

CREATE TABLE "track_adoptions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "track_version_id" uuid NOT NULL,
  "course_adoption_id" uuid NOT NULL,
  "approved_by" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  CONSTRAINT "track_adoptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "track_adoptions_id_course_adoption_id_key" UNIQUE ("id", "course_adoption_id"),
  CONSTRAINT "track_adoptions_period" CHECK (valid_to IS NULL OR valid_to > valid_from),
  CONSTRAINT "track_adoptions_same_key_no_overlap" EXCLUDE USING gist ("track_version_id" WITH =, "course_adoption_id" WITH =, tstzrange(valid_from, valid_to, '[)') WITH &&),
  CONSTRAINT "track_adoptions_track_version_id_fkey" FOREIGN KEY ("track_version_id") REFERENCES "instructional_track_versions" ("id"),
  CONSTRAINT "track_adoptions_course_adoption_id_fkey" FOREIGN KEY ("course_adoption_id") REFERENCES "course_adoptions" ("id"),
  CONSTRAINT "track_adoptions_approved_by_fkey" FOREIGN KEY ("approved_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "track_adoptions" IS 'Authorized local use of a published instructional track';

CREATE TABLE "learner_track_selections" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_enrollment_id" uuid NOT NULL,
  "track_adoption_id" uuid NOT NULL,
  "selected_by" uuid NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "reason" text,
  "policy_id" uuid NOT NULL,
  "course_adoption_id" uuid NOT NULL,
  CONSTRAINT "learner_track_selections_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "learner_track_selections_track_adoption" FOREIGN KEY ("track_adoption_id", "course_adoption_id") REFERENCES "track_adoptions" ("id", "course_adoption_id"),
  CONSTRAINT "learner_track_selections_policy_adoption" FOREIGN KEY ("policy_id", "course_adoption_id") REFERENCES "instructional_track_policies" ("id", "course_adoption_id"),
  CONSTRAINT "learner_track_selections_period" CHECK (valid_to IS NULL OR valid_to > valid_from),
  CONSTRAINT "learner_track_selections_no_overlap" EXCLUDE USING gist ("class_enrollment_id" WITH =, "course_adoption_id" WITH =, tstzrange(valid_from, valid_to, '[)') WITH &&),
  CONSTRAINT "learner_track_selections_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "learner_track_selections_track_adoption_id_fkey" FOREIGN KEY ("track_adoption_id") REFERENCES "track_adoptions" ("id"),
  CONSTRAINT "learner_track_selections_selected_by_fkey" FOREIGN KEY ("selected_by") REFERENCES "persons" ("id"),
  CONSTRAINT "learner_track_selections_policy_id_fkey" FOREIGN KEY ("policy_id") REFERENCES "instructional_track_policies" ("id"),
  CONSTRAINT "learner_track_selections_course_adoption_id_fkey" FOREIGN KEY ("course_adoption_id") REFERENCES "course_adoptions" ("id")
);
COMMENT ON TABLE "learner_track_selections" IS 'Effective-dated learner choice of an approved pathway';

CREATE TABLE "assessment_attempts" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "administration_id" uuid NOT NULL,
  "class_enrollment_id" uuid NOT NULL,
  "attempt_no" integer NOT NULL,
  "state" text NOT NULL,
  "started_at" timestamptz NOT NULL,
  "submitted_at" timestamptz,
  "class_id" uuid NOT NULL,
  "course_attempt_id" uuid,
  "purpose" text NOT NULL,
  "requires_access_grant" boolean NOT NULL,
  "access_grant_id" uuid,
  "track_selection_id" uuid,
  "accommodation_decision_id" uuid,
  CONSTRAINT "assessment_attempts_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assessment_attempts_administration_id_class_enrollme_466e0e5512" UNIQUE ("administration_id", "class_enrollment_id", "attempt_no"),
  CONSTRAINT "assessment_attempts_id_class_enrollment_id_key" UNIQUE ("id", "class_enrollment_id"),
  CONSTRAINT "assessment_attempts_id_purpose_key" UNIQUE ("id", "purpose"),
  CONSTRAINT "assessment_attempts_id_class_enrollment_id_purpose_key" UNIQUE ("id", "class_enrollment_id", "purpose"),
  CONSTRAINT "assessment_attempts_id_administration_id_key" UNIQUE ("id", "administration_id"),
  CONSTRAINT "assessment_attempts_state_allowed" CHECK (state IN ('started', 'submitted', 'evaluated', 'voided')),
  CONSTRAINT "assessment_attempts_admin_class" FOREIGN KEY ("administration_id", "class_id") REFERENCES "assessment_administrations" ("id", "class_id"),
  CONSTRAINT "assessment_attempts_enrollment_class" FOREIGN KEY ("class_enrollment_id", "class_id") REFERENCES "class_enrollments" ("id", "class_id"),
  CONSTRAINT "assessment_attempts_admin_purpose" FOREIGN KEY ("administration_id", "purpose") REFERENCES "assessment_administrations" ("id", "purpose"),
  CONSTRAINT "assessment_attempts_course_context" FOREIGN KEY ("course_attempt_id", "class_enrollment_id") REFERENCES "course_attempts" ("id", "class_enrollment_id"),
  CONSTRAINT "assessment_attempts_positive_number" CHECK (attempt_no >= 1),
  CONSTRAINT "assessment_attempts_submission_order" CHECK (submitted_at IS NULL OR submitted_at >= started_at),
  CONSTRAINT "assessment_attempts_purpose_allowed" CHECK (purpose IN ('formative', 'assessed')),
  CONSTRAINT "assessment_attempts_grant_required" CHECK (requires_access_grant = (access_grant_id IS NOT NULL)),
  CONSTRAINT "assessment_attempts_grant_flag" FOREIGN KEY ("administration_id", "requires_access_grant") REFERENCES "assessment_administrations" ("id", "requires_access_grant"),
  CONSTRAINT "assessment_attempts_grant" FOREIGN KEY ("access_grant_id", "administration_id", "class_enrollment_id") REFERENCES "assessment_access_grants" ("id", "administration_id", "class_enrollment_id"),
  CONSTRAINT "assessment_attempts_administration_id_fkey" FOREIGN KEY ("administration_id") REFERENCES "assessment_administrations" ("id"),
  CONSTRAINT "assessment_attempts_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "assessment_attempts_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id"),
  CONSTRAINT "assessment_attempts_course_attempt_id_fkey" FOREIGN KEY ("course_attempt_id") REFERENCES "course_attempts" ("id"),
  CONSTRAINT "assessment_attempts_access_grant_id_fkey" FOREIGN KEY ("access_grant_id") REFERENCES "assessment_access_grants" ("id"),
  CONSTRAINT "assessment_attempts_track_selection_id_fkey" FOREIGN KEY ("track_selection_id") REFERENCES "learner_track_selections" ("id"),
  CONSTRAINT "assessment_attempts_accommodation_decision_id_fkey" FOREIGN KEY ("accommodation_decision_id") REFERENCES "assessment_accommodation_decisions" ("id")
);
COMMENT ON TABLE "assessment_attempts" IS 'Learner instrument attempt';

CREATE TABLE "assessment_attempt_items" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "attempt_id" uuid NOT NULL,
  "item_version_id" uuid NOT NULL,
  "position" integer NOT NULL,
  "max_points" numeric(18,6) NOT NULL,
  "version_item_id" uuid,
  CONSTRAINT "assessment_attempt_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assessment_attempt_items_attempt_id_position_key" UNIQUE ("attempt_id", "position"),
  CONSTRAINT "assessment_attempt_items_id_attempt_id_key" UNIQUE ("id", "attempt_id"),
  CONSTRAINT "assessment_attempt_items_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "assessment_attempts" ("id"),
  CONSTRAINT "assessment_attempt_items_item_version_id_fkey" FOREIGN KEY ("item_version_id") REFERENCES "item_versions" ("id"),
  CONSTRAINT "assessment_attempt_items_version_item_id_fkey" FOREIGN KEY ("version_item_id") REFERENCES "assessment_version_items" ("id")
);
COMMENT ON TABLE "assessment_attempt_items" IS 'Exact item order and points administered to a learner';

CREATE TABLE "assessment_responses" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "attempt_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "response" jsonb NOT NULL,
  "recorded_at" timestamptz NOT NULL,
  "attempt_item_id" uuid NOT NULL,
  "retain_until" timestamptz,
  CONSTRAINT "assessment_responses_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assessment_responses_attempt_item_id_revision_key" UNIQUE ("attempt_item_id", "revision"),
  CONSTRAINT "assessment_responses_id_attempt_id_attempt_item_id_key" UNIQUE ("id", "attempt_id", "attempt_item_id"),
  CONSTRAINT "assessment_responses_item_attempt" FOREIGN KEY ("attempt_item_id", "attempt_id") REFERENCES "assessment_attempt_items" ("id", "attempt_id"),
  CONSTRAINT "assessment_responses_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "assessment_attempts" ("id"),
  CONSTRAINT "assessment_responses_attempt_item_id_fkey" FOREIGN KEY ("attempt_item_id") REFERENCES "assessment_attempt_items" ("id")
);
COMMENT ON TABLE "assessment_responses" IS 'Append response revisions';

CREATE TABLE "assessment_item_scores" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "response_id" uuid NOT NULL,
  "attempt_id" uuid NOT NULL,
  "attempt_item_id" uuid NOT NULL,
  "evaluator_id" uuid,
  "points" numeric(18,6) NOT NULL,
  "revision" integer NOT NULL,
  "scored_at" timestamptz NOT NULL,
  "scoring_assignment_id" uuid,
  CONSTRAINT "assessment_item_scores_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assessment_item_scores_response_id_revision_key" UNIQUE ("response_id", "revision"),
  CONSTRAINT "assessment_item_scores_id_attempt_id_attempt_item_id_key" UNIQUE ("id", "attempt_id", "attempt_item_id"),
  CONSTRAINT "assessment_item_scores_appointed_scorer" FOREIGN KEY ("scoring_assignment_id", "evaluator_id") REFERENCES "assessment_scoring_assignments" ("id", "scorer_id"),
  CONSTRAINT "assessment_item_scores_appointment_actor" CHECK (scoring_assignment_id IS NULL OR evaluator_id IS NOT NULL),
  CONSTRAINT "assessment_item_scores_response_attempt" FOREIGN KEY ("response_id", "attempt_id", "attempt_item_id") REFERENCES "assessment_responses" ("id", "attempt_id", "attempt_item_id"),
  CONSTRAINT "assessment_item_scores_response_id_fkey" FOREIGN KEY ("response_id") REFERENCES "assessment_responses" ("id"),
  CONSTRAINT "assessment_item_scores_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "assessment_attempts" ("id"),
  CONSTRAINT "assessment_item_scores_attempt_item_id_fkey" FOREIGN KEY ("attempt_item_id") REFERENCES "assessment_attempt_items" ("id"),
  CONSTRAINT "assessment_item_scores_evaluator_id_fkey" FOREIGN KEY ("evaluator_id") REFERENCES "persons" ("id"),
  CONSTRAINT "assessment_item_scores_scoring_assignment_id_fkey" FOREIGN KEY ("scoring_assignment_id") REFERENCES "assessment_scoring_assignments" ("id")
);
COMMENT ON TABLE "assessment_item_scores" IS 'Authorized item scoring revision';

CREATE TABLE "assessment_results" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "attempt_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "points" numeric(18,6) NOT NULL,
  "max_points" numeric(18,6) NOT NULL,
  "finalized_at" timestamptz NOT NULL,
  "evaluator_id" uuid,
  CONSTRAINT "assessment_results_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assessment_results_attempt_id_revision_key" UNIQUE ("attempt_id", "revision"),
  CONSTRAINT "assessment_results_id_attempt_id_key" UNIQUE ("id", "attempt_id"),
  CONSTRAINT "assessment_results_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "assessment_attempts" ("id"),
  CONSTRAINT "assessment_results_evaluator_id_fkey" FOREIGN KEY ("evaluator_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "assessment_results" IS 'Finalized attempt result revision';

CREATE TABLE "assessment_result_reviews" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "result_id" uuid NOT NULL,
  "reviewer_id" uuid NOT NULL,
  "reviewer_role_id" uuid NOT NULL,
  "decision" text NOT NULL,
  "reason" text,
  "evidence_id" uuid,
  "decided_at" timestamptz NOT NULL,
  CONSTRAINT "assessment_result_reviews_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assessment_result_reviews_id_result_id_decision_key" UNIQUE ("id", "result_id", "decision"),
  CONSTRAINT "assessment_result_reviews_reason_required" CHECK (decision = 'accepted' OR reason IS NOT NULL),
  CONSTRAINT "assessment_result_reviews_decision_allowed" CHECK (decision IN ('accepted', 'returned', 'rejected')),
  CONSTRAINT "assessment_result_reviews_result_id_fkey" FOREIGN KEY ("result_id") REFERENCES "assessment_results" ("id"),
  CONSTRAINT "assessment_result_reviews_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "persons" ("id"),
  CONSTRAINT "assessment_result_reviews_reviewer_role_id_fkey" FOREIGN KEY ("reviewer_role_id") REFERENCES "role_assignments" ("id"),
  CONSTRAINT "assessment_result_reviews_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id")
);
COMMENT ON TABLE "assessment_result_reviews" IS 'Immutable review or moderation decision for a specific finalized assessment result';

CREATE TABLE "assessment_result_score_pins" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "result_id" uuid NOT NULL,
  "attempt_id" uuid NOT NULL,
  "attempt_item_id" uuid NOT NULL,
  "item_score_id" uuid NOT NULL,
  CONSTRAINT "assessment_result_score_pins_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assessment_result_score_pins_result_id_item_score_id_key" UNIQUE ("result_id", "item_score_id"),
  CONSTRAINT "assessment_result_score_pins_result_id_attempt_item_id_key" UNIQUE ("result_id", "attempt_item_id"),
  CONSTRAINT "assessment_result_score_pins_result" FOREIGN KEY ("result_id", "attempt_id") REFERENCES "assessment_results" ("id", "attempt_id"),
  CONSTRAINT "assessment_result_score_pins_score" FOREIGN KEY ("item_score_id", "attempt_id", "attempt_item_id") REFERENCES "assessment_item_scores" ("id", "attempt_id", "attempt_item_id"),
  CONSTRAINT "assessment_result_score_pins_result_id_fkey" FOREIGN KEY ("result_id") REFERENCES "assessment_results" ("id"),
  CONSTRAINT "assessment_result_score_pins_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "assessment_attempts" ("id"),
  CONSTRAINT "assessment_result_score_pins_attempt_item_id_fkey" FOREIGN KEY ("attempt_item_id") REFERENCES "assessment_attempt_items" ("id"),
  CONSTRAINT "assessment_result_score_pins_item_score_id_fkey" FOREIGN KEY ("item_score_id") REFERENCES "assessment_item_scores" ("id")
);
COMMENT ON TABLE "assessment_result_score_pins" IS 'Exact response score revisions used by finalized result';

CREATE TABLE "evaluation_revisions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "evaluation_id" uuid NOT NULL,
  "class_enrollment_id" uuid NOT NULL,
  "class_id" uuid NOT NULL,
  "administration_key" text NOT NULL,
  "administration_id" uuid,
  "revision" integer NOT NULL,
  "submission_revision_id" uuid,
  "assessment_result_id" uuid,
  "assessment_attempt_id" uuid,
  "assessment_purpose" text,
  "review_id" uuid,
  "review_decision" text,
  "points" numeric(18,6),
  "level" text,
  "feedback" text,
  "state" text NOT NULL,
  "evaluator_id" uuid,
  "recorded_at" timestamptz NOT NULL,
  "disposition" text NOT NULL,
  "released_at" timestamptz,
  "override_reason" text,
  CONSTRAINT "evaluation_revisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "evaluation_revisions_evaluation_id_revision_key" UNIQUE ("evaluation_id", "revision"),
  CONSTRAINT "evaluation_revisions_id_assessment_result_id_class_e_86ef2021c6" UNIQUE ("id", "assessment_result_id", "class_enrollment_id"),
  CONSTRAINT "evaluation_revisions_state_allowed" CHECK (state IN ('draft', 'finalized', 'voided')),
  CONSTRAINT "evaluation_revisions_disposition_allowed" CHECK (disposition IN ('scored', 'missing', 'excused', 'ungraded', 'feedback_only')),
  CONSTRAINT "evaluation_revisions_purpose_allowed" CHECK (assessment_purpose IS NULL OR assessment_purpose = 'assessed'),
  CONSTRAINT "evaluation_revisions_review_decision_allowed" CHECK (review_decision IS NULL OR review_decision = 'accepted'),
  CONSTRAINT "evaluation_revisions_assessed_bundle" CHECK ((administration_key = 'none' AND administration_id IS NULL AND assessment_result_id IS NULL AND assessment_attempt_id IS NULL AND assessment_purpose IS NULL AND review_id IS NULL AND review_decision IS NULL) OR (administration_id IS NOT NULL AND administration_key = administration_id::text AND assessment_result_id IS NOT NULL AND assessment_attempt_id IS NOT NULL AND assessment_purpose = 'assessed' AND review_id IS NOT NULL AND review_decision = 'accepted')),
  CONSTRAINT "evaluation_revisions_evaluation_context" FOREIGN KEY ("evaluation_id", "class_enrollment_id", "administration_key") REFERENCES "evaluations" ("id", "class_enrollment_id", "administration_key"),
  CONSTRAINT "evaluation_revisions_class" FOREIGN KEY ("class_enrollment_id", "class_id") REFERENCES "class_enrollments" ("id", "class_id"),
  CONSTRAINT "evaluation_revisions_result_attempt" FOREIGN KEY ("assessment_result_id", "assessment_attempt_id") REFERENCES "assessment_results" ("id", "attempt_id"),
  CONSTRAINT "evaluation_revisions_attempt_context" FOREIGN KEY ("assessment_attempt_id", "class_enrollment_id", "assessment_purpose") REFERENCES "assessment_attempts" ("id", "class_enrollment_id", "purpose"),
  CONSTRAINT "evaluation_revisions_accepted_review" FOREIGN KEY ("review_id", "assessment_result_id", "review_decision") REFERENCES "assessment_result_reviews" ("id", "result_id", "decision"),
  CONSTRAINT "evaluation_revisions_administration_key_tie" CHECK ((administration_id IS NULL AND administration_key = 'none') OR (administration_id IS NOT NULL AND administration_key = administration_id::text)),
  CONSTRAINT "evaluation_revisions_attempt_administration" FOREIGN KEY ("assessment_attempt_id", "administration_id") REFERENCES "assessment_attempts" ("id", "administration_id"),
  CONSTRAINT "evaluation_revisions_evaluation_id_fkey" FOREIGN KEY ("evaluation_id") REFERENCES "evaluations" ("id"),
  CONSTRAINT "evaluation_revisions_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "evaluation_revisions_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id"),
  CONSTRAINT "evaluation_revisions_administration_id_fkey" FOREIGN KEY ("administration_id") REFERENCES "assessment_administrations" ("id"),
  CONSTRAINT "evaluation_revisions_submission_revision_id_fkey" FOREIGN KEY ("submission_revision_id") REFERENCES "submission_revisions" ("id"),
  CONSTRAINT "evaluation_revisions_assessment_result_id_fkey" FOREIGN KEY ("assessment_result_id") REFERENCES "assessment_results" ("id"),
  CONSTRAINT "evaluation_revisions_assessment_attempt_id_fkey" FOREIGN KEY ("assessment_attempt_id") REFERENCES "assessment_attempts" ("id"),
  CONSTRAINT "evaluation_revisions_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "assessment_result_reviews" ("id"),
  CONSTRAINT "evaluation_revisions_evaluator_id_fkey" FOREIGN KEY ("evaluator_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "evaluation_revisions" IS 'Score, feedback and source evidence';

CREATE TABLE "competency_evidence" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "class_enrollment_id" uuid NOT NULL,
  "competency_version_id" uuid NOT NULL,
  "evaluation_revision_id" uuid NOT NULL,
  CONSTRAINT "competency_evidence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "competency_evidence_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "competency_evidence_competency_version_id_fkey" FOREIGN KEY ("competency_version_id") REFERENCES "competency_versions" ("id"),
  CONSTRAINT "competency_evidence_evaluation_revision_id_fkey" FOREIGN KEY ("evaluation_revision_id") REFERENCES "evaluation_revisions" ("id")
);
COMMENT ON TABLE "competency_evidence" IS 'Evidence from evaluated work';

CREATE TABLE "official_assessment_adoptions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "student_record_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "class_enrollment_id" uuid NOT NULL,
  "assessment_attempt_id" uuid NOT NULL,
  "purpose" text NOT NULL,
  "result_id" uuid NOT NULL,
  "review_id" uuid NOT NULL,
  "review_decision" text NOT NULL,
  "evaluation_revision_id" uuid,
  "issuer_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "operation_capability_id" uuid NOT NULL,
  "capability_code" text NOT NULL,
  "capability_enabled" boolean NOT NULL,
  "adopted_by" uuid NOT NULL,
  "adopted_at" timestamptz NOT NULL,
  "supersedes_id" uuid,
  "is_current" boolean NOT NULL DEFAULT true,
  CONSTRAINT "official_assessment_adoptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "official_assessment_adoptions_supersedes_id_key" UNIQUE ("supersedes_id"),
  CONSTRAINT "official_assessment_adoptions_student_record_id_asse_ed64233595" UNIQUE ("student_record_id", "assessment_attempt_id", "id"),
  CONSTRAINT "official_assessment_adoptions_attempt_learner" FOREIGN KEY ("assessment_attempt_id", "class_enrollment_id") REFERENCES "assessment_attempts" ("id", "class_enrollment_id"),
  CONSTRAINT "official_assessment_adoptions_result_attempt" FOREIGN KEY ("result_id", "assessment_attempt_id") REFERENCES "assessment_results" ("id", "attempt_id"),
  CONSTRAINT "official_assessment_adoptions_no_self" CHECK (supersedes_id IS NULL OR supersedes_id <> id),
  CONSTRAINT "official_assessment_adoptions_predecessor" FOREIGN KEY ("student_record_id", "assessment_attempt_id", "supersedes_id") REFERENCES "official_assessment_adoptions" ("student_record_id", "assessment_attempt_id", "id"),
  CONSTRAINT "official_assessment_adoptions_purpose_allowed" CHECK (purpose = 'assessed'),
  CONSTRAINT "official_assessment_adoptions_review_decision_allowed" CHECK (review_decision = 'accepted'),
  CONSTRAINT "official_assessment_adoptions_capability" CHECK (capability_code = 'institutional_academic_record' AND capability_enabled = true),
  CONSTRAINT "official_assessment_adoptions_person_enrollment" FOREIGN KEY ("class_enrollment_id", "person_id", "operation_id") REFERENCES "class_enrollments" ("id", "person_id", "operation_id"),
  CONSTRAINT "official_assessment_adoptions_person_record" FOREIGN KEY ("student_record_id", "person_id") REFERENCES "academic_student_records" ("id", "person_id"),
  CONSTRAINT "official_assessment_adoptions_assessed_attempt" FOREIGN KEY ("assessment_attempt_id", "class_enrollment_id", "purpose") REFERENCES "assessment_attempts" ("id", "class_enrollment_id", "purpose"),
  CONSTRAINT "official_assessment_adoptions_accepted_review" FOREIGN KEY ("review_id", "result_id", "review_decision") REFERENCES "assessment_result_reviews" ("id", "result_id", "decision"),
  CONSTRAINT "official_assessment_adoptions_evaluation" FOREIGN KEY ("evaluation_revision_id", "result_id", "class_enrollment_id") REFERENCES "evaluation_revisions" ("id", "assessment_result_id", "class_enrollment_id"),
  CONSTRAINT "official_assessment_adoptions_capability_fk" FOREIGN KEY ("operation_capability_id", "operation_id", "capability_code", "capability_enabled") REFERENCES "operation_capabilities" ("id", "operation_id", "capability_code", "enabled"),
  CONSTRAINT "official_assessment_adoptions_issuer_operator" FOREIGN KEY ("operation_id", "issuer_id") REFERENCES "operations" ("id", "operator_id"),
  CONSTRAINT "official_assessment_adoptions_student_record_id_fkey" FOREIGN KEY ("student_record_id") REFERENCES "academic_student_records" ("id"),
  CONSTRAINT "official_assessment_adoptions_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "official_assessment_adoptions_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "official_assessment_adoptions_assessment_attempt_id_fkey" FOREIGN KEY ("assessment_attempt_id") REFERENCES "assessment_attempts" ("id"),
  CONSTRAINT "official_assessment_adoptions_result_id_fkey" FOREIGN KEY ("result_id") REFERENCES "assessment_results" ("id"),
  CONSTRAINT "official_assessment_adoptions_review_id_fkey" FOREIGN KEY ("review_id") REFERENCES "assessment_result_reviews" ("id"),
  CONSTRAINT "official_assessment_adoptions_evaluation_revision_id_fkey" FOREIGN KEY ("evaluation_revision_id") REFERENCES "evaluation_revisions" ("id"),
  CONSTRAINT "official_assessment_adoptions_issuer_id_fkey" FOREIGN KEY ("issuer_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "official_assessment_adoptions_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "official_assessment_adoptions_operation_capability_id_fkey" FOREIGN KEY ("operation_capability_id") REFERENCES "operation_capabilities" ("id"),
  CONSTRAINT "official_assessment_adoptions_adopted_by_fkey" FOREIGN KEY ("adopted_by") REFERENCES "persons" ("id"),
  CONSTRAINT "official_assessment_adoptions_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "official_assessment_adoptions" ("id")
);
COMMENT ON TABLE "official_assessment_adoptions" IS 'Authorized adoption of assessed result into formal academic context';

CREATE TABLE "rubric_scores" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "evaluation_revision_id" uuid NOT NULL,
  "criterion_id" uuid NOT NULL,
  "points" numeric(18,6) NOT NULL,
  "feedback" text,
  CONSTRAINT "rubric_scores_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "rubric_scores_evaluation_revision_id_criterion_id_key" UNIQUE ("evaluation_revision_id", "criterion_id"),
  CONSTRAINT "rubric_scores_evaluation_revision_id_fkey" FOREIGN KEY ("evaluation_revision_id") REFERENCES "evaluation_revisions" ("id"),
  CONSTRAINT "rubric_scores_criterion_id_fkey" FOREIGN KEY ("criterion_id") REFERENCES "rubric_criteria" ("id")
);
COMMENT ON TABLE "rubric_scores" IS 'Criterion scores in evaluation';

CREATE TABLE "verified_learning_time" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "enrollment_id" uuid NOT NULL,
  "class_enrollment_id" uuid,
  "source_key" text NOT NULL,
  "occurred_on" date NOT NULL,
  "minutes" numeric(18,6) NOT NULL,
  "methodology" text NOT NULL,
  "attendance_id" uuid,
  "evidence_id" uuid,
  "verified_by" uuid NOT NULL,
  "verified_at" timestamptz NOT NULL,
  "decision" text NOT NULL,
  "supersedes_id" uuid,
  "is_current" boolean NOT NULL DEFAULT true,
  CONSTRAINT "verified_learning_time_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "verified_learning_time_supersedes_id_key" UNIQUE ("supersedes_id"),
  CONSTRAINT "verified_learning_time_enrollment_id_source_key_id_key" UNIQUE ("enrollment_id", "source_key", "id"),
  CONSTRAINT "verified_learning_time_minutes_positive" CHECK ((decision = 'verified' AND minutes > 0) OR (decision = 'voided' AND minutes = 0)),
  CONSTRAINT "verified_learning_time_evidence_required" CHECK (num_nonnulls(attendance_id,evidence_id) >= 1),
  CONSTRAINT "verified_learning_time_no_self" CHECK (supersedes_id IS NULL OR supersedes_id <> id),
  CONSTRAINT "verified_learning_time_same_predecessor" FOREIGN KEY ("enrollment_id", "source_key", "supersedes_id") REFERENCES "verified_learning_time" ("enrollment_id", "source_key", "id"),
  CONSTRAINT "verified_learning_time_same_enrollment" FOREIGN KEY ("class_enrollment_id", "enrollment_id") REFERENCES "class_enrollments" ("id", "enrollment_id"),
  CONSTRAINT "verified_learning_time_decision_allowed" CHECK (decision IN ('verified', 'voided')),
  CONSTRAINT "verified_learning_time_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "verified_learning_time_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "verified_learning_time_attendance_id_fkey" FOREIGN KEY ("attendance_id") REFERENCES "session_attendance" ("id"),
  CONSTRAINT "verified_learning_time_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "verified_learning_time_verified_by_fkey" FOREIGN KEY ("verified_by") REFERENCES "persons" ("id"),
  CONSTRAINT "verified_learning_time_supersedes_id_fkey" FOREIGN KEY ("supersedes_id") REFERENCES "verified_learning_time" ("id")
);
COMMENT ON TABLE "verified_learning_time" IS 'Authorized contact-time determination pinned to evidence, independent of telemetry';

CREATE TABLE "class_outcome_evidence" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "outcome_id" uuid NOT NULL,
  "evaluation_revision_id" uuid,
  "attendance_id" uuid,
  "competency_determination_id" uuid,
  "activity_completion_id" uuid,
  "verified_learning_time_id" uuid,
  "correction_request_id" uuid,
  CONSTRAINT "class_outcome_evidence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "class_outcome_evidence_outcome_id_evaluation_revision_id_key" UNIQUE ("outcome_id", "evaluation_revision_id"),
  CONSTRAINT "class_outcome_evidence_outcome_id_attendance_id_key" UNIQUE ("outcome_id", "attendance_id"),
  CONSTRAINT "class_outcome_evidence_outcome_id_competency_determi_a2ed1de708" UNIQUE ("outcome_id", "competency_determination_id"),
  CONSTRAINT "class_outcome_evidence_outcome_id_activity_completion_id_key" UNIQUE ("outcome_id", "activity_completion_id"),
  CONSTRAINT "class_outcome_evidence_outcome_id_verified_learning_time_id_key" UNIQUE ("outcome_id", "verified_learning_time_id"),
  CONSTRAINT "class_outcome_evidence_outcome_id_correction_request_id_key" UNIQUE ("outcome_id", "correction_request_id"),
  CONSTRAINT "class_outcome_evidence_exactly_one_source" CHECK (num_nonnulls(evaluation_revision_id,attendance_id,competency_determination_id,activity_completion_id,verified_learning_time_id,correction_request_id) = 1),
  CONSTRAINT "class_outcome_evidence_outcome_id_fkey" FOREIGN KEY ("outcome_id") REFERENCES "class_outcomes" ("id"),
  CONSTRAINT "class_outcome_evidence_evaluation_revision_id_fkey" FOREIGN KEY ("evaluation_revision_id") REFERENCES "evaluation_revisions" ("id"),
  CONSTRAINT "class_outcome_evidence_attendance_id_fkey" FOREIGN KEY ("attendance_id") REFERENCES "session_attendance" ("id"),
  CONSTRAINT "class_outcome_evidence_competency_determination_id_fkey" FOREIGN KEY ("competency_determination_id") REFERENCES "competency_determinations" ("id"),
  CONSTRAINT "class_outcome_evidence_activity_completion_id_fkey" FOREIGN KEY ("activity_completion_id") REFERENCES "activity_completions" ("id"),
  CONSTRAINT "class_outcome_evidence_verified_learning_time_id_fkey" FOREIGN KEY ("verified_learning_time_id") REFERENCES "verified_learning_time" ("id"),
  CONSTRAINT "class_outcome_evidence_correction_request_id_fkey" FOREIGN KEY ("correction_request_id") REFERENCES "learning_outcome_correction_requests" ("id")
);
COMMENT ON TABLE "class_outcome_evidence" IS 'Pinned evidence used for a finalized general learning outcome';

CREATE TABLE "credential_time_pins" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "issuance_id" uuid NOT NULL,
  "verified_time_id" uuid NOT NULL,
  CONSTRAINT "credential_time_pins_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "credential_time_pins_issuance_id_verified_time_id_key" UNIQUE ("issuance_id", "verified_time_id"),
  CONSTRAINT "credential_time_pins_issuance_id_fkey" FOREIGN KEY ("issuance_id") REFERENCES "credential_issuances" ("id"),
  CONSTRAINT "credential_time_pins_verified_time_id_fkey" FOREIGN KEY ("verified_time_id") REFERENCES "verified_learning_time" ("id")
);
COMMENT ON TABLE "credential_time_pins" IS 'Verified time decisions supporting an issued credential';

CREATE TABLE "waitlist_entries" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "window_id" uuid NOT NULL,
  "person_id" uuid NOT NULL,
  "state" text NOT NULL,
  "queued_at" timestamptz NOT NULL,
  CONSTRAINT "waitlist_entries_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "waitlist_entries_state_allowed" CHECK (state IN ('waiting', 'offered', 'accepted', 'expired', 'cancelled')),
  CONSTRAINT "waitlist_entries_window_id_fkey" FOREIGN KEY ("window_id") REFERENCES "registration_windows" ("id"),
  CONSTRAINT "waitlist_entries_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "waitlist_entries" IS 'Waitlist for registration availability';

CREATE TABLE "seat_reservations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "waitlist_id" uuid NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "state" text NOT NULL,
  "class_enrollment_id" uuid,
  CONSTRAINT "seat_reservations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "seat_reservations_class_enrollment_id_key" UNIQUE ("class_enrollment_id"),
  CONSTRAINT "seat_reservations_state_allowed" CHECK (state IN ('held', 'consumed', 'released', 'expired')),
  CONSTRAINT "seat_reservations_consumed_pin" CHECK ((state = 'consumed') = (class_enrollment_id IS NOT NULL)),
  CONSTRAINT "seat_reservations_waitlist_id_fkey" FOREIGN KEY ("waitlist_id") REFERENCES "waitlist_entries" ("id"),
  CONSTRAINT "seat_reservations_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id")
);
COMMENT ON TABLE "seat_reservations" IS 'Expiring seat offer';

CREATE TABLE "website_templates" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "code" text NOT NULL,
  "name" text NOT NULL,
  CONSTRAINT "website_templates_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "website_templates_code_key" UNIQUE ("code")
);
COMMENT ON TABLE "website_templates" IS 'Controlled structural template reference';

CREATE TABLE "website_template_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "template_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "contract" jsonb NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "website_template_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "website_template_versions_template_id_revision_key" UNIQUE ("template_id", "revision"),
  CONSTRAINT "website_template_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "website_template_versions_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "website_templates" ("id")
);
COMMENT ON TABLE "website_template_versions" IS 'Template contract reference only, no design work';

CREATE TABLE "websites" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "owner_id" uuid NOT NULL,
  "name" text NOT NULL,
  "status" text NOT NULL,
  CONSTRAINT "websites_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "websites_status_allowed" CHECK (status IN ('draft', 'active', 'retired')),
  CONSTRAINT "websites_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id")
);
COMMENT ON TABLE "websites" IS 'Managed public presence';

CREATE TABLE "website_bindings" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "website_id" uuid NOT NULL,
  "entity_id" uuid NOT NULL,
  CONSTRAINT "website_bindings_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "website_bindings_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites" ("id"),
  CONSTRAINT "website_bindings_entity_id_fkey" FOREIGN KEY ("entity_id") REFERENCES "entity_refs" ("id")
);
COMMENT ON TABLE "website_bindings" IS 'Represented business scopes';

CREATE TABLE "website_domains" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "website_id" uuid NOT NULL,
  "hostname" text NOT NULL,
  "state" text NOT NULL,
  "verified_at" timestamptz,
  CONSTRAINT "website_domains_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "website_domains_hostname_key" UNIQUE ("hostname"),
  CONSTRAINT "website_domains_state_allowed" CHECK (state IN ('pending', 'verified', 'active', 'disabled')),
  CONSTRAINT "website_domains_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites" ("id")
);
COMMENT ON TABLE "website_domains" IS 'Verified hostname routing';

CREATE TABLE "website_forms" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "website_id" uuid NOT NULL,
  "kind" text NOT NULL,
  "configuration" jsonb NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "website_forms_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "website_forms_kind_allowed" CHECK (kind IN ('inquiry', 'interest', 'registration', 'application', 'contact', 'other')),
  CONSTRAINT "website_forms_state_allowed" CHECK (state IN ('draft', 'active', 'closed')),
  CONSTRAINT "website_forms_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites" ("id")
);
COMMENT ON TABLE "website_forms" IS 'Public form definition';

CREATE TABLE "website_form_versions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "form_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "configuration" jsonb NOT NULL,
  "consent_text" text,
  "state" text NOT NULL,
  CONSTRAINT "website_form_versions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "website_form_versions_form_id_revision_key" UNIQUE ("form_id", "revision"),
  CONSTRAINT "website_form_versions_state_allowed" CHECK (state IN ('draft', 'published', 'retired')),
  CONSTRAINT "website_form_versions_form_id_fkey" FOREIGN KEY ("form_id") REFERENCES "website_forms" ("id")
);
COMMENT ON TABLE "website_form_versions" IS 'Pinned question and consent text for public form';

CREATE TABLE "website_form_submissions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "form_id" uuid NOT NULL,
  "prospect_id" uuid,
  "consent_id" uuid,
  "response" jsonb NOT NULL,
  "submitted_at" timestamptz NOT NULL,
  "form_version_id" uuid NOT NULL,
  CONSTRAINT "website_form_submissions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "website_form_submissions_form_id_fkey" FOREIGN KEY ("form_id") REFERENCES "website_forms" ("id"),
  CONSTRAINT "website_form_submissions_prospect_id_fkey" FOREIGN KEY ("prospect_id") REFERENCES "prospects" ("id"),
  CONSTRAINT "website_form_submissions_consent_id_fkey" FOREIGN KEY ("consent_id") REFERENCES "consents" ("id"),
  CONSTRAINT "website_form_submissions_form_version_id_fkey" FOREIGN KEY ("form_version_id") REFERENCES "website_form_versions" ("id")
);
COMMENT ON TABLE "website_form_submissions" IS 'Captured form and consent';

CREATE TABLE "website_go_links" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "website_id" uuid NOT NULL,
  "code" text NOT NULL,
  "destination" text NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "website_go_links_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "website_go_links_code_key" UNIQUE ("code"),
  CONSTRAINT "website_go_links_state_allowed" CHECK (state IN ('active', 'disabled', 'expired')),
  CONSTRAINT "website_go_links_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites" ("id")
);
COMMENT ON TABLE "website_go_links" IS 'Stable short link';

CREATE TABLE "website_revisions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "website_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "template_version_id" uuid NOT NULL,
  "brand_version_id" uuid NOT NULL,
  "content" jsonb NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "website_revisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "website_revisions_website_id_revision_key" UNIQUE ("website_id", "revision"),
  CONSTRAINT "website_revisions_website_id_id_key" UNIQUE ("website_id", "id"),
  CONSTRAINT "website_revisions_state_allowed" CHECK (state IN ('draft', 'approved', 'published', 'retired')),
  CONSTRAINT "website_revisions_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites" ("id"),
  CONSTRAINT "website_revisions_template_version_id_fkey" FOREIGN KEY ("template_version_id") REFERENCES "website_template_versions" ("id"),
  CONSTRAINT "website_revisions_brand_version_id_fkey" FOREIGN KEY ("brand_version_id") REFERENCES "brand_versions" ("id")
);
COMMENT ON TABLE "website_revisions" IS 'Structured content, navigation, routes and pinned visual definitions';

CREATE TABLE "publication_review_decisions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "website_revision_id" uuid,
  "marketing_release_id" uuid,
  "reviewer_id" uuid NOT NULL,
  "decision" text NOT NULL,
  "claim_key" text NOT NULL,
  "evidence_id" uuid,
  "decided_at" timestamptz NOT NULL,
  "course_version_id" uuid,
  "track_version_id" uuid,
  "offering_version_id" uuid,
  "supplement_revision_id" uuid,
  "manifest_id" uuid,
  "item_version_id" uuid,
  "assessment_version_id" uuid,
  CONSTRAINT "publication_review_decisions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "publication_review_decisions_decision_allowed" CHECK (decision IN ('approved', 'rejected', 'withdrawn')),
  CONSTRAINT "publication_review_decisions_exactly_one_target" CHECK (num_nonnulls(website_revision_id,marketing_release_id,course_version_id,track_version_id,offering_version_id,supplement_revision_id,manifest_id,item_version_id,assessment_version_id) = 1),
  CONSTRAINT "publication_review_decisions_website_revision_id_fkey" FOREIGN KEY ("website_revision_id") REFERENCES "website_revisions" ("id"),
  CONSTRAINT "publication_review_decisions_marketing_release_id_fkey" FOREIGN KEY ("marketing_release_id") REFERENCES "marketing_package_releases" ("id"),
  CONSTRAINT "publication_review_decisions_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "persons" ("id"),
  CONSTRAINT "publication_review_decisions_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "publication_review_decisions_course_version_id_fkey" FOREIGN KEY ("course_version_id") REFERENCES "course_versions" ("id"),
  CONSTRAINT "publication_review_decisions_track_version_id_fkey" FOREIGN KEY ("track_version_id") REFERENCES "instructional_track_versions" ("id"),
  CONSTRAINT "publication_review_decisions_offering_version_id_fkey" FOREIGN KEY ("offering_version_id") REFERENCES "offering_versions" ("id"),
  CONSTRAINT "publication_review_decisions_supplement_revision_id_fkey" FOREIGN KEY ("supplement_revision_id") REFERENCES "curriculum_supplement_revisions" ("id"),
  CONSTRAINT "publication_review_decisions_manifest_id_fkey" FOREIGN KEY ("manifest_id") REFERENCES "content_manifests" ("id"),
  CONSTRAINT "publication_review_decisions_item_version_id_fkey" FOREIGN KEY ("item_version_id") REFERENCES "item_versions" ("id"),
  CONSTRAINT "publication_review_decisions_assessment_version_id_fkey" FOREIGN KEY ("assessment_version_id") REFERENCES "assessment_versions" ("id")
);
COMMENT ON TABLE "publication_review_decisions" IS 'Independent review of public website or marketing claims';

CREATE TABLE "website_preview_grants" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "website_revision_id" uuid NOT NULL,
  "grantee_id" uuid,
  "token_digest" text,
  "expires_at" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  CONSTRAINT "website_preview_grants_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "website_preview_grants_website_revision_id_fkey" FOREIGN KEY ("website_revision_id") REFERENCES "website_revisions" ("id"),
  CONSTRAINT "website_preview_grants_grantee_id_fkey" FOREIGN KEY ("grantee_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "website_preview_grants" IS 'Revocable scoped reviewer access';

CREATE TABLE "website_publications" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "website_revision_id" uuid NOT NULL,
  "published_by" uuid NOT NULL,
  "published_at" timestamptz NOT NULL,
  "withdrawn_at" timestamptz,
  "website_id" uuid NOT NULL,
  CONSTRAINT "website_publications_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "website_publications_revision_same_website" FOREIGN KEY ("website_id", "website_revision_id") REFERENCES "website_revisions" ("website_id", "id"),
  CONSTRAINT "website_publications_withdrawal_order" CHECK (withdrawn_at IS NULL OR withdrawn_at >= published_at),
  CONSTRAINT "website_publications_website_revision_id_fkey" FOREIGN KEY ("website_revision_id") REFERENCES "website_revisions" ("id"),
  CONSTRAINT "website_publications_published_by_fkey" FOREIGN KEY ("published_by") REFERENCES "persons" ("id"),
  CONSTRAINT "website_publications_website_id_fkey" FOREIGN KEY ("website_id") REFERENCES "websites" ("id")
);
COMMENT ON TABLE "website_publications" IS 'Published release and withdrawal history';

CREATE TABLE "website_revision_assets" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "website_revision_id" uuid NOT NULL,
  "asset_id" uuid NOT NULL,
  "purpose" text NOT NULL,
  CONSTRAINT "website_revision_assets_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "website_revision_assets_website_revision_id_fkey" FOREIGN KEY ("website_revision_id") REFERENCES "website_revisions" ("id"),
  CONSTRAINT "website_revision_assets_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets" ("id")
);
COMMENT ON TABLE "website_revision_assets" IS 'Approved media placement';

CREATE TABLE "work_tasks" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "scope_id" uuid NOT NULL,
  "launch_id" uuid,
  "assignee_id" uuid,
  "title" text NOT NULL,
  "state" text NOT NULL,
  "due_at" timestamptz,
  CONSTRAINT "work_tasks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "work_tasks_state_allowed" CHECK (state IN ('pending', 'in_progress', 'blocked', 'completed', 'cancelled')),
  CONSTRAINT "work_tasks_scope_id_fkey" FOREIGN KEY ("scope_id") REFERENCES "entity_refs" ("id"),
  CONSTRAINT "work_tasks_launch_id_fkey" FOREIGN KEY ("launch_id") REFERENCES "launch_workflows" ("id"),
  CONSTRAINT "work_tasks_assignee_id_fkey" FOREIGN KEY ("assignee_id") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "work_tasks" IS 'Shared administrative work item';

CREATE TABLE "assurance_case_tasks" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "case_id" uuid NOT NULL,
  "task_id" uuid NOT NULL,
  CONSTRAINT "assurance_case_tasks_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "assurance_case_tasks_case_id_task_id_key" UNIQUE ("case_id", "task_id"),
  CONSTRAINT "assurance_case_tasks_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "assurance_cases" ("id"),
  CONSTRAINT "assurance_case_tasks_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "work_tasks" ("id")
);
COMMENT ON TABLE "assurance_case_tasks" IS 'Shared remediation task linked to assurance finding';

CREATE TABLE "feedback_items" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "scope_id" uuid NOT NULL,
  "author_id" uuid,
  "survey_response_id" uuid,
  "task_id" uuid,
  "category" text NOT NULL,
  "body" text NOT NULL,
  "state" text NOT NULL,
  CONSTRAINT "feedback_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "feedback_items_state_allowed" CHECK (state IN ('open', 'in_review', 'resolved', 'closed')),
  CONSTRAINT "feedback_items_scope_id_fkey" FOREIGN KEY ("scope_id") REFERENCES "entity_refs" ("id"),
  CONSTRAINT "feedback_items_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "persons" ("id"),
  CONSTRAINT "feedback_items_survey_response_id_fkey" FOREIGN KEY ("survey_response_id") REFERENCES "survey_responses" ("id"),
  CONSTRAINT "feedback_items_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "work_tasks" ("id")
);
COMMENT ON TABLE "feedback_items" IS 'Scoped operational feedback and follow-up';

CREATE TABLE "qualification_decision_conditions" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "decision_id" uuid NOT NULL,
  "requirement_id" uuid NOT NULL,
  "task_id" uuid,
  "due_at" timestamptz,
  "state" text NOT NULL,
  CONSTRAINT "qualification_decision_conditions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "qualification_decision_conditions_state_allowed" CHECK (state IN ('open', 'satisfied', 'waived', 'expired')),
  CONSTRAINT "qualification_decision_conditions_decision_id_fkey" FOREIGN KEY ("decision_id") REFERENCES "qualification_decisions" ("id"),
  CONSTRAINT "qualification_decision_conditions_requirement_id_fkey" FOREIGN KEY ("requirement_id") REFERENCES "qualification_requirements" ("id"),
  CONSTRAINT "qualification_decision_conditions_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "work_tasks" ("id")
);
COMMENT ON TABLE "qualification_decision_conditions" IS 'Tracked conditional approval requirement or remediation';

CREATE TABLE "qualification_resource_needs" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "application_id" uuid NOT NULL,
  "requirement_id" uuid NOT NULL,
  "resource_code" text NOT NULL,
  "unit_code" text NOT NULL,
  "required_quantity" numeric(18,6) NOT NULL,
  "available_quantity" numeric(18,6) NOT NULL,
  "estimated_unit_cost" numeric(18,6),
  "currency" text,
  "evidence_id" uuid,
  "recorded_by" uuid NOT NULL,
  "task_id" uuid,
  CONSTRAINT "qualification_resource_needs_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "qualification_resource_needs_application_id_requirem_f83a30edfa" UNIQUE ("application_id", "requirement_id", "resource_code"),
  CONSTRAINT "qualification_resource_needs_quantities" CHECK (required_quantity > 0 AND available_quantity >= 0),
  CONSTRAINT "qualification_resource_needs_cost" CHECK ((estimated_unit_cost IS NULL AND currency IS NULL) OR (estimated_unit_cost >= 0 AND estimated_unit_cost IS NOT NULL AND currency IS NOT NULL)),
  CONSTRAINT "qualification_resource_needs_application_id_fkey" FOREIGN KEY ("application_id") REFERENCES "qualification_applications" ("id"),
  CONSTRAINT "qualification_resource_needs_requirement_id_fkey" FOREIGN KEY ("requirement_id") REFERENCES "qualification_requirements" ("id"),
  CONSTRAINT "qualification_resource_needs_currency_fkey" FOREIGN KEY ("currency") REFERENCES "currencies" ("code"),
  CONSTRAINT "qualification_resource_needs_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "qualification_resource_needs_recorded_by_fkey" FOREIGN KEY ("recorded_by") REFERENCES "persons" ("id"),
  CONSTRAINT "qualification_resource_needs_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "work_tasks" ("id")
);
COMMENT ON TABLE "qualification_resource_needs" IS 'Quantified requirement shortfall within a qualification application';

CREATE TABLE "qualification_resource_fulfillments" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "need_id" uuid NOT NULL,
  "quantity" numeric(18,6) NOT NULL,
  "evidence_id" uuid NOT NULL,
  "verified_by" uuid NOT NULL,
  "verified_at" timestamptz NOT NULL,
  "funding_allocation_id" uuid,
  "voided_at" timestamptz,
  "voided_by" uuid,
  "void_reason" text,
  CONSTRAINT "qualification_resource_fulfillments_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "qualification_resource_fulfillments_need_id_evidence_id_key" UNIQUE ("need_id", "evidence_id"),
  CONSTRAINT "qualification_resource_fulfillments_quantity" CHECK (quantity > 0),
  CONSTRAINT "qualification_resource_fulfillments_void" CHECK ((voided_at IS NULL AND voided_by IS NULL AND void_reason IS NULL) OR (voided_at IS NOT NULL AND voided_by IS NOT NULL AND void_reason IS NOT NULL)),
  CONSTRAINT "qualification_resource_fulfillments_need_id_fkey" FOREIGN KEY ("need_id") REFERENCES "qualification_resource_needs" ("id"),
  CONSTRAINT "qualification_resource_fulfillments_evidence_id_fkey" FOREIGN KEY ("evidence_id") REFERENCES "document_versions" ("id"),
  CONSTRAINT "qualification_resource_fulfillments_verified_by_fkey" FOREIGN KEY ("verified_by") REFERENCES "persons" ("id"),
  CONSTRAINT "qualification_resource_fulfillments_funding_allocation_id_fkey" FOREIGN KEY ("funding_allocation_id") REFERENCES "funding_allocations" ("id"),
  CONSTRAINT "qualification_resource_fulfillments_voided_by_fkey" FOREIGN KEY ("voided_by") REFERENCES "persons" ("id")
);
COMMENT ON TABLE "qualification_resource_fulfillments" IS 'Verified delivery of resource toward a qualification shortfall';

CREATE TABLE "technology_readiness_evaluations" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "person_id" uuid NOT NULL,
  "enrollment_id" uuid,
  "evaluated_by" uuid,
  "result" text NOT NULL,
  "findings" jsonb NOT NULL,
  "evaluated_at" timestamptz NOT NULL,
  "task_id" uuid,
  CONSTRAINT "technology_readiness_evaluations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "technology_readiness_evaluations_result_allowed" CHECK (result IN ('ready', 'needs_support', 'not_ready')),
  CONSTRAINT "technology_readiness_evaluations_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "technology_readiness_evaluations_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "technology_readiness_evaluations_evaluated_by_fkey" FOREIGN KEY ("evaluated_by") REFERENCES "persons" ("id"),
  CONSTRAINT "technology_readiness_evaluations_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "work_tasks" ("id")
);
COMMENT ON TABLE "technology_readiness_evaluations" IS 'Participant device, access and connectivity readiness';

CREATE TABLE "work_task_dependencies" (
  "id" uuid NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "task_id" uuid NOT NULL,
  "prerequisite_id" uuid NOT NULL,
  CONSTRAINT "work_task_dependencies_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "work_task_dependencies_task_id_prerequisite_id_key" UNIQUE ("task_id", "prerequisite_id"),
  CONSTRAINT "work_task_dependencies_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "work_tasks" ("id"),
  CONSTRAINT "work_task_dependencies_prerequisite_id_fkey" FOREIGN KEY ("prerequisite_id") REFERENCES "work_tasks" ("id")
);
COMMENT ON TABLE "work_task_dependencies" IS 'Work dependency';

CREATE UNIQUE INDEX "account_person_grants_one_self" ON "account_person_grants" ("account_id") WHERE (grant_kind = 'self' AND revoked_at IS NULL);
CREATE UNIQUE INDEX "funding_budget_versions_one_approved" ON "funding_budget_versions" ("award_id") WHERE (state = 'approved');
CREATE UNIQUE INDEX "graduation_decisions_one_root" ON "graduation_decisions" ("student_record_id", "requirement_id") WHERE (supersedes_id IS NULL);
CREATE UNIQUE INDEX "graduation_decisions_one_current" ON "graduation_decisions" ("student_record_id", "requirement_id") WHERE (is_current);
CREATE UNIQUE INDEX "learner_competency_decisions_one_root" ON "learner_competency_decisions" ("person_id", "competency_version_id", "issuer_id") WHERE (supersedes_id IS NULL);
CREATE UNIQUE INDEX "learner_competency_decisions_one_current" ON "learner_competency_decisions" ("person_id", "competency_version_id", "issuer_id") WHERE (is_current);
CREATE UNIQUE INDEX "auth_challenges_one_live" ON "auth_challenges" ("account_id", "purpose") WHERE (consumed_at IS NULL AND revoked_at IS NULL);
CREATE UNIQUE INDEX "applications_one_open" ON "applications" ("deployment_id", "person_id") WHERE (state IN ('draft','submitted','under_review'));
CREATE UNIQUE INDEX "class_grade_checkpoints_one_final" ON "class_grade_checkpoints" ("class_id") WHERE (kind = 'final');
CREATE UNIQUE INDEX "class_grade_checkpoints_interim_period_once" ON "class_grade_checkpoints" ("class_id", "grading_period_id") WHERE (kind = 'interim' AND grading_period_id IS NOT NULL);
CREATE UNIQUE INDEX "enrollments_one_live" ON "enrollments" ("person_id", "deployment_id") WHERE (state IN ('pending','active'));
CREATE UNIQUE INDEX "class_enrollments_one_live" ON "class_enrollments" ("class_id", "enrollment_id") WHERE (state IN ('pending','active'));
CREATE UNIQUE INDEX "class_outcomes_grade_root" ON "class_outcomes" ("class_enrollment_id", "grade_checkpoint_id") WHERE (kind = 'grade' AND supersedes_id IS NULL);
CREATE UNIQUE INDEX "class_outcomes_grade_head" ON "class_outcomes" ("class_enrollment_id", "grade_checkpoint_id") WHERE (kind = 'grade' AND is_current);
CREATE UNIQUE INDEX "class_outcomes_other_root" ON "class_outcomes" ("class_enrollment_id", "kind") WHERE (kind <> 'grade' AND supersedes_id IS NULL);
CREATE UNIQUE INDEX "class_outcomes_other_head" ON "class_outcomes" ("class_enrollment_id", "kind") WHERE (kind <> 'grade' AND is_current);
CREATE UNIQUE INDEX "class_repeat_authorizations_one_open" ON "class_repeat_authorizations" ("prior_enrollment_id") WHERE (consumed_by_enrollment_id IS NULL AND revoked_at IS NULL);
CREATE UNIQUE INDEX "competency_determinations_one_root" ON "competency_determinations" ("class_enrollment_id", "competency_version_id") WHERE (supersedes_id IS NULL);
CREATE UNIQUE INDEX "competency_determinations_one_current" ON "competency_determinations" ("class_enrollment_id", "competency_version_id") WHERE (is_current);
CREATE UNIQUE INDEX "course_attempts_one_active" ON "course_attempts" ("class_enrollment_id", "course_adoption_id") WHERE (state = 'started');
CREATE UNIQUE INDEX "daily_attendance_one_root" ON "daily_attendance" ("enrollment_id", "attendance_date") WHERE (supersedes_id IS NULL);
CREATE UNIQUE INDEX "daily_attendance_one_current" ON "daily_attendance" ("enrollment_id", "attendance_date") WHERE (is_current);
CREATE UNIQUE INDEX "learning_correction_one_open" ON "learning_outcome_correction_requests" ("expected_outcome_id") WHERE (state IN ('submitted', 'approved'));
CREATE UNIQUE INDEX "official_academic_grades_one_root" ON "official_academic_grades" ("student_record_id", "class_enrollment_id", "grade_checkpoint_id") WHERE (supersedes_id IS NULL);
CREATE UNIQUE INDEX "official_academic_grades_one_current" ON "official_academic_grades" ("student_record_id", "class_enrollment_id", "grade_checkpoint_id") WHERE (is_current);
CREATE UNIQUE INDEX "invoice_lines_one_open_obligation" ON "invoice_lines" ("obligation_id") WHERE (obligation_id IS NOT NULL AND invoice_state <> 'void');
CREATE UNIQUE INDEX "financial_receipts_payment_once" ON "financial_receipts" ("payment_id") WHERE (payment_id IS NOT NULL);
CREATE UNIQUE INDEX "financial_receipts_refund_once" ON "financial_receipts" ("refund_id") WHERE (refund_id IS NOT NULL);
CREATE UNIQUE INDEX "funding_eligibility_evaluations_root" ON "funding_eligibility_evaluations" ("application_id", "requirement_id") WHERE (supersedes_id IS NULL);
CREATE UNIQUE INDEX "funding_eligibility_evaluations_head" ON "funding_eligibility_evaluations" ("application_id", "requirement_id") WHERE (is_current);
CREATE UNIQUE INDEX "calendar_events_one_generated_occurrence" ON "calendar_events" ("template_period_id", "occurrence_local_date") WHERE (template_period_id IS NOT NULL);
CREATE UNIQUE INDEX "session_attendance_one_root" ON "session_attendance" ("participant_id") WHERE (supersedes_id IS NULL);
CREATE UNIQUE INDEX "session_attendance_one_current" ON "session_attendance" ("participant_id") WHERE (is_current);
CREATE UNIQUE INDEX "entity_refs_organization_id_unique" ON "entity_refs" ("organization_id") WHERE (organization_id IS NOT NULL);
CREATE UNIQUE INDEX "entity_refs_site_id_unique" ON "entity_refs" ("site_id") WHERE (site_id IS NOT NULL);
CREATE UNIQUE INDEX "entity_refs_operation_id_unique" ON "entity_refs" ("operation_id") WHERE (operation_id IS NOT NULL);
CREATE UNIQUE INDEX "entity_refs_network_id_unique" ON "entity_refs" ("network_id") WHERE (network_id IS NOT NULL);
CREATE UNIQUE INDEX "entity_refs_program_id_unique" ON "entity_refs" ("program_id") WHERE (program_id IS NOT NULL);
CREATE UNIQUE INDEX "entity_refs_offering_id_unique" ON "entity_refs" ("offering_id") WHERE (offering_id IS NOT NULL);
CREATE UNIQUE INDEX "entity_refs_deployment_id_unique" ON "entity_refs" ("deployment_id") WHERE (deployment_id IS NOT NULL);
CREATE UNIQUE INDEX "entity_refs_class_id_unique" ON "entity_refs" ("class_id") WHERE (class_id IS NOT NULL);
CREATE UNIQUE INDEX "entity_refs_initiative_id_unique" ON "entity_refs" ("initiative_id") WHERE (initiative_id IS NOT NULL);
CREATE UNIQUE INDEX "consents_one_root" ON "consents" ("subject_id", "consent_scope_id") WHERE (supersedes_id IS NULL);
CREATE UNIQUE INDEX "consents_one_current" ON "consents" ("subject_id", "consent_scope_id") WHERE (is_current);
CREATE UNIQUE INDEX "relationships_live_key" ON "relationships" ("source_id", "target_id", "type_id") WHERE (state IN ('proposed','accepted'));
CREATE UNIQUE INDEX "auth_session_contexts_one_open" ON "auth_session_contexts" ("session_id") WHERE (ended_at IS NULL);
CREATE UNIQUE INDEX "learner_study_sessions_one_active_client" ON "learner_study_sessions" ("class_enrollment_id", "client_instance_id") WHERE (state = 'active');
CREATE UNIQUE INDEX "learner_activity_events_client_event_once" ON "learner_activity_events" ("study_session_id", "client_event_key") WHERE (study_session_id IS NOT NULL AND client_event_key IS NOT NULL);
CREATE UNIQUE INDEX "staffing_eligibility_decisions_root" ON "staffing_eligibility_decisions" ("staff_assignment_id", "requirement_version_id") WHERE (supersedes_id IS NULL);
CREATE UNIQUE INDEX "staffing_eligibility_decisions_head" ON "staffing_eligibility_decisions" ("staff_assignment_id", "requirement_version_id") WHERE (is_current);
CREATE UNIQUE INDEX "supervision_blocks_rule_event_once" ON "supervision_blocks" ("coverage_rule_id", "event_id") WHERE (coverage_rule_id IS NOT NULL);
CREATE UNIQUE INDEX "physical_presence_open_block_learner" ON "physical_presence" ("block_id", "enrollment_id") WHERE (departed_at IS NULL);
CREATE UNIQUE INDEX "physical_presence_one_open_person" ON "physical_presence" ("person_id") WHERE (departed_at IS NULL);
CREATE UNIQUE INDEX "pickup_events_one_release" ON "pickup_events" ("presence_id") WHERE (decision = 'released');
CREATE UNIQUE INDEX "supervision_staff_one_open_primary" ON "supervision_staff" ("block_id") WHERE (role = 'primary' AND released_at IS NULL);
CREATE UNIQUE INDEX "supervision_staff_one_open_backup" ON "supervision_staff" ("block_id") WHERE (role = 'backup' AND released_at IS NULL);
CREATE UNIQUE INDEX "fundable_costs_service_once" ON "fundable_costs" ("service_engagement_id") WHERE (service_engagement_id IS NOT NULL);
CREATE UNIQUE INDEX "fundable_costs_milestone_once" ON "fundable_costs" ("milestone_id") WHERE (milestone_id IS NOT NULL);
CREATE UNIQUE INDEX "funding_cost_reservations_one_approval" ON "funding_cost_reservations" ("claim_line_id") WHERE (kind = 'approve' AND claim_line_id IS NOT NULL);
CREATE UNIQUE INDEX "qualification_decisions_one_root" ON "qualification_decisions" ("application_id") WHERE (supersedes_id IS NULL);
CREATE UNIQUE INDEX "qualification_decisions_one_current" ON "qualification_decisions" ("application_id") WHERE (is_current);
CREATE UNIQUE INDEX "assessment_attempts_one_started" ON "assessment_attempts" ("administration_id", "class_enrollment_id") WHERE (state = 'started');
CREATE UNIQUE INDEX "official_assessment_adoptions_root" ON "official_assessment_adoptions" ("student_record_id", "assessment_attempt_id") WHERE (supersedes_id IS NULL);
CREATE UNIQUE INDEX "official_assessment_adoptions_head" ON "official_assessment_adoptions" ("student_record_id", "assessment_attempt_id") WHERE (is_current);
CREATE UNIQUE INDEX "verified_learning_time_one_root" ON "verified_learning_time" ("enrollment_id", "source_key") WHERE (supersedes_id IS NULL);
CREATE UNIQUE INDEX "verified_learning_time_one_current" ON "verified_learning_time" ("enrollment_id", "source_key") WHERE (is_current);
CREATE UNIQUE INDEX "verified_learning_time_attendance_once" ON "verified_learning_time" ("attendance_id") WHERE (is_current AND decision = 'verified' AND attendance_id IS NOT NULL);
CREATE UNIQUE INDEX "waitlist_entries_one_live" ON "waitlist_entries" ("window_id", "person_id") WHERE (state IN ('waiting','offered'));
CREATE UNIQUE INDEX "seat_reservations_one_held" ON "seat_reservations" ("waitlist_id") WHERE (state = 'held');
CREATE UNIQUE INDEX "website_publications_one_active" ON "website_publications" ("website_id") WHERE (withdrawn_at IS NULL);

CREATE INDEX "ix_auth_identities_account_id" ON "auth_identities" ("account_id");
CREATE INDEX "ix_funding_cost_groups_code" ON "funding_cost_groups" ("code");
CREATE INDEX "ix_funding_cost_groups_name" ON "funding_cost_groups" ("name");
CREATE INDEX "ix_geographic_relationships_source_id" ON "geographic_relationships" ("source_id");
CREATE INDEX "ix_geographic_relationships_target_id" ON "geographic_relationships" ("target_id");
CREATE INDEX "ix_metric_versions_metric_id" ON "metric_versions" ("metric_id");
CREATE INDEX "ix_academic_frameworks_owner_id" ON "academic_frameworks" ("owner_id");
CREATE INDEX "ix_academic_framework_versions_framework_id" ON "academic_framework_versions" ("framework_id");
CREATE INDEX "ix_academic_gpa_policies_institution_id" ON "academic_gpa_policies" ("institution_id");
CREATE INDEX "ix_assessments_owner_id" ON "assessments" ("owner_id");
CREATE INDEX "ix_assessment_versions_assessment_id" ON "assessment_versions" ("assessment_id");
CREATE INDEX "ix_assessment_form_groups_assessment_version_id" ON "assessment_form_groups" ("assessment_version_id");
CREATE INDEX "ix_assets_owner_id" ON "assets" ("owner_id");
CREATE INDEX "ix_brands_owner_id" ON "brands" ("owner_id");
CREATE INDEX "ix_brand_versions_brand_id" ON "brand_versions" ("brand_id");
CREATE INDEX "ix_brand_versions_parent_version_id" ON "brand_versions" ("parent_version_id");
CREATE INDEX "ix_brand_assets_brand_version_id" ON "brand_assets" ("brand_version_id");
CREATE INDEX "ix_brand_assets_asset_id" ON "brand_assets" ("asset_id");
CREATE INDEX "ix_campaign_lists_owner_id" ON "campaign_lists" ("owner_id");
CREATE INDEX "ix_competencies_owner_id" ON "competencies" ("owner_id");
CREATE INDEX "ix_competency_versions_competency_id" ON "competency_versions" ("competency_id");
CREATE INDEX "ix_competency_prerequisites_competency_version_id" ON "competency_prerequisites" ("competency_version_id");
CREATE INDEX "ix_competency_prerequisites_required_version_id" ON "competency_prerequisites" ("required_version_id");
CREATE INDEX "ix_completion_policy_versions_owner_id" ON "completion_policy_versions" ("owner_id");
CREATE INDEX "ix_contact_suppressions_organization_id" ON "contact_suppressions" ("organization_id");
CREATE INDEX "ix_courses_publisher_id" ON "courses" ("publisher_id");
CREATE INDEX "ix_course_versions_course_id" ON "course_versions" ("course_id");
CREATE INDEX "ix_academic_course_specifications_course_version_id" ON "academic_course_specifications" ("course_version_id");
CREATE INDEX "ix_academic_course_specifications_institution_id" ON "academic_course_specifications" ("institution_id");
CREATE INDEX "ix_academic_course_specifications_framework_version_id" ON "academic_course_specifications" ("framework_version_id");
CREATE INDEX "ix_content_licenses_course_version_id" ON "content_licenses" ("course_version_id");
CREATE INDEX "ix_content_licenses_licensee_id" ON "content_licenses" ("licensee_id");
CREATE INDEX "ix_course_units_course_version_id" ON "course_units" ("course_version_id");
CREATE INDEX "ix_credential_definitions_issuer_id" ON "credential_definitions" ("issuer_id");
CREATE INDEX "ix_credential_versions_definition_id" ON "credential_versions" ("definition_id");
CREATE INDEX "ix_curriculum_imports_owner_id" ON "curriculum_imports" ("owner_id");
CREATE INDEX "ix_curriculum_imports_source_asset_id" ON "curriculum_imports" ("source_asset_id");
CREATE INDEX "ix_curriculum_packs_owner_id" ON "curriculum_packs" ("owner_id");
CREATE INDEX "ix_deployment_blueprints_owner_id" ON "deployment_blueprints" ("owner_id");
CREATE INDEX "ix_deployment_blueprint_versions_blueprint_id" ON "deployment_blueprint_versions" ("blueprint_id");
CREATE INDEX "ix_documents_owner_id" ON "documents" ("owner_id");
CREATE INDEX "ix_document_versions_document_id" ON "document_versions" ("document_id");
CREATE INDEX "ix_document_versions_asset_id" ON "document_versions" ("asset_id");
CREATE INDEX "ix_commercial_contracts_owner_id" ON "commercial_contracts" ("owner_id");
CREATE INDEX "ix_commercial_contracts_evidence_id" ON "commercial_contracts" ("evidence_id");
CREATE INDEX "ix_commercial_contract_parties_contract_id" ON "commercial_contract_parties" ("contract_id");
CREATE INDEX "ix_commercial_contract_parties_organization_id" ON "commercial_contract_parties" ("organization_id");
CREATE INDEX "ix_equipment_assets_owner_id" ON "equipment_assets" ("owner_id");
CREATE INDEX "ix_framework_competencies_framework_version_id" ON "framework_competencies" ("framework_version_id");
CREATE INDEX "ix_framework_competencies_competency_version_id" ON "framework_competencies" ("competency_version_id");
CREATE INDEX "ix_funding_programs_sponsor_id" ON "funding_programs" ("sponsor_id");
CREATE INDEX "ix_funding_program_versions_program_id" ON "funding_program_versions" ("program_id");
CREATE INDEX "ix_funding_program_versions_source_id" ON "funding_program_versions" ("source_id");
CREATE INDEX "ix_funding_opportunities_program_id" ON "funding_opportunities" ("program_id");
CREATE INDEX "ix_funding_opportunities_funder_id" ON "funding_opportunities" ("funder_id");
CREATE INDEX "ix_funding_opportunities_source_id" ON "funding_opportunities" ("source_id");
CREATE INDEX "ix_geographic_area_versions_area_id" ON "geographic_area_versions" ("area_id");
CREATE INDEX "ix_geographic_area_versions_boundary_asset_id" ON "geographic_area_versions" ("boundary_asset_id");
CREATE INDEX "ix_geographic_profiles_area_id" ON "geographic_profiles" ("area_id");
CREATE INDEX "ix_geographic_profiles_source_id" ON "geographic_profiles" ("source_id");
CREATE INDEX "ix_grading_policies_owner_id" ON "grading_policies" ("owner_id");
CREATE INDEX "ix_grading_scales_owner_id" ON "grading_scales" ("owner_id");
CREATE INDEX "ix_grading_scale_versions_scale_id" ON "grading_scale_versions" ("scale_id");
CREATE INDEX "ix_grading_policy_versions_policy_id" ON "grading_policy_versions" ("policy_id");
CREATE INDEX "ix_grading_policy_versions_scale_version_id" ON "grading_policy_versions" ("scale_version_id");
CREATE INDEX "ix_initiatives_owner_id" ON "initiatives" ("owner_id");
CREATE INDEX "ix_funding_applications_opportunity_id" ON "funding_applications" ("opportunity_id");
CREATE INDEX "ix_funding_applications_applicant_id" ON "funding_applications" ("applicant_id");
CREATE INDEX "ix_funding_applications_initiative_id" ON "funding_applications" ("initiative_id");
CREATE INDEX "ix_funding_awards_program_id" ON "funding_awards" ("program_id");
CREATE INDEX "ix_funding_awards_recipient_id" ON "funding_awards" ("recipient_id");
CREATE INDEX "ix_item_banks_owner_id" ON "item_banks" ("owner_id");
CREATE INDEX "ix_assessment_items_bank_id" ON "assessment_items" ("bank_id");
CREATE INDEX "ix_item_versions_item_id" ON "item_versions" ("item_id");
CREATE INDEX "ix_assessment_version_items_assessment_version_id" ON "assessment_version_items" ("assessment_version_id");
CREATE INDEX "ix_assessment_version_items_item_version_id" ON "assessment_version_items" ("item_version_id");
CREATE INDEX "ix_item_secure_keys_item_version_id" ON "item_secure_keys" ("item_version_id");
CREATE INDEX "ix_lessons_unit_id" ON "lessons" ("unit_id");
CREATE INDEX "ix_activities_lesson_id" ON "activities" ("lesson_id");
CREATE INDEX "ix_activity_assets_activity_id" ON "activity_assets" ("activity_id");
CREATE INDEX "ix_activity_assets_asset_id" ON "activity_assets" ("asset_id");
CREATE INDEX "ix_activity_competencies_activity_id" ON "activity_competencies" ("activity_id");
CREATE INDEX "ix_activity_competencies_competency_version_id" ON "activity_competencies" ("competency_version_id");
CREATE INDEX "ix_curriculum_external_refs_import_id" ON "curriculum_external_refs" ("import_id");
CREATE INDEX "ix_curriculum_external_refs_course_version_id" ON "curriculum_external_refs" ("course_version_id");
CREATE INDEX "ix_curriculum_external_refs_lesson_id" ON "curriculum_external_refs" ("lesson_id");
CREATE INDEX "ix_curriculum_external_refs_activity_id" ON "curriculum_external_refs" ("activity_id");
CREATE INDEX "ix_networks_owner_id" ON "networks" ("owner_id");
CREATE INDEX "ix_operations_operator_id" ON "operations" ("operator_id");
CREATE INDEX "ix_academic_years_operation_id" ON "academic_years" ("operation_id");
CREATE INDEX "ix_academic_terms_year_id" ON "academic_terms" ("year_id");
CREATE INDEX "ix_calendars_operation_id" ON "calendars" ("operation_id");
CREATE INDEX "ix_grading_periods_term_id" ON "grading_periods" ("term_id");
CREATE INDEX "ix_graduation_requirements_operation_id" ON "graduation_requirements" ("operation_id");
CREATE INDEX "ix_operation_authorities_operation_id" ON "operation_authorities" ("operation_id");
CREATE INDEX "ix_operation_authorities_organization_id" ON "operation_authorities" ("organization_id");
CREATE INDEX "ix_operation_capabilities_operation_id" ON "operation_capabilities" ("operation_id");
CREATE INDEX "ix_operation_capabilities_capability_id" ON "operation_capabilities" ("capability_id");
CREATE INDEX "ix_academic_student_records_person_id" ON "academic_student_records" ("person_id");
CREATE INDEX "ix_academic_student_records_institution_id" ON "academic_student_records" ("institution_id");
CREATE INDEX "ix_academic_recognition_decisions_student_record_id" ON "academic_recognition_decisions" ("student_record_id");
CREATE INDEX "ix_academic_recognition_decisions_course_version_id" ON "academic_recognition_decisions" ("course_version_id");
CREATE INDEX "ix_academic_recognition_decisions_evidence_id" ON "academic_recognition_decisions" ("evidence_id");
CREATE INDEX "ix_academic_recognition_decisions_decided_by" ON "academic_recognition_decisions" ("decided_by");
CREATE INDEX "ix_academic_record_issuances_student_record_id" ON "academic_record_issuances" ("student_record_id");
CREATE INDEX "ix_academic_record_issuances_issuer_id" ON "academic_record_issuances" ("issuer_id");
CREATE INDEX "ix_academic_record_issuances_supersedes_id" ON "academic_record_issuances" ("supersedes_id");
CREATE INDEX "ix_accommodations_person_id" ON "accommodations" ("person_id");
CREATE INDEX "ix_accommodations_operation_id" ON "accommodations" ("operation_id");
CREATE INDEX "ix_account_person_grants_account_id" ON "account_person_grants" ("account_id");
CREATE INDEX "ix_account_person_grants_person_id" ON "account_person_grants" ("person_id");
CREATE INDEX "ix_asset_rights_grants_asset_id" ON "asset_rights_grants" ("asset_id");
CREATE INDEX "ix_asset_rights_grants_grantee_id" ON "asset_rights_grants" ("grantee_id");
CREATE INDEX "ix_asset_rights_grants_evidence_id" ON "asset_rights_grants" ("evidence_id");
CREATE INDEX "ix_availability_windows_person_id" ON "availability_windows" ("person_id");
CREATE INDEX "ix_communication_preferences_person_id" ON "communication_preferences" ("person_id");
CREATE INDEX "ix_conference_series_operation_id" ON "conference_series" ("operation_id");
CREATE INDEX "ix_conference_series_organizer_id" ON "conference_series" ("organizer_id");
CREATE INDEX "ix_course_adoptions_operation_id" ON "course_adoptions" ("operation_id");
CREATE INDEX "ix_course_adoptions_course_version_id" ON "course_adoptions" ("course_version_id");
CREATE INDEX "ix_course_adoptions_license_id" ON "course_adoptions" ("license_id");
CREATE INDEX "ix_course_adoptions_approved_by" ON "course_adoptions" ("approved_by");
CREATE INDEX "ix_credential_issuances_credential_version_id" ON "credential_issuances" ("credential_version_id");
CREATE INDEX "ix_credential_issuances_person_id" ON "credential_issuances" ("person_id");
CREATE INDEX "ix_credential_issuances_issued_by" ON "credential_issuances" ("issued_by");
CREATE INDEX "ix_credential_artifacts_issuance_id" ON "credential_artifacts" ("issuance_id");
CREATE INDEX "ix_curriculum_pack_versions_pack_id" ON "curriculum_pack_versions" ("pack_id");
CREATE INDEX "ix_curriculum_pack_versions_approved_by" ON "curriculum_pack_versions" ("approved_by");
CREATE INDEX "ix_curriculum_pack_adoptions_pack_version_id" ON "curriculum_pack_adoptions" ("pack_version_id");
CREATE INDEX "ix_curriculum_pack_adoptions_operation_id" ON "curriculum_pack_adoptions" ("operation_id");
CREATE INDEX "ix_curriculum_pack_adoptions_academic_year_id" ON "curriculum_pack_adoptions" ("academic_year_id");
CREATE INDEX "ix_curriculum_pack_adoptions_approved_by" ON "curriculum_pack_adoptions" ("approved_by");
CREATE INDEX "ix_curriculum_pack_courses_pack_version_id" ON "curriculum_pack_courses" ("pack_version_id");
CREATE INDEX "ix_curriculum_pack_courses_course_version_id" ON "curriculum_pack_courses" ("course_version_id");
CREATE INDEX "ix_custody_holds_dependent_id" ON "custody_holds" ("dependent_id");
CREATE INDEX "ix_custody_holds_recorded_by" ON "custody_holds" ("recorded_by");
CREATE INDEX "ix_equipment_events_equipment_id" ON "equipment_events" ("equipment_id");
CREATE INDEX "ix_equipment_events_actor_id" ON "equipment_events" ("actor_id");
CREATE INDEX "ix_funding_budget_versions_award_id" ON "funding_budget_versions" ("award_id");
CREATE INDEX "ix_funding_budget_versions_approved_by" ON "funding_budget_versions" ("approved_by");
CREATE INDEX "ix_funding_budget_lines_budget_version_id" ON "funding_budget_lines" ("budget_version_id");
CREATE INDEX "ix_funding_spending_limits_budget_version_id" ON "funding_spending_limits" ("budget_version_id");
CREATE INDEX "ix_funding_spending_limits_source_id" ON "funding_spending_limits" ("source_id");
CREATE INDEX "ix_graduation_decisions_student_record_id" ON "graduation_decisions" ("student_record_id");
CREATE INDEX "ix_graduation_decisions_requirement_id" ON "graduation_decisions" ("requirement_id");
CREATE INDEX "ix_graduation_decisions_actor_id" ON "graduation_decisions" ("actor_id");
CREATE INDEX "ix_guardian_authorities_guardian_id" ON "guardian_authorities" ("guardian_id");
CREATE INDEX "ix_guardian_authorities_dependent_id" ON "guardian_authorities" ("dependent_id");
CREATE INDEX "ix_guardian_authorities_verified_by" ON "guardian_authorities" ("verified_by");
CREATE INDEX "ix_health_profiles_person_id" ON "health_profiles" ("person_id");
CREATE INDEX "ix_health_visits_person_id" ON "health_visits" ("person_id");
CREATE INDEX "ix_health_visits_operation_id" ON "health_visits" ("operation_id");
CREATE INDEX "ix_health_visits_actor_id" ON "health_visits" ("actor_id");
CREATE INDEX "ix_household_memberships_household_id" ON "household_memberships" ("household_id");
CREATE INDEX "ix_household_memberships_person_id" ON "household_memberships" ("person_id");
CREATE INDEX "ix_incidents_operation_id" ON "incidents" ("operation_id");
CREATE INDEX "ix_incidents_person_id" ON "incidents" ("person_id");
CREATE INDEX "ix_incidents_reporter_id" ON "incidents" ("reporter_id");
CREATE INDEX "ix_instructional_capacity_offers_person_id" ON "instructional_capacity_offers" ("person_id");
CREATE INDEX "ix_instructional_capacity_offers_availability_id" ON "instructional_capacity_offers" ("availability_id");
CREATE INDEX "ix_instructional_capacity_offers_capability_id" ON "instructional_capacity_offers" ("capability_id");
CREATE INDEX "ix_instructional_capacity_offers_operation_id" ON "instructional_capacity_offers" ("operation_id");
CREATE INDEX "ix_instructional_presentations_lesson_id" ON "instructional_presentations" ("lesson_id");
CREATE INDEX "ix_instructional_presentations_presenter_id" ON "instructional_presentations" ("presenter_id");
CREATE INDEX "ix_instructional_presentations_asset_id" ON "instructional_presentations" ("asset_id");
CREATE INDEX "ix_instructional_track_policies_course_adoption_id" ON "instructional_track_policies" ("course_adoption_id");
CREATE INDEX "ix_instructional_tracks_course_id" ON "instructional_tracks" ("course_id");
CREATE INDEX "ix_instructional_tracks_presenter_id" ON "instructional_tracks" ("presenter_id");
CREATE INDEX "ix_instructional_tracks_producer_id" ON "instructional_tracks" ("producer_id");
CREATE INDEX "ix_instructional_track_versions_track_id" ON "instructional_track_versions" ("track_id");
CREATE INDEX "ix_instructional_track_versions_course_version_id" ON "instructional_track_versions" ("course_version_id");
CREATE INDEX "ix_instructional_track_versions_approved_by" ON "instructional_track_versions" ("approved_by");
CREATE INDEX "ix_instructional_track_presentations_track_version_id" ON "instructional_track_presentations" ("track_version_id");
CREATE INDEX "ix_instructional_track_presentations_presentation_id" ON "instructional_track_presentations" ("presentation_id");
CREATE INDEX "ix_instructional_track_presentations_lesson_id" ON "instructional_track_presentations" ("lesson_id");
CREATE INDEX "ix_invoices_issuer_id" ON "invoices" ("issuer_id");
CREATE INDEX "ix_invoices_payer_id" ON "invoices" ("payer_id");
CREATE INDEX "ix_invoices_payer_person_id" ON "invoices" ("payer_person_id");
CREATE INDEX "ix_jurisdiction_profiles_jurisdiction_id" ON "jurisdiction_profiles" ("jurisdiction_id");
CREATE INDEX "ix_jurisdiction_profiles_evidence_id" ON "jurisdiction_profiles" ("evidence_id");
CREATE INDEX "ix_jurisdiction_profiles_reviewer_id" ON "jurisdiction_profiles" ("reviewer_id");
CREATE INDEX "ix_learner_competency_decisions_person_id" ON "learner_competency_decisions" ("person_id");
CREATE INDEX "ix_learner_competency_decisions_competency_version_id" ON "learner_competency_decisions" ("competency_version_id");
CREATE INDEX "ix_learner_competency_decisions_issuer_id" ON "learner_competency_decisions" ("issuer_id");
CREATE INDEX "ix_learner_competency_decisions_actor_id" ON "learner_competency_decisions" ("actor_id");
CREATE INDEX "ix_learner_competency_decisions_supersedes_id" ON "learner_competency_decisions" ("supersedes_id");
CREATE INDEX "ix_notifications_person_id" ON "notifications" ("person_id");
CREATE INDEX "ix_notification_deliveries_notification_id" ON "notification_deliveries" ("notification_id");
CREATE INDEX "ix_payments_invoice_id" ON "payments" ("invoice_id");
CREATE INDEX "ix_person_contacts_person_id" ON "person_contacts" ("person_id");
CREATE INDEX "ix_auth_challenges_account_id" ON "auth_challenges" ("account_id");
CREATE INDEX "ix_auth_challenges_contact_id" ON "auth_challenges" ("contact_id");
CREATE INDEX "ix_person_operation_profiles_person_id" ON "person_operation_profiles" ("person_id");
CREATE INDEX "ix_person_operation_profiles_operation_id" ON "person_operation_profiles" ("operation_id");
CREATE INDEX "ix_person_operation_profiles_display_name" ON "person_operation_profiles" ("display_name");
CREATE INDEX "ix_person_operation_profiles_birth_date" ON "person_operation_profiles" ("birth_date");
CREATE INDEX "ix_person_operation_profiles_local_identifier" ON "person_operation_profiles" ("local_identifier");
CREATE INDEX "ix_person_relationships_person_id" ON "person_relationships" ("person_id");
CREATE INDEX "ix_person_relationships_related_person_id" ON "person_relationships" ("related_person_id");
CREATE INDEX "ix_pickup_authorizations_dependent_id" ON "pickup_authorizations" ("dependent_id");
CREATE INDEX "ix_pickup_authorizations_collector_id" ON "pickup_authorizations" ("collector_id");
CREATE INDEX "ix_pickup_authorizations_guardian_authority_id" ON "pickup_authorizations" ("guardian_authority_id");
CREATE INDEX "ix_presentation_approvals_adoption_id" ON "presentation_approvals" ("adoption_id");
CREATE INDEX "ix_presentation_approvals_presentation_id" ON "presentation_approvals" ("presentation_id");
CREATE INDEX "ix_presentation_approvals_approved_by" ON "presentation_approvals" ("approved_by");
CREATE INDEX "ix_professional_qualifications_person_id" ON "professional_qualifications" ("person_id");
CREATE INDEX "ix_professional_service_offerings_provider_id" ON "professional_service_offerings" ("provider_id");
CREATE INDEX "ix_professional_service_offerings_owner_id" ON "professional_service_offerings" ("owner_id");
CREATE INDEX "ix_professional_service_offerings_capability_id" ON "professional_service_offerings" ("capability_id");
CREATE INDEX "ix_professional_compensation_terms_service_id" ON "professional_compensation_terms" ("service_id");
CREATE INDEX "ix_professional_compensation_terms_payer_id" ON "professional_compensation_terms" ("payer_id");
CREATE INDEX "ix_programs_publisher_id" ON "programs" ("publisher_id");
CREATE INDEX "ix_offerings_program_id" ON "offerings" ("program_id");
CREATE INDEX "ix_program_versions_program_id" ON "program_versions" ("program_id");
CREATE INDEX "ix_offering_versions_offering_id" ON "offering_versions" ("offering_id");
CREATE INDEX "ix_offering_versions_program_version_id" ON "offering_versions" ("program_version_id");
CREATE INDEX "ix_blueprint_offerings_blueprint_version_id" ON "blueprint_offerings" ("blueprint_version_id");
CREATE INDEX "ix_blueprint_offerings_offering_version_id" ON "blueprint_offerings" ("offering_version_id");
CREATE INDEX "ix_deployments_operation_id" ON "deployments" ("operation_id");
CREATE INDEX "ix_deployments_offering_version_id" ON "deployments" ("offering_version_id");
CREATE INDEX "ix_applications_deployment_id" ON "applications" ("deployment_id");
CREATE INDEX "ix_applications_person_id" ON "applications" ("person_id");
CREATE INDEX "ix_admission_decisions_application_id" ON "admission_decisions" ("application_id");
CREATE INDEX "ix_admission_decisions_actor_id" ON "admission_decisions" ("actor_id");
CREATE INDEX "ix_admission_offers_decision_id" ON "admission_offers" ("decision_id");
CREATE INDEX "ix_classes_deployment_id" ON "classes" ("deployment_id");
CREATE INDEX "ix_assessment_administrations_assessment_version_id" ON "assessment_administrations" ("assessment_version_id");
CREATE INDEX "ix_assessment_administrations_class_id" ON "assessment_administrations" ("class_id");
CREATE INDEX "ix_assignments_class_id" ON "assignments" ("class_id");
CREATE INDEX "ix_assignment_revisions_assignment_id" ON "assignment_revisions" ("assignment_id");
CREATE INDEX "ix_class_completion_policies_class_id" ON "class_completion_policies" ("class_id");
CREATE INDEX "ix_class_completion_policies_policy_version_id" ON "class_completion_policies" ("policy_version_id");
CREATE INDEX "ix_class_curriculum_adoptions_class_id" ON "class_curriculum_adoptions" ("class_id");
CREATE INDEX "ix_class_curriculum_adoptions_adoption_id" ON "class_curriculum_adoptions" ("adoption_id");
CREATE INDEX "ix_class_grade_checkpoints_class_id" ON "class_grade_checkpoints" ("class_id");
CREATE INDEX "ix_class_grading_policies_class_id" ON "class_grading_policies" ("class_id");
CREATE INDEX "ix_class_grading_policies_policy_version_id" ON "class_grading_policies" ("policy_version_id");
CREATE INDEX "ix_class_staff_assignments_class_id" ON "class_staff_assignments" ("class_id");
CREATE INDEX "ix_class_staff_assignments_person_id" ON "class_staff_assignments" ("person_id");
CREATE INDEX "ix_cohorts_deployment_id" ON "cohorts" ("deployment_id");
CREATE INDEX "ix_cohort_classes_class_id" ON "cohort_classes" ("class_id");
CREATE INDEX "ix_contractual_milestones_contract_id" ON "contractual_milestones" ("contract_id");
CREATE INDEX "ix_contractual_milestones_deployment_id" ON "contractual_milestones" ("deployment_id");
CREATE INDEX "ix_contractual_milestones_responsible_party_id" ON "contractual_milestones" ("responsible_party_id");
CREATE INDEX "ix_contractual_milestones_currency" ON "contractual_milestones" ("currency");
CREATE INDEX "ix_contractual_milestones_evidence_id" ON "contractual_milestones" ("evidence_id");
CREATE INDEX "ix_curriculum_supplements_class_id" ON "curriculum_supplements" ("class_id");
CREATE INDEX "ix_curriculum_supplements_operation_id" ON "curriculum_supplements" ("operation_id");
CREATE INDEX "ix_curriculum_supplements_course_version_id" ON "curriculum_supplements" ("course_version_id");
CREATE INDEX "ix_curriculum_supplements_lesson_id" ON "curriculum_supplements" ("lesson_id");
CREATE INDEX "ix_curriculum_supplements_author_id" ON "curriculum_supplements" ("author_id");
CREATE INDEX "ix_curriculum_supplement_revisions_supplement_id" ON "curriculum_supplement_revisions" ("supplement_id");
CREATE INDEX "ix_curriculum_supplement_revisions_approved_by" ON "curriculum_supplement_revisions" ("approved_by");
CREATE INDEX "ix_content_manifests_course_version_id" ON "content_manifests" ("course_version_id");
CREATE INDEX "ix_content_manifests_track_version_id" ON "content_manifests" ("track_version_id");
CREATE INDEX "ix_content_manifests_offering_version_id" ON "content_manifests" ("offering_version_id");
CREATE INDEX "ix_content_manifests_approved_by" ON "content_manifests" ("approved_by");
CREATE INDEX "ix_content_manifest_items_manifest_id" ON "content_manifest_items" ("manifest_id");
CREATE INDEX "ix_content_manifest_items_asset_id" ON "content_manifest_items" ("asset_id");
CREATE INDEX "ix_content_manifest_items_rights_grant_id" ON "content_manifest_items" ("rights_grant_id");
CREATE INDEX "ix_content_withdrawals_manifest_id" ON "content_withdrawals" ("manifest_id");
CREATE INDEX "ix_content_withdrawals_item_id" ON "content_withdrawals" ("item_id");
CREATE INDEX "ix_content_withdrawals_actor_id" ON "content_withdrawals" ("actor_id");
CREATE INDEX "ix_curriculum_supplement_tasks_supplement_revision_id" ON "curriculum_supplement_tasks" ("supplement_revision_id");
CREATE INDEX "ix_distribution_agreements_offering_version_id" ON "distribution_agreements" ("offering_version_id");
CREATE INDEX "ix_distribution_agreements_distributor_id" ON "distribution_agreements" ("distributor_id");
CREATE INDEX "ix_enrollments_person_id" ON "enrollments" ("person_id");
CREATE INDEX "ix_enrollments_deployment_id" ON "enrollments" ("deployment_id");
CREATE INDEX "ix_enrollments_admission_offer_id" ON "enrollments" ("admission_offer_id");
CREATE INDEX "ix_enrollments_previous_enrollment_id" ON "enrollments" ("previous_enrollment_id");
CREATE INDEX "ix_academic_placements_student_record_id" ON "academic_placements" ("student_record_id");
CREATE INDEX "ix_academic_placements_enrollment_id" ON "academic_placements" ("enrollment_id");
CREATE INDEX "ix_academic_placements_year_id" ON "academic_placements" ("year_id");
CREATE INDEX "ix_academic_progression_decisions_student_record_id" ON "academic_progression_decisions" ("student_record_id");
CREATE INDEX "ix_academic_progression_decisions_placement_id" ON "academic_progression_decisions" ("placement_id");
CREATE INDEX "ix_academic_progression_decisions_decided_by" ON "academic_progression_decisions" ("decided_by");
CREATE INDEX "ix_academic_progression_decisions_evidence_id" ON "academic_progression_decisions" ("evidence_id");
CREATE INDEX "ix_class_enrollments_class_id" ON "class_enrollments" ("class_id");
CREATE INDEX "ix_class_enrollments_enrollment_id" ON "class_enrollments" ("enrollment_id");
CREATE INDEX "ix_class_enrollments_previous_id" ON "class_enrollments" ("previous_id");
CREATE INDEX "ix_activity_completions_class_enrollment_id" ON "activity_completions" ("class_enrollment_id");
CREATE INDEX "ix_activity_completions_activity_id" ON "activity_completions" ("activity_id");
CREATE INDEX "ix_assessment_access_grants_administration_id" ON "assessment_access_grants" ("administration_id");
CREATE INDEX "ix_assessment_access_grants_class_enrollment_id" ON "assessment_access_grants" ("class_enrollment_id");
CREATE INDEX "ix_assessment_access_grants_class_id" ON "assessment_access_grants" ("class_id");
CREATE INDEX "ix_assessment_access_grants_granted_by" ON "assessment_access_grants" ("granted_by");
CREATE INDEX "ix_assessment_access_grants_evidence_id" ON "assessment_access_grants" ("evidence_id");
CREATE INDEX "ix_assessment_accommodation_decisions_administration_id" ON "assessment_accommodation_decisions" ("administration_id");
CREATE INDEX "ix_assessment_accommodation_decisions_class_enrollment_id" ON "assessment_accommodation_decisions" ("class_enrollment_id");
CREATE INDEX "ix_assessment_accommodation_decisions_accommodation_id" ON "assessment_accommodation_decisions" ("accommodation_id");
CREATE INDEX "ix_assessment_accommodation_decisions_approved_by" ON "assessment_accommodation_decisions" ("approved_by");
CREATE INDEX "ix_assignment_recipients_assignment_revision_id" ON "assignment_recipients" ("assignment_revision_id");
CREATE INDEX "ix_assignment_recipients_class_enrollment_id" ON "assignment_recipients" ("class_enrollment_id");
CREATE INDEX "ix_class_outcomes_class_enrollment_id" ON "class_outcomes" ("class_enrollment_id");
CREATE INDEX "ix_class_outcomes_policy_version_id" ON "class_outcomes" ("policy_version_id");
CREATE INDEX "ix_class_outcomes_actor_id" ON "class_outcomes" ("actor_id");
CREATE INDEX "ix_class_outcomes_supersedes_id" ON "class_outcomes" ("supersedes_id");
CREATE INDEX "ix_class_repeat_authorizations_prior_enrollment_id" ON "class_repeat_authorizations" ("prior_enrollment_id");
CREATE INDEX "ix_class_repeat_authorizations_prior_outcome_id" ON "class_repeat_authorizations" ("prior_outcome_id");
CREATE INDEX "ix_class_repeat_authorizations_approved_by" ON "class_repeat_authorizations" ("approved_by");
CREATE INDEX "ix_class_repeat_authorizations_evidence_id" ON "class_repeat_authorizations" ("evidence_id");
CREATE INDEX "ix_class_repeat_authorizations_consumed_by_enrollment_id" ON "class_repeat_authorizations" ("consumed_by_enrollment_id");
CREATE INDEX "ix_cohort_members_cohort_id" ON "cohort_members" ("cohort_id");
CREATE INDEX "ix_cohort_members_enrollment_id" ON "cohort_members" ("enrollment_id");
CREATE INDEX "ix_competency_determinations_class_enrollment_id" ON "competency_determinations" ("class_enrollment_id");
CREATE INDEX "ix_competency_determinations_competency_version_id" ON "competency_determinations" ("competency_version_id");
CREATE INDEX "ix_competency_determinations_actor_id" ON "competency_determinations" ("actor_id");
CREATE INDEX "ix_competency_determinations_supersedes_id" ON "competency_determinations" ("supersedes_id");
CREATE INDEX "ix_course_attempts_class_enrollment_id" ON "course_attempts" ("class_enrollment_id");
CREATE INDEX "ix_course_attempts_class_id" ON "course_attempts" ("class_id");
CREATE INDEX "ix_course_attempts_class_curriculum_adoption_id" ON "course_attempts" ("class_curriculum_adoption_id");
CREATE INDEX "ix_course_attempts_course_adoption_id" ON "course_attempts" ("course_adoption_id");
CREATE INDEX "ix_credential_outcome_evidence_issuance_id" ON "credential_outcome_evidence" ("issuance_id");
CREATE INDEX "ix_credential_outcome_evidence_outcome_id" ON "credential_outcome_evidence" ("outcome_id");
CREATE INDEX "ix_daily_attendance_enrollment_id" ON "daily_attendance" ("enrollment_id");
CREATE INDEX "ix_daily_attendance_recorded_by" ON "daily_attendance" ("recorded_by");
CREATE INDEX "ix_daily_attendance_supersedes_id" ON "daily_attendance" ("supersedes_id");
CREATE INDEX "ix_attendance_excuses_attendance_id" ON "attendance_excuses" ("attendance_id");
CREATE INDEX "ix_attendance_excuses_actor_id" ON "attendance_excuses" ("actor_id");
CREATE INDEX "ix_entitlements_offering_version_id" ON "entitlements" ("offering_version_id");
CREATE INDEX "ix_entitlements_organization_id" ON "entitlements" ("organization_id");
CREATE INDEX "ix_entitlements_person_id" ON "entitlements" ("person_id");
CREATE INDEX "ix_financial_obligations_issuer_id" ON "financial_obligations" ("issuer_id");
CREATE INDEX "ix_financial_obligations_payer_person_id" ON "financial_obligations" ("payer_person_id");
CREATE INDEX "ix_financial_obligations_payer_organization_id" ON "financial_obligations" ("payer_organization_id");
CREATE INDEX "ix_financial_obligations_household_id" ON "financial_obligations" ("household_id");
CREATE INDEX "ix_financial_obligations_enrollment_id" ON "financial_obligations" ("enrollment_id");
CREATE INDEX "ix_financial_obligations_currency" ON "financial_obligations" ("currency");
CREATE INDEX "ix_financial_obligations_evidence_id" ON "financial_obligations" ("evidence_id");
CREATE INDEX "ix_funding_allocations_award_id" ON "funding_allocations" ("award_id");
CREATE INDEX "ix_funding_allocations_deployment_id" ON "funding_allocations" ("deployment_id");
CREATE INDEX "ix_funding_award_eligible_deployments_award_id" ON "funding_award_eligible_deployments" ("award_id");
CREATE INDEX "ix_funding_award_eligible_deployments_deployment_id" ON "funding_award_eligible_deployments" ("deployment_id");
CREATE INDEX "ix_funding_award_eligible_deployments_evidence_id" ON "funding_award_eligible_deployments" ("evidence_id");
CREATE INDEX "ix_funding_claims_allocation_id" ON "funding_claims" ("allocation_id");
CREATE INDEX "ix_funding_claim_evidence_claim_id" ON "funding_claim_evidence" ("claim_id");
CREATE INDEX "ix_funding_claim_evidence_enrollment_id" ON "funding_claim_evidence" ("enrollment_id");
CREATE INDEX "ix_funding_claim_evidence_document_version_id" ON "funding_claim_evidence" ("document_version_id");
CREATE INDEX "ix_funding_claim_evidence_outcome_id" ON "funding_claim_evidence" ("outcome_id");
CREATE INDEX "ix_funding_disbursements_award_id" ON "funding_disbursements" ("award_id");
CREATE INDEX "ix_funding_disbursements_claim_id" ON "funding_disbursements" ("claim_id");
CREATE INDEX "ix_initiative_deployments_initiative_id" ON "initiative_deployments" ("initiative_id");
CREATE INDEX "ix_initiative_deployments_deployment_id" ON "initiative_deployments" ("deployment_id");
CREATE INDEX "ix_instructional_capacity_commitments_capacity_offer_id" ON "instructional_capacity_commitments" ("capacity_offer_id");
CREATE INDEX "ix_instructional_capacity_commitments_class_id" ON "instructional_capacity_commitments" ("class_id");
CREATE INDEX "ix_learner_benefits_person_id" ON "learner_benefits" ("person_id");
CREATE INDEX "ix_learner_benefits_entitlement_id" ON "learner_benefits" ("entitlement_id");
CREATE INDEX "ix_learner_benefits_award_id" ON "learner_benefits" ("award_id");
CREATE INDEX "ix_learner_benefit_entries_benefit_id" ON "learner_benefit_entries" ("benefit_id");
CREATE INDEX "ix_learner_benefit_entries_enrollment_id" ON "learner_benefit_entries" ("enrollment_id");
CREATE INDEX "ix_learner_benefit_entries_predecessor_id" ON "learner_benefit_entries" ("predecessor_id");
CREATE INDEX "ix_learner_competency_sources_decision_id" ON "learner_competency_sources" ("decision_id");
CREATE INDEX "ix_learner_competency_sources_source_id" ON "learner_competency_sources" ("source_id");
CREATE INDEX "ix_learner_lesson_notes_class_enrollment_id" ON "learner_lesson_notes" ("class_enrollment_id");
CREATE INDEX "ix_learning_outcome_correction_requests_class_enrollment_id" ON "learning_outcome_correction_requests" ("class_enrollment_id");
CREATE INDEX "ix_learning_outcome_correction_requests_expected_outcome_id" ON "learning_outcome_correction_requests" ("expected_outcome_id");
CREATE INDEX "ix_learning_outcome_correction_requests_credential_issuance_id" ON "learning_outcome_correction_requests" ("credential_issuance_id");
CREATE INDEX "ix_learning_outcome_correction_requests_evidence_id" ON "learning_outcome_correction_requests" ("evidence_id");
CREATE INDEX "ix_learning_outcome_correction_requests_requested_by" ON "learning_outcome_correction_requests" ("requested_by");
CREATE INDEX "ix_learning_outcome_correction_requests_reviewed_by" ON "learning_outcome_correction_requests" ("reviewed_by");
CREATE INDEX "ix_learning_outcome_correction_requests_replacement_outcome_id" ON "learning_outcome_correction_requests" ("replacement_outcome_id");
CREATE INDEX "ix_learning_outcome_correction_requests_replacement__726d255286" ON "learning_outcome_correction_requests" ("replacement_credential_id");
CREATE INDEX "ix_learning_requirements_offering_version_id" ON "learning_requirements" ("offering_version_id");
CREATE INDEX "ix_learning_requirements_course_version_id" ON "learning_requirements" ("course_version_id");
CREATE INDEX "ix_learning_requirements_competency_version_id" ON "learning_requirements" ("competency_version_id");
CREATE INDEX "ix_learning_requirements_required_course_version_id" ON "learning_requirements" ("required_course_version_id");
CREATE INDEX "ix_learner_requirement_assignments_enrollment_id" ON "learner_requirement_assignments" ("enrollment_id");
CREATE INDEX "ix_learner_requirement_assignments_requirement_id" ON "learner_requirement_assignments" ("requirement_id");
CREATE INDEX "ix_learner_requirement_assignments_assigned_by" ON "learner_requirement_assignments" ("assigned_by");
CREATE INDEX "ix_learner_requirement_assignments_outcome_id" ON "learner_requirement_assignments" ("outcome_id");
CREATE INDEX "ix_offering_courses_offering_version_id" ON "offering_courses" ("offering_version_id");
CREATE INDEX "ix_offering_courses_course_version_id" ON "offering_courses" ("course_version_id");
CREATE INDEX "ix_official_academic_grades_student_record_id" ON "official_academic_grades" ("student_record_id");
CREATE INDEX "ix_official_academic_grades_outcome_id" ON "official_academic_grades" ("outcome_id");
CREATE INDEX "ix_official_academic_grades_term_id" ON "official_academic_grades" ("term_id");
CREATE INDEX "ix_official_academic_grades_issuer_id" ON "official_academic_grades" ("issuer_id");
CREATE INDEX "ix_official_academic_grades_actor_id" ON "official_academic_grades" ("actor_id");
CREATE INDEX "ix_official_academic_grades_supersedes_id" ON "official_academic_grades" ("supersedes_id");
CREATE INDEX "ix_academic_record_grade_pins_grade_id" ON "academic_record_grade_pins" ("grade_id");
CREATE INDEX "ix_credit_awards_student_record_id" ON "credit_awards" ("student_record_id");
CREATE INDEX "ix_credit_awards_grade_id" ON "credit_awards" ("grade_id");
CREATE INDEX "ix_credit_awards_issuer_id" ON "credit_awards" ("issuer_id");
CREATE INDEX "ix_academic_requirement_fulfillments_student_record_id" ON "academic_requirement_fulfillments" ("student_record_id");
CREATE INDEX "ix_academic_requirement_fulfillments_requirement_set_id" ON "academic_requirement_fulfillments" ("requirement_set_id");
CREATE INDEX "ix_academic_requirement_fulfillments_credit_award_id" ON "academic_requirement_fulfillments" ("credit_award_id");
CREATE INDEX "ix_academic_requirement_fulfillments_recognition_id" ON "academic_requirement_fulfillments" ("recognition_id");
CREATE INDEX "ix_academic_requirement_fulfillments_decided_by" ON "academic_requirement_fulfillments" ("decided_by");
CREATE INDEX "ix_prices_offering_version_id" ON "prices" ("offering_version_id");
CREATE INDEX "ix_invoice_lines_invoice_id" ON "invoice_lines" ("invoice_id");
CREATE INDEX "ix_invoice_lines_price_id" ON "invoice_lines" ("price_id");
CREATE INDEX "ix_invoice_lines_enrollment_id" ON "invoice_lines" ("enrollment_id");
CREATE INDEX "ix_professional_service_requests_operation_id" ON "professional_service_requests" ("operation_id");
CREATE INDEX "ix_professional_service_requests_learner_id" ON "professional_service_requests" ("learner_id");
CREATE INDEX "ix_professional_service_requests_capability_id" ON "professional_service_requests" ("capability_id");
CREATE INDEX "ix_prospects_owner_id" ON "prospects" ("owner_id");
CREATE INDEX "ix_prospects_person_id" ON "prospects" ("person_id");
CREATE INDEX "ix_campaign_list_members_list_id" ON "campaign_list_members" ("list_id");
CREATE INDEX "ix_campaign_list_members_prospect_id" ON "campaign_list_members" ("prospect_id");
CREATE INDEX "ix_purchase_orders_buyer_person_id" ON "purchase_orders" ("buyer_person_id");
CREATE INDEX "ix_purchase_orders_buyer_organization_id" ON "purchase_orders" ("buyer_organization_id");
CREATE INDEX "ix_purchase_orders_seller_organization_id" ON "purchase_orders" ("seller_organization_id");
CREATE INDEX "ix_purchase_orders_currency" ON "purchase_orders" ("currency");
CREATE INDEX "ix_purchase_order_lines_order_id" ON "purchase_order_lines" ("order_id");
CREATE INDEX "ix_purchase_order_lines_offering_version_id" ON "purchase_order_lines" ("offering_version_id");
CREATE INDEX "ix_purchase_order_lines_price_id" ON "purchase_order_lines" ("price_id");
CREATE INDEX "ix_purchase_order_lines_currency" ON "purchase_order_lines" ("currency");
CREATE INDEX "ix_qualification_definitions_owner_id" ON "qualification_definitions" ("owner_id");
CREATE INDEX "ix_refunds_payment_id" ON "refunds" ("payment_id");
CREATE INDEX "ix_financial_receipts_payment_id" ON "financial_receipts" ("payment_id");
CREATE INDEX "ix_financial_receipts_refund_id" ON "financial_receipts" ("refund_id");
CREATE INDEX "ix_financial_receipts_issuer_id" ON "financial_receipts" ("issuer_id");
CREATE INDEX "ix_payment_line_allocations_payment_id" ON "payment_line_allocations" ("payment_id");
CREATE INDEX "ix_payment_line_allocations_refund_id" ON "payment_line_allocations" ("refund_id");
CREATE INDEX "ix_payment_line_allocations_invoice_id" ON "payment_line_allocations" ("invoice_id");
CREATE INDEX "ix_payment_line_allocations_invoice_line_id" ON "payment_line_allocations" ("invoice_line_id");
CREATE INDEX "ix_payment_line_allocations_currency" ON "payment_line_allocations" ("currency");
CREATE INDEX "ix_payment_line_allocations_allocated_by" ON "payment_line_allocations" ("allocated_by");
CREATE INDEX "ix_payment_provider_events_payment_id" ON "payment_provider_events" ("payment_id");
CREATE INDEX "ix_payment_provider_events_refund_id" ON "payment_provider_events" ("refund_id");
CREATE INDEX "ix_registration_windows_deployment_id" ON "registration_windows" ("deployment_id");
CREATE INDEX "ix_registration_windows_class_id" ON "registration_windows" ("class_id");
CREATE INDEX "ix_requirements_owner_id" ON "requirements" ("owner_id");
CREATE INDEX "ix_requirements_jurisdiction_id" ON "requirements" ("jurisdiction_id");
CREATE INDEX "ix_requirement_versions_requirement_id" ON "requirement_versions" ("requirement_id");
CREATE INDEX "ix_funding_eligibility_requirements_opportunity_id" ON "funding_eligibility_requirements" ("opportunity_id");
CREATE INDEX "ix_funding_eligibility_requirements_requirement_version_id" ON "funding_eligibility_requirements" ("requirement_version_id");
CREATE INDEX "ix_funding_eligibility_requirements_verifying_organization_id" ON "funding_eligibility_requirements" ("verifying_organization_id");
CREATE INDEX "ix_funding_eligibility_requirements_source_id" ON "funding_eligibility_requirements" ("source_id");
CREATE INDEX "ix_funding_eligibility_evaluations_application_id" ON "funding_eligibility_evaluations" ("application_id");
CREATE INDEX "ix_funding_eligibility_evaluations_requirement_id" ON "funding_eligibility_evaluations" ("requirement_id");
CREATE INDEX "ix_funding_eligibility_evaluations_opportunity_id" ON "funding_eligibility_evaluations" ("opportunity_id");
CREATE INDEX "ix_funding_eligibility_evaluations_evaluated_by" ON "funding_eligibility_evaluations" ("evaluated_by");
CREATE INDEX "ix_funding_eligibility_evaluations_evidence_id" ON "funding_eligibility_evaluations" ("evidence_id");
CREATE INDEX "ix_funding_eligibility_evaluations_supersedes_id" ON "funding_eligibility_evaluations" ("supersedes_id");
CREATE INDEX "ix_funding_award_eligibility_pins_award_id" ON "funding_award_eligibility_pins" ("award_id");
CREATE INDEX "ix_funding_award_eligibility_pins_evaluation_id" ON "funding_award_eligibility_pins" ("evaluation_id");
CREATE INDEX "ix_graduation_requirement_lines_graduation_requirement_id" ON "graduation_requirement_lines" ("graduation_requirement_id");
CREATE INDEX "ix_graduation_requirement_lines_requirement_version_id" ON "graduation_requirement_lines" ("requirement_version_id");
CREATE INDEX "ix_graduation_requirement_lines_required" ON "graduation_requirement_lines" ("required");
CREATE INDEX "ix_health_compliance_records_person_id" ON "health_compliance_records" ("person_id");
CREATE INDEX "ix_health_compliance_records_operation_id" ON "health_compliance_records" ("operation_id");
CREATE INDEX "ix_health_compliance_records_requirement_version_id" ON "health_compliance_records" ("requirement_version_id");
CREATE INDEX "ix_health_compliance_records_evidence_id" ON "health_compliance_records" ("evidence_id");
CREATE INDEX "ix_health_compliance_records_reviewer_id" ON "health_compliance_records" ("reviewer_id");
CREATE INDEX "ix_return_to_participation_clearances_person_id" ON "return_to_participation_clearances" ("person_id");
CREATE INDEX "ix_return_to_participation_clearances_operation_id" ON "return_to_participation_clearances" ("operation_id");
CREATE INDEX "ix_return_to_participation_clearances_visit_id" ON "return_to_participation_clearances" ("visit_id");
CREATE INDEX "ix_return_to_participation_clearances_evidence_id" ON "return_to_participation_clearances" ("evidence_id");
CREATE INDEX "ix_return_to_participation_clearances_reviewer_id" ON "return_to_participation_clearances" ("reviewer_id");
CREATE INDEX "ix_role_permissions_role_id" ON "role_permissions" ("role_id");
CREATE INDEX "ix_role_permissions_permission_id" ON "role_permissions" ("permission_id");
CREATE INDEX "ix_rubrics_owner_id" ON "rubrics" ("owner_id");
CREATE INDEX "ix_rubric_versions_rubric_id" ON "rubric_versions" ("rubric_id");
CREATE INDEX "ix_gradebook_items_class_id" ON "gradebook_items" ("class_id");
CREATE INDEX "ix_gradebook_items_assignment_id" ON "gradebook_items" ("assignment_id");
CREATE INDEX "ix_gradebook_items_administration_id" ON "gradebook_items" ("administration_id");
CREATE INDEX "ix_gradebook_items_activity_id" ON "gradebook_items" ("activity_id");
CREATE INDEX "ix_gradebook_items_rubric_version_id" ON "gradebook_items" ("rubric_version_id");
CREATE INDEX "ix_evaluations_item_id" ON "evaluations" ("item_id");
CREATE INDEX "ix_evaluations_class_enrollment_id" ON "evaluations" ("class_enrollment_id");
CREATE INDEX "ix_rubric_criteria_rubric_version_id" ON "rubric_criteria" ("rubric_version_id");
CREATE INDEX "ix_safeguarding_cases_operation_id" ON "safeguarding_cases" ("operation_id");
CREATE INDEX "ix_safeguarding_cases_subject_id" ON "safeguarding_cases" ("subject_id");
CREATE INDEX "ix_safeguarding_cases_case_owner_id" ON "safeguarding_cases" ("case_owner_id");
CREATE INDEX "ix_safeguarding_case_access_case_id" ON "safeguarding_case_access" ("case_id");
CREATE INDEX "ix_safeguarding_case_access_person_id" ON "safeguarding_case_access" ("person_id");
CREATE INDEX "ix_safeguarding_case_access_granted_by" ON "safeguarding_case_access" ("granted_by");
CREATE INDEX "ix_safeguarding_events_case_id" ON "safeguarding_events" ("case_id");
CREATE INDEX "ix_safeguarding_events_actor_id" ON "safeguarding_events" ("actor_id");
CREATE INDEX "ix_safeguarding_evidence_case_id" ON "safeguarding_evidence" ("case_id");
CREATE INDEX "ix_safeguarding_evidence_document_version_id" ON "safeguarding_evidence" ("document_version_id");
CREATE INDEX "ix_safeguarding_evidence_recorded_by" ON "safeguarding_evidence" ("recorded_by");
CREATE INDEX "ix_safeguarding_external_reports_case_id" ON "safeguarding_external_reports" ("case_id");
CREATE INDEX "ix_safeguarding_external_reports_reporter_id" ON "safeguarding_external_reports" ("reporter_id");
CREATE INDEX "ix_safeguarding_external_reports_evidence_id" ON "safeguarding_external_reports" ("evidence_id");
CREATE INDEX "ix_safeguarding_reports_operation_id" ON "safeguarding_reports" ("operation_id");
CREATE INDEX "ix_safeguarding_reports_case_id" ON "safeguarding_reports" ("case_id");
CREATE INDEX "ix_safeguarding_reports_reporter_id" ON "safeguarding_reports" ("reporter_id");
CREATE INDEX "ix_safeguarding_report_identity_report_id" ON "safeguarding_report_identity" ("report_id");
CREATE INDEX "ix_safeguarding_report_identity_person_id" ON "safeguarding_report_identity" ("person_id");
CREATE INDEX "ix_schedule_templates_calendar_id" ON "schedule_templates" ("calendar_id");
CREATE INDEX "ix_schedule_template_periods_template_id" ON "schedule_template_periods" ("template_id");
CREATE INDEX "ix_calendar_events_calendar_id" ON "calendar_events" ("calendar_id");
CREATE INDEX "ix_calendar_participants_event_id" ON "calendar_participants" ("event_id");
CREATE INDEX "ix_calendar_participants_person_id" ON "calendar_participants" ("person_id");
CREATE INDEX "ix_class_sessions_class_id" ON "class_sessions" ("class_id");
CREATE INDEX "ix_class_sessions_event_id" ON "class_sessions" ("event_id");
CREATE INDEX "ix_conference_slots_series_id" ON "conference_slots" ("series_id");
CREATE INDEX "ix_conference_slots_event_id" ON "conference_slots" ("event_id");
CREATE INDEX "ix_conference_bookings_slot_id" ON "conference_bookings" ("slot_id");
CREATE INDEX "ix_conference_bookings_booker_id" ON "conference_bookings" ("booker_id");
CREATE INDEX "ix_conference_bookings_learner_id" ON "conference_bookings" ("learner_id");
CREATE INDEX "ix_conference_notes_booking_id" ON "conference_notes" ("booking_id");
CREATE INDEX "ix_conference_notes_author_id" ON "conference_notes" ("author_id");
CREATE INDEX "ix_field_trips_operation_id" ON "field_trips" ("operation_id");
CREATE INDEX "ix_field_trips_event_id" ON "field_trips" ("event_id");
CREATE INDEX "ix_interest_events_deployment_id" ON "interest_events" ("deployment_id");
CREATE INDEX "ix_interest_events_event_id" ON "interest_events" ("event_id");
CREATE INDEX "ix_interest_event_registrations_event_id" ON "interest_event_registrations" ("event_id");
CREATE INDEX "ix_interest_event_registrations_prospect_id" ON "interest_event_registrations" ("prospect_id");
CREATE INDEX "ix_participation_visits_deployment_id" ON "participation_visits" ("deployment_id");
CREATE INDEX "ix_participation_visits_session_id" ON "participation_visits" ("session_id");
CREATE INDEX "ix_participation_visits_person_id" ON "participation_visits" ("person_id");
CREATE INDEX "ix_participation_visits_recorded_by" ON "participation_visits" ("recorded_by");
CREATE INDEX "ix_scheduled_reminders_event_id" ON "scheduled_reminders" ("event_id");
CREATE INDEX "ix_scheduled_reminders_person_id" ON "scheduled_reminders" ("person_id");
CREATE INDEX "ix_sender_identities_organization_id" ON "sender_identities" ("organization_id");
CREATE INDEX "ix_campaigns_owner_id" ON "campaigns" ("owner_id");
CREATE INDEX "ix_campaigns_sender_id" ON "campaigns" ("sender_id");
CREATE INDEX "ix_campaign_recipients_campaign_id" ON "campaign_recipients" ("campaign_id");
CREATE INDEX "ix_campaign_recipients_prospect_id" ON "campaign_recipients" ("prospect_id");
CREATE INDEX "ix_campaign_deliveries_recipient_id" ON "campaign_deliveries" ("recipient_id");
CREATE INDEX "ix_session_activities_session_id" ON "session_activities" ("session_id");
CREATE INDEX "ix_session_activities_activity_id" ON "session_activities" ("activity_id");
CREATE INDEX "ix_session_delivery_runs_session_id" ON "session_delivery_runs" ("session_id");
CREATE INDEX "ix_session_delivery_runs_facilitator_id" ON "session_delivery_runs" ("facilitator_id");
CREATE INDEX "ix_session_activity_releases_run_id" ON "session_activity_releases" ("run_id");
CREATE INDEX "ix_session_activity_releases_session_activity_id" ON "session_activity_releases" ("session_activity_id");
CREATE INDEX "ix_session_activity_releases_released_by" ON "session_activity_releases" ("released_by");
CREATE INDEX "ix_session_control_events_run_id" ON "session_control_events" ("run_id");
CREATE INDEX "ix_session_control_events_actor_id" ON "session_control_events" ("actor_id");
CREATE INDEX "ix_session_control_events_asset_id" ON "session_control_events" ("asset_id");
CREATE INDEX "ix_session_participants_session_id" ON "session_participants" ("session_id");
CREATE INDEX "ix_session_participants_class_enrollment_id" ON "session_participants" ("class_enrollment_id");
CREATE INDEX "ix_session_activity_responses_release_id" ON "session_activity_responses" ("release_id");
CREATE INDEX "ix_session_activity_responses_participant_id" ON "session_activity_responses" ("participant_id");
CREATE INDEX "ix_session_activity_responses_recorded_by" ON "session_activity_responses" ("recorded_by");
CREATE INDEX "ix_session_attendance_participant_id" ON "session_attendance" ("participant_id");
CREATE INDEX "ix_session_attendance_recorded_by" ON "session_attendance" ("recorded_by");
CREATE INDEX "ix_session_attendance_supersedes_id" ON "session_attendance" ("supersedes_id");
CREATE INDEX "ix_session_presence_evidence_run_id" ON "session_presence_evidence" ("run_id");
CREATE INDEX "ix_session_presence_evidence_participant_id" ON "session_presence_evidence" ("participant_id");
CREATE INDEX "ix_session_presence_evidence_asserted_by" ON "session_presence_evidence" ("asserted_by");
CREATE INDEX "ix_session_staff_session_id" ON "session_staff" ("session_id");
CREATE INDEX "ix_session_staff_person_id" ON "session_staff" ("person_id");
CREATE INDEX "ix_deployment_sites_deployment_id" ON "deployment_sites" ("deployment_id");
CREATE INDEX "ix_deployment_sites_site_id" ON "deployment_sites" ("site_id");
CREATE INDEX "ix_entity_refs_organization_id" ON "entity_refs" ("organization_id");
CREATE INDEX "ix_entity_refs_site_id" ON "entity_refs" ("site_id");
CREATE INDEX "ix_entity_refs_operation_id" ON "entity_refs" ("operation_id");
CREATE INDEX "ix_entity_refs_network_id" ON "entity_refs" ("network_id");
CREATE INDEX "ix_entity_refs_program_id" ON "entity_refs" ("program_id");
CREATE INDEX "ix_entity_refs_offering_id" ON "entity_refs" ("offering_id");
CREATE INDEX "ix_entity_refs_deployment_id" ON "entity_refs" ("deployment_id");
CREATE INDEX "ix_entity_refs_class_id" ON "entity_refs" ("class_id");
CREATE INDEX "ix_entity_refs_initiative_id" ON "entity_refs" ("initiative_id");
CREATE INDEX "ix_communication_threads_scope_id" ON "communication_threads" ("scope_id");
CREATE INDEX "ix_communication_messages_thread_id" ON "communication_messages" ("thread_id");
CREATE INDEX "ix_communication_messages_sender_id" ON "communication_messages" ("sender_id");
CREATE INDEX "ix_communication_participants_thread_id" ON "communication_participants" ("thread_id");
CREATE INDEX "ix_communication_participants_person_id" ON "communication_participants" ("person_id");
CREATE INDEX "ix_consent_scopes_controller_id" ON "consent_scopes" ("controller_id");
CREATE INDEX "ix_consent_scopes_recipient_id" ON "consent_scopes" ("recipient_id");
CREATE INDEX "ix_consent_scopes_scope_id" ON "consent_scopes" ("scope_id");
CREATE INDEX "ix_consents_subject_id" ON "consents" ("subject_id");
CREATE INDEX "ix_consents_actor_id" ON "consents" ("actor_id");
CREATE INDEX "ix_domain_events_scope_id" ON "domain_events" ("scope_id");
CREATE INDEX "ix_equipment_assignments_equipment_id" ON "equipment_assignments" ("equipment_id");
CREATE INDEX "ix_equipment_assignments_site_id" ON "equipment_assignments" ("site_id");
CREATE INDEX "ix_equipment_assignments_person_id" ON "equipment_assignments" ("person_id");
CREATE INDEX "ix_equipment_assignments_assigned_by" ON "equipment_assignments" ("assigned_by");
CREATE INDEX "ix_field_trip_participants_trip_id" ON "field_trip_participants" ("trip_id");
CREATE INDEX "ix_field_trip_participants_enrollment_id" ON "field_trip_participants" ("enrollment_id");
CREATE INDEX "ix_field_trip_participants_consent_id" ON "field_trip_participants" ("consent_id");
CREATE INDEX "ix_field_trip_attendance_participant_id" ON "field_trip_attendance" ("participant_id");
CREATE INDEX "ix_field_trip_attendance_recorded_by" ON "field_trip_attendance" ("recorded_by");
CREATE INDEX "ix_launch_workflows_operation_id" ON "launch_workflows" ("operation_id");
CREATE INDEX "ix_launch_workflows_site_id" ON "launch_workflows" ("site_id");
CREATE INDEX "ix_launch_workflows_owner_id" ON "launch_workflows" ("owner_id");
CREATE INDEX "ix_blueprint_launches_version_id" ON "blueprint_launches" ("version_id");
CREATE INDEX "ix_blueprint_launches_launch_id" ON "blueprint_launches" ("launch_id");
CREATE INDEX "ix_blueprint_launches_applied_by" ON "blueprint_launches" ("applied_by");
CREATE INDEX "ix_marketing_packages_owner_id" ON "marketing_packages" ("owner_id");
CREATE INDEX "ix_marketing_packages_site_id" ON "marketing_packages" ("site_id");
CREATE INDEX "ix_marketing_package_releases_package_id" ON "marketing_package_releases" ("package_id");
CREATE INDEX "ix_marketing_package_releases_brand_version_id" ON "marketing_package_releases" ("brand_version_id");
CREATE INDEX "ix_marketing_package_releases_approved_by" ON "marketing_package_releases" ("approved_by");
CREATE INDEX "ix_marketing_package_artifacts_release_id" ON "marketing_package_artifacts" ("release_id");
CREATE INDEX "ix_marketing_package_artifacts_asset_id" ON "marketing_package_artifacts" ("asset_id");
CREATE INDEX "ix_media_releases_asset_id" ON "media_releases" ("asset_id");
CREATE INDEX "ix_media_releases_consent_id" ON "media_releases" ("consent_id");
CREATE INDEX "ix_medication_authorizations_person_id" ON "medication_authorizations" ("person_id");
CREATE INDEX "ix_medication_authorizations_consent_id" ON "medication_authorizations" ("consent_id");
CREATE INDEX "ix_medication_administrations_authorization_id" ON "medication_administrations" ("authorization_id");
CREATE INDEX "ix_medication_administrations_actor_id" ON "medication_administrations" ("actor_id");
CREATE INDEX "ix_metric_observations_metric_version_id" ON "metric_observations" ("metric_version_id");
CREATE INDEX "ix_metric_observations_scope_id" ON "metric_observations" ("scope_id");
CREATE INDEX "ix_metric_observations_evidence_id" ON "metric_observations" ("evidence_id");
CREATE INDEX "ix_operation_sites_operation_id" ON "operation_sites" ("operation_id");
CREATE INDEX "ix_operation_sites_site_id" ON "operation_sites" ("site_id");
CREATE INDEX "ix_qualification_site_proposals_applicant_id" ON "qualification_site_proposals" ("applicant_id");
CREATE INDEX "ix_relationships_source_id" ON "relationships" ("source_id");
CREATE INDEX "ix_relationships_target_id" ON "relationships" ("target_id");
CREATE INDEX "ix_relationships_type_id" ON "relationships" ("type_id");
CREATE INDEX "ix_relationships_proposed_by" ON "relationships" ("proposed_by");
CREATE INDEX "ix_relationships_accepted_by" ON "relationships" ("accepted_by");
CREATE INDEX "ix_attribution_rules_relationship_id" ON "attribution_rules" ("relationship_id");
CREATE INDEX "ix_authority_grants_relationship_id" ON "authority_grants" ("relationship_id");
CREATE INDEX "ix_authority_grants_grantee_id" ON "authority_grants" ("grantee_id");
CREATE INDEX "ix_authority_grants_permission_id" ON "authority_grants" ("permission_id");
CREATE INDEX "ix_authority_grants_scope_id" ON "authority_grants" ("scope_id");
CREATE INDEX "ix_outcome_attributions_rule_id" ON "outcome_attributions" ("rule_id");
CREATE INDEX "ix_outcome_attributions_relationship_id" ON "outcome_attributions" ("relationship_id");
CREATE INDEX "ix_outcome_attributions_attendance_id" ON "outcome_attributions" ("attendance_id");
CREATE INDEX "ix_outcome_attributions_outcome_id" ON "outcome_attributions" ("outcome_id");
CREATE INDEX "ix_participation_attributions_enrollment_id" ON "participation_attributions" ("enrollment_id");
CREATE INDEX "ix_participation_attributions_rule_id" ON "participation_attributions" ("rule_id");
CREATE INDEX "ix_participation_attributions_relationship_id" ON "participation_attributions" ("relationship_id");
CREATE INDEX "ix_relationship_agreements_relationship_id" ON "relationship_agreements" ("relationship_id");
CREATE INDEX "ix_relationship_agreements_accepted_by" ON "relationship_agreements" ("accepted_by");
CREATE INDEX "ix_reporting_grants_relationship_id" ON "reporting_grants" ("relationship_id");
CREATE INDEX "ix_reporting_grants_grantee_id" ON "reporting_grants" ("grantee_id");
CREATE INDEX "ix_reporting_grants_scope_id" ON "reporting_grants" ("scope_id");
CREATE INDEX "ix_report_issuances_grant_id" ON "report_issuances" ("grant_id");
CREATE INDEX "ix_report_issuances_metric_version_id" ON "report_issuances" ("metric_version_id");
CREATE INDEX "ix_funding_reporting_obligations_award_id" ON "funding_reporting_obligations" ("award_id");
CREATE INDEX "ix_funding_reporting_obligations_report_id" ON "funding_reporting_obligations" ("report_id");
CREATE INDEX "ix_report_observation_pins_observation_id" ON "report_observation_pins" ("observation_id");
CREATE INDEX "ix_reporting_grant_metrics_grant_id" ON "reporting_grant_metrics" ("grant_id");
CREATE INDEX "ix_reporting_grant_metrics_metric_id" ON "reporting_grant_metrics" ("metric_id");
CREATE INDEX "ix_requirement_evaluations_requirement_version_id" ON "requirement_evaluations" ("requirement_version_id");
CREATE INDEX "ix_requirement_evaluations_subject_id" ON "requirement_evaluations" ("subject_id");
CREATE INDEX "ix_requirement_evaluations_actor_id" ON "requirement_evaluations" ("actor_id");
CREATE INDEX "ix_assurance_cases_owner_id" ON "assurance_cases" ("owner_id");
CREATE INDEX "ix_assurance_cases_subject_id" ON "assurance_cases" ("subject_id");
CREATE INDEX "ix_assurance_cases_requirement_version_id" ON "assurance_cases" ("requirement_version_id");
CREATE INDEX "ix_assurance_cases_evaluation_id" ON "assurance_cases" ("evaluation_id");
CREATE INDEX "ix_requirement_evidence_evaluation_id" ON "requirement_evidence" ("evaluation_id");
CREATE INDEX "ix_requirement_evidence_document_version_id" ON "requirement_evidence" ("document_version_id");
CREATE INDEX "ix_requirement_exceptions_requirement_version_id" ON "requirement_exceptions" ("requirement_version_id");
CREATE INDEX "ix_requirement_exceptions_subject_id" ON "requirement_exceptions" ("subject_id");
CREATE INDEX "ix_requirement_exceptions_actor_id" ON "requirement_exceptions" ("actor_id");
CREATE INDEX "ix_requirement_exceptions_evidence_id" ON "requirement_exceptions" ("evidence_id");
CREATE INDEX "ix_revenue_share_agreements_relationship_id" ON "revenue_share_agreements" ("relationship_id");
CREATE INDEX "ix_partner_payables_agreement_id" ON "partner_payables" ("agreement_id");
CREATE INDEX "ix_partner_payables_payment_id" ON "partner_payables" ("payment_id");
CREATE INDEX "ix_partner_payables_payee_id" ON "partner_payables" ("payee_id");
CREATE INDEX "ix_role_assignments_person_id" ON "role_assignments" ("person_id");
CREATE INDEX "ix_role_assignments_role_id" ON "role_assignments" ("role_id");
CREATE INDEX "ix_role_assignments_scope_id" ON "role_assignments" ("scope_id");
CREATE INDEX "ix_assessment_scoring_assignments_administration_id" ON "assessment_scoring_assignments" ("administration_id");
CREATE INDEX "ix_assessment_scoring_assignments_scorer_id" ON "assessment_scoring_assignments" ("scorer_id");
CREATE INDEX "ix_individual_access_grants_subject_id" ON "individual_access_grants" ("subject_id");
CREATE INDEX "ix_individual_access_grants_grantee_id" ON "individual_access_grants" ("grantee_id");
CREATE INDEX "ix_individual_access_grants_scope_id" ON "individual_access_grants" ("scope_id");
CREATE INDEX "ix_individual_data_disclosures_subject_id" ON "individual_data_disclosures" ("subject_id");
CREATE INDEX "ix_individual_data_disclosures_disclosed_at" ON "individual_data_disclosures" ("disclosed_at");
CREATE INDEX "ix_site_device_policies_site_id" ON "site_device_policies" ("site_id");
CREATE INDEX "ix_site_device_policies_approved_by" ON "site_device_policies" ("approved_by");
CREATE INDEX "ix_site_device_registrations_site_id" ON "site_device_registrations" ("site_id");
CREATE INDEX "ix_site_device_registrations_equipment_id" ON "site_device_registrations" ("equipment_id");
CREATE INDEX "ix_auth_sessions_account_id" ON "auth_sessions" ("account_id");
CREATE INDEX "ix_auth_session_contexts_session_id" ON "auth_session_contexts" ("session_id");
CREATE INDEX "ix_auth_session_contexts_account_id" ON "auth_session_contexts" ("account_id");
CREATE INDEX "ix_auth_session_contexts_represented_person_id" ON "auth_session_contexts" ("represented_person_id");
CREATE INDEX "ix_auth_session_contexts_representation_grant_id" ON "auth_session_contexts" ("representation_grant_id");
CREATE INDEX "ix_audit_events_actor_id" ON "audit_events" ("actor_id");
CREATE INDEX "ix_audit_events_scope_id" ON "audit_events" ("scope_id");
CREATE INDEX "ix_learner_study_sessions_class_enrollment_id" ON "learner_study_sessions" ("class_enrollment_id");
CREATE INDEX "ix_learner_study_sessions_started_at" ON "learner_study_sessions" ("started_at");
CREATE INDEX "ix_learner_activity_events_class_enrollment_id" ON "learner_activity_events" ("class_enrollment_id");
CREATE INDEX "ix_learner_activity_events_activity_id" ON "learner_activity_events" ("activity_id");
CREATE INDEX "ix_session_device_connections_run_id" ON "session_device_connections" ("run_id");
CREATE INDEX "ix_session_device_connections_participant_id" ON "session_device_connections" ("participant_id");
CREATE INDEX "ix_site_geographic_assignments_site_id" ON "site_geographic_assignments" ("site_id");
CREATE INDEX "ix_site_geographic_assignments_area_id" ON "site_geographic_assignments" ("area_id");
CREATE INDEX "ix_site_organizations_site_id" ON "site_organizations" ("site_id");
CREATE INDEX "ix_site_organizations_organization_id" ON "site_organizations" ("organization_id");
CREATE INDEX "ix_spaces_site_id" ON "spaces" ("site_id");
CREATE INDEX "ix_resource_reservations_event_id" ON "resource_reservations" ("event_id");
CREATE INDEX "ix_resource_reservations_space_id" ON "resource_reservations" ("space_id");
CREATE INDEX "ix_staff_assignments_operation_id" ON "staff_assignments" ("operation_id");
CREATE INDEX "ix_staff_assignments_person_id" ON "staff_assignments" ("person_id");
CREATE INDEX "ix_room_coverage_rules_operation_id" ON "room_coverage_rules" ("operation_id");
CREATE INDEX "ix_room_coverage_rules_space_id" ON "room_coverage_rules" ("space_id");
CREATE INDEX "ix_room_coverage_rules_primary_staff_id" ON "room_coverage_rules" ("primary_staff_id");
CREATE INDEX "ix_room_coverage_rules_backup_staff_id" ON "room_coverage_rules" ("backup_staff_id");
CREATE INDEX "ix_staffing_eligibility_decisions_staff_assignment_id" ON "staffing_eligibility_decisions" ("staff_assignment_id");
CREATE INDEX "ix_staffing_eligibility_decisions_requirement_version_id" ON "staffing_eligibility_decisions" ("requirement_version_id");
CREATE INDEX "ix_staffing_eligibility_decisions_evaluated_by" ON "staffing_eligibility_decisions" ("evaluated_by");
CREATE INDEX "ix_staffing_eligibility_decisions_evidence_id" ON "staffing_eligibility_decisions" ("evidence_id");
CREATE INDEX "ix_staffing_eligibility_decisions_supersedes_id" ON "staffing_eligibility_decisions" ("supersedes_id");
CREATE INDEX "ix_study_groups_class_id" ON "study_groups" ("class_id");
CREATE INDEX "ix_study_group_members_group_id" ON "study_group_members" ("group_id");
CREATE INDEX "ix_study_group_members_class_enrollment_id" ON "study_group_members" ("class_enrollment_id");
CREATE INDEX "ix_study_group_posts_group_id" ON "study_group_posts" ("group_id");
CREATE INDEX "ix_study_group_posts_author_id" ON "study_group_posts" ("author_id");
CREATE INDEX "ix_study_group_sessions_group_id" ON "study_group_sessions" ("group_id");
CREATE INDEX "ix_study_group_sessions_event_id" ON "study_group_sessions" ("event_id");
CREATE INDEX "ix_study_group_attendance_session_id" ON "study_group_attendance" ("session_id");
CREATE INDEX "ix_study_group_attendance_member_id" ON "study_group_attendance" ("member_id");
CREATE INDEX "ix_study_group_attendance_recorded_by" ON "study_group_attendance" ("recorded_by");
CREATE INDEX "ix_submissions_recipient_id" ON "submissions" ("recipient_id");
CREATE INDEX "ix_submission_revisions_submission_id" ON "submission_revisions" ("submission_id");
CREATE INDEX "ix_submission_annotations_submission_revision_id" ON "submission_annotations" ("submission_revision_id");
CREATE INDEX "ix_submission_annotations_author_id" ON "submission_annotations" ("author_id");
CREATE INDEX "ix_submission_assets_revision_id" ON "submission_assets" ("revision_id");
CREATE INDEX "ix_submission_assets_asset_id" ON "submission_assets" ("asset_id");
CREATE INDEX "ix_subscriptions_payer_id" ON "subscriptions" ("payer_id");
CREATE INDEX "ix_subscriptions_payer_person_id" ON "subscriptions" ("payer_person_id");
CREATE INDEX "ix_subscriptions_price_id" ON "subscriptions" ("price_id");
CREATE INDEX "ix_purchase_fulfillments_line_id" ON "purchase_fulfillments" ("line_id");
CREATE INDEX "ix_purchase_fulfillments_entitlement_id" ON "purchase_fulfillments" ("entitlement_id");
CREATE INDEX "ix_purchase_fulfillments_content_license_id" ON "purchase_fulfillments" ("content_license_id");
CREATE INDEX "ix_purchase_fulfillments_subscription_id" ON "purchase_fulfillments" ("subscription_id");
CREATE INDEX "ix_supervision_blocks_operation_id" ON "supervision_blocks" ("operation_id");
CREATE INDEX "ix_supervision_blocks_event_id" ON "supervision_blocks" ("event_id");
CREATE INDEX "ix_supervision_blocks_space_id" ON "supervision_blocks" ("space_id");
CREATE INDEX "ix_physical_presence_block_id" ON "physical_presence" ("block_id");
CREATE INDEX "ix_physical_presence_enrollment_id" ON "physical_presence" ("enrollment_id");
CREATE INDEX "ix_physical_presence_recorded_by" ON "physical_presence" ("recorded_by");
CREATE INDEX "ix_daily_attendance_presence_pins_attendance_id" ON "daily_attendance_presence_pins" ("attendance_id");
CREATE INDEX "ix_daily_attendance_presence_pins_presence_id" ON "daily_attendance_presence_pins" ("presence_id");
CREATE INDEX "ix_daily_attendance_presence_pins_enrollment_id" ON "daily_attendance_presence_pins" ("enrollment_id");
CREATE INDEX "ix_daily_attendance_presence_pins_person_id" ON "daily_attendance_presence_pins" ("person_id");
CREATE INDEX "ix_pickup_events_presence_id" ON "pickup_events" ("presence_id");
CREATE INDEX "ix_pickup_events_collector_id" ON "pickup_events" ("collector_id");
CREATE INDEX "ix_pickup_events_authorization_id" ON "pickup_events" ("authorization_id");
CREATE INDEX "ix_pickup_events_actor_id" ON "pickup_events" ("actor_id");
CREATE INDEX "ix_supervision_staff_block_id" ON "supervision_staff" ("block_id");
CREATE INDEX "ix_supervision_staff_person_id" ON "supervision_staff" ("person_id");
CREATE INDEX "ix_professional_service_engagements_service_id" ON "professional_service_engagements" ("service_id");
CREATE INDEX "ix_professional_service_engagements_operation_id" ON "professional_service_engagements" ("operation_id");
CREATE INDEX "ix_professional_service_engagements_learner_id" ON "professional_service_engagements" ("learner_id");
CREATE INDEX "ix_professional_service_engagements_reservation_id" ON "professional_service_engagements" ("reservation_id");
CREATE INDEX "ix_professional_service_engagements_requested_by" ON "professional_service_engagements" ("requested_by");
CREATE INDEX "ix_professional_service_engagements_evidence_id" ON "professional_service_engagements" ("evidence_id");
CREATE INDEX "ix_fundable_costs_deployment_id" ON "fundable_costs" ("deployment_id");
CREATE INDEX "ix_fundable_costs_paying_organization_id" ON "fundable_costs" ("paying_organization_id");
CREATE INDEX "ix_fundable_costs_service_engagement_id" ON "fundable_costs" ("service_engagement_id");
CREATE INDEX "ix_fundable_costs_milestone_id" ON "fundable_costs" ("milestone_id");
CREATE INDEX "ix_fundable_costs_currency" ON "fundable_costs" ("currency");
CREATE INDEX "ix_fundable_costs_evidence_id" ON "fundable_costs" ("evidence_id");
CREATE INDEX "ix_fundable_costs_classified_by" ON "fundable_costs" ("classified_by");
CREATE INDEX "ix_funding_claim_lines_claim_id" ON "funding_claim_lines" ("claim_id");
CREATE INDEX "ix_funding_claim_lines_budget_line_id" ON "funding_claim_lines" ("budget_line_id");
CREATE INDEX "ix_funding_claim_lines_evidence_id" ON "funding_claim_lines" ("evidence_id");
CREATE INDEX "ix_funding_cost_reservations_award_id" ON "funding_cost_reservations" ("award_id");
CREATE INDEX "ix_funding_cost_reservations_fundable_cost_id" ON "funding_cost_reservations" ("fundable_cost_id");
CREATE INDEX "ix_funding_cost_reservations_claim_line_id" ON "funding_cost_reservations" ("claim_line_id");
CREATE INDEX "ix_funding_cost_reservations_cost_group" ON "funding_cost_reservations" ("cost_group");
CREATE INDEX "ix_funding_cost_reservations_currency" ON "funding_cost_reservations" ("currency");
CREATE INDEX "ix_funding_cost_reservations_deployment_id" ON "funding_cost_reservations" ("deployment_id");
CREATE INDEX "ix_funding_cost_reservations_budget_version_id" ON "funding_cost_reservations" ("budget_version_id");
CREATE INDEX "ix_funding_cost_reservations_kind" ON "funding_cost_reservations" ("kind");
CREATE INDEX "ix_funding_cost_reservations_amount" ON "funding_cost_reservations" ("amount");
CREATE INDEX "ix_funding_cost_reservations_predecessor_id" ON "funding_cost_reservations" ("predecessor_id");
CREATE INDEX "ix_funding_cost_reservations_request_key" ON "funding_cost_reservations" ("request_key");
CREATE INDEX "ix_funding_cost_reservations_recorded_by" ON "funding_cost_reservations" ("recorded_by");
CREATE INDEX "ix_professional_service_earnings_engagement_id" ON "professional_service_earnings" ("engagement_id");
CREATE INDEX "ix_professional_service_earnings_terms_id" ON "professional_service_earnings" ("terms_id");
CREATE INDEX "ix_professional_service_earnings_approved_by" ON "professional_service_earnings" ("approved_by");
CREATE INDEX "ix_professional_service_earnings_payable_id" ON "professional_service_earnings" ("payable_id");
CREATE INDEX "ix_supervision_duty_events_block_id" ON "supervision_duty_events" ("block_id");
CREATE INDEX "ix_supervision_duty_events_person_id" ON "supervision_duty_events" ("person_id");
CREATE INDEX "ix_supervision_duty_events_recorded_by" ON "supervision_duty_events" ("recorded_by");
CREATE INDEX "ix_supervision_duty_eligibility_pins_duty_event_id" ON "supervision_duty_eligibility_pins" ("duty_event_id");
CREATE INDEX "ix_supervision_duty_eligibility_pins_decision_id" ON "supervision_duty_eligibility_pins" ("decision_id");
CREATE INDEX "ix_supervision_duty_eligibility_pins_staff_assignment_id" ON "supervision_duty_eligibility_pins" ("staff_assignment_id");
CREATE INDEX "ix_supervision_duty_eligibility_pins_decision" ON "supervision_duty_eligibility_pins" ("decision");
CREATE INDEX "ix_support_plans_person_id" ON "support_plans" ("person_id");
CREATE INDEX "ix_support_plans_operation_id" ON "support_plans" ("operation_id");
CREATE INDEX "ix_support_plans_owner_id" ON "support_plans" ("owner_id");
CREATE INDEX "ix_support_actions_plan_id" ON "support_actions" ("plan_id");
CREATE INDEX "ix_support_actions_actor_id" ON "support_actions" ("actor_id");
CREATE INDEX "ix_support_referrals_person_id" ON "support_referrals" ("person_id");
CREATE INDEX "ix_support_referrals_operation_id" ON "support_referrals" ("operation_id");
CREATE INDEX "ix_support_referrals_plan_id" ON "support_referrals" ("plan_id");
CREATE INDEX "ix_support_referrals_referred_by" ON "support_referrals" ("referred_by");
CREATE INDEX "ix_support_referrals_assigned_to" ON "support_referrals" ("assigned_to");
CREATE INDEX "ix_survey_definitions_owner_id" ON "survey_definitions" ("owner_id");
CREATE INDEX "ix_survey_versions_survey_id" ON "survey_versions" ("survey_id");
CREATE INDEX "ix_qualification_versions_definition_id" ON "qualification_versions" ("definition_id");
CREATE INDEX "ix_qualification_versions_survey_version_id" ON "qualification_versions" ("survey_version_id");
CREATE INDEX "ix_qualification_requirements_qualification_version_id" ON "qualification_requirements" ("qualification_version_id");
CREATE INDEX "ix_qualification_requirements_requirement_version_id" ON "qualification_requirements" ("requirement_version_id");
CREATE INDEX "ix_survey_campaigns_version_id" ON "survey_campaigns" ("version_id");
CREATE INDEX "ix_survey_campaigns_scope_id" ON "survey_campaigns" ("scope_id");
CREATE INDEX "ix_survey_campaigns_owner_id" ON "survey_campaigns" ("owner_id");
CREATE INDEX "ix_survey_invitations_campaign_id" ON "survey_invitations" ("campaign_id");
CREATE INDEX "ix_survey_invitations_recipient_id" ON "survey_invitations" ("recipient_id");
CREATE INDEX "ix_survey_questions_version_id" ON "survey_questions" ("version_id");
CREATE INDEX "ix_survey_branch_rules_version_id" ON "survey_branch_rules" ("version_id");
CREATE INDEX "ix_survey_branch_rules_source_question_id" ON "survey_branch_rules" ("source_question_id");
CREATE INDEX "ix_survey_branch_rules_target_question_id" ON "survey_branch_rules" ("target_question_id");
CREATE INDEX "ix_survey_responses_campaign_id" ON "survey_responses" ("campaign_id");
CREATE INDEX "ix_survey_responses_person_id" ON "survey_responses" ("person_id");
CREATE INDEX "ix_metric_observation_sources_observation_id" ON "metric_observation_sources" ("observation_id");
CREATE INDEX "ix_metric_observation_sources_enrollment_id" ON "metric_observation_sources" ("enrollment_id");
CREATE INDEX "ix_metric_observation_sources_session_attendance_id" ON "metric_observation_sources" ("session_attendance_id");
CREATE INDEX "ix_metric_observation_sources_outcome_id" ON "metric_observation_sources" ("outcome_id");
CREATE INDEX "ix_metric_observation_sources_survey_response_id" ON "metric_observation_sources" ("survey_response_id");
CREATE INDEX "ix_metric_observation_sources_funding_disbursement_id" ON "metric_observation_sources" ("funding_disbursement_id");
CREATE INDEX "ix_metric_source_attributions_source_id" ON "metric_source_attributions" ("source_id");
CREATE INDEX "ix_qualification_applications_version_id" ON "qualification_applications" ("version_id");
CREATE INDEX "ix_qualification_applications_subject_id" ON "qualification_applications" ("subject_id");
CREATE INDEX "ix_qualification_applications_applicant_id" ON "qualification_applications" ("applicant_id");
CREATE INDEX "ix_qualification_applications_response_id" ON "qualification_applications" ("response_id");
CREATE INDEX "ix_qualification_applications_deployment_id" ON "qualification_applications" ("deployment_id");
CREATE INDEX "ix_qualification_decisions_application_id" ON "qualification_decisions" ("application_id");
CREATE INDEX "ix_qualification_decisions_reviewer_id" ON "qualification_decisions" ("reviewer_id");
CREATE INDEX "ix_qualification_decisions_supersedes_id" ON "qualification_decisions" ("supersedes_id");
CREATE INDEX "ix_operating_authorizations_operation_id" ON "operating_authorizations" ("operation_id");
CREATE INDEX "ix_operating_authorizations_issuer_id" ON "operating_authorizations" ("issuer_id");
CREATE INDEX "ix_operating_authorizations_jurisdiction_id" ON "operating_authorizations" ("jurisdiction_id");
CREATE INDEX "ix_qualification_evidence_requests_application_id" ON "qualification_evidence_requests" ("application_id");
CREATE INDEX "ix_qualification_evidence_requests_requirement_id" ON "qualification_evidence_requests" ("requirement_id");
CREATE INDEX "ix_qualification_evidence_requests_requested_by" ON "qualification_evidence_requests" ("requested_by");
CREATE INDEX "ix_qualification_fit_contexts_offering_version_id" ON "qualification_fit_contexts" ("offering_version_id");
CREATE INDEX "ix_qualification_review_evidence_request_id" ON "qualification_review_evidence" ("request_id");
CREATE INDEX "ix_qualification_review_evidence_evaluation_id" ON "qualification_review_evidence" ("evaluation_id");
CREATE INDEX "ix_qualification_review_evidence_document_version_id" ON "qualification_review_evidence" ("document_version_id");
CREATE INDEX "ix_qualification_review_evidence_submitted_by" ON "qualification_review_evidence" ("submitted_by");
CREATE INDEX "ix_qualification_decision_evidence_decision_id" ON "qualification_decision_evidence" ("decision_id");
CREATE INDEX "ix_qualification_decision_evidence_evidence_id" ON "qualification_decision_evidence" ("evidence_id");
CREATE INDEX "ix_survey_answers_response_id" ON "survey_answers" ("response_id");
CREATE INDEX "ix_survey_answers_question_id" ON "survey_answers" ("question_id");
CREATE INDEX "ix_survey_confidential_links_response_id" ON "survey_confidential_links" ("response_id");
CREATE INDEX "ix_survey_confidential_links_person_id" ON "survey_confidential_links" ("person_id");
CREATE INDEX "ix_survey_confidential_links_consent_id" ON "survey_confidential_links" ("consent_id");
CREATE INDEX "ix_survey_trigger_rules_campaign_id" ON "survey_trigger_rules" ("campaign_id");
CREATE INDEX "ix_tags_owner_id" ON "tags" ("owner_id");
CREATE INDEX "ix_entity_tags_entity_id" ON "entity_tags" ("entity_id");
CREATE INDEX "ix_entity_tags_tag_id" ON "entity_tags" ("tag_id");
CREATE INDEX "ix_track_adoptions_track_version_id" ON "track_adoptions" ("track_version_id");
CREATE INDEX "ix_track_adoptions_course_adoption_id" ON "track_adoptions" ("course_adoption_id");
CREATE INDEX "ix_track_adoptions_approved_by" ON "track_adoptions" ("approved_by");
CREATE INDEX "ix_learner_track_selections_class_enrollment_id" ON "learner_track_selections" ("class_enrollment_id");
CREATE INDEX "ix_learner_track_selections_track_adoption_id" ON "learner_track_selections" ("track_adoption_id");
CREATE INDEX "ix_learner_track_selections_selected_by" ON "learner_track_selections" ("selected_by");
CREATE INDEX "ix_assessment_attempts_administration_id" ON "assessment_attempts" ("administration_id");
CREATE INDEX "ix_assessment_attempts_class_enrollment_id" ON "assessment_attempts" ("class_enrollment_id");
CREATE INDEX "ix_assessment_attempt_items_attempt_id" ON "assessment_attempt_items" ("attempt_id");
CREATE INDEX "ix_assessment_attempt_items_item_version_id" ON "assessment_attempt_items" ("item_version_id");
CREATE INDEX "ix_assessment_responses_attempt_id" ON "assessment_responses" ("attempt_id");
CREATE INDEX "ix_assessment_responses_attempt_item_id" ON "assessment_responses" ("attempt_item_id");
CREATE INDEX "ix_assessment_item_scores_response_id" ON "assessment_item_scores" ("response_id");
CREATE INDEX "ix_assessment_item_scores_evaluator_id" ON "assessment_item_scores" ("evaluator_id");
CREATE INDEX "ix_assessment_results_attempt_id" ON "assessment_results" ("attempt_id");
CREATE INDEX "ix_assessment_results_evaluator_id" ON "assessment_results" ("evaluator_id");
CREATE INDEX "ix_assessment_result_reviews_result_id" ON "assessment_result_reviews" ("result_id");
CREATE INDEX "ix_assessment_result_score_pins_result_id" ON "assessment_result_score_pins" ("result_id");
CREATE INDEX "ix_assessment_result_score_pins_item_score_id" ON "assessment_result_score_pins" ("item_score_id");
CREATE INDEX "ix_evaluation_revisions_evaluation_id" ON "evaluation_revisions" ("evaluation_id");
CREATE INDEX "ix_evaluation_revisions_submission_revision_id" ON "evaluation_revisions" ("submission_revision_id");
CREATE INDEX "ix_evaluation_revisions_assessment_result_id" ON "evaluation_revisions" ("assessment_result_id");
CREATE INDEX "ix_evaluation_revisions_evaluator_id" ON "evaluation_revisions" ("evaluator_id");
CREATE INDEX "ix_competency_evidence_class_enrollment_id" ON "competency_evidence" ("class_enrollment_id");
CREATE INDEX "ix_competency_evidence_competency_version_id" ON "competency_evidence" ("competency_version_id");
CREATE INDEX "ix_competency_evidence_evaluation_revision_id" ON "competency_evidence" ("evaluation_revision_id");
CREATE INDEX "ix_official_assessment_adoptions_student_record_id" ON "official_assessment_adoptions" ("student_record_id");
CREATE INDEX "ix_official_assessment_adoptions_class_enrollment_id" ON "official_assessment_adoptions" ("class_enrollment_id");
CREATE INDEX "ix_official_assessment_adoptions_assessment_attempt_id" ON "official_assessment_adoptions" ("assessment_attempt_id");
CREATE INDEX "ix_official_assessment_adoptions_result_id" ON "official_assessment_adoptions" ("result_id");
CREATE INDEX "ix_official_assessment_adoptions_review_id" ON "official_assessment_adoptions" ("review_id");
CREATE INDEX "ix_official_assessment_adoptions_evaluation_revision_id" ON "official_assessment_adoptions" ("evaluation_revision_id");
CREATE INDEX "ix_official_assessment_adoptions_issuer_id" ON "official_assessment_adoptions" ("issuer_id");
CREATE INDEX "ix_official_assessment_adoptions_adopted_by" ON "official_assessment_adoptions" ("adopted_by");
CREATE INDEX "ix_official_assessment_adoptions_supersedes_id" ON "official_assessment_adoptions" ("supersedes_id");
CREATE INDEX "ix_rubric_scores_evaluation_revision_id" ON "rubric_scores" ("evaluation_revision_id");
CREATE INDEX "ix_rubric_scores_criterion_id" ON "rubric_scores" ("criterion_id");
CREATE INDEX "ix_verified_learning_time_enrollment_id" ON "verified_learning_time" ("enrollment_id");
CREATE INDEX "ix_verified_learning_time_occurred_on" ON "verified_learning_time" ("occurred_on");
CREATE INDEX "ix_class_outcome_evidence_outcome_id" ON "class_outcome_evidence" ("outcome_id");
CREATE INDEX "ix_class_outcome_evidence_evaluation_revision_id" ON "class_outcome_evidence" ("evaluation_revision_id");
CREATE INDEX "ix_class_outcome_evidence_attendance_id" ON "class_outcome_evidence" ("attendance_id");
CREATE INDEX "ix_class_outcome_evidence_competency_determination_id" ON "class_outcome_evidence" ("competency_determination_id");
CREATE INDEX "ix_class_outcome_evidence_activity_completion_id" ON "class_outcome_evidence" ("activity_completion_id");
CREATE INDEX "ix_credential_time_pins_verified_time_id" ON "credential_time_pins" ("verified_time_id");
CREATE INDEX "ix_waitlist_entries_window_id" ON "waitlist_entries" ("window_id");
CREATE INDEX "ix_waitlist_entries_person_id" ON "waitlist_entries" ("person_id");
CREATE INDEX "ix_seat_reservations_waitlist_id" ON "seat_reservations" ("waitlist_id");
CREATE INDEX "ix_website_template_versions_template_id" ON "website_template_versions" ("template_id");
CREATE INDEX "ix_websites_owner_id" ON "websites" ("owner_id");
CREATE INDEX "ix_website_bindings_website_id" ON "website_bindings" ("website_id");
CREATE INDEX "ix_website_bindings_entity_id" ON "website_bindings" ("entity_id");
CREATE INDEX "ix_website_domains_website_id" ON "website_domains" ("website_id");
CREATE INDEX "ix_website_forms_website_id" ON "website_forms" ("website_id");
CREATE INDEX "ix_website_form_versions_form_id" ON "website_form_versions" ("form_id");
CREATE INDEX "ix_website_form_submissions_form_id" ON "website_form_submissions" ("form_id");
CREATE INDEX "ix_website_form_submissions_prospect_id" ON "website_form_submissions" ("prospect_id");
CREATE INDEX "ix_website_form_submissions_consent_id" ON "website_form_submissions" ("consent_id");
CREATE INDEX "ix_website_go_links_website_id" ON "website_go_links" ("website_id");
CREATE INDEX "ix_website_revisions_website_id" ON "website_revisions" ("website_id");
CREATE INDEX "ix_website_revisions_template_version_id" ON "website_revisions" ("template_version_id");
CREATE INDEX "ix_website_revisions_brand_version_id" ON "website_revisions" ("brand_version_id");
CREATE INDEX "ix_publication_review_decisions_website_revision_id" ON "publication_review_decisions" ("website_revision_id");
CREATE INDEX "ix_publication_review_decisions_marketing_release_id" ON "publication_review_decisions" ("marketing_release_id");
CREATE INDEX "ix_publication_review_decisions_reviewer_id" ON "publication_review_decisions" ("reviewer_id");
CREATE INDEX "ix_publication_review_decisions_evidence_id" ON "publication_review_decisions" ("evidence_id");
CREATE INDEX "ix_website_preview_grants_website_revision_id" ON "website_preview_grants" ("website_revision_id");
CREATE INDEX "ix_website_preview_grants_grantee_id" ON "website_preview_grants" ("grantee_id");
CREATE INDEX "ix_website_publications_website_revision_id" ON "website_publications" ("website_revision_id");
CREATE INDEX "ix_website_publications_published_by" ON "website_publications" ("published_by");
CREATE INDEX "ix_website_revision_assets_website_revision_id" ON "website_revision_assets" ("website_revision_id");
CREATE INDEX "ix_website_revision_assets_asset_id" ON "website_revision_assets" ("asset_id");
CREATE INDEX "ix_work_tasks_scope_id" ON "work_tasks" ("scope_id");
CREATE INDEX "ix_work_tasks_launch_id" ON "work_tasks" ("launch_id");
CREATE INDEX "ix_work_tasks_assignee_id" ON "work_tasks" ("assignee_id");
CREATE INDEX "ix_assurance_case_tasks_case_id" ON "assurance_case_tasks" ("case_id");
CREATE INDEX "ix_assurance_case_tasks_task_id" ON "assurance_case_tasks" ("task_id");
CREATE INDEX "ix_feedback_items_scope_id" ON "feedback_items" ("scope_id");
CREATE INDEX "ix_feedback_items_author_id" ON "feedback_items" ("author_id");
CREATE INDEX "ix_feedback_items_survey_response_id" ON "feedback_items" ("survey_response_id");
CREATE INDEX "ix_feedback_items_task_id" ON "feedback_items" ("task_id");
CREATE INDEX "ix_qualification_decision_conditions_decision_id" ON "qualification_decision_conditions" ("decision_id");
CREATE INDEX "ix_qualification_decision_conditions_requirement_id" ON "qualification_decision_conditions" ("requirement_id");
CREATE INDEX "ix_qualification_decision_conditions_task_id" ON "qualification_decision_conditions" ("task_id");
CREATE INDEX "ix_qualification_resource_needs_application_id" ON "qualification_resource_needs" ("application_id");
CREATE INDEX "ix_qualification_resource_fulfillments_need_id" ON "qualification_resource_fulfillments" ("need_id");
CREATE INDEX "ix_technology_readiness_evaluations_person_id" ON "technology_readiness_evaluations" ("person_id");
CREATE INDEX "ix_technology_readiness_evaluations_enrollment_id" ON "technology_readiness_evaluations" ("enrollment_id");
CREATE INDEX "ix_technology_readiness_evaluations_evaluated_by" ON "technology_readiness_evaluations" ("evaluated_by");
CREATE INDEX "ix_technology_readiness_evaluations_task_id" ON "technology_readiness_evaluations" ("task_id");
CREATE INDEX "ix_work_task_dependencies_task_id" ON "work_task_dependencies" ("task_id");
CREATE INDEX "ix_work_task_dependencies_prerequisite_id" ON "work_task_dependencies" ("prerequisite_id");

-- decisions.sql
-- One ledger calculation for reservations, direct consumption, and corrections.
CREATE FUNCTION learner_benefit_remaining(p_benefit uuid,p_at timestamptz)
RETURNS numeric LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 SELECT b.authorized_quantity-COALESCE((
  SELECT sum(CASE
    WHEN n.kind='reserve' OR (n.kind='consume' AND n.predecessor_id IS NULL) THEN n.quantity
    WHEN n.kind IN ('release','reverse') THEN -n.quantity
    WHEN n.kind='adjust' AND n.adjustment_direction='decrease' THEN n.quantity
    WHEN n.kind='adjust' AND n.adjustment_direction='increase' THEN -n.quantity
    ELSE 0 END)
  FROM learner_benefit_entries n WHERE n.benefit_id=b.id AND n.occurred_at<=p_at
 ),0) FROM learner_benefits b WHERE b.id=p_benefit
$$;
REVOKE ALL ON FUNCTION learner_benefit_remaining(uuid,timestamptz) FROM PUBLIC;

-- Canonical read decisions. These are derived from stored facts and return a reason
-- when the answer is no. They are not independently maintained statuses.

CREATE FUNCTION participation_decision(
  p_person uuid,
  p_class uuid,
  p_at timestamptz
) RETURNS TABLE (allowed boolean, code text, detail text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_class classes%ROWTYPE;
  v_deployment deployments%ROWTYPE;
  v_operation operations%ROWTYPE;
  v_enrolled boolean;
  v_class_enrolled boolean;
  v_window boolean;
  v_count integer;
  v_denied boolean := false;
BEGIN
  IF p_at IS NULL THEN
    p_at := now();
  END IF;

  SELECT * INTO v_class FROM classes WHERE id = p_class;
  IF NOT FOUND THEN
    allowed := false;
    code := 'class_missing';
    detail := 'No class matches the requested id.';
    RETURN NEXT;
    RETURN;
  END IF;

  SELECT * INTO v_deployment FROM deployments WHERE id = v_class.deployment_id;
  SELECT * INTO v_operation FROM operations WHERE id = v_deployment.operation_id;

  IF v_class.state NOT IN ('planned', 'active') THEN
    allowed := false; code := 'class_inactive';
    detail := 'The class is not planned or active.';
    RETURN NEXT; v_denied := true;
  END IF;
  IF v_deployment.state <> 'active' THEN
    allowed := false; code := 'deployment_inactive';
    detail := 'The deployment is not active.';
    RETURN NEXT; v_denied := true;
  END IF;
  IF v_operation.status <> 'active' THEN
    allowed := false; code := 'operation_inactive';
    detail := 'The operation is not active.';
    RETURN NEXT; v_denied := true;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM operating_authorizations a
    WHERE a.operation_id = v_operation.id
      AND (a.deployment_id = v_deployment.id OR a.deployment_id IS NULL)
      AND a.state = 'approved'
      AND a.valid_from <= p_at
      AND (a.valid_to IS NULL OR a.valid_to > p_at)
  ) THEN
    allowed := false; code := 'authorization_missing';
    detail := 'No approved, unexpired operating authorization covers this operation and deployment.';
    RETURN NEXT; v_denied := true;
  END IF;

  v_enrolled := EXISTS (
    SELECT 1
    FROM enrollments e
    WHERE e.person_id = p_person
      AND e.deployment_id = v_deployment.id
      AND e.state IN ('pending', 'active')
      AND e.starts_at <= p_at
      AND (e.ends_at IS NULL OR e.ends_at > p_at)
  );
  v_class_enrolled := EXISTS (
    SELECT 1
    FROM class_enrollments ce
    WHERE ce.person_id = p_person
      AND ce.class_id = p_class
      AND ce.state IN ('pending', 'active')
      AND ce.starts_at <= p_at
      AND (ce.ends_at IS NULL OR ce.ends_at > p_at)
  );
  v_window := EXISTS (
    SELECT 1
    FROM registration_windows w
    WHERE w.deployment_id = v_deployment.id
      AND w.state = 'open'
      AND w.opens_at <= p_at
      AND (w.closes_at IS NULL OR w.closes_at > p_at)
      AND (w.class_id IS NULL OR w.class_id = p_class)
      AND (
        w.audience = 'open'
        OR (w.audience = 'enrolled' AND v_enrolled)
      )
  );

  IF EXISTS (
    SELECT 1
    FROM registration_windows w
    WHERE w.deployment_id = v_deployment.id
      AND w.state = 'open'
      AND w.opens_at <= p_at
      AND (w.closes_at IS NULL OR w.closes_at > p_at)
      AND (w.class_id IS NULL OR w.class_id = p_class)
      AND w.audience = 'invited'
      AND NOT v_class_enrolled
      AND NOT v_window
  ) THEN
    allowed := false; code := 'invitation_required';
    detail := 'The open window is invitation-only, and no invitation fact is recorded.';
    RETURN NEXT; v_denied := true;
  END IF;

  IF v_class.delivery_mode = 'self_paced' THEN
    IF NOT v_class_enrolled THEN
      allowed := false; code := 'enrollment_required';
      detail := 'Self-paced participation requires a live class enrollment.';
      RETURN NEXT; v_denied := true;
    ELSIF NOT EXISTS (
      SELECT 1
      FROM course_attempts a
      JOIN class_enrollments ce ON ce.id = a.class_enrollment_id
      WHERE ce.class_id = p_class
        AND ce.person_id = p_person
        AND ce.state IN ('pending', 'active')
        AND a.state = 'started'
    ) THEN
      allowed := false; code := 'course_attempt_required';
      detail := 'Self-paced participation requires a started course attempt under the class enrollment.';
      RETURN NEXT; v_denied := true;
    END IF;
  ELSE
    IF NOT v_class_enrolled AND NOT v_window THEN
      allowed := false; code := 'not_enrolled_or_registration_closed';
      detail := 'The person has no live class enrollment and no open registration window permits them.';
      RETURN NEXT; v_denied := true;
    ELSIF NOT v_class_enrolled AND EXISTS (
      SELECT 1 FROM class_sessions s
      WHERE s.class_id = p_class AND s.state IN ('scheduled', 'in_progress')
    ) THEN
      allowed := false; code := 'session_requires_enrollment';
      detail := 'A session is open, and attendance requires a class enrollment.';
      RETURN NEXT; v_denied := true;
    ELSIF v_class_enrolled AND EXISTS (
      SELECT 1 FROM class_sessions s
      WHERE s.class_id = p_class AND s.state IN ('scheduled', 'in_progress')
    ) AND NOT EXISTS (
      SELECT 1
      FROM session_participants sp
      JOIN class_sessions s ON s.id = sp.session_id
      JOIN class_enrollments ce ON ce.id = sp.class_enrollment_id
      WHERE s.class_id = p_class
        AND ce.person_id = p_person
        AND ce.state IN ('pending', 'active')
        AND s.state IN ('scheduled', 'in_progress')
    ) THEN
      allowed := false; code := 'session_required';
      detail := 'The class has an open session, and this enrollment is not a participant in it.';
      RETURN NEXT; v_denied := true;
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM entitlements e
    WHERE e.offering_version_id = v_deployment.offering_version_id
      AND (e.person_id = p_person OR e.organization_id = v_operation.operator_id)
  ) AND NOT EXISTS (
    SELECT 1
    FROM entitlements e
    WHERE e.offering_version_id = v_deployment.offering_version_id
      AND e.state = 'active'
      AND e.valid_from <= p_at
      AND (e.valid_to IS NULL OR e.valid_to > p_at)
      AND (e.person_id = p_person OR e.organization_id = v_operation.operator_id)
  ) THEN
    allowed := false; code := 'entitlement_required';
    detail := 'This offering has entitlements, and none is active for the person or the operating organization.';
    RETURN NEXT; v_denied := true;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM learner_benefits b
    JOIN entitlements e ON e.id = b.entitlement_id
    WHERE e.offering_version_id = v_deployment.offering_version_id
  ) AND NOT EXISTS (
    SELECT 1
    FROM learner_benefits b
    JOIN entitlements e ON e.id = b.entitlement_id
    WHERE e.offering_version_id = v_deployment.offering_version_id
      AND b.person_id = p_person
      AND b.valid_from <= p_at
      AND (b.valid_to IS NULL OR b.valid_to > p_at)
      AND learner_benefit_remaining(b.id,p_at) > 0
  ) THEN
    allowed := false; code := 'benefit_exhausted';
    detail := 'This offering consumes a learner benefit, and the person has no remaining balance.';
    RETURN NEXT; v_denied := true;
  END IF;

  IF v_class.capacity IS NOT NULL AND NOT v_class_enrolled THEN
    SELECT count(*) INTO v_count
    FROM class_enrollments ce
    WHERE ce.class_id = p_class AND ce.state IN ('pending', 'active');
    IF v_count + held_seats(p_class, p_at) >= v_class.capacity THEN
      allowed := false; code := 'capacity_full';
      detail := 'Live enrollments and unexpired seat reservations fill the class.';
      RETURN NEXT; v_denied := true;
    END IF;
  END IF;

  IF NOT v_denied THEN
    allowed := true; code := 'allowed';
    detail := 'Participation is permitted by the current facts.';
    RETURN NEXT;
  END IF;
END;
$$;

COMMENT ON FUNCTION participation_decision(uuid, uuid, timestamptz) IS
  'Read-time may_participate decision. Each denial names the failing gate. Affiliation, guardianship, and a stored status do not grant participation.';

REVOKE ALL ON FUNCTION participation_decision(uuid, uuid, timestamptz) FROM PUBLIC;

CREATE FUNCTION registration_availability(
  p_person uuid,
  p_class uuid,
  p_at timestamptz
) RETURNS TABLE (allowed boolean, code text, detail text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_class classes%ROWTYPE;
  v_enrolled boolean;
  v_class_enrolled boolean;
  v_open boolean;
  v_invited boolean;
  v_count integer;
BEGIN
  IF p_at IS NULL THEN
    p_at := now();
  END IF;
  SELECT * INTO v_class FROM classes WHERE id = p_class;
  IF NOT FOUND THEN
    allowed := false; code := 'class_missing';
    detail := 'No class matches the requested id.';
    RETURN NEXT;
    RETURN;
  END IF;
  v_class_enrolled := EXISTS (
    SELECT 1 FROM class_enrollments ce
    WHERE ce.person_id = p_person AND ce.class_id = p_class
      AND ce.state IN ('pending', 'active')
      AND ce.starts_at <= p_at
      AND (ce.ends_at IS NULL OR ce.ends_at > p_at)
  );
  IF v_class_enrolled THEN
    allowed := true; code := 'already_enrolled';
    detail := 'The person already has a live class enrollment.';
    RETURN NEXT;
    RETURN;
  END IF;
  v_enrolled := EXISTS (
    SELECT 1
    FROM enrollments e
    WHERE e.person_id = p_person AND e.deployment_id = v_class.deployment_id
      AND e.state IN ('pending', 'active')
      AND e.starts_at <= p_at
      AND (e.ends_at IS NULL OR e.ends_at > p_at)
  );
  v_open := EXISTS (
    SELECT 1 FROM registration_windows w
    WHERE w.deployment_id = v_class.deployment_id
      AND w.state = 'open' AND w.opens_at <= p_at
      AND (w.closes_at IS NULL OR w.closes_at > p_at)
      AND (w.class_id IS NULL OR w.class_id = p_class)
      AND (w.audience = 'open' OR (w.audience = 'enrolled' AND v_enrolled))
  );
  v_invited := EXISTS (
    SELECT 1 FROM registration_windows w
    WHERE w.deployment_id = v_class.deployment_id
      AND w.state = 'open' AND w.opens_at <= p_at
      AND (w.closes_at IS NULL OR w.closes_at > p_at)
      AND (w.class_id IS NULL OR w.class_id = p_class)
      AND w.audience = 'invited'
  );
  IF NOT v_open AND v_invited THEN
    allowed := false; code := 'invitation_required';
    detail := 'The open window is invitation-only, and no invitation fact is recorded.';
    RETURN NEXT;
    RETURN;
  END IF;
  IF NOT v_open THEN
    allowed := false; code := 'registration_closed';
    detail := 'No open registration window permits this person.';
    RETURN NEXT;
    RETURN;
  END IF;
  IF v_class.capacity IS NOT NULL THEN
    SELECT count(*) INTO v_count
    FROM class_enrollments ce
    WHERE ce.class_id = p_class AND ce.state IN ('pending', 'active');
    IF v_count + held_seats(p_class, p_at) >= v_class.capacity THEN
      allowed := false; code := 'capacity_full';
      detail := 'Live enrollments and unexpired seat reservations fill the class.';
      RETURN NEXT;
      RETURN;
    END IF;
  END IF;
  allowed := true; code := 'allowed';
  detail := 'Registration is open for this person.';
  RETURN NEXT;
END;
$$;

CREATE FUNCTION invoice_line_balance(p_line uuid)
RETURNS TABLE (line_amount numeric, allocated numeric, outstanding numeric)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT l.amount,
         COALESCE(SUM(CASE WHEN a.refund_id IS NULL THEN a.amount ELSE -a.amount END), 0),
         CASE
           WHEN l.invoice_state = 'void' THEN 0
           ELSE l.amount - COALESCE(SUM(CASE WHEN a.refund_id IS NULL THEN a.amount ELSE -a.amount END), 0)
         END
  FROM invoice_lines l
  LEFT JOIN payment_line_allocations a ON a.invoice_line_id = l.id
  WHERE l.id = p_line
  GROUP BY l.amount, l.invoice_state
$$;

CREATE FUNCTION session_status(p_session uuid, p_at timestamptz)
RETURNS TABLE (allowed boolean, code text, detail text, represented_person_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  sess auth_sessions%ROWTYPE;
  ctx auth_session_contexts%ROWTYPE;
BEGIN
  IF p_at IS NULL THEN
    p_at := now();
  END IF;
  SELECT * INTO sess FROM auth_sessions WHERE id = p_session;
  IF NOT FOUND THEN
    allowed := false; code := 'session_missing';
    detail := 'No auth session matches the requested id.';
    represented_person_id := NULL;
    RETURN NEXT;
    RETURN;
  END IF;
  IF sess.revoked_at IS NOT NULL AND sess.revoked_at <= p_at THEN
    allowed := false; code := 'session_revoked';
    detail := 'The auth session is revoked.';
    represented_person_id := NULL;
    RETURN NEXT;
    RETURN;
  END IF;
  IF p_at < sess.authenticated_at OR p_at > sess.expires_at THEN
    allowed := false; code := 'session_expired';
    detail := 'The auth session is outside its authenticated interval.';
    represented_person_id := NULL;
    RETURN NEXT;
    RETURN;
  END IF;
  SELECT * INTO ctx
  FROM auth_session_contexts c
  WHERE c.session_id = p_session
    AND c.valid_from <= p_at
    AND (c.ended_at IS NULL OR c.ended_at > p_at)
    AND (c.valid_to IS NULL OR c.valid_to > p_at)
  ORDER BY c.valid_from DESC
  LIMIT 1;
  IF NOT FOUND THEN
    allowed := false; code := 'context_missing';
    detail := 'The auth session has no open representation at this time.';
    represented_person_id := NULL;
    RETURN NEXT;
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM account_person_grants g
    WHERE g.id = sess.self_grant_id AND g.account_id = sess.account_id
      AND g.person_id = sess.actor_person_id AND g.grant_kind = 'self'
      AND g.valid_from <= p_at AND (g.valid_to IS NULL OR g.valid_to > p_at)
      AND (g.revoked_at IS NULL OR g.revoked_at > p_at)
  ) OR NOT EXISTS (
    SELECT 1 FROM accounts a WHERE a.id = sess.account_id AND a.status = 'active'
  ) THEN
    allowed := false; code := 'actor_grant_invalid'; detail := 'The authenticated account or actor grant is no longer valid.';
    represented_person_id := NULL; RETURN NEXT; RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM account_person_grants g
    WHERE g.id = ctx.representation_grant_id AND g.account_id = sess.account_id
      AND g.person_id = ctx.represented_person_id AND g.grant_kind = ctx.grant_kind
      AND g.valid_from <= p_at AND (g.valid_to IS NULL OR g.valid_to > p_at)
      AND (g.revoked_at IS NULL OR g.revoked_at > p_at)
  ) THEN
    allowed := false; code := 'representation_grant_invalid'; detail := 'The representation grant is no longer valid.';
    represented_person_id := NULL; RETURN NEXT; RETURN;
  END IF;
  IF sess.registered_device_id IS NOT NULL THEN
    IF NOT EXISTS (
      SELECT 1 FROM site_device_registrations dev JOIN site_device_policies pol ON pol.site_id=dev.site_id
      WHERE dev.id=sess.registered_device_id AND pol.id=sess.device_policy_id AND dev.state='active'
        AND pol.valid_from<=p_at AND (pol.valid_to IS NULL OR pol.valid_to>p_at)
        AND pol.allowed_categories ? dev.category
    ) THEN
      allowed:=false; code:='device_not_authorized'; detail:='The registered device or policy is not active.';
      represented_person_id:=NULL; RETURN NEXT; RETURN;
    END IF;
    IF EXISTS (SELECT 1 FROM site_device_policies pol WHERE pol.id=sess.device_policy_id
      AND p_at>=sess.last_activity_at+make_interval(mins=>pol.idle_timeout_minutes)) THEN
      allowed:=false; code:='session_idle'; detail:='The device session exceeded its idle limit.';
      represented_person_id:=NULL; RETURN NEXT; RETURN;
    END IF;
  END IF;
  allowed := true; code := 'allowed';
  detail := 'The session is open for the represented person.';
  represented_person_id := ctx.represented_person_id;
  RETURN NEXT;
END;
$$;

REVOKE ALL ON FUNCTION registration_availability(uuid, uuid, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION invoice_line_balance(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION session_status(uuid, timestamptz) FROM PUBLIC;

-- integrity.sql
-- Narrow transactional guards for invariants that a row check cannot see.

CREATE FUNCTION enforce_class_capacity() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  cap integer;
  used integer;
BEGIN
  IF NEW.state NOT IN ('pending', 'active') THEN
    RETURN NEW;
  END IF;
  SELECT capacity INTO cap FROM classes WHERE id = NEW.class_id FOR UPDATE;
  IF cap IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT count(*) INTO used
  FROM class_enrollments
  WHERE class_id = NEW.class_id
    AND state IN ('pending', 'active')
    AND id IS DISTINCT FROM NEW.id;
  used := used + held_seats(NEW.class_id, transaction_timestamp());
  IF used >= cap THEN
    RAISE EXCEPTION 'class capacity exceeded'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION held_seats(p_class uuid, p_at timestamptz) RETURNS integer
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT count(*)::integer
  FROM seat_reservations sr
  JOIN waitlist_entries w ON w.id = sr.waitlist_id
  JOIN registration_windows rw ON rw.id = w.window_id
  JOIN classes c ON c.id = p_class
  WHERE sr.state = 'held'
    AND sr.expires_at > p_at
    AND rw.deployment_id = c.deployment_id
    AND (rw.class_id IS NULL OR rw.class_id = c.id)
$$;

CREATE FUNCTION enforce_reservation_capacity() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  reg_window registration_windows%ROWTYPE;
  cls classes%ROWTYPE;
  used integer;
BEGIN
  IF NEW.state <> 'held' OR NEW.expires_at <= now() THEN
    RETURN NEW;
  END IF;
  SELECT rw.* INTO reg_window
  FROM waitlist_entries w
  JOIN registration_windows rw ON rw.id = w.window_id
  WHERE w.id = NEW.waitlist_id;
  FOR cls IN
    SELECT c.*
    FROM classes c
    WHERE c.deployment_id = reg_window.deployment_id
      AND c.capacity IS NOT NULL
      AND (reg_window.class_id IS NULL OR c.id = reg_window.class_id)
    FOR UPDATE
  LOOP
    SELECT count(*) INTO used
    FROM class_enrollments
    WHERE class_id = cls.id AND state IN ('pending', 'active');
    used := used + held_seats(cls.id, transaction_timestamp());
    IF TG_OP = 'UPDATE' AND OLD.state = 'held' AND OLD.expires_at > transaction_timestamp() THEN
      used := used - 1;
    END IF;
    IF used >= cls.capacity THEN
      RAISE EXCEPTION 'class capacity exceeded'
        USING ERRCODE = 'check_violation';
    END IF;
  END LOOP;
  RETURN NEW;
END;
$$;

CREATE TRIGGER class_enrollments_capacity
  BEFORE INSERT OR UPDATE OF state, class_id ON class_enrollments
  FOR EACH ROW
  EXECUTE FUNCTION enforce_class_capacity();

CREATE TRIGGER seat_reservations_capacity
  BEFORE INSERT OR UPDATE OF state, expires_at, waitlist_id ON seat_reservations
  FOR EACH ROW
  EXECUTE FUNCTION enforce_reservation_capacity();

CREATE FUNCTION enforce_allocation_balance() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  line_amount numeric(18,6);
  net numeric(18,6);
BEGIN
  SELECT amount INTO line_amount
  FROM invoice_lines
  WHERE id = NEW.invoice_line_id
  FOR UPDATE;
  SELECT COALESCE(SUM(CASE WHEN refund_id IS NULL THEN amount ELSE -amount END), 0)
    INTO net
  FROM payment_line_allocations
  WHERE invoice_line_id = NEW.invoice_line_id
    AND id IS DISTINCT FROM NEW.id;
  net := net + CASE WHEN NEW.refund_id IS NULL THEN NEW.amount ELSE -NEW.amount END;
  IF net > line_amount THEN
    RAISE EXCEPTION 'allocation exceeds invoice line'
      USING ERRCODE = 'check_violation';
  END IF;
  IF net < 0 THEN
    RAISE EXCEPTION 'refund allocation exceeds settled payments'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER payment_line_allocations_balance
  BEFORE INSERT OR UPDATE OF amount, invoice_line_id, refund_id ON payment_line_allocations
  FOR EACH ROW
  EXECUTE FUNCTION enforce_allocation_balance();

CREATE FUNCTION enforce_study_session_auth() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  sess auth_sessions%ROWTYPE;
  learner uuid;
BEGIN
  IF NEW.state = 'active' AND NEW.auth_session_id IS NULL THEN
    RAISE EXCEPTION 'active study requires an auth session'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.auth_session_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT * INTO sess FROM auth_sessions WHERE id = NEW.auth_session_id FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'auth session missing' USING ERRCODE = 'check_violation';
  END IF;
  SELECT person_id INTO learner FROM class_enrollments WHERE id = NEW.class_enrollment_id;
  IF learner IS DISTINCT FROM sess.actor_person_id THEN
    RAISE EXCEPTION 'study session actor does not match the learner'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.started_at < sess.authenticated_at OR NEW.last_activity_at > sess.expires_at THEN
    RAISE EXCEPTION 'study interval is outside the auth session'
      USING ERRCODE = 'check_violation';
  END IF;
  IF sess.revoked_at IS NOT NULL AND (
    NEW.started_at >= sess.revoked_at OR NEW.last_activity_at > sess.revoked_at
  ) THEN
    RAISE EXCEPTION 'study activity is after session revocation'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER learner_study_sessions_auth
  BEFORE INSERT OR UPDATE OF auth_session_id, class_enrollment_id, started_at, last_activity_at, state
  ON learner_study_sessions
  FOR EACH ROW
  EXECUTE FUNCTION enforce_study_session_auth();

CREATE FUNCTION enforce_activity_event() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  study learner_study_sessions%ROWTYPE;
  sess auth_sessions%ROWTYPE;
BEGIN
  IF NEW.study_session_id IS NULL THEN
    RAISE EXCEPTION 'activity event requires a study session'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO study FROM learner_study_sessions WHERE id = NEW.study_session_id FOR SHARE;
  IF study.class_enrollment_id IS DISTINCT FROM NEW.class_enrollment_id THEN
    RAISE EXCEPTION 'activity event is for a different enrollment'
      USING ERRCODE = 'check_violation';
  END IF;
  IF study.auth_session_id IS NULL THEN
    RAISE EXCEPTION 'activity requires an authenticated study session'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM class_enrollments ce
    JOIN class_curriculum_adoptions cca
      ON cca.class_id = ce.class_id
     AND cca.valid_from <= NEW.occurred_at
     AND (cca.valid_to IS NULL OR cca.valid_to > NEW.occurred_at)
    JOIN course_adoptions ca ON ca.id = cca.adoption_id
    JOIN course_units cu ON cu.course_version_id = ca.course_version_id
    JOIN lessons le ON le.unit_id = cu.id
    JOIN activities act ON act.lesson_id = le.id AND act.id = NEW.activity_id
    WHERE ce.id = NEW.class_enrollment_id
  ) THEN
    RAISE EXCEPTION 'activity is not in the class curriculum'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.occurred_at < study.started_at THEN
    RAISE EXCEPTION 'activity is before the study interval'
      USING ERRCODE = 'check_violation';
  END IF;
  IF study.ended_at IS NOT NULL AND NEW.occurred_at > study.ended_at THEN
    RAISE EXCEPTION 'activity is after the study interval'
      USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO sess FROM auth_sessions WHERE id = study.auth_session_id;
  IF NEW.occurred_at > sess.expires_at
     OR (sess.revoked_at IS NOT NULL AND NEW.occurred_at > sess.revoked_at) THEN
    RAISE EXCEPTION 'activity is outside the auth session'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE FUNCTION advance_activity_clocks() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  study learner_study_sessions%ROWTYPE;
BEGIN
  SELECT * INTO study FROM learner_study_sessions WHERE id = NEW.study_session_id;
  UPDATE learner_study_sessions
  SET last_activity_at = NEW.occurred_at
  WHERE id = study.id
    AND state = 'active'
    AND last_activity_at < NEW.occurred_at;
  IF study.auth_session_id IS NOT NULL THEN
    UPDATE auth_sessions
    SET last_activity_at = NEW.occurred_at
    WHERE id = study.auth_session_id
      AND last_activity_at < NEW.occurred_at
      AND expires_at >= NEW.occurred_at
      AND (revoked_at IS NULL OR revoked_at >= NEW.occurred_at);
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER learner_activity_events_interval
  BEFORE INSERT OR UPDATE OF occurred_at, study_session_id, class_enrollment_id, activity_id
  ON learner_activity_events
  FOR EACH ROW
  EXECUTE FUNCTION enforce_activity_event();

CREATE TRIGGER learner_activity_events_advance
  AFTER INSERT ON learner_activity_events
  FOR EACH ROW
  EXECUTE FUNCTION advance_activity_clocks();

CREATE FUNCTION enforce_session_activity_order() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.last_activity_at < OLD.last_activity_at THEN
    RAISE EXCEPTION 'session activity moved backward'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW.last_activity_at > NEW.expires_at OR NEW.last_activity_at < NEW.authenticated_at THEN
    RAISE EXCEPTION 'session activity is outside the auth session'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER auth_sessions_activity_order
  BEFORE UPDATE OF last_activity_at ON auth_sessions
  FOR EACH ROW
  EXECUTE FUNCTION enforce_session_activity_order();

CREATE FUNCTION end_session_activity() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.revoked_at IS NULL OR OLD.revoked_at IS NOT NULL THEN
    RETURN NEW;
  END IF;
  UPDATE auth_session_contexts
  SET ended_at = NEW.revoked_at
  WHERE session_id = NEW.id AND ended_at IS NULL AND valid_from <= NEW.revoked_at;
  UPDATE learner_study_sessions
  SET state = 'ended',
      ended_at = GREATEST(started_at, LEAST(last_activity_at, NEW.revoked_at)),
      last_activity_at = GREATEST(started_at, LEAST(last_activity_at, NEW.revoked_at)),
      estimated_active_seconds = LEAST(
        estimated_active_seconds,
        EXTRACT(EPOCH FROM (
          GREATEST(started_at, LEAST(last_activity_at, NEW.revoked_at)) - started_at
        ))
      )
  WHERE auth_session_id = NEW.id AND state = 'active';
  RETURN NEW;
END;
$$;

CREATE TRIGGER auth_sessions_end_activity
  AFTER UPDATE OF revoked_at ON auth_sessions
  FOR EACH ROW
  EXECUTE FUNCTION end_session_activity();

CREATE FUNCTION enforce_attendance_session() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  sess_state text;
BEGIN
  SELECT s.state INTO sess_state
  FROM session_participants sp
  JOIN class_sessions s ON s.id = sp.session_id
  WHERE sp.id = NEW.participant_id;
  IF sess_state NOT IN ('in_progress', 'completed') THEN
    RAISE EXCEPTION 'attendance requires an open or completed session'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER session_attendance_open_session
  BEFORE INSERT OR UPDATE OF participant_id ON session_attendance
  FOR EACH ROW
  EXECUTE FUNCTION enforce_attendance_session();

ALTER TABLE invoice_lines ALTER CONSTRAINT invoice_lines_invoice_payer DEFERRABLE;

CREATE FUNCTION defer_invoice_void() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.state = 'void' AND OLD.state IS DISTINCT FROM 'void' THEN
    IF EXISTS (
      SELECT 1
      FROM invoice_lines l
      JOIN payment_line_allocations a ON a.invoice_line_id = l.id
      WHERE l.invoice_id = NEW.id
      GROUP BY l.id
      HAVING COALESCE(SUM(CASE WHEN a.refund_id IS NULL THEN a.amount ELSE -a.amount END), 0) <> 0
    ) THEN
      RAISE EXCEPTION 'void requires allocations to be reversed'
        USING ERRCODE = 'check_violation';
    END IF;
    SET CONSTRAINTS invoice_lines_invoice_payer DEFERRED;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER invoices_defer_void
  BEFORE UPDATE OF state ON invoices
  FOR EACH ROW
  EXECUTE FUNCTION defer_invoice_void();

CREATE FUNCTION void_invoice_lines() RETURNS trigger
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
BEGIN
  IF NEW.state = 'void' AND OLD.state IS DISTINCT FROM 'void' THEN
    UPDATE invoice_lines
    SET invoice_state = 'void'
    WHERE invoice_id = NEW.id AND invoice_state <> 'void';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER invoices_void_lines
  AFTER UPDATE OF state ON invoices
  FOR EACH ROW
  EXECUTE FUNCTION void_invoice_lines();

-- Reconciled business guards: conference capacity and scored evaluation limits.
CREATE FUNCTION enforce_conference_capacity() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE cap integer; used integer;
BEGIN
  IF NEW.state NOT IN ('booked','completed','no_show') THEN RETURN NEW; END IF;
  SELECT capacity INTO cap FROM conference_slots WHERE id=NEW.slot_id FOR UPDATE;
  SELECT count(*) INTO used FROM conference_bookings
  WHERE slot_id=NEW.slot_id AND state IN ('booked','completed','no_show') AND id IS DISTINCT FROM NEW.id;
  IF used >= cap THEN RAISE EXCEPTION 'conference capacity exceeded' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER conference_bookings_capacity BEFORE INSERT OR UPDATE OF slot_id,state ON conference_bookings
FOR EACH ROW EXECUTE FUNCTION enforce_conference_capacity();

CREATE FUNCTION enforce_evaluation_points() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE maximum numeric; item_class uuid;
BEGIN
  SELECT i.max_points,i.class_id INTO maximum,item_class FROM evaluations e JOIN gradebook_items i ON i.id=e.item_id WHERE e.id=NEW.evaluation_id;
  IF item_class IS DISTINCT FROM NEW.class_id OR
     (NEW.disposition='scored' AND (NEW.points IS NULL OR NEW.points<0 OR (maximum IS NOT NULL AND NEW.points>maximum))) THEN
    RAISE EXCEPTION 'invalid evaluation context or score' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER evaluation_revisions_points BEFORE INSERT OR UPDATE ON evaluation_revisions
FOR EACH ROW EXECUTE FUNCTION enforce_evaluation_points();

-- Financial and delivery invariants reconciled from the executed baseline.
CREATE FUNCTION enforce_payment_allocation_total() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE pay payments%ROWTYPE; refund refunds%ROWTYPE; used numeric;
BEGIN
  SELECT * INTO pay FROM payments WHERE id=NEW.payment_id FOR UPDATE;
  IF pay.state <> 'settled' THEN RAISE EXCEPTION 'allocation requires settled payment' USING ERRCODE='check_violation'; END IF;
  IF NEW.refund_id IS NULL THEN
    SELECT COALESCE(sum(amount),0) INTO used FROM payment_line_allocations
      WHERE payment_id=NEW.payment_id AND refund_id IS NULL AND id IS DISTINCT FROM NEW.id;
    IF used+NEW.amount>pay.amount THEN RAISE EXCEPTION 'allocation exceeds settled payment' USING ERRCODE='check_violation'; END IF;
  ELSE
    SELECT * INTO refund FROM refunds WHERE id=NEW.refund_id FOR UPDATE;
    SELECT COALESCE(sum(amount),0) INTO used FROM payment_line_allocations
      WHERE refund_id=NEW.refund_id AND id IS DISTINCT FROM NEW.id;
    IF refund.state <> 'settled' OR used+NEW.amount>refund.amount THEN
      RAISE EXCEPTION 'allocation exceeds settled refund' USING ERRCODE='check_violation';
    END IF;
    SELECT COALESCE(sum(CASE WHEN refund_id IS NULL THEN amount ELSE -amount END),0) INTO used
      FROM payment_line_allocations WHERE payment_id=NEW.payment_id AND invoice_line_id=NEW.invoice_line_id AND id IS DISTINCT FROM NEW.id;
    IF used<NEW.amount THEN RAISE EXCEPTION 'refund exceeds original payment allocation' USING ERRCODE='check_violation'; END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_line_allocations_payment_total BEFORE INSERT OR UPDATE ON payment_line_allocations
FOR EACH ROW EXECUTE FUNCTION enforce_payment_allocation_total();

CREATE FUNCTION enforce_refund_total() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE pay payments%ROWTYPE; used numeric;
BEGIN
  IF NEW.state NOT IN ('pending','settled') THEN RETURN NEW; END IF;
  SELECT * INTO pay FROM payments WHERE id=NEW.payment_id FOR UPDATE;
  SELECT COALESCE(sum(amount),0) INTO used FROM refunds
    WHERE payment_id=NEW.payment_id AND state IN ('pending','settled') AND id IS DISTINCT FROM NEW.id;
  IF pay.state<>'settled' OR used+NEW.amount>pay.amount THEN
    RAISE EXCEPTION 'refund exceeds settled payment' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER refunds_payment_total BEFORE INSERT OR UPDATE ON refunds
FOR EACH ROW EXECUTE FUNCTION enforce_refund_total();

CREATE FUNCTION enforce_purchase_fulfillment_total() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE
 line purchase_order_lines%ROWTYPE;
 used integer;
BEGIN
 SELECT * INTO line FROM purchase_order_lines WHERE id=NEW.line_id FOR UPDATE;
 IF line.id IS NULL THEN
   RAISE EXCEPTION 'purchase line missing' USING ERRCODE='check_violation';
 END IF;
 IF NEW.state IN ('active','pending') THEN
   SELECT COALESCE(sum(quantity),0) INTO used
   FROM purchase_fulfillments
   WHERE line_id=NEW.line_id
     AND state IN ('pending','active')
     AND id IS DISTINCT FROM NEW.id;
   IF used+NEW.quantity>line.quantity THEN
     RAISE EXCEPTION 'fulfillment exceeds purchase quantity'
       USING ERRCODE='check_violation';
   END IF;
 END IF;
 RETURN NEW;
END $$;

CREATE TRIGGER purchase_fulfillments_quantity
 BEFORE INSERT OR UPDATE OF line_id, quantity, state ON purchase_fulfillments
 FOR EACH ROW EXECUTE FUNCTION enforce_purchase_fulfillment_total();

CREATE FUNCTION enforce_funding_allocation_total() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE award funding_awards%ROWTYPE; used numeric;
BEGIN
  SELECT * INTO award FROM funding_awards WHERE id=NEW.award_id FOR UPDATE;
  SELECT COALESCE(sum(amount),0) INTO used FROM funding_allocations WHERE award_id=NEW.award_id AND id IS DISTINCT FROM NEW.id;
  IF NEW.amount<0 OR used+NEW.amount>award.amount THEN
    RAISE EXCEPTION 'allocation exceeds funding award' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER funding_allocations_award_total BEFORE INSERT OR UPDATE ON funding_allocations
FOR EACH ROW EXECUTE FUNCTION enforce_funding_allocation_total();

CREATE FUNCTION enforce_session_participant_context() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM class_sessions s JOIN class_enrollments e ON e.class_id=s.class_id
    WHERE s.id=NEW.session_id AND e.id=NEW.class_enrollment_id) THEN
    RAISE EXCEPTION 'participant belongs to another class' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER session_participants_context BEFORE INSERT OR UPDATE ON session_participants
FOR EACH ROW EXECUTE FUNCTION enforce_session_participant_context();

CREATE FUNCTION enforce_delivery_response() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE release_row session_activity_releases%ROWTYPE; run_row session_delivery_runs%ROWTYPE; learner uuid;
BEGIN
  SELECT * INTO release_row FROM session_activity_releases WHERE id=NEW.release_id;
  SELECT * INTO run_row FROM session_delivery_runs WHERE id=release_row.run_id;
  SELECT e.person_id INTO learner FROM session_participants sp JOIN class_enrollments e ON e.id=sp.class_enrollment_id
    WHERE sp.id=NEW.participant_id AND sp.session_id=run_row.session_id;
  IF learner IS NULL OR NEW.submitted_at<release_row.released_at OR
     (release_row.closed_at IS NOT NULL AND NEW.submitted_at>release_row.closed_at) OR
     (run_row.ended_at IS NOT NULL AND NEW.submitted_at>run_row.ended_at) OR
     (NOT NEW.assisted AND NEW.recorded_by<>learner) OR
     (NEW.assisted AND NOT EXISTS(SELECT 1 FROM session_staff WHERE session_id=run_row.session_id AND person_id=NEW.recorded_by)) THEN
    RAISE EXCEPTION 'invalid session response context' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER session_activity_responses_context BEFORE INSERT OR UPDATE ON session_activity_responses
FOR EACH ROW EXECUTE FUNCTION enforce_delivery_response();

CREATE FUNCTION preserve_issued_evidence() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'issued evidence is immutable; append a revision' USING ERRCODE='check_violation';
END $$;
CREATE TRIGGER assessment_results_immutable BEFORE UPDATE OR DELETE ON assessment_results
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();
CREATE TRIGGER assessment_item_scores_immutable BEFORE UPDATE OR DELETE ON assessment_item_scores
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();
CREATE TRIGGER assessment_result_score_pins_immutable BEFORE UPDATE OR DELETE ON assessment_result_score_pins
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();
CREATE TRIGGER academic_record_issuances_immutable BEFORE UPDATE OR DELETE ON academic_record_issuances
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();
CREATE TRIGGER academic_record_grade_pins_immutable BEFORE UPDATE OR DELETE ON academic_record_grade_pins
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();
CREATE TRIGGER submission_revisions_immutable BEFORE UPDATE OR DELETE ON submission_revisions
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();

-- Atomic reservation acceptance, with durable enrollment provenance.
CREATE FUNCTION guard_consumed_reservation() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.state='consumed' THEN RAISE EXCEPTION 'consumed reservation is immutable' USING ERRCODE='check_violation'; END IF;
    RETURN OLD;
  END IF;
  IF TG_OP='UPDATE' AND OLD.state='consumed' AND NEW IS DISTINCT FROM OLD THEN
    RAISE EXCEPTION 'consumed reservation is immutable' USING ERRCODE='check_violation';
  END IF;
  IF NEW.state='consumed' AND NOT EXISTS (
    SELECT 1 FROM waitlist_entries w JOIN registration_windows rw ON rw.id=w.window_id
    JOIN class_enrollments ce ON ce.id=NEW.class_enrollment_id
    WHERE w.id=NEW.waitlist_id AND w.person_id=ce.person_id
      AND rw.deployment_id=ce.deployment_id AND rw.class_id=ce.class_id
  ) THEN RAISE EXCEPTION 'reservation enrollment mismatch' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER seat_reservations_consumption BEFORE INSERT OR UPDATE OR DELETE ON seat_reservations
FOR EACH ROW EXECUTE FUNCTION guard_consumed_reservation();

CREATE FUNCTION claim_class_seat(p_reservation uuid, p_person uuid, p_enrollment uuid, p_class_enrollment uuid, p_credit_mode text)
RETURNS uuid LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE hold seat_reservations%ROWTYPE; entry waitlist_entries%ROWTYPE; win registration_windows%ROWTYPE;
  cls classes%ROWTYPE; dep deployments%ROWTYPE; at_time timestamptz:=transaction_timestamp();
BEGIN
  SELECT rw.* INTO win FROM seat_reservations sr JOIN waitlist_entries w ON w.id=sr.waitlist_id
    JOIN registration_windows rw ON rw.id=w.window_id WHERE sr.id=p_reservation;
  IF win.class_id IS NULL THEN RAISE EXCEPTION 'class-specific reservation required' USING ERRCODE='check_violation'; END IF;
  SELECT * INTO cls FROM classes WHERE id=win.class_id FOR UPDATE;
  SELECT * INTO hold FROM seat_reservations WHERE id=p_reservation FOR UPDATE;
  SELECT * INTO entry FROM waitlist_entries WHERE id=hold.waitlist_id FOR UPDATE;
  SELECT * INTO win FROM registration_windows WHERE id=entry.window_id FOR SHARE;
  SELECT * INTO dep FROM deployments WHERE id=cls.deployment_id FOR SHARE;
  IF entry.person_id IS DISTINCT FROM p_person OR win.class_id IS DISTINCT FROM cls.id THEN
    RAISE EXCEPTION 'reservation belongs to another learner or class' USING ERRCODE='check_violation';
  END IF;
  IF hold.state='consumed' THEN
    IF hold.class_enrollment_id=p_class_enrollment AND EXISTS (SELECT 1 FROM class_enrollments ce WHERE ce.id=p_class_enrollment AND ce.enrollment_id=p_enrollment AND ce.credit_mode=p_credit_mode)
      THEN RETURN hold.class_enrollment_id; END IF;
    RAISE EXCEPTION 'reservation already consumed' USING ERRCODE='check_violation';
  END IF;
  IF hold.state<>'held' OR hold.expires_at<=at_time OR entry.state<>'offered' THEN
    RAISE EXCEPTION 'reservation is not claimable' USING ERRCODE='check_violation';
  END IF;
  IF cls.state<>'active' OR dep.state<>'active' OR (cls.ends_at IS NOT NULL AND cls.ends_at<=at_time)
    OR (dep.ends_at IS NOT NULL AND dep.ends_at<=at_time)
    OR NOT EXISTS (SELECT 1 FROM enrollments e WHERE e.id=p_enrollment AND e.person_id=p_person AND e.deployment_id=dep.id
      AND e.state IN ('pending','active') AND e.starts_at<=at_time AND (e.ends_at IS NULL OR e.ends_at>at_time)) THEN
    RAISE EXCEPTION 'class or enrollment is unavailable' USING ERRCODE='check_violation';
  END IF;
  -- Release the hold inside the same locked transaction before inserting the roster row.
  -- Any failure rolls back the release, enrollment and waitlist transition together.
  UPDATE seat_reservations SET state='released' WHERE id=hold.id;
  INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
    VALUES(p_class_enrollment,cls.id,p_enrollment,p_person,'active',p_credit_mode,at_time,dep.id,dep.operation_id);
  UPDATE seat_reservations SET state='consumed',class_enrollment_id=p_class_enrollment WHERE id=hold.id;
  UPDATE waitlist_entries SET state='accepted' WHERE id=entry.id;
  RETURN p_class_enrollment;
END $$;
REVOKE ALL ON FUNCTION claim_class_seat(uuid,uuid,uuid,uuid,text) FROM PUBLIC;

CREATE FUNCTION guard_auth_context() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE sess auth_sessions%ROWTYPE; grant_row account_person_grants%ROWTYPE;
BEGIN
  SELECT * INTO sess FROM auth_sessions WHERE id=NEW.session_id FOR SHARE;
  SELECT * INTO grant_row FROM account_person_grants WHERE id=NEW.representation_grant_id;
  IF NEW.valid_from<sess.authenticated_at OR NEW.valid_from>=sess.expires_at
    OR (sess.revoked_at IS NOT NULL AND NEW.valid_from>=sess.revoked_at)
    OR (NEW.mode='self' AND (NEW.represented_person_id<>sess.actor_person_id OR NEW.representation_grant_id<>sess.self_grant_id))
    OR NEW.valid_from<grant_row.valid_from OR (grant_row.valid_to IS NOT NULL AND NEW.valid_from>=grant_row.valid_to)
    OR (grant_row.revoked_at IS NOT NULL AND NEW.valid_from>=grant_row.revoked_at)
  THEN RAISE EXCEPTION 'invalid authentication context' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER auth_session_contexts_validity BEFORE INSERT OR UPDATE OF valid_from,mode,representation_grant_id,represented_person_id ON auth_session_contexts
FOR EACH ROW EXECUTE FUNCTION guard_auth_context();

CREATE FUNCTION guard_delivery_run() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE sess class_sessions%ROWTYPE;
BEGIN
  SELECT * INTO sess FROM class_sessions WHERE id=NEW.session_id FOR UPDATE;
  IF NEW.state='running' AND (sess.state<>'in_progress' OR NEW.started_at IS NULL OR NEW.ended_at IS NOT NULL
    OR NOT EXISTS(SELECT 1 FROM session_staff WHERE session_id=NEW.session_id AND person_id=NEW.facilitator_id)
    OR EXISTS(SELECT 1 FROM session_delivery_runs WHERE session_id=NEW.session_id AND state='running' AND id<>NEW.id)) THEN
    RAISE EXCEPTION 'invalid or duplicate running delivery' USING ERRCODE='check_violation';
  END IF;
  IF NEW.state='ended' AND (NEW.started_at IS NULL OR NEW.ended_at IS NULL OR NEW.ended_at<NEW.started_at) THEN
    RAISE EXCEPTION 'invalid delivery end' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER session_delivery_runs_lifecycle BEFORE INSERT OR UPDATE ON session_delivery_runs
FOR EACH ROW EXECUTE FUNCTION guard_delivery_run();

CREATE FUNCTION guard_device_connection() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE dr session_delivery_runs%ROWTYPE;
BEGIN
  SELECT * INTO dr FROM session_delivery_runs WHERE id=NEW.run_id FOR SHARE;
  IF TG_OP='UPDATE' THEN
    IF (to_jsonb(NEW)-'disconnected_at') IS DISTINCT FROM (to_jsonb(OLD)-'disconnected_at')
      OR (OLD.disconnected_at IS NOT NULL AND NEW.disconnected_at IS DISTINCT FROM OLD.disconnected_at)
      OR (NEW.disconnected_at IS NOT NULL AND NEW.disconnected_at<NEW.connected_at)
      OR (dr.ended_at IS NOT NULL AND (NEW.disconnected_at IS NULL OR NEW.disconnected_at>dr.ended_at))
    THEN RAISE EXCEPTION 'invalid device connection closure' USING ERRCODE='check_violation'; END IF;
    RETURN NEW;
  END IF;
  IF NOT EXISTS(SELECT 1 FROM session_participants sp WHERE sp.id=NEW.participant_id AND sp.session_id=dr.session_id)
    OR NEW.connected_at<dr.started_at OR (NEW.disconnected_at IS NOT NULL AND NEW.disconnected_at<NEW.connected_at)
    OR (TG_OP='INSERT' AND dr.state<>'running')
    OR (dr.ended_at IS NOT NULL AND (NEW.disconnected_at IS NULL OR NEW.disconnected_at>dr.ended_at))
    OR ((NEW.registered_device_id IS NULL)<>(NEW.device_policy_id IS NULL))
    OR (NEW.registered_device_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM site_device_registrations dev JOIN site_device_policies pol ON pol.site_id=dev.site_id
      JOIN class_sessions cs ON cs.id=dr.session_id JOIN classes c ON c.id=cs.class_id
      JOIN deployments dp ON dp.id=c.deployment_id JOIN operation_sites os ON os.operation_id=dp.operation_id AND os.site_id=dev.site_id
      WHERE dev.id=NEW.registered_device_id AND pol.id=NEW.device_policy_id AND dev.state='active'
        AND pol.valid_from<=NEW.connected_at AND (pol.valid_to IS NULL OR pol.valid_to>NEW.connected_at)
        AND os.valid_from<=NEW.connected_at AND (os.valid_to IS NULL OR os.valid_to>NEW.connected_at)
        AND pol.allowed_categories ? dev.category
    )) THEN RAISE EXCEPTION 'invalid delivery device connection' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER session_device_connections_context BEFORE INSERT OR UPDATE ON session_device_connections
FOR EACH ROW EXECUTE FUNCTION guard_device_connection();

CREATE FUNCTION close_delivery_connections() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
  IF NEW.state IN ('ended','cancelled') AND OLD.state='running' THEN
    IF NEW.ended_at IS NULL THEN RAISE EXCEPTION 'delivery closure requires end time' USING ERRCODE='check_violation'; END IF;
    UPDATE session_device_connections SET disconnected_at=NEW.ended_at WHERE run_id=NEW.id AND disconnected_at IS NULL;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER session_delivery_runs_close_devices AFTER UPDATE OF state ON session_delivery_runs
FOR EACH ROW EXECUTE FUNCTION close_delivery_connections();

-- Finalized Gradebook evidence is immutable; the one-way publication timestamp is
-- the only permitted update. Corrections append a new revision.
CREATE FUNCTION guard_finalized_evaluation_revision() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF OLD.state='finalized' THEN
  IF TG_OP='DELETE' THEN RAISE EXCEPTION 'finalized grade revision is immutable' USING ERRCODE='check_violation'; END IF;
  IF (to_jsonb(NEW)-'released_at') IS DISTINCT FROM (to_jsonb(OLD)-'released_at')
   OR (OLD.released_at IS NOT NULL AND NEW.released_at IS DISTINCT FROM OLD.released_at)
  THEN RAISE EXCEPTION 'finalized grade revision is immutable' USING ERRCODE='check_violation'; END IF;
 END IF;
 RETURN CASE WHEN TG_OP='DELETE' THEN OLD ELSE NEW END;
END $$;
CREATE TRIGGER evaluation_revisions_immutable BEFORE UPDATE OR DELETE ON evaluation_revisions
FOR EACH ROW EXECUTE FUNCTION guard_finalized_evaluation_revision();

-- Delivery evidence belongs to the actual run and remains append-only.
CREATE FUNCTION enforce_delivery_control_context() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE r session_delivery_runs%ROWTYPE;
BEGIN
 SELECT * INTO r FROM session_delivery_runs WHERE id=NEW.run_id FOR UPDATE;
 IF r.id IS NULL OR r.state<>'running' OR NEW.occurred_at<r.started_at OR NEW.sequence<1
 OR (NEW.position_seconds IS NOT NULL AND NEW.position_seconds<0)
 OR NOT EXISTS(SELECT 1 FROM session_staff WHERE session_id=r.session_id AND person_id=NEW.actor_id)
 THEN RAISE EXCEPTION 'invalid delivery control context' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER session_control_events_context BEFORE INSERT ON session_control_events
FOR EACH ROW EXECUTE FUNCTION enforce_delivery_control_context();
CREATE TRIGGER session_control_events_immutable BEFORE UPDATE OR DELETE ON session_control_events
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();
CREATE FUNCTION enforce_delivery_presence_context() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE r session_delivery_runs%ROWTYPE;
BEGIN
 SELECT * INTO r FROM session_delivery_runs WHERE id=NEW.run_id FOR SHARE;
 IF r.id IS NULL OR NEW.occurred_at<r.started_at OR (r.ended_at IS NOT NULL AND NEW.occurred_at>r.ended_at)
 OR NOT EXISTS(SELECT 1 FROM session_participants WHERE id=NEW.participant_id AND session_id=r.session_id)
 OR NOT EXISTS(SELECT 1 FROM session_staff WHERE session_id=r.session_id AND person_id=NEW.asserted_by)
 THEN RAISE EXCEPTION 'invalid delivery presence evidence' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER session_presence_evidence_context BEFORE INSERT ON session_presence_evidence
FOR EACH ROW EXECUTE FUNCTION enforce_delivery_presence_context();
CREATE TRIGGER session_presence_evidence_immutable BEFORE UPDATE OR DELETE ON session_presence_evidence
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();
CREATE TRIGGER session_activity_responses_immutable BEFORE UPDATE OR DELETE ON session_activity_responses
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();

-- Fixed-form scoring evidence must be internally consistent at commit.
CREATE FUNCTION check_assessment_score_range() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE m numeric; a assessment_attempts%ROWTYPE;
BEGIN
 SELECT * INTO a FROM assessment_attempts WHERE id=NEW.attempt_id;
 SELECT max_points INTO m FROM assessment_attempt_items WHERE id=NEW.attempt_item_id AND attempt_id=a.id;
 IF m IS NULL OR NEW.points<0 OR NEW.points>m OR NEW.revision<1 OR a.state NOT IN ('submitted','evaluated')
 OR NEW.scored_at<a.submitted_at THEN RAISE EXCEPTION 'assessment score outside submitted item bounds' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assessment_item_scores_range BEFORE INSERT ON assessment_item_scores
FOR EACH ROW EXECUTE FUNCTION check_assessment_score_range();

CREATE FUNCTION check_fixed_form_result() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE rid uuid; r assessment_results%ROWTYPE; actual_points numeric; maximum numeric; pin_count integer; item_count integer; fixed_form boolean;
BEGIN
 IF TG_TABLE_NAME='assessment_results' THEN rid:=NEW.id; ELSE rid:=NEW.result_id; END IF;
 SELECT * INTO r FROM assessment_results WHERE id=rid;
 SELECT COALESCE(sum(ai.max_points),0),count(*),COALESCE(bool_and(ai.version_item_id IS NOT NULL),false)
 INTO maximum,item_count,fixed_form FROM assessment_attempt_items ai WHERE ai.attempt_id=r.attempt_id;
 IF NOT fixed_form THEN RETURN NEW; END IF;
 SELECT COALESCE(sum(s.points),0),count(*) INTO actual_points,pin_count FROM assessment_result_score_pins p
 JOIN assessment_item_scores s ON s.id=p.item_score_id WHERE p.result_id=r.id;
 IF r.points<>actual_points OR r.max_points<>maximum OR pin_count<>item_count OR item_count=0
 THEN RAISE EXCEPTION 'fixed-form result does not match pinned score evidence' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER assessment_results_score_basis AFTER INSERT ON assessment_results
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_fixed_form_result();
CREATE CONSTRAINT TRIGGER assessment_result_score_pins_basis AFTER INSERT ON assessment_result_score_pins
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION check_fixed_form_result();

CREATE FUNCTION guard_assessment_response_context() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE a assessment_attempts%ROWTYPE;
BEGIN
 SELECT * INTO a FROM assessment_attempts WHERE id=NEW.attempt_id FOR UPDATE;
 IF a.state<>'started' OR NEW.recorded_at<a.started_at OR NEW.revision<1
 THEN RAISE EXCEPTION 'assessment response requires started attempt' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assessment_responses_open_attempt BEFORE INSERT ON assessment_responses
FOR EACH ROW EXECUTE FUNCTION guard_assessment_response_context();
CREATE TRIGGER assessment_responses_immutable BEFORE UPDATE OR DELETE ON assessment_responses
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();

-- Academic records may adopt an exact grade outcome, never an unrelated learner's
-- outcome or a noncredit result. Historical issued grades remain intact.
CREATE FUNCTION guard_official_grade_context() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'official grade evidence is immutable' USING ERRCODE='check_violation'; END IF;
 IF TG_OP='UPDATE' THEN
  IF (to_jsonb(NEW)-'is_current') IS DISTINCT FROM (to_jsonb(OLD)-'is_current') OR NOT OLD.is_current OR NEW.is_current
  THEN RAISE EXCEPTION 'official grade evidence is immutable' USING ERRCODE='check_violation'; END IF;
  RETURN NEW;
 END IF;
 IF NOT EXISTS(SELECT 1 FROM academic_student_records sr JOIN class_enrollments ce ON ce.person_id=sr.person_id
 JOIN class_outcomes co ON co.class_enrollment_id=ce.id
 WHERE sr.id=NEW.student_record_id AND sr.institution_id=NEW.issuer_id AND ce.id=NEW.class_enrollment_id
 AND ce.credit_mode='credit' AND co.id=NEW.outcome_id AND co.kind='grade' AND co.is_current AND co.result=NEW.result)
 OR (NEW.term_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM academic_terms t JOIN academic_years y ON y.id=t.year_id WHERE t.id=NEW.term_id AND y.operation_id=NEW.operation_id))
 THEN RAISE EXCEPTION 'official grade context mismatch' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER official_academic_grades_context BEFORE INSERT OR UPDATE OR DELETE ON official_academic_grades
FOR EACH ROW EXECUTE FUNCTION guard_official_grade_context();
CREATE FUNCTION guard_academic_pin_context() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM academic_record_issuances i JOIN official_academic_grades g
 ON g.student_record_id=i.student_record_id AND g.issuer_id=i.issuer_id AND g.operation_id=i.operation_id
 WHERE i.id=NEW.issuance_id AND g.id=NEW.grade_id)
 THEN RAISE EXCEPTION 'academic issuance pin context mismatch' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER academic_record_grade_pins_context BEFORE INSERT ON academic_record_grade_pins
FOR EACH ROW EXECUTE FUNCTION guard_academic_pin_context();
CREATE FUNCTION guard_credit_award_context() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE g official_academic_grades%ROWTYPE;
BEGIN
 IF NEW.credits<0 OR (NEW.grade_id IS NULL)=(NEW.recognition_id IS NULL) THEN
 RAISE EXCEPTION 'credit requires one qualifying source' USING ERRCODE='check_violation'; END IF;
 IF NEW.grade_id IS NOT NULL THEN
 SELECT * INTO g FROM official_academic_grades WHERE id=NEW.grade_id FOR UPDATE;
 IF g.id IS NULL OR g.student_record_id<>NEW.student_record_id OR g.issuer_id<>NEW.issuer_id OR g.operation_id<>NEW.operation_id
 OR NOT g.is_current OR NOT EXISTS(SELECT 1 FROM class_grade_checkpoints WHERE id=g.grade_checkpoint_id AND kind='final')
 OR EXISTS(SELECT 1 FROM credit_awards ca JOIN official_academic_grades prior ON prior.id=ca.grade_id
 WHERE ca.student_record_id=g.student_record_id AND prior.class_enrollment_id=g.class_enrollment_id AND prior.grade_checkpoint_id=g.grade_checkpoint_id)
 THEN RAISE EXCEPTION 'credit award source invalid or already awarded' USING ERRCODE='check_violation'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER credit_awards_context BEFORE INSERT ON credit_awards
FOR EACH ROW EXECUTE FUNCTION guard_credit_award_context();
CREATE TRIGGER credit_awards_immutable BEFORE UPDATE OR DELETE ON credit_awards
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();

-- Serialize each benefit ledger at its parent; do not count held units twice.
CREATE FUNCTION guard_benefit_entry() RETURNS trigger LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE b learner_benefits%ROWTYPE; prior learner_benefit_entries%ROWTYPE; used numeric; delta numeric;
BEGIN
 SELECT * INTO b FROM learner_benefits WHERE id=NEW.benefit_id FOR UPDATE;
 IF b.id IS NULL OR (NEW.enrollment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM enrollments e WHERE e.id=NEW.enrollment_id AND e.person_id=b.person_id))
 THEN RAISE EXCEPTION 'benefit learner mismatch' USING ERRCODE='check_violation'; END IF;
 IF NEW.kind IN ('reserve','consume') AND (
 NEW.occurred_at<b.valid_from OR (b.valid_to IS NOT NULL AND NEW.occurred_at>=b.valid_to)
 OR (b.entitlement_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM entitlements e WHERE e.id=b.entitlement_id AND e.state='active' AND e.valid_from<=NEW.occurred_at AND (e.valid_to IS NULL OR e.valid_to>NEW.occurred_at) AND e.person_id=b.person_id))
 OR (b.award_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM funding_awards a WHERE a.id=b.award_id AND a.state='active' AND a.valid_from<=NEW.occurred_at AND (a.valid_to IS NULL OR a.valid_to>NEW.occurred_at)))
 ) THEN RAISE EXCEPTION 'benefit not effective' USING ERRCODE='check_violation'; END IF;
 IF NEW.predecessor_id IS NOT NULL THEN
 SELECT * INTO prior FROM learner_benefit_entries WHERE id=NEW.predecessor_id AND benefit_id=b.id;
 IF prior.id IS NULL OR NEW.occurred_at<prior.occurred_at OR NEW.enrollment_id IS DISTINCT FROM prior.enrollment_id
 OR NOT ((NEW.kind IN ('consume','release') AND prior.kind='reserve') OR (NEW.kind='reverse' AND prior.kind='consume'))
 THEN RAISE EXCEPTION 'invalid benefit predecessor' USING ERRCODE='check_violation'; END IF;
 SELECT COALESCE(sum(quantity),0) INTO used FROM learner_benefit_entries WHERE predecessor_id=prior.id;
 IF used+NEW.quantity>prior.quantity THEN RAISE EXCEPTION 'benefit predecessor exhausted' USING ERRCODE='check_violation'; END IF;
 ELSIF NEW.kind IN ('release','reverse') THEN RAISE EXCEPTION 'benefit predecessor required' USING ERRCODE='check_violation'; END IF;
 delta:=CASE WHEN NEW.kind='reserve' OR (NEW.kind='consume' AND NEW.predecessor_id IS NULL) THEN NEW.quantity
 WHEN NEW.kind IN ('release','reverse') THEN -NEW.quantity
 WHEN NEW.kind='adjust' AND NEW.adjustment_direction='decrease' THEN NEW.quantity
 WHEN NEW.kind='adjust' AND NEW.adjustment_direction='increase' THEN -NEW.quantity ELSE 0 END;
 -- Include all posted entries, not a caller-selected historical cutoff.
 IF learner_benefit_remaining(b.id,'infinity'::timestamptz)-delta<0
 THEN RAISE EXCEPTION 'benefit balance exhausted' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER learner_benefit_entries_balance BEFORE INSERT ON learner_benefit_entries
FOR EACH ROW EXECUTE FUNCTION guard_benefit_entry();
CREATE TRIGGER learner_benefit_entries_immutable BEFORE UPDATE OR DELETE ON learner_benefit_entries
FOR EACH ROW EXECUTE FUNCTION preserve_issued_evidence();

-- security.sql
-- Read-only resource policies for the application reader. Business writes require
-- separately authorized commands; no generic INSERT/UPDATE/DELETE grants.
-- The actor GUC is a trusted-service assertion, NOT an end-user authentication boundary.
-- Never expose this database role or arbitrary SQL to end users.
CREATE SCHEMA IF NOT EXISTS becomuna_auth;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_app') THEN
    CREATE ROLE becomuna_app NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
  END IF;
END $$;
CREATE FUNCTION becomuna_auth.actor() RETURNS uuid LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN COALESCE(current_setting('becomuna.actor_person_id',true),'') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
    THEN current_setting('becomuna.actor_person_id',true)::uuid ELSE NULL END
$$;
CREATE FUNCTION becomuna_auth.scope_matches(p_scope uuid,p_operation uuid,p_deployment uuid,p_class uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM entity_refs s WHERE s.id=p_scope AND
   (s.class_id=p_class OR s.deployment_id=p_deployment OR s.operation_id=p_operation
    OR s.organization_id=(SELECT operator_id FROM operations WHERE id=p_operation)))
$$;
CREATE FUNCTION becomuna_auth.effective_grant(p_subject uuid,p_operation uuid,p_deployment uuid,p_class uuid,p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(
   SELECT 1 FROM individual_access_grants g
   JOIN role_assignments ra ON ra.id=g.role_assignment_id AND ra.person_id=g.grantee_id
   JOIN role_permissions rp ON rp.role_id=ra.role_id AND rp.permission_id=g.permission_id
   JOIN permissions perm ON perm.id=g.permission_id
   WHERE g.subject_id=p_subject AND g.grantee_id=becomuna_auth.actor() AND perm.code=p_permission
     AND g.revoked_at IS NULL AND g.valid_from<=now() AND g.valid_to>now()
     AND ra.revoked_at IS NULL AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
     AND becomuna_auth.scope_matches(g.scope_id,p_operation,p_deployment,p_class)
     AND becomuna_auth.scope_matches(ra.scope_id,p_operation,p_deployment,p_class)
     AND (
       (g.basis='consent' AND EXISTS(SELECT 1 FROM consents c JOIN consent_scopes cs ON cs.id=c.consent_scope_id
         WHERE c.id=g.consent_id AND c.subject_id=g.subject_id AND c.purpose=g.purpose AND cs.purpose=g.purpose
           AND c.is_current AND c.decision='granted' AND c.recorded_at<=now() AND (c.expires_at IS NULL OR c.expires_at>now())
           AND cs.controller_id=(SELECT operator_id FROM operations WHERE id=p_operation)
           AND (cs.recipient_id IS NULL OR cs.recipient_id=(SELECT operator_id FROM operations WHERE id=p_operation))
           AND (cs.scope_id IS NULL OR becomuna_auth.scope_matches(cs.scope_id,p_operation,p_deployment,p_class))))
       OR (g.basis='guardian_authority' AND EXISTS(SELECT 1 FROM guardian_authorities ga
         WHERE ga.id=g.guardian_authority_id AND ga.guardian_id=g.grantee_id AND ga.dependent_id=g.subject_id
           AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now()) AND ga.revoked_at IS NULL))
       OR (g.basis IN ('statutory','institutional_duty','emergency') AND g.evidence_id IS NOT NULL)
     )
 )
$$;
CREATE FUNCTION becomuna_auth.can_read_subject(subject uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT COALESCE(subject=becomuna_auth.actor(),false)
$$;
CREATE FUNCTION becomuna_auth.can_read_resource(p_subject uuid,p_operation uuid,p_deployment uuid,p_class uuid,p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT COALESCE(p_subject=becomuna_auth.actor(),false) OR
   becomuna_auth.effective_grant(p_subject,p_operation,p_deployment,p_class,p_permission)
$$;
CREATE FUNCTION becomuna_auth.can_read_learner(subject uuid,operation uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_resource(subject,operation,NULL,NULL,'read_learner')
$$;
CREATE FUNCTION becomuna_auth.can_read_deployment_person(subject uuid,deployment uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_resource(subject,d.operation_id,d.id,NULL,'read_learner') FROM deployments d WHERE d.id=deployment
$$;
CREATE FUNCTION becomuna_auth.can_read_class_enrollment(enrollment uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_resource(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_learner') FROM class_enrollments ce WHERE ce.id=enrollment
$$;
CREATE FUNCTION becomuna_auth.can_read_class_enrollment_permission(enrollment uuid,p_permission text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_resource(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,p_permission) FROM class_enrollments ce WHERE ce.id=enrollment
$$;
CREATE FUNCTION becomuna_auth.can_read_benefit(benefit uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_subject(b.person_id) FROM learner_benefits b WHERE b.id=benefit
$$;
CREATE FUNCTION becomuna_auth.can_read_presence(subject uuid,enrollment uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_resource(subject,d.operation_id,d.id,NULL,'read_presence') FROM enrollments e JOIN deployments d ON d.id=e.deployment_id WHERE e.id=enrollment AND e.person_id=subject
$$;
CREATE FUNCTION becomuna_auth.can_read_invoice(invoice uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE inv invoices%ROWTYPE;
BEGIN
  SELECT * INTO inv FROM invoices WHERE id=invoice;
  IF NOT FOUND THEN RETURN false; END IF;
  IF inv.payer_person_id IS NOT NULL AND inv.payer_person_id=becomuna_auth.actor() THEN RETURN true; END IF;
  IF inv.payer_person_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM operations o
    WHERE o.operator_id=inv.issuer_id
      AND becomuna_auth.effective_grant(inv.payer_person_id,o.id,NULL,NULL,'read_finance')
  ) THEN RETURN true; END IF;
  IF inv.payer_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM operations o
    WHERE o.operator_id IN (inv.issuer_id,inv.payer_id)
      AND becomuna_auth.has_role_permission(o.id,NULL,NULL,'read_finance')
  ) THEN RETURN true; END IF;
  RETURN false;
END $$;
CREATE FUNCTION becomuna_auth.can_read_obligation(obligation uuid) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE ob financial_obligations%ROWTYPE;
BEGIN
  SELECT * INTO ob FROM financial_obligations WHERE id=obligation;
  IF NOT FOUND THEN RETURN false; END IF;
  IF ob.payer_person_id IS NOT NULL AND ob.payer_person_id=becomuna_auth.actor() THEN RETURN true; END IF;
  IF ob.payer_person_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM operations o
    WHERE o.operator_id=ob.issuer_id
      AND becomuna_auth.effective_grant(ob.payer_person_id,o.id,NULL,NULL,'read_finance')
  ) THEN RETURN true; END IF;
  IF ob.payer_organization_id IS NOT NULL AND EXISTS (
    SELECT 1 FROM operations o
    WHERE o.operator_id IN (ob.issuer_id,ob.payer_organization_id)
      AND becomuna_auth.has_role_permission(o.id,NULL,NULL,'read_finance')
  ) THEN RETURN true; END IF;
  RETURN false;
END $$;
CREATE FUNCTION becomuna_auth.can_read_attendance(participant uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_class_enrollment(sp.class_enrollment_id) FROM session_participants sp WHERE sp.id=participant
$$;
CREATE FUNCTION becomuna_auth.can_read_student_record(student_record uuid,operation uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_resource(r.person_id,operation,NULL,NULL,'read_academic_record') FROM academic_student_records r WHERE r.id=student_record
$$;
CREATE FUNCTION becomuna_auth.can_read_auth_session(p_session uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_subject(s.actor_person_id) FROM auth_sessions s WHERE s.id=p_session
$$;
CREATE FUNCTION becomuna_auth.can_read_submission(p_submission uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_class_enrollment_permission(ar.class_enrollment_id,'read_submission')
 FROM submissions s JOIN assignment_recipients ar ON ar.id=s.recipient_id WHERE s.id=p_submission
$$;
CREATE FUNCTION becomuna_auth.can_read_recipient(p_recipient uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_class_enrollment_permission(ar.class_enrollment_id,'read_submission') FROM assignment_recipients ar WHERE ar.id=p_recipient
$$;
CREATE FUNCTION becomuna_auth.can_read_assessment(p_attempt uuid,p_raw boolean) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT CASE WHEN p_raw AND a.purpose='formative' THEN becomuna_auth.can_read_subject(ce.person_id)
   ELSE becomuna_auth.can_read_resource(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_assessment') END
 FROM assessment_attempts a JOIN class_enrollments ce ON ce.id=a.class_enrollment_id WHERE a.id=p_attempt
$$;
CREATE FUNCTION becomuna_auth.can_read_result(p_result uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_assessment(r.attempt_id,false) FROM assessment_results r WHERE r.id=p_result
$$;
CREATE FUNCTION becomuna_auth.can_read_issuance(p_issuance uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_read_student_record(i.student_record_id,i.operation_id) FROM academic_record_issuances i WHERE i.id=p_issuance
$$;
CREATE FUNCTION becomuna_auth.can_read_evaluation(p_enrollment uuid,p_released timestamptz) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT (ce.person_id=becomuna_auth.actor() AND p_released IS NOT NULL AND p_released<=now())
   OR becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_gradebook')
 FROM class_enrollments ce WHERE ce.id=p_enrollment
$$;
CREATE FUNCTION becomuna_auth.can_read_conference(p_booking uuid,p_private boolean) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT (NOT p_private AND (b.booker_id=becomuna_auth.actor() OR b.learner_id=becomuna_auth.actor()))
   OR s.organizer_id=becomuna_auth.actor()
 FROM conference_bookings b JOIN conference_slots sl ON sl.id=b.slot_id JOIN conference_series s ON s.id=sl.series_id WHERE b.id=p_booking
$$;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA becomuna_auth FROM PUBLIC;
GRANT USAGE ON SCHEMA becomuna_auth TO becomuna_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA becomuna_auth TO becomuna_app;
-- Decision helpers taking arbitrary identifiers are trusted command-service interfaces.
-- The invoice helper checks the same payer boundary as direct invoice reads.
CREATE FUNCTION becomuna_auth.invoice_balance(p_line uuid)
RETURNS TABLE(line_amount numeric,allocated numeric,outstanding numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT b.* FROM invoice_lines l CROSS JOIN LATERAL invoice_line_balance(l.id) b
 WHERE l.id=p_line AND becomuna_auth.can_read_invoice(l.invoice_id)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.invoice_balance(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.invoice_balance(uuid) TO becomuna_app;

ALTER TABLE person_operation_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE person_operation_profiles FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON person_operation_profiles FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_learner(person_id,operation_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON person_operation_profiles FROM becomuna_app;
GRANT SELECT ON person_operation_profiles TO becomuna_app;

ALTER TABLE enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE enrollments FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON enrollments FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_deployment_person(person_id,deployment_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON enrollments FROM becomuna_app;
GRANT SELECT ON enrollments TO becomuna_app;

ALTER TABLE class_enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE class_enrollments FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON class_enrollments FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_resource(person_id,operation_id,deployment_id,class_id,'read_learner'));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON class_enrollments FROM becomuna_app;
GRANT SELECT ON class_enrollments TO becomuna_app;

ALTER TABLE class_outcomes ENABLE ROW LEVEL SECURITY;
ALTER TABLE class_outcomes FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON class_outcomes FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_class_enrollment(class_enrollment_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON class_outcomes FROM becomuna_app;
GRANT SELECT ON class_outcomes TO becomuna_app;

ALTER TABLE learner_study_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE learner_study_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON learner_study_sessions FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_class_enrollment(class_enrollment_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON learner_study_sessions FROM becomuna_app;
GRANT SELECT ON learner_study_sessions TO becomuna_app;

ALTER TABLE learner_benefits ENABLE ROW LEVEL SECURITY;
ALTER TABLE learner_benefits FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON learner_benefits FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_subject(person_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON learner_benefits FROM becomuna_app;
GRANT SELECT ON learner_benefits TO becomuna_app;

ALTER TABLE learner_benefit_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE learner_benefit_entries FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON learner_benefit_entries FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_benefit(benefit_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON learner_benefit_entries FROM becomuna_app;
GRANT SELECT ON learner_benefit_entries TO becomuna_app;

ALTER TABLE physical_presence ENABLE ROW LEVEL SECURITY;
ALTER TABLE physical_presence FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON physical_presence FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_presence(person_id,enrollment_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON physical_presence FROM becomuna_app;
GRANT SELECT ON physical_presence TO becomuna_app;

ALTER TABLE official_academic_grades ENABLE ROW LEVEL SECURITY;
ALTER TABLE official_academic_grades FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON official_academic_grades FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_student_record(student_record_id,operation_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON official_academic_grades FROM becomuna_app;
GRANT SELECT ON official_academic_grades TO becomuna_app;

ALTER TABLE academic_student_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE academic_student_records FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON academic_student_records FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_subject(person_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON academic_student_records FROM becomuna_app;
GRANT SELECT ON academic_student_records TO becomuna_app;

ALTER TABLE auth_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON auth_sessions FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_subject(actor_person_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON auth_sessions FROM becomuna_app;
GRANT SELECT ON auth_sessions TO becomuna_app;

ALTER TABLE auth_session_contexts ENABLE ROW LEVEL SECURITY;
ALTER TABLE auth_session_contexts FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON auth_session_contexts FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_auth_session(session_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON auth_session_contexts FROM becomuna_app;
GRANT SELECT ON auth_session_contexts TO becomuna_app;

ALTER TABLE learner_activity_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE learner_activity_events FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON learner_activity_events FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_class_enrollment(class_enrollment_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON learner_activity_events FROM becomuna_app;
GRANT SELECT ON learner_activity_events TO becomuna_app;

ALTER TABLE session_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_attendance FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON session_attendance FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_attendance(participant_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON session_attendance FROM becomuna_app;
GRANT SELECT ON session_attendance TO becomuna_app;

ALTER TABLE invoices ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoices FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON invoices FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_invoice(id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON invoices FROM becomuna_app;
GRANT SELECT ON invoices TO becomuna_app;

ALTER TABLE invoice_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE invoice_lines FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON invoice_lines FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_invoice(invoice_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON invoice_lines FROM becomuna_app;
GRANT SELECT ON invoice_lines TO becomuna_app;

ALTER TABLE payment_line_allocations ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_line_allocations FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON payment_line_allocations FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_invoice(invoice_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON payment_line_allocations FROM becomuna_app;
GRANT SELECT ON payment_line_allocations TO becomuna_app;

ALTER TABLE financial_obligations ENABLE ROW LEVEL SECURITY;
ALTER TABLE financial_obligations FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON financial_obligations FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_obligation(id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON financial_obligations FROM becomuna_app;
GRANT SELECT ON financial_obligations TO becomuna_app;

ALTER TABLE session_participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_participants FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON session_participants FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_class_enrollment(class_enrollment_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON session_participants FROM becomuna_app;
GRANT SELECT ON session_participants TO becomuna_app;

ALTER TABLE assignment_recipients ENABLE ROW LEVEL SECURITY;
ALTER TABLE assignment_recipients FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON assignment_recipients FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_class_enrollment_permission(class_enrollment_id,'read_submission'));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON assignment_recipients FROM becomuna_app;
GRANT SELECT ON assignment_recipients TO becomuna_app;

ALTER TABLE submissions ENABLE ROW LEVEL SECURITY;
ALTER TABLE submissions FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON submissions FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_recipient(recipient_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON submissions FROM becomuna_app;
GRANT SELECT ON submissions TO becomuna_app;

ALTER TABLE submission_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE submission_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON submission_revisions FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_submission(submission_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON submission_revisions FROM becomuna_app;
GRANT SELECT ON submission_revisions TO becomuna_app;

ALTER TABLE evaluations ENABLE ROW LEVEL SECURITY;
ALTER TABLE evaluations FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON evaluations FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_class_enrollment_permission(class_enrollment_id,'read_gradebook'));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON evaluations FROM becomuna_app;
GRANT SELECT ON evaluations TO becomuna_app;

ALTER TABLE evaluation_revisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE evaluation_revisions FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON evaluation_revisions FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_evaluation(class_enrollment_id,released_at));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON evaluation_revisions FROM becomuna_app;
GRANT SELECT ON evaluation_revisions TO becomuna_app;

ALTER TABLE assessment_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_attempts FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON assessment_attempts FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_assessment(id,false));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON assessment_attempts FROM becomuna_app;
GRANT SELECT ON assessment_attempts TO becomuna_app;

ALTER TABLE assessment_attempt_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_attempt_items FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON assessment_attempt_items FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_assessment(attempt_id,true));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON assessment_attempt_items FROM becomuna_app;
GRANT SELECT ON assessment_attempt_items TO becomuna_app;

ALTER TABLE assessment_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_responses FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON assessment_responses FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_assessment(attempt_id,true));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON assessment_responses FROM becomuna_app;
GRANT SELECT ON assessment_responses TO becomuna_app;

ALTER TABLE assessment_item_scores ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_item_scores FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON assessment_item_scores FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_assessment(attempt_id,true));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON assessment_item_scores FROM becomuna_app;
GRANT SELECT ON assessment_item_scores TO becomuna_app;

ALTER TABLE assessment_results ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_results FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON assessment_results FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_assessment(attempt_id,false));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON assessment_results FROM becomuna_app;
GRANT SELECT ON assessment_results TO becomuna_app;

ALTER TABLE assessment_result_score_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_result_score_pins FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON assessment_result_score_pins FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_assessment(attempt_id,true));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON assessment_result_score_pins FROM becomuna_app;
GRANT SELECT ON assessment_result_score_pins TO becomuna_app;

ALTER TABLE assessment_result_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE assessment_result_reviews FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON assessment_result_reviews FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_result(result_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON assessment_result_reviews FROM becomuna_app;
GRANT SELECT ON assessment_result_reviews TO becomuna_app;

ALTER TABLE academic_record_issuances ENABLE ROW LEVEL SECURITY;
ALTER TABLE academic_record_issuances FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON academic_record_issuances FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_student_record(student_record_id,operation_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON academic_record_issuances FROM becomuna_app;
GRANT SELECT ON academic_record_issuances TO becomuna_app;

ALTER TABLE academic_record_grade_pins ENABLE ROW LEVEL SECURITY;
ALTER TABLE academic_record_grade_pins FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON academic_record_grade_pins FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_issuance(issuance_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON academic_record_grade_pins FROM becomuna_app;
GRANT SELECT ON academic_record_grade_pins TO becomuna_app;

ALTER TABLE credit_awards ENABLE ROW LEVEL SECURITY;
ALTER TABLE credit_awards FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON credit_awards FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_student_record(student_record_id,operation_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON credit_awards FROM becomuna_app;
GRANT SELECT ON credit_awards TO becomuna_app;

ALTER TABLE conference_bookings ENABLE ROW LEVEL SECURITY;
ALTER TABLE conference_bookings FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON conference_bookings FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_conference(id,false));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON conference_bookings FROM becomuna_app;
GRANT SELECT ON conference_bookings TO becomuna_app;

ALTER TABLE conference_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE conference_notes FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON conference_notes FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_conference(booking_id,visibility='staff_private'));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON conference_notes FROM becomuna_app;
GRANT SELECT ON conference_notes TO becomuna_app;

ALTER TABLE session_activity_responses ENABLE ROW LEVEL SECURITY;
ALTER TABLE session_activity_responses FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON session_activity_responses FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_attendance(participant_id));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON session_activity_responses FROM becomuna_app;
GRANT SELECT ON session_activity_responses TO becomuna_app;

ALTER TABLE verified_learning_time ENABLE ROW LEVEL SECURITY;
ALTER TABLE verified_learning_time FORCE ROW LEVEL SECURITY;
CREATE POLICY learner_record ON verified_learning_time FOR SELECT TO becomuna_app USING (becomuna_auth.can_read_class_enrollment_permission(class_enrollment_id,'read_academic_record'));
REVOKE INSERT,UPDATE,DELETE,TRUNCATE ON verified_learning_time FROM becomuna_app;
GRANT SELECT ON verified_learning_time TO becomuna_app;

-- Session-backed, scoped write commands. No general table mutation privilege.
-- The trusted service supplies a session identifier and its verified token digest.
-- These commands are SECURITY DEFINER and fail closed on missing/mismatched session.
CREATE FUNCTION becomuna_auth.require_command_actor(p_session uuid,p_token_digest text)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s auth_sessions%ROWTYPE; decision record;
BEGIN
 SELECT * INTO s FROM auth_sessions WHERE id=p_session AND token_digest=p_token_digest;
 IF NOT FOUND OR s.actor_person_id IS DISTINCT FROM becomuna_auth.actor() THEN
   RAISE EXCEPTION 'invalid command session' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO decision FROM session_status(s.id,now());
 IF decision.allowed IS DISTINCT FROM true OR decision.represented_person_id IS DISTINCT FROM s.actor_person_id THEN
   RAISE EXCEPTION 'command requires active self context' USING ERRCODE='insufficient_privilege';
 END IF;
 RETURN s.actor_person_id;
END $$;

CREATE FUNCTION becomuna_auth.record_attendance(p_session uuid,p_token_digest text,p_participant uuid,p_revision uuid,p_expected_head uuid,p_state text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; ce class_enrollments%ROWTYPE; sp session_participants%ROWTYPE; prior session_attendance%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_token_digest);
 SELECT * INTO sp FROM session_participants WHERE id=p_participant FOR UPDATE;
 SELECT * INTO ce FROM class_enrollments WHERE id=sp.class_enrollment_id;
 IF NOT FOUND OR NOT becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'write_attendance')
    OR NOT EXISTS(SELECT 1 FROM session_staff WHERE session_id=sp.session_id AND person_id=actor_id) THEN
   RAISE EXCEPTION 'attendance command not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF EXISTS(SELECT 1 FROM session_attendance WHERE id=p_revision AND participant_id=p_participant AND recorded_by=actor_id AND state=p_state AND supersedes_id IS NOT DISTINCT FROM p_expected_head) THEN RETURN p_revision; END IF;
 SELECT * INTO prior FROM session_attendance WHERE participant_id=p_participant AND is_current FOR UPDATE;
 IF prior.id IS DISTINCT FROM p_expected_head THEN RAISE EXCEPTION 'attendance revision conflict' USING ERRCODE='serialization_failure'; END IF;
 IF prior.id IS NOT NULL THEN UPDATE session_attendance SET is_current=false WHERE id=prior.id; END IF;
 INSERT INTO session_attendance(id,participant_id,recorded_by,state,observed_at,supersedes_id,is_current)
 VALUES(p_revision,p_participant,actor_id,p_state,now(),prior.id,true);
 RETURN p_revision;
END $$;

CREATE FUNCTION becomuna_auth.submit_assignment(p_session uuid,p_token_digest text,p_recipient uuid,p_submission uuid,p_revision uuid,p_response jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; recipient assignment_recipients%ROWTYPE; ce class_enrollments%ROWTYPE; ar assignment_revisions%ROWTYPE; a assignments%ROWTYPE; next_attempt integer;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_token_digest);
 SELECT * INTO recipient FROM assignment_recipients WHERE id=p_recipient FOR UPDATE;
 SELECT * INTO ce FROM class_enrollments WHERE id=recipient.class_enrollment_id;
 SELECT * INTO ar FROM assignment_revisions WHERE id=recipient.assignment_revision_id;
 SELECT * INTO a FROM assignments WHERE id=ar.assignment_id;
 IF ce.person_id IS DISTINCT FROM actor_id OR ce.state<>'active' OR a.class_id IS DISTINCT FROM ce.class_id
    OR a.state<>'published' OR ar.published_at IS NULL OR ar.published_at>now()
    OR (ar.due_at IS NOT NULL AND ar.due_at<now()) THEN
   RAISE EXCEPTION 'assignment submission not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF EXISTS(SELECT 1 FROM submissions s JOIN submission_revisions r ON r.submission_id=s.id
   WHERE s.id=p_submission AND s.recipient_id=p_recipient AND r.id=p_revision AND r.response=p_response) THEN RETURN p_submission; END IF;
 SELECT COALESCE(max(attempt_no),0)+1 INTO next_attempt FROM submissions WHERE recipient_id=p_recipient;
 INSERT INTO submissions(id,recipient_id,attempt_no,state) VALUES(p_submission,p_recipient,next_attempt,'submitted');
 INSERT INTO submission_revisions(id,submission_id,revision,response,submitted_at) VALUES(p_revision,p_submission,1,p_response,now());
 RETURN p_submission;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_command_actor(uuid,text) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.record_attendance(uuid,text,uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.submit_assignment(uuid,text,uuid,uuid,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_attendance(uuid,text,uuid,uuid,uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_assignment(uuid,text,uuid,uuid,uuid,jsonb) TO becomuna_app;
-- Session tokens are never readable via the application role.
REVOKE SELECT ON auth_sessions FROM becomuna_app;
GRANT SELECT(id,created_at,account_id,expires_at,revoked_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method,registered_device_id,site_id,device_policy_id,shared_device) ON auth_sessions TO becomuna_app;

-- Authorized guardian, registrar and facilitator commands.
CREATE FUNCTION becomuna_auth.has_role_permission(p_operation uuid,p_deployment uuid,p_class uuid,p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS(SELECT 1 FROM role_assignments ra JOIN role_permissions rp ON rp.role_id=ra.role_id
 JOIN permissions p ON p.id=rp.permission_id WHERE ra.person_id=becomuna_auth.actor() AND p.code=p_permission
 AND ra.revoked_at IS NULL AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
 AND becomuna_auth.scope_matches(ra.scope_id,p_operation,p_deployment,p_class))
$$;
CREATE FUNCTION becomuna_auth.book_conference(p_session uuid,p_digest text,p_slot uuid,p_learner uuid,p_booking uuid,p_replace uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; sl conference_slots%ROWTYPE; series conference_series%ROWTYPE; ev calendar_events%ROWTYPE; old conference_bookings%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 IF p_learner IS NULL OR (actor_id<>p_learner AND NOT EXISTS(
  SELECT 1 FROM guardian_authorities ga WHERE ga.guardian_id=actor_id AND ga.dependent_id=p_learner
   AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now()) AND ga.revoked_at IS NULL
   AND ga.scope @> '{"conference":true}'::jsonb
 )) THEN RAISE EXCEPTION 'conference learner not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_replace IS NOT NULL THEN
  SELECT * INTO old FROM conference_bookings WHERE id=p_replace FOR UPDATE;
  IF NOT FOUND OR old.booker_id<>actor_id OR old.learner_id IS DISTINCT FROM p_learner THEN
   RAISE EXCEPTION 'conference replacement not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 END IF;
 SELECT * INTO sl FROM conference_slots WHERE id=p_slot FOR UPDATE;
 SELECT * INTO series FROM conference_series WHERE id=sl.series_id;
 SELECT * INTO ev FROM calendar_events WHERE id=sl.event_id;
 IF series.id IS NULL OR NOT EXISTS(SELECT 1 FROM enrollments e JOIN deployments d ON d.id=e.deployment_id
  WHERE e.person_id=p_learner AND d.operation_id=series.operation_id AND e.state='active'
   AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now()))
 THEN RAISE EXCEPTION 'conference operation not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(SELECT 1 FROM conference_bookings WHERE id=p_booking AND slot_id=p_slot AND booker_id=actor_id AND learner_id=p_learner AND state='booked') THEN RETURN p_booking; END IF;
 IF series.state<>'published' OR ev.state<>'scheduled' OR ev.starts_at<=now() THEN
  RAISE EXCEPTION 'conference is unavailable' USING ERRCODE='check_violation'; END IF;
 IF p_replace IS NOT NULL AND (old.state<>'booked' OR NOT EXISTS(SELECT 1 FROM conference_slots os WHERE os.id=old.slot_id AND os.series_id=series.id)) THEN
  RAISE EXCEPTION 'conference replacement is unavailable' USING ERRCODE='check_violation'; END IF;
 IF p_replace IS NOT NULL THEN UPDATE conference_bookings SET state='cancelled' WHERE id=old.id; END IF;
 IF EXISTS(SELECT 1 FROM conference_bookings WHERE slot_id=sl.id AND learner_id=p_learner AND state='booked') THEN
  RAISE EXCEPTION 'learner already booked' USING ERRCODE='check_violation'; END IF;
 INSERT INTO conference_bookings(id,slot_id,booker_id,learner_id,state) VALUES(p_booking,sl.id,actor_id,p_learner,'booked');
 RETURN p_booking;
END $$;
CREATE FUNCTION becomuna_auth.cancel_conference(p_session uuid,p_digest text,p_booking uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; b conference_bookings%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO b FROM conference_bookings WHERE id=p_booking FOR UPDATE;
 IF NOT FOUND OR b.booker_id<>actor_id THEN RAISE EXCEPTION 'conference cancellation not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF b.state='cancelled' THEN RETURN b.id; END IF;
 IF b.state<>'booked' THEN RAISE EXCEPTION 'conference is not cancellable' USING ERRCODE='check_violation'; END IF;
 UPDATE conference_bookings SET state='cancelled' WHERE id=b.id;
 RETURN b.id;
END $$;
CREATE FUNCTION becomuna_auth.transfer_class(p_session uuid,p_digest text,p_prior uuid,p_target uuid,p_new uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; prior class_enrollments%ROWTYPE; target classes%ROWTYPE; parent enrollments%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO prior FROM class_enrollments WHERE id=p_prior FOR UPDATE;
 SELECT * INTO target FROM classes WHERE id=p_target;
 IF prior.id IS NULL OR target.id IS NULL OR target.deployment_id<>prior.deployment_id OR
   NOT becomuna_auth.effective_grant(prior.person_id,prior.operation_id,prior.deployment_id,prior.class_id,'write_enrollment') OR
   NOT becomuna_auth.effective_grant(prior.person_id,prior.operation_id,prior.deployment_id,target.id,'write_enrollment')
 THEN RAISE EXCEPTION 'class transfer not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(SELECT 1 FROM class_enrollments WHERE id=p_new AND previous_id=prior.id AND class_id=target.id AND person_id=prior.person_id) THEN RETURN p_new; END IF;
 PERFORM id FROM classes WHERE id IN (prior.class_id,target.id) ORDER BY id FOR UPDATE;
 SELECT * INTO target FROM classes WHERE id=p_target;
 SELECT * INTO parent FROM enrollments WHERE id=prior.enrollment_id FOR SHARE;
 IF prior.state<>'active' OR prior.class_id=target.id OR target.state<>'active' OR
  (target.ends_at IS NOT NULL AND target.ends_at<=now()) OR parent.state<>'active' OR
  (parent.ends_at IS NOT NULL AND parent.ends_at<=now()) OR prior.starts_at>=now()
 THEN RAISE EXCEPTION 'class transfer is unavailable' USING ERRCODE='check_violation'; END IF;
 UPDATE class_enrollments SET state='transferred',ends_at=now() WHERE id=prior.id;
 INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,previous_id,deployment_id,operation_id)
 VALUES(p_new,target.id,parent.id,prior.person_id,'active',prior.credit_mode,now(),prior.id,prior.deployment_id,prior.operation_id);
 RETURN p_new;
END $$;
CREATE FUNCTION becomuna_auth.record_room_presence(p_session uuid,p_digest text,p_block uuid,p_enrollment uuid,p_presence uuid,p_depart boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; b supervision_blocks%ROWTYPE; e enrollments%ROWTYPE; d deployments%ROWTYPE; ev calendar_events%ROWTYPE; presence physical_presence%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO b FROM supervision_blocks WHERE id=p_block FOR UPDATE;
 SELECT * INTO e FROM enrollments WHERE id=p_enrollment;
 SELECT * INTO d FROM deployments WHERE id=e.deployment_id;
 SELECT * INTO ev FROM calendar_events WHERE id=b.event_id;
 IF b.id IS NULL OR e.id IS NULL OR d.operation_id<>b.operation_id OR
  NOT becomuna_auth.effective_grant(e.person_id,b.operation_id,d.id,NULL,'write_presence') OR
  NOT EXISTS(SELECT 1 FROM supervision_staff ss JOIN staff_assignments sa ON sa.id=ss.staff_assignment_id
   WHERE ss.block_id=b.id AND ss.person_id=actor_id AND ss.role='primary' AND ss.released_at IS NULL
    AND ss.assigned_at<=clock_timestamp() AND sa.valid_from<=now() AND (sa.valid_to IS NULL OR sa.valid_to>now())
    AND EXISTS(SELECT 1 FROM supervision_duty_events de WHERE de.supervision_staff_id=ss.id AND de.kind='check_in' AND de.occurred_at<=clock_timestamp()))
 THEN RAISE EXCEPTION 'room presence not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO presence FROM physical_presence WHERE id=p_presence FOR UPDATE;
 IF FOUND THEN
  IF presence.block_id<>b.id OR presence.enrollment_id<>e.id THEN RAISE EXCEPTION 'presence record mismatch' USING ERRCODE='insufficient_privilege'; END IF;
  IF p_depart AND presence.departed_at IS NULL THEN UPDATE physical_presence SET departed_at=clock_timestamp() WHERE id=presence.id; END IF;
  RETURN presence.id;
 END IF;
 IF p_depart OR ev.state<>'scheduled' OR now()<ev.starts_at OR now()>=ev.ends_at OR e.state<>'active' THEN
  RAISE EXCEPTION 'room check-in unavailable' USING ERRCODE='check_violation'; END IF;
 PERFORM id FROM persons WHERE id=e.person_id FOR UPDATE;
 INSERT INTO physical_presence(id,block_id,enrollment_id,person_id,recorded_by,arrived_at)
 VALUES(p_presence,b.id,e.id,e.person_id,actor_id,clock_timestamp());
 RETURN p_presence;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.has_role_permission(uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.book_conference(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.cancel_conference(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.transfer_class(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.record_room_presence(uuid,text,uuid,uuid,uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.book_conference(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.cancel_conference(uuid,text,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.transfer_class(uuid,text,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_room_presence(uuid,text,uuid,uuid,uuid,boolean) TO becomuna_app;

-- Assignment-backed grade revisions and release. Assessment-backed scoring uses its own
-- evidence and review path and must not enter this command.
CREATE FUNCTION becomuna_auth.require_grading_context(p_evaluation uuid,p_actor uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE e evaluations%ROWTYPE; ce class_enrollments%ROWTYPE; item gradebook_items%ROWTYPE;
BEGIN
 SELECT * INTO e FROM evaluations WHERE id=p_evaluation FOR UPDATE;
 SELECT * INTO ce FROM class_enrollments WHERE id=e.class_enrollment_id;
 SELECT * INTO item FROM gradebook_items WHERE id=e.item_id;
 IF e.id IS NULL OR ce.id IS NULL OR item.class_id IS DISTINCT FROM ce.class_id
 OR item.assignment_id IS NULL OR e.administration_key<>'none'
 OR NOT becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'write_gradebook')
 OR NOT EXISTS(SELECT 1 FROM class_staff_assignments ca WHERE ca.class_id=ce.class_id
 AND ca.person_id=p_actor AND ca.role IN ('teacher','instructor','grader')
 AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now()))
 THEN RAISE EXCEPTION 'grading is not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN e.id;
END $$;
CREATE FUNCTION becomuna_auth.grade_submission(p_session uuid,p_digest text,p_evaluation uuid,p_submission_revision uuid,p_revision uuid,p_expected_head integer,p_points numeric,p_feedback text,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; e evaluations%ROWTYPE; item gradebook_items%ROWTYPE; prior evaluation_revisions%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_grading_context(p_evaluation,actor_id);
 SELECT * INTO e FROM evaluations WHERE id=p_evaluation;
 SELECT * INTO item FROM gradebook_items WHERE id=e.item_id;
 IF NOT EXISTS(SELECT 1 FROM submission_revisions sr JOIN submissions s ON s.id=sr.submission_id
 JOIN assignment_recipients r ON r.id=s.recipient_id JOIN assignment_revisions ar ON ar.id=r.assignment_revision_id
 WHERE sr.id=p_submission_revision AND ar.assignment_id=item.assignment_id
 AND r.class_enrollment_id=e.class_enrollment_id AND s.state IN ('submitted','reviewed','returned'))
 THEN RAISE EXCEPTION 'submission evidence does not match gradebook item' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM evaluation_revisions v WHERE v.id=p_revision AND v.evaluation_id=e.id
  AND v.submission_revision_id=p_submission_revision AND v.evaluator_id=actor_id
  AND v.points=p_points AND v.feedback IS NOT DISTINCT FROM p_feedback AND v.override_reason IS NOT DISTINCT FROM p_reason)
 THEN RETURN p_revision; END IF;
 SELECT * INTO prior FROM evaluation_revisions WHERE evaluation_id=e.id ORDER BY revision DESC LIMIT 1;
 IF COALESCE(prior.revision,0) IS DISTINCT FROM p_expected_head THEN
 RAISE EXCEPTION 'grade revision conflict' USING ERRCODE='serialization_failure'; END IF;
 IF prior.id IS NOT NULL AND (p_reason IS NULL OR btrim(p_reason)='') THEN
 RAISE EXCEPTION 'grade correction requires reason' USING ERRCODE='check_violation'; END IF;
 INSERT INTO evaluation_revisions(id,evaluation_id,class_enrollment_id,class_id,administration_key,submission_revision_id,
 revision,points,feedback,state,evaluator_id,recorded_at,disposition,override_reason)
 VALUES(p_revision,e.id,e.class_enrollment_id,e.class_id,'none',p_submission_revision,
 COALESCE(prior.revision,0)+1,p_points,p_feedback,'finalized',actor_id,now(),'scored',p_reason);
 RETURN p_revision;
END $$;
CREATE FUNCTION becomuna_auth.release_grade(p_session uuid,p_digest text,p_revision uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; rev evaluation_revisions%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO rev FROM evaluation_revisions WHERE id=p_revision;
 PERFORM becomuna_auth.require_grading_context(rev.evaluation_id,actor_id);
 IF rev.state<>'finalized' OR EXISTS(SELECT 1 FROM evaluation_revisions n
 WHERE n.evaluation_id=rev.evaluation_id AND n.revision>rev.revision) THEN
 RAISE EXCEPTION 'grade release requires current finalized revision' USING ERRCODE='check_violation'; END IF;
 IF rev.released_at IS NULL THEN UPDATE evaluation_revisions SET released_at=now() WHERE id=rev.id; END IF;
 RETURN rev.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_grading_context(uuid,uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.grade_submission(uuid,text,uuid,uuid,uuid,integer,numeric,text,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.release_grade(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.grade_submission(uuid,text,uuid,uuid,uuid,integer,numeric,text,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.release_grade(uuid,text,uuid) TO becomuna_app;

-- Session delivery commands operate on native Classes and scheduled Session occurrences.
CREATE FUNCTION becomuna_auth.require_session_staff(p_class_session uuid,p_actor uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s class_sessions%ROWTYPE; c classes%ROWTYPE; d deployments%ROWTYPE;
BEGIN
 SELECT * INTO s FROM class_sessions WHERE id=p_class_session FOR UPDATE;
 SELECT * INTO c FROM classes WHERE id=s.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF s.id IS NULL OR NOT becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'manage_delivery')
 OR NOT EXISTS(SELECT 1 FROM session_staff WHERE session_id=s.id AND person_id=p_actor AND role IN ('teacher','instructor','facilitator'))
 THEN RAISE EXCEPTION 'session management not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF s.delivery_mode='facilitated' AND NOT EXISTS(
 SELECT 1 FROM supervision_blocks b JOIN supervision_staff ss ON ss.block_id=b.id
 JOIN staff_assignments sa ON sa.id=ss.staff_assignment_id
 WHERE b.event_id=s.event_id AND b.operation_id=d.operation_id AND ss.person_id=p_actor
 AND ss.role='primary' AND ss.released_at IS NULL AND sa.valid_from<=now() AND (sa.valid_to IS NULL OR sa.valid_to>now())
 AND (SELECT de.kind FROM supervision_duty_events de WHERE de.supervision_staff_id=ss.id ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1)='check_in')
 THEN RAISE EXCEPTION 'facilitated session requires checked-in primary staff' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN s.id;
END $$;
CREATE FUNCTION becomuna_auth.open_instructional_session(p_session uuid,p_digest text,p_occurrence uuid,p_run uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; s class_sessions%ROWTYPE; ev calendar_events%ROWTYPE; at_time timestamptz:=clock_timestamp();
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_session_staff(p_occurrence,actor_id);
 SELECT * INTO s FROM class_sessions WHERE id=p_occurrence;
 SELECT * INTO ev FROM calendar_events WHERE id=s.event_id;
 IF EXISTS(SELECT 1 FROM session_delivery_runs WHERE id=p_run AND session_id=s.id AND facilitator_id=actor_id AND state='running') THEN RETURN p_run; END IF;
 IF s.state<>'scheduled' OR ev.state<>'scheduled' OR at_time<ev.starts_at OR at_time>=ev.ends_at
 OR NOT EXISTS(SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id
 WHERE c.id=s.class_id AND c.state='active' AND d.state='active'
 AND (c.ends_at IS NULL OR c.ends_at>at_time) AND (d.ends_at IS NULL OR d.ends_at>at_time))
 THEN RAISE EXCEPTION 'scheduled session unavailable' USING ERRCODE='check_violation'; END IF;
 UPDATE class_sessions SET state='in_progress',actual_start=at_time WHERE id=s.id;
 INSERT INTO session_delivery_runs(id,session_id,delivery_mode,facilitator_id,state,started_at)
 VALUES(p_run,s.id,s.delivery_mode,actor_id,'running',at_time);
 RETURN p_run;
END $$;
CREATE FUNCTION becomuna_auth.finish_instructional_session(p_session uuid,p_digest text,p_run uuid,p_event uuid,p_request uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; r session_delivery_runs%ROWTYPE; s class_sessions%ROWTYPE; at_time timestamptz; next_seq bigint;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run;
 PERFORM becomuna_auth.require_session_staff(r.session_id,actor_id);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run FOR UPDATE;
 SELECT * INTO s FROM class_sessions WHERE id=r.session_id;
 IF r.state='ended' AND EXISTS(SELECT 1 FROM session_control_events ev WHERE ev.id=p_event AND ev.run_id=r.id AND ev.request_key=p_request AND ev.actor_id=becomuna_auth.actor() AND ev.command='end') THEN RETURN r.id; END IF;
 IF r.state<>'running' OR s.state<>'in_progress' THEN RAISE EXCEPTION 'delivery is not running' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM supervision_blocks b JOIN physical_presence pp ON pp.block_id=b.id WHERE b.event_id=s.event_id AND pp.departed_at IS NULL)
 THEN RAISE EXCEPTION 'room has learners still checked in' USING ERRCODE='check_violation'; END IF;
 at_time:=clock_timestamp();
 SELECT COALESCE(max(sequence),0)+1 INTO next_seq FROM session_control_events WHERE run_id=r.id;
 INSERT INTO session_control_events(id,run_id,actor_id,sequence,command,occurred_at,request_key)
 VALUES(p_event,r.id,actor_id,next_seq,'end',at_time,p_request);
 UPDATE session_activity_releases SET closed_at=at_time WHERE run_id=r.id AND closed_at IS NULL;
 UPDATE session_delivery_runs SET state='ended',ended_at=at_time,pairing_digest=NULL,pairing_expires_at=NULL WHERE id=r.id;
 UPDATE class_sessions SET state='completed',actual_end=at_time WHERE id=s.id;
 UPDATE calendar_events SET state='completed' WHERE id=s.event_id;
 UPDATE resource_reservations SET state='released' WHERE event_id=s.event_id AND state IN ('held','confirmed');
 RETURN r.id;
END $$;
CREATE FUNCTION becomuna_auth.accept_room_handoff(p_session uuid,p_digest text,p_block uuid,p_outgoing uuid,p_incoming uuid,p_new_primary uuid,p_event uuid,p_request uuid,p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; b supervision_blocks%ROWTYPE; outgoing supervision_staff%ROWTYPE; incoming supervision_staff%ROWTYPE; at_time timestamptz;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO b FROM supervision_blocks WHERE id=p_block FOR UPDATE;
 SELECT * INTO outgoing FROM supervision_staff WHERE id=p_outgoing AND block_id=b.id FOR UPDATE;
 SELECT * INTO incoming FROM supervision_staff WHERE id=p_incoming AND block_id=b.id FOR UPDATE;
 IF incoming.id IS NULL OR outgoing.id IS NULL OR incoming.person_id<>actor_id
 OR NOT becomuna_auth.has_role_permission(b.operation_id,NULL,NULL,'manage_supervision')
 THEN RAISE EXCEPTION 'handoff not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(SELECT 1 FROM supervision_staff ss JOIN supervision_duty_events de ON de.handoff_to_id=ss.id
 WHERE ss.id=p_new_primary AND ss.replaces_id=outgoing.id AND ss.person_id=actor_id AND de.id=p_event AND de.request_key=p_request) THEN RETURN p_new_primary; END IF;
 IF outgoing.role<>'primary' OR incoming.role<>'backup' OR outgoing.released_at IS NOT NULL OR incoming.released_at IS NOT NULL
 OR p_reason IS NULL OR btrim(p_reason)='' OR NOT EXISTS(SELECT 1 FROM calendar_events e WHERE e.id=b.event_id AND e.state='scheduled' AND now()>=e.starts_at AND now()<e.ends_at)
 OR NOT EXISTS(SELECT 1 FROM staff_assignments sa WHERE sa.id=incoming.staff_assignment_id AND sa.valid_from<=now() AND (sa.valid_to IS NULL OR sa.valid_to>now()))
 OR (SELECT de.kind FROM supervision_duty_events de WHERE de.supervision_staff_id=incoming.id ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1) IS DISTINCT FROM 'check_in'
 OR (SELECT de.kind FROM supervision_duty_events de WHERE de.supervision_staff_id=outgoing.id ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1) IS DISTINCT FROM 'check_in'
 OR EXISTS(SELECT 1 FROM staffing_eligibility_decisions ed WHERE ed.staff_assignment_id=incoming.staff_assignment_id AND ed.is_current AND (ed.decision<>'eligible' OR (ed.valid_to IS NOT NULL AND ed.valid_to<=now())))
 THEN RAISE EXCEPTION 'handoff requires active eligible checked-in backup and primary' USING ERRCODE='check_violation'; END IF;
 at_time:=clock_timestamp();
 UPDATE supervision_staff SET released_at=at_time WHERE id IN (outgoing.id,incoming.id);
 INSERT INTO supervision_staff(id,block_id,person_id,role,staff_assignment_id,operation_id,assigned_by,assigned_at,replaces_id,reason)
 VALUES(p_new_primary,b.id,actor_id,'primary',incoming.staff_assignment_id,b.operation_id,actor_id,at_time,outgoing.id,p_reason);
 INSERT INTO supervision_duty_events(id,block_id,person_id,kind,occurred_at,recorded_by,supervision_staff_id,staff_assignment_id,handoff_to_id,request_key)
 VALUES(p_event,b.id,outgoing.person_id,'handoff',at_time,actor_id,outgoing.id,outgoing.staff_assignment_id,p_new_primary,p_request);
 -- The new primary's acceptance inherits the checked-in backup's duty; record the new duty explicitly.
 INSERT INTO supervision_duty_events(id,block_id,person_id,kind,occurred_at,recorded_by,supervision_staff_id,staff_assignment_id,request_key)
 VALUES(p_new_primary,b.id,actor_id,'check_in',at_time,actor_id,p_new_primary,incoming.staff_assignment_id,p_new_primary);
 RETURN p_new_primary;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_session_staff(uuid,uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.open_instructional_session(uuid,text,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.finish_instructional_session(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.accept_room_handoff(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.open_instructional_session(uuid,text,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.finish_instructional_session(uuid,text,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.accept_room_handoff(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text) TO becomuna_app;

-- Ordinary fixed-form assessment: no adaptive selection or managed/proctored administration
-- is implied by this interface. Item maxima and content are pinned from the published version.
CREATE FUNCTION becomuna_auth.start_fixed_assessment(p_session uuid,p_digest text,p_admin uuid,p_enrollment uuid,p_attempt uuid,p_grant uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; ce class_enrollments%ROWTYPE; ad assessment_administrations%ROWTYPE; av assessment_versions%ROWTYPE; next_attempt integer;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO ce FROM class_enrollments WHERE id=p_enrollment FOR UPDATE;
 SELECT * INTO ad FROM assessment_administrations WHERE id=p_admin FOR SHARE;
 SELECT * INTO av FROM assessment_versions WHERE id=ad.assessment_version_id;
 IF ce.person_id IS DISTINCT FROM actor_id OR ce.state<>'active' OR ce.class_id IS DISTINCT FROM ad.class_id
 THEN RAISE EXCEPTION 'assessment enrollment not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(SELECT 1 FROM assessment_attempts WHERE id=p_attempt AND administration_id=ad.id AND class_enrollment_id=ce.id AND access_grant_id IS NOT DISTINCT FROM p_grant) THEN RETURN p_attempt; END IF;
 IF NOT EXISTS(SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id JOIN enrollments e ON e.id=ce.enrollment_id
 WHERE c.id=ce.class_id AND c.state='active' AND d.state='active' AND e.state='active'
 AND (c.starts_at IS NULL OR c.starts_at<=now()) AND (c.ends_at IS NULL OR c.ends_at>now())
 AND (d.starts_at IS NULL OR d.starts_at<=now()) AND (d.ends_at IS NULL OR d.ends_at>now())
 AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now()))
 OR ad.state<>'open' OR ad.opens_at>now() OR (ad.closes_at IS NOT NULL AND ad.closes_at<=now()) OR av.state<>'published'
 OR ad.track_policy_id IS NOT NULL OR ad.course_unit_id IS NOT NULL
 OR EXISTS(SELECT 1 FROM assessment_form_groups WHERE assessment_version_id=av.id)
 OR NOT EXISTS(SELECT 1 FROM assessment_version_items WHERE assessment_version_id=av.id)
 OR EXISTS(SELECT 1 FROM assessment_version_items vi JOIN item_versions iv ON iv.id=vi.item_version_id WHERE vi.assessment_version_id=av.id AND (iv.state<>'published' OR iv.max_points<0))
 THEN RAISE EXCEPTION 'fixed-form assessment unavailable' USING ERRCODE='check_violation'; END IF;
 IF ad.requires_access_grant<>(p_grant IS NOT NULL) OR (p_grant IS NOT NULL AND NOT EXISTS(
 SELECT 1 FROM assessment_access_grants ag WHERE ag.id=p_grant AND ag.administration_id=ad.id AND ag.class_enrollment_id=ce.id
 AND ag.revoked_at IS NULL AND ag.valid_from<=now() AND ag.valid_to>now()))
 THEN RAISE EXCEPTION 'assessment access grant required' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT COALESCE(max(attempt_no),0)+1 INTO next_attempt FROM assessment_attempts WHERE administration_id=ad.id AND class_enrollment_id=ce.id;
 IF av.configuration ? 'max_attempts' AND next_attempt>(av.configuration->>'max_attempts')::integer
 THEN RAISE EXCEPTION 'assessment attempt limit reached' USING ERRCODE='check_violation'; END IF;
 INSERT INTO assessment_attempts(id,administration_id,class_enrollment_id,attempt_no,state,started_at,class_id,purpose,requires_access_grant,access_grant_id)
 VALUES(p_attempt,ad.id,ce.id,next_attempt,'started',clock_timestamp(),ce.class_id,ad.purpose,ad.requires_access_grant,p_grant);
 INSERT INTO assessment_attempt_items(id,attempt_id,item_version_id,position,max_points,version_item_id)
 SELECT gen_random_uuid(),p_attempt,iv.id,vi.position,iv.max_points,vi.id FROM assessment_version_items vi
 JOIN item_versions iv ON iv.id=vi.item_version_id WHERE vi.assessment_version_id=av.id;
 RETURN p_attempt;
END $$;
CREATE FUNCTION becomuna_auth.require_learner_attempt(p_session uuid,p_digest text,p_attempt uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; a assessment_attempts%ROWTYPE; ce class_enrollments%ROWTYPE; ad assessment_administrations%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO a FROM assessment_attempts WHERE id=p_attempt FOR UPDATE;
 SELECT * INTO ce FROM class_enrollments WHERE id=a.class_enrollment_id;
 SELECT * INTO ad FROM assessment_administrations WHERE id=a.administration_id;
 IF ce.person_id IS DISTINCT FROM actor_id OR ce.state<>'active' OR a.id IS NULL
 OR (a.requires_access_grant AND NOT EXISTS(SELECT 1 FROM assessment_access_grants g WHERE g.id=a.access_grant_id AND g.revoked_at IS NULL AND g.valid_from<=now() AND g.valid_to>now()))
 THEN RAISE EXCEPTION 'assessment attempt not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF ad.state<>'open' OR (ad.closes_at IS NOT NULL AND ad.closes_at<=now()) THEN
 RAISE EXCEPTION 'assessment administration closed' USING ERRCODE='check_violation'; END IF;
 RETURN a.id;
END $$;
CREATE FUNCTION becomuna_auth.save_assessment_response(p_session uuid,p_digest text,p_attempt uuid,p_item uuid,p_response_id uuid,p_expected_revision integer,p_response jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE head integer;
BEGIN
 PERFORM becomuna_auth.require_learner_attempt(p_session,p_digest,p_attempt);
 IF NOT EXISTS(SELECT 1 FROM assessment_attempt_items WHERE id=p_item AND attempt_id=p_attempt) THEN
 RAISE EXCEPTION 'assessment item not administered' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(SELECT 1 FROM assessment_responses WHERE id=p_response_id AND attempt_id=p_attempt AND attempt_item_id=p_item AND response=p_response) THEN RETURN p_response_id; END IF;
 IF (SELECT state FROM assessment_attempts WHERE id=p_attempt)<>'started' THEN RAISE EXCEPTION 'assessment attempt closed' USING ERRCODE='check_violation'; END IF;
 SELECT COALESCE(max(revision),0) INTO head FROM assessment_responses WHERE attempt_item_id=p_item;
 IF head<>p_expected_revision THEN RAISE EXCEPTION 'assessment response revision conflict' USING ERRCODE='serialization_failure'; END IF;
 INSERT INTO assessment_responses(id,attempt_id,attempt_item_id,revision,response,recorded_at)
 VALUES(p_response_id,p_attempt,p_item,head+1,p_response,clock_timestamp());
 RETURN p_response_id;
END $$;
CREATE FUNCTION becomuna_auth.submit_fixed_assessment(p_session uuid,p_digest text,p_attempt uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.require_learner_attempt(p_session,p_digest,p_attempt);
 IF (SELECT state FROM assessment_attempts WHERE id=p_attempt)='submitted' THEN RETURN p_attempt; END IF;
 IF (SELECT state FROM assessment_attempts WHERE id=p_attempt)<>'started' OR EXISTS(
 SELECT 1 FROM assessment_attempt_items ai WHERE ai.attempt_id=p_attempt AND NOT EXISTS(SELECT 1 FROM assessment_responses r WHERE r.attempt_item_id=ai.id))
 THEN RAISE EXCEPTION 'fixed-form attempt requires all responses' USING ERRCODE='check_violation'; END IF;
 UPDATE assessment_attempts SET state='submitted',submitted_at=clock_timestamp() WHERE id=p_attempt;
 RETURN p_attempt;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.start_fixed_assessment(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.require_learner_attempt(uuid,text,uuid) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.save_assessment_response(uuid,text,uuid,uuid,uuid,integer,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.submit_fixed_assessment(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.start_fixed_assessment(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.save_assessment_response(uuid,text,uuid,uuid,uuid,integer,jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_fixed_assessment(uuid,text,uuid) TO becomuna_app;

-- Academic issuance is scoped to the actual issuing operation and student.
CREATE FUNCTION becomuna_auth.issue_transcript(p_session uuid,p_digest text,p_student uuid,p_operation uuid,p_issuance uuid,p_prior uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; sr academic_student_records%ROWTYPE; cap operation_capabilities%ROWTYPE; prev academic_record_issuances%ROWTYPE; snap jsonb;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO sr FROM academic_student_records WHERE id=p_student FOR UPDATE;
 SELECT * INTO cap FROM operation_capabilities WHERE operation_id=p_operation AND capability_code='institutional_academic_record' AND enabled;
 IF sr.id IS NULL OR cap.id IS NULL OR NOT EXISTS(SELECT 1 FROM operations WHERE id=p_operation AND operator_id=sr.institution_id)
 OR NOT becomuna_auth.effective_grant(sr.person_id,p_operation,NULL,NULL,'issue_academic_record')
 THEN RAISE EXCEPTION 'transcript issuance not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(SELECT 1 FROM academic_record_issuances WHERE id=p_issuance AND student_record_id=sr.id AND operation_id=p_operation AND kind='transcript' AND supersedes_id IS NOT DISTINCT FROM p_prior) THEN RETURN p_issuance; END IF;
 IF p_prior IS NOT NULL THEN
 SELECT * INTO prev FROM academic_record_issuances WHERE id=p_prior FOR UPDATE;
 IF prev.id IS NULL OR prev.student_record_id<>sr.id OR prev.operation_id<>p_operation OR prev.kind<>'transcript'
 OR EXISTS(SELECT 1 FROM academic_record_issuances WHERE supersedes_id=prev.id)
 THEN RAISE EXCEPTION 'transcript correction source mismatch' USING ERRCODE='check_violation'; END IF;
 END IF;
 -- Lock the selected official grades so a correction cannot change the snapshot
 -- between aggregation and pin creation.
 PERFORM id FROM official_academic_grades WHERE student_record_id=sr.id AND operation_id=p_operation AND is_current ORDER BY id FOR UPDATE;
 SELECT jsonb_build_object('student_number',sr.student_number,'grades',COALESCE(jsonb_agg(jsonb_build_object('grade_id',g.id,'class_id',ce.class_id,'result',g.result,'credits',
 (SELECT COALESCE(sum(ca.credits),0) FROM credit_awards ca JOIN official_academic_grades cg ON cg.id=ca.grade_id WHERE cg.student_record_id=g.student_record_id AND cg.class_enrollment_id=g.class_enrollment_id AND cg.grade_checkpoint_id=g.grade_checkpoint_id)) ORDER BY g.id),'[]'::jsonb))
 INTO snap FROM official_academic_grades g JOIN class_enrollments ce ON ce.id=g.class_enrollment_id
 WHERE g.student_record_id=sr.id AND g.operation_id=p_operation AND g.is_current;
 IF jsonb_array_length(snap->'grades')=0 THEN RAISE EXCEPTION 'transcript has no adopted grades' USING ERRCODE='check_violation'; END IF;
 INSERT INTO academic_record_issuances(id,student_record_id,issuer_id,operation_id,operation_capability_id,capability_code,capability_enabled,kind,snapshot,issued_at,supersedes_id)
 VALUES(p_issuance,sr.id,sr.institution_id,p_operation,cap.id,cap.capability_code,true,'transcript',snap,clock_timestamp(),p_prior);
 INSERT INTO academic_record_grade_pins(id,issuance_id,grade_id)
 SELECT gen_random_uuid(),p_issuance,id FROM official_academic_grades WHERE student_record_id=sr.id AND operation_id=p_operation AND is_current;
 RETURN p_issuance;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.issue_transcript(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_transcript(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;
-- Scoped API read projections; actor is asserted by the trusted API transaction.
CREATE OR REPLACE FUNCTION becomuna_auth.my_classes(p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(class_enrollment_id uuid, class_id uuid, title text, enrollment_state text, credit_mode text, delivery_mode text, starts_at timestamp with time zone, ends_at timestamp with time zone, deployment_id uuid, operation_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT ce.id,c.id,c.title,ce.state,ce.credit_mode,c.delivery_mode,c.starts_at,c.ends_at,ce.deployment_id,ce.operation_id FROM class_enrollments ce JOIN classes c ON c.id=ce.class_id WHERE ce.person_id=becomuna_auth.actor() AND (p_after IS NULL OR ce.id>p_after) ORDER BY ce.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_classes(integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_classes(integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.class_schedule(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(session_id uuid, state text, delivery_mode text, event_title text, scheduled_start timestamp with time zone, scheduled_end timestamp with time zone, actual_start timestamp with time zone, actual_end timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT s.id,s.state,s.delivery_mode,e.title,e.starts_at,e.ends_at,s.actual_start,s.actual_end FROM class_sessions s LEFT JOIN calendar_events e ON e.id=s.event_id WHERE s.class_id=p_class AND (p_after IS NULL OR s.id>p_after) AND (EXISTS(SELECT 1 FROM class_enrollments ce WHERE ce.class_id=p_class AND ce.person_id=becomuna_auth.actor() AND ce.state IN ('active','pending') AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())) OR EXISTS(SELECT 1 FROM class_staff_assignments a WHERE a.class_id=p_class AND a.person_id=becomuna_auth.actor() AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now()))) ORDER BY s.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.class_schedule(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_schedule(uuid,integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_assignments(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(recipient_id uuid, assignment_id uuid, title text, revision_id uuid, instructions jsonb, due_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT ar.id,a.id,a.title,r.id,to_jsonb(r.instructions),r.due_at FROM assignment_recipients ar JOIN class_enrollments ce ON ce.id=ar.class_enrollment_id JOIN assignment_revisions r ON r.id=ar.assignment_revision_id JOIN assignments a ON a.id=r.assignment_id WHERE ce.person_id=becomuna_auth.actor() AND ce.class_id=p_class AND r.published_at<=now() AND (p_after IS NULL OR ar.id>p_after) ORDER BY ar.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_assignments(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_assignments(uuid,integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_gradebook(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(evaluation_id uuid, item_id uuid, title text, max_points numeric, revision_id uuid, points numeric, level text, feedback text, released_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT e.id,i.id,i.title,i.max_points,v.id,v.points,v.level,v.feedback,v.released_at FROM evaluations e JOIN gradebook_items i ON i.id=e.item_id JOIN class_enrollments ce ON ce.id=e.class_enrollment_id JOIN LATERAL (SELECT x.* FROM evaluation_revisions x WHERE x.evaluation_id=e.id AND x.released_at<=now() ORDER BY x.revision DESC LIMIT 1) v ON true WHERE ce.person_id=becomuna_auth.actor() AND ce.class_id=p_class AND (p_after IS NULL OR e.id>p_after) ORDER BY e.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_gradebook(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_gradebook(uuid,integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_participation(p_class uuid)
 RETURNS TABLE(allowed boolean, code text, detail text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT d.* FROM classes c JOIN class_enrollments ce ON ce.class_id=c.id CROSS JOIN LATERAL participation_decision(ce.person_id,c.id,now()) d WHERE c.id=p_class AND ce.person_id=becomuna_auth.actor() AND ce.state IN ('pending','active') AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now()) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_participation(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_participation(uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_benefit_balance(p_benefit uuid)
 RETURNS TABLE(benefit_id uuid, unit text, currency text, authorized_quantity numeric, remaining numeric, valid_from timestamp with time zone, valid_to timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT b.id,b.unit,b.currency,b.authorized_quantity,learner_benefit_remaining(b.id,now()),b.valid_from,b.valid_to FROM learner_benefits b WHERE b.id=p_benefit AND b.person_id=becomuna_auth.actor() $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_benefit_balance(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_benefit_balance(uuid) TO becomuna_app;

-- Persona dashboard and personal commerce projections.
CREATE OR REPLACE FUNCTION becomuna_auth.my_teaching_classes(p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(class_id uuid, title text, delivery_mode text, state text, deployment_id uuid, operation_id uuid, starts_at timestamp with time zone, ends_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT c.id,c.title,c.delivery_mode,c.state,c.deployment_id,d.operation_id,c.starts_at,c.ends_at FROM classes c JOIN deployments d ON d.id=c.deployment_id WHERE (p_after IS NULL OR c.id>p_after) AND (EXISTS(SELECT 1 FROM class_staff_assignments a WHERE a.class_id=c.id AND a.person_id=becomuna_auth.actor() AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now())) OR EXISTS(SELECT 1 FROM class_sessions s JOIN session_staff ss ON ss.session_id=s.id WHERE s.class_id=c.id AND ss.person_id=becomuna_auth.actor())) ORDER BY c.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_teaching_classes(integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_teaching_classes(integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.class_roster(p_class uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(class_enrollment_id uuid, person_id uuid, given_name text, family_name text, state text, credit_mode text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT ce.id,ce.person_id,p.given_name,p.family_name,ce.state,ce.credit_mode FROM class_enrollments ce JOIN persons p ON p.id=ce.person_id WHERE ce.class_id=p_class AND (p_after IS NULL OR ce.id>p_after) AND becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_learner') ORDER BY ce.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.class_roster(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_roster(uuid,integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_conferences(p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(booking_id uuid, series_id uuid, title text, state text, learner_id uuid, starts_at timestamp with time zone, ends_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT b.id,s.id,s.title,b.state,b.learner_id,e.starts_at,e.ends_at FROM conference_bookings b JOIN conference_slots sl ON sl.id=b.slot_id JOIN conference_series s ON s.id=sl.series_id JOIN calendar_events e ON e.id=sl.event_id WHERE (p_after IS NULL OR b.id>p_after) AND becomuna_auth.can_read_conference(b.id,false) ORDER BY b.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_conferences(integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_conferences(integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_dependents(p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(authority_id uuid, person_id uuid, given_name text, family_name text, scope jsonb, valid_from timestamp with time zone, valid_to timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT g.id,p.id,p.given_name,p.family_name,g.scope,g.valid_from,g.valid_to FROM guardian_authorities g JOIN persons p ON p.id=g.dependent_id WHERE g.guardian_id=becomuna_auth.actor() AND g.revoked_at IS NULL AND g.valid_from<=now() AND (g.valid_to IS NULL OR g.valid_to>now()) AND (p_after IS NULL OR g.id>p_after) ORDER BY g.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_dependents(integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_dependents(integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_supervision(p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(assignment_id uuid, block_id uuid, operation_id uuid, role text, space_name text, starts_at timestamp with time zone, ends_at timestamp with time zone, assigned_at timestamp with time zone, released_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT ss.id,b.id,b.operation_id,ss.role,sp.name,e.starts_at,e.ends_at,ss.assigned_at,ss.released_at FROM supervision_staff ss JOIN supervision_blocks b ON b.id=ss.block_id JOIN calendar_events e ON e.id=b.event_id JOIN spaces sp ON sp.id=b.space_id WHERE ss.person_id=becomuna_auth.actor() AND (p_after IS NULL OR ss.id>p_after) ORDER BY ss.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_supervision(integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_supervision(integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_invoices(p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(invoice_id uuid, issuer_id uuid, currency text, state text, issued_at timestamp with time zone, total numeric, allocated numeric, outstanding numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT i.id,i.issuer_id,i.currency,i.state,i.issued_at,coalesce(b.total,0),coalesce(b.allocated,0),coalesce(b.outstanding,0) FROM invoices i LEFT JOIN LATERAL (SELECT sum(v.line_amount) total,sum(v.allocated) allocated,sum(v.outstanding) outstanding FROM invoice_lines l CROSS JOIN LATERAL invoice_line_balance(l.id) v WHERE l.invoice_id=i.id AND l.invoice_state<>'void') b ON true WHERE i.payer_person_id=becomuna_auth.actor() AND (p_after IS NULL OR i.id>p_after) ORDER BY i.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_invoices(integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_invoices(integer,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_entitlements(p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(entitlement_id uuid, offering_version_id uuid, title text, state text, valid_from timestamp with time zone, valid_to timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT e.id,e.offering_version_id,o.title,e.state,e.valid_from,e.valid_to FROM entitlements e JOIN offering_versions v ON v.id=e.offering_version_id JOIN offerings o ON o.id=v.offering_id WHERE e.person_id=becomuna_auth.actor() AND (p_after IS NULL OR e.id>p_after) ORDER BY e.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$;
REVOKE ALL ON FUNCTION becomuna_auth.my_entitlements(integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_entitlements(integer,uuid) TO becomuna_app;

-- api_foundation.sql
-- Narrow API foundation commands and projections.
-- Security definer, fixed search_path, executable only by becomuna_app.
-- These functions establish a verified session from an issuer/subject binding and
-- expose scoped reads. They do not grant table writes to the application role.

CREATE OR REPLACE FUNCTION becomuna_auth.open_oidc_session(
  p_issuer text,
  p_subject text,
  p_token_digest text,
  p_expires_at timestamptz,
  p_session uuid,
  p_context uuid
) RETURNS TABLE (
  session_id uuid,
  account_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  grant_id uuid,
  expires_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  ident auth_identities%ROWTYPE;
  acct accounts%ROWTYPE;
  grant_row account_person_grants%ROWTYPE;
  person_row persons%ROWTYPE;
  existing auth_sessions%ROWTYPE;
  opened_at timestamptz;
BEGIN
  IF p_issuer IS NULL OR btrim(p_issuer) = '' OR p_subject IS NULL OR btrim(p_subject) = ''
     OR p_token_digest IS NULL OR length(p_token_digest) < 32
     OR p_session IS NULL OR p_context IS NULL THEN
    RAISE EXCEPTION 'session request invalid' USING ERRCODE = 'check_violation';
  END IF;
  opened_at := clock_timestamp();
  IF p_expires_at IS NULL OR p_expires_at <= opened_at THEN
    RAISE EXCEPTION 'session expiry invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO ident FROM auth_identities WHERE issuer = p_issuer AND subject = p_subject;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'identity not bound' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO acct FROM accounts WHERE id = ident.account_id;
  IF acct.status IS DISTINCT FROM 'active' THEN
    RAISE EXCEPTION 'account disabled' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO grant_row FROM account_person_grants g
   WHERE g.account_id = acct.id AND g.grant_kind = 'self' AND g.revoked_at IS NULL
     AND g.valid_from <= opened_at AND (g.valid_to IS NULL OR g.valid_to > opened_at);
  IF NOT FOUND THEN
    RAISE EXCEPTION 'actor grant invalid' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO person_row FROM persons WHERE id = grant_row.person_id AND status = 'active';
  IF NOT FOUND THEN
    RAISE EXCEPTION 'account disabled' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM auth_sessions WHERE token_digest = p_token_digest;
  IF FOUND THEN
    IF existing.account_id <> acct.id OR existing.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'session credential conflict' USING ERRCODE = 'unique_violation';
    END IF;
    session_id := existing.id;
    account_id := existing.account_id;
    person_id := existing.actor_person_id;
    given_name := person_row.given_name;
    family_name := person_row.family_name;
    grant_id := existing.self_grant_id;
    expires_at := existing.expires_at;
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO auth_sessions(
    id, account_id, token_digest, expires_at, actor_person_id, self_grant_id,
    authenticated_at, last_activity_at, authentication_method
  ) VALUES (
    p_session, acct.id, p_token_digest, p_expires_at, person_row.id, grant_row.id,
    opened_at, opened_at, 'oidc'
  );
  INSERT INTO auth_session_contexts(
    id, session_id, account_id, represented_person_id, representation_grant_id,
    mode, grant_kind, valid_from
  ) VALUES (
    p_context, p_session, acct.id, person_row.id, grant_row.id, 'self', 'self', opened_at
  );
  session_id := p_session;
  account_id := acct.id;
  person_id := person_row.id;
  given_name := person_row.given_name;
  family_name := person_row.family_name;
  grant_id := grant_row.id;
  expires_at := p_expires_at;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.resolve_session(p_digest text)
RETURNS TABLE (
  session_id uuid,
  account_id uuid,
  actor_person_id uuid,
  represented_person_id uuid,
  grant_id uuid,
  grant_kind text,
  purpose text,
  given_name text,
  family_name text,
  represented_given_name text,
  represented_family_name text,
  expires_at timestamptz,
  authentication_method text,
  allowed boolean,
  code text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  sess auth_sessions%ROWTYPE;
  decision record;
  ctx auth_session_contexts%ROWTYPE;
BEGIN
  IF p_digest IS NULL OR length(p_digest) < 32 THEN
    RETURN;
  END IF;
  SELECT * INTO sess FROM auth_sessions WHERE token_digest = p_digest;
  IF NOT FOUND THEN
    RETURN;
  END IF;
  SELECT * INTO decision FROM session_status(sess.id, clock_timestamp());
  SELECT * INTO ctx FROM auth_session_contexts c
   WHERE c.session_id = sess.id AND c.ended_at IS NULL
   ORDER BY c.valid_from DESC LIMIT 1;
  session_id := sess.id;
  account_id := sess.account_id;
  actor_person_id := sess.actor_person_id;
  represented_person_id := decision.represented_person_id;
  grant_id := ctx.representation_grant_id;
  grant_kind := ctx.grant_kind;
  purpose := ctx.reason;
  expires_at := sess.expires_at;
  authentication_method := sess.authentication_method;
  allowed := decision.allowed;
  code := decision.code;
  SELECT p.given_name, p.family_name INTO given_name, family_name
    FROM persons p WHERE p.id = sess.actor_person_id;
  SELECT p.given_name, p.family_name INTO represented_given_name, represented_family_name
    FROM persons p WHERE p.id = decision.represented_person_id;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_contexts(p_session uuid, p_digest text)
RETURNS TABLE (
  grant_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  grant_kind text,
  purpose text,
  valid_to timestamptz,
  selected boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE sess auth_sessions%ROWTYPE;
BEGIN
  SELECT * INTO sess FROM auth_sessions WHERE id = p_session AND token_digest = p_digest;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid command session' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT g.id, g.person_id, p.given_name, p.family_name, g.grant_kind, g.purpose, g.valid_to,
         EXISTS (
           SELECT 1 FROM auth_session_contexts c
            WHERE c.session_id = sess.id AND c.ended_at IS NULL AND c.representation_grant_id = g.id
         )
  FROM account_person_grants g
  JOIN persons p ON p.id = g.person_id
  WHERE g.account_id = sess.account_id
    AND g.revoked_at IS NULL
    AND g.valid_from <= clock_timestamp()
    AND (g.valid_to IS NULL OR g.valid_to > clock_timestamp())
  ORDER BY g.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.select_context(
  p_session uuid,
  p_digest text,
  p_grant uuid,
  p_new_digest text,
  p_context uuid
) RETURNS TABLE (
  session_id uuid,
  represented_person_id uuid,
  grant_id uuid,
  grant_kind text,
  purpose text,
  given_name text,
  family_name text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  sess auth_sessions%ROWTYPE;
  grant_row account_person_grants%ROWTYPE;
  decision record;
  opened_at timestamptz;
  mode_value text;
BEGIN
  IF p_new_digest IS NULL OR length(p_new_digest) < 32 OR p_context IS NULL THEN
    RAISE EXCEPTION 'session request invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO sess FROM auth_sessions WHERE id = p_session AND token_digest = p_digest FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid command session' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO decision FROM session_status(sess.id, clock_timestamp());
  IF decision.allowed IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'invalid command session' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO grant_row FROM account_person_grants g
   WHERE g.id = p_grant AND g.account_id = sess.account_id AND g.revoked_at IS NULL
     AND g.valid_from <= clock_timestamp() AND (g.valid_to IS NULL OR g.valid_to > clock_timestamp());
  IF NOT FOUND THEN
    RAISE EXCEPTION 'context not found' USING ERRCODE = 'no_data_found';
  END IF;
  opened_at := clock_timestamp();
  UPDATE auth_session_contexts AS open_context
     SET ended_at = opened_at
   WHERE open_context.session_id = sess.id AND open_context.ended_at IS NULL;
  IF grant_row.grant_kind = 'delegated_representation' THEN
    mode_value := 'delegated';
  ELSE
    mode_value := 'self';
  END IF;
  INSERT INTO auth_session_contexts(
    id, session_id, account_id, represented_person_id, representation_grant_id,
    mode, grant_kind, reason, valid_from, valid_to
  ) VALUES (
    p_context, sess.id, sess.account_id, grant_row.person_id, grant_row.id,
    mode_value, grant_row.grant_kind,
    CASE WHEN mode_value = 'delegated' THEN grant_row.purpose ELSE NULL END,
    opened_at,
    CASE WHEN mode_value = 'delegated' THEN grant_row.valid_to ELSE NULL END
  );
  UPDATE auth_sessions SET token_digest = p_new_digest, last_activity_at = opened_at WHERE id = sess.id;
  session_id := sess.id;
  represented_person_id := grant_row.person_id;
  grant_id := grant_row.id;
  grant_kind := grant_row.grant_kind;
  purpose := grant_row.purpose;
  SELECT p.given_name, p.family_name INTO given_name, family_name
    FROM persons p WHERE p.id = grant_row.person_id;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.revoke_session(p_session uuid, p_digest text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE sess auth_sessions%ROWTYPE;
BEGIN
  SELECT * INTO sess FROM auth_sessions WHERE id = p_session AND token_digest = p_digest FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'invalid command session' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF sess.revoked_at IS NULL THEN
    UPDATE auth_sessions SET revoked_at = clock_timestamp() WHERE id = sess.id;
  END IF;
  RETURN sess.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.actor_organizations()
RETURNS TABLE (organization_id uuid, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT DISTINCT org.id, org.name
  FROM role_assignments ra
  JOIN entity_refs s ON s.id = ra.scope_id
  LEFT JOIN operations op_direct ON op_direct.id = s.operation_id
  LEFT JOIN classes c ON c.id = s.class_id
  LEFT JOIN deployments d ON d.id = COALESCE(s.deployment_id, c.deployment_id)
  LEFT JOIN operations op_dep ON op_dep.id = d.operation_id
  JOIN organizations org ON org.id = COALESCE(s.organization_id, op_direct.operator_id, op_dep.operator_id)
  WHERE ra.person_id = becomuna_auth.actor()
    AND ra.revoked_at IS NULL
    AND ra.valid_from <= now()
    AND (ra.valid_to IS NULL OR ra.valid_to > now())
  ORDER BY org.name, org.id
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.class_access(p_class uuid)
RETURNS TABLE (
  class_id uuid,
  title text,
  state text,
  delivery_mode text,
  as_teacher boolean,
  as_learner boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT c.id, c.title, c.state, c.delivery_mode,
    EXISTS (
      SELECT 1 FROM class_staff_assignments a
      WHERE a.class_id = c.id AND a.person_id = becomuna_auth.actor()
        AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now())
    ),
    EXISTS (
      SELECT 1 FROM class_enrollments ce
      WHERE ce.class_id = c.id AND ce.person_id = becomuna_auth.actor()
        AND ce.state IN ('active', 'pending')
        AND ce.starts_at <= now() AND (ce.ends_at IS NULL OR ce.ends_at > now())
    )
  FROM classes c
  WHERE c.id = p_class
    AND (
      EXISTS (
        SELECT 1 FROM class_staff_assignments a
        WHERE a.class_id = c.id AND a.person_id = becomuna_auth.actor()
          AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now())
      )
      OR EXISTS (
        SELECT 1 FROM class_enrollments ce
        WHERE ce.class_id = c.id AND ce.person_id = becomuna_auth.actor()
          AND ce.state IN ('active', 'pending')
          AND ce.starts_at <= now() AND (ce.ends_at IS NULL OR ce.ends_at > now())
      )
    )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.class_schedule_upcoming(
  p_class uuid,
  p_limit integer DEFAULT 4
) RETURNS TABLE (
  session_id uuid,
  state text,
  delivery_mode text,
  event_title text,
  scheduled_start timestamptz,
  scheduled_end timestamptz,
  actual_start timestamptz,
  actual_end timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT s.id, s.state, s.delivery_mode, e.title, e.starts_at, e.ends_at, s.actual_start, s.actual_end
  FROM class_sessions s
  LEFT JOIN calendar_events e ON e.id = s.event_id
  WHERE s.class_id = p_class
    AND (e.starts_at IS NULL OR e.starts_at >= now())
    AND (
      EXISTS (
        SELECT 1 FROM class_enrollments ce
        WHERE ce.class_id = p_class AND ce.person_id = becomuna_auth.actor()
          AND ce.state IN ('active', 'pending')
          AND ce.starts_at <= now() AND (ce.ends_at IS NULL OR ce.ends_at > now())
      )
      OR EXISTS (
        SELECT 1 FROM class_staff_assignments a
        WHERE a.class_id = p_class AND a.person_id = becomuna_auth.actor()
          AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now())
      )
    )
  ORDER BY e.starts_at NULLS LAST, s.id
  LIMIT greatest(1, least(coalesce(p_limit, 4), 4))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.class_submissions(
  p_class uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE (
  submission_id uuid,
  revision_id uuid,
  recipient_id uuid,
  assignment_id uuid,
  evaluation_id uuid,
  learner_person_id uuid,
  given_name text,
  family_name text,
  state text,
  revision integer,
  expected_head integer,
  points numeric,
  feedback text,
  released_at timestamptz,
  response jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT s.id, sr.id, s.recipient_id, a.id, e.id, ce.person_id, p.given_name, p.family_name, s.state,
         sr.revision,
         COALESCE((SELECT max(v.revision) FROM evaluation_revisions v WHERE v.evaluation_id = e.id), 0),
         head.points, head.feedback, head.released_at, sr.response
  FROM submissions s
  JOIN assignment_recipients ar ON ar.id = s.recipient_id
  JOIN class_enrollments ce ON ce.id = ar.class_enrollment_id
  JOIN persons p ON p.id = ce.person_id
  JOIN assignment_revisions r ON r.id = ar.assignment_revision_id
  JOIN assignments a ON a.id = r.assignment_id
  JOIN LATERAL (
    SELECT x.* FROM submission_revisions x
    WHERE x.submission_id = s.id
    ORDER BY x.revision DESC
    LIMIT 1
  ) sr ON true
  LEFT JOIN gradebook_items i
    ON i.assignment_id = a.id AND i.class_id = ce.class_id AND i.administration_key = 'none'
  LEFT JOIN evaluations e ON e.item_id = i.id AND e.class_enrollment_id = ce.id
  LEFT JOIN LATERAL (
    SELECT v.points, v.feedback, v.released_at
    FROM evaluation_revisions v
    WHERE v.evaluation_id = e.id
    ORDER BY v.revision DESC
    LIMIT 1
  ) head ON true
  WHERE ce.class_id = p_class
    AND (p_after IS NULL OR s.id > p_after)
    AND EXISTS (
      SELECT 1 FROM class_staff_assignments ca
      WHERE ca.class_id = p_class AND ca.person_id = becomuna_auth.actor()
        AND ca.role IN ('teacher', 'instructor', 'grader')
        AND ca.valid_from <= now() AND (ca.valid_to IS NULL OR ca.valid_to > now())
    )
  ORDER BY s.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.available_conference_slots(
  p_learner uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE (
  slot_id uuid,
  series_id uuid,
  title text,
  starts_at timestamptz,
  ends_at timestamptz,
  capacity integer,
  booked integer,
  remaining integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT sl.id, series.id, series.title, ev.starts_at, ev.ends_at, sl.capacity,
         COALESCE(booked.count, 0)::integer,
         (sl.capacity - COALESCE(booked.count, 0))::integer
  FROM conference_slots sl
  JOIN conference_series series ON series.id = sl.series_id
  JOIN calendar_events ev ON ev.id = sl.event_id
  LEFT JOIN LATERAL (
    SELECT count(*) AS count
    FROM conference_bookings b
    WHERE b.slot_id = sl.id AND b.state IN ('booked', 'completed', 'no_show')
  ) booked ON true
  WHERE (p_after IS NULL OR sl.id > p_after)
    AND series.state = 'published'
    AND ev.state = 'scheduled'
    AND ev.starts_at > now()
    AND (
      becomuna_auth.actor() = p_learner
      OR EXISTS (
        SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id = becomuna_auth.actor() AND ga.dependent_id = p_learner
          AND ga.valid_from <= now() AND (ga.valid_to IS NULL OR ga.valid_to > now())
          AND ga.revoked_at IS NULL
          AND ga.scope @> '{"conference":true}'::jsonb
      )
    )
    AND EXISTS (
      SELECT 1 FROM enrollments e
      JOIN deployments d ON d.id = e.deployment_id
      WHERE e.person_id = p_learner AND d.operation_id = series.operation_id
        AND e.state = 'active' AND e.starts_at <= now()
        AND (e.ends_at IS NULL OR e.ends_at > now())
    )
  ORDER BY sl.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.organization_invoices(
  p_organization uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE (
  invoice_id uuid,
  issuer_id uuid,
  issuer_name text,
  payer_organization_id uuid,
  payer_name text,
  currency text,
  state text,
  issued_at timestamptz,
  total numeric,
  allocated numeric,
  outstanding numeric
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT i.id, i.issuer_id, issuer.name, i.payer_id, payer.name, i.currency, i.state, i.issued_at,
         COALESCE(b.total, 0), COALESCE(b.allocated, 0), COALESCE(b.outstanding, 0)
  FROM invoices i
  JOIN organizations issuer ON issuer.id = i.issuer_id
  LEFT JOIN organizations payer ON payer.id = i.payer_id
  LEFT JOIN LATERAL (
    SELECT sum(v.line_amount) AS total, sum(v.allocated) AS allocated, sum(v.outstanding) AS outstanding
    FROM invoice_lines l
    CROSS JOIN LATERAL invoice_line_balance(l.id) v
    WHERE l.invoice_id = i.id AND l.invoice_state <> 'void'
  ) b ON true
  WHERE (i.issuer_id = p_organization OR i.payer_id = p_organization)
    AND (p_after IS NULL OR i.id > p_after)
    AND EXISTS (
      SELECT 1 FROM operations o
      WHERE o.operator_id = p_organization
        AND becomuna_auth.has_role_permission(o.id, NULL, NULL, 'read_finance')
    )
  ORDER BY i.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.invoice_detail(p_invoice uuid)
RETURNS TABLE (
  invoice_id uuid,
  issuer_id uuid,
  issuer_name text,
  payer_person_id uuid,
  payer_organization_id uuid,
  currency text,
  state text,
  issued_at timestamptz,
  total numeric,
  allocated numeric,
  outstanding numeric,
  line_id uuid,
  description text,
  line_amount numeric,
  line_allocated numeric,
  line_outstanding numeric
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT i.id, i.issuer_id, issuer.name, i.payer_person_id, i.payer_id, i.currency, i.state, i.issued_at,
         COALESCE(b.total, 0), COALESCE(b.allocated, 0), COALESCE(b.outstanding, 0),
         l.id, l.description, v.line_amount, v.allocated, v.outstanding
  FROM invoices i
  JOIN organizations issuer ON issuer.id = i.issuer_id
  LEFT JOIN LATERAL (
    SELECT sum(x.line_amount) AS total, sum(x.allocated) AS allocated, sum(x.outstanding) AS outstanding
    FROM invoice_lines line
    CROSS JOIN LATERAL invoice_line_balance(line.id) x
    WHERE line.invoice_id = i.id AND line.invoice_state <> 'void'
  ) b ON true
  LEFT JOIN invoice_lines l ON l.invoice_id = i.id
  LEFT JOIN LATERAL invoice_line_balance(l.id) v ON l.id IS NOT NULL
  WHERE i.id = p_invoice AND becomuna_auth.can_read_invoice(i.id)
  ORDER BY l.id
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.actor_workspaces()
RETURNS TABLE (
  organization_id uuid,
  organization_name text,
  operation_id uuid,
  operation_name text,
  site_id uuid,
  site_name text,
  role_code text,
  permission_code text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH assigned AS (
    SELECT r.code AS role_code, perm.code AS permission_code, s.organization_id, s.site_id,
           s.operation_id, s.class_id, s.deployment_id
    FROM role_assignments ra
    JOIN roles r ON r.id = ra.role_id
    JOIN role_permissions rp ON rp.role_id = r.id
    JOIN permissions perm ON perm.id = rp.permission_id
    JOIN entity_refs s ON s.id = ra.scope_id
    WHERE ra.person_id = becomuna_auth.actor()
      AND ra.revoked_at IS NULL
      AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
  ),
  resolved AS (
    SELECT assigned.role_code, assigned.permission_code,
      COALESCE(
        assigned.organization_id,
        direct_operation.operator_id,
        deployment_operation.operator_id,
        class_operation.operator_id,
        scope_site.owner_id
      ) AS organization_id,
      COALESCE(assigned.operation_id, deployment.operation_id, class_deployment.operation_id) AS operation_id,
      assigned.site_id
    FROM assigned
    LEFT JOIN operations direct_operation ON direct_operation.id = assigned.operation_id
    LEFT JOIN sites scope_site ON scope_site.id = assigned.site_id
    LEFT JOIN deployments deployment ON deployment.id = assigned.deployment_id
    LEFT JOIN operations deployment_operation ON deployment_operation.id = deployment.operation_id
    LEFT JOIN classes class_row ON class_row.id = assigned.class_id
    LEFT JOIN deployments class_deployment ON class_deployment.id = class_row.deployment_id
    LEFT JOIN operations class_operation ON class_operation.id = class_deployment.operation_id
  )
  SELECT org.id, org.name, operation_row.id, operation_row.name, site.id, site.name,
         resolved.role_code, resolved.permission_code
  FROM resolved
  JOIN organizations org ON org.id = resolved.organization_id
  LEFT JOIN operations operation_row ON operation_row.id = resolved.operation_id
  LEFT JOIN operation_sites placement
    ON resolved.site_id IS NULL
   AND placement.operation_id = resolved.operation_id
   AND placement.valid_from <= now()
   AND (placement.valid_to IS NULL OR placement.valid_to > now())
  LEFT JOIN sites site ON site.id = COALESCE(resolved.site_id, placement.site_id)
  ORDER BY org.name, operation_row.name NULLS LAST, site.name NULLS LAST,
           resolved.role_code, resolved.permission_code
$$;

REVOKE ALL ON FUNCTION becomuna_auth.open_oidc_session(text, text, text, timestamptz, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.resolve_session(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_contexts(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.select_context(uuid, text, uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_session(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.actor_organizations() FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_access(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_schedule_upcoming(uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_submissions(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.available_conference_slots(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_invoices(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.invoice_detail(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.actor_workspaces() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.open_oidc_session(text, text, text, timestamptz, uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.resolve_session(text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_contexts(uuid, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.select_context(uuid, text, uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_session(uuid, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.actor_organizations() TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_access(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_schedule_upcoming(uuid, integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_submissions(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.available_conference_slots(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_invoices(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.invoice_detail(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.actor_workspaces() TO becomuna_app;

-- forward/0003-request-context.sql
-- Workspace scope for one class. The actor remains the authenticated person.
-- A row exists only when class_access already admits that actor as teacher or learner.
CREATE OR REPLACE FUNCTION becomuna_auth.class_scope(p_class uuid)
RETURNS TABLE (
  class_id uuid,
  organization_id uuid,
  operation_id uuid,
  as_teacher boolean,
  as_learner boolean
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
  SELECT access.class_id, operation.operator_id, deployment.operation_id,
         access.as_teacher, access.as_learner
  FROM becomuna_auth.class_access(p_class) AS access
  JOIN classes AS class_row ON class_row.id = access.class_id
  JOIN deployments AS deployment ON deployment.id = class_row.deployment_id
  JOIN operations AS operation ON operation.id = deployment.operation_id
$$;

REVOKE ALL ON FUNCTION becomuna_auth.class_scope(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_scope(uuid) TO becomuna_app;

-- forward/0004-identity-organizations.sql
-- Identity, organization, site, role, network, and tag commands.
-- Security definer, fixed search path, executable only by becomuna_app.
-- Tags and affiliations do not grant role permissions.
-- 0001, 0002, and 0003 stay immutable; this file is applied by 0004-identity-organizations.

CREATE OR REPLACE FUNCTION becomuna_auth.organization_of_ref(p_ref uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT COALESCE(
    scope.organization_id,
    direct_operation.operator_id,
    deployment_operation.operator_id,
    class_operation.operator_id,
    scope_site.owner_id,
    network.owner_id
  )
  FROM entity_refs scope
  LEFT JOIN operations direct_operation ON direct_operation.id = scope.operation_id
  LEFT JOIN sites scope_site ON scope_site.id = scope.site_id
  LEFT JOIN deployments deployment ON deployment.id = scope.deployment_id
  LEFT JOIN operations deployment_operation ON deployment_operation.id = deployment.operation_id
  LEFT JOIN classes class_row ON class_row.id = scope.class_id
  LEFT JOIN deployments class_deployment ON class_deployment.id = class_row.deployment_id
  LEFT JOIN operations class_operation ON class_operation.id = class_deployment.operation_id
  LEFT JOIN networks network ON network.id = scope.network_id
  WHERE scope.id = p_ref
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.actor_has_permission(p_permission text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM role_assignments ra
    JOIN role_permissions rp ON rp.role_id = ra.role_id
    JOIN permissions perm ON perm.id = rp.permission_id
    WHERE ra.person_id = becomuna_auth.actor()
      AND perm.code = p_permission
      AND ra.revoked_at IS NULL
      AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
  )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.actor_has_organization_permission(
  p_organization uuid,
  p_permission text
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM role_assignments ra
    JOIN role_permissions rp ON rp.role_id = ra.role_id
    JOIN permissions perm ON perm.id = rp.permission_id
    JOIN entity_refs scope ON scope.id = ra.scope_id
    WHERE ra.person_id = becomuna_auth.actor()
      AND perm.code = p_permission
      AND ra.revoked_at IS NULL
      AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND scope.kind = 'organization'
      AND scope.organization_id = p_organization
  )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.scope_covers(p_authority uuid, p_target uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM entity_refs authority
    JOIN entity_refs target ON target.id = p_target
    LEFT JOIN classes target_class ON target_class.id = target.class_id
    LEFT JOIN deployments class_deployment ON class_deployment.id = target_class.deployment_id
    LEFT JOIN deployments target_deployment ON target_deployment.id = target.deployment_id
    LEFT JOIN operation_sites site_link
      ON site_link.site_id = target.site_id
     AND site_link.valid_to IS NULL
    WHERE authority.id = p_authority
      AND (
        authority.id = target.id
        OR (
          authority.kind = 'organization'
          AND becomuna_auth.organization_of_ref(target.id) = authority.organization_id
        )
        OR (
          authority.kind = 'operation'
          AND (
            target.operation_id = authority.operation_id
            OR class_deployment.operation_id = authority.operation_id
            OR target_deployment.operation_id = authority.operation_id
            OR site_link.operation_id = authority.operation_id
          )
        )
        OR (authority.kind = 'site' AND target.site_id = authority.site_id)
        OR (authority.kind = 'network' AND target.network_id = authority.network_id)
        OR (authority.kind = 'class' AND target.class_id = authority.class_id)
      )
  )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.actor_covers(p_target uuid, p_permission text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM role_assignments ra
    JOIN role_permissions rp ON rp.role_id = ra.role_id
    JOIN permissions perm ON perm.id = rp.permission_id
    WHERE ra.person_id = becomuna_auth.actor()
      AND perm.code = p_permission
      AND ra.revoked_at IS NULL
      AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.scope_covers(ra.scope_id, p_target)
  )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.actor_reads_scope(p_target uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT becomuna_auth.actor_covers(p_target, 'read_directory')
      OR becomuna_auth.actor_covers(p_target, 'manage_organization')
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.actor_has_any_directory(p_organization uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1
    FROM role_assignments ra
    JOIN role_permissions rp ON rp.role_id = ra.role_id
    JOIN permissions perm ON perm.id = rp.permission_id
    WHERE ra.person_id = becomuna_auth.actor()
      AND perm.code IN ('read_directory', 'manage_organization')
      AND ra.revoked_at IS NULL
      AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
  )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.ensure_permission(p_code text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE existing_id uuid;
BEGIN
  SELECT id INTO existing_id FROM permissions WHERE code = p_code;
  IF NOT FOUND THEN
    existing_id := gen_random_uuid();
    INSERT INTO permissions (id, code) VALUES (existing_id, p_code);
  END IF;
  RETURN existing_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ensure_role(p_code text, p_name text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE existing_id uuid;
BEGIN
  SELECT id INTO existing_id FROM roles WHERE code = p_code;
  IF NOT FOUND THEN
    existing_id := gen_random_uuid();
    INSERT INTO roles (id, code, name) VALUES (existing_id, p_code, p_name);
  END IF;
  RETURN existing_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ensure_role_permission(p_role uuid, p_permission text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE permission_uuid uuid;
BEGIN
  permission_uuid := becomuna_auth.ensure_permission(p_permission);
  INSERT INTO role_permissions (id, role_id, permission_id)
  SELECT gen_random_uuid(), p_role, permission_uuid
  WHERE NOT EXISTS (
    SELECT 1 FROM role_permissions existing
    WHERE existing.role_id = p_role AND existing.permission_id = permission_uuid
  );
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.require_directory(p_organization uuid)
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.actor_has_any_directory(p_organization) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.require_manager(p_organization uuid)
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  IF NOT becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.resolve_scope_ref(
  p_organization uuid,
  p_kind text,
  p_id uuid
) RETURNS uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE ref uuid; owner uuid;
BEGIN
  IF p_kind = 'organization' THEN
    IF p_id IS DISTINCT FROM p_organization THEN
      RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT id INTO ref FROM entity_refs WHERE organization_id = p_id AND kind = 'organization';
  ELSIF p_kind = 'operation' THEN
    SELECT operator_id INTO owner FROM operations WHERE id = p_id;
    IF owner IS DISTINCT FROM p_organization THEN
      RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT id INTO ref FROM entity_refs WHERE operation_id = p_id AND kind = 'operation';
  ELSIF p_kind = 'site' THEN
    SELECT owner_id INTO owner FROM sites WHERE id = p_id;
    IF owner IS DISTINCT FROM p_organization THEN
      RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT id INTO ref FROM entity_refs WHERE site_id = p_id AND kind = 'site';
  ELSIF p_kind = 'network' THEN
    SELECT owner_id INTO owner FROM networks WHERE id = p_id;
    IF owner IS DISTINCT FROM p_organization THEN
      RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT id INTO ref FROM entity_refs WHERE network_id = p_id AND kind = 'network';
  ELSIF p_kind = 'class' THEN
    SELECT class_operation.operator_id INTO owner
      FROM classes class_row
      JOIN deployments class_deployment ON class_deployment.id = class_row.deployment_id
      JOIN operations class_operation ON class_operation.id = class_deployment.operation_id
     WHERE class_row.id = p_id;
    IF owner IS DISTINCT FROM p_organization THEN
      RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT id INTO ref FROM entity_refs WHERE class_id = p_id AND kind = 'class';
  ELSE
    RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF ref IS NULL THEN
    RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
  END IF;
  RETURN ref;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.staff_role(p_code text, p_scope_kind text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE role_id uuid;
BEGIN
  IF p_code = 'organization_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('organization_administrator', 'Organization administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    RETURN role_id;
  END IF;
  IF p_code = 'partner_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('partner_administrator', 'Partner administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'coordinate_partner');
    RETURN role_id;
  END IF;
  IF p_code = 'registrar' THEN
    IF p_scope_kind NOT IN ('organization', 'operation', 'site', 'network') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('registrar', 'Registrar');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    RETURN role_id;
  END IF;
  IF p_code = 'site_leader' THEN
    IF p_scope_kind IS DISTINCT FROM 'site' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('site_leader', 'Site leader');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    RETURN role_id;
  END IF;
  IF p_code = 'room_facilitator' THEN
    IF p_scope_kind NOT IN ('operation', 'site') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('room_facilitator', 'Room facilitator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'facilitate_room');
    RETURN role_id;
  END IF;
  IF p_code = 'teacher' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    SELECT id INTO role_id FROM roles WHERE code = 'teacher';
    IF role_id IS NULL THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
    RETURN role_id;
  END IF;
  IF p_code = 'learner' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('learner', 'Learner');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_learner');
    RETURN role_id;
  END IF;
  IF p_code = 'guardian' THEN
    IF p_scope_kind NOT IN ('organization', 'operation') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('guardian', 'Guardian');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'guardian_relationship');
    RETURN role_id;
  END IF;
  RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.establish_organization(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_name text,
  p_legal_name text
) RETURNS TABLE (
  id uuid,
  name text,
  legal_name text,
  status text,
  entity_ref_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing organizations%ROWTYPE;
  ref uuid;
  admin_role uuid;
  cleaned_name text;
  cleaned_legal text;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  cleaned_name := btrim(p_name);
  cleaned_legal := NULLIF(btrim(COALESCE(p_legal_name, '')), '');
  IF p_organization IS NULL OR cleaned_name IS NULL OR cleaned_name = '' OR char_length(cleaned_name) > 200 THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT becomuna_auth.actor_has_permission('establish_organization')
     AND NOT becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM organizations WHERE organizations.id = p_organization;
  IF FOUND THEN
    PERFORM becomuna_auth.require_manager(p_organization);
    IF existing.name IS DISTINCT FROM cleaned_name OR existing.legal_name IS DISTINCT FROM cleaned_legal THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    SELECT entity_refs.id INTO ref FROM entity_refs
     WHERE organization_id = p_organization AND kind = 'organization';
    id := existing.id;
    name := existing.name;
    legal_name := existing.legal_name;
    status := existing.status;
    entity_ref_id := ref;
    RETURN NEXT;
    RETURN;
  END IF;
  IF NOT becomuna_auth.actor_has_permission('establish_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO organizations (id, name, legal_name, status)
  VALUES (p_organization, cleaned_name, cleaned_legal, 'active');
  ref := gen_random_uuid();
  INSERT INTO entity_refs (id, organization_id, kind)
  VALUES (ref, p_organization, 'organization');
  admin_role := becomuna_auth.staff_role('organization_administrator', 'organization');
  INSERT INTO role_assignments (id, person_id, role_id, scope_id, valid_from)
  VALUES (gen_random_uuid(), actor_id, admin_role, ref, clock_timestamp());
  id := p_organization;
  name := cleaned_name;
  legal_name := cleaned_legal;
  status := 'active';
  entity_ref_id := ref;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.establish_operation(
  p_session uuid,
  p_digest text,
  p_operation uuid,
  p_organization uuid,
  p_name text,
  p_kind text
) RETURNS TABLE (
  id uuid,
  organization_id uuid,
  name text,
  kind text,
  status text,
  entity_ref_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing operations%ROWTYPE;
  ref uuid;
  cleaned_name text;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  cleaned_name := btrim(p_name);
  IF p_operation IS NULL OR cleaned_name IS NULL OR cleaned_name = '' OR char_length(cleaned_name) > 200
     OR p_kind NOT IN ('school', 'community_learning', 'workforce_training', 'adult_learning', 'youth_learning', 'online_learning', 'other') THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM operations WHERE operations.id = p_operation;
  IF FOUND THEN
    IF existing.operator_id IS DISTINCT FROM p_organization OR existing.name IS DISTINCT FROM cleaned_name
       OR existing.kind IS DISTINCT FROM p_kind THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    SELECT entity_refs.id INTO ref FROM entity_refs WHERE operation_id = p_operation AND kind = 'operation';
    id := existing.id;
    organization_id := existing.operator_id;
    name := existing.name;
    kind := existing.kind;
    status := existing.status;
    entity_ref_id := ref;
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO operations (id, operator_id, name, kind, status)
  VALUES (p_operation, p_organization, cleaned_name, p_kind, 'active');
  ref := gen_random_uuid();
  INSERT INTO entity_refs (id, operation_id, kind) VALUES (ref, p_operation, 'operation');
  id := p_operation;
  organization_id := p_organization;
  name := cleaned_name;
  kind := p_kind;
  status := 'active';
  entity_ref_id := ref;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.establish_site(
  p_session uuid,
  p_digest text,
  p_site uuid,
  p_organization uuid,
  p_operation uuid,
  p_name text,
  p_kind text,
  p_timezone text
) RETURNS TABLE (
  id uuid,
  organization_id uuid,
  operation_id uuid,
  name text,
  kind text,
  timezone text,
  status text,
  entity_ref_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing sites%ROWTYPE;
  ref uuid;
  cleaned_name text;
  cleaned_zone text;
  operator uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  cleaned_name := btrim(p_name);
  cleaned_zone := btrim(p_timezone);
  SELECT operations.operator_id INTO operator FROM operations WHERE operations.id = p_operation;
  IF operator IS DISTINCT FROM p_organization OR p_site IS NULL OR cleaned_name IS NULL OR cleaned_name = ''
     OR char_length(cleaned_name) > 200 OR cleaned_zone IS NULL OR cleaned_zone = ''
     OR p_kind NOT IN ('physical', 'virtual') THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM sites WHERE sites.id = p_site;
  IF FOUND THEN
    IF existing.owner_id IS DISTINCT FROM p_organization OR existing.name IS DISTINCT FROM cleaned_name
       OR existing.kind IS DISTINCT FROM p_kind OR existing.timezone IS DISTINCT FROM cleaned_zone
       OR NOT EXISTS (
         SELECT 1 FROM operation_sites link
         WHERE link.operation_id = p_operation AND link.site_id = p_site AND link.valid_to IS NULL
       ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    SELECT entity_refs.id INTO ref FROM entity_refs WHERE site_id = p_site AND kind = 'site';
    id := existing.id;
    organization_id := existing.owner_id;
    operation_id := p_operation;
    name := existing.name;
    kind := existing.kind;
    timezone := existing.timezone;
    status := existing.status;
    entity_ref_id := ref;
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO sites (id, name, kind, timezone, status, owner_id)
  VALUES (p_site, cleaned_name, p_kind, cleaned_zone, 'active', p_organization);
  ref := gen_random_uuid();
  INSERT INTO entity_refs (id, site_id, kind) VALUES (ref, p_site, 'site');
  INSERT INTO operation_sites (id, operation_id, site_id, valid_from)
  SELECT gen_random_uuid(), p_operation, p_site, clock_timestamp()
  WHERE NOT EXISTS (
    SELECT 1 FROM operation_sites link
    WHERE link.operation_id = p_operation AND link.site_id = p_site AND link.valid_to IS NULL
  );
  INSERT INTO site_organizations (id, site_id, organization_id, role, valid_from)
  SELECT gen_random_uuid(), p_site, p_organization, 'owner', clock_timestamp()
  WHERE NOT EXISTS (
    SELECT 1 FROM site_organizations link
    WHERE link.site_id = p_site AND link.organization_id = p_organization
      AND link.role = 'owner' AND link.valid_to IS NULL
  );
  id := p_site;
  organization_id := p_organization;
  operation_id := p_operation;
  name := cleaned_name;
  kind := p_kind;
  timezone := cleaned_zone;
  status := 'active';
  entity_ref_id := ref;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.establish_space(
  p_session uuid,
  p_digest text,
  p_space uuid,
  p_organization uuid,
  p_site uuid,
  p_name text,
  p_kind text,
  p_capacity integer
) RETURNS TABLE (
  id uuid,
  site_id uuid,
  name text,
  kind text,
  status text,
  capacity integer
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing spaces%ROWTYPE;
  cleaned_name text;
  owner uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  cleaned_name := btrim(p_name);
  SELECT sites.owner_id INTO owner FROM sites WHERE sites.id = p_site;
  IF owner IS DISTINCT FROM p_organization OR p_space IS NULL OR cleaned_name IS NULL OR cleaned_name = ''
     OR p_kind NOT IN ('classroom', 'hall', 'lab', 'office', 'outdoor', 'virtual', 'other')
     OR (p_capacity IS NOT NULL AND p_capacity < 0) THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM spaces WHERE spaces.id = p_space;
  IF FOUND THEN
    IF existing.site_id IS DISTINCT FROM p_site OR existing.name IS DISTINCT FROM cleaned_name
       OR existing.kind IS DISTINCT FROM p_kind OR existing.capacity IS DISTINCT FROM p_capacity THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    id := existing.id;
    site_id := existing.site_id;
    name := existing.name;
    kind := existing.kind;
    status := existing.status;
    capacity := existing.capacity;
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO spaces (id, site_id, name, capacity, kind, status)
  VALUES (p_space, p_site, cleaned_name, p_capacity, p_kind, 'active');
  id := p_space;
  site_id := p_site;
  name := cleaned_name;
  kind := p_kind;
  status := 'active';
  capacity := p_capacity;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.invite_staff(
  p_session uuid,
  p_digest text,
  p_assignment uuid,
  p_person uuid,
  p_account uuid,
  p_grant uuid,
  p_contact uuid,
  p_organization uuid,
  p_given_name text,
  p_family_name text,
  p_email text,
  p_role_code text,
  p_scope_kind text,
  p_scope_id uuid
) RETURNS TABLE (
  assignment_id uuid,
  person_id uuid,
  account_id uuid,
  organization_id uuid,
  role_code text,
  scope_kind text,
  scope_id uuid,
  email text,
  state text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing role_assignments%ROWTYPE;
  role_id uuid;
  scope_ref uuid;
  given text;
  family text;
  cleaned_email text;
  stored_email text;
  stored_role text;
  stored_scope uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  given := btrim(p_given_name);
  family := btrim(p_family_name);
  cleaned_email := lower(btrim(p_email));
  IF p_assignment IS NULL OR p_person IS NULL OR p_account IS NULL OR p_grant IS NULL OR p_contact IS NULL
     OR given IS NULL OR given = '' OR family IS NULL OR family = ''
     OR cleaned_email IS NULL OR cleaned_email !~ '^[^[:space:]@]+@[^[:space:]@]+$'
     OR p_role_code NOT IN (
       'teacher', 'registrar', 'room_facilitator', 'site_leader', 'learner',
       'guardian', 'partner_administrator'
     ) THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  scope_ref := becomuna_auth.resolve_scope_ref(p_organization, p_scope_kind, p_scope_id);
  IF NOT becomuna_auth.actor_covers(scope_ref, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  role_id := becomuna_auth.staff_role(p_role_code, p_scope_kind);
  SELECT * INTO existing FROM role_assignments WHERE role_assignments.id = p_assignment;
  IF FOUND THEN
    SELECT person_contacts.value INTO stored_email
      FROM person_contacts
     WHERE person_contacts.id = p_contact AND person_contacts.person_id = existing.person_id;
    SELECT roles.code INTO stored_role FROM roles WHERE roles.id = existing.role_id;
    stored_scope := existing.scope_id;
    IF existing.person_id IS DISTINCT FROM p_person OR stored_role IS DISTINCT FROM p_role_code
       OR stored_scope IS DISTINCT FROM scope_ref OR stored_email IS DISTINCT FROM cleaned_email
       OR NOT EXISTS (
         SELECT 1 FROM persons
         WHERE persons.id = p_person AND given_name = given AND family_name = family
       ) OR NOT EXISTS (
         SELECT 1 FROM accounts
         JOIN account_person_grants g ON g.account_id = accounts.id
         WHERE accounts.id = p_account AND g.id = p_grant AND g.person_id = p_person AND g.grant_kind = 'self'
       ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    assignment_id := existing.id;
    person_id := existing.person_id;
    account_id := p_account;
    organization_id := p_organization;
    role_code := p_role_code;
    scope_kind := p_scope_kind;
    scope_id := p_scope_id;
    email := cleaned_email;
    state := CASE WHEN existing.revoked_at IS NOT NULL THEN 'revoked'
                  WHEN existing.valid_from = 'infinity'::timestamptz THEN 'pending'
                  ELSE 'active' END;
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO persons (id, given_name, family_name, status)
  VALUES (p_person, given, family, 'active');
  INSERT INTO accounts (id, status) VALUES (p_account, 'pending');
  INSERT INTO account_person_grants (id, account_id, person_id, grant_kind, purpose, valid_from)
  VALUES (p_grant, p_account, p_person, 'self', NULL, clock_timestamp());
  INSERT INTO person_contacts (id, person_id, kind, value)
  VALUES (p_contact, p_person, 'email', cleaned_email);
  INSERT INTO role_assignments (id, person_id, role_id, scope_id, valid_from)
  VALUES (p_assignment, p_person, role_id, scope_ref, 'infinity');
  assignment_id := p_assignment;
  person_id := p_person;
  account_id := p_account;
  organization_id := p_organization;
  role_code := p_role_code;
  scope_kind := p_scope_kind;
  scope_id := p_scope_id;
  email := cleaned_email;
  state := 'pending';
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.bind_staff_identity(
  p_session uuid,
  p_digest text,
  p_identity uuid,
  p_organization uuid,
  p_person uuid,
  p_issuer text,
  p_subject text
) RETURNS TABLE (
  identity_id uuid,
  person_id uuid,
  issuer text,
  account_status text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  acct accounts%ROWTYPE;
  existing auth_identities%ROWTYPE;
  cleaned_issuer text;
  cleaned_subject text;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  cleaned_issuer := btrim(p_issuer);
  cleaned_subject := btrim(p_subject);
  IF p_identity IS NULL OR cleaned_issuer IS NULL OR cleaned_issuer = ''
     OR cleaned_subject IS NULL OR cleaned_subject = '' OR char_length(cleaned_subject) > 200 THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND (ra.valid_from <= now() OR ra.valid_from = 'infinity'::timestamptz)
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT accounts.* INTO acct
    FROM accounts
    JOIN account_person_grants g ON g.account_id = accounts.id
   WHERE g.person_id = p_person AND g.grant_kind = 'self' AND g.revoked_at IS NULL
   ORDER BY g.valid_from DESC
   LIMIT 1;
  IF acct.id IS NULL THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF acct.status = 'disabled' THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM auth_identities WHERE auth_identities.id = p_identity;
  IF FOUND THEN
    IF existing.account_id IS DISTINCT FROM acct.id OR existing.issuer IS DISTINCT FROM cleaned_issuer
       OR existing.subject IS DISTINCT FROM cleaned_subject THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1 FROM auth_identities
      WHERE auth_identities.issuer = cleaned_issuer AND auth_identities.subject = cleaned_subject
    ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    INSERT INTO auth_identities (id, account_id, issuer, subject)
    VALUES (p_identity, acct.id, cleaned_issuer, cleaned_subject);
  END IF;
  IF acct.status = 'pending' THEN
    UPDATE accounts SET status = 'active' WHERE accounts.id = acct.id;
    acct.status := 'active';
  END IF;
  identity_id := p_identity;
  person_id := p_person;
  issuer := cleaned_issuer;
  account_status := acct.status;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.accept_role_assignment(
  p_session uuid,
  p_digest text,
  p_assignment uuid
) RETURNS TABLE (
  assignment_id uuid,
  state text,
  valid_from timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing role_assignments%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO existing FROM role_assignments WHERE id = p_assignment FOR UPDATE;
  IF NOT FOUND OR existing.person_id IS DISTINCT FROM actor_id THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF existing.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF existing.valid_from = 'infinity'::timestamptz THEN
    IF NOT EXISTS (
      SELECT 1 FROM accounts
      JOIN account_person_grants g ON g.account_id = accounts.id
      WHERE g.person_id = actor_id AND g.grant_kind = 'self' AND g.revoked_at IS NULL
        AND accounts.status = 'active'
    ) THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE role_assignments SET valid_from = clock_timestamp() WHERE id = existing.id
    RETURNING role_assignments.valid_from INTO existing.valid_from;
    UPDATE person_contacts SET verified_at = clock_timestamp()
     WHERE person_id = actor_id AND kind = 'email' AND verified_at IS NULL;
  END IF;
  assignment_id := existing.id;
  state := 'active';
  valid_from := existing.valid_from;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.revoke_role_assignment(
  p_session uuid,
  p_digest text,
  p_assignment uuid
) RETURNS TABLE (
  assignment_id uuid,
  state text,
  revoked_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing role_assignments%ROWTYPE;
  org_id uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO existing FROM role_assignments WHERE id = p_assignment FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  org_id := becomuna_auth.organization_of_ref(existing.scope_id);
  IF org_id IS NULL OR NOT becomuna_auth.actor_covers(existing.scope_id, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF existing.revoked_at IS NULL THEN
    UPDATE role_assignments SET revoked_at = clock_timestamp() WHERE id = existing.id
    RETURNING role_assignments.revoked_at INTO existing.revoked_at;
  END IF;
  assignment_id := existing.id;
  state := 'revoked';
  revoked_at := existing.revoked_at;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.assign_role(
  p_session uuid,
  p_digest text,
  p_assignment uuid,
  p_organization uuid,
  p_person uuid,
  p_role_code text,
  p_scope_kind text,
  p_scope_id uuid
) RETURNS TABLE (
  assignment_id uuid,
  person_id uuid,
  role_code text,
  scope_kind text,
  scope_id uuid,
  state text,
  valid_from timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing role_assignments%ROWTYPE;
  role_id uuid;
  scope_ref uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_assignment IS NULL OR p_role_code NOT IN (
    'teacher', 'registrar', 'organization_administrator', 'partner_administrator',
    'room_facilitator', 'site_leader', 'learner', 'guardian'
  ) THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM persons WHERE id = p_person AND status = 'active') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  scope_ref := becomuna_auth.resolve_scope_ref(p_organization, p_scope_kind, p_scope_id);
  IF NOT becomuna_auth.actor_covers(scope_ref, 'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  role_id := becomuna_auth.staff_role(p_role_code, p_scope_kind);
  SELECT * INTO existing FROM role_assignments WHERE role_assignments.id = p_assignment;
  IF FOUND THEN
    IF existing.person_id IS DISTINCT FROM p_person OR existing.role_id IS DISTINCT FROM role_id
       OR existing.scope_id IS DISTINCT FROM scope_ref THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO role_assignments (id, person_id, role_id, scope_id, valid_from)
    VALUES (p_assignment, p_person, role_id, scope_ref, clock_timestamp());
    existing.valid_from := clock_timestamp();
    existing.revoked_at := NULL;
  END IF;
  assignment_id := p_assignment;
  person_id := p_person;
  role_code := p_role_code;
  scope_kind := p_scope_kind;
  scope_id := p_scope_id;
  state := CASE WHEN existing.revoked_at IS NOT NULL THEN 'revoked' ELSE 'active' END;
  valid_from := COALESCE(existing.valid_from, clock_timestamp());
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_organizations(
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  id uuid,
  name text,
  status text,
  entity_ref_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT org.id, org.name, org.status, ref.id
  FROM organizations org
  JOIN entity_refs ref ON ref.organization_id = org.id AND ref.kind = 'organization'
  WHERE becomuna_auth.actor_has_any_directory(org.id)
    AND (p_after IS NULL OR org.id > p_after)
  ORDER BY org.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.get_organization(p_organization uuid)
RETURNS TABLE (
  id uuid,
  name text,
  legal_name text,
  status text,
  entity_ref_id uuid
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT org.id, org.name, org.legal_name, org.status, ref.id
  FROM organizations org
  JOIN entity_refs ref ON ref.organization_id = org.id AND ref.kind = 'organization'
  WHERE org.id = p_organization;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_operations(
  p_organization uuid,
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  id uuid,
  organization_id uuid,
  name text,
  kind text,
  status text,
  entity_ref_id uuid
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT operation_row.id, operation_row.operator_id, operation_row.name, operation_row.kind,
         operation_row.status, ref.id
  FROM operations operation_row
  JOIN entity_refs ref ON ref.operation_id = operation_row.id AND ref.kind = 'operation'
  WHERE operation_row.operator_id = p_organization
    AND becomuna_auth.actor_reads_scope(ref.id)
    AND (p_after IS NULL OR operation_row.id > p_after)
  ORDER BY operation_row.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_sites(
  p_organization uuid,
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  id uuid,
  organization_id uuid,
  name text,
  kind text,
  timezone text,
  status text,
  entity_ref_id uuid
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT site.id, site.owner_id, site.name, site.kind, site.timezone, site.status, ref.id
  FROM sites site
  JOIN entity_refs ref ON ref.site_id = site.id AND ref.kind = 'site'
  WHERE site.owner_id = p_organization
    AND becomuna_auth.actor_reads_scope(ref.id)
    AND (p_after IS NULL OR site.id > p_after)
  ORDER BY site.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_spaces(
  p_organization uuid,
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  id uuid,
  site_id uuid,
  name text,
  kind text,
  status text,
  capacity integer
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT space.id, space.site_id, space.name, space.kind, space.status, space.capacity
  FROM spaces space
  JOIN sites site ON site.id = space.site_id
  JOIN entity_refs ref ON ref.site_id = site.id AND ref.kind = 'site'
  WHERE site.owner_id = p_organization
    AND becomuna_auth.actor_reads_scope(ref.id)
    AND (p_after IS NULL OR space.id > p_after)
  ORDER BY space.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_people(
  p_organization uuid,
  p_limit integer,
  p_after uuid,
  p_role text DEFAULT NULL,
  p_name text DEFAULT NULL
) RETURNS TABLE (
  assignment_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  role_code text,
  scope_kind text,
  scope_id uuid,
  valid_from timestamptz,
  valid_to timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT ra.id, person.id, person.given_name, person.family_name, role_row.code,
         scope.kind,
         COALESCE(scope.organization_id, scope.operation_id, scope.site_id, scope.network_id, scope.class_id),
         ra.valid_from, ra.valid_to
  FROM role_assignments ra
  JOIN persons person ON person.id = ra.person_id
  JOIN roles role_row ON role_row.id = ra.role_id
  JOIN entity_refs scope ON scope.id = ra.scope_id
  WHERE becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
    AND becomuna_auth.actor_reads_scope(ra.scope_id)
    AND ra.revoked_at IS NULL
    AND ra.valid_from <= now()
    AND (ra.valid_to IS NULL OR ra.valid_to > now())
    AND (p_role IS NULL OR role_row.code = p_role)
    AND (
      p_name IS NULL
      OR person.given_name ILIKE p_name || '%'
      OR person.family_name ILIKE p_name || '%'
      OR COALESCE(person.preferred_name, '') ILIKE p_name || '%'
    )
    AND (p_after IS NULL OR ra.id > p_after)
  ORDER BY ra.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_role_assignments(
  p_organization uuid,
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  assignment_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  role_code text,
  scope_kind text,
  scope_id uuid,
  state text,
  valid_from timestamptz,
  valid_to timestamptz,
  revoked_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT ra.id, person.id, person.given_name, person.family_name, role_row.code, scope.kind,
         COALESCE(scope.organization_id, scope.operation_id, scope.site_id, scope.network_id, scope.class_id),
         CASE
           WHEN ra.revoked_at IS NOT NULL THEN 'revoked'
           WHEN ra.valid_from = 'infinity'::timestamptz THEN 'pending'
           WHEN ra.valid_from <= now() AND (ra.valid_to IS NULL OR ra.valid_to > now()) THEN 'active'
           ELSE 'inactive'
         END,
         CASE WHEN ra.valid_from = 'infinity'::timestamptz THEN NULL ELSE ra.valid_from END,
         ra.valid_to,
         ra.revoked_at
  FROM role_assignments ra
  JOIN persons person ON person.id = ra.person_id
  JOIN roles role_row ON role_row.id = ra.role_id
  JOIN entity_refs scope ON scope.id = ra.scope_id
  WHERE becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
    AND becomuna_auth.actor_reads_scope(ra.scope_id)
    AND (p_after IS NULL OR ra.id > p_after)
  ORDER BY ra.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.establish_network(
  p_session uuid,
  p_digest text,
  p_network uuid,
  p_organization uuid,
  p_name text
) RETURNS TABLE (
  id uuid,
  organization_id uuid,
  name text,
  status text,
  entity_ref_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing networks%ROWTYPE;
  ref uuid;
  cleaned_name text;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  cleaned_name := btrim(p_name);
  IF p_network IS NULL OR cleaned_name IS NULL OR cleaned_name = '' OR char_length(cleaned_name) > 200 THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM networks WHERE networks.id = p_network;
  IF FOUND THEN
    IF existing.owner_id IS DISTINCT FROM p_organization OR existing.name IS DISTINCT FROM cleaned_name THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    SELECT entity_refs.id INTO ref FROM entity_refs WHERE network_id = p_network AND kind = 'network';
    id := existing.id;
    organization_id := existing.owner_id;
    name := existing.name;
    status := existing.status;
    entity_ref_id := ref;
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO networks (id, owner_id, name, status)
  VALUES (p_network, p_organization, cleaned_name, 'active');
  ref := gen_random_uuid();
  INSERT INTO entity_refs (id, network_id, kind) VALUES (ref, p_network, 'network');
  id := p_network;
  organization_id := p_organization;
  name := cleaned_name;
  status := 'active';
  entity_ref_id := ref;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_networks(
  p_organization uuid,
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  id uuid,
  organization_id uuid,
  name text,
  status text,
  entity_ref_id uuid
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT network.id, network.owner_id, network.name, network.status, ref.id
  FROM networks network
  JOIN entity_refs ref ON ref.network_id = network.id AND ref.kind = 'network'
  WHERE network.owner_id = p_organization
    AND becomuna_auth.actor_reads_scope(ref.id)
    AND (p_after IS NULL OR network.id > p_after)
  ORDER BY network.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.ensure_relationship_type(
  p_code text,
  p_source_kind text,
  p_target_kind text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE existing_id uuid;
BEGIN
  SELECT id INTO existing_id FROM relationship_types
   WHERE code = p_code AND source_kind = p_source_kind AND target_kind = p_target_kind;
  IF NOT FOUND THEN
    existing_id := gen_random_uuid();
    INSERT INTO relationship_types (id, code, source_kind, target_kind, requires_acyclic)
    VALUES (existing_id, p_code, p_source_kind, p_target_kind, false);
  END IF;
  RETURN existing_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.propose_affiliation(
  p_session uuid,
  p_digest text,
  p_relationship uuid,
  p_type_code text,
  p_source_organization uuid,
  p_target_kind text,
  p_target_id uuid
) RETURNS TABLE (
  id uuid,
  type_code text,
  state text,
  source_kind text,
  source_id uuid,
  target_kind text,
  target_id uuid,
  valid_from timestamptz,
  valid_to timestamptz,
  accepted_by uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing relationships%ROWTYPE;
  type_id uuid;
  source_ref uuid;
  target_ref uuid;
  source_kind_value text;
  opened timestamptz;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_source_organization);
  IF p_relationship IS NULL OR p_type_code NOT IN ('member_of', 'affiliated_with') THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF p_type_code = 'member_of' AND p_target_kind IS DISTINCT FROM 'network' THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF p_type_code = 'affiliated_with' AND p_target_kind IS DISTINCT FROM 'organization' THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  source_kind_value := 'organization';
  source_ref := becomuna_auth.resolve_scope_ref(p_source_organization, 'organization', p_source_organization);
  IF p_target_kind = 'network' THEN
    SELECT entity_refs.id INTO target_ref FROM entity_refs
     WHERE network_id = p_target_id AND kind = 'network';
  ELSE
    SELECT entity_refs.id INTO target_ref FROM entity_refs
     WHERE organization_id = p_target_id AND kind = 'organization';
  END IF;
  IF target_ref IS NULL OR source_ref = target_ref THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  type_id := becomuna_auth.ensure_relationship_type(p_type_code, source_kind_value, p_target_kind);
  SELECT * INTO existing FROM relationships WHERE relationships.id = p_relationship;
  IF FOUND THEN
    IF existing.source_id IS DISTINCT FROM source_ref OR existing.target_id IS DISTINCT FROM target_ref
       OR existing.type_id IS DISTINCT FROM type_id THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    opened := clock_timestamp();
    INSERT INTO relationships (
      id, source_id, target_id, type_id, state, proposed_by, valid_from
    ) VALUES (
      p_relationship, source_ref, target_ref, type_id, 'proposed', actor_id, opened
    );
    existing.state := 'proposed';
    existing.valid_from := opened;
    existing.valid_to := NULL;
    existing.accepted_by := NULL;
  END IF;
  id := p_relationship;
  type_code := p_type_code;
  state := existing.state;
  source_kind := source_kind_value;
  source_id := p_source_organization;
  target_kind := p_target_kind;
  target_id := p_target_id;
  valid_from := existing.valid_from;
  valid_to := existing.valid_to;
  accepted_by := existing.accepted_by;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.affiliation_target_organization(p_relationship uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT CASE
    WHEN target.kind = 'organization' THEN target.organization_id
    WHEN target.kind = 'network' THEN network.owner_id
    ELSE NULL
  END
  FROM relationships relationship_row
  JOIN entity_refs target ON target.id = relationship_row.target_id
  LEFT JOIN networks network ON network.id = target.network_id
  WHERE relationship_row.id = p_relationship
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.accept_affiliation(
  p_session uuid,
  p_digest text,
  p_relationship uuid
) RETURNS TABLE (
  id uuid,
  state text,
  accepted_by uuid,
  valid_from timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing relationships%ROWTYPE;
  target_org uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO existing FROM relationships WHERE relationships.id = p_relationship FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  target_org := becomuna_auth.affiliation_target_organization(p_relationship);
  PERFORM becomuna_auth.require_manager(target_org);
  IF existing.state = 'accepted' THEN
    id := existing.id;
    state := existing.state;
    accepted_by := existing.accepted_by;
    valid_from := existing.valid_from;
    RETURN NEXT;
    RETURN;
  END IF;
  IF existing.state IS DISTINCT FROM 'proposed' THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE relationships
     SET state = 'accepted', accepted_by = actor_id
   WHERE relationships.id = existing.id;
  id := existing.id;
  state := 'accepted';
  accepted_by := actor_id;
  valid_from := existing.valid_from;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.revoke_affiliation(
  p_session uuid,
  p_digest text,
  p_relationship uuid
) RETURNS TABLE (
  id uuid,
  state text,
  valid_to timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing relationships%ROWTYPE;
  source_org uuid;
  target_org uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO existing FROM relationships WHERE relationships.id = p_relationship FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  source_org := becomuna_auth.organization_of_ref(existing.source_id);
  target_org := becomuna_auth.affiliation_target_organization(p_relationship);
  IF NOT (
    becomuna_auth.actor_has_organization_permission(source_org, 'manage_organization')
    OR becomuna_auth.actor_has_organization_permission(target_org, 'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF existing.state IN ('proposed', 'accepted') THEN
    UPDATE relationships
       SET state = 'revoked', valid_to = clock_timestamp()
     WHERE relationships.id = existing.id
    RETURNING relationships.valid_to INTO existing.valid_to;
    existing.state := 'revoked';
  ELSIF existing.state IS DISTINCT FROM 'revoked' THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  id := existing.id;
  state := existing.state;
  valid_to := existing.valid_to;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_affiliations(
  p_organization uuid,
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  id uuid,
  type_code text,
  state text,
  source_kind text,
  source_id uuid,
  target_kind text,
  target_id uuid,
  valid_from timestamptz,
  valid_to timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT relationship_row.id, relationship_type.code, relationship_row.state,
         source.kind,
         COALESCE(source.organization_id, source.network_id),
         target.kind,
         COALESCE(target.organization_id, target.network_id, target.site_id, target.operation_id),
         relationship_row.valid_from, relationship_row.valid_to
  FROM relationships relationship_row
  JOIN relationship_types relationship_type ON relationship_type.id = relationship_row.type_id
  JOIN entity_refs source ON source.id = relationship_row.source_id
  JOIN entity_refs target ON target.id = relationship_row.target_id
  WHERE (
    becomuna_auth.organization_of_ref(relationship_row.source_id) = p_organization
    OR becomuna_auth.affiliation_target_organization(relationship_row.id) = p_organization
  )
    AND (
      becomuna_auth.actor_reads_scope(relationship_row.source_id)
      OR becomuna_auth.actor_reads_scope(relationship_row.target_id)
    )
    AND (p_after IS NULL OR relationship_row.id > p_after)
  ORDER BY relationship_row.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.establish_tag(
  p_session uuid,
  p_digest text,
  p_tag uuid,
  p_organization uuid,
  p_label text
) RETURNS TABLE (
  id uuid,
  organization_id uuid,
  label text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing tags%ROWTYPE;
  cleaned text;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  cleaned := btrim(p_label);
  IF p_tag IS NULL OR cleaned IS NULL OR cleaned = '' OR char_length(cleaned) > 80 THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM tags WHERE tags.id = p_tag;
  IF FOUND THEN
    IF existing.owner_id IS DISTINCT FROM p_organization OR existing.label IS DISTINCT FROM cleaned THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    id := existing.id;
    organization_id := existing.owner_id;
    label := existing.label;
    RETURN NEXT;
    RETURN;
  END IF;
  INSERT INTO tags (id, owner_id, label) VALUES (p_tag, p_organization, cleaned);
  id := p_tag;
  organization_id := p_organization;
  label := cleaned;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_tags(
  p_organization uuid,
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  id uuid,
  organization_id uuid,
  label text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT tag.id, tag.owner_id, tag.label
  FROM tags tag
  WHERE tag.owner_id = p_organization
    AND (p_after IS NULL OR tag.id > p_after)
  ORDER BY tag.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.assign_tag(
  p_session uuid,
  p_digest text,
  p_entity_tag uuid,
  p_organization uuid,
  p_tag uuid,
  p_kind text,
  p_entity uuid
) RETURNS TABLE (
  id uuid,
  tag_id uuid,
  entity_ref_id uuid,
  entity_kind text,
  entity_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing entity_tags%ROWTYPE;
  ref uuid;
  owner uuid;
  assignments_before bigint;
  assignments_after bigint;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  SELECT tags.owner_id INTO owner FROM tags WHERE tags.id = p_tag;
  IF owner IS DISTINCT FROM p_organization THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  ref := becomuna_auth.resolve_scope_ref(p_organization, p_kind, p_entity);
  SELECT count(*) INTO assignments_before FROM role_assignments;
  SELECT * INTO existing FROM entity_tags WHERE entity_tags.id = p_entity_tag;
  IF FOUND THEN
    IF existing.tag_id IS DISTINCT FROM p_tag OR existing.entity_id IS DISTINCT FROM ref THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO entity_tags (id, entity_id, tag_id) VALUES (p_entity_tag, ref, p_tag);
  END IF;
  SELECT count(*) INTO assignments_after FROM role_assignments;
  IF assignments_after IS DISTINCT FROM assignments_before THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  id := p_entity_tag;
  tag_id := p_tag;
  entity_ref_id := ref;
  entity_kind := p_kind;
  entity_id := p_entity;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.remove_tag(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_entity_tag uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing entity_tags%ROWTYPE;
  owner uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  SELECT * INTO existing FROM entity_tags WHERE id = p_entity_tag;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT tags.owner_id INTO owner FROM tags WHERE tags.id = existing.tag_id;
  IF owner IS DISTINCT FROM p_organization
     OR becomuna_auth.organization_of_ref(existing.entity_id) IS DISTINCT FROM p_organization THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  DELETE FROM entity_tags WHERE id = existing.id;
  RETURN existing.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_records(
  p_organization uuid,
  p_tag uuid,
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  entity_ref_id uuid,
  kind text,
  entity_id uuid,
  name text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  IF p_tag IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM tags WHERE id = p_tag AND owner_id = p_organization
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT ref.id, ref.kind,
         COALESCE(ref.organization_id, ref.site_id, ref.operation_id, ref.network_id),
         COALESCE(org.name, site.name, operation_row.name, network.name)
  FROM entity_refs ref
  LEFT JOIN organizations org ON org.id = ref.organization_id
  LEFT JOIN sites site ON site.id = ref.site_id
  LEFT JOIN operations operation_row ON operation_row.id = ref.operation_id
  LEFT JOIN networks network ON network.id = ref.network_id
  WHERE becomuna_auth.organization_of_ref(ref.id) = p_organization
    AND becomuna_auth.actor_reads_scope(ref.id)
    AND ref.kind IN ('organization', 'site', 'operation', 'network')
    AND (p_tag IS NULL OR EXISTS (
      SELECT 1 FROM entity_tags et WHERE et.entity_id = ref.id AND et.tag_id = p_tag
    ))
    AND (p_after IS NULL OR ref.id > p_after)
  ORDER BY ref.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.set_channel_choice(
  p_session uuid,
  p_digest text,
  p_choice uuid,
  p_channel text,
  p_purpose text,
  p_state text
) RETURNS TABLE (
  id uuid,
  channel text,
  purpose text,
  state text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing communication_preferences%ROWTYPE;
  cleaned_purpose text;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  cleaned_purpose := btrim(p_purpose);
  IF p_choice IS NULL OR p_channel NOT IN ('email', 'phone', 'mail')
     OR cleaned_purpose IS NULL OR cleaned_purpose = '' OR char_length(cleaned_purpose) > 80
     OR p_state NOT IN ('opted_in', 'opted_out') THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM communication_preferences WHERE communication_preferences.id = p_choice;
  IF FOUND THEN
    IF existing.person_id IS DISTINCT FROM actor_id OR existing.channel IS DISTINCT FROM p_channel
       OR existing.purpose IS DISTINCT FROM cleaned_purpose THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    UPDATE communication_preferences
       SET state = p_state
     WHERE communication_preferences.id = p_choice
       AND communication_preferences.state IS DISTINCT FROM p_state;
  ELSE
    IF EXISTS (
      SELECT 1 FROM communication_preferences preference
      WHERE preference.person_id = actor_id
        AND preference.channel = p_channel
        AND preference.purpose = cleaned_purpose
    ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    INSERT INTO communication_preferences (id, person_id, channel, purpose, state)
    VALUES (p_choice, actor_id, p_channel, cleaned_purpose, p_state);
  END IF;
  id := p_choice;
  channel := p_channel;
  purpose := cleaned_purpose;
  state := p_state;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_channel_choices(
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  id uuid,
  channel text,
  purpose text,
  state text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT preference.id, preference.channel, preference.purpose, preference.state
  FROM communication_preferences preference
  WHERE preference.person_id = becomuna_auth.actor()
    AND (p_after IS NULL OR preference.id > p_after)
  ORDER BY preference.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.account_for_person(p_person uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT accounts.id
  FROM accounts
  JOIN account_person_grants g ON g.account_id = accounts.id
  WHERE g.person_id = p_person AND g.grant_kind = 'self' AND g.revoked_at IS NULL
  ORDER BY g.valid_from DESC
  LIMIT 1
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.organization_account(
  p_organization uuid,
  p_person uuid
) RETURNS TABLE (
  person_id uuid,
  account_id uuid,
  status text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE acct uuid; acct_status text;
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  IF NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND ra.revoked_at IS NULL
      AND ra.valid_from <= now()
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_reads_scope(ra.scope_id)
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  acct := becomuna_auth.account_for_person(p_person);
  SELECT accounts.status INTO acct_status FROM accounts WHERE id = acct;
  IF acct IS NULL THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  person_id := p_person;
  account_id := acct;
  status := acct_status;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.set_account_status(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_person uuid,
  p_status text
) RETURNS TABLE (
  person_id uuid,
  account_id uuid,
  status text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  acct uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT becomuna_auth.actor_has_permission('administer_accounts') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_status NOT IN ('active', 'disabled') OR p_person = actor_id THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM persons WHERE id = p_person) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  acct := becomuna_auth.account_for_person(p_person);
  IF acct IS NULL THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE accounts
     SET status = p_status,
         disabled_at = CASE WHEN p_status = 'disabled' THEN clock_timestamp() ELSE NULL END
   WHERE accounts.id = acct
     AND accounts.status IS DISTINCT FROM p_status;
  person_id := p_person;
  account_id := acct;
  status := p_status;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.my_guardian_authorities(
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  authority_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  scope jsonb,
  verified_by uuid,
  valid_from timestamptz,
  valid_to timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT authority.id, person.id, person.given_name, person.family_name, authority.scope,
         authority.verified_by, authority.valid_from, authority.valid_to
  FROM guardian_authorities authority
  JOIN persons person ON person.id = authority.dependent_id
  WHERE authority.guardian_id = becomuna_auth.actor()
    AND authority.revoked_at IS NULL
    AND authority.valid_from <= now()
    AND (authority.valid_to IS NULL OR authority.valid_to > now())
    AND (p_after IS NULL OR authority.id > p_after)
  ORDER BY authority.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.revoke_guardian_authority(
  p_session uuid,
  p_digest text,
  p_authority uuid
) RETURNS TABLE (
  authority_id uuid,
  revoked_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing guardian_authorities%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO existing FROM guardian_authorities WHERE id = p_authority FOR UPDATE;
  IF NOT FOUND OR existing.verified_by IS DISTINCT FROM actor_id THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF existing.revoked_at IS NULL THEN
    UPDATE guardian_authorities
       SET revoked_at = clock_timestamp()
     WHERE id = existing.id
    RETURNING guardian_authorities.revoked_at INTO existing.revoked_at;
  END IF;
  authority_id := existing.id;
  revoked_at := existing.revoked_at;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.suspend_organization_access(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_person uuid
) RETURNS TABLE (
  person_id uuid,
  organization_id uuid,
  access text,
  account_status text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  acct uuid;
  suspended integer;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_person = actor_id THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE role_assignments
     SET revoked_at = clock_timestamp()
   WHERE role_assignments.person_id = p_person
     AND role_assignments.revoked_at IS NULL
     AND becomuna_auth.organization_of_ref(role_assignments.scope_id) = p_organization
     AND becomuna_auth.actor_covers(role_assignments.scope_id, 'manage_organization');
  GET DIAGNOSTICS suspended = ROW_COUNT;
  IF suspended = 0 AND NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  acct := becomuna_auth.account_for_person(p_person);
  person_id := p_person;
  organization_id := p_organization;
  access := 'suspended';
  SELECT accounts.status INTO account_status FROM accounts WHERE id = acct;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.restore_organization_access(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_person uuid
) RETURNS TABLE (
  person_id uuid,
  organization_id uuid,
  access text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RAISE EXCEPTION 'organizational access is restored by a new role assignment'
    USING ERRCODE = 'check_violation';
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.establish_guardian_authority(
  p_session uuid,
  p_digest text,
  p_authority uuid,
  p_organization uuid,
  p_guardian uuid,
  p_dependent uuid,
  p_scope jsonb
) RETURNS TABLE (
  authority_id uuid,
  guardian_id uuid,
  dependent_id uuid,
  scope jsonb
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing guardian_authorities%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_authority IS NULL OR p_scope IS NULL OR p_guardian IS NULL OR p_dependent IS NULL
     OR p_guardian = p_dependent THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM persons WHERE id = p_guardian AND status = 'active')
     OR NOT EXISTS (SELECT 1 FROM persons WHERE id = p_dependent AND status = 'active') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_dependent
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND (ra.valid_from <= now() OR ra.valid_from = 'infinity'::timestamptz)
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM guardian_authorities WHERE id = p_authority;
  IF FOUND THEN
    IF existing.guardian_id IS DISTINCT FROM p_guardian
       OR existing.dependent_id IS DISTINCT FROM p_dependent
       OR existing.scope IS DISTINCT FROM p_scope THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO guardian_authorities (
      id, guardian_id, dependent_id, scope, verified_by, valid_from
    ) VALUES (
      p_authority, p_guardian, p_dependent, p_scope, actor_id, clock_timestamp()
    );
  END IF;
  authority_id := p_authority;
  guardian_id := p_guardian;
  dependent_id := p_dependent;
  scope := p_scope;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.upsert_person_operation_profile(
  p_session uuid,
  p_digest text,
  p_profile uuid,
  p_organization uuid,
  p_operation uuid,
  p_person uuid,
  p_display_name text,
  p_birth_date date,
  p_local_identifier text
) RETURNS TABLE (
  id uuid,
  person_id uuid,
  operation_id uuid,
  display_name text,
  local_identifier text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  existing person_operation_profiles%ROWTYPE;
  operation_ref uuid;
  cleaned_name text;
  cleaned_identifier text;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  cleaned_name := btrim(p_display_name);
  cleaned_identifier := NULLIF(btrim(p_local_identifier), '');
  IF p_profile IS NULL OR cleaned_name IS NULL OR cleaned_name = '' OR char_length(cleaned_name) > 200 THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  operation_ref := becomuna_auth.resolve_scope_ref(p_organization, 'operation', p_operation);
  IF NOT (
    becomuna_auth.actor_covers(operation_ref, 'manage_organization')
    OR EXISTS (
      SELECT 1
      FROM role_assignments ra
      JOIN entity_refs scope ON scope.id = ra.scope_id
      JOIN operation_sites link
        ON link.site_id = scope.site_id
       AND link.operation_id = p_operation
       AND link.valid_to IS NULL
      WHERE ra.person_id = p_person
        AND ra.revoked_at IS NULL
        AND (ra.valid_to IS NULL OR ra.valid_to > now())
        AND (ra.valid_from <= now() OR ra.valid_from = 'infinity'::timestamptz)
        AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
    )
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM person_operation_profiles WHERE person_operation_profiles.id = p_profile;
  IF FOUND THEN
    IF existing.person_id IS DISTINCT FROM p_person
       OR existing.operation_id IS DISTINCT FROM p_operation
       OR existing.display_name IS DISTINCT FROM cleaned_name
       OR existing.birth_date IS DISTINCT FROM p_birth_date
       OR existing.local_identifier IS DISTINCT FROM cleaned_identifier THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    IF EXISTS (
      SELECT 1 FROM person_operation_profiles
      WHERE person_operation_profiles.person_id = p_person
        AND person_operation_profiles.operation_id = p_operation
    ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    INSERT INTO person_operation_profiles (
      id, person_id, operation_id, display_name, birth_date, local_identifier
    ) VALUES (
      p_profile, p_person, p_operation, cleaned_name, p_birth_date, cleaned_identifier
    );
  END IF;
  id := p_profile;
  person_id := p_person;
  operation_id := p_operation;
  display_name := cleaned_name;
  local_identifier := cleaned_identifier;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.list_person_operation_profiles(
  p_organization uuid,
  p_operation uuid,
  p_limit integer,
  p_after uuid
) RETURNS TABLE (
  id uuid,
  person_id uuid,
  operation_id uuid,
  display_name text,
  birth_date date,
  local_identifier text
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  operation_ref uuid;
  show_birth boolean;
BEGIN
  operation_ref := becomuna_auth.resolve_scope_ref(p_organization, 'operation', p_operation);
  show_birth := becomuna_auth.actor_covers(operation_ref, 'manage_organization')
    OR EXISTS (
      SELECT 1
      FROM operation_sites link
      JOIN entity_refs site_ref ON site_ref.site_id = link.site_id AND site_ref.kind = 'site'
      WHERE link.operation_id = p_operation
        AND link.valid_to IS NULL
        AND becomuna_auth.actor_covers(site_ref.id, 'manage_organization')
    );
  IF NOT (
    becomuna_auth.actor_reads_scope(operation_ref)
    OR EXISTS (
      SELECT 1
      FROM operation_sites link
      JOIN entity_refs site_ref ON site_ref.site_id = link.site_id AND site_ref.kind = 'site'
      WHERE link.operation_id = p_operation
        AND link.valid_to IS NULL
        AND becomuna_auth.actor_reads_scope(site_ref.id)
    )
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT profile.id, profile.person_id, profile.operation_id, profile.display_name,
         CASE WHEN show_birth THEN profile.birth_date ELSE NULL END,
         profile.local_identifier
  FROM person_operation_profiles profile
  WHERE profile.operation_id = p_operation
    AND (p_after IS NULL OR profile.id > p_after)
  ORDER BY profile.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
END $$;

DO $$
DECLARE platform_role uuid;
BEGIN
  SELECT id INTO platform_role FROM roles WHERE code = 'platform_operator';
  IF platform_role IS NOT NULL THEN
    PERFORM becomuna_auth.ensure_role_permission(platform_role, 'administer_accounts');
  END IF;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.organization_of_ref(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.actor_has_permission(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.actor_has_organization_permission(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.scope_covers(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.actor_covers(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.actor_reads_scope(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.actor_has_any_directory(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ensure_permission(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ensure_role(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ensure_role_permission(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.require_directory(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.require_manager(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.resolve_scope_ref(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.staff_role(text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ensure_relationship_type(text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.affiliation_target_organization(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.account_for_person(uuid) FROM PUBLIC;

REVOKE ALL ON FUNCTION becomuna_auth.establish_organization(uuid, text, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.establish_operation(uuid, text, uuid, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.establish_site(uuid, text, uuid, uuid, uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.establish_space(uuid, text, uuid, uuid, uuid, text, text, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.invite_staff(uuid, text, uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.bind_staff_identity(uuid, text, uuid, uuid, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.accept_role_assignment(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_role_assignment(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.assign_role(uuid, text, uuid, uuid, uuid, text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_organizations(integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.get_organization(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_operations(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_sites(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_spaces(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_people(uuid, integer, uuid, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_role_assignments(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.establish_network(uuid, text, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_networks(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.propose_affiliation(uuid, text, uuid, text, uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.accept_affiliation(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_affiliation(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_affiliations(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.establish_tag(uuid, text, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_tags(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.assign_tag(uuid, text, uuid, uuid, uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.remove_tag(uuid, text, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_records(uuid, uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_channel_choice(uuid, text, uuid, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_channel_choices(integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_account(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_account_status(uuid, text, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.suspend_organization_access(uuid, text, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.restore_organization_access(uuid, text, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.establish_guardian_authority(uuid, text, uuid, uuid, uuid, uuid, jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.upsert_person_operation_profile(uuid, text, uuid, uuid, uuid, uuid, text, date, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_person_operation_profiles(uuid, uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_guardian_authorities(integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_guardian_authority(uuid, text, uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION becomuna_auth.establish_organization(uuid, text, uuid, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.establish_operation(uuid, text, uuid, uuid, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.establish_site(uuid, text, uuid, uuid, uuid, text, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.establish_space(uuid, text, uuid, uuid, uuid, text, text, integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.invite_staff(uuid, text, uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, text, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.bind_staff_identity(uuid, text, uuid, uuid, uuid, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.accept_role_assignment(uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_role_assignment(uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.assign_role(uuid, text, uuid, uuid, uuid, text, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_organizations(integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.get_organization(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_operations(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_sites(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_spaces(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_people(uuid, integer, uuid, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_role_assignments(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.establish_network(uuid, text, uuid, uuid, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_networks(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.propose_affiliation(uuid, text, uuid, text, uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.accept_affiliation(uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_affiliation(uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_affiliations(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.establish_tag(uuid, text, uuid, uuid, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_tags(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.assign_tag(uuid, text, uuid, uuid, uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.remove_tag(uuid, text, uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_records(uuid, uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_channel_choice(uuid, text, uuid, text, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_channel_choices(integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_account(uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_account_status(uuid, text, uuid, uuid, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_guardian_authorities(integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_guardian_authority(uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.suspend_organization_access(uuid, text, uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.restore_organization_access(uuid, text, uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.establish_guardian_authority(uuid, text, uuid, uuid, uuid, uuid, jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.upsert_person_operation_profile(uuid, text, uuid, uuid, uuid, uuid, text, date, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_person_operation_profiles(uuid, uuid, integer, uuid) TO becomuna_app;

-- forward/0005-identity-binding.sql
-- Pending-account identity provisioning.
-- A covered pending invitation and a pending account are required to create a binding.
-- The issuer and subject are stored exactly as verified. They are not trimmed.
-- An already-active account cannot receive a new identity. Exact replay returns the existing row.
-- Role acceptance does not mark a contact verified. verified_at follows a matching verified email.

DROP FUNCTION becomuna_auth.bind_staff_identity(uuid, text, uuid, uuid, uuid, text, text);

CREATE FUNCTION becomuna_auth.bind_staff_identity(
  p_session uuid,
  p_digest text,
  p_identity uuid,
  p_organization uuid,
  p_person uuid,
  p_issuer text,
  p_subject text,
  p_verified_email text
) RETURNS TABLE (
  identity_id uuid,
  person_id uuid,
  issuer text,
  account_status text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  acct accounts%ROWTYPE;
  existing auth_identities%ROWTYPE;
  verified_issuer text;
  verified_subject text;
  verified_email text;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  verified_issuer := p_issuer;
  verified_subject := p_subject;
  verified_email := lower(btrim(p_verified_email));
  IF p_identity IS NULL OR p_organization IS NULL OR p_person IS NULL
     OR verified_issuer IS NULL OR verified_issuer = '' OR char_length(verified_issuer) > 300
     OR verified_subject IS NULL OR verified_subject = '' OR char_length(verified_subject) > 200 THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT accounts.* INTO acct
    FROM accounts
    JOIN account_person_grants g ON g.account_id = accounts.id
   WHERE g.person_id = p_person AND g.grant_kind = 'self' AND g.revoked_at IS NULL
   ORDER BY g.valid_from DESC
   LIMIT 1
   FOR UPDATE OF accounts;
  IF acct.id IS NULL THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM auth_identities WHERE auth_identities.id = p_identity FOR UPDATE;
  IF FOUND THEN
    IF NOT EXISTS (
      SELECT 1 FROM role_assignments ra
      WHERE ra.person_id = p_person
        AND ra.revoked_at IS NULL
        AND (ra.valid_to IS NULL OR ra.valid_to > now())
        AND (ra.valid_from <= now() OR ra.valid_from = 'infinity'::timestamptz)
        AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
        AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
    ) THEN
      RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
    END IF;
    IF existing.account_id IS DISTINCT FROM acct.id
       OR existing.issuer IS DISTINCT FROM verified_issuer
       OR existing.subject IS DISTINCT FROM verified_subject THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    identity_id := existing.id;
    person_id := p_person;
    issuer := existing.issuer;
    account_status := acct.status;
    RETURN NEXT;
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND ra.valid_from = 'infinity'::timestamptz
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_covers(ra.scope_id, 'manage_organization')
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF acct.status = 'disabled' THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF acct.status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (
    SELECT 1 FROM auth_identities
    WHERE auth_identities.issuer = verified_issuer
      AND auth_identities.subject = verified_subject
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO auth_identities (id, account_id, issuer, subject)
  VALUES (p_identity, acct.id, verified_issuer, verified_subject);
  UPDATE accounts SET status = 'active' WHERE accounts.id = acct.id;
  IF verified_email IS NOT NULL AND verified_email <> '' THEN
    UPDATE person_contacts
       SET verified_at = clock_timestamp()
     WHERE person_contacts.person_id = p_person
       AND person_contacts.kind = 'email'
       AND lower(person_contacts.value) = verified_email
       AND person_contacts.verified_at IS NULL;
  END IF;
  identity_id := p_identity;
  person_id := p_person;
  issuer := verified_issuer;
  account_status := 'active';
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.accept_role_assignment(
  p_session uuid,
  p_digest text,
  p_assignment uuid
) RETURNS TABLE (
  assignment_id uuid,
  state text,
  valid_from timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing role_assignments%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO existing FROM role_assignments WHERE id = p_assignment FOR UPDATE;
  IF NOT FOUND OR existing.person_id IS DISTINCT FROM actor_id THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF existing.revoked_at IS NOT NULL THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF existing.valid_from = 'infinity'::timestamptz THEN
    IF NOT EXISTS (
      SELECT 1 FROM accounts
      JOIN account_person_grants g ON g.account_id = accounts.id
      WHERE g.person_id = actor_id AND g.grant_kind = 'self' AND g.revoked_at IS NULL
        AND accounts.status = 'active'
    ) THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
    UPDATE role_assignments SET valid_from = clock_timestamp() WHERE id = existing.id
    RETURNING role_assignments.valid_from INTO existing.valid_from;
  END IF;
  assignment_id := existing.id;
  state := 'active';
  valid_from := existing.valid_from;
  RETURN NEXT;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.bind_staff_identity(uuid, text, uuid, uuid, uuid, text, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.bind_staff_identity(uuid, text, uuid, uuid, uuid, text, text, text) TO becomuna_app;

-- forward/0006-programs-enrollment.sql
-- Programs, curriculum, deployment, and enrollment commands.
-- Security definer, fixed search path, executable only by becomuna_app.
-- Uses the shared principal, operation scope, guardian authority, and one enrollment eligibility contract.
-- 0001 through 0005 stay immutable. This file is applied by 0006-programs-enrollment.


CREATE OR REPLACE FUNCTION becomuna_auth.staff_role(p_code text, p_scope_kind text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE role_id uuid;
BEGIN
  IF p_code = 'organization_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('organization_administrator', 'Organization administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    RETURN role_id;
  END IF;
  IF p_code = 'partner_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('partner_administrator', 'Partner administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'coordinate_partner');
    RETURN role_id;
  END IF;
  IF p_code = 'registrar' THEN
    IF p_scope_kind NOT IN ('organization', 'operation', 'site', 'network') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('registrar', 'Registrar');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_catalog');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_catalog');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_enrollment');
    RETURN role_id;
  END IF;
  IF p_code = 'site_leader' THEN
    IF p_scope_kind IS DISTINCT FROM 'site' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('site_leader', 'Site leader');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    RETURN role_id;
  END IF;
  IF p_code = 'room_facilitator' THEN
    IF p_scope_kind NOT IN ('operation', 'site') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('room_facilitator', 'Room facilitator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'facilitate_room');
    RETURN role_id;
  END IF;
  IF p_code = 'teacher' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    SELECT id INTO role_id FROM roles WHERE code = 'teacher';
    IF role_id IS NULL THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
    RETURN role_id;
  END IF;
  IF p_code = 'learner' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('learner', 'Learner');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_learner');
    RETURN role_id;
  END IF;
  IF p_code = 'guardian' THEN
    IF p_scope_kind NOT IN ('organization', 'operation') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('guardian', 'Guardian');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'guardian_relationship');
    RETURN role_id;
  END IF;
  RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
END $$;

CREATE FUNCTION becomuna_auth.require_operation_actor(
  p_session uuid, p_digest text, p_operation uuid, p_deployment uuid, p_class uuid, p_permission text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  operator uuid;
  operation_ref uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT operator_id INTO operator FROM operations WHERE id = p_operation AND status = 'active';
  IF operator IS NULL THEN
    RAISE EXCEPTION 'catalog action not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  operation_ref := becomuna_auth.resolve_scope_ref(operator, 'operation', p_operation);
  IF NOT (
    becomuna_auth.actor_covers(operation_ref, p_permission)
    OR becomuna_auth.has_role_permission(p_operation, p_deployment, p_class, p_permission)
    OR becomuna_auth.actor_has_organization_permission(operator, p_permission)
  ) THEN
    RAISE EXCEPTION 'catalog action not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN actor_id;
END $$;

CREATE FUNCTION becomuna_auth.enrollment_actor_may_represent(
  p_actor uuid, p_person uuid, p_operation uuid, p_deployment uuid, p_class uuid
) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  operator uuid;
  operation_ref uuid;
BEGIN
  IF p_actor = p_person THEN
    RETURN true;
  END IF;
  IF EXISTS (
    SELECT 1 FROM guardian_authorities authority
    WHERE authority.guardian_id = p_actor
      AND authority.dependent_id = p_person
      AND authority.revoked_at IS NULL
      AND authority.valid_from <= now()
      AND (authority.valid_to IS NULL OR authority.valid_to > now())
      AND authority.scope @> '{"enrollment":true}'::jsonb
  ) THEN
    RETURN true;
  END IF;
  SELECT operator_id INTO operator FROM operations WHERE id = p_operation AND status = 'active';
  IF operator IS NULL THEN
    RETURN false;
  END IF;
  operation_ref := becomuna_auth.resolve_scope_ref(operator, 'operation', p_operation);
  RETURN becomuna_auth.actor_covers(operation_ref, 'write_enrollment')
    OR becomuna_auth.has_role_permission(p_operation, p_deployment, p_class, 'write_enrollment')
    OR becomuna_auth.effective_grant(p_person, p_operation, p_deployment, p_class, 'write_enrollment');
END $$;

CREATE FUNCTION becomuna_auth.assert_class_enrollment_eligible(
  p_actor uuid, p_person uuid, p_class uuid, p_credit_mode text, p_offer uuid, p_repeat uuid,
  p_class_enrollment uuid, p_purpose text
) RETURNS TABLE (prior_enrollment_id uuid, local_identifier text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  op operations%ROWTYPE;
  win registration_windows%ROWTYPE;
  credit_ok boolean;
  price_amount numeric;
  prior_id uuid;
  authz class_repeat_authorizations%ROWTYPE;
  offer_person uuid;
  offer_deployment uuid;
  offer_decision text;
  offer_state text;
  offer_expires timestamptz;
  profile_identifier text;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  SELECT * INTO op FROM operations WHERE id = dep.operation_id;
  IF cls.id IS NULL OR dep.state <> 'active' OR cls.state <> 'active' OR op.id IS NULL THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT becomuna_auth.enrollment_actor_may_represent(p_actor, p_person, dep.operation_id, dep.id, cls.id) THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_credit_mode NOT IN ('credit', 'noncredit', 'audit') THEN
    RAISE EXCEPTION 'credit mode is not eligible' USING ERRCODE = 'check_violation';
  END IF;
  SELECT (ov.configuration->>'creditEligible')::boolean INTO credit_ok
  FROM offering_versions ov WHERE ov.id = dep.offering_version_id;
  IF p_credit_mode = 'credit' AND (credit_ok IS DISTINCT FROM true OR op.kind <> 'school') THEN
    RAISE EXCEPTION 'credit mode is not eligible' USING ERRCODE = 'check_violation';
  END IF;
  SELECT profile.local_identifier INTO profile_identifier
  FROM person_operation_profiles profile
  WHERE profile.person_id = p_person AND profile.operation_id = dep.operation_id;
  IF p_credit_mode = 'credit' AND profile_identifier IS NULL AND NOT EXISTS (
    SELECT 1 FROM person_operation_profiles profile
    WHERE profile.person_id = p_person AND profile.operation_id = dep.operation_id
  ) THEN
    RAISE EXCEPTION 'learner profile is required' USING ERRCODE = 'check_violation';
  END IF;
  IF p_purpose IS DISTINCT FROM 'transfer' THEN
    SELECT * INTO win FROM registration_windows
    WHERE class_id = cls.id AND state = 'open' AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
    ORDER BY opens_at DESC LIMIT 1;
    IF win.id IS NULL THEN
      RAISE EXCEPTION 'registration is closed' USING ERRCODE = 'check_violation';
    END IF;
    IF win.audience = 'enrolled' AND NOT EXISTS (
      SELECT 1 FROM enrollments enrolled
      WHERE enrolled.person_id = p_person AND enrolled.deployment_id = dep.id
        AND enrolled.state IN ('pending', 'active', 'completed')
    ) THEN
      RAISE EXCEPTION 'registration audience is not eligible' USING ERRCODE = 'check_violation';
    END IF;
    IF win.audience = 'invited' AND NOT EXISTS (
      SELECT 1 FROM person_operation_profiles profile
      WHERE profile.person_id = p_person AND profile.operation_id = dep.operation_id
    ) THEN
      RAISE EXCEPTION 'registration audience is not eligible' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF p_credit_mode = 'credit' AND p_offer IS NULL THEN
    RAISE EXCEPTION 'admission offer is required' USING ERRCODE = 'check_violation';
  END IF;
  SELECT amount INTO price_amount FROM prices
  WHERE offering_version_id = dep.offering_version_id
    AND valid_from <= now() AND (valid_to IS NULL OR valid_to > now())
  ORDER BY amount DESC LIMIT 1;
  IF price_amount IS NOT NULL AND price_amount > 0 AND NOT EXISTS (
    SELECT 1 FROM entitlements entitlement
    WHERE entitlement.offering_version_id = dep.offering_version_id AND entitlement.state = 'active'
      AND entitlement.valid_from <= now() AND (entitlement.valid_to IS NULL OR entitlement.valid_to > now())
      AND (entitlement.person_id = p_person OR entitlement.organization_id = op.operator_id)
  ) THEN
    RAISE EXCEPTION 'entitlement required' USING ERRCODE = 'check_violation';
  END IF;
  IF p_offer IS NOT NULL THEN
    SELECT ap.person_id, ap.deployment_id, ad.decision, ao.state, ao.expires_at
      INTO offer_person, offer_deployment, offer_decision, offer_state, offer_expires
    FROM admission_offers ao
    JOIN admission_decisions ad ON ad.id = ao.decision_id
    JOIN applications ap ON ap.id = ad.application_id
    WHERE ao.id = p_offer;
    IF offer_person IS DISTINCT FROM p_person OR offer_deployment IS DISTINCT FROM dep.id
       OR offer_decision <> 'admit' OR offer_state NOT IN ('pending', 'accepted') THEN
      RAISE EXCEPTION 'admission offer is not available' USING ERRCODE = 'check_violation';
    END IF;
    IF offer_expires IS NOT NULL AND offer_expires <= now() THEN
      RAISE EXCEPTION 'admission offer is expired' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF p_purpose IS DISTINCT FROM 'transfer' THEN
    SELECT id INTO prior_id FROM class_enrollments
    WHERE class_id = cls.id AND person_id = p_person AND state NOT IN ('pending', 'active')
    ORDER BY created_at DESC LIMIT 1;
    IF prior_id IS NOT NULL THEN
      IF p_repeat IS NULL THEN
        RAISE EXCEPTION 'repeat authorization required' USING ERRCODE = 'check_violation';
      END IF;
      SELECT * INTO authz FROM class_repeat_authorizations WHERE id = p_repeat;
      IF authz.id IS NULL OR authz.person_id <> p_person OR authz.prior_enrollment_id <> prior_id
         OR authz.revoked_at IS NOT NULL OR (authz.expires_at IS NOT NULL AND authz.expires_at <= now())
         OR (authz.consumed_by_enrollment_id IS NOT NULL AND authz.consumed_by_enrollment_id IS DISTINCT FROM p_class_enrollment) THEN
        RAISE EXCEPTION 'repeat authorization belongs to another learner' USING ERRCODE = 'insufficient_privilege';
      END IF;
    ELSIF p_repeat IS NOT NULL THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  END IF;
  prior_enrollment_id := prior_id;
  local_identifier := profile_identifier;
  RETURN NEXT;
END $$;


CREATE FUNCTION becomuna_auth.can_see_deployment(p_deployment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM deployments d
    WHERE d.id = p_deployment AND (
      becomuna_auth.has_role_permission(d.operation_id, d.id, NULL, 'read_catalog')
      OR becomuna_auth.has_role_permission(d.operation_id, d.id, NULL, 'write_catalog')
      OR becomuna_auth.has_role_permission(d.operation_id, d.id, NULL, 'write_enrollment')
      OR EXISTS (
        SELECT 1 FROM enrollments e
        WHERE e.deployment_id = d.id AND e.person_id = becomuna_auth.actor()
          AND e.state IN ('pending', 'active', 'completed', 'withdrawn', 'transferred')
      )
      OR EXISTS (
        SELECT 1 FROM registration_windows w
        WHERE w.deployment_id = d.id AND w.state = 'open' AND w.audience = 'open'
          AND w.opens_at <= now() AND (w.closes_at IS NULL OR w.closes_at > now())
      )
    )
  );
$$;

CREATE FUNCTION becomuna_auth.promote_waitlist(p_window uuid, p_reservation uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE waiting uuid;
BEGIN
  IF p_window IS NULL OR p_reservation IS NULL THEN
    RETURN NULL;
  END IF;
  IF EXISTS (SELECT 1 FROM seat_reservations WHERE id = p_reservation) THEN
    RETURN p_reservation;
  END IF;
  SELECT w.id INTO waiting
  FROM waitlist_entries w
  WHERE w.window_id = p_window AND w.state = 'waiting'
  ORDER BY w.queued_at, w.id
  LIMIT 1
  FOR UPDATE;
  IF waiting IS NULL THEN
    RETURN NULL;
  END IF;
  UPDATE waitlist_entries SET state = 'offered' WHERE id = waiting;
  INSERT INTO seat_reservations (id, waitlist_id, expires_at, state)
  VALUES (p_reservation, waiting, now() + interval '1 day', 'held');
  RETURN p_reservation;
END $$;

CREATE FUNCTION becomuna_auth.publish_offering(
  p_session uuid, p_digest text, p_operation uuid, p_program uuid, p_program_version uuid,
  p_offering uuid, p_offering_version uuid, p_program_title text, p_offering_title text,
  p_description text, p_revision integer, p_credit_eligible boolean
) RETURNS TABLE (
  program_id uuid, program_version_id uuid, offering_id uuid, offering_version_id uuid,
  offering_status text, version_state text, credit_eligible boolean, registration_open boolean
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  operator uuid;
  config jsonb := jsonb_build_object('creditEligible', p_credit_eligible);
  existing_program programs%ROWTYPE;
  existing_version offering_versions%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  SELECT operator_id INTO operator FROM operations WHERE id = p_operation AND status = 'active';
  IF operator IS NULL OR p_revision < 1 OR btrim(p_program_title) = '' OR btrim(p_offering_title) = '' OR btrim(p_description) = '' THEN
    RAISE EXCEPTION 'publication payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing_program FROM programs WHERE id = p_program;
  IF NOT FOUND THEN
    INSERT INTO programs (id, publisher_id, title, status)
    VALUES (p_program, operator, p_program_title, 'active');
  ELSIF existing_program.publisher_id <> operator OR existing_program.title <> p_program_title OR existing_program.status <> 'active' THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO program_versions (id, program_id, revision, description, configuration, state, published_at)
  VALUES (p_program_version, p_program, p_revision, p_description, config, 'published', now())
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM program_versions
    WHERE id = p_program_version AND program_id = p_program AND revision = p_revision
      AND description = p_description AND state = 'published'
      AND configuration = config
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO offerings (id, program_id, title, status)
  VALUES (p_offering, p_program, p_offering_title, 'available')
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM offerings
    WHERE id = p_offering AND program_id = p_program AND title = p_offering_title AND status = 'available'
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  SELECT * INTO existing_version FROM offering_versions WHERE id = p_offering_version;
  IF NOT FOUND THEN
    INSERT INTO offering_versions (id, offering_id, program_version_id, revision, configuration, state, published_at)
    VALUES (p_offering_version, p_offering, p_program_version, p_revision, config, 'published', now());
  ELSIF existing_version.offering_id <> p_offering
     OR existing_version.program_version_id <> p_program_version
     OR existing_version.revision <> p_revision
     OR existing_version.state <> 'published'
     OR existing_version.configuration <> config THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY
  SELECT p_program, p_program_version, p_offering, p_offering_version,
         'available'::text, 'published'::text, p_credit_eligible, false;
END $$;

CREATE FUNCTION becomuna_auth.deploy_offering(
  p_session uuid, p_digest text, p_operation uuid, p_offering_version uuid, p_deployment uuid,
  p_authorization uuid, p_name text, p_starts timestamptz, p_ends timestamptz
) RETURNS TABLE (
  deployment_id uuid, deployment_state text, offering_version_id uuid,
  authorization_id uuid, authorization_state text
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  version_row offering_versions%ROWTYPE;
  offering_row offerings%ROWTYPE;
  existing deployments%ROWTYPE;
  auth_row operating_authorizations%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  IF btrim(p_name) = '' OR p_ends <= p_starts THEN
    RAISE EXCEPTION 'deployment payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO version_row FROM offering_versions WHERE id = p_offering_version;
  SELECT * INTO offering_row FROM offerings WHERE id = version_row.offering_id;
  IF version_row.state <> 'published' OR offering_row.status <> 'available' THEN
    RAISE EXCEPTION 'offering is not published' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO auth_row FROM operating_authorizations WHERE id = p_authorization FOR UPDATE;
  IF auth_row.id IS NULL OR auth_row.operation_id <> p_operation
     OR auth_row.state <> 'approved' OR auth_row.kind NOT IN ('program', 'institutional')
     OR auth_row.valid_from > now()
     OR (auth_row.valid_to IS NOT NULL AND auth_row.valid_to <= now()) THEN
    RAISE EXCEPTION 'operating authorization is required' USING ERRCODE = 'check_violation';
  END IF;
  IF auth_row.qualification_decision_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM qualification_decisions decision
    WHERE decision.id = auth_row.qualification_decision_id
      AND decision.is_current AND decision.decision = 'approved'
      AND (decision.valid_to IS NULL OR decision.valid_to > now())
  ) THEN
    RAISE EXCEPTION 'operating authorization is required' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM deployments WHERE id = p_deployment;
  IF NOT FOUND THEN
    IF auth_row.deployment_id IS NOT NULL THEN
      RAISE EXCEPTION 'operating authorization is required' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO deployments (id, operation_id, offering_version_id, name, state, starts_at, ends_at)
    VALUES (p_deployment, p_operation, p_offering_version, p_name, 'active', p_starts, p_ends);
    UPDATE operating_authorizations SET deployment_id = p_deployment WHERE id = auth_row.id;
  ELSIF existing.operation_id <> p_operation OR existing.offering_version_id <> p_offering_version
     OR existing.name <> p_name OR existing.state <> 'active'
     OR existing.starts_at IS DISTINCT FROM p_starts OR existing.ends_at IS DISTINCT FROM p_ends
     OR auth_row.deployment_id IS DISTINCT FROM p_deployment THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY
  SELECT p_deployment, 'active'::text, p_offering_version, p_authorization, 'approved'::text;
END $$;

CREATE FUNCTION becomuna_auth.place_class(
  p_session uuid, p_digest text, p_deployment uuid, p_class uuid, p_title text, p_delivery_mode text,
  p_capacity integer, p_starts timestamptz, p_ends timestamptz, p_session_count integer,
  p_session_ids uuid[], p_event_ids uuid[]
) RETURNS TABLE (
  class_id uuid, deployment_id uuid, delivery_mode text, session_count integer, state text, capacity integer
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  dep deployments%ROWTYPE;
  calendar_id uuid;
  existing classes%ROWTYPE;
  placed integer;
  i integer;
BEGIN
  SELECT * INTO dep FROM deployments WHERE id = p_deployment;
  IF dep.id IS NULL THEN
    RAISE EXCEPTION 'catalog action not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_catalog');
  IF dep.state <> 'active' OR btrim(p_title) = '' OR p_capacity IS NOT NULL AND p_capacity < 1 THEN
    RAISE EXCEPTION 'class placement is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM operating_authorizations oa
    WHERE oa.deployment_id = dep.id AND oa.state = 'approved'
      AND oa.valid_from <= now() AND (oa.valid_to IS NULL OR oa.valid_to > now())
  ) THEN
    RAISE EXCEPTION 'operating authorization is required' USING ERRCODE = 'check_violation';
  END IF;
  IF p_delivery_mode = 'self_paced' THEN
    IF p_session_count <> 0 OR cardinality(p_session_ids) <> 0 OR cardinality(p_event_ids) <> 0 THEN
      RAISE EXCEPTION 'self-paced class has no sessions' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF p_delivery_mode NOT IN ('onsite', 'online_live', 'blended', 'facilitated')
     OR p_session_count < 1
     OR cardinality(p_session_ids) <> p_session_count
     OR cardinality(p_event_ids) <> p_session_count
     OR p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts THEN
    RAISE EXCEPTION 'session placement does not match the class' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM classes WHERE id = p_class;
  IF NOT FOUND THEN
    INSERT INTO classes (id, deployment_id, title, state, delivery_mode, capacity, starts_at, ends_at)
    VALUES (p_class, dep.id, p_title, 'active', p_delivery_mode, p_capacity, p_starts, p_ends);
  ELSIF existing.deployment_id <> dep.id OR existing.title <> p_title OR existing.delivery_mode <> p_delivery_mode
     OR existing.capacity IS DISTINCT FROM p_capacity OR existing.state <> 'active'
     OR existing.starts_at IS DISTINCT FROM p_starts OR existing.ends_at IS DISTINCT FROM p_ends THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  SELECT count(*) INTO placed FROM class_sessions WHERE class_id = p_class;
  IF placed <> 0 AND placed <> p_session_count THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF p_session_count > 0 AND placed = 0 THEN
    SELECT c.id INTO calendar_id FROM calendars c WHERE c.operation_id = dep.operation_id ORDER BY c.id LIMIT 1;
    IF calendar_id IS NULL THEN
      RAISE EXCEPTION 'operation calendar is required' USING ERRCODE = 'check_violation';
    END IF;
    FOR i IN 1..p_session_count LOOP
      INSERT INTO calendar_events (id, calendar_id, title, kind, starts_at, ends_at, state)
      VALUES (
        p_event_ids[i], calendar_id, p_title || ' session ' || i, 'instruction',
        p_starts + ((i - 1) * interval '1 day'),
        p_starts + ((i - 1) * interval '1 day') + interval '1 hour',
        'scheduled'
      );
      INSERT INTO class_sessions (id, class_id, delivery_mode, event_id, state)
      VALUES (p_session_ids[i], p_class, p_delivery_mode, p_event_ids[i], 'scheduled');
    END LOOP;
  END IF;
  RETURN QUERY
  SELECT p_class, dep.id, p_delivery_mode, p_session_count, 'active'::text, p_capacity;
END $$;

CREATE FUNCTION becomuna_auth.set_registration(
  p_session uuid, p_digest text, p_class uuid, p_window uuid, p_open boolean, p_audience text
) RETURNS TABLE (window_id uuid, class_id uuid, state text, audience text, offering_status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  offering_status text;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL THEN
    RAISE EXCEPTION 'catalog action not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, cls.id, 'write_enrollment');
  IF p_audience NOT IN ('enrolled', 'invited', 'open') THEN
    RAISE EXCEPTION 'registration payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT o.status INTO offering_status
  FROM offering_versions ov
  JOIN offerings o ON o.id = ov.offering_id
  WHERE ov.id = dep.offering_version_id;
  INSERT INTO registration_windows (id, deployment_id, class_id, opens_at, closes_at, capacity, audience, eligibility, state)
  VALUES (
    p_window, dep.id, cls.id, now(),
    CASE WHEN p_open THEN NULL ELSE now() END,
    cls.capacity, p_audience, '{}'::jsonb,
    CASE WHEN p_open THEN 'open' ELSE 'closed' END
  )
  ON CONFLICT (id) DO UPDATE
  SET state = EXCLUDED.state,
      audience = EXCLUDED.audience,
      closes_at = EXCLUDED.closes_at,
      opens_at = CASE WHEN registration_windows.opens_at IS NULL THEN EXCLUDED.opens_at ELSE registration_windows.opens_at END
  WHERE registration_windows.class_id = cls.id AND registration_windows.deployment_id = dep.id;
  IF NOT EXISTS (
    SELECT 1 FROM registration_windows
    WHERE id = p_window AND class_id = cls.id
      AND state = CASE WHEN p_open THEN 'open' ELSE 'closed' END
      AND audience = p_audience
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY
  SELECT p_window, cls.id, CASE WHEN p_open THEN 'open' ELSE 'closed' END, p_audience, offering_status;
END $$;

CREATE FUNCTION becomuna_auth.submit_application(
  p_session uuid, p_digest text, p_deployment uuid, p_application uuid, p_person uuid
) RETURNS TABLE (application_id uuid, deployment_id uuid, person_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE actor_id uuid; dep deployments%ROWTYPE; existing applications%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO dep FROM deployments WHERE id = p_deployment AND state = 'active';
  IF dep.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id, p_person, dep.operation_id, dep.id, NULL) THEN
    RAISE EXCEPTION 'application is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM applications WHERE id = p_application;
  IF NOT FOUND THEN
    INSERT INTO applications (id, deployment_id, person_id, submitted_at, state)
    VALUES (p_application, dep.id, p_person, now(), 'submitted');
  ELSIF existing.deployment_id <> dep.id OR existing.person_id <> p_person THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY SELECT p_application, dep.id, p_person, (SELECT state FROM applications WHERE id = p_application);
END $$;

CREATE FUNCTION becomuna_auth.decide_application(
  p_session uuid, p_digest text, p_application uuid, p_decision_id uuid, p_offer_id uuid,
  p_decision text, p_reason text
) RETURNS TABLE (application_id uuid, decision text, offer_id uuid, offer_state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  app applications%ROWTYPE;
  dep deployments%ROWTYPE;
  offer_state text;
BEGIN
  SELECT * INTO app FROM applications WHERE id = p_application FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = app.deployment_id;
  IF app.id IS NULL OR p_decision NOT IN ('admit', 'deny', 'waitlist', 'defer') OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'admission decision is invalid' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  INSERT INTO admission_decisions (id, application_id, actor_id, decision, reason, decided_at)
  VALUES (p_decision_id, app.id, actor_id, p_decision, p_reason, now())
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM admission_decisions
    WHERE id = p_decision_id AND application_id = app.id AND decision = p_decision AND actor_id = actor_id
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF p_decision = 'admit' THEN
    INSERT INTO admission_offers (id, decision_id, expires_at, state)
    VALUES (p_offer_id, p_decision_id, now() + interval '14 days', 'pending')
    ON CONFLICT (id) DO NOTHING;
    IF NOT EXISTS (
      SELECT 1 FROM admission_offers WHERE id = p_offer_id AND decision_id = p_decision_id AND state IN ('pending', 'accepted')
    ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    SELECT state INTO offer_state FROM admission_offers WHERE id = p_offer_id;
  ELSE
    offer_state := NULL;
  END IF;
  UPDATE applications SET state = 'decided' WHERE id = app.id AND state IN ('submitted', 'under_review', 'decided');
  RETURN QUERY SELECT app.id, p_decision, CASE WHEN p_decision = 'admit' THEN p_offer_id ELSE NULL END, offer_state;
END $$;

CREATE FUNCTION becomuna_auth.enroll_class(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_enrollment uuid, p_class_enrollment uuid,
  p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (
  enrollment_id uuid, class_enrollment_id uuid, class_id uuid, person_id uuid, state text,
  credit_mode text, previous_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  op operations%ROWTYPE;
  win registration_windows%ROWTYPE;
  credit_ok boolean;
  price_amount numeric;
  live_enrollment uuid;
  prior_id uuid;
  authz class_repeat_authorizations%ROWTYPE;
  existing class_enrollments%ROWTYPE;
  offer_person uuid;
  offer_deployment uuid;
  offer_decision text;
  offer_state text;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  SELECT * INTO op FROM operations WHERE id = dep.operation_id;
  IF cls.id IS NULL OR dep.state <> 'active' OR cls.state <> 'active' THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT eligible.prior_enrollment_id INTO prior_id
  FROM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, cls.id, p_credit_mode, p_offer, p_repeat, p_class_enrollment, 'enroll'
  ) AS eligible;
  IF p_offer IS NOT NULL THEN
    UPDATE admission_offers SET state = 'accepted'
    WHERE id = p_offer AND state = 'pending';
  END IF;
  IF p_repeat IS NOT NULL THEN
    SELECT * INTO authz FROM class_repeat_authorizations WHERE id = p_repeat FOR UPDATE;
  END IF;
  SELECT * INTO existing FROM class_enrollments WHERE id = p_class_enrollment;
  IF FOUND THEN
    IF existing.class_id <> cls.id OR existing.person_id <> p_person OR existing.credit_mode <> p_credit_mode THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY
    SELECT existing.enrollment_id, existing.id, existing.class_id, existing.person_id, existing.state, existing.credit_mode, existing.previous_id;
    RETURN;
  END IF;
  SELECT id INTO live_enrollment FROM enrollments
  WHERE person_id = p_person AND deployment_id = dep.id AND state IN ('pending', 'active')
  FOR UPDATE;
  IF live_enrollment IS NULL THEN
    INSERT INTO enrollments (id, person_id, deployment_id, admission_offer_id, state, starts_at)
    VALUES (p_enrollment, p_person, dep.id, p_offer, 'active', now());
    live_enrollment := p_enrollment;
  ELSIF p_offer IS NOT NULL THEN
    UPDATE enrollments SET admission_offer_id = COALESCE(admission_offer_id, p_offer) WHERE id = live_enrollment;
  END IF;
  INSERT INTO class_enrollments (
    id, class_id, enrollment_id, person_id, state, credit_mode, starts_at, previous_id, deployment_id, operation_id
  ) VALUES (
    p_class_enrollment, cls.id, live_enrollment, p_person, 'active', p_credit_mode, now(), prior_id, dep.id, dep.operation_id
  );
  IF authz.id IS NOT NULL AND authz.consumed_by_enrollment_id IS NULL THEN
    UPDATE class_repeat_authorizations
    SET consumed_by_enrollment_id = p_class_enrollment
    WHERE id = authz.id;
  END IF;
  RETURN QUERY
  SELECT live_enrollment, p_class_enrollment, cls.id, p_person, 'active'::text, p_credit_mode, prior_id;
END $$;

CREATE FUNCTION becomuna_auth.hold_seat(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_waitlist uuid, p_reservation uuid, p_expires timestamptz,
  p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (reservation_id uuid, waitlist_id uuid, class_id uuid, person_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  win registration_windows%ROWTYPE;
  existing seat_reservations%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, cls.id, p_credit_mode, p_offer, p_repeat, NULL, 'enroll'
  );
  SELECT * INTO win FROM registration_windows
  WHERE class_id = cls.id AND state = 'open' AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
  ORDER BY opens_at DESC LIMIT 1;
  IF win.id IS NULL OR p_expires <= now() THEN
    RAISE EXCEPTION 'reservation is not claimable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM seat_reservations WHERE id = p_reservation;
  IF FOUND THEN
    IF NOT EXISTS (
      SELECT 1 FROM waitlist_entries w
      WHERE w.id = existing.waitlist_id AND w.person_id = p_person AND w.window_id = win.id
    ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.waitlist_id, cls.id, p_person, existing.state;
    RETURN;
  END IF;
  INSERT INTO waitlist_entries (id, window_id, person_id, state, queued_at)
  VALUES (p_waitlist, win.id, p_person, 'offered', now());
  INSERT INTO seat_reservations (id, waitlist_id, expires_at, state)
  VALUES (p_reservation, p_waitlist, p_expires, 'held');
  RETURN QUERY SELECT p_reservation, p_waitlist, cls.id, p_person, 'held'::text;
END $$;

CREATE FUNCTION becomuna_auth.join_waitlist(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_waitlist uuid,
  p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (waitlist_id uuid, class_id uuid, person_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  win registration_windows%ROWTYPE;
  existing waitlist_entries%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO cls FROM classes WHERE id = p_class;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, cls.id, p_credit_mode, p_offer, p_repeat, NULL, 'enroll'
  );
  SELECT * INTO win FROM registration_windows
  WHERE class_id = cls.id AND state = 'open' AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
  ORDER BY opens_at DESC LIMIT 1;
  IF win.id IS NULL THEN
    RAISE EXCEPTION 'registration is closed' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM waitlist_entries WHERE id = p_waitlist;
  IF FOUND THEN
    IF existing.person_id <> p_person OR existing.window_id <> win.id THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, cls.id, p_person, existing.state;
    RETURN;
  END IF;
  INSERT INTO waitlist_entries (id, window_id, person_id, state, queued_at)
  VALUES (p_waitlist, win.id, p_person, 'waiting', now());
  RETURN QUERY SELECT p_waitlist, cls.id, p_person, 'waiting'::text;
END $$;

CREATE FUNCTION becomuna_auth.claim_reserved_seat(
  p_session uuid, p_digest text, p_reservation uuid, p_person uuid, p_enrollment uuid,
  p_class_enrollment uuid, p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (class_enrollment_id uuid, enrollment_id uuid, reservation_state text, credit_mode text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  hold seat_reservations%ROWTYPE;
  entry waitlist_entries%ROWTYPE;
  win registration_windows%ROWTYPE;
  dep deployments%ROWTYPE;
  live_enrollment uuid;
  claimed uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO hold FROM seat_reservations WHERE id = p_reservation;
  SELECT * INTO entry FROM waitlist_entries WHERE id = hold.waitlist_id;
  SELECT * INTO win FROM registration_windows WHERE id = entry.window_id;
  SELECT * INTO dep FROM deployments WHERE id = win.deployment_id;
  IF hold.id IS NULL OR entry.person_id <> p_person OR win.class_id IS NULL THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, win.class_id, p_credit_mode, p_offer, p_repeat, p_class_enrollment, 'enroll'
  );
  IF p_offer IS NOT NULL THEN
    UPDATE admission_offers SET state = 'accepted' WHERE id = p_offer AND state = 'pending';
  END IF;
  SELECT id INTO live_enrollment FROM enrollments
  WHERE person_id = p_person AND deployment_id = dep.id AND state IN ('pending', 'active');
  IF live_enrollment IS NULL THEN
    INSERT INTO enrollments (id, person_id, deployment_id, state, starts_at)
    VALUES (p_enrollment, p_person, dep.id, 'active', now());
    live_enrollment := p_enrollment;
  END IF;
  claimed := claim_class_seat(p_reservation, p_person, live_enrollment, p_class_enrollment, p_credit_mode);
  IF p_repeat IS NOT NULL THEN
    UPDATE class_repeat_authorizations
    SET consumed_by_enrollment_id = claimed
    WHERE id = p_repeat AND consumed_by_enrollment_id IS NULL;
  END IF;
  RETURN QUERY SELECT claimed, live_enrollment, 'consumed'::text, p_credit_mode;
END $$;

CREATE FUNCTION becomuna_auth.release_seat(
  p_session uuid, p_digest text, p_reservation uuid, p_promoted uuid
) RETURNS TABLE (reservation_id uuid, state text, promoted_reservation_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  hold seat_reservations%ROWTYPE;
  entry waitlist_entries%ROWTYPE;
  win registration_windows%ROWTYPE;
  dep deployments%ROWTYPE;
  promoted uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO hold FROM seat_reservations WHERE id = p_reservation FOR UPDATE;
  SELECT * INTO entry FROM waitlist_entries WHERE id = hold.waitlist_id FOR UPDATE;
  SELECT * INTO win FROM registration_windows WHERE id = entry.window_id;
  SELECT * INTO dep FROM deployments WHERE id = win.deployment_id;
  IF hold.id IS NULL OR (
    actor_id <> entry.person_id
    AND NOT becomuna_auth.has_role_permission(dep.operation_id, dep.id, win.class_id, 'write_enrollment')
  ) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF hold.state = 'released' THEN
    RETURN QUERY SELECT hold.id, hold.state, NULL::uuid;
    RETURN;
  END IF;
  IF hold.state <> 'held' THEN
    RAISE EXCEPTION 'reservation is not releasable' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE seat_reservations SET state = 'released' WHERE id = hold.id;
  UPDATE waitlist_entries SET state = 'cancelled' WHERE id = entry.id AND state = 'offered';
  promoted := becomuna_auth.promote_waitlist(win.id, p_promoted);
  RETURN QUERY SELECT hold.id, 'released'::text, promoted;
END $$;

CREATE FUNCTION becomuna_auth.withdraw_class_enrollment(
  p_session uuid, p_digest text, p_class_enrollment uuid, p_promoted uuid
) RETURNS TABLE (class_enrollment_id uuid, state text, promoted_reservation_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  row_ce class_enrollments%ROWTYPE;
  win_id uuid;
  promoted uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO row_ce FROM class_enrollments WHERE id = p_class_enrollment FOR UPDATE;
  IF row_ce.id IS NULL OR (
    actor_id <> row_ce.person_id
    AND NOT becomuna_auth.has_role_permission(row_ce.operation_id, row_ce.deployment_id, row_ce.class_id, 'write_enrollment')
  ) THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF row_ce.state = 'withdrawn' THEN
    RETURN QUERY SELECT row_ce.id, row_ce.state, NULL::uuid;
    RETURN;
  END IF;
  IF row_ce.state <> 'active' THEN
    RAISE EXCEPTION 'enrollment is not withdrawable' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE class_enrollments SET state = 'withdrawn', ends_at = now() WHERE id = row_ce.id;
  SELECT id INTO win_id FROM registration_windows
  WHERE class_id = row_ce.class_id AND state = 'open'
  ORDER BY opens_at DESC LIMIT 1;
  promoted := becomuna_auth.promote_waitlist(win_id, p_promoted);
  RETURN QUERY SELECT row_ce.id, 'withdrawn'::text, promoted;
END $$;

CREATE FUNCTION becomuna_auth.authorize_repeat(
  p_session uuid, p_digest text, p_prior uuid, p_authorization uuid
) RETURNS TABLE (authorization_id uuid, person_id uuid, prior_enrollment_id uuid, consumed_by_enrollment_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  prior class_enrollments%ROWTYPE;
  existing class_repeat_authorizations%ROWTYPE;
BEGIN
  SELECT * INTO prior FROM class_enrollments WHERE id = p_prior;
  IF prior.id IS NULL OR prior.state IN ('pending', 'active') THEN
    RAISE EXCEPTION 'repeat authorization required' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, prior.operation_id, prior.deployment_id, prior.class_id, 'write_enrollment'
  );
  SELECT * INTO existing FROM class_repeat_authorizations WHERE id = p_authorization;
  IF NOT FOUND THEN
    INSERT INTO class_repeat_authorizations (id, prior_enrollment_id, person_id, approved_by, approved_at)
    VALUES (p_authorization, prior.id, prior.person_id, actor_id, now());
  ELSIF existing.prior_enrollment_id <> prior.id OR existing.person_id <> prior.person_id THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY
  SELECT id, person_id, prior_enrollment_id, consumed_by_enrollment_id
  FROM class_repeat_authorizations WHERE id = p_authorization;
END $$;

CREATE FUNCTION becomuna_auth.open_cohort(
  p_session uuid, p_digest text, p_deployment uuid, p_cohort uuid, p_code text, p_title text, p_capacity integer
) RETURNS TABLE (cohort_id uuid, deployment_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE actor_id uuid; dep deployments%ROWTYPE; existing cohorts%ROWTYPE;
BEGIN
  SELECT * INTO dep FROM deployments WHERE id = p_deployment;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  IF dep.state <> 'active' OR btrim(p_code) = '' OR btrim(p_title) = '' OR p_capacity IS NOT NULL AND p_capacity < 1 THEN
    RAISE EXCEPTION 'cohort payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM cohorts WHERE id = p_cohort;
  IF NOT FOUND THEN
    INSERT INTO cohorts (id, deployment_id, code, title, capacity, state)
    VALUES (p_cohort, dep.id, p_code, p_title, p_capacity, 'active');
  ELSIF existing.deployment_id <> dep.id OR existing.code <> p_code OR existing.title <> p_title THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY SELECT p_cohort, dep.id, 'active'::text;
END $$;

CREATE FUNCTION becomuna_auth.join_cohort(
  p_session uuid, p_digest text, p_cohort uuid, p_enrollment uuid, p_member uuid
) RETURNS TABLE (member_id uuid, cohort_id uuid, enrollment_id uuid, class_enrollment_created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cohort_row cohorts%ROWTYPE;
  enr enrollments%ROWTYPE;
  members integer;
  before_count integer;
  after_count integer;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO cohort_row FROM cohorts WHERE id = p_cohort FOR UPDATE;
  SELECT * INTO enr FROM enrollments WHERE id = p_enrollment;
  IF cohort_row.id IS NULL OR enr.id IS NULL OR enr.deployment_id <> cohort_row.deployment_id
     OR enr.state <> 'active'
     OR (actor_id <> enr.person_id AND NOT becomuna_auth.has_role_permission(
       (SELECT operation_id FROM deployments WHERE id = enr.deployment_id),
       enr.deployment_id, NULL, 'write_enrollment')) THEN
    RAISE EXCEPTION 'cohort membership not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM cohort_members WHERE id = p_member) THEN
    RETURN QUERY SELECT p_member, cohort_row.id, enr.id, false;
    RETURN;
  END IF;
  IF cohort_row.capacity IS NOT NULL THEN
    SELECT count(*) INTO members FROM cohort_members
    WHERE cohort_id = cohort_row.id AND valid_from <= now() AND (valid_to IS NULL OR valid_to > now());
    IF members >= cohort_row.capacity THEN
      RAISE EXCEPTION 'class capacity exceeded' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  SELECT count(*) INTO before_count FROM class_enrollments WHERE enrollment_id = enr.id;
  INSERT INTO cohort_members (id, cohort_id, enrollment_id, deployment_id, valid_from)
  VALUES (p_member, cohort_row.id, enr.id, cohort_row.deployment_id, now());
  SELECT count(*) INTO after_count FROM class_enrollments WHERE enrollment_id = enr.id;
  RETURN QUERY SELECT p_member, cohort_row.id, enr.id, after_count > before_count;
END $$;

CREATE FUNCTION becomuna_auth.associate_cohort_class(
  p_session uuid, p_digest text, p_cohort uuid, p_class uuid, p_link uuid
) RETURNS TABLE (link_id uuid, cohort_id uuid, class_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE actor_id uuid; cohort_row cohorts%ROWTYPE; cls classes%ROWTYPE;
BEGIN
  SELECT * INTO cohort_row FROM cohorts WHERE id = p_cohort;
  SELECT * INTO cls FROM classes WHERE id = p_class;
  IF cohort_row.id IS NULL OR cls.deployment_id IS DISTINCT FROM cohort_row.deployment_id THEN
    RAISE EXCEPTION 'cohort membership not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, (SELECT operation_id FROM deployments WHERE id = cohort_row.deployment_id),
    cohort_row.deployment_id, cls.id, 'write_enrollment'
  );
  INSERT INTO cohort_classes (id, cohort_id, class_id, deployment_id)
  VALUES (p_link, cohort_row.id, cls.id, cohort_row.deployment_id)
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM cohort_classes WHERE id = p_link AND cohort_id = cohort_row.id AND class_id = cls.id
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY SELECT p_link, cohort_row.id, cls.id;
END $$;

CREATE FUNCTION becomuna_auth.register_content_asset(
  p_session uuid, p_digest text, p_operation uuid, p_asset uuid, p_storage_key text, p_mime text, p_digest_value text
) RETURNS TABLE (asset_id uuid, storage_key text, digest text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; operator uuid; existing assets%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  SELECT operator_id INTO operator FROM operations WHERE id = p_operation AND status = 'active';
  IF operator IS NULL OR btrim(p_storage_key) = '' OR btrim(p_mime) = ''
     OR p_storage_key LIKE 'synthetic/%' OR p_digest_value !~ '^[0-9a-f]{64}$' THEN
    RAISE EXCEPTION 'content asset is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM assets WHERE id = p_asset;
  IF FOUND THEN
    IF existing.owner_id <> operator OR existing.storage_key <> p_storage_key
       OR existing.mime_type <> p_mime OR existing.digest <> p_digest_value THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO assets (id, owner_id, storage_key, mime_type, digest, rights_state)
    VALUES (p_asset, operator, p_storage_key, p_mime, p_digest_value, 'restricted');
  END IF;
  RETURN QUERY SELECT p_asset, p_storage_key, p_digest_value;
END $$;

CREATE FUNCTION becomuna_auth.grant_content_rights(
  p_session uuid, p_digest text, p_operation uuid, p_asset uuid, p_grant uuid
) RETURNS TABLE (grant_id uuid, asset_id uuid, purpose text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; operator uuid; asset assets%ROWTYPE; existing asset_rights_grants%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  SELECT operator_id INTO operator FROM operations WHERE id = p_operation AND status = 'active';
  SELECT * INTO asset FROM assets WHERE id = p_asset AND owner_id = operator;
  IF asset.id IS NULL THEN
    RAISE EXCEPTION 'content rights are not approved' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM asset_rights_grants WHERE id = p_grant;
  IF FOUND THEN
    IF existing.asset_id <> asset.id OR existing.grantee_id <> operator OR existing.purpose <> 'instruction'
       OR existing.revoked_at IS NOT NULL THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO asset_rights_grants (id, asset_id, grantee_id, purpose, valid_from)
    VALUES (p_grant, asset.id, operator, 'instruction', now());
    UPDATE assets SET rights_state = 'granted' WHERE id = asset.id;
  END IF;
  RETURN QUERY SELECT p_grant, asset.id, 'instruction'::text;
END $$;

CREATE FUNCTION becomuna_auth.author_curriculum(
  p_session uuid, p_digest text, p_operation uuid, p_course uuid, p_course_version uuid,
  p_title text, p_code text, p_revision integer, p_structure jsonb
) RETURNS TABLE (course_version_id uuid, state text, unit_count integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  operator uuid;
  existing course_versions%ROWTYPE;
  unit jsonb;
  lesson jsonb;
  activity jsonb;
  unit_count integer := 0;
  lesson_count integer := 0;
  activity_count integer := 0;
  asset_id uuid;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  SELECT operator_id INTO operator FROM operations WHERE id = p_operation AND status = 'active';
  IF operator IS NULL OR btrim(p_title) = '' OR btrim(p_code) = '' OR p_revision < 1
     OR jsonb_typeof(p_structure) IS DISTINCT FROM 'array' OR jsonb_array_length(p_structure) < 1 THEN
    RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM course_versions WHERE id = p_course_version;
  IF FOUND THEN
    IF existing.course_id <> p_course OR existing.title <> p_title OR existing.revision <> p_revision THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    IF (SELECT count(*) FROM course_units WHERE course_version_id = existing.id) <> jsonb_array_length(p_structure) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.state, jsonb_array_length(p_structure);
    RETURN;
  END IF;
  INSERT INTO courses (id, publisher_id, title, code) VALUES (p_course, operator, p_title, p_code);
  INSERT INTO course_versions (id, course_id, revision, title, state)
  VALUES (p_course_version, p_course, p_revision, p_title, 'draft');
  FOR unit IN SELECT value FROM jsonb_array_elements(p_structure) LOOP
    unit_count := unit_count + 1;
    IF btrim(unit->>'title') = '' OR unit->>'id' IS NULL THEN
      RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO course_units (id, course_version_id, title, position)
    VALUES ((unit->>'id')::uuid, p_course_version, unit->>'title', unit_count);
    lesson_count := 0;
    IF jsonb_typeof(unit->'lessons') IS DISTINCT FROM 'array' OR jsonb_array_length(unit->'lessons') < 1 THEN
      RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
    END IF;
    FOR lesson IN SELECT value FROM jsonb_array_elements(unit->'lessons') LOOP
      lesson_count := lesson_count + 1;
      IF btrim(lesson->>'title') = '' OR lesson->>'id' IS NULL THEN
        RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
      END IF;
      INSERT INTO lessons (id, unit_id, title, position)
      VALUES ((lesson->>'id')::uuid, (unit->>'id')::uuid, lesson->>'title', lesson_count);
      activity_count := 0;
      IF jsonb_typeof(lesson->'activities') IS DISTINCT FROM 'array' OR jsonb_array_length(lesson->'activities') < 1 THEN
        RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
      END IF;
      FOR activity IN SELECT value FROM jsonb_array_elements(lesson->'activities') LOOP
        activity_count := activity_count + 1;
        IF btrim(activity->>'title') = '' OR activity->>'id' IS NULL
           OR activity->>'kind' NOT IN ('reading', 'video', 'exercise', 'discussion', 'project', 'practice', 'other') THEN
          RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
        END IF;
        INSERT INTO activities (id, lesson_id, title, kind, position, configuration)
        VALUES ((activity->>'id')::uuid, (lesson->>'id')::uuid, activity->>'title', activity->>'kind', activity_count, '{}'::jsonb);
        IF NULLIF(activity->>'assetId', '') IS NOT NULL THEN
          asset_id := (activity->>'assetId')::uuid;
          IF NOT EXISTS (SELECT 1 FROM assets WHERE id = asset_id AND owner_id = operator) THEN
            RAISE EXCEPTION 'content asset is invalid' USING ERRCODE = 'check_violation';
          END IF;
          INSERT INTO activity_assets (id, activity_id, asset_id, position)
          VALUES ((activity->>'linkId')::uuid, (activity->>'id')::uuid, asset_id, 1);
        END IF;
      END LOOP;
    END LOOP;
  END LOOP;
  RETURN QUERY SELECT p_course_version, 'draft'::text, unit_count;
END $$;

CREATE FUNCTION becomuna_auth.review_curriculum(
  p_session uuid, p_digest text, p_operation uuid, p_course_version uuid, p_review uuid, p_decision text, p_claim text
) RETURNS TABLE (review_id uuid, course_version_id uuid, decision text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; version_row course_versions%ROWTYPE; existing publication_review_decisions%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  SELECT * INTO version_row FROM course_versions WHERE id = p_course_version;
  IF version_row.id IS NULL OR p_decision NOT IN ('approved', 'rejected') OR btrim(p_claim) = ''
     OR NOT EXISTS (
       SELECT 1 FROM courses course_row
       JOIN operations operation_row ON operation_row.operator_id = course_row.publisher_id
       WHERE course_row.id = version_row.course_id AND operation_row.id = p_operation
     ) THEN
    RAISE EXCEPTION 'curriculum review is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM publication_review_decisions WHERE id = p_review;
  IF FOUND THEN
    IF existing.course_version_id IS DISTINCT FROM p_course_version OR existing.decision <> p_decision
       OR existing.claim_key <> p_claim OR existing.reviewer_id <> actor_id THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO publication_review_decisions (id, reviewer_id, decision, claim_key, decided_at, course_version_id)
    VALUES (p_review, actor_id, p_decision, p_claim, now(), p_course_version);
  END IF;
  RETURN QUERY SELECT p_review, p_course_version, p_decision;
END $$;

CREATE FUNCTION becomuna_auth.publish_curriculum(
  p_session uuid, p_digest text, p_operation uuid, p_course_version uuid, p_manifest uuid
) RETURNS TABLE (course_version_id uuid, state text, manifest_id uuid, review_decision text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  operator uuid;
  version_row course_versions%ROWTYPE;
  review_decision text;
  reviewer uuid;
  asset_count integer;
  manifest_digest text;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  SELECT operator_id INTO operator FROM operations WHERE id = p_operation AND status = 'active';
  SELECT * INTO version_row FROM course_versions WHERE id = p_course_version;
  IF version_row.id IS NULL OR operator IS NULL OR NOT EXISTS (
    SELECT 1 FROM courses WHERE id = version_row.course_id AND publisher_id = operator
  ) THEN
    RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM activities activity
    JOIN lessons lesson ON lesson.id = activity.lesson_id
    JOIN course_units unit ON unit.id = lesson.unit_id
    WHERE unit.course_version_id = version_row.id
  ) THEN
    RAISE EXCEPTION 'curriculum payload is invalid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT decision.decision, decision.reviewer_id INTO review_decision, reviewer
  FROM publication_review_decisions decision
  WHERE decision.course_version_id = version_row.id
  ORDER BY decision.decided_at DESC, decision.id DESC
  LIMIT 1;
  IF review_decision IS DISTINCT FROM 'approved' THEN
    RAISE EXCEPTION 'content rights are not approved' USING ERRCODE = 'check_violation';
  END IF;
  SELECT count(*) INTO asset_count
  FROM activity_assets link
  JOIN activities activity ON activity.id = link.activity_id
  JOIN lessons lesson ON lesson.id = activity.lesson_id
  JOIN course_units unit ON unit.id = lesson.unit_id
  WHERE unit.course_version_id = version_row.id;
  IF asset_count > 0 AND EXISTS (
    SELECT 1
    FROM activity_assets link
    JOIN activities activity ON activity.id = link.activity_id
    JOIN lessons lesson ON lesson.id = activity.lesson_id
    JOIN course_units unit ON unit.id = lesson.unit_id
    JOIN assets asset ON asset.id = link.asset_id
    WHERE unit.course_version_id = version_row.id
      AND NOT EXISTS (
        SELECT 1 FROM asset_rights_grants grant_row
        WHERE grant_row.asset_id = asset.id AND grant_row.grantee_id = operator
          AND grant_row.purpose = 'instruction' AND grant_row.revoked_at IS NULL
          AND grant_row.valid_from <= now() AND (grant_row.valid_to IS NULL OR grant_row.valid_to > now())
      )
  ) THEN
    RAISE EXCEPTION 'content rights are not approved' USING ERRCODE = 'check_violation';
  END IF;
  IF version_row.state = 'draft' THEN
    UPDATE course_versions SET state = 'published', published_at = now() WHERE id = version_row.id;
  ELSIF version_row.state <> 'published' THEN
    RAISE EXCEPTION 'curriculum is withdrawn' USING ERRCODE = 'check_violation';
  END IF;
  IF asset_count > 0 THEN
    SELECT string_agg(asset.digest, ',' ORDER BY asset.digest) INTO manifest_digest
    FROM activity_assets link
    JOIN activities activity ON activity.id = link.activity_id
    JOIN lessons lesson ON lesson.id = activity.lesson_id
    JOIN course_units unit ON unit.id = lesson.unit_id
    JOIN assets asset ON asset.id = link.asset_id
    WHERE unit.course_version_id = version_row.id;
    INSERT INTO content_manifests (id, course_version_id, digest, approved_by, published_at)
    VALUES (p_manifest, version_row.id, manifest_digest, reviewer, now())
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO content_manifest_items (id, manifest_id, asset_id, rights_grant_id, digest, usage_kind)
    SELECT gen_random_uuid(), p_manifest, asset.id, grant_row.id, asset.digest, 'instruction'
    FROM activity_assets link
    JOIN activities activity ON activity.id = link.activity_id
    JOIN lessons lesson ON lesson.id = activity.lesson_id
    JOIN course_units unit ON unit.id = lesson.unit_id
    JOIN assets asset ON asset.id = link.asset_id
    JOIN LATERAL (
      SELECT grant_row.id
      FROM asset_rights_grants grant_row
      WHERE grant_row.asset_id = asset.id AND grant_row.grantee_id = operator
        AND grant_row.purpose = 'instruction' AND grant_row.revoked_at IS NULL
        AND grant_row.valid_from <= now() AND (grant_row.valid_to IS NULL OR grant_row.valid_to > now())
      ORDER BY grant_row.valid_from, grant_row.id
      LIMIT 1
    ) grant_row ON true
    WHERE unit.course_version_id = version_row.id
      AND NOT EXISTS (
        SELECT 1 FROM content_manifest_items item
        WHERE item.manifest_id = p_manifest AND item.asset_id = asset.id AND item.usage_kind = 'instruction'
      );
  END IF;
  RETURN QUERY SELECT version_row.id, 'published'::text, CASE WHEN asset_count > 0 THEN p_manifest ELSE NULL END, 'approved'::text;
END $$;

CREATE FUNCTION becomuna_auth.adopt_curriculum(
  p_session uuid, p_digest text, p_class uuid, p_course_version uuid, p_adoption uuid, p_class_adoption uuid
) RETURNS TABLE (adoption_id uuid, class_adoption_id uuid, course_version_id uuid, class_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  version_row course_versions%ROWTYPE;
  current_version uuid;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL THEN
    RAISE EXCEPTION 'catalog action not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, cls.id, 'write_catalog');
  SELECT * INTO version_row FROM course_versions WHERE id = p_course_version;
  IF version_row.state IS DISTINCT FROM 'published' THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM publication_review_decisions
    WHERE course_version_id = version_row.id AND decision = 'approved'
  ) OR NOT EXISTS (
    SELECT 1 FROM asset_rights_grants g
    JOIN content_manifest_items i ON i.rights_grant_id = g.id
    JOIN content_manifests m ON m.id = i.manifest_id
    WHERE m.course_version_id = version_row.id AND g.revoked_at IS NULL
      AND g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now())
  ) THEN
    RAISE EXCEPTION 'content rights are not approved' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM content_withdrawals w
    JOIN content_manifests m ON m.id = w.manifest_id
    WHERE m.course_version_id = version_row.id AND w.effective_at <= now()
  ) THEN
    RAISE EXCEPTION 'curriculum is withdrawn' USING ERRCODE = 'check_violation';
  END IF;
  SELECT cv.id INTO current_version
  FROM class_curriculum_adoptions cca
  JOIN course_adoptions ca ON ca.id = cca.adoption_id
  JOIN course_versions cv ON cv.id = ca.course_version_id
  WHERE cca.class_id = cls.id AND cca.valid_to IS NULL
  LIMIT 1;
  IF current_version IS NOT NULL AND current_version <> version_row.id THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO course_adoptions (id, operation_id, course_version_id, approved_by, valid_from)
  VALUES (p_adoption, dep.operation_id, version_row.id, actor_id, now())
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM course_adoptions
    WHERE id = p_adoption AND operation_id = dep.operation_id AND course_version_id = version_row.id
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO class_curriculum_adoptions (id, class_id, adoption_id, valid_from)
  VALUES (p_class_adoption, cls.id, p_adoption, now())
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM class_curriculum_adoptions
    WHERE id = p_class_adoption AND class_id = cls.id AND adoption_id = p_adoption
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY SELECT p_adoption, p_class_adoption, version_row.id, cls.id;
END $$;

CREATE FUNCTION becomuna_auth.withdraw_curriculum(
  p_session uuid, p_digest text, p_course_version uuid, p_withdrawal uuid, p_reason text
) RETURNS TABLE (withdrawal_id uuid, course_version_id uuid, pinned_adoptions integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  version_row course_versions%ROWTYPE;
  course_row courses%ROWTYPE;
  op_id uuid;
  manifest_id uuid;
  pins integer;
BEGIN
  SELECT * INTO version_row FROM course_versions WHERE id = p_course_version;
  SELECT * INTO course_row FROM courses WHERE id = version_row.course_id;
  SELECT o.id INTO op_id FROM operations o
  WHERE o.operator_id = course_row.publisher_id AND o.status = 'active'
  ORDER BY o.id LIMIT 1;
  IF version_row.id IS NULL OR op_id IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'curriculum is withdrawn' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, op_id, NULL, NULL, 'write_catalog');
  SELECT m.id INTO manifest_id FROM content_manifests m WHERE m.course_version_id = version_row.id ORDER BY m.published_at LIMIT 1;
  IF manifest_id IS NULL THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO content_withdrawals (id, manifest_id, actor_id, effective_at, reason)
  VALUES (p_withdrawal, manifest_id, actor_id, now(), p_reason)
  ON CONFLICT (id) DO NOTHING;
  UPDATE course_versions SET state = 'retired' WHERE id = version_row.id AND state = 'published';
  SELECT count(*) INTO pins
  FROM class_curriculum_adoptions cca
  JOIN course_adoptions ca ON ca.id = cca.adoption_id
  WHERE ca.course_version_id = version_row.id AND cca.valid_to IS NULL;
  RETURN QUERY SELECT p_withdrawal, version_row.id, pins;
END $$;

CREATE FUNCTION becomuna_auth.choose_track(
  p_session uuid, p_digest text, p_class_enrollment uuid, p_track uuid, p_track_version uuid,
  p_policy uuid, p_track_adoption uuid, p_selection uuid, p_title text
) RETURNS TABLE (selection_id uuid, class_enrollment_id uuid, policy_id uuid, learner_choice boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  ce class_enrollments%ROWTYPE;
  adoption_id uuid;
  course_id uuid;
  course_version uuid;
  operator uuid;
  policy_choice boolean;
  existing learner_track_selections%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO ce FROM class_enrollments WHERE id = p_class_enrollment;
  IF ce.id IS NULL OR ce.state <> 'active' OR btrim(p_title) = ''
     OR (actor_id <> ce.person_id AND NOT becomuna_auth.has_role_permission(ce.operation_id, ce.deployment_id, ce.class_id, 'write_enrollment')) THEN
    RAISE EXCEPTION 'track selection not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM learner_track_selections WHERE id = p_selection;
  IF FOUND THEN
    IF existing.class_enrollment_id <> ce.id THEN
      RAISE EXCEPTION 'track selection belongs to another learner' USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN QUERY SELECT existing.id, existing.class_enrollment_id, existing.policy_id, true;
    RETURN;
  END IF;
  SELECT ca.id, cv.course_id, cv.id INTO adoption_id, course_id, course_version
  FROM class_curriculum_adoptions cca
  JOIN course_adoptions ca ON ca.id = cca.adoption_id
  JOIN course_versions cv ON cv.id = ca.course_version_id
  WHERE cca.class_id = ce.class_id AND cca.valid_to IS NULL
  ORDER BY cca.valid_from DESC LIMIT 1;
  IF adoption_id IS NULL THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  SELECT learner_choice_enabled INTO policy_choice
  FROM instructional_track_policies
  WHERE course_adoption_id = adoption_id AND state = 'published' AND withdrawn_at IS NULL
  ORDER BY revision DESC LIMIT 1;
  IF policy_choice IS FALSE THEN
    RAISE EXCEPTION 'track selection is not approved' USING ERRCODE = 'check_violation';
  END IF;
  SELECT operator_id INTO operator FROM operations WHERE id = ce.operation_id;
  INSERT INTO instructional_tracks (id, course_id, presenter_id, producer_id, title)
  VALUES (p_track, course_id, actor_id, operator, p_title)
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO instructional_track_versions (id, track_id, course_version_id, revision, state, approved_by, published_at)
  VALUES (p_track_version, p_track, course_version, 1, 'published', actor_id, now())
  ON CONFLICT (id) DO NOTHING;
  IF policy_choice IS NULL THEN
    INSERT INTO instructional_track_policies (
      id, course_adoption_id, revision, authoring_enabled, learner_choice_enabled, switching_enabled,
      practice_enabled, delivery_enabled, selection_rules, state, approved_by, published_at, valid_from
    ) VALUES (
      p_policy, adoption_id, 1, false, true, false, true, true, '{}'::jsonb, 'published', actor_id, now(), now()
    );
  ELSE
    SELECT id INTO p_policy FROM instructional_track_policies
    WHERE course_adoption_id = adoption_id AND state = 'published' AND learner_choice_enabled
    ORDER BY revision DESC LIMIT 1;
  END IF;
  INSERT INTO track_adoptions (id, track_version_id, course_adoption_id, approved_by, valid_from)
  VALUES (p_track_adoption, p_track_version, adoption_id, actor_id, now())
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO learner_track_selections (
    id, class_enrollment_id, track_adoption_id, selected_by, valid_from, policy_id, course_adoption_id
  ) VALUES (
    p_selection, ce.id, p_track_adoption, actor_id, now(), p_policy, adoption_id
  );
  RETURN QUERY SELECT p_selection, ce.id, p_policy, true;
END $$;

CREATE FUNCTION becomuna_auth.publish_supplement(
  p_session uuid, p_digest text, p_class uuid, p_course_version uuid, p_supplement uuid, p_revision uuid, p_title text
) RETURNS TABLE (supplement_id uuid, revision_id uuid, state text, course_version_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  lesson_id uuid;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, cls.id, 'write_catalog');
  SELECT l.id INTO lesson_id
  FROM class_curriculum_adoptions cca
  JOIN course_adoptions ca ON ca.id = cca.adoption_id
  JOIN course_versions cv ON cv.id = ca.course_version_id
  JOIN course_units u ON u.course_version_id = cv.id
  JOIN lessons l ON l.unit_id = u.id
  WHERE cca.class_id = cls.id AND cca.valid_to IS NULL AND cv.id = p_course_version
  ORDER BY l.position LIMIT 1;
  IF lesson_id IS NULL OR btrim(p_title) = '' THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO curriculum_supplements (id, class_id, operation_id, course_version_id, lesson_id, author_id, title)
  VALUES (p_supplement, cls.id, dep.operation_id, p_course_version, lesson_id, actor_id, p_title)
  ON CONFLICT (id) DO NOTHING;
  INSERT INTO curriculum_supplement_revisions (id, supplement_id, revision, content, state, approved_by, published_at)
  VALUES (p_revision, p_supplement, 1, jsonb_build_object('title', p_title), 'published', actor_id, now())
  ON CONFLICT (id) DO NOTHING;
  RETURN QUERY SELECT p_supplement, p_revision, 'published'::text, p_course_version;
END $$;

CREATE FUNCTION becomuna_auth.start_course_attempt(
  p_session uuid, p_digest text, p_class_enrollment uuid, p_attempt uuid
) RETURNS TABLE (attempt_id uuid, class_enrollment_id uuid, attempt_no integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  ce class_enrollments%ROWTYPE;
  class_adoption uuid;
  adoption uuid;
  next_no integer;
  existing course_attempts%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO ce FROM class_enrollments WHERE id = p_class_enrollment;
  IF ce.id IS NULL OR ce.state <> 'active' OR (
    actor_id <> ce.person_id
    AND NOT becomuna_auth.has_role_permission(ce.operation_id, ce.deployment_id, ce.class_id, 'write_enrollment')
  ) THEN
    RAISE EXCEPTION 'course attempt not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM course_attempts WHERE id = p_attempt;
  IF FOUND THEN
    IF existing.class_enrollment_id <> ce.id THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.class_enrollment_id, existing.attempt_no, existing.state;
    RETURN;
  END IF;
  SELECT cca.id, cca.adoption_id INTO class_adoption, adoption
  FROM class_curriculum_adoptions cca
  WHERE cca.class_id = ce.class_id AND cca.valid_to IS NULL
  ORDER BY cca.valid_from DESC LIMIT 1;
  IF class_adoption IS NULL THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE course_attempts
  SET state = 'abandoned', ended_at = now()
  WHERE class_enrollment_id = ce.id AND course_adoption_id = adoption AND state = 'started';
  SELECT coalesce(max(attempt_no), 0) + 1 INTO next_no
  FROM course_attempts WHERE class_enrollment_id = ce.id AND course_adoption_id = adoption;
  INSERT INTO course_attempts (
    id, class_enrollment_id, class_id, class_curriculum_adoption_id, course_adoption_id, attempt_no, state, started_at
  ) VALUES (
    p_attempt, ce.id, ce.class_id, class_adoption, adoption, next_no, 'started', now()
  );
  RETURN QUERY SELECT p_attempt, ce.id, next_no, 'started'::text;
END $$;

CREATE FUNCTION becomuna_auth.visible_programs(p_limit integer, p_after uuid)
RETURNS TABLE (id uuid, title text, status text, publisher_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT p.id, p.title, p.status, p.publisher_id
  FROM programs p
  WHERE (p_after IS NULL OR p.id > p_after)
    AND (
      EXISTS (
        SELECT 1 FROM operations o
        WHERE o.operator_id = p.publisher_id AND (
          becomuna_auth.has_role_permission(o.id, NULL, NULL, 'read_catalog')
          OR becomuna_auth.has_role_permission(o.id, NULL, NULL, 'write_catalog')
        )
      )
      OR EXISTS (
        SELECT 1 FROM offerings off
        JOIN offering_versions ov ON ov.offering_id = off.id
        JOIN deployments d ON d.offering_version_id = ov.id
        JOIN enrollments e ON e.deployment_id = d.id
        WHERE off.program_id = p.id AND e.person_id = becomuna_auth.actor()
          AND e.state IN ('pending', 'active', 'completed', 'withdrawn')
      )
    )
  ORDER BY p.id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 100));
$$;

CREATE FUNCTION becomuna_auth.visible_offerings(p_limit integer, p_after uuid)
RETURNS TABLE (
  offering_id uuid, offering_version_id uuid, program_id uuid, title text, status text,
  version_state text, revision integer, credit_eligible boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT off.id, ov.id, off.program_id, off.title, off.status, ov.state, ov.revision,
         COALESCE((ov.configuration->>'creditEligible')::boolean, false)
  FROM offerings off
  JOIN offering_versions ov ON ov.offering_id = off.id
  JOIN programs p ON p.id = off.program_id
  WHERE ov.state = 'published' AND off.status = 'available'
    AND (p_after IS NULL OR ov.id > p_after)
    AND (
      EXISTS (
        SELECT 1 FROM operations o
        WHERE o.operator_id = p.publisher_id AND (
          becomuna_auth.has_role_permission(o.id, NULL, NULL, 'read_catalog')
          OR becomuna_auth.has_role_permission(o.id, NULL, NULL, 'write_catalog')
        )
      )
      OR EXISTS (
        SELECT 1 FROM deployments d
        JOIN enrollments e ON e.deployment_id = d.id
        WHERE d.offering_version_id = ov.id AND e.person_id = becomuna_auth.actor()
      )
    )
  ORDER BY ov.id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 100));
$$;

CREATE FUNCTION becomuna_auth.visible_deployments(p_limit integer, p_after uuid)
RETURNS TABLE (id uuid, name text, state text, operation_id uuid, offering_version_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT d.id, d.name, d.state, d.operation_id, d.offering_version_id
  FROM deployments d
  WHERE (p_after IS NULL OR d.id > p_after)
    AND becomuna_auth.can_see_deployment(d.id)
  ORDER BY d.id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 100));
$$;

CREATE FUNCTION becomuna_auth.deployment_detail(p_deployment uuid)
RETURNS TABLE (
  id uuid, name text, state text, operation_id uuid, offering_version_id uuid, offering_id uuid,
  program_id uuid, credit_eligible boolean, authorization_state text, starts_at timestamptz,
  ends_at timestamptz, timezone text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT d.id, d.name, d.state, d.operation_id, d.offering_version_id, off.id, off.program_id,
         COALESCE((ov.configuration->>'creditEligible')::boolean, false),
         oa.state, d.starts_at, d.ends_at, c.timezone
  FROM deployments d
  JOIN offering_versions ov ON ov.id = d.offering_version_id
  JOIN offerings off ON off.id = ov.offering_id
  LEFT JOIN LATERAL (
    SELECT state FROM operating_authorizations
    WHERE deployment_id = d.id AND state = 'approved'
    ORDER BY valid_from DESC LIMIT 1
  ) oa ON true
  LEFT JOIN LATERAL (
    SELECT timezone FROM calendars WHERE operation_id = d.operation_id ORDER BY id LIMIT 1
  ) c ON true
  WHERE d.id = p_deployment AND becomuna_auth.can_see_deployment(d.id);
$$;

CREATE FUNCTION becomuna_auth.deployment_classes(p_deployment uuid)
RETURNS TABLE (id uuid, title text, state text, delivery_mode text, capacity integer, session_count integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT c.id, c.title, c.state, c.delivery_mode, c.capacity,
         (SELECT count(*)::integer FROM class_sessions s WHERE s.class_id = c.id)
  FROM classes c
  WHERE c.deployment_id = p_deployment AND becomuna_auth.can_see_deployment(p_deployment)
  ORDER BY c.id
  LIMIT 50;
$$;

CREATE FUNCTION becomuna_auth.class_registration(p_class uuid)
RETURNS TABLE (
  class_id uuid, title text, delivery_mode text, state text, capacity integer, occupied integer,
  held integer, remaining integer, window_id uuid, window_state text, audience text,
  credit_eligible boolean, entitlement_required boolean, session_count integer
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT c.id, c.title, c.delivery_mode, c.state, c.capacity,
         (SELECT count(*)::integer FROM class_enrollments ce WHERE ce.class_id = c.id AND ce.state IN ('pending', 'active')),
         held_seats(c.id, now()),
         CASE WHEN c.capacity IS NULL THEN NULL
              ELSE c.capacity
                - (SELECT count(*)::integer FROM class_enrollments ce WHERE ce.class_id = c.id AND ce.state IN ('pending', 'active'))
                - held_seats(c.id, now())
         END,
         w.id, w.state, w.audience,
         COALESCE((ov.configuration->>'creditEligible')::boolean, false),
         EXISTS (
           SELECT 1 FROM prices pr
           WHERE pr.offering_version_id = d.offering_version_id AND pr.amount > 0
             AND pr.valid_from <= now() AND (pr.valid_to IS NULL OR pr.valid_to > now())
         ),
         (SELECT count(*)::integer FROM class_sessions s WHERE s.class_id = c.id)
  FROM classes c
  JOIN deployments d ON d.id = c.deployment_id
  JOIN offering_versions ov ON ov.id = d.offering_version_id
  LEFT JOIN LATERAL (
    SELECT id, state, audience FROM registration_windows
    WHERE class_id = c.id
    ORDER BY CASE WHEN state = 'open' THEN 0 ELSE 1 END, opens_at DESC
    LIMIT 1
  ) w ON true
  WHERE c.id = p_class AND (
    becomuna_auth.can_see_deployment(d.id)
    OR EXISTS (
      SELECT 1 FROM class_enrollments ce
      WHERE ce.class_id = c.id AND ce.person_id = becomuna_auth.actor()
    )
    OR EXISTS (
      SELECT 1 FROM class_staff_assignments sa
      WHERE sa.class_id = c.id AND sa.person_id = becomuna_auth.actor()
        AND sa.valid_from <= now() AND (sa.valid_to IS NULL OR sa.valid_to > now())
    )
  );
$$;

CREATE FUNCTION becomuna_auth.class_curriculum(p_class uuid)
RETURNS TABLE (
  class_id uuid, course_version_id uuid, course_title text, adoption_id uuid,
  class_adoption_id uuid, pinned boolean, withdrawn boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT c.id, cv.id, cv.title, ca.id, cca.id, true,
         EXISTS (
           SELECT 1 FROM content_withdrawals w
           JOIN content_manifests m ON m.id = w.manifest_id
           WHERE m.course_version_id = cv.id AND w.effective_at <= now()
         )
  FROM classes c
  JOIN deployments d ON d.id = c.deployment_id
  JOIN class_curriculum_adoptions cca ON cca.class_id = c.id AND cca.valid_to IS NULL
  JOIN course_adoptions ca ON ca.id = cca.adoption_id
  JOIN course_versions cv ON cv.id = ca.course_version_id
  WHERE c.id = p_class AND (
    becomuna_auth.has_role_permission(d.operation_id, d.id, c.id, 'read_catalog')
    OR becomuna_auth.has_role_permission(d.operation_id, d.id, c.id, 'write_catalog')
    OR EXISTS (
      SELECT 1 FROM class_enrollments ce
      WHERE ce.class_id = c.id AND ce.person_id = becomuna_auth.actor()
    )
  )
  ORDER BY cca.valid_from DESC
  LIMIT 1;
$$;

CREATE FUNCTION becomuna_auth.my_enrollment_placements(p_limit integer, p_after uuid)
RETURNS TABLE (
  enrollment_id uuid, deployment_id uuid, class_enrollment_id uuid, class_id uuid, state text, credit_mode text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT ce.enrollment_id, ce.deployment_id, ce.id, ce.class_id, ce.state, ce.credit_mode
  FROM class_enrollments ce
  WHERE (
      ce.person_id = becomuna_auth.actor()
      OR EXISTS (
        SELECT 1 FROM guardian_authorities authority
        WHERE authority.guardian_id = becomuna_auth.actor()
          AND authority.dependent_id = ce.person_id
          AND authority.revoked_at IS NULL
          AND authority.valid_from <= now()
          AND (authority.valid_to IS NULL OR authority.valid_to > now())
          AND authority.scope @> '{"enrollment":true}'::jsonb
      )
    )
    AND (p_after IS NULL OR ce.id > p_after)
  ORDER BY ce.id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 100));
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.transfer_class(p_session uuid,p_digest text,p_prior uuid,p_target uuid,p_new uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; prior class_enrollments%ROWTYPE; target classes%ROWTYPE; parent enrollments%ROWTYPE; operator uuid; operation_ref uuid; covered boolean := false;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO prior FROM class_enrollments WHERE id=p_prior FOR UPDATE;
 SELECT * INTO target FROM classes WHERE id=p_target;
 IF prior.id IS NULL OR target.id IS NULL OR target.deployment_id<>prior.deployment_id THEN
   RAISE EXCEPTION 'class transfer not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT operator_id INTO operator FROM operations WHERE id = prior.operation_id AND status = 'active';
 IF operator IS NOT NULL THEN
   BEGIN
     operation_ref := becomuna_auth.resolve_scope_ref(operator, 'operation', prior.operation_id);
     covered := becomuna_auth.actor_covers(operation_ref, 'write_enrollment');
   EXCEPTION WHEN insufficient_privilege THEN
     covered := false;
   END;
 END IF;
 IF NOT covered
    AND NOT becomuna_auth.has_role_permission(prior.operation_id, prior.deployment_id, target.id, 'write_enrollment')
    AND NOT becomuna_auth.effective_grant(prior.person_id, prior.operation_id, prior.deployment_id, target.id, 'write_enrollment') THEN
   RAISE EXCEPTION 'class transfer not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 PERFORM becomuna_auth.assert_class_enrollment_eligible(
   actor_id, prior.person_id, target.id, prior.credit_mode, NULL, NULL, NULL, 'transfer'
 );
 IF EXISTS(SELECT 1 FROM class_enrollments WHERE id=p_new AND previous_id=prior.id AND class_id=target.id AND person_id=prior.person_id) THEN RETURN p_new; END IF;
 PERFORM id FROM classes WHERE id IN (prior.class_id,target.id) ORDER BY id FOR UPDATE;
 SELECT * INTO target FROM classes WHERE id=p_target;
 SELECT * INTO parent FROM enrollments WHERE id=prior.enrollment_id FOR SHARE;
 IF prior.state<>'active' OR prior.class_id=target.id OR target.state<>'active' OR
  (target.ends_at IS NOT NULL AND target.ends_at<=now()) OR parent.state<>'active' OR
  (parent.ends_at IS NOT NULL AND parent.ends_at<=now()) OR prior.starts_at>=now()
 THEN RAISE EXCEPTION 'class transfer is unavailable' USING ERRCODE='check_violation'; END IF;
 UPDATE class_enrollments SET state='transferred',ends_at=now() WHERE id=prior.id;
 INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,previous_id,deployment_id,operation_id)
 VALUES(p_new,target.id,parent.id,prior.person_id,'active',prior.credit_mode,now(),prior.id,prior.deployment_id,prior.operation_id);
 RETURN p_new;
END $$;


DO $$
DECLARE fn oid; name text;
DECLARE granted text[] := ARRAY[
  'publish_offering', 'deploy_offering', 'place_class', 'set_registration', 'submit_application',
  'decide_application', 'enroll_class', 'hold_seat', 'join_waitlist', 'claim_reserved_seat',
  'release_seat', 'withdraw_class_enrollment', 'authorize_repeat', 'open_cohort', 'join_cohort',
  'associate_cohort_class', 'register_content_asset', 'grant_content_rights', 'author_curriculum',
  'review_curriculum', 'publish_curriculum', 'adopt_curriculum', 'withdraw_curriculum',
  'choose_track', 'publish_supplement', 'start_course_attempt', 'visible_programs', 'visible_offerings',
  'visible_deployments', 'deployment_detail', 'deployment_classes', 'class_registration',
  'class_curriculum', 'my_enrollment_placements'
];
BEGIN
  FOREACH name IN ARRAY granted || ARRAY['require_operation_actor', 'can_see_deployment', 'promote_waitlist']
  LOOP
    FOR fn IN
      SELECT p.oid FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'becomuna_auth' AND p.proname = name
    LOOP
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', fn::regprocedure);
    END LOOP;
  END LOOP;
  FOREACH name IN ARRAY granted LOOP
    FOR fn IN
      SELECT p.oid FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'becomuna_auth' AND p.proname = name
    LOOP
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO becomuna_app', fn::regprocedure);
    END LOOP;
  END LOOP;
END $$;

-- forward/0007-programs-integrity.sql
-- WS-02 forward integrity corrections; preserve the applied 0006 artifact.

CREATE OR REPLACE FUNCTION becomuna_auth.assert_class_enrollment_eligible(
  p_actor uuid, p_person uuid, p_class uuid, p_credit_mode text, p_offer uuid, p_repeat uuid,
  p_class_enrollment uuid, p_purpose text
) RETURNS TABLE (prior_enrollment_id uuid, local_identifier text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  op operations%ROWTYPE;
  win registration_windows%ROWTYPE;
  credit_ok boolean;
  price_amount numeric;
  prior_id uuid;
  authz class_repeat_authorizations%ROWTYPE;
  offer_person uuid;
  offer_deployment uuid;
  offer_decision text;
  offer_state text;
  offer_expires timestamptz;
  profile_identifier text;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  SELECT * INTO op FROM operations WHERE id = dep.operation_id;
  IF cls.id IS NULL OR dep.state <> 'active' OR cls.state <> 'active' OR op.id IS NULL THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF NOT becomuna_auth.enrollment_actor_may_represent(p_actor, p_person, dep.operation_id, dep.id, cls.id) THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF op.status <> 'active' OR (cls.ends_at IS NOT NULL AND cls.ends_at <= now())
     OR (dep.ends_at IS NOT NULL AND dep.ends_at <= now()) THEN
    RAISE EXCEPTION 'class or enrollment is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  IF p_credit_mode NOT IN ('credit', 'noncredit', 'audit') THEN
    RAISE EXCEPTION 'credit mode is not eligible' USING ERRCODE = 'check_violation';
  END IF;
  SELECT (ov.configuration->>'creditEligible')::boolean INTO credit_ok
  FROM offering_versions ov WHERE ov.id = dep.offering_version_id;
  IF p_credit_mode = 'credit' AND (credit_ok IS DISTINCT FROM true OR op.kind <> 'school') THEN
    RAISE EXCEPTION 'credit mode is not eligible' USING ERRCODE = 'check_violation';
  END IF;
  SELECT profile.local_identifier INTO profile_identifier
  FROM person_operation_profiles profile
  WHERE profile.person_id = p_person AND profile.operation_id = dep.operation_id;
  IF p_credit_mode = 'credit' AND profile_identifier IS NULL AND NOT EXISTS (
    SELECT 1 FROM person_operation_profiles profile
    WHERE profile.person_id = p_person AND profile.operation_id = dep.operation_id
  ) THEN
    RAISE EXCEPTION 'learner profile is required' USING ERRCODE = 'check_violation';
  END IF;
  IF p_purpose IS DISTINCT FROM 'transfer' THEN
    SELECT * INTO win FROM registration_windows
    WHERE class_id = cls.id AND state = 'open' AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
    ORDER BY opens_at DESC LIMIT 1;
    IF win.id IS NULL THEN
      RAISE EXCEPTION 'registration is closed' USING ERRCODE = 'check_violation';
    END IF;
    IF win.audience = 'enrolled' AND NOT EXISTS (
      SELECT 1 FROM enrollments enrolled
      WHERE enrolled.person_id = p_person AND enrolled.deployment_id = dep.id
        AND enrolled.state IN ('pending', 'active')
        AND enrolled.starts_at <= now() AND (enrolled.ends_at IS NULL OR enrolled.ends_at > now())
    ) THEN
      RAISE EXCEPTION 'registration audience is not eligible' USING ERRCODE = 'check_violation';
    END IF;
    IF win.audience = 'invited' AND NOT EXISTS (
      SELECT 1 FROM admission_offers ao
      JOIN admission_decisions ad ON ad.id = ao.decision_id
      JOIN applications ap ON ap.id = ad.application_id
      WHERE ao.id = p_offer AND ap.person_id = p_person AND ap.deployment_id = dep.id
        AND ad.decision = 'admit' AND ao.state IN ('pending','accepted')
        AND (ao.state = 'accepted' OR ao.expires_at IS NULL OR ao.expires_at > now())
    ) THEN
      RAISE EXCEPTION 'registration audience is not eligible' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF p_credit_mode = 'credit' AND p_offer IS NULL THEN
    RAISE EXCEPTION 'admission offer is required' USING ERRCODE = 'check_violation';
  END IF;
  SELECT amount INTO price_amount FROM prices
  WHERE offering_version_id = dep.offering_version_id
    AND valid_from <= now() AND (valid_to IS NULL OR valid_to > now())
  ORDER BY amount DESC LIMIT 1;
  IF price_amount IS NOT NULL AND price_amount > 0 AND NOT EXISTS (
    SELECT 1 FROM entitlements entitlement
    WHERE entitlement.offering_version_id = dep.offering_version_id AND entitlement.state = 'active'
      AND entitlement.valid_from <= now() AND (entitlement.valid_to IS NULL OR entitlement.valid_to > now())
      AND (entitlement.person_id = p_person OR entitlement.organization_id = op.operator_id)
  ) THEN
    RAISE EXCEPTION 'entitlement required' USING ERRCODE = 'check_violation';
  END IF;
  IF p_offer IS NOT NULL THEN
    SELECT ap.person_id, ap.deployment_id, ad.decision, ao.state, ao.expires_at
      INTO offer_person, offer_deployment, offer_decision, offer_state, offer_expires
    FROM admission_offers ao
    JOIN admission_decisions ad ON ad.id = ao.decision_id
    JOIN applications ap ON ap.id = ad.application_id
    WHERE ao.id = p_offer;
    IF offer_person IS DISTINCT FROM p_person OR offer_deployment IS DISTINCT FROM dep.id
       OR offer_decision <> 'admit' OR offer_state NOT IN ('pending', 'accepted') THEN
      RAISE EXCEPTION 'admission offer is not available' USING ERRCODE = 'check_violation';
    END IF;
    IF offer_state = 'pending' AND offer_expires IS NOT NULL AND offer_expires <= now() THEN
      RAISE EXCEPTION 'admission offer is expired' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF p_purpose IS DISTINCT FROM 'transfer' THEN
    SELECT id INTO prior_id FROM class_enrollments
    WHERE class_id = cls.id AND person_id = p_person AND state NOT IN ('pending', 'active')
    ORDER BY created_at DESC LIMIT 1;
    IF prior_id IS NOT NULL THEN
      IF p_repeat IS NULL THEN
        RAISE EXCEPTION 'repeat authorization required' USING ERRCODE = 'check_violation';
      END IF;
      SELECT * INTO authz FROM class_repeat_authorizations WHERE id = p_repeat;
      IF authz.id IS NULL OR authz.person_id <> p_person OR authz.prior_enrollment_id <> prior_id
         OR authz.revoked_at IS NOT NULL OR (authz.expires_at IS NOT NULL AND authz.expires_at <= now())
         OR (authz.consumed_by_enrollment_id IS NOT NULL AND authz.consumed_by_enrollment_id IS DISTINCT FROM p_class_enrollment) THEN
        RAISE EXCEPTION 'repeat authorization belongs to another learner' USING ERRCODE = 'insufficient_privilege';
      END IF;
    ELSIF p_repeat IS NOT NULL THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  END IF;
  prior_enrollment_id := prior_id;
  local_identifier := profile_identifier;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.place_class(
  p_session uuid, p_digest text, p_deployment uuid, p_class uuid, p_title text, p_delivery_mode text,
  p_capacity integer, p_starts timestamptz, p_ends timestamptz, p_session_count integer,
  p_session_ids uuid[], p_event_ids uuid[]
) RETURNS TABLE (
  class_id uuid, deployment_id uuid, delivery_mode text, session_count integer, state text, capacity integer
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  dep deployments%ROWTYPE;
  calendar_id uuid;
  existing classes%ROWTYPE;
  placed integer;
  i integer;
BEGIN
  SELECT * INTO dep FROM deployments WHERE id = p_deployment;
  IF dep.id IS NULL THEN
    RAISE EXCEPTION 'catalog action not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_catalog');
  IF dep.state <> 'active' OR btrim(p_title) = '' OR p_capacity IS NOT NULL AND p_capacity < 1 THEN
    RAISE EXCEPTION 'class placement is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM operating_authorizations oa
    WHERE oa.deployment_id = dep.id AND oa.state = 'approved'
      AND oa.valid_from <= now() AND (oa.valid_to IS NULL OR oa.valid_to > now())
  ) THEN
    RAISE EXCEPTION 'operating authorization is required' USING ERRCODE = 'check_violation';
  END IF;
  IF p_delivery_mode = 'self_paced' THEN
    IF p_session_count <> 0 OR cardinality(p_session_ids) <> 0 OR cardinality(p_event_ids) <> 0 THEN
      RAISE EXCEPTION 'self-paced class has no sessions' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF p_delivery_mode NOT IN ('onsite', 'online_live', 'blended', 'facilitated')
     OR p_session_count < 1
     OR cardinality(p_session_ids) <> p_session_count
     OR cardinality(p_event_ids) <> p_session_count
     OR p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts
     OR p_starts + ((p_session_count - 1) * interval '1 day') + interval '1 hour' > p_ends THEN
    RAISE EXCEPTION 'session placement does not match the class' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM classes WHERE id = p_class;
  IF NOT FOUND THEN
    INSERT INTO classes (id, deployment_id, title, state, delivery_mode, capacity, starts_at, ends_at)
    VALUES (p_class, dep.id, p_title, 'active', p_delivery_mode, p_capacity, p_starts, p_ends);
  ELSIF existing.deployment_id <> dep.id OR existing.title <> p_title OR existing.delivery_mode <> p_delivery_mode
     OR existing.capacity IS DISTINCT FROM p_capacity OR existing.state <> 'active'
     OR existing.starts_at IS DISTINCT FROM p_starts OR existing.ends_at IS DISTINCT FROM p_ends THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  SELECT count(*) INTO placed FROM class_sessions WHERE class_id = p_class;
  IF placed <> 0 AND placed <> p_session_count THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF p_session_count > 0 AND placed = 0 THEN
    SELECT c.id INTO calendar_id FROM calendars c WHERE c.operation_id = dep.operation_id ORDER BY c.id LIMIT 1;
    IF calendar_id IS NULL THEN
      RAISE EXCEPTION 'operation calendar is required' USING ERRCODE = 'check_violation';
    END IF;
    FOR i IN 1..p_session_count LOOP
      INSERT INTO calendar_events (id, calendar_id, title, kind, starts_at, ends_at, state)
      VALUES (
        p_event_ids[i], calendar_id, p_title || ' session ' || i, 'instruction',
        p_starts + ((i - 1) * interval '1 day'),
        p_starts + ((i - 1) * interval '1 day') + interval '1 hour',
        'scheduled'
      );
      INSERT INTO class_sessions (id, class_id, delivery_mode, event_id, state)
      VALUES (p_session_ids[i], p_class, p_delivery_mode, p_event_ids[i], 'scheduled');
    END LOOP;
  END IF;
  RETURN QUERY
  SELECT p_class, dep.id, p_delivery_mode, p_session_count, 'active'::text, p_capacity;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.decide_application(
  p_session uuid, p_digest text, p_application uuid, p_decision_id uuid, p_offer_id uuid,
  p_decision text, p_reason text
) RETURNS TABLE (application_id uuid, decision text, offer_id uuid, offer_state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  app applications%ROWTYPE;
  dep deployments%ROWTYPE;
  offer_state text;
BEGIN
  SELECT * INTO app FROM applications WHERE id = p_application FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = app.deployment_id;
  IF app.id IS NULL OR p_decision NOT IN ('admit', 'deny', 'waitlist', 'defer') OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'admission decision is invalid' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  INSERT INTO admission_decisions (id, application_id, actor_id, decision, reason, decided_at)
  VALUES (p_decision_id, app.id, actor_id, p_decision, p_reason, now())
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM admission_decisions
    WHERE id = p_decision_id AND application_id = app.id AND decision = p_decision AND reason = p_reason
      AND admission_decisions.actor_id = becomuna_auth.actor()
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF p_decision = 'admit' THEN
    INSERT INTO admission_offers (id, decision_id, expires_at, state)
    VALUES (p_offer_id, p_decision_id, now() + interval '14 days', 'pending')
    ON CONFLICT (id) DO NOTHING;
    IF NOT EXISTS (
      SELECT 1 FROM admission_offers WHERE id = p_offer_id AND decision_id = p_decision_id AND state IN ('pending', 'accepted')
    ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    SELECT state INTO offer_state FROM admission_offers WHERE id = p_offer_id;
  ELSE
    offer_state := NULL;
  END IF;
  UPDATE applications SET state = 'decided' WHERE id = app.id AND state IN ('submitted', 'under_review', 'decided');
  RETURN QUERY SELECT app.id, p_decision, CASE WHEN p_decision = 'admit' THEN p_offer_id ELSE NULL END, offer_state;
END $$;

CREATE FUNCTION becomuna_auth.ensure_program_enrollment(
  p_person uuid, p_deployment uuid, p_enrollment uuid, p_offer uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('becomuna/enrollment/' || p_person::text || '/' || p_deployment::text, 0));
  SELECT id INTO v_id FROM enrollments
   WHERE person_id = p_person AND deployment_id = p_deployment AND state IN ('pending','active') FOR UPDATE;
  IF v_id IS NULL THEN
    INSERT INTO enrollments(id,person_id,deployment_id,admission_offer_id,state,starts_at)
    VALUES(p_enrollment,p_person,p_deployment,p_offer,'active',now())
    ON CONFLICT DO NOTHING;
    SELECT id INTO v_id FROM enrollments
     WHERE person_id = p_person AND deployment_id = p_deployment AND state IN ('pending','active') FOR UPDATE;
    IF v_id IS NULL THEN RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation'; END IF;
  END IF;
  IF p_offer IS NOT NULL THEN
    UPDATE enrollments SET admission_offer_id = COALESCE(admission_offer_id,p_offer) WHERE id=v_id;
  END IF;
  RETURN v_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.ensure_program_enrollment(uuid,uuid,uuid,uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.enroll_class(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_enrollment uuid, p_class_enrollment uuid,
  p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (
  enrollment_id uuid, class_enrollment_id uuid, class_id uuid, person_id uuid, state text,
  credit_mode text, previous_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  op operations%ROWTYPE;
  win registration_windows%ROWTYPE;
  credit_ok boolean;
  price_amount numeric;
  live_enrollment uuid;
  prior_id uuid;
  authz class_repeat_authorizations%ROWTYPE;
  existing class_enrollments%ROWTYPE;
  offer_person uuid;
  offer_deployment uuid;
  offer_decision text;
  offer_state text;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  SELECT * INTO op FROM operations WHERE id = dep.operation_id;
  IF cls.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id,p_person,dep.operation_id,dep.id,cls.id) THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM class_enrollments WHERE id = p_class_enrollment;
  IF FOUND THEN
    IF existing.class_id <> cls.id OR existing.person_id <> p_person OR existing.credit_mode <> p_credit_mode THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY
    SELECT existing.enrollment_id, existing.id, existing.class_id, existing.person_id, existing.state, existing.credit_mode, existing.previous_id;
    RETURN;
  END IF;
  SELECT eligible.prior_enrollment_id INTO prior_id
  FROM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, cls.id, p_credit_mode, p_offer, p_repeat, p_class_enrollment, 'enroll'
  ) AS eligible;
  IF p_offer IS NOT NULL THEN
    UPDATE admission_offers SET state = 'accepted'
    WHERE id = p_offer AND state = 'pending';
  END IF;
  IF p_repeat IS NOT NULL THEN
    SELECT * INTO authz FROM class_repeat_authorizations WHERE id = p_repeat FOR UPDATE;
  END IF;
  live_enrollment := becomuna_auth.ensure_program_enrollment(p_person,dep.id,p_enrollment,p_offer);
  INSERT INTO class_enrollments (
    id, class_id, enrollment_id, person_id, state, credit_mode, starts_at, previous_id, deployment_id, operation_id
  ) VALUES (
    p_class_enrollment, cls.id, live_enrollment, p_person, 'active', p_credit_mode, now(), prior_id, dep.id, dep.operation_id
  );
  IF authz.id IS NOT NULL AND authz.consumed_by_enrollment_id IS NULL THEN
    UPDATE class_repeat_authorizations
    SET consumed_by_enrollment_id = p_class_enrollment
    WHERE id = authz.id;
  END IF;
  RETURN QUERY
  SELECT live_enrollment, p_class_enrollment, cls.id, p_person, 'active'::text, p_credit_mode, prior_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.hold_seat(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_waitlist uuid, p_reservation uuid, p_expires timestamptz,
  p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (reservation_id uuid, waitlist_id uuid, class_id uuid, person_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  win registration_windows%ROWTYPE;
  existing seat_reservations%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id,p_person,dep.operation_id,dep.id,cls.id) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM seat_reservations WHERE id = p_reservation;
  IF FOUND THEN
    IF NOT EXISTS (
      SELECT 1 FROM waitlist_entries w
      WHERE w.id = existing.waitlist_id AND w.person_id = p_person AND w.id = p_waitlist
        AND EXISTS (SELECT 1 FROM registration_windows rw WHERE rw.id=w.window_id AND rw.class_id=cls.id)
    ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.waitlist_id, cls.id, p_person, existing.state;
    RETURN;
  END IF;
  PERFORM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, cls.id, p_credit_mode, p_offer, p_repeat, NULL, 'enroll'
  );
  SELECT * INTO win FROM registration_windows
  WHERE class_id = cls.id AND state = 'open' AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
  ORDER BY opens_at DESC LIMIT 1;
  IF win.id IS NULL OR p_expires <= now() THEN
    RAISE EXCEPTION 'reservation is not claimable' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO waitlist_entries (id, window_id, person_id, state, queued_at)
  VALUES (p_waitlist, win.id, p_person, 'offered', now());
  INSERT INTO seat_reservations (id, waitlist_id, expires_at, state)
  VALUES (p_reservation, p_waitlist, p_expires, 'held');
  RETURN QUERY SELECT p_reservation, p_waitlist, cls.id, p_person, 'held'::text;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.join_waitlist(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_waitlist uuid,
  p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (waitlist_id uuid, class_id uuid, person_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  win registration_windows%ROWTYPE;
  existing waitlist_entries%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id,p_person,dep.operation_id,dep.id,cls.id) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM waitlist_entries WHERE id = p_waitlist;
  IF FOUND THEN
    IF existing.person_id <> p_person OR NOT EXISTS (SELECT 1 FROM registration_windows rw WHERE rw.id=existing.window_id AND rw.class_id=cls.id) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, cls.id, p_person, existing.state;
    RETURN;
  END IF;
  PERFORM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, cls.id, p_credit_mode, p_offer, p_repeat, NULL, 'enroll'
  );
  SELECT * INTO win FROM registration_windows
  WHERE class_id = cls.id AND state = 'open' AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
  ORDER BY opens_at DESC LIMIT 1;
  IF win.id IS NULL THEN
    RAISE EXCEPTION 'registration is closed' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO waitlist_entries (id, window_id, person_id, state, queued_at)
  VALUES (p_waitlist, win.id, p_person, 'waiting', now());
  RETURN QUERY SELECT p_waitlist, cls.id, p_person, 'waiting'::text;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.claim_reserved_seat(
  p_session uuid, p_digest text, p_reservation uuid, p_person uuid, p_enrollment uuid,
  p_class_enrollment uuid, p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (class_enrollment_id uuid, enrollment_id uuid, reservation_state text, credit_mode text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  hold seat_reservations%ROWTYPE;
  entry waitlist_entries%ROWTYPE;
  win registration_windows%ROWTYPE;
  dep deployments%ROWTYPE;
  live_enrollment uuid;
  claimed uuid;
  prior_id uuid;
  existing class_enrollments%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO hold FROM seat_reservations WHERE id = p_reservation;
  SELECT * INTO entry FROM waitlist_entries WHERE id = hold.waitlist_id;
  SELECT * INTO win FROM registration_windows WHERE id = entry.window_id;
  SELECT * INTO dep FROM deployments WHERE id = win.deployment_id;
  PERFORM id FROM classes WHERE id=win.class_id FOR UPDATE;
  SELECT * INTO hold FROM seat_reservations WHERE id=p_reservation FOR UPDATE;
  IF hold.id IS NULL OR entry.person_id <> p_person OR win.class_id IS NULL
     OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id,p_person,dep.operation_id,dep.id,win.class_id) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF hold.state='consumed' THEN
    SELECT * INTO existing FROM class_enrollments WHERE id=hold.class_enrollment_id;
    IF existing.id IS DISTINCT FROM p_class_enrollment OR existing.person_id IS DISTINCT FROM p_person
       OR existing.credit_mode IS DISTINCT FROM p_credit_mode THEN
      RAISE EXCEPTION 'reservation already consumed' USING ERRCODE='check_violation';
    END IF;
    RETURN QUERY SELECT existing.id,existing.enrollment_id,'consumed'::text,existing.credit_mode;
    RETURN;
  END IF;
  SELECT eligible.prior_enrollment_id INTO prior_id
  FROM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, win.class_id, p_credit_mode, p_offer, p_repeat, p_class_enrollment, 'enroll'
  ) eligible;
  IF p_offer IS NOT NULL THEN
    UPDATE admission_offers SET state = 'accepted' WHERE id = p_offer AND state = 'pending';
  END IF;
  live_enrollment := becomuna_auth.ensure_program_enrollment(p_person,dep.id,p_enrollment,p_offer);
  claimed := claim_class_seat(p_reservation, p_person, live_enrollment, p_class_enrollment, p_credit_mode);
  IF prior_id IS NOT NULL THEN
    UPDATE class_enrollments SET previous_id=prior_id WHERE id=claimed;
  END IF;
  IF p_repeat IS NOT NULL THEN
    UPDATE class_repeat_authorizations
    SET consumed_by_enrollment_id = claimed
    WHERE id = p_repeat AND consumed_by_enrollment_id IS NULL;
  END IF;
  RETURN QUERY SELECT claimed, live_enrollment, 'consumed'::text, p_credit_mode;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.release_seat(
  p_session uuid, p_digest text, p_reservation uuid, p_promoted uuid
) RETURNS TABLE (reservation_id uuid, state text, promoted_reservation_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  hold seat_reservations%ROWTYPE;
  entry waitlist_entries%ROWTYPE;
  win registration_windows%ROWTYPE;
  dep deployments%ROWTYPE;
  promoted uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM c.id FROM classes c JOIN registration_windows w ON w.class_id=c.id
    JOIN waitlist_entries e ON e.window_id=w.id JOIN seat_reservations r ON r.waitlist_id=e.id
    WHERE r.id=p_reservation FOR UPDATE OF c;
  SELECT * INTO hold FROM seat_reservations WHERE id = p_reservation FOR UPDATE;
  SELECT * INTO entry FROM waitlist_entries WHERE id = hold.waitlist_id FOR UPDATE;
  SELECT * INTO win FROM registration_windows WHERE id = entry.window_id;
  SELECT * INTO dep FROM deployments WHERE id = win.deployment_id;
  IF hold.id IS NULL OR (
    NOT becomuna_auth.enrollment_actor_may_represent(actor_id,entry.person_id,dep.operation_id,dep.id,win.class_id)
  ) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF hold.state = 'released' THEN
    RETURN QUERY SELECT hold.id, hold.state, NULL::uuid;
    RETURN;
  END IF;
  IF hold.state <> 'held' THEN
    RAISE EXCEPTION 'reservation is not releasable' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE seat_reservations SET state = 'released' WHERE id = hold.id;
  UPDATE waitlist_entries SET state = 'cancelled' WHERE id = entry.id AND state = 'offered';
  promoted := becomuna_auth.promote_waitlist(win.id, p_promoted);
  RETURN QUERY SELECT hold.id, 'released'::text, promoted;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.withdraw_class_enrollment(
  p_session uuid, p_digest text, p_class_enrollment uuid, p_promoted uuid
) RETURNS TABLE (class_enrollment_id uuid, state text, promoted_reservation_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  row_ce class_enrollments%ROWTYPE;
  win_id uuid;
  promoted uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM c.id FROM classes c JOIN class_enrollments ce ON ce.class_id=c.id
    WHERE ce.id=p_class_enrollment FOR UPDATE OF c;
  SELECT * INTO row_ce FROM class_enrollments WHERE id = p_class_enrollment FOR UPDATE;
  IF row_ce.id IS NULL OR (
    NOT becomuna_auth.enrollment_actor_may_represent(actor_id,row_ce.person_id,row_ce.operation_id,row_ce.deployment_id,row_ce.class_id)
  ) THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF row_ce.state = 'withdrawn' THEN
    RETURN QUERY SELECT row_ce.id, row_ce.state, NULL::uuid;
    RETURN;
  END IF;
  IF row_ce.state <> 'active' THEN
    RAISE EXCEPTION 'enrollment is not withdrawable' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE class_enrollments SET state = 'withdrawn', ends_at = now() WHERE id = row_ce.id;
  SELECT id INTO win_id FROM registration_windows
  WHERE class_id = row_ce.class_id AND state = 'open'
  ORDER BY opens_at DESC LIMIT 1;
  promoted := becomuna_auth.promote_waitlist(win_id, p_promoted);
  RETURN QUERY SELECT row_ce.id, 'withdrawn'::text, promoted;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.join_cohort(
  p_session uuid, p_digest text, p_cohort uuid, p_enrollment uuid, p_member uuid
) RETURNS TABLE (member_id uuid, cohort_id uuid, enrollment_id uuid, class_enrollment_created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cohort_row cohorts%ROWTYPE;
  enr enrollments%ROWTYPE;
  members integer;
  before_count integer;
  after_count integer;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO cohort_row FROM cohorts WHERE id = p_cohort FOR UPDATE;
  SELECT * INTO enr FROM enrollments WHERE id = p_enrollment;
  IF cohort_row.id IS NULL OR enr.id IS NULL OR enr.deployment_id <> cohort_row.deployment_id
     OR enr.state <> 'active'
     OR (actor_id <> enr.person_id AND NOT becomuna_auth.has_role_permission(
       (SELECT operation_id FROM deployments WHERE id = enr.deployment_id),
       enr.deployment_id, NULL, 'write_enrollment')) THEN
    RAISE EXCEPTION 'cohort membership not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM cohort_members WHERE id = p_member) THEN
    IF NOT EXISTS (SELECT 1 FROM cohort_members WHERE id=p_member AND cohort_id=p_cohort AND enrollment_id=p_enrollment) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT p_member, cohort_row.id, enr.id, false;
    RETURN;
  END IF;
  IF cohort_row.state <> 'active' THEN RAISE EXCEPTION 'cohort membership unavailable' USING ERRCODE='check_violation'; END IF;
  IF cohort_row.capacity IS NOT NULL THEN
    SELECT count(*) INTO members FROM cohort_members
    WHERE cohort_id = cohort_row.id AND valid_from <= now() AND (valid_to IS NULL OR valid_to > now());
    IF members >= cohort_row.capacity THEN
      RAISE EXCEPTION 'class capacity exceeded' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  SELECT count(*) INTO before_count FROM class_enrollments WHERE enrollment_id = enr.id;
  INSERT INTO cohort_members (id, cohort_id, enrollment_id, deployment_id, valid_from)
  VALUES (p_member, cohort_row.id, enr.id, cohort_row.deployment_id, now());
  SELECT count(*) INTO after_count FROM class_enrollments WHERE enrollment_id = enr.id;
  RETURN QUERY SELECT p_member, cohort_row.id, enr.id, after_count > before_count;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.adopt_curriculum(
  p_session uuid, p_digest text, p_class uuid, p_course_version uuid, p_adoption uuid, p_class_adoption uuid
) RETURNS TABLE (adoption_id uuid, class_adoption_id uuid, course_version_id uuid, class_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  version_row course_versions%ROWTYPE;
  current_version uuid;
  manifest uuid;
  operator uuid;
  actual_adoption uuid;
  existing_link class_curriculum_adoptions%ROWTYPE;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL THEN
    RAISE EXCEPTION 'catalog action not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, cls.id, 'write_catalog');
  SELECT * INTO existing_link FROM class_curriculum_adoptions WHERE id=p_class_adoption;
  IF FOUND THEN
    IF existing_link.class_id IS DISTINCT FROM cls.id OR NOT EXISTS (
      SELECT 1 FROM course_adoptions ca WHERE ca.id=existing_link.adoption_id
        AND ca.operation_id=dep.operation_id AND ca.course_version_id=p_course_version
    ) THEN RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation'; END IF;
    RETURN QUERY SELECT existing_link.adoption_id,existing_link.id,p_course_version,cls.id;
    RETURN;
  END IF;
  SELECT * INTO version_row FROM course_versions WHERE id = p_course_version FOR SHARE;
  SELECT operator_id INTO operator FROM operations WHERE id=dep.operation_id;
  SELECT id INTO manifest FROM content_manifests WHERE course_version_id=p_course_version
    ORDER BY published_at DESC,id DESC LIMIT 1;
  IF version_row.state IS DISTINCT FROM 'published' THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT decision FROM publication_review_decisions WHERE course_version_id=version_row.id
       ORDER BY decided_at DESC,id DESC LIMIT 1) IS DISTINCT FROM 'approved'
     OR manifest IS NULL OR EXISTS (
       SELECT 1 FROM content_manifest_items i
       JOIN assets a ON a.id=i.asset_id
       LEFT JOIN asset_rights_grants g ON g.id=i.rights_grant_id
       WHERE i.manifest_id=manifest AND (
         g.id IS NULL OR g.asset_id IS DISTINCT FROM i.asset_id OR g.purpose IS DISTINCT FROM i.usage_kind
         OR g.revoked_at IS NOT NULL OR g.valid_from>now() OR (g.valid_to IS NOT NULL AND g.valid_to<=now())
         OR i.digest IS DISTINCT FROM a.digest OR NOT EXISTS (
           SELECT 1 FROM asset_rights_grants applicable
           WHERE applicable.asset_id=i.asset_id AND applicable.grantee_id=operator
             AND applicable.purpose=i.usage_kind AND applicable.revoked_at IS NULL
             AND applicable.valid_from<=now() AND (applicable.valid_to IS NULL OR applicable.valid_to>now())
         )
       )
     ) OR EXISTS (
       SELECT 1 FROM course_units u JOIN lessons l ON l.unit_id=u.id
       JOIN activities a ON a.lesson_id=l.id JOIN activity_assets aa ON aa.activity_id=a.id
       WHERE u.course_version_id=version_row.id AND NOT EXISTS (
         SELECT 1 FROM content_manifest_items i WHERE i.manifest_id=manifest AND i.asset_id=aa.asset_id
       )
     ) THEN
    RAISE EXCEPTION 'content rights are not approved' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM content_withdrawals w
    JOIN content_manifests m ON m.id = w.manifest_id
    WHERE m.course_version_id = version_row.id AND w.effective_at <= now()
  ) THEN
    RAISE EXCEPTION 'curriculum is withdrawn' USING ERRCODE = 'check_violation';
  END IF;
  SELECT cv.id INTO current_version
  FROM class_curriculum_adoptions cca
  JOIN course_adoptions ca ON ca.id = cca.adoption_id
  JOIN course_versions cv ON cv.id = ca.course_version_id
  WHERE cca.class_id = cls.id AND cca.valid_to IS NULL
  LIMIT 1;
  IF current_version IS NOT NULL AND current_version <> version_row.id THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('becomuna/course-adoption/' || dep.operation_id::text || '/' || p_course_version::text,0));
  SELECT id INTO actual_adoption FROM course_adoptions
    WHERE operation_id=dep.operation_id AND course_version_id=p_course_version
      AND valid_from<=now() AND (valid_to IS NULL OR valid_to>now());
  IF actual_adoption IS NULL THEN
    INSERT INTO course_adoptions(id,operation_id,course_version_id,approved_by,valid_from)
    VALUES(p_adoption,dep.operation_id,p_course_version,actor_id,now());
    actual_adoption := p_adoption;
  END IF;
  INSERT INTO class_curriculum_adoptions (id, class_id, adoption_id, valid_from)
  VALUES (p_class_adoption, cls.id, actual_adoption, now())
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (
    SELECT 1 FROM class_curriculum_adoptions
    WHERE id = p_class_adoption AND class_id = cls.id AND adoption_id = actual_adoption
  ) THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  RETURN QUERY SELECT actual_adoption, p_class_adoption, version_row.id, cls.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.withdraw_curriculum(
  p_session uuid, p_digest text, p_course_version uuid, p_withdrawal uuid, p_reason text
) RETURNS TABLE (withdrawal_id uuid, course_version_id uuid, pinned_adoptions integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  version_row course_versions%ROWTYPE;
  course_row courses%ROWTYPE;
  op_id uuid;
  manifest_id uuid;
  pins integer;
BEGIN
  SELECT * INTO version_row FROM course_versions WHERE id = p_course_version;
  SELECT * INTO course_row FROM courses WHERE id = version_row.course_id;
  SELECT o.id INTO op_id FROM operations o
  WHERE o.operator_id = course_row.publisher_id AND o.status = 'active'
    AND (becomuna_auth.has_role_permission(o.id,NULL,NULL,'write_catalog')
      OR becomuna_auth.actor_has_organization_permission(o.operator_id,'write_catalog'))
  ORDER BY o.id LIMIT 1;
  IF version_row.id IS NULL OR op_id IS NULL OR btrim(p_reason) = '' THEN
    RAISE EXCEPTION 'curriculum is withdrawn' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, op_id, NULL, NULL, 'write_catalog');
  SELECT m.id INTO manifest_id FROM content_manifests m WHERE m.course_version_id = version_row.id ORDER BY m.published_at LIMIT 1;
  IF manifest_id IS NULL THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO content_withdrawals (id, manifest_id, actor_id, effective_at, reason)
  VALUES (p_withdrawal, manifest_id, actor_id, now(), p_reason)
  ON CONFLICT (id) DO NOTHING;
  UPDATE course_versions SET state = 'retired' WHERE id = version_row.id AND state = 'published';
  SELECT count(*) INTO pins
  FROM class_curriculum_adoptions cca
  JOIN course_adoptions ca ON ca.id = cca.adoption_id
  WHERE ca.course_version_id = version_row.id AND cca.valid_to IS NULL;
  RETURN QUERY SELECT p_withdrawal, version_row.id, pins;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.start_course_attempt(
  p_session uuid, p_digest text, p_class_enrollment uuid, p_attempt uuid
) RETURNS TABLE (attempt_id uuid, class_enrollment_id uuid, attempt_no integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  ce class_enrollments%ROWTYPE;
  class_adoption uuid;
  adoption uuid;
  next_no integer;
  existing course_attempts%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO ce FROM class_enrollments WHERE id = p_class_enrollment FOR UPDATE;
  IF ce.id IS NULL OR ce.state <> 'active' OR (
    actor_id <> ce.person_id
    AND NOT becomuna_auth.has_role_permission(ce.operation_id, ce.deployment_id, ce.class_id, 'write_enrollment')
  ) THEN
    RAISE EXCEPTION 'course attempt not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM course_attempts WHERE id = p_attempt;
  IF FOUND THEN
    IF existing.class_enrollment_id <> ce.id THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.class_enrollment_id, existing.attempt_no, existing.state;
    RETURN;
  END IF;
  SELECT cca.id, cca.adoption_id INTO class_adoption, adoption
  FROM class_curriculum_adoptions cca
  WHERE cca.class_id = ce.class_id AND cca.valid_to IS NULL
  ORDER BY cca.valid_from DESC LIMIT 1;
  IF class_adoption IS NULL THEN
    RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE course_attempts
  SET state = 'abandoned', ended_at = now()
  WHERE class_enrollment_id = ce.id AND course_adoption_id = adoption AND state = 'started';
  SELECT coalesce(max(attempt_no), 0) + 1 INTO next_no
  FROM course_attempts WHERE class_enrollment_id = ce.id AND course_adoption_id = adoption;
  INSERT INTO course_attempts (
    id, class_enrollment_id, class_id, class_curriculum_adoption_id, course_adoption_id, attempt_no, state, started_at
  ) VALUES (
    p_attempt, ce.id, ce.class_id, class_adoption, adoption, next_no, 'started', now()
  );
  RETURN QUERY SELECT p_attempt, ce.id, next_no, 'started'::text;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.transfer_class(p_session uuid,p_digest text,p_prior uuid,p_target uuid,p_new uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; prior class_enrollments%ROWTYPE; target classes%ROWTYPE; parent enrollments%ROWTYPE; operator uuid; operation_ref uuid; covered boolean := false;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM c.id FROM classes c WHERE c.id IN (p_target,(SELECT class_id FROM class_enrollments WHERE id=p_prior)) ORDER BY c.id FOR UPDATE;
 SELECT * INTO prior FROM class_enrollments WHERE id=p_prior FOR UPDATE;
 SELECT * INTO target FROM classes WHERE id=p_target;
 IF prior.id IS NULL OR target.id IS NULL OR target.deployment_id<>prior.deployment_id THEN
   RAISE EXCEPTION 'class transfer not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT operator_id INTO operator FROM operations WHERE id = prior.operation_id AND status = 'active';
 IF operator IS NOT NULL THEN
   BEGIN
     operation_ref := becomuna_auth.resolve_scope_ref(operator, 'operation', prior.operation_id);
     covered := becomuna_auth.actor_covers(operation_ref, 'write_enrollment');
   EXCEPTION WHEN insufficient_privilege THEN
     covered := false;
   END;
 END IF;
 IF NOT covered
    AND NOT becomuna_auth.has_role_permission(prior.operation_id, prior.deployment_id, target.id, 'write_enrollment')
    AND NOT becomuna_auth.effective_grant(prior.person_id, prior.operation_id, prior.deployment_id, target.id, 'write_enrollment') THEN
   RAISE EXCEPTION 'class transfer not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO parent FROM enrollments WHERE id=prior.enrollment_id FOR SHARE;
 PERFORM becomuna_auth.assert_class_enrollment_eligible(
   actor_id, prior.person_id, target.id, prior.credit_mode, parent.admission_offer_id, NULL, NULL, 'transfer'
 );
 IF EXISTS(SELECT 1 FROM class_enrollments WHERE id=p_new AND previous_id=prior.id AND class_id=target.id AND person_id=prior.person_id) THEN RETURN p_new; END IF;
 PERFORM id FROM classes WHERE id IN (prior.class_id,target.id) ORDER BY id FOR UPDATE;
 SELECT * INTO target FROM classes WHERE id=p_target;
 SELECT * INTO parent FROM enrollments WHERE id=prior.enrollment_id FOR SHARE;
 IF prior.state<>'active' OR prior.class_id=target.id OR target.state<>'active' OR
  (target.ends_at IS NOT NULL AND target.ends_at<=now()) OR parent.state<>'active' OR
  (parent.ends_at IS NOT NULL AND parent.ends_at<=now()) OR prior.starts_at>=now()
 THEN RAISE EXCEPTION 'class transfer is unavailable' USING ERRCODE='check_violation'; END IF;
 UPDATE class_enrollments SET state='transferred',ends_at=now() WHERE id=prior.id;
 INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,previous_id,deployment_id,operation_id)
 VALUES(p_new,target.id,parent.id,prior.person_id,'active',prior.credit_mode,now(),prior.id,prior.deployment_id,prior.operation_id);
 RETURN p_new;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.choose_track(
  p_session uuid,p_digest text,p_class_enrollment uuid,p_track uuid,p_track_version uuid,
  p_policy uuid,p_track_adoption uuid,p_selection uuid,p_title text
) RETURNS TABLE(selection_id uuid,class_enrollment_id uuid,policy_id uuid,learner_choice boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; ce class_enrollments%ROWTYPE; v_adoption uuid; v_policy instructional_track_policies%ROWTYPE;
  v_track uuid; v_count integer; existing learner_track_selections%ROWTYPE;
BEGIN
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT * INTO ce FROM class_enrollments WHERE id=p_class_enrollment FOR UPDATE;
  IF ce.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(v_actor,ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id) THEN
    RAISE EXCEPTION 'track selection not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM learner_track_selections WHERE id=p_selection;
  IF FOUND THEN
    IF existing.class_enrollment_id IS DISTINCT FROM ce.id OR NOT EXISTS (
      SELECT 1 FROM track_adoptions ta JOIN instructional_track_versions tv ON tv.id=ta.track_version_id
      JOIN instructional_tracks t ON t.id=tv.track_id WHERE ta.id=existing.track_adoption_id AND t.title=p_title
    ) THEN RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation'; END IF;
    RETURN QUERY SELECT existing.id,existing.class_enrollment_id,existing.policy_id,true;
    RETURN;
  END IF;
  IF ce.state <> 'active' THEN RAISE EXCEPTION 'track selection not approved' USING ERRCODE='check_violation'; END IF;
  SELECT cca.adoption_id INTO v_adoption FROM class_curriculum_adoptions cca
    WHERE cca.class_id=ce.class_id AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
    ORDER BY cca.valid_from DESC LIMIT 1;
  SELECT * INTO v_policy FROM instructional_track_policies ip
    WHERE ip.course_adoption_id=v_adoption AND ip.state='published' AND ip.withdrawn_at IS NULL
      AND ip.valid_from<=now() AND (ip.valid_to IS NULL OR ip.valid_to>now())
    ORDER BY ip.revision DESC LIMIT 1;
  IF v_policy.id IS NULL OR NOT v_policy.learner_choice_enabled THEN
    RAISE EXCEPTION 'track selection is not approved' USING ERRCODE='check_violation';
  END IF;
  SELECT count(*) INTO v_count FROM track_adoptions ta JOIN instructional_track_versions tv ON tv.id=ta.track_version_id
    JOIN instructional_tracks t ON t.id=tv.track_id
    WHERE ta.course_adoption_id=v_adoption AND tv.state='published' AND tv.approved_by IS NOT NULL
      AND t.title=p_title AND ta.valid_from<=now() AND (ta.valid_to IS NULL OR ta.valid_to>now());
  IF v_count<>1 THEN RAISE EXCEPTION 'track selection is not approved' USING ERRCODE='check_violation'; END IF;
  SELECT ta.id INTO v_track FROM track_adoptions ta JOIN instructional_track_versions tv ON tv.id=ta.track_version_id
    JOIN instructional_tracks t ON t.id=tv.track_id
    WHERE ta.course_adoption_id=v_adoption AND tv.state='published' AND tv.approved_by IS NOT NULL
      AND t.title=p_title AND ta.valid_from<=now() AND (ta.valid_to IS NULL OR ta.valid_to>now());
  IF EXISTS(SELECT 1 FROM learner_track_selections l WHERE l.class_enrollment_id=ce.id AND l.course_adoption_id=v_adoption AND l.valid_to IS NULL) THEN
    IF NOT v_policy.switching_enabled THEN RAISE EXCEPTION 'track switching is not approved' USING ERRCODE='check_violation'; END IF;
    UPDATE learner_track_selections l SET valid_to=now()
    WHERE l.class_enrollment_id=ce.id AND l.course_adoption_id=v_adoption AND l.valid_to IS NULL;
  END IF;
  INSERT INTO learner_track_selections(id,class_enrollment_id,track_adoption_id,selected_by,valid_from,policy_id,course_adoption_id)
  VALUES(p_selection,ce.id,v_track,v_actor,now(),v_policy.id,v_adoption);
  RETURN QUERY SELECT p_selection,ce.id,v_policy.id,true;
END $$;

-- forward/0008-programs-contracts.sql
-- WS-02 durable replay and catalog/learner track boundary.

-- Durable command receipts use the existing audit record, not a parallel business store.
CREATE FUNCTION becomuna_auth.assert_program_replay(p_id uuid,p_action text,p_request jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE saved audit_events%ROWTYPE;
BEGIN
  SELECT * INTO saved FROM audit_events WHERE id=p_id;
  IF saved.id IS NULL OR saved.action IS DISTINCT FROM p_action
    OR saved.object_type IS DISTINCT FROM 'program_command'
    OR saved.actor_id IS DISTINCT FROM becomuna_auth.actor()
    OR saved.details->'request' IS DISTINCT FROM p_request THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
  END IF;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.assert_program_replay(uuid,text,jsonb) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.record_program_receipt(p_id uuid,p_session uuid,p_action text,p_request jsonb,p_result jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  INSERT INTO audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(p_id,becomuna_auth.actor(),p_action,'program_command',p_id,now(),
    jsonb_build_object('request',p_request,'result',p_result),p_session);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.record_program_receipt(uuid,uuid,text,jsonb,jsonb) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.set_registration_command(
  p_session uuid,p_digest text,p_class uuid,p_window uuid,p_open boolean,p_audience text,p_command uuid
) RETURNS TABLE(window_id uuid,class_id uuid,state text,audience text,offering_status text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE cls classes%ROWTYPE; dep deployments%ROWTYPE; v_actor uuid; saved jsonb; request_data jsonb; result_row record;
BEGIN
  SELECT * INTO cls FROM classes WHERE id=p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id=cls.deployment_id;
  IF cls.id IS NULL THEN RAISE EXCEPTION 'registration not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  v_actor:=becomuna_auth.require_operation_actor(p_session,p_digest,dep.operation_id,dep.id,cls.id,'write_enrollment');
  request_data:=jsonb_build_object('classId',p_class,'windowId',p_window,'open',p_open,'audience',p_audience);
  SELECT a.details->'result' INTO saved FROM audit_events a WHERE a.id=p_command;
  IF FOUND THEN
    PERFORM becomuna_auth.assert_program_replay(p_command,'set_registration',request_data);
    RETURN QUERY SELECT (saved->>'windowId')::uuid,p_class,saved->>'state',saved->>'audience',saved->>'offeringStatus';
    RETURN;
  END IF;
  SELECT * INTO result_row FROM becomuna_auth.set_registration(p_session,p_digest,p_class,p_window,p_open,p_audience);
  PERFORM becomuna_auth.record_program_receipt(p_command,p_session,'set_registration',request_data,
    jsonb_build_object('windowId',result_row.window_id,'state',result_row.state,'audience',result_row.audience,'offeringStatus',result_row.offering_status));
  RETURN QUERY SELECT result_row.window_id,result_row.class_id,result_row.state,result_row.audience,result_row.offering_status;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.set_registration_command(uuid,text,uuid,uuid,boolean,text,uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION becomuna_auth.set_registration(uuid,text,uuid,uuid,boolean,text) FROM becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_registration_command(uuid,text,uuid,uuid,boolean,text,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.enroll_class(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_enrollment uuid, p_class_enrollment uuid,
  p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (
  enrollment_id uuid, class_enrollment_id uuid, class_id uuid, person_id uuid, state text,
  credit_mode text, previous_id uuid
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  op operations%ROWTYPE;
  win registration_windows%ROWTYPE;
  credit_ok boolean;
  price_amount numeric;
  live_enrollment uuid;
  prior_id uuid;
  authz class_repeat_authorizations%ROWTYPE;
  existing class_enrollments%ROWTYPE;
  offer_person uuid;
  offer_deployment uuid;
  offer_decision text;
  offer_state text;
  request_data jsonb;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  request_data := jsonb_build_object('person',p_person,'class',p_class,'enrollment',p_enrollment,'credit',p_credit_mode,'offer',p_offer,'repeat',p_repeat);
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  SELECT * INTO op FROM operations WHERE id = dep.operation_id;
  IF cls.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id,p_person,dep.operation_id,dep.id,cls.id) THEN
    RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM class_enrollments WHERE id = p_class_enrollment;
  IF FOUND THEN
    IF existing.class_id <> cls.id OR existing.person_id <> p_person OR existing.credit_mode <> p_credit_mode THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    PERFORM becomuna_auth.assert_program_replay(p_class_enrollment,'enroll_class',request_data);
    RETURN QUERY
    SELECT existing.enrollment_id, existing.id, existing.class_id, existing.person_id, existing.state, existing.credit_mode, existing.previous_id;
    RETURN;
  END IF;
  SELECT eligible.prior_enrollment_id INTO prior_id
  FROM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, cls.id, p_credit_mode, p_offer, p_repeat, p_class_enrollment, 'enroll'
  ) AS eligible;
  IF p_offer IS NOT NULL THEN
    UPDATE admission_offers SET state = 'accepted'
    WHERE id = p_offer AND state = 'pending';
  END IF;
  IF p_repeat IS NOT NULL THEN
    SELECT * INTO authz FROM class_repeat_authorizations WHERE id = p_repeat FOR UPDATE;
  END IF;
  live_enrollment := becomuna_auth.ensure_program_enrollment(p_person,dep.id,p_enrollment,p_offer);
  INSERT INTO class_enrollments (
    id, class_id, enrollment_id, person_id, state, credit_mode, starts_at, previous_id, deployment_id, operation_id
  ) VALUES (
    p_class_enrollment, cls.id, live_enrollment, p_person, 'active', p_credit_mode, now(), prior_id, dep.id, dep.operation_id
  );
  IF authz.id IS NOT NULL AND authz.consumed_by_enrollment_id IS NULL THEN
    UPDATE class_repeat_authorizations
    SET consumed_by_enrollment_id = p_class_enrollment
    WHERE id = authz.id;
  END IF;
  PERFORM becomuna_auth.record_program_receipt(p_class_enrollment,p_session,'enroll_class',request_data,'{}'::jsonb);
  RETURN QUERY
  SELECT live_enrollment, p_class_enrollment, cls.id, p_person, 'active'::text, p_credit_mode, prior_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.hold_seat(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_waitlist uuid, p_reservation uuid, p_expires timestamptz,
  p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (reservation_id uuid, waitlist_id uuid, class_id uuid, person_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  win registration_windows%ROWTYPE;
  existing seat_reservations%ROWTYPE;
  request_data jsonb;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  request_data := jsonb_build_object('person',p_person,'class',p_class,'waitlist',p_waitlist,'credit',p_credit_mode,'offer',p_offer,'repeat',p_repeat);
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id,p_person,dep.operation_id,dep.id,cls.id) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM seat_reservations WHERE id = p_reservation;
  IF FOUND THEN
    IF NOT EXISTS (
      SELECT 1 FROM waitlist_entries w
      WHERE w.id = existing.waitlist_id AND w.person_id = p_person AND w.id = p_waitlist
        AND EXISTS (SELECT 1 FROM registration_windows rw WHERE rw.id=w.window_id AND rw.class_id=cls.id)
    ) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    PERFORM becomuna_auth.assert_program_replay(p_reservation,'hold_seat',request_data);
    RETURN QUERY SELECT existing.id, existing.waitlist_id, cls.id, p_person, existing.state;
    RETURN;
  END IF;
  PERFORM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, cls.id, p_credit_mode, p_offer, p_repeat, NULL, 'enroll'
  );
  SELECT * INTO win FROM registration_windows
  WHERE class_id = cls.id AND state = 'open' AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
  ORDER BY opens_at DESC LIMIT 1;
  IF win.id IS NULL OR p_expires <= now() THEN
    RAISE EXCEPTION 'reservation is not claimable' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO waitlist_entries (id, window_id, person_id, state, queued_at)
  VALUES (p_waitlist, win.id, p_person, 'offered', now());
  INSERT INTO seat_reservations (id, waitlist_id, expires_at, state)
  VALUES (p_reservation, p_waitlist, p_expires, 'held');
  PERFORM becomuna_auth.record_program_receipt(p_reservation,p_session,'hold_seat',request_data,'{}'::jsonb);
  RETURN QUERY SELECT p_reservation, p_waitlist, cls.id, p_person, 'held'::text;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.join_waitlist(
  p_session uuid, p_digest text, p_person uuid, p_class uuid, p_waitlist uuid,
  p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (waitlist_id uuid, class_id uuid, person_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  win registration_windows%ROWTYPE;
  existing waitlist_entries%ROWTYPE;
  request_data jsonb;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  request_data := jsonb_build_object('person',p_person,'class',p_class,'credit',p_credit_mode,'offer',p_offer,'repeat',p_repeat);
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id,p_person,dep.operation_id,dep.id,cls.id) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM waitlist_entries WHERE id = p_waitlist;
  IF FOUND THEN
    IF existing.person_id <> p_person OR NOT EXISTS (SELECT 1 FROM registration_windows rw WHERE rw.id=existing.window_id AND rw.class_id=cls.id) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    PERFORM becomuna_auth.assert_program_replay(p_waitlist,'join_waitlist',request_data);
    RETURN QUERY SELECT existing.id, cls.id, p_person, existing.state;
    RETURN;
  END IF;
  PERFORM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, cls.id, p_credit_mode, p_offer, p_repeat, NULL, 'enroll'
  );
  SELECT * INTO win FROM registration_windows
  WHERE class_id = cls.id AND state = 'open' AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
  ORDER BY opens_at DESC LIMIT 1;
  IF win.id IS NULL THEN
    RAISE EXCEPTION 'registration is closed' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO waitlist_entries (id, window_id, person_id, state, queued_at)
  VALUES (p_waitlist, win.id, p_person, 'waiting', now());
  PERFORM becomuna_auth.record_program_receipt(p_waitlist,p_session,'join_waitlist',request_data,'{}'::jsonb);
  RETURN QUERY SELECT p_waitlist, cls.id, p_person, 'waiting'::text;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.claim_reserved_seat(
  p_session uuid, p_digest text, p_reservation uuid, p_person uuid, p_enrollment uuid,
  p_class_enrollment uuid, p_credit_mode text, p_offer uuid, p_repeat uuid
) RETURNS TABLE (class_enrollment_id uuid, enrollment_id uuid, reservation_state text, credit_mode text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  hold seat_reservations%ROWTYPE;
  entry waitlist_entries%ROWTYPE;
  win registration_windows%ROWTYPE;
  dep deployments%ROWTYPE;
  live_enrollment uuid;
  claimed uuid;
  prior_id uuid;
  existing class_enrollments%ROWTYPE;
  request_data jsonb;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  request_data := jsonb_build_object('person',p_person,'reservation',p_reservation,'enrollment',p_enrollment,'credit',p_credit_mode,'offer',p_offer,'repeat',p_repeat);
  SELECT * INTO hold FROM seat_reservations WHERE id = p_reservation;
  SELECT * INTO entry FROM waitlist_entries WHERE id = hold.waitlist_id;
  SELECT * INTO win FROM registration_windows WHERE id = entry.window_id;
  SELECT * INTO dep FROM deployments WHERE id = win.deployment_id;
  PERFORM id FROM classes WHERE id=win.class_id FOR UPDATE;
  SELECT * INTO hold FROM seat_reservations WHERE id=p_reservation FOR UPDATE;
  IF hold.id IS NULL OR entry.person_id <> p_person OR win.class_id IS NULL
     OR NOT becomuna_auth.enrollment_actor_may_represent(actor_id,p_person,dep.operation_id,dep.id,win.class_id) THEN
    RAISE EXCEPTION 'reservation not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF hold.state='consumed' THEN
    SELECT * INTO existing FROM class_enrollments WHERE id=hold.class_enrollment_id;
    IF existing.id IS DISTINCT FROM p_class_enrollment OR existing.person_id IS DISTINCT FROM p_person
       OR existing.credit_mode IS DISTINCT FROM p_credit_mode THEN
      RAISE EXCEPTION 'reservation already consumed' USING ERRCODE='check_violation';
    END IF;
    PERFORM becomuna_auth.assert_program_replay(p_class_enrollment,'claim_reserved_seat',request_data);
    RETURN QUERY SELECT existing.id,existing.enrollment_id,'consumed'::text,existing.credit_mode;
    RETURN;
  END IF;
  SELECT eligible.prior_enrollment_id INTO prior_id
  FROM becomuna_auth.assert_class_enrollment_eligible(
    actor_id, p_person, win.class_id, p_credit_mode, p_offer, p_repeat, p_class_enrollment, 'enroll'
  ) eligible;
  IF p_offer IS NOT NULL THEN
    UPDATE admission_offers SET state = 'accepted' WHERE id = p_offer AND state = 'pending';
  END IF;
  live_enrollment := becomuna_auth.ensure_program_enrollment(p_person,dep.id,p_enrollment,p_offer);
  claimed := claim_class_seat(p_reservation, p_person, live_enrollment, p_class_enrollment, p_credit_mode);
  IF prior_id IS NOT NULL THEN
    UPDATE class_enrollments SET previous_id=prior_id WHERE id=claimed;
  END IF;
  IF p_repeat IS NOT NULL THEN
    UPDATE class_repeat_authorizations
    SET consumed_by_enrollment_id = claimed
    WHERE id = p_repeat AND consumed_by_enrollment_id IS NULL;
  END IF;
  PERFORM becomuna_auth.record_program_receipt(p_class_enrollment,p_session,'claim_reserved_seat',request_data,'{}'::jsonb);
  RETURN QUERY SELECT claimed, live_enrollment, 'consumed'::text, p_credit_mode;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.transfer_class(p_session uuid,p_digest text,p_prior uuid,p_target uuid,p_new uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE actor_id uuid; prior class_enrollments%ROWTYPE; target classes%ROWTYPE; parent enrollments%ROWTYPE; operator uuid; operation_ref uuid; covered boolean := false;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM c.id FROM classes c WHERE c.id IN (p_target,(SELECT class_id FROM class_enrollments WHERE id=p_prior)) ORDER BY c.id FOR UPDATE;
 SELECT * INTO prior FROM class_enrollments WHERE id=p_prior FOR UPDATE;
 SELECT * INTO target FROM classes WHERE id=p_target;
 IF prior.id IS NULL OR target.id IS NULL OR target.deployment_id<>prior.deployment_id THEN
   RAISE EXCEPTION 'class transfer not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT operator_id INTO operator FROM operations WHERE id = prior.operation_id AND status = 'active';
 IF operator IS NOT NULL THEN
   BEGIN
     operation_ref := becomuna_auth.resolve_scope_ref(operator, 'operation', prior.operation_id);
     covered := becomuna_auth.actor_covers(operation_ref, 'write_enrollment');
   EXCEPTION WHEN insufficient_privilege THEN
     covered := false;
   END;
 END IF;
 IF NOT covered
    AND NOT becomuna_auth.has_role_permission(prior.operation_id, prior.deployment_id, target.id, 'write_enrollment')
    AND NOT becomuna_auth.effective_grant(prior.person_id, prior.operation_id, prior.deployment_id, target.id, 'write_enrollment') THEN
   RAISE EXCEPTION 'class transfer not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF EXISTS(SELECT 1 FROM class_enrollments WHERE id=p_new AND previous_id=prior.id AND class_id=target.id AND person_id=prior.person_id) THEN RETURN p_new; END IF;
 SELECT * INTO parent FROM enrollments WHERE id=prior.enrollment_id FOR SHARE;
 PERFORM becomuna_auth.assert_class_enrollment_eligible(
   actor_id, prior.person_id, target.id, prior.credit_mode, parent.admission_offer_id, NULL, NULL, 'transfer'
 );

 PERFORM id FROM classes WHERE id IN (prior.class_id,target.id) ORDER BY id FOR UPDATE;
 SELECT * INTO target FROM classes WHERE id=p_target;
 SELECT * INTO parent FROM enrollments WHERE id=prior.enrollment_id FOR SHARE;
 IF prior.state<>'active' OR prior.class_id=target.id OR target.state<>'active' OR
  (target.ends_at IS NOT NULL AND target.ends_at<=now()) OR parent.state<>'active' OR
  (parent.ends_at IS NOT NULL AND parent.ends_at<=now()) OR prior.starts_at>=now()
 THEN RAISE EXCEPTION 'class transfer is unavailable' USING ERRCODE='check_violation'; END IF;
 UPDATE class_enrollments SET state='transferred',ends_at=now() WHERE id=prior.id;
 INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,previous_id,deployment_id,operation_id)
 VALUES(p_new,target.id,parent.id,prior.person_id,'active',prior.credit_mode,now(),prior.id,prior.deployment_id,prior.operation_id);
 RETURN p_new;
END $$;

CREATE FUNCTION becomuna_auth.publish_instructional_track(
  p_session uuid,p_digest text,p_class uuid,p_track uuid,p_track_version uuid,
  p_policy uuid,p_track_adoption uuid,p_title text,p_choice boolean,p_switching boolean
) RETURNS TABLE(track_id uuid,track_version_id uuid,track_adoption_id uuid,policy_id uuid,title text,learner_choice_enabled boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; cls classes%ROWTYPE; dep deployments%ROWTYPE; ca course_adoptions%ROWTYPE;
  cv course_versions%ROWTYPE; v_policy instructional_track_policies%ROWTYPE; v_operator uuid;
  existing track_adoptions%ROWTYPE;
BEGIN
  SELECT * INTO cls FROM classes WHERE id=p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id=cls.deployment_id;
  IF cls.id IS NULL THEN RAISE EXCEPTION 'track publication not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  v_actor:=becomuna_auth.require_operation_actor(p_session,p_digest,dep.operation_id,dep.id,cls.id,'write_catalog');
  SELECT a.* INTO ca FROM course_adoptions a JOIN class_curriculum_adoptions c ON c.adoption_id=a.id
    WHERE c.class_id=cls.id AND c.valid_from<=now() AND (c.valid_to IS NULL OR c.valid_to>now())
      AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now()) FOR UPDATE OF a;
  SELECT * INTO cv FROM course_versions WHERE id=ca.course_version_id;
  SELECT operator_id INTO v_operator FROM operations WHERE id=dep.operation_id;
  IF ca.id IS NULL OR btrim(p_title)='' THEN RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE='check_violation'; END IF;
  SELECT ip.* INTO v_policy FROM instructional_track_policies ip
    WHERE ip.course_adoption_id=ca.id AND ip.state='published' AND ip.withdrawn_at IS NULL
      AND ip.valid_from<=now() AND (ip.valid_to IS NULL OR ip.valid_to>now()) ORDER BY ip.revision DESC LIMIT 1;
  SELECT ta.* INTO existing FROM track_adoptions ta WHERE ta.id=p_track_adoption;
  IF FOUND THEN
    IF existing.course_adoption_id IS DISTINCT FROM ca.id OR existing.track_version_id IS DISTINCT FROM p_track_version
      OR NOT EXISTS (SELECT 1 FROM instructional_tracks t JOIN instructional_track_versions v ON v.track_id=t.id
        WHERE t.id=p_track AND v.id=p_track_version AND t.title=p_title AND v.course_version_id=cv.id)
      OR v_policy.id IS NULL OR v_policy.learner_choice_enabled IS DISTINCT FROM p_choice
      OR v_policy.switching_enabled IS DISTINCT FROM p_switching THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT p_track,p_track_version,p_track_adoption,v_policy.id,p_title,p_choice;
    RETURN;
  END IF;
  IF cv.state IS DISTINCT FROM 'published' THEN RAISE EXCEPTION 'mismatched curriculum' USING ERRCODE='check_violation'; END IF;
  IF v_policy.id IS NULL THEN
    INSERT INTO instructional_track_policies(id,course_adoption_id,revision,authoring_enabled,learner_choice_enabled,
      switching_enabled,practice_enabled,delivery_enabled,selection_rules,state,approved_by,published_at,valid_from)
    VALUES(p_policy,ca.id,1,true,p_choice,p_switching,true,true,'{}','published',v_actor,now(),now())
    RETURNING * INTO v_policy;
  ELSIF NOT v_policy.authoring_enabled OR v_policy.learner_choice_enabled IS DISTINCT FROM p_choice
    OR v_policy.switching_enabled IS DISTINCT FROM p_switching THEN
    RAISE EXCEPTION 'track policy is not approved' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO instructional_tracks(id,course_id,presenter_id,producer_id,title)
  VALUES(p_track,cv.course_id,v_actor,v_operator,p_title);
  INSERT INTO instructional_track_versions(id,track_id,course_version_id,revision,state,approved_by,published_at)
  VALUES(p_track_version,p_track,cv.id,1,'published',v_actor,now());
  INSERT INTO track_adoptions(id,track_version_id,course_adoption_id,approved_by,valid_from)
  VALUES(p_track_adoption,p_track_version,ca.id,v_actor,now());
  RETURN QUERY SELECT p_track,p_track_version,p_track_adoption,v_policy.id,p_title,p_choice;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.publish_instructional_track(uuid,text,uuid,uuid,uuid,uuid,uuid,text,boolean,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_instructional_track(uuid,text,uuid,uuid,uuid,uuid,uuid,text,boolean,boolean) TO becomuna_app;

CREATE FUNCTION becomuna_auth.select_instructional_track(
  p_session uuid,p_digest text,p_class_enrollment uuid,p_track_adoption uuid,p_selection uuid
) RETURNS TABLE(selection_id uuid,class_enrollment_id uuid,policy_id uuid,learner_choice boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; ce class_enrollments%ROWTYPE; v_adoption uuid; v_policy instructional_track_policies%ROWTYPE;
  existing learner_track_selections%ROWTYPE;
BEGIN
  v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT * INTO ce FROM class_enrollments WHERE id=p_class_enrollment FOR UPDATE;
  IF ce.id IS NULL OR NOT becomuna_auth.enrollment_actor_may_represent(v_actor,ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id) THEN
    RAISE EXCEPTION 'track selection not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM learner_track_selections WHERE id=p_selection;
  IF FOUND THEN
    IF existing.class_enrollment_id IS DISTINCT FROM ce.id OR existing.track_adoption_id IS DISTINCT FROM p_track_adoption THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id,existing.class_enrollment_id,existing.policy_id,true;
    RETURN;
  END IF;
  IF ce.state<>'active' THEN RAISE EXCEPTION 'track selection not approved' USING ERRCODE='check_violation'; END IF;
  SELECT cca.adoption_id INTO v_adoption FROM class_curriculum_adoptions cca
    WHERE cca.class_id=ce.class_id AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
    ORDER BY cca.valid_from DESC LIMIT 1;
  SELECT ip.* INTO v_policy FROM instructional_track_policies ip
    WHERE ip.course_adoption_id=v_adoption AND ip.state='published' AND ip.withdrawn_at IS NULL
      AND ip.valid_from<=now() AND (ip.valid_to IS NULL OR ip.valid_to>now()) ORDER BY ip.revision DESC LIMIT 1;
  IF v_policy.id IS NULL OR NOT v_policy.learner_choice_enabled OR NOT EXISTS (
    SELECT 1 FROM track_adoptions ta JOIN instructional_track_versions tv ON tv.id=ta.track_version_id
    JOIN course_adoptions ca ON ca.id=ta.course_adoption_id
    WHERE ta.id=p_track_adoption AND ta.course_adoption_id=v_adoption AND tv.course_version_id=ca.course_version_id
      AND tv.state='published' AND tv.approved_by IS NOT NULL AND ta.valid_from<=now()
      AND (ta.valid_to IS NULL OR ta.valid_to>now())
  ) THEN RAISE EXCEPTION 'track selection is not approved' USING ERRCODE='check_violation'; END IF;
  IF EXISTS(SELECT 1 FROM learner_track_selections l WHERE l.class_enrollment_id=ce.id AND l.course_adoption_id=v_adoption AND l.valid_to IS NULL) THEN
    IF NOT v_policy.switching_enabled THEN RAISE EXCEPTION 'track switching is not approved' USING ERRCODE='check_violation'; END IF;
    UPDATE learner_track_selections l SET valid_to=now()
    WHERE l.class_enrollment_id=ce.id AND l.course_adoption_id=v_adoption AND l.valid_to IS NULL;
  END IF;
  INSERT INTO learner_track_selections(id,class_enrollment_id,track_adoption_id,selected_by,valid_from,policy_id,course_adoption_id)
  VALUES(p_selection,ce.id,p_track_adoption,v_actor,now(),v_policy.id,v_adoption);
  RETURN QUERY SELECT p_selection,ce.id,v_policy.id,true;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.select_instructional_track(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION becomuna_auth.choose_track(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid,text) FROM becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.select_instructional_track(uuid,text,uuid,uuid,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.list_class_instructional_tracks(p_class uuid)
RETURNS TABLE(track_adoption_id uuid,track_version_id uuid,title text,learner_choice_enabled boolean,switching_enabled boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT ta.id,tv.id,t.title,ip.learner_choice_enabled,ip.switching_enabled
 FROM classes c JOIN deployments d ON d.id=c.deployment_id
 JOIN class_curriculum_adoptions cca ON cca.class_id=c.id
 JOIN course_adoptions ca ON ca.id=cca.adoption_id
 JOIN track_adoptions ta ON ta.course_adoption_id=ca.id
 JOIN instructional_track_versions tv ON tv.id=ta.track_version_id AND tv.course_version_id=ca.course_version_id
 JOIN instructional_tracks t ON t.id=tv.track_id
 JOIN instructional_track_policies ip ON ip.course_adoption_id=ca.id
 WHERE c.id=p_class AND cca.valid_from<=now() AND (cca.valid_to IS NULL OR cca.valid_to>now())
   AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
   AND ta.valid_from<=now() AND (ta.valid_to IS NULL OR ta.valid_to>now())
   AND tv.state='published' AND ip.state='published' AND ip.withdrawn_at IS NULL
   AND ip.valid_from<=now() AND (ip.valid_to IS NULL OR ip.valid_to>now())
   AND (becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_catalog')
     OR EXISTS (SELECT 1 FROM class_enrollments ce WHERE ce.class_id=c.id AND ce.state='active'
       AND becomuna_auth.enrollment_actor_may_represent(becomuna_auth.actor(),ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id)))
 ORDER BY t.title,ta.id;
$$;
REVOKE ALL ON FUNCTION becomuna_auth.list_class_instructional_tracks(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_class_instructional_tracks(uuid) TO becomuna_app;

-- forward/0009-programs-permissions.sql
-- Keep internal enrollment checks private to their owning security-definer commands.
REVOKE ALL ON FUNCTION becomuna_auth.assert_class_enrollment_eligible(uuid,uuid,uuid,text,uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.enrollment_actor_may_represent(uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;

-- forward/0010-instruction-delivery.sql
-- WS-03 restricted instruction delivery commands and projections.
-- Reuses the canonical Class, calendar, supervision, presence and device model.

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_assign_class_staff(
 p_session uuid,p_digest text,p_class uuid,p_person uuid,p_assignment uuid,
 p_role text,p_from timestamptz,p_to timestamptz,p_organization uuid,p_operation uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c classes%ROWTYPE; d deployments%ROWTYPE; prior class_staff_assignments%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO c FROM classes WHERE id=p_class FOR UPDATE;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF c.id IS NULL OR d.operation_id IS DISTINCT FROM p_operation OR NOT EXISTS(
  SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.operator_id=p_organization
 ) THEN RAISE EXCEPTION 'class not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
 IF c.state NOT IN ('planned','active') OR p_from IS NULL OR
   (p_to IS NOT NULL AND p_to<=p_from) OR p_role NOT IN
   ('teacher','instructor','facilitator','tutor','assistant','grader') THEN
   RAISE EXCEPTION 'staff assignment unavailable' USING ERRCODE='check_violation';
 END IF;
 IF NOT EXISTS(
  SELECT 1 FROM staff_assignments a
  WHERE a.operation_id=d.operation_id AND a.person_id=p_person
   AND a.valid_from<=p_from AND (a.valid_to IS NULL OR (p_to IS NOT NULL AND a.valid_to>=p_to))
 ) THEN RAISE EXCEPTION 'staff placement not valid for assignment' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO prior FROM class_staff_assignments WHERE id=p_assignment;
 IF prior.id IS NOT NULL THEN
  IF prior.class_id=c.id AND prior.person_id=p_person AND prior.role=p_role
    AND prior.valid_from=p_from AND prior.valid_to IS NOT DISTINCT FROM p_to THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'assignment replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from,valid_to)
 VALUES(p_assignment,c.id,p_person,p_role,p_from,p_to);
 RETURN p_assignment;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_schedule_occurrence(
 p_session uuid,p_digest text,p_class uuid,p_occurrence uuid,p_event uuid,p_calendar uuid,
 p_title text,p_start timestamptz,p_end timestamptz,p_organization uuid,p_operation uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c classes%ROWTYPE; d deployments%ROWTYPE; cal calendars%ROWTYPE;
 prior class_sessions%ROWTYPE; ev calendar_events%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO c FROM classes WHERE id=p_class FOR UPDATE;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF c.id IS NULL OR d.operation_id IS DISTINCT FROM p_operation OR NOT EXISTS(
  SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.operator_id=p_organization
 ) THEN RAISE EXCEPTION 'class not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
 SELECT * INTO cal FROM calendars WHERE id=p_calendar AND operation_id=d.operation_id;
 IF cal.id IS NULL THEN RAISE EXCEPTION 'calendar not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF c.state NOT IN ('planned','active') OR c.delivery_mode='self_paced'
   OR d.state NOT IN ('planned','active') OR p_start IS NULL OR p_end IS NULL OR p_end<=p_start
   OR p_title IS NULL OR btrim(p_title)='' OR p_start<c.starts_at OR p_end>c.ends_at
   OR p_start<d.starts_at OR p_end>d.ends_at THEN
   RAISE EXCEPTION 'occurrence unavailable' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO prior FROM class_sessions WHERE id=p_occurrence;
 IF prior.id IS NOT NULL THEN
  SELECT * INTO ev FROM calendar_events WHERE id=prior.event_id;
  IF prior.class_id=c.id AND prior.event_id=p_event AND ev.calendar_id=cal.id
    AND ev.title=p_title AND ev.starts_at=p_start AND ev.ends_at=p_end THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'occurrence replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(
  SELECT 1 FROM class_sessions cs JOIN calendar_events e ON e.id=cs.event_id
  WHERE cs.class_id=c.id AND cs.state IN ('scheduled','in_progress')
   AND e.state='scheduled' AND e.starts_at<p_end AND e.ends_at>p_start
 ) THEN RAISE EXCEPTION 'class occurrence overlaps' USING ERRCODE='unique_violation'; END IF;
 IF NOT EXISTS(
  SELECT 1 FROM class_staff_assignments a WHERE a.class_id=c.id
   AND a.role IN ('teacher','instructor','facilitator')
   AND a.valid_from<=p_start AND (a.valid_to IS NULL OR a.valid_to>=p_end)
 ) THEN RAISE EXCEPTION 'session staffing unavailable' USING ERRCODE='check_violation'; END IF;
 INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
 VALUES(p_event,cal.id,p_title,'instruction',p_start,p_end,'scheduled');
 INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state)
 VALUES(p_occurrence,c.id,c.delivery_mode,p_event,'scheduled');
 INSERT INTO session_staff(id,session_id,person_id,role)
 SELECT gen_random_uuid(),p_occurrence,a.person_id,a.role
 FROM class_staff_assignments a
 WHERE a.class_id=c.id AND a.role IN ('teacher','instructor','facilitator','assistant')
  AND a.valid_from<=p_start AND (a.valid_to IS NULL OR a.valid_to>=p_end)
 ON CONFLICT (session_id,person_id,role) DO NOTHING;
 RETURN p_occurrence;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_reserve_room(
 p_session uuid,p_digest text,p_occurrence uuid,p_space uuid,p_reservation uuid,
 p_organization uuid,p_operation uuid,p_site uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE s class_sessions%ROWTYPE; c classes%ROWTYPE; d deployments%ROWTYPE;
 e calendar_events%ROWTYPE; sp spaces%ROWTYPE; prior resource_reservations%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO s FROM class_sessions WHERE id=p_occurrence FOR UPDATE;
 SELECT * INTO c FROM classes WHERE id=s.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF s.id IS NULL OR d.operation_id IS DISTINCT FROM p_operation OR NOT EXISTS(
  SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.operator_id=p_organization
 ) THEN RAISE EXCEPTION 'resource not found' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
 SELECT * INTO e FROM calendar_events WHERE id=s.event_id FOR UPDATE;
 SELECT * INTO sp FROM spaces WHERE id=p_space FOR UPDATE;
 IF sp.id IS NULL OR sp.site_id IS DISTINCT FROM p_site OR NOT EXISTS(
  SELECT 1 FROM operation_sites os WHERE os.operation_id=d.operation_id AND os.site_id=sp.site_id
   AND os.valid_from<=e.starts_at AND (os.valid_to IS NULL OR os.valid_to>=e.ends_at)
 ) THEN RAISE EXCEPTION 'room not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF s.state<>'scheduled' OR e.state<>'scheduled' OR e.ends_at<=e.starts_at
  OR s.delivery_mode NOT IN ('onsite','blended','facilitated') OR sp.status<>'active' THEN
  RAISE EXCEPTION 'room reservation unavailable' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO prior FROM resource_reservations WHERE id=p_reservation;
 IF prior.id IS NOT NULL THEN
  IF prior.event_id=e.id AND prior.space_id=sp.id AND prior.starts_at=e.starts_at
    AND prior.ends_at=e.ends_at AND prior.state='confirmed' THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'reservation replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(
  SELECT 1 FROM resource_reservations rr WHERE rr.space_id=sp.id
   AND rr.state IN ('held','confirmed') AND rr.starts_at<e.ends_at AND rr.ends_at>e.starts_at
 ) THEN RAISE EXCEPTION 'room already reserved' USING ERRCODE='unique_violation'; END IF;
 IF sp.capacity IS NOT NULL AND (
  SELECT count(*) FROM class_enrollments ce
  WHERE ce.class_id=c.id AND ce.state='active'
   AND ce.starts_at<e.ends_at AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)
 )>sp.capacity THEN
  RAISE EXCEPTION 'room capacity conflict' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state)
 VALUES(p_reservation,e.id,sp.id,e.starts_at,e.ends_at,'confirmed');
 RETURN p_reservation;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_change_occurrence(
 p_session uuid,p_digest text,p_occurrence uuid,p_organization uuid,p_operation uuid,
 p_expected_start timestamptz,p_expected_end timestamptz,
 p_start timestamptz,p_end timestamptz,p_cancel boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c classes%ROWTYPE; d deployments%ROWTYPE; s class_sessions%ROWTYPE;
 e calendar_events%ROWTYPE; class_key uuid;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT class_id INTO class_key FROM class_sessions WHERE id=p_occurrence;
 SELECT * INTO c FROM classes WHERE id=class_key FOR UPDATE;
 SELECT * INTO s FROM class_sessions WHERE id=p_occurrence AND class_id=c.id FOR UPDATE;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF s.id IS NULL OR d.operation_id IS DISTINCT FROM p_operation OR NOT EXISTS(
  SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.operator_id=p_organization
 ) THEN RAISE EXCEPTION 'occurrence not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
 SELECT * INTO e FROM calendar_events WHERE id=s.event_id FOR UPDATE;
 IF p_cancel AND s.state='cancelled' AND e.state='cancelled' THEN RETURN s.id; END IF;
 IF NOT p_cancel AND s.state='scheduled' AND e.state='scheduled'
   AND e.starts_at=p_start AND e.ends_at=p_end THEN RETURN s.id; END IF;
 IF s.state<>'scheduled' OR e.state<>'scheduled' OR s.actual_start IS NOT NULL
  OR EXISTS(SELECT 1 FROM session_delivery_runs dr WHERE dr.session_id=s.id)
  OR EXISTS(SELECT 1 FROM supervision_blocks b WHERE b.event_id=e.id)
  OR e.template_period_id IS NOT NULL THEN
  RAISE EXCEPTION 'occurrence cannot be changed' USING ERRCODE='check_violation';
 END IF;
 IF e.starts_at IS DISTINCT FROM p_expected_start OR e.ends_at IS DISTINCT FROM p_expected_end THEN
  RAISE EXCEPTION 'schedule changed' USING ERRCODE='serialization_failure';
 END IF;
 PERFORM sp.id FROM spaces sp WHERE EXISTS(
  SELECT 1 FROM resource_reservations rr WHERE rr.event_id=e.id AND rr.space_id=sp.id
   AND rr.state IN ('held','confirmed')
 ) ORDER BY sp.id FOR UPDATE;
 IF p_cancel THEN
  UPDATE resource_reservations SET state='cancelled' WHERE event_id=e.id AND state IN ('held','confirmed');
  UPDATE calendar_events SET state='cancelled' WHERE id=e.id;
  UPDATE class_sessions SET state='cancelled' WHERE id=s.id;
  DELETE FROM session_staff WHERE session_id=s.id;
  DELETE FROM session_participants WHERE session_id=s.id;
  RETURN s.id;
 END IF;
 IF p_start IS NULL OR p_end IS NULL OR p_start>=p_end OR p_start<now()
  OR p_start<c.starts_at OR p_end>c.ends_at OR p_start<d.starts_at OR p_end>d.ends_at THEN
  RAISE EXCEPTION 'invalid occurrence interval' USING ERRCODE='check_violation';
 END IF;
 IF EXISTS(
  SELECT 1 FROM class_sessions cs JOIN calendar_events ce ON ce.id=cs.event_id
  WHERE cs.class_id=c.id AND cs.id<>s.id AND cs.state IN ('scheduled','in_progress')
   AND ce.state='scheduled' AND ce.starts_at<p_end AND ce.ends_at>p_start
 ) THEN RAISE EXCEPTION 'class schedule conflict' USING ERRCODE='unique_violation'; END IF;
 IF EXISTS(
  SELECT 1 FROM resource_reservations own JOIN resource_reservations other
   ON other.space_id=own.space_id AND other.event_id<>e.id
  WHERE own.event_id=e.id AND own.state IN ('held','confirmed')
   AND other.state IN ('held','confirmed') AND other.starts_at<p_end AND other.ends_at>p_start
 ) THEN RAISE EXCEPTION 'room schedule conflict' USING ERRCODE='unique_violation'; END IF;
 IF EXISTS(
  SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id AND NOT EXISTS(
   SELECT 1 FROM class_staff_assignments a WHERE a.class_id=c.id
    AND a.person_id=ss.person_id AND a.role=ss.role
    AND a.valid_from<=p_start AND (a.valid_to IS NULL OR a.valid_to>=p_end)
  )
 ) THEN RAISE EXCEPTION 'staff assignment unavailable for new interval' USING ERRCODE='check_violation'; END IF;
 UPDATE resource_reservations SET starts_at=p_start,ends_at=p_end
 WHERE event_id=e.id AND state IN ('held','confirmed');
 UPDATE calendar_events SET starts_at=p_start,ends_at=p_end WHERE id=e.id;
 RETURN s.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_delivery_scope(p_occurrence uuid,p_run uuid)
RETURNS TABLE(class_id uuid,organization_id uuid,operation_id uuid,site_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT c.id,o.operator_id,o.id,location.site_id
 FROM class_sessions s JOIN classes c ON c.id=s.class_id
 JOIN deployments d ON d.id=c.deployment_id JOIN operations o ON o.id=d.operation_id
 LEFT JOIN LATERAL (
  SELECT CASE WHEN count(DISTINCT sp.site_id)=1 THEN min(sp.site_id::text)::uuid END AS site_id
  FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
  WHERE rr.event_id=s.event_id AND rr.state IN ('confirmed','released')
 ) location ON true
 WHERE s.id=p_occurrence AND (p_run IS NULL OR EXISTS(
  SELECT 1 FROM session_delivery_runs r WHERE r.id=p_run AND r.session_id=s.id
 )) AND EXISTS(
  SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id
   AND ss.person_id=becomuna_auth.actor()
   AND ss.role IN ('teacher','instructor','facilitator')
 ) AND becomuna_auth.has_role_permission(o.id,d.id,c.id,'manage_delivery')
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_supervision_scope(p_block uuid)
RETURNS TABLE(organization_id uuid,operation_id uuid,site_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT o.operator_id,b.operation_id,sp.site_id
 FROM supervision_blocks b JOIN operations o ON o.id=b.operation_id
 JOIN spaces sp ON sp.id=b.space_id
 WHERE b.id=p_block AND EXISTS(
  SELECT 1 FROM supervision_staff ss WHERE ss.block_id=b.id
   AND ss.person_id=becomuna_auth.actor() AND ss.released_at IS NULL
 ) AND EXISTS(
  SELECT 1 FROM operation_sites os WHERE os.operation_id=b.operation_id
   AND os.site_id=sp.site_id AND os.valid_from<=now()
   AND (os.valid_to IS NULL OR os.valid_to>now())
 )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_create_supervision_block(
 p_session uuid,p_digest text,p_block uuid,p_event uuid,p_space uuid,
 p_organization uuid,p_operation uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; ev calendar_events%ROWTYPE; sp spaces%ROWTYPE; prior supervision_blocks%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO ev FROM calendar_events WHERE id=p_event FOR UPDATE;
 SELECT * INTO sp FROM spaces WHERE id=p_space FOR UPDATE;
 IF ev.id IS NULL OR sp.id IS NULL OR ev.state<>'scheduled'
  OR NOT EXISTS(
   SELECT 1 FROM operations o JOIN operation_sites os ON os.operation_id=o.id
   WHERE o.id=p_operation AND o.operator_id=p_organization AND os.site_id=sp.site_id
    AND os.valid_from<=ev.starts_at AND (os.valid_to IS NULL OR os.valid_to>=ev.ends_at)
  ) THEN RAISE EXCEPTION 'supervision block not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,p_operation,NULL,NULL,'manage_supervision');
 IF NOT EXISTS(
  SELECT 1 FROM resource_reservations rr WHERE rr.event_id=ev.id AND rr.space_id=sp.id
   AND rr.state='confirmed' AND rr.starts_at=ev.starts_at AND rr.ends_at=ev.ends_at
 ) THEN RAISE EXCEPTION 'supervision requires a confirmed room' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO prior FROM supervision_blocks WHERE id=p_block;
 IF prior.id IS NOT NULL THEN
  IF prior.operation_id=p_operation AND prior.event_id=ev.id AND prior.space_id=sp.id THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'supervision block replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO supervision_blocks(id,operation_id,event_id,space_id)
 VALUES(p_block,p_operation,ev.id,sp.id);
 RETURN p_block;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_assign_supervision_staff(
 p_session uuid,p_digest text,p_block uuid,p_assignment uuid,p_staff uuid,
 p_supervision_staff uuid,p_role text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; b supervision_blocks%ROWTYPE; ev calendar_events%ROWTYPE;
 sa staff_assignments%ROWTYPE; prior supervision_staff%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO b FROM supervision_blocks WHERE id=p_block FOR UPDATE;
 SELECT * INTO ev FROM calendar_events WHERE id=b.event_id;
 SELECT * INTO sa FROM staff_assignments
 WHERE id=p_assignment AND person_id=p_staff AND operation_id=b.operation_id;
 IF b.id IS NULL OR sa.id IS NULL OR p_role NOT IN ('primary','backup','additional')
  OR NOT becomuna_auth.has_role_permission(b.operation_id,NULL,NULL,'manage_supervision')
  OR sa.valid_from>ev.starts_at OR (sa.valid_to IS NOT NULL AND sa.valid_to<ev.ends_at)
  OR NOT EXISTS(
   SELECT 1 FROM staffing_eligibility_decisions ed
   WHERE ed.staff_assignment_id=sa.id AND ed.is_current AND ed.decision='eligible'
    AND ed.evaluated_at<=ev.starts_at AND (ed.valid_to IS NULL OR ed.valid_to>=ev.ends_at)
  ) THEN RAISE EXCEPTION 'supervision staff not eligible' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO prior FROM supervision_staff WHERE id=p_supervision_staff;
 IF prior.id IS NOT NULL THEN
  IF prior.block_id=b.id AND prior.person_id=p_staff AND prior.role=p_role
    AND prior.staff_assignment_id=p_assignment THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'supervision assignment replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO supervision_staff(
  id,block_id,person_id,role,staff_assignment_id,operation_id,assigned_by,assigned_at
 ) VALUES(p_supervision_staff,b.id,p_staff,p_role,p_assignment,b.operation_id,actor_id,clock_timestamp());
 RETURN p_supervision_staff;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_record_supervision_duty(
 p_session uuid,p_digest text,p_supervision_staff uuid,p_event uuid,p_request uuid,p_action text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; ss supervision_staff%ROWTYPE; b supervision_blocks%ROWTYPE;
 ev calendar_events%ROWTYPE; last_kind text; decision_id uuid; at_time timestamptz;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO ss FROM supervision_staff WHERE id=p_supervision_staff FOR UPDATE;
 SELECT * INTO b FROM supervision_blocks WHERE id=ss.block_id FOR UPDATE;
 SELECT * INTO ev FROM calendar_events WHERE id=b.event_id;
 IF ss.id IS NULL OR ss.person_id<>actor_id OR ss.released_at IS NOT NULL
  OR p_action NOT IN ('check_in','check_out') THEN
  RAISE EXCEPTION 'supervision duty not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF EXISTS(
  SELECT 1 FROM supervision_duty_events de WHERE de.id=p_event
   AND de.supervision_staff_id=ss.id AND de.request_key=p_request AND de.kind=p_action
 ) THEN RETURN p_event; END IF;
 SELECT de.kind INTO last_kind FROM supervision_duty_events de
 WHERE de.supervision_staff_id=ss.id ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1;
 IF ev.state<>'scheduled' OR clock_timestamp()<ev.starts_at OR clock_timestamp()>=ev.ends_at
  OR (p_action='check_in' AND last_kind='check_in')
  OR (p_action='check_out' AND last_kind IS DISTINCT FROM 'check_in') THEN
  RAISE EXCEPTION 'supervision duty transition unavailable' USING ERRCODE='check_violation';
 END IF;
 IF p_action='check_in' THEN
  SELECT ed.id INTO decision_id FROM staffing_eligibility_decisions ed
  WHERE ed.staff_assignment_id=ss.staff_assignment_id AND ed.is_current AND ed.decision='eligible'
   AND ed.evaluated_at<=clock_timestamp() AND (ed.valid_to IS NULL OR ed.valid_to>clock_timestamp())
  ORDER BY ed.evaluated_at DESC,ed.id DESC LIMIT 1;
  IF decision_id IS NULL THEN RAISE EXCEPTION 'staff eligibility unavailable' USING ERRCODE='check_violation'; END IF;
 ELSIF ss.role='primary' AND EXISTS(
  SELECT 1 FROM physical_presence pp WHERE pp.block_id=b.id AND pp.departed_at IS NULL
 ) THEN RAISE EXCEPTION 'primary cannot leave learners unattended' USING ERRCODE='check_violation'; END IF;
 at_time:=clock_timestamp();
 INSERT INTO supervision_duty_events(
  id,block_id,person_id,kind,occurred_at,recorded_by,
  supervision_staff_id,staff_assignment_id,request_key
 ) VALUES(p_event,b.id,actor_id,p_action,at_time,actor_id,ss.id,ss.staff_assignment_id,p_request);
 IF p_action='check_in' THEN
  INSERT INTO supervision_duty_eligibility_pins(
   id,duty_event_id,decision_id,staff_assignment_id,decision
  ) VALUES(gen_random_uuid(),p_event,decision_id,ss.staff_assignment_id,'eligible');
 ELSE
  UPDATE supervision_staff SET released_at=at_time WHERE id=ss.id;
 END IF;
 RETURN p_event;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_release_activity(
 p_session uuid,p_digest text,p_run uuid,p_release uuid,p_session_activity uuid,
 p_event uuid,p_request uuid,p_prompt jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; r session_delivery_runs%ROWTYPE; s class_sessions%ROWTYPE;
 prior session_activity_releases%ROWTYPE; next_seq bigint; at_time timestamptz;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run FOR UPDATE;
 SELECT * INTO s FROM class_sessions WHERE id=r.session_id;
 PERFORM becomuna_auth.require_session_staff(r.session_id,actor_id);
 IF r.id IS NULL OR r.state<>'running' OR s.state<>'in_progress'
  OR (p_session_activity IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM session_activities sa WHERE sa.id=p_session_activity AND sa.session_id=s.id
  )) THEN RAISE EXCEPTION 'activity release unavailable' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO prior FROM session_activity_releases WHERE id=p_release;
 IF prior.id IS NOT NULL THEN
  IF prior.run_id=r.id AND prior.session_activity_id IS NOT DISTINCT FROM p_session_activity
    AND prior.prompt=p_prompt AND prior.released_by=actor_id THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'activity release replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 at_time:=clock_timestamp();
 SELECT COALESCE(max(sequence),0)+1 INTO next_seq FROM session_control_events WHERE run_id=r.id;
 INSERT INTO session_activity_releases(id,run_id,session_activity_id,released_by,prompt,released_at)
 VALUES(p_release,r.id,p_session_activity,actor_id,p_prompt,at_time);
 INSERT INTO session_control_events(id,run_id,actor_id,sequence,command,occurred_at,request_key)
 VALUES(p_event,r.id,actor_id,next_seq,'release',at_time,p_request);
 RETURN p_release;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_record_activity_response(
 p_session uuid,p_digest text,p_release uuid,p_participant uuid,p_response_id uuid,
 p_submission uuid,p_response jsonb,p_assisted boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; rel session_activity_releases%ROWTYPE; r session_delivery_runs%ROWTYPE;
 sp session_participants%ROWTYPE; ce class_enrollments%ROWTYPE; prior session_activity_responses%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO rel FROM session_activity_releases WHERE id=p_release;
 SELECT * INTO r FROM session_delivery_runs WHERE id=rel.run_id;
 SELECT * INTO sp FROM session_participants WHERE id=p_participant;
 SELECT * INTO ce FROM class_enrollments WHERE id=sp.class_enrollment_id;
 IF rel.id IS NULL OR sp.id IS NULL OR sp.session_id<>r.session_id OR r.state<>'running'
  OR rel.closed_at IS NOT NULL OR p_response IS NULL
  OR NOT (
   (p_assisted=false AND ce.person_id=actor_id)
   OR (p_assisted=true AND EXISTS(
    SELECT 1 FROM session_staff ss WHERE ss.session_id=r.session_id AND ss.person_id=actor_id
   ))
  ) THEN RAISE EXCEPTION 'activity response not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO prior FROM session_activity_responses WHERE id=p_response_id;
 IF prior.id IS NOT NULL THEN
  IF prior.release_id=rel.id AND prior.participant_id=sp.id
    AND prior.client_submission_id=p_submission AND prior.response=p_response
    AND prior.recorded_by=actor_id AND prior.assisted=p_assisted THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'activity response replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO session_activity_responses(
  id,release_id,participant_id,recorded_by,client_submission_id,response,assisted,submitted_at
 ) VALUES(p_response_id,rel.id,sp.id,actor_id,p_submission,p_response,p_assisted,clock_timestamp());
 RETURN p_response_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_record_participation(
 p_session uuid,p_digest text,p_run uuid,p_participant uuid,p_evidence uuid,p_kind text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; r session_delivery_runs%ROWTYPE; sp session_participants%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run;
 SELECT * INTO sp FROM session_participants WHERE id=p_participant;
 IF r.id IS NULL OR r.state<>'running' OR sp.session_id<>r.session_id
  OR p_kind NOT IN ('observed','check_in','check_out','assisted')
  OR NOT EXISTS(
   SELECT 1 FROM session_staff ss WHERE ss.session_id=r.session_id AND ss.person_id=actor_id
  ) THEN RAISE EXCEPTION 'participation evidence not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(
  SELECT 1 FROM session_presence_evidence pe WHERE pe.id=p_evidence
   AND pe.run_id=r.id AND pe.participant_id=sp.id AND pe.asserted_by=actor_id AND pe.kind=p_kind
 ) THEN RETURN p_evidence; END IF;
 INSERT INTO session_presence_evidence(id,run_id,participant_id,asserted_by,kind,occurred_at)
 VALUES(p_evidence,r.id,sp.id,actor_id,p_kind,clock_timestamp());
 RETURN p_evidence;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_register_device(
 p_session uuid,p_digest text,p_device uuid,p_site uuid,p_operation uuid,
 p_organization uuid,p_device_digest text,p_label text,p_category text,p_managed boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE prior site_device_registrations%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,p_operation,NULL,NULL,'manage_devices');
 IF p_device_digest IS NULL OR length(p_device_digest)<32 OR p_label IS NULL OR btrim(p_label)=''
  OR NOT EXISTS(
   SELECT 1 FROM sites s JOIN operation_sites os ON os.site_id=s.id
   JOIN operations o ON o.id=os.operation_id
   WHERE s.id=p_site AND o.id=p_operation AND o.operator_id=p_organization
    AND os.valid_from<=now() AND (os.valid_to IS NULL OR os.valid_to>now())
    AND s.status='active'
  ) THEN RAISE EXCEPTION 'device registration not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO prior FROM site_device_registrations WHERE id=p_device;
 IF prior.id IS NOT NULL THEN
  IF prior.site_id=p_site AND prior.device_key_digest=p_device_digest AND prior.label=p_label
    AND prior.category=p_category AND prior.managed=p_managed AND prior.state='active' THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'device registration replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO site_device_registrations(
  id,site_id,device_key_digest,label,category,managed,state,registered_at
 ) VALUES(p_device,p_site,p_device_digest,p_label,p_category,p_managed,'active',clock_timestamp());
 RETURN p_device;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_set_pairing(
 p_session uuid,p_digest text,p_run uuid,p_pairing_digest text,p_ttl_seconds integer
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; r session_delivery_runs%ROWTYPE; expires_at timestamptz;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run FOR UPDATE;
 PERFORM becomuna_auth.require_session_staff(r.session_id,actor_id);
 IF r.state<>'running' OR p_pairing_digest IS NULL OR length(p_pairing_digest)<32
  OR p_ttl_seconds NOT BETWEEN 30 AND 3600 THEN
  RAISE EXCEPTION 'pairing unavailable' USING ERRCODE='check_violation';
 END IF;
 expires_at:=clock_timestamp()+make_interval(secs=>p_ttl_seconds);
 UPDATE session_delivery_runs SET pairing_digest=p_pairing_digest,pairing_expires_at=expires_at WHERE id=r.id;
 RETURN r.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_pair_device(
 p_session uuid,p_digest text,p_run uuid,p_participant uuid,p_connection uuid,
 p_client uuid,p_device uuid,p_pairing_digest text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; r session_delivery_runs%ROWTYPE; sp session_participants%ROWTYPE;
 ce class_enrollments%ROWTYPE; s class_sessions%ROWTYPE; dev site_device_registrations%ROWTYPE;
 policy site_device_policies%ROWTYPE; site_key uuid; prior session_device_connections%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run FOR UPDATE;
 SELECT * INTO s FROM class_sessions WHERE id=r.session_id;
 SELECT * INTO sp FROM session_participants WHERE id=p_participant AND session_id=r.session_id;
 SELECT * INTO ce FROM class_enrollments WHERE id=sp.class_enrollment_id;
 SELECT * INTO dev FROM site_device_registrations WHERE id=p_device FOR SHARE;
 IF r.id IS NULL OR r.state<>'running' OR sp.id IS NULL OR dev.id IS NULL OR dev.state<>'active'
  OR r.pairing_digest IS DISTINCT FROM p_pairing_digest
  OR r.pairing_expires_at IS NULL OR r.pairing_expires_at<=clock_timestamp()
  OR NOT (
   ce.person_id=actor_id OR EXISTS(
    SELECT 1 FROM session_staff ss WHERE ss.session_id=r.session_id AND ss.person_id=actor_id
   )
  ) THEN RAISE EXCEPTION 'device pairing not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT CASE WHEN count(DISTINCT sp2.site_id)=1
             THEN min(sp2.site_id::text)::uuid
        END INTO site_key
 FROM spaces sp2
 JOIN resource_reservations rr ON rr.space_id=sp2.id
 WHERE rr.event_id=s.event_id AND rr.state IN ('confirmed','released');
 IF site_key IS NULL OR dev.site_id<>site_key THEN
  RAISE EXCEPTION 'device site mismatch' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO policy FROM site_device_policies
 WHERE site_id=site_key AND valid_from<=clock_timestamp()
  AND (valid_to IS NULL OR valid_to>clock_timestamp())
 ORDER BY revision DESC LIMIT 1;
 IF policy.id IS NULL OR NOT (
  policy.allowed_categories @> jsonb_build_array(dev.category)
 ) OR (policy.managed_assessments_required AND NOT dev.managed) THEN
  RAISE EXCEPTION 'device policy rejected pairing' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO prior FROM session_device_connections WHERE id=p_connection;
 IF prior.id IS NOT NULL THEN
  IF prior.run_id=r.id AND prior.participant_id=sp.id AND prior.client_id=p_client
    AND prior.registered_device_id=dev.id AND prior.device_policy_id=policy.id
    AND prior.disconnected_at IS NULL THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'device connection replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(
  SELECT 1 FROM session_device_connections dc
  WHERE dc.run_id=r.id AND dc.participant_id=sp.id AND dc.disconnected_at IS NULL
 ) THEN RAISE EXCEPTION 'participant already paired' USING ERRCODE='unique_violation'; END IF;
 INSERT INTO session_device_connections(
  id,run_id,participant_id,client_id,connected_at,registered_device_id,device_policy_id
 ) VALUES(p_connection,r.id,sp.id,p_client,clock_timestamp(),dev.id,policy.id);
 UPDATE site_device_registrations SET last_seen_at=clock_timestamp() WHERE id=dev.id;
 RETURN p_connection;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_disconnect_device(
 p_session uuid,p_digest text,p_connection uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; conn session_device_connections%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO conn FROM session_device_connections WHERE id=p_connection FOR UPDATE;
 IF conn.id IS NULL OR NOT (
  EXISTS(SELECT 1 FROM session_staff ss JOIN session_delivery_runs r ON r.session_id=ss.session_id
   WHERE r.id=conn.run_id AND ss.person_id=actor_id)
  OR EXISTS(
   SELECT 1 FROM session_participants sp JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
   WHERE sp.id=conn.participant_id AND ce.person_id=actor_id
  )
 ) THEN RAISE EXCEPTION 'device cleanup not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF conn.disconnected_at IS NULL THEN
  UPDATE session_device_connections SET disconnected_at=clock_timestamp() WHERE id=conn.id;
 END IF;
 RETURN conn.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_checkout_presence(
 p_session uuid,p_digest text,p_presence uuid,p_collector uuid,p_authorization uuid,p_event uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; pp physical_presence%ROWTYPE; b supervision_blocks%ROWTYPE;
 auth pickup_authorizations%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO pp FROM physical_presence WHERE id=p_presence FOR UPDATE;
 SELECT * INTO b FROM supervision_blocks WHERE id=pp.block_id;
 IF pp.id IS NULL OR pp.departed_at IS NOT NULL OR NOT EXISTS(
  SELECT 1 FROM supervision_staff ss JOIN staff_assignments sa ON sa.id=ss.staff_assignment_id
  WHERE ss.block_id=b.id AND ss.person_id=actor_id AND ss.role='primary'
   AND ss.released_at IS NULL AND sa.valid_from<=clock_timestamp()
   AND (sa.valid_to IS NULL OR sa.valid_to>clock_timestamp())
   AND (
    SELECT de.kind FROM supervision_duty_events de
    WHERE de.supervision_staff_id=ss.id ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1
   )='check_in'
 ) THEN RAISE EXCEPTION 'presence checkout not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(SELECT 1 FROM pickup_events pe WHERE pe.id=p_event AND pe.presence_id=pp.id
  AND pe.collector_id=p_collector AND pe.authorization_id=p_authorization AND pe.decision='released')
 THEN RETURN pp.id; END IF;
 SELECT * INTO auth FROM pickup_authorizations pa
 WHERE pa.id=p_authorization AND pa.dependent_id=pp.person_id AND pa.collector_id=p_collector
  AND pa.valid_from<=clock_timestamp() AND (pa.valid_to IS NULL OR pa.valid_to>clock_timestamp())
  AND pa.revoked_at IS NULL
  AND EXISTS(
   SELECT 1 FROM guardian_authorities ga WHERE ga.id=pa.guardian_authority_id
    AND ga.guardian_id<>pp.person_id AND ga.dependent_id=pp.person_id
    AND ga.valid_from<=clock_timestamp() AND (ga.valid_to IS NULL OR ga.valid_to>clock_timestamp())
    AND ga.revoked_at IS NULL
  );
 IF auth.id IS NULL OR EXISTS(
  SELECT 1 FROM custody_holds ch WHERE ch.dependent_id=pp.person_id
   AND ch.valid_from<=clock_timestamp() AND (ch.valid_to IS NULL OR ch.valid_to>clock_timestamp())
 ) THEN RAISE EXCEPTION 'pickup authority unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 INSERT INTO pickup_events(
  id,presence_id,dependent_person_id,collector_id,authorization_id,actor_id,decision,occurred_at
 ) VALUES(p_event,pp.id,pp.person_id,p_collector,auth.id,actor_id,'released',clock_timestamp());
 UPDATE physical_presence SET departed_at=clock_timestamp() WHERE id=pp.id;
 RETURN pp.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_presence_state(p_presence uuid)
RETURNS TABLE(id uuid,block_id uuid,enrollment_id uuid,departed_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT pp.id,pp.block_id,pp.enrollment_id,pp.departed_at
 FROM physical_presence pp
 WHERE pp.id=p_presence AND EXISTS(
  SELECT 1 FROM supervision_staff ss WHERE ss.block_id=pp.block_id
   AND ss.person_id=becomuna_auth.actor() AND ss.released_at IS NULL
 )
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_session_participants(
 p_occurrence uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(participant_id uuid,enrollment_id uuid,person_id uuid,given_name text,family_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT sp.id,ce.id,ce.person_id,p.given_name,p.family_name
 FROM session_participants sp
 JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
 JOIN persons p ON p.id=ce.person_id
 WHERE sp.session_id=p_occurrence AND (p_after IS NULL OR sp.id>p_after)
  AND (
   ce.person_id=becomuna_auth.actor() OR EXISTS(
    SELECT 1 FROM session_staff ss WHERE ss.session_id=sp.session_id
     AND ss.person_id=becomuna_auth.actor()
   )
  )
 ORDER BY sp.id
 LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.my_facilitated_sessions(
 p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(
 session_id uuid,class_id uuid,run_id uuid,state text,title text,
 starts_at timestamptz,ends_at timestamptz,actual_start timestamptz,actual_end timestamptz,
 operation_id uuid,site_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT s.id,s.class_id,r.id,s.state,e.title,e.starts_at,e.ends_at,
  s.actual_start,s.actual_end,d.operation_id,location.site_id
 FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id
 JOIN classes c ON c.id=s.class_id JOIN deployments d ON d.id=c.deployment_id
 LEFT JOIN LATERAL (
  SELECT rr.id AS run_id FROM session_delivery_runs rr
  WHERE rr.session_id=s.id ORDER BY rr.started_at DESC NULLS LAST,rr.id DESC LIMIT 1
 ) r0 ON true
 LEFT JOIN session_delivery_runs r ON r.id=r0.run_id
 LEFT JOIN LATERAL (
  SELECT CASE WHEN count(DISTINCT sp.site_id)=1 THEN min(sp.site_id::text)::uuid END AS site_id
  FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
  WHERE rr.event_id=e.id AND rr.state IN ('confirmed','released')
 ) location ON true
 WHERE EXISTS(
  SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id
   AND ss.person_id=becomuna_auth.actor() AND ss.role='facilitator'
 ) AND (p_after IS NULL OR s.id>p_after)
 ORDER BY s.id
 LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.open_instructional_session(
 p_session uuid,p_digest text,p_occurrence uuid,p_run uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; s class_sessions%ROWTYPE; ev calendar_events%ROWTYPE; prior session_delivery_runs%ROWTYPE;
 at_time timestamptz:=clock_timestamp();
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_session_staff(p_occurrence,actor_id);
 SELECT * INTO s FROM class_sessions WHERE id=p_occurrence FOR UPDATE;
 SELECT * INTO ev FROM calendar_events WHERE id=s.event_id;
 SELECT * INTO prior FROM session_delivery_runs WHERE id=p_run;
 IF prior.id IS NOT NULL THEN
  IF prior.session_id=s.id AND prior.facilitator_id=actor_id AND prior.state='running' THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'run replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF s.state<>'scheduled' OR ev.state<>'scheduled' OR at_time<ev.starts_at OR at_time>=ev.ends_at
  OR NOT EXISTS(
   SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id
   WHERE c.id=s.class_id AND c.state='active' AND d.state='active'
    AND (c.ends_at IS NULL OR c.ends_at>at_time) AND (d.ends_at IS NULL OR d.ends_at>at_time)
  ) THEN RAISE EXCEPTION 'scheduled session unavailable' USING ERRCODE='check_violation'; END IF;
 INSERT INTO session_participants(id,session_id,class_enrollment_id)
 SELECT gen_random_uuid(),s.id,ce.id FROM class_enrollments ce
 WHERE ce.class_id=s.class_id AND ce.state='active'
  AND ce.starts_at<=at_time AND (ce.ends_at IS NULL OR ce.ends_at>at_time)
 ON CONFLICT (session_id,class_enrollment_id) DO NOTHING;
 UPDATE class_sessions SET state='in_progress',actual_start=at_time WHERE id=s.id;
 INSERT INTO session_delivery_runs(id,session_id,delivery_mode,facilitator_id,state,started_at)
 VALUES(p_run,s.id,s.delivery_mode,actor_id,'running',at_time);
 RETURN p_run;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.finish_instructional_session(
 p_session uuid,p_digest text,p_run uuid,p_event uuid,p_request uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid; r session_delivery_runs%ROWTYPE; s class_sessions%ROWTYPE;
 c classes%ROWTYPE; d deployments%ROWTYPE; at_time timestamptz; next_seq bigint;
BEGIN
 v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run FOR UPDATE;
 IF r.id IS NULL THEN RAISE EXCEPTION 'delivery not found' USING ERRCODE='no_data_found'; END IF;
 SELECT * INTO s FROM class_sessions WHERE id=r.session_id FOR UPDATE;
 SELECT * INTO c FROM classes WHERE id=s.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF NOT EXISTS(
  SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id AND ss.person_id=v_actor
 ) OR NOT becomuna_auth.has_role_permission(
  d.operation_id,d.id,c.id,'manage_delivery'
 ) OR (
  s.delivery_mode='facilitated' AND NOT EXISTS(
   SELECT 1 FROM supervision_blocks b
   JOIN supervision_staff ss ON ss.block_id=b.id AND ss.person_id=v_actor
   WHERE b.event_id=s.event_id AND (
    SELECT de.kind FROM supervision_duty_events de
    WHERE de.supervision_staff_id=ss.id ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1
   ) IN ('check_in','check_out')
  )
 ) THEN RAISE EXCEPTION 'session management not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF r.state='ended' AND EXISTS(
  SELECT 1 FROM session_control_events ev WHERE ev.id=p_event AND ev.run_id=r.id
   AND ev.request_key=p_request AND ev.actor_id=v_actor AND ev.command='end'
 ) THEN RETURN r.id; END IF;
 IF r.state<>'running' OR s.state<>'in_progress' THEN
  RAISE EXCEPTION 'delivery is not running' USING ERRCODE='check_violation';
 END IF;
 IF EXISTS(
  SELECT 1 FROM supervision_blocks b JOIN physical_presence pp ON pp.block_id=b.id
  WHERE b.event_id=s.event_id AND pp.departed_at IS NULL
 ) THEN RAISE EXCEPTION 'room has learners still checked in' USING ERRCODE='check_violation'; END IF;
 IF EXISTS(
  SELECT 1 FROM supervision_blocks b JOIN supervision_duty_events de ON de.block_id=b.id
  JOIN supervision_staff ss ON ss.id=de.supervision_staff_id
  WHERE b.event_id=s.event_id AND de.kind='check_in'
   AND ss.released_at IS NULL
   AND NOT EXISTS(
    SELECT 1 FROM supervision_duty_events closed
    WHERE closed.supervision_staff_id=de.supervision_staff_id
     AND closed.kind IN ('check_out','handoff')
     AND closed.occurred_at>de.occurred_at
   )
 ) THEN RAISE EXCEPTION 'session still has open supervision duty' USING ERRCODE='check_violation'; END IF;
 at_time:=clock_timestamp();
 SELECT COALESCE(max(sequence),0)+1 INTO next_seq FROM session_control_events WHERE run_id=r.id;
 INSERT INTO session_control_events(id,run_id,actor_id,sequence,command,occurred_at,request_key)
 VALUES(p_event,r.id,v_actor,next_seq,'end',at_time,p_request);
 UPDATE session_activity_releases SET closed_at=at_time WHERE run_id=r.id AND closed_at IS NULL;
 UPDATE session_device_connections SET disconnected_at=at_time
 WHERE run_id=r.id AND disconnected_at IS NULL;
 UPDATE session_delivery_runs
 SET state='ended',ended_at=at_time,pairing_digest=NULL,pairing_expires_at=NULL WHERE id=r.id;
 UPDATE class_sessions SET state='completed',actual_end=at_time WHERE id=s.id;
 UPDATE calendar_events SET state='completed' WHERE id=s.event_id;
 UPDATE resource_reservations SET state='released' WHERE event_id=s.event_id AND state IN ('held','confirmed');
 RETURN r.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.record_room_presence(
 p_session uuid,p_digest text,p_block uuid,p_enrollment uuid,p_presence uuid,p_depart boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; b supervision_blocks%ROWTYPE; e enrollments%ROWTYPE; d deployments%ROWTYPE;
 ev calendar_events%ROWTYPE; presence physical_presence%ROWTYPE; last_kind text;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO b FROM supervision_blocks WHERE id=p_block FOR UPDATE;
 SELECT * INTO e FROM enrollments WHERE id=p_enrollment;
 SELECT * INTO d FROM deployments WHERE id=e.deployment_id;
 SELECT * INTO ev FROM calendar_events WHERE id=b.event_id;
 SELECT de.kind INTO last_kind FROM supervision_staff ss
 JOIN supervision_duty_events de ON de.supervision_staff_id=ss.id
 WHERE ss.block_id=b.id AND ss.person_id=actor_id AND ss.role='primary'
  AND ss.released_at IS NULL
 ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1;
 IF b.id IS NULL OR e.id IS NULL OR d.operation_id<>b.operation_id
  OR NOT becomuna_auth.effective_grant(e.person_id,b.operation_id,d.id,NULL,'write_presence')
  OR last_kind IS DISTINCT FROM 'check_in'
  OR NOT EXISTS(
   SELECT 1 FROM supervision_staff ss JOIN staff_assignments sa ON sa.id=ss.staff_assignment_id
   WHERE ss.block_id=b.id AND ss.person_id=actor_id AND ss.role='primary'
    AND ss.released_at IS NULL AND ss.assigned_at<=clock_timestamp()
    AND sa.valid_from<=clock_timestamp() AND (sa.valid_to IS NULL OR sa.valid_to>clock_timestamp())
  ) THEN RAISE EXCEPTION 'room presence not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO presence FROM physical_presence WHERE id=p_presence FOR UPDATE;
 IF presence.id IS NOT NULL THEN
  IF presence.block_id<>b.id OR presence.enrollment_id<>e.id THEN
   RAISE EXCEPTION 'presence record mismatch' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_depart AND presence.departed_at IS NULL THEN
   UPDATE physical_presence SET departed_at=clock_timestamp() WHERE id=presence.id;
  END IF;
  RETURN presence.id;
 END IF;
 IF p_depart OR ev.state<>'scheduled' OR clock_timestamp()<ev.starts_at OR clock_timestamp()>=ev.ends_at
  OR e.state<>'active' THEN
  RAISE EXCEPTION 'room check-in unavailable' USING ERRCODE='check_violation';
 END IF;
 PERFORM id FROM persons WHERE id=e.person_id FOR UPDATE;
 INSERT INTO physical_presence(id,block_id,enrollment_id,person_id,recorded_by,arrived_at)
 VALUES(p_presence,b.id,e.id,e.person_id,actor_id,clock_timestamp());
 RETURN p_presence;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.instruction_assign_class_staff(uuid,text,uuid,uuid,uuid,text,timestamptz,timestamptz,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_schedule_occurrence(uuid,text,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_reserve_room(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_change_occurrence(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,timestamptz,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_delivery_scope(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_supervision_scope(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_create_supervision_block(uuid,text,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_assign_supervision_staff(uuid,text,uuid,uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_record_supervision_duty(uuid,text,uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_release_activity(uuid,text,uuid,uuid,uuid,uuid,uuid,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_record_activity_response(uuid,text,uuid,uuid,uuid,uuid,jsonb,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_record_participation(uuid,text,uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_register_device(uuid,text,uuid,uuid,uuid,uuid,text,text,text,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_set_pairing(uuid,text,uuid,text,integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_pair_device(uuid,text,uuid,uuid,uuid,uuid,uuid,text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_disconnect_device(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_checkout_presence(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_presence_state(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_session_participants(uuid,integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_facilitated_sessions(integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.open_instructional_session(uuid,text,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.finish_instructional_session(uuid,text,uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.record_room_presence(uuid,text,uuid,uuid,uuid,boolean) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_assign_class_staff(uuid,text,uuid,uuid,uuid,text,timestamptz,timestamptz,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_schedule_occurrence(uuid,text,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_reserve_room(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_change_occurrence(uuid,text,uuid,uuid,uuid,timestamptz,timestamptz,timestamptz,timestamptz,boolean) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_delivery_scope(uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_supervision_scope(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_create_supervision_block(uuid,text,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_assign_supervision_staff(uuid,text,uuid,uuid,uuid,uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_record_supervision_duty(uuid,text,uuid,uuid,uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_release_activity(uuid,text,uuid,uuid,uuid,uuid,uuid,jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_record_activity_response(uuid,text,uuid,uuid,uuid,uuid,jsonb,boolean) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_record_participation(uuid,text,uuid,uuid,uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_register_device(uuid,text,uuid,uuid,uuid,uuid,text,text,text,boolean) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_set_pairing(uuid,text,uuid,text,integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_pair_device(uuid,text,uuid,uuid,uuid,uuid,uuid,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_disconnect_device(uuid,text,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_checkout_presence(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_presence_state(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_session_participants(uuid,integer,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_facilitated_sessions(integer,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.open_instructional_session(uuid,text,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.finish_instructional_session(uuid,text,uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_room_presence(uuid,text,uuid,uuid,uuid,boolean) TO becomuna_app;

COMMIT;
