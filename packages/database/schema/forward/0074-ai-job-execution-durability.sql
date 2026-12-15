-- Durable typed generation runs, attempts, routing and native artifact lineage.
-- Structural statements support fresh compiled schemas and historical upgrades.
-- Frozen 0066/0067 artifacts are unchanged; compatible legacy guards live here.

ALTER TABLE public.provider_connections ADD COLUMN IF NOT EXISTS generation_policy_revision text;
ALTER TABLE public.provider_connections ADD COLUMN IF NOT EXISTS generation_concurrency_limit integer;
ALTER TABLE public.provider_connections ADD COLUMN IF NOT EXISTS generation_interactive_reserved integer;
ALTER TABLE public.provider_connections ADD COLUMN IF NOT EXISTS generation_backlog_limit integer;

DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.provider_connections'::regclass AND conname='provider_connections_id_owner_id_key') THEN
    ALTER TABLE public.provider_connections ADD CONSTRAINT provider_connections_id_owner_id_key UNIQUE(id,owner_id);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.provider_connections'::regclass AND conname='provider_connections_generation_policy_format') THEN
    ALTER TABLE public.provider_connections ADD CONSTRAINT provider_connections_generation_policy_format
      CHECK(generation_policy_revision IS NULL OR generation_policy_revision ~ '^[A-Za-z0-9_.-]{1,80}$');
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.provider_connections'::regclass AND conname='provider_connections_generation_limits') THEN
    ALTER TABLE public.provider_connections ADD CONSTRAINT provider_connections_generation_limits
      CHECK(num_nonnulls(generation_policy_revision,generation_concurrency_limit,generation_interactive_reserved,generation_backlog_limit) IN (0,4)
        AND (generation_concurrency_limit IS NULL OR (generation_concurrency_limit BETWEEN 1 AND 10000
          AND generation_interactive_reserved BETWEEN 0 AND generation_concurrency_limit
          AND generation_backlog_limit BETWEEN 1 AND 1000000)));
  END IF;
END $$;

ALTER TABLE public.provider_connections DROP CONSTRAINT IF EXISTS provider_connections_provider_check;
ALTER TABLE public.provider_connections ADD CONSTRAINT provider_connections_provider_check
  CHECK(provider IN ('zoom','teams','google_meet','youtube','vimeo','loom','google_drive','microsoft_files','native','gloo','openai'));

CREATE TABLE IF NOT EXISTS public.generation_runs (
  id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  actor_id uuid NOT NULL REFERENCES public.persons(id),
  parent_run_id uuid REFERENCES public.generation_runs(id),
  contract_kind text NOT NULL,
  job_type text,
  job_version text,
  input_digest text,
  contract_digest text,
  authorization_digest text,
  policy_revision text,
  output_profile text,
  maximum_output_tokens integer,
  minimum_context_characters integer,
  organization_concurrency_limit integer,
  organization_backlog_limit integer,
  execution_mode text NOT NULL,
  lane text NOT NULL,
  priority integer NOT NULL DEFAULT 0,
  ready_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  deadline_at timestamptz,
  maximum_attempts integer NOT NULL DEFAULT 1,
  work_state text NOT NULL DEFAULT 'queued'::text,
  revision integer NOT NULL DEFAULT 0,
  lease_owner text,
  lease_generation bigint NOT NULL DEFAULT 0,
  lease_expires_at timestamptz,
  cancellation_requested_at timestamptz,
  cancellation_requested_by uuid REFERENCES public.persons(id),
  cancellation_reason text,
  cancelled_at timestamptz,
  output_digest text,
  artifact_asset_id uuid REFERENCES public.assets(id),
  artifact_attached_at timestamptz,
  accepted_at timestamptz,
  finished_at timestamptz,
  disposition_code text,
  CONSTRAINT generation_runs_pkey PRIMARY KEY(id),
  CONSTRAINT generation_runs_id_organization_id_key UNIQUE(id,organization_id),
  CONSTRAINT generation_runs_contract_kind_allowed CHECK(contract_kind IN ('typed','legacy_fixture')),
  CONSTRAINT generation_runs_typed_contract_complete CHECK((contract_kind='typed' AND num_nonnulls(job_type,job_version,input_digest,contract_digest,authorization_digest,policy_revision,output_profile,maximum_output_tokens,minimum_context_characters,organization_concurrency_limit,organization_backlog_limit)=11) OR (contract_kind='legacy_fixture' AND num_nonnulls(job_type,job_version,input_digest,contract_digest,authorization_digest,policy_revision,output_profile,maximum_output_tokens,minimum_context_characters,organization_concurrency_limit,organization_backlog_limit)=0)),
  CONSTRAINT generation_runs_job_type_format CHECK(job_type IS NULL OR job_type ~ '^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$'),
  CONSTRAINT generation_runs_job_version_format CHECK(job_version IS NULL OR job_version ~ '^v[1-9][0-9]*$'),
  CONSTRAINT generation_runs_input_digest_format CHECK(input_digest IS NULL OR input_digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT generation_runs_contract_digest_format CHECK(contract_digest IS NULL OR contract_digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT generation_runs_authorization_digest_format CHECK(authorization_digest IS NULL OR authorization_digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT generation_runs_policy_revision_format CHECK(policy_revision IS NULL OR policy_revision ~ '^[A-Za-z0-9_.-]{1,80}$'),
  CONSTRAINT generation_runs_output_profile_allowed CHECK(output_profile IS NULL OR output_profile IN ('knowledge/v1','instruction-spec/v1')),
  CONSTRAINT generation_runs_typed_limits CHECK((maximum_output_tokens IS NULL OR maximum_output_tokens BETWEEN 1 AND 1000000) AND (minimum_context_characters IS NULL OR minimum_context_characters BETWEEN 1 AND 100000000) AND (organization_concurrency_limit IS NULL OR organization_concurrency_limit BETWEEN 1 AND 10000) AND (organization_backlog_limit IS NULL OR organization_backlog_limit BETWEEN 1 AND 1000000)),
  CONSTRAINT generation_runs_execution_mode_allowed CHECK(execution_mode IN ('synchronous','asynchronous','streaming')),
  CONSTRAINT generation_runs_lane_allowed CHECK(lane IN ('interactive','immediate','standard','background','batch','media','restricted','evaluation')),
  CONSTRAINT generation_runs_priority_check CHECK(priority BETWEEN -1000 AND 1000),
  CONSTRAINT generation_runs_deadline_order CHECK(deadline_at IS NULL OR deadline_at > ready_at),
  CONSTRAINT generation_runs_attempt_bound CHECK(maximum_attempts BETWEEN 1 AND 100),
  CONSTRAINT generation_runs_work_state_allowed CHECK(work_state IN ('queued','leased','submitted','reconciling','validating','accepted','failed','blocked','cancelled')),
  CONSTRAINT generation_runs_revision_check CHECK(revision >= 0),
  CONSTRAINT generation_runs_lease_generation_check CHECK(lease_generation >= 0 AND lease_generation <= 9007199254740991),
  CONSTRAINT generation_runs_lease_complete CHECK((lease_owner IS NULL) = (lease_expires_at IS NULL) AND (lease_owner IS NULL OR lease_owner ~ '^[A-Za-z0-9_.:-]{1,128}$')),
  CONSTRAINT generation_runs_cancellation_request CHECK(num_nonnulls(cancellation_requested_at,cancellation_requested_by,cancellation_reason) IN (0,3) AND (cancellation_reason IS NULL OR cancellation_reason ~ '^[a-z][a-z0-9_.-]{0,79}$')),
  CONSTRAINT generation_runs_cancelled_complete CHECK((work_state='cancelled') = (cancelled_at IS NOT NULL) AND (cancelled_at IS NULL OR contract_kind='legacy_fixture' OR cancellation_requested_at IS NOT NULL)),
  CONSTRAINT generation_runs_output_digest_format CHECK(output_digest IS NULL OR output_digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT generation_runs_terminal_no_lease CHECK(work_state NOT IN ('accepted','failed','cancelled') OR lease_owner IS NULL),
  CONSTRAINT generation_runs_acceptance_complete CHECK((work_state='accepted') = (accepted_at IS NOT NULL) AND (work_state<>'accepted' OR output_digest IS NOT NULL)),
  CONSTRAINT generation_runs_artifact_complete CHECK((artifact_asset_id IS NULL) = (artifact_attached_at IS NULL) AND (artifact_asset_id IS NULL OR output_digest IS NOT NULL)),
  CONSTRAINT generation_runs_finished_state CHECK((finished_at IS NULL AND work_state NOT IN ('accepted','failed','cancelled')) OR (finished_at IS NOT NULL AND work_state IN ('accepted','failed','cancelled'))),
  CONSTRAINT generation_runs_disposition_format CHECK(disposition_code IS NULL OR disposition_code ~ '^[a-z][a-z0-9_.-]{0,79}$'),
  CONSTRAINT generation_runs_parent_not_self CHECK(parent_run_id IS NULL OR parent_run_id <> id),
  CONSTRAINT generation_runs_parent_organization FOREIGN KEY(parent_run_id,organization_id) REFERENCES public.generation_runs(id,organization_id)
);
COMMENT ON TABLE public.generation_runs IS 'Durable logical typed generation work, scheduling, lease and accepted output identity';

ALTER TABLE public.generation_executions ADD COLUMN IF NOT EXISTS run_id uuid;
ALTER TABLE public.generation_executions ADD COLUMN IF NOT EXISTS route_sequence integer DEFAULT 0;
ALTER TABLE public.generation_executions ADD COLUMN IF NOT EXISTS reroute_of_execution_id uuid REFERENCES public.generation_executions(id);
ALTER TABLE public.generation_executions ADD COLUMN IF NOT EXISTS reroute_reason text;
ALTER TABLE public.generation_executions ADD COLUMN IF NOT EXISTS provider_id text;
ALTER TABLE public.generation_executions ADD COLUMN IF NOT EXISTS requested_model text;
ALTER TABLE public.generation_executions ADD COLUMN IF NOT EXISTS adapter_version text;
ALTER TABLE public.generation_executions ADD COLUMN IF NOT EXISTS route_policy_revision text;
ALTER TABLE public.generation_executions ADD COLUMN IF NOT EXISTS route_evidence jsonb;

-- One explicit legacy run per historical execution. No typed job, attempt,
-- provider evidence, artifact asset, approval or publication is inferred.
INSERT INTO public.generation_runs(
  id,created_at,organization_id,actor_id,contract_kind,execution_mode,lane,
  work_state,output_digest,cancelled_at,finished_at,disposition_code
)
SELECT e.id,e.created_at,e.organization_id,e.actor_id,'legacy_fixture','synchronous','restricted',
  CASE
    WHEN e.state='reserved' THEN 'queued'
    WHEN e.state='submitted' THEN 'blocked'
    WHEN e.state='uncertain' THEN 'reconciling'
    WHEN e.state='cancelled' THEN 'cancelled'
    WHEN e.state='settled' AND e.artifact_digest IS NOT NULL THEN 'validating'
    ELSE 'failed'
  END,
  e.artifact_digest,
  CASE WHEN e.state='cancelled' THEN clock_timestamp() END,
  CASE WHEN e.state='cancelled' OR (e.state='settled' AND e.artifact_digest IS NULL) THEN clock_timestamp() END,
  CASE
    WHEN e.state='submitted' THEN 'legacy_submitted'
    WHEN e.state='uncertain' THEN 'legacy_uncertain'
    WHEN e.state='cancelled' THEN 'legacy_cancelled'
    WHEN e.state='settled' AND e.artifact_digest IS NULL THEN 'legacy_no_output'
    WHEN e.state='settled' THEN 'legacy_receipted'
  END
FROM public.generation_executions e
WHERE NOT EXISTS(SELECT 1 FROM public.generation_runs r WHERE r.id=e.id);

UPDATE public.generation_executions e SET run_id=e.id,route_sequence=0 WHERE e.run_id IS NULL;
ALTER TABLE public.generation_executions ALTER COLUMN run_id SET NOT NULL;
ALTER TABLE public.generation_executions ALTER COLUMN route_sequence SET DEFAULT 0;
ALTER TABLE public.generation_executions ALTER COLUMN route_sequence SET NOT NULL;
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.generation_executions'::regclass AND conname='generation_executions_run_id_fkey') THEN
    ALTER TABLE public.generation_executions ADD CONSTRAINT generation_executions_run_id_fkey FOREIGN KEY(run_id) REFERENCES public.generation_runs(id);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.generation_executions'::regclass AND conname='generation_executions_id_organization_id_key') THEN
    ALTER TABLE public.generation_executions ADD CONSTRAINT generation_executions_id_organization_id_key UNIQUE(id,organization_id);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.generation_executions'::regclass AND conname='generation_executions_id_run_id_organization_id_key') THEN
    ALTER TABLE public.generation_executions ADD CONSTRAINT generation_executions_id_run_id_organization_id_key UNIQUE(id,run_id,organization_id);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.generation_executions'::regclass AND conname='generation_executions_run_id_route_sequence_key') THEN
    ALTER TABLE public.generation_executions ADD CONSTRAINT generation_executions_run_id_route_sequence_key UNIQUE(run_id,route_sequence);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.generation_executions'::regclass AND conname='generation_executions_route_sequence') THEN
    ALTER TABLE public.generation_executions ADD CONSTRAINT generation_executions_route_sequence CHECK(route_sequence BETWEEN 0 AND 100);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.generation_executions'::regclass AND conname='generation_executions_reroute_complete') THEN
    ALTER TABLE public.generation_executions ADD CONSTRAINT generation_executions_reroute_complete CHECK((route_sequence=0 AND reroute_of_execution_id IS NULL AND reroute_reason IS NULL) OR (route_sequence>0 AND reroute_of_execution_id IS NOT NULL AND reroute_of_execution_id<>id AND reroute_reason ~ '^[a-z][a-z0-9_.-]{0,79}$'));
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.generation_executions'::regclass AND conname='generation_executions_provider_format') THEN
    ALTER TABLE public.generation_executions ADD CONSTRAINT generation_executions_provider_format CHECK(provider_id IS NULL OR provider_id ~ '^[a-z][a-z0-9_.-]{0,79}$');
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.generation_executions'::regclass AND conname='generation_executions_requested_model_format') THEN
    ALTER TABLE public.generation_executions ADD CONSTRAINT generation_executions_requested_model_format CHECK(requested_model IS NULL OR length(requested_model) BETWEEN 1 AND 200);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.generation_executions'::regclass AND conname='generation_executions_adapter_revision_format') THEN
    ALTER TABLE public.generation_executions ADD CONSTRAINT generation_executions_adapter_revision_format CHECK(adapter_version IS NULL OR adapter_version ~ '^[A-Za-z0-9_./-]{1,80}$');
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.generation_executions'::regclass AND conname='generation_executions_route_policy_format') THEN
    ALTER TABLE public.generation_executions ADD CONSTRAINT generation_executions_route_policy_format CHECK(route_policy_revision IS NULL OR route_policy_revision ~ '^[A-Za-z0-9_.-]{1,80}$');
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.generation_executions'::regclass AND conname='generation_executions_route_evidence_object') THEN
    ALTER TABLE public.generation_executions ADD CONSTRAINT generation_executions_route_evidence_object CHECK(route_evidence IS NULL OR jsonb_typeof(route_evidence)='object');
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.generation_executions'::regclass AND conname='generation_executions_run_organization') THEN
    ALTER TABLE public.generation_executions ADD CONSTRAINT generation_executions_run_organization FOREIGN KEY(run_id,organization_id) REFERENCES public.generation_runs(id,organization_id);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.generation_executions'::regclass AND conname='generation_executions_reroute_same_run') THEN
    ALTER TABLE public.generation_executions ADD CONSTRAINT generation_executions_reroute_same_run FOREIGN KEY(reroute_of_execution_id,run_id,organization_id) REFERENCES public.generation_executions(id,run_id,organization_id);
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.generation_run_dependencies (
  id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  run_id uuid NOT NULL REFERENCES public.generation_runs(id),
  depends_on_run_id uuid NOT NULL REFERENCES public.generation_runs(id),
  required_output_digest text NOT NULL,
  CONSTRAINT generation_run_dependencies_pkey PRIMARY KEY(id),
  CONSTRAINT generation_run_dependencies_run_id_depends_on_run_id_key UNIQUE(run_id,depends_on_run_id),
  CONSTRAINT generation_run_dependencies_id_organization_id_key UNIQUE(id,organization_id),
  CONSTRAINT generation_run_dependencies_not_self CHECK(run_id <> depends_on_run_id),
  CONSTRAINT generation_run_dependencies_digest_format CHECK(required_output_digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT generation_run_dependencies_run_organization FOREIGN KEY(run_id,organization_id) REFERENCES public.generation_runs(id,organization_id),
  CONSTRAINT generation_run_dependencies_target_organization FOREIGN KEY(depends_on_run_id,organization_id) REFERENCES public.generation_runs(id,organization_id)
);
COMMENT ON TABLE public.generation_run_dependencies IS 'Immutable organization-scoped generation dependency pinned to accepted output digest';

CREATE TABLE IF NOT EXISTS public.generation_execution_attempts (
  id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  run_id uuid NOT NULL REFERENCES public.generation_runs(id),
  execution_id uuid NOT NULL REFERENCES public.generation_executions(id),
  attempt_number integer NOT NULL,
  lease_generation bigint NOT NULL,
  worker_id text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_expires_at timestamptz NOT NULL,
  ended_at timestamptz,
  state text NOT NULL,
  failure_code text,
  provider_id text NOT NULL,
  requested_model text NOT NULL,
  adapter_version text NOT NULL,
  configuration_revision text NOT NULL,
  provider_reference text,
  actual_model text,
  price_revision text,
  submitted_at timestamptz,
  receipted_at timestamptz,
  usage_status text NOT NULL DEFAULT 'unknown'::text,
  input_tokens bigint,
  output_tokens bigint,
  total_tokens bigint,
  artifact_digest text,
  CONSTRAINT generation_execution_attempts_pkey PRIMARY KEY(id),
  CONSTRAINT generation_execution_attempts_run_id_attempt_number_key UNIQUE(run_id,attempt_number),
  CONSTRAINT generation_execution_attempts_run_id_lease_generation_key UNIQUE(run_id,lease_generation),
  CONSTRAINT generation_execution_attempts_id_organization_id_key UNIQUE(id,organization_id),
  CONSTRAINT generation_execution_attempts_id_execution_id_organi_90e2bc85eb UNIQUE(id,execution_id,organization_id),
  CONSTRAINT generation_execution_attempts_id_run_id_organization_id_key UNIQUE(id,run_id,organization_id),
  CONSTRAINT generation_execution_attempts_execution_id_provider__5b52467a8d UNIQUE(execution_id,provider_reference),
  CONSTRAINT generation_execution_attempts_numbers CHECK(attempt_number BETWEEN 1 AND 100 AND lease_generation BETWEEN 1 AND 9007199254740991),
  CONSTRAINT generation_execution_attempts_worker_format CHECK(worker_id ~ '^[A-Za-z0-9_.:-]{1,128}$'),
  CONSTRAINT generation_execution_attempts_lease_order CHECK(lease_expires_at > started_at AND (ended_at IS NULL OR ended_at >= started_at)),
  CONSTRAINT generation_execution_attempts_state_allowed CHECK(state IN ('claimed','submitted','reconciling','receipted','accepted','failed','cancelled','superseded')),
  CONSTRAINT generation_execution_attempts_failure_format CHECK(failure_code IS NULL OR failure_code ~ '^[a-z][a-z0-9_.-]{0,79}$'),
  CONSTRAINT generation_execution_attempts_route_format CHECK(provider_id ~ '^[a-z][a-z0-9_.-]{0,79}$' AND length(requested_model) BETWEEN 1 AND 200 AND adapter_version ~ '^[A-Za-z0-9_./-]{1,80}$' AND configuration_revision ~ '^[A-Za-z0-9_.-]{1,80}$'),
  CONSTRAINT generation_execution_attempts_provider_reference_format CHECK(provider_reference IS NULL OR length(provider_reference) BETWEEN 1 AND 500),
  CONSTRAINT generation_execution_attempts_actual_model_format CHECK(actual_model IS NULL OR length(actual_model) BETWEEN 1 AND 200),
  CONSTRAINT generation_execution_attempts_price_revision_format CHECK(price_revision IS NULL OR price_revision ~ '^[A-Za-z0-9_.-]{1,80}$'),
  CONSTRAINT generation_execution_attempts_submission_complete CHECK(submitted_at IS NULL OR state IN ('submitted','reconciling','receipted','accepted','failed','cancelled','superseded')),
  CONSTRAINT generation_execution_attempts_receipt_complete CHECK((receipted_at IS NULL) = (artifact_digest IS NULL) AND (receipted_at IS NULL OR state IN ('receipted','accepted','failed','cancelled','superseded'))),
  CONSTRAINT generation_execution_attempts_accepted_receipt CHECK(state <> 'accepted' OR receipted_at IS NOT NULL),
  CONSTRAINT generation_execution_attempts_usage_status_allowed CHECK(usage_status IN ('unknown','estimated','actual')),
  CONSTRAINT generation_execution_attempts_usage_complete CHECK((usage_status='unknown' AND num_nonnulls(input_tokens,output_tokens,total_tokens)=0) OR (usage_status IN ('estimated','actual') AND input_tokens BETWEEN 0 AND 9007199254740991 AND output_tokens BETWEEN 0 AND 9007199254740991 AND total_tokens BETWEEN 0 AND 9007199254740991 AND total_tokens=input_tokens+output_tokens)),
  CONSTRAINT generation_execution_attempts_artifact_format CHECK(artifact_digest IS NULL OR artifact_digest ~ '^[a-f0-9]{64}$'),
  CONSTRAINT generation_execution_attempts_run_organization FOREIGN KEY(run_id,organization_id) REFERENCES public.generation_runs(id,organization_id),
  CONSTRAINT generation_execution_attempts_execution_run FOREIGN KEY(execution_id,run_id,organization_id) REFERENCES public.generation_executions(id,run_id,organization_id)
);
COMMENT ON TABLE public.generation_execution_attempts IS 'Durable generation lease, dispatch and normalized provider evidence history';

CREATE TABLE IF NOT EXISTS public.generation_provider_models (
  id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  connection_id uuid NOT NULL REFERENCES public.provider_connections(id),
  requested_model text NOT NULL,
  accepted_actual_models text[] NOT NULL,
  adapter_version text NOT NULL,
  configuration_revision text NOT NULL,
  capability text NOT NULL DEFAULT 'text.generate'::text,
  output_profiles text[] NOT NULL,
  execution_modes text[] NOT NULL,
  destination text NOT NULL,
  regions text[] NOT NULL,
  platform_approved boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT false,
  health_state text NOT NULL DEFAULT 'unknown'::text,
  health_checked_at timestamptz,
  maximum_output_tokens integer NOT NULL,
  maximum_context_characters integer NOT NULL,
  model_concurrency_limit integer NOT NULL,
  preference integer NOT NULL DEFAULT 0,
  price_revision text NOT NULL,
  CONSTRAINT generation_provider_models_pkey PRIMARY KEY(id),
  CONSTRAINT generation_provider_models_connection_id_requested_model_key UNIQUE(connection_id,requested_model),
  CONSTRAINT generation_provider_models_id_organization_id_key UNIQUE(id,organization_id),
  CONSTRAINT generation_provider_models_model_length CHECK(length(btrim(requested_model)) BETWEEN 1 AND 200 AND requested_model=ANY(accepted_actual_models)),
  CONSTRAINT generation_provider_models_actual_models_shape CHECK(cardinality(accepted_actual_models) BETWEEN 1 AND 20 AND requested_model=ANY(accepted_actual_models)),
  CONSTRAINT generation_provider_models_revision_format CHECK(adapter_version ~ '^[A-Za-z0-9_./-]{1,80}$' AND configuration_revision ~ '^[A-Za-z0-9_.-]{1,80}$' AND price_revision ~ '^[A-Za-z0-9_.-]{1,80}$'),
  CONSTRAINT generation_provider_models_capability_allowed CHECK(capability='text.generate'),
  CONSTRAINT generation_provider_models_output_profiles CHECK(cardinality(output_profiles) BETWEEN 1 AND 20 AND output_profiles <@ ARRAY['knowledge/v1','instruction-spec/v1']::text[]),
  CONSTRAINT generation_provider_models_execution_modes CHECK(cardinality(execution_modes) BETWEEN 1 AND 3 AND execution_modes <@ ARRAY['synchronous','asynchronous','streaming']::text[]),
  CONSTRAINT generation_provider_models_destination CHECK(destination ~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?$'),
  CONSTRAINT generation_provider_models_regions CHECK(cardinality(regions) BETWEEN 1 AND 50),
  CONSTRAINT generation_provider_models_health_allowed CHECK(health_state IN ('unknown','healthy','unavailable') AND (health_state='healthy') = (health_checked_at IS NOT NULL)),
  CONSTRAINT generation_provider_models_active_eligible CHECK(NOT active OR (platform_approved AND health_state='healthy' AND health_checked_at IS NOT NULL)),
  CONSTRAINT generation_provider_models_limits CHECK(maximum_output_tokens BETWEEN 1 AND 1000000 AND maximum_context_characters BETWEEN 1 AND 100000000 AND model_concurrency_limit BETWEEN 1 AND 10000 AND preference BETWEEN -1000000 AND 1000000),
  CONSTRAINT generation_provider_models_connection_organization FOREIGN KEY(connection_id,organization_id) REFERENCES public.provider_connections(id,owner_id)
);
COMMENT ON TABLE public.generation_provider_models IS 'Canonical organization connection model routing, capability and capacity configuration';

ALTER TABLE public.production_candidates ADD COLUMN IF NOT EXISTS attempt_id uuid REFERENCES public.generation_execution_attempts(id);
DO $$
BEGIN
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.production_candidates'::regclass AND conname='production_candidates_attempt_execution') THEN
    ALTER TABLE public.production_candidates ADD CONSTRAINT production_candidates_attempt_execution CHECK(attempt_id IS NULL OR execution_id IS NOT NULL);
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.production_candidates'::regclass AND conname='production_candidates_attempt_execution_organization') THEN
    ALTER TABLE public.production_candidates ADD CONSTRAINT production_candidates_attempt_execution_organization FOREIGN KEY(attempt_id,execution_id,organization_id) REFERENCES public.generation_execution_attempts(id,execution_id,organization_id);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS ix_generation_runs_organization_id ON public.generation_runs(organization_id);
CREATE INDEX IF NOT EXISTS ix_generation_runs_work_state ON public.generation_runs(work_state);
CREATE INDEX IF NOT EXISTS ix_generation_runs_lease_expires_at ON public.generation_runs(lease_expires_at);
CREATE INDEX IF NOT EXISTS ix_generation_runs_parent_run_id ON public.generation_runs(parent_run_id);
CREATE INDEX IF NOT EXISTS ix_generation_runs_ready ON public.generation_runs(lane,priority DESC,deadline_at NULLS LAST,created_at,id) WHERE work_state='queued';
CREATE INDEX IF NOT EXISTS ix_generation_runs_live_lease ON public.generation_runs(lease_expires_at,id) WHERE lease_owner IS NOT NULL;
CREATE INDEX IF NOT EXISTS ix_generation_run_dependencies_organization_id ON public.generation_run_dependencies(organization_id);
CREATE INDEX IF NOT EXISTS ix_generation_run_dependencies_depends_on_run_id ON public.generation_run_dependencies(depends_on_run_id);
CREATE INDEX IF NOT EXISTS ix_generation_executions_run_id ON public.generation_executions(run_id);
CREATE INDEX IF NOT EXISTS ix_generation_executions_reroute_of_execution_id ON public.generation_executions(reroute_of_execution_id);
CREATE INDEX IF NOT EXISTS ix_generation_executions_organization_state ON public.generation_executions(organization_id,state);
CREATE INDEX IF NOT EXISTS ix_generation_execution_attempts_organization_id ON public.generation_execution_attempts(organization_id);
CREATE INDEX IF NOT EXISTS ix_generation_execution_attempts_execution_id ON public.generation_execution_attempts(execution_id);
CREATE INDEX IF NOT EXISTS ix_generation_execution_attempts_lease_expires_at ON public.generation_execution_attempts(lease_expires_at);
CREATE UNIQUE INDEX IF NOT EXISTS generation_execution_attempts_one_open ON public.generation_execution_attempts(run_id) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS ix_generation_provider_models_organization_id ON public.generation_provider_models(organization_id);
CREATE INDEX IF NOT EXISTS ix_generation_provider_models_connection_id ON public.generation_provider_models(connection_id);
CREATE INDEX IF NOT EXISTS ix_production_candidates_attempt_id ON public.production_candidates(attempt_id);
CREATE UNIQUE INDEX IF NOT EXISTS production_candidates_attempt_artifact_unique ON public.production_candidates(attempt_id,artifact_asset_id) WHERE attempt_id IS NOT NULL;

ALTER TABLE public.generation_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generation_run_dependencies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generation_execution_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generation_provider_models ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.provider_connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.generation_executions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.production_candidates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.generation_runs,public.generation_run_dependencies,public.generation_execution_attempts,public.generation_provider_models FROM PUBLIC,becomuna_app,becomuna_generation_worker;
REVOKE ALL ON public.generation_executions,public.production_candidates FROM PUBLIC,becomuna_app,becomuna_generation_worker;
REVOKE ALL ON public.provider_connections FROM PUBLIC,becomuna_generation_worker;

-- Dependency rows are admitted once and never rewritten into a later graph edge.
CREATE OR REPLACE FUNCTION becomuna_auth.generation_dependency_immutable()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'generation dependencies are immutable' USING ERRCODE='42501';
END $$;
DROP TRIGGER IF EXISTS generation_run_dependencies_immutable ON public.generation_run_dependencies;
CREATE TRIGGER generation_run_dependencies_immutable BEFORE UPDATE OR DELETE ON public.generation_run_dependencies
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.generation_dependency_immutable();

-- Attempt identity/route and recorded evidence cannot be rewritten by a stale replay.
CREATE OR REPLACE FUNCTION becomuna_auth.generation_attempt_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF NEW.id<>OLD.id OR NEW.organization_id<>OLD.organization_id OR NEW.run_id<>OLD.run_id
    OR NEW.execution_id<>OLD.execution_id OR NEW.attempt_number<>OLD.attempt_number
    OR NEW.lease_generation<>OLD.lease_generation OR NEW.worker_id<>OLD.worker_id
    OR NEW.started_at<>OLD.started_at OR NEW.provider_id<>OLD.provider_id
    OR NEW.requested_model<>OLD.requested_model OR NEW.adapter_version<>OLD.adapter_version
    OR NEW.configuration_revision<>OLD.configuration_revision THEN
    RAISE EXCEPTION 'generation attempt identity is immutable' USING ERRCODE='23514';
  END IF;
  IF (OLD.provider_reference IS NOT NULL AND NEW.provider_reference IS DISTINCT FROM OLD.provider_reference)
    OR (OLD.actual_model IS NOT NULL AND NEW.actual_model IS DISTINCT FROM OLD.actual_model)
    OR (OLD.price_revision IS NOT NULL AND NEW.price_revision IS DISTINCT FROM OLD.price_revision)
    OR (OLD.receipted_at IS NOT NULL AND NEW.receipted_at IS DISTINCT FROM OLD.receipted_at)
    OR (OLD.artifact_digest IS NOT NULL AND NEW.artifact_digest IS DISTINCT FROM OLD.artifact_digest)
    OR (OLD.usage_status<>'unknown' AND (NEW.usage_status,NEW.input_tokens,NEW.output_tokens,NEW.total_tokens) IS DISTINCT FROM (OLD.usage_status,OLD.input_tokens,OLD.output_tokens,OLD.total_tokens)) THEN
    RAISE EXCEPTION 'generation attempt evidence is immutable' USING ERRCODE='23514';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS generation_execution_attempts_guard ON public.generation_execution_attempts;
CREATE TRIGGER generation_execution_attempts_guard BEFORE UPDATE ON public.generation_execution_attempts
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.generation_attempt_guard();

-- Compatible legacy fixture admission creates its explicit legacy run first.
CREATE OR REPLACE FUNCTION becomuna_auth.reserve_generation_fixture(
  p_id uuid,p_key text,p_org uuid,p_budget uuid,p_actor uuid,p_asset uuid,
  p_source text,p_grant uuid,p_connection uuid,p_request text,p_config text,
  p_expires timestamptz,p_amount bigint
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  IF p_amount IS NULL OR p_amount<0 OR p_amount>9007199254740991 THEN RETURN false; END IF;
  PERFORM 1 FROM public.generation_budgets b WHERE b.id=p_budget AND b.organization_id=p_org FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF EXISTS(SELECT 1 FROM public.generation_executions e WHERE e.operation_key=p_key OR e.id=p_id) THEN RETURN false; END IF;
  UPDATE public.generation_budgets b SET reserved_micros=b.reserved_micros+p_amount
  WHERE b.id=p_budget AND p_amount<=b.limit_micros-b.committed_micros-b.reserved_micros;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO public.generation_runs(id,organization_id,actor_id,contract_kind,execution_mode,lane)
  VALUES(p_id,p_org,p_actor,'legacy_fixture','synchronous','restricted');
  INSERT INTO public.generation_executions(id,operation_key,organization_id,budget_id,actor_id,source_asset_id,source_digest,rights_grant_id,connection_id,request_digest,configuration_revision,expires_at,reserved_micros,run_id)
  VALUES(p_id,p_key,p_org,p_budget,p_actor,p_asset,p_source,p_grant,p_connection,p_request,p_config,p_expires,p_amount,p_id);
  IF NOT becomuna_auth.generation_fixture_eligible(p_id) THEN
    RAISE EXCEPTION 'generation admission denied' USING ERRCODE='42501';
  END IF;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.reserved','generation_execution',p_id,clock_timestamp(),jsonb_build_object('reservedMicros',p_amount,'requestDigest',p_request));
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.generation_fixture_eligible(p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.generation_executions e
    JOIN public.generation_runs r ON r.id=e.run_id AND r.contract_kind='legacy_fixture'
    JOIN public.provider_connections c ON c.id=e.connection_id AND c.owner_id=e.organization_id
    JOIN public.assets a ON a.id=e.source_asset_id AND a.owner_id=e.organization_id
    JOIN public.asset_rights_grants g ON g.id=e.rights_grant_id AND g.asset_id=a.id AND g.grantee_id=e.organization_id
    JOIN public.persons p ON p.id=e.actor_id AND p.status='active'
    JOIN public.organizations o ON o.id=e.organization_id AND o.status='active'
    JOIN public.role_assignments ra ON ra.person_id=e.actor_id
    JOIN public.entity_refs scope ON scope.id=ra.scope_id AND scope.kind='organization' AND scope.organization_id=e.organization_id
    JOIN public.role_permissions rp ON rp.role_id=ra.role_id
    JOIN public.permissions perm ON perm.id=rp.permission_id AND perm.code='execute_generation_provider'
    WHERE e.id=p_id AND e.revoked_at IS NULL AND e.expires_at>statement_timestamp()
      AND c.provider='native' AND c.state='active' AND c.revoked_at IS NULL
      AND c.scopes ? 'generation:synthetic' AND a.digest=e.source_digest
      AND g.purpose='instruction' AND g.revoked_at IS NULL
      AND g.valid_from<=statement_timestamp() AND (g.valid_to IS NULL OR g.valid_to>statement_timestamp())
      AND ra.revoked_at IS NULL AND ra.valid_from<=statement_timestamp()
      AND (ra.valid_to IS NULL OR ra.valid_to>statement_timestamp())
  );
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.claim_generation_execution(p_key text,p_digest text)
RETURNS TABLE(operation_key text,request_digest text,configuration_revision text,reserved_micros bigint,revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_id uuid; v_execution public.generation_executions%ROWTYPE;
BEGIN
  SELECT e.id INTO v_id FROM public.generation_executions e
  WHERE e.operation_key=p_key AND e.request_digest=p_digest AND e.state='reserved' FOR UPDATE;
  IF NOT FOUND OR NOT becomuna_auth.generation_fixture_eligible(v_id) THEN RETURN; END IF;
  UPDATE public.generation_executions e SET state='submitted',revision=e.revision+1
  WHERE e.id=v_id RETURNING e.* INTO v_execution;
  UPDATE public.generation_runs r SET work_state='submitted',revision=r.revision+1 WHERE r.id=v_id AND r.contract_kind='legacy_fixture';
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.submitted','generation_execution',v_id,clock_timestamp(),jsonb_build_object('revision',v_execution.revision));
  RETURN QUERY SELECT v_execution.operation_key,v_execution.request_digest,v_execution.configuration_revision,v_execution.reserved_micros,v_execution.revision;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.record_generation_execution_receipt(
  p_key text,p_digest text,p_config text,p_revision integer,p_artifact text
) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_id uuid;
BEGIN
  IF p_artifact IS NOT NULL AND p_artifact !~ '^[a-f0-9]{64}$' THEN RETURN false; END IF;
  UPDATE public.generation_executions e SET
    state=CASE WHEN p_artifact IS NULL THEN 'uncertain' ELSE 'submitted' END,
    artifact_digest=p_artifact,revision=e.revision+1
  WHERE e.operation_key=p_key AND e.request_digest=p_digest AND e.configuration_revision=p_config
    AND e.revision=p_revision AND e.state='submitted' AND e.artifact_digest IS NULL
    AND EXISTS(SELECT 1 FROM public.generation_runs r WHERE r.id=e.run_id AND r.contract_kind='legacy_fixture')
  RETURNING e.id INTO v_id;
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE public.generation_runs r SET
    work_state=CASE WHEN p_artifact IS NULL THEN 'reconciling' ELSE 'validating' END,
    output_digest=p_artifact,revision=r.revision+1
  WHERE r.id=v_id AND r.contract_kind='legacy_fixture';
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),CASE WHEN p_artifact IS NULL THEN 'generation.uncertain' ELSE 'generation.receipt_recorded' END,
    'generation_execution',v_id,clock_timestamp(),jsonb_build_object('artifactDigest',p_artifact,'revision',p_revision+1));
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.settle_generation_fixture(p_key text,p_revision integer,p_actual bigint)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_budget uuid; v_execution public.generation_executions%ROWTYPE;
BEGIN
  IF p_actual IS NULL OR p_actual<0 THEN RETURN false; END IF;
  SELECT e.budget_id INTO v_budget FROM public.generation_executions e
  WHERE e.operation_key=p_key AND EXISTS(SELECT 1 FROM public.generation_runs r WHERE r.id=e.run_id AND r.contract_kind='legacy_fixture');
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM 1 FROM public.generation_budgets b WHERE b.id=v_budget FOR UPDATE;
  SELECT e.* INTO v_execution FROM public.generation_executions e
  WHERE e.operation_key=p_key AND EXISTS(SELECT 1 FROM public.generation_runs r WHERE r.id=e.run_id AND r.contract_kind='legacy_fixture') FOR UPDATE;
  IF v_execution.revision<>p_revision OR v_execution.state NOT IN ('submitted','uncertain') THEN RETURN false; END IF;
  UPDATE public.generation_budgets b SET reserved_micros=b.reserved_micros-v_execution.reserved_micros,
    committed_micros=b.committed_micros+p_actual WHERE b.id=v_budget;
  UPDATE public.generation_executions e SET state='settled',actual_micros=p_actual,revision=e.revision+1 WHERE e.id=v_execution.id;
  UPDATE public.generation_runs r SET
    work_state=CASE WHEN r.output_digest IS NULL THEN 'failed' ELSE r.work_state END,
    finished_at=CASE WHEN r.output_digest IS NULL THEN clock_timestamp() ELSE r.finished_at END,
    disposition_code='legacy_settled',revision=r.revision+1
  WHERE r.id=v_execution.id AND r.contract_kind='legacy_fixture';
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.settled','generation_execution',v_execution.id,clock_timestamp(),jsonb_build_object('actualMicros',p_actual));
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.generation_dependency_immutable() FROM PUBLIC,becomuna_app,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.generation_attempt_guard() FROM PUBLIC,becomuna_app,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.generation_fixture_eligible(uuid) FROM PUBLIC,becomuna_app,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.reserve_generation_fixture(uuid,text,uuid,uuid,uuid,uuid,text,uuid,uuid,text,text,timestamptz,bigint) FROM PUBLIC,becomuna_app,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.settle_generation_fixture(text,integer,bigint) FROM PUBLIC,becomuna_app,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.claim_generation_execution(text,text) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.record_generation_execution_receipt(text,text,text,integer,text) FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.claim_generation_execution(text,text) TO becomuna_generation_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_generation_execution_receipt(text,text,text,integer,text) TO becomuna_generation_worker;


-- Typed execution helpers. These functions never return prompts, source text,
-- credentials or tenant rights context to a provider worker.
CREATE OR REPLACE FUNCTION becomuna_auth.generation_text_array_valid(
  p_values text[],p_allowed text[],p_minimum integer,p_maximum integer
) RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT p_values IS NOT NULL AND cardinality(p_values) BETWEEN p_minimum AND p_maximum
    AND NOT EXISTS(SELECT 1 FROM unnest(p_values) v(value) WHERE value IS NULL OR btrim(value)='' OR length(value)>200)
    AND (SELECT count(DISTINCT value) FROM unnest(p_values) v(value))=cardinality(p_values)
    AND (p_allowed IS NULL OR p_values <@ p_allowed)
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.generation_route_evidence_valid(p_evidence jsonb)
RETURNS boolean LANGUAGE sql IMMUTABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT p_evidence IS NOT NULL AND jsonb_typeof(p_evidence)='object'
    AND p_evidence ?& ARRAY['selectedReason','configurationIdentity']
    AND NOT EXISTS(SELECT 1 FROM jsonb_object_keys(p_evidence) k(key)
      WHERE key NOT IN ('selectedReason','excludedReasons','configurationIdentity'))
    AND p_evidence->>'selectedReason' ~ '^[a-z][a-z0-9_.-]{0,79}$'
    AND p_evidence->>'configurationIdentity' ~ '^[a-f0-9]{64}$'
    AND (NOT p_evidence ? 'excludedReasons' OR (
      jsonb_typeof(p_evidence->'excludedReasons')='array'
      AND jsonb_array_length(p_evidence->'excludedReasons') BETWEEN 0 AND 50
      AND NOT EXISTS(SELECT 1 FROM jsonb_array_elements_text(p_evidence->'excludedReasons') e(reason)
        WHERE reason !~ '^[a-z][a-z0-9_.-]{0,79}$')
      AND (SELECT count(DISTINCT reason) FROM jsonb_array_elements_text(p_evidence->'excludedReasons') e(reason))
        =jsonb_array_length(p_evidence->'excludedReasons')))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.generation_actor_permission_valid(
  p_actor uuid,p_organization uuid,p_permission text
) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(
    SELECT 1 FROM public.role_assignments ra
    JOIN public.entity_refs scope ON scope.id=ra.scope_id AND scope.kind='organization'
      AND scope.organization_id=p_organization
    JOIN public.role_permissions rp ON rp.role_id=ra.role_id
    JOIN public.permissions perm ON perm.id=rp.permission_id AND perm.code=p_permission
    JOIN public.persons p ON p.id=ra.person_id AND p.status='active'
    WHERE ra.person_id=p_actor AND ra.revoked_at IS NULL
      AND ra.valid_from<=statement_timestamp()
      AND (ra.valid_to IS NULL OR ra.valid_to>statement_timestamp()))
    AND EXISTS(SELECT 1 FROM public.organizations o WHERE o.id=p_organization AND o.status='active')
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.require_generation_actor(
  p_session uuid,p_digest text,p_organization uuid
) RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid;
BEGIN
  v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
  IF p_organization IS NULL OR NOT becomuna_auth.generation_actor_permission_valid(
    v_actor,p_organization,'execute_generation_provider') THEN
    RAISE EXCEPTION 'generation command unavailable' USING ERRCODE='42501';
  END IF;
  RETURN v_actor;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.generation_execution_rights_valid(p_execution uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(
    SELECT 1 FROM public.generation_executions e
    JOIN public.assets a ON a.id=e.source_asset_id AND a.owner_id=e.organization_id AND a.digest=e.source_digest
    JOIN public.asset_rights_grants g ON g.id=e.rights_grant_id AND g.asset_id=a.id
      AND g.grantee_id=e.organization_id AND g.purpose='instruction' AND g.revoked_at IS NULL
      AND g.valid_from<=statement_timestamp() AND (g.valid_to IS NULL OR g.valid_to>statement_timestamp())
    JOIN public.persons p ON p.id=e.actor_id AND p.status='active'
    JOIN public.organizations o ON o.id=e.organization_id AND o.status='active'
    WHERE e.id=p_execution AND e.revoked_at IS NULL AND e.expires_at>statement_timestamp()
      AND becomuna_auth.generation_actor_permission_valid(e.actor_id,e.organization_id,'execute_generation_provider'))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.generation_dependencies_ready(p_run uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT NOT EXISTS(
    SELECT 1 FROM public.generation_run_dependencies d
    JOIN public.generation_runs target ON target.id=d.depends_on_run_id
      AND target.organization_id=d.organization_id
    WHERE d.run_id=p_run AND (target.work_state<>'accepted'
      OR target.output_digest IS DISTINCT FROM d.required_output_digest))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.configure_generation_provider_model(
  p_id uuid,p_connection uuid,p_requested_model text,p_actual_models text[],
  p_adapter_version text,p_configuration_revision text,p_output_profiles text[],
  p_execution_modes text[],p_destination text,p_regions text[],p_platform_approved boolean,
  p_active boolean,p_health_state text,p_health_checked_at timestamptz,
  p_maximum_output_tokens integer,p_maximum_context_characters integer,
  p_model_concurrency_limit integer,p_preference integer,p_price_revision text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_connection public.provider_connections%ROWTYPE; v_id uuid;
BEGIN
  IF p_id IS NULL OR p_connection IS NULL OR p_requested_model IS NULL
    OR length(btrim(p_requested_model)) NOT BETWEEN 1 AND 200
    OR NOT becomuna_auth.generation_text_array_valid(p_actual_models,NULL,1,20)
    OR NOT p_requested_model=ANY(p_actual_models)
    OR p_adapter_version IS NULL OR p_adapter_version !~ '^[A-Za-z0-9_./-]{1,80}$'
    OR p_configuration_revision IS NULL OR p_configuration_revision !~ '^[A-Za-z0-9_.-]{1,80}$'
    OR p_price_revision IS NULL OR p_price_revision !~ '^[A-Za-z0-9_.-]{1,80}$'
    OR NOT becomuna_auth.generation_text_array_valid(p_output_profiles,ARRAY['knowledge/v1','instruction-spec/v1'],1,20)
    OR NOT becomuna_auth.generation_text_array_valid(p_execution_modes,ARRAY['synchronous','asynchronous','streaming'],1,3)
    OR NOT becomuna_auth.generation_text_array_valid(p_regions,NULL,1,50)
    OR EXISTS(SELECT 1 FROM unnest(p_regions) r(region) WHERE region !~ '^[A-Za-z0-9_-]{1,80}$')
    OR p_destination IS NULL OR p_destination !~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?$'
    OR NULLIF(substring(p_destination FROM ':([0-9]+)$'),'')::integer>65535
    OR p_health_state IS NULL OR p_health_state NOT IN ('unknown','healthy','unavailable')
    OR (p_health_state='healthy')<>(p_health_checked_at IS NOT NULL)
    OR p_maximum_output_tokens IS NULL OR p_maximum_output_tokens NOT BETWEEN 1 AND 1000000
    OR p_maximum_context_characters IS NULL OR p_maximum_context_characters NOT BETWEEN 1 AND 100000000
    OR p_model_concurrency_limit IS NULL OR p_model_concurrency_limit NOT BETWEEN 1 AND 10000
    OR p_preference IS NULL OR p_preference NOT BETWEEN -1000000 AND 1000000
    OR p_platform_approved IS NULL OR p_active IS NULL THEN
    RAISE EXCEPTION 'invalid generation provider policy' USING ERRCODE='23514';
  END IF;
  SELECT c.* INTO v_connection FROM public.provider_connections c WHERE c.id=p_connection FOR UPDATE;
  IF NOT FOUND OR v_connection.provider NOT IN ('gloo','openai')
    OR v_connection.generation_policy_revision IS NULL THEN
    RAISE EXCEPTION 'generation connection unavailable' USING ERRCODE='42501';
  END IF;
  IF p_active AND (NOT p_platform_approved OR p_health_state<>'healthy'
    OR p_health_checked_at<=statement_timestamp()-interval '5 minutes'
    OR v_connection.state<>'active' OR v_connection.revoked_at IS NOT NULL
    OR v_connection.credential_reference='fixture-only') THEN
    RAISE EXCEPTION 'generation provider is not eligible for activation' USING ERRCODE='42501';
  END IF;
  INSERT INTO public.generation_provider_models(
    id,organization_id,connection_id,requested_model,accepted_actual_models,adapter_version,
    configuration_revision,output_profiles,execution_modes,destination,regions,platform_approved,
    active,health_state,health_checked_at,maximum_output_tokens,maximum_context_characters,
    model_concurrency_limit,preference,price_revision)
  VALUES(p_id,v_connection.owner_id,p_connection,p_requested_model,p_actual_models,p_adapter_version,
    p_configuration_revision,p_output_profiles,p_execution_modes,p_destination,p_regions,p_platform_approved,
    p_active,p_health_state,p_health_checked_at,p_maximum_output_tokens,p_maximum_context_characters,
    p_model_concurrency_limit,p_preference,p_price_revision)
  ON CONFLICT(connection_id,requested_model) DO UPDATE SET
    accepted_actual_models=EXCLUDED.accepted_actual_models,adapter_version=EXCLUDED.adapter_version,
    configuration_revision=EXCLUDED.configuration_revision,output_profiles=EXCLUDED.output_profiles,
    execution_modes=EXCLUDED.execution_modes,destination=EXCLUDED.destination,regions=EXCLUDED.regions,
    platform_approved=EXCLUDED.platform_approved,active=EXCLUDED.active,health_state=EXCLUDED.health_state,
    health_checked_at=EXCLUDED.health_checked_at,maximum_output_tokens=EXCLUDED.maximum_output_tokens,
    maximum_context_characters=EXCLUDED.maximum_context_characters,
    model_concurrency_limit=EXCLUDED.model_concurrency_limit,preference=EXCLUDED.preference,
    price_revision=EXCLUDED.price_revision
  RETURNING id INTO v_id;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.provider_model_configured','generation_provider_model',v_id,clock_timestamp(),
    jsonb_build_object('connectionId',p_connection,'configurationRevision',p_configuration_revision,'active',p_active));
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.read_generation_provider_models(
  p_session uuid,p_token_digest text,p_organization uuid
) RETURNS TABLE(
  provider_model_id uuid,provider_id text,connection_id uuid,account_key text,requested_model text,
  accepted_actual_models text[],adapter_version text,configuration_revision text,destination text,regions text[],
  platform_approved boolean,active boolean,healthy boolean,credentials_configured boolean,
  output_profiles text[],execution_modes text[],maximum_output_tokens integer,maximum_context_characters integer,
  preference integer,price_revision text,policy_revision text
) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_generation_actor(p_session,p_token_digest,p_organization);
  RETURN QUERY
  SELECT m.id,c.provider,c.id,c.account_key,m.requested_model,m.accepted_actual_models,m.adapter_version,
    m.configuration_revision,m.destination,m.regions,m.platform_approved,
    m.active AND c.state='active' AND c.revoked_at IS NULL,
    m.health_state='healthy' AND m.health_checked_at>statement_timestamp()-interval '5 minutes',
    NULLIF(btrim(c.credential_reference),'') IS NOT NULL AND c.credential_reference<>'fixture-only',
    m.output_profiles,m.execution_modes,m.maximum_output_tokens,m.maximum_context_characters,
    m.preference,m.price_revision,c.generation_policy_revision
  FROM public.generation_provider_models m
  JOIN public.provider_connections c ON c.id=m.connection_id AND c.owner_id=m.organization_id
  WHERE m.organization_id=p_organization
  ORDER BY m.preference,m.id;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.admit_generation_run(
  p_session uuid,p_token_digest text,p_run uuid,p_execution uuid,p_operation_key text,
  p_organization uuid,p_budget uuid,p_parent_run uuid,p_job_type text,p_job_version text,
  p_input_digest text,p_contract_digest text,p_authorization_digest text,p_policy_revision text,
  p_output_profile text,p_maximum_output_tokens integer,p_minimum_context_characters integer,
  p_organization_concurrency_limit integer,p_organization_backlog_limit integer,
  p_execution_mode text,p_lane text,p_priority integer,p_ready_at timestamptz,
  p_deadline_at timestamptz,p_maximum_attempts integer,p_source_asset uuid,p_source_digest text,
  p_rights_grant uuid,p_provider_model uuid,p_request_digest text,p_expires_at timestamptz,
  p_reserved_micros bigint,p_route_policy_revision text,p_route_evidence jsonb,p_dependencies jsonb
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid; v_model public.generation_provider_models%ROWTYPE;
  v_connection public.provider_connections%ROWTYPE; v_existing public.generation_executions%ROWTYPE;
  v_run public.generation_runs%ROWTYPE; v_dependency jsonb; v_target uuid; v_digest text;
  v_supplied jsonb; v_recorded jsonb; v_expected_profile text;
BEGIN
  v_actor:=becomuna_auth.require_generation_actor(p_session,p_token_digest,p_organization);
  IF p_job_type NOT IN ('knowledge.enrichment','instruction.design') OR p_job_version<>'v1' THEN
    RAISE EXCEPTION 'unknown generation job' USING ERRCODE='23514';
  END IF;
  v_expected_profile:=CASE p_job_type WHEN 'knowledge.enrichment' THEN 'knowledge/v1' ELSE 'instruction-spec/v1' END;
  IF p_run IS NULL OR p_execution IS NULL OR p_operation_key IS NULL
    OR p_operation_key !~ '^[A-Za-z0-9_-]{1,128}$' OR p_budget IS NULL
    OR p_input_digest !~ '^[a-f0-9]{64}$' OR p_contract_digest !~ '^[a-f0-9]{64}$'
    OR p_authorization_digest !~ '^[a-f0-9]{64}$' OR p_request_digest !~ '^[a-f0-9]{64}$'
    OR p_source_digest !~ '^[a-f0-9]{64}$' OR p_policy_revision !~ '^[A-Za-z0-9_.-]{1,80}$'
    OR p_route_policy_revision !~ '^[A-Za-z0-9_.-]{1,80}$'
    OR p_output_profile IS DISTINCT FROM v_expected_profile OR p_execution_mode<>'synchronous' OR p_lane<>'standard'
    OR p_maximum_output_tokens NOT BETWEEN 1 AND 4000 OR p_minimum_context_characters<>16000
    OR p_organization_concurrency_limit NOT BETWEEN 1 AND 10000
    OR p_organization_backlog_limit NOT BETWEEN 1 AND 1000000
    OR p_priority NOT BETWEEN -1000 AND 1000 OR p_ready_at IS NULL
    OR (p_deadline_at IS NOT NULL AND p_deadline_at<=p_ready_at)
    OR p_maximum_attempts NOT BETWEEN 1 AND 100 OR p_expires_at IS NULL OR p_expires_at<=statement_timestamp()
    OR p_reserved_micros NOT BETWEEN 0 AND 9007199254740991
    OR NOT becomuna_auth.generation_route_evidence_valid(p_route_evidence)
    OR p_dependencies IS NULL OR jsonb_typeof(p_dependencies)<>'array'
    OR jsonb_array_length(p_dependencies)>100 THEN
    RAISE EXCEPTION 'invalid generation admission' USING ERRCODE='23514';
  END IF;
  FOR v_dependency IN SELECT value FROM jsonb_array_elements(p_dependencies) LOOP
    IF jsonb_typeof(v_dependency)<>'object'
      OR NOT (v_dependency ?& ARRAY['runId','requiredOutputDigest'])
      OR (SELECT count(*) FROM jsonb_object_keys(v_dependency))<>2
      OR v_dependency->>'requiredOutputDigest' !~ '^[a-f0-9]{64}$' THEN
      RAISE EXCEPTION 'invalid generation dependency' USING ERRCODE='23514';
    END IF;
    BEGIN v_target:=(v_dependency->>'runId')::uuid;
    EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'invalid generation dependency' USING ERRCODE='23514'; END;
    IF v_target=p_run THEN RAISE EXCEPTION 'generation dependency cycle' USING ERRCODE='23514'; END IF;
  END LOOP;
  IF (SELECT count(*) FROM jsonb_array_elements(p_dependencies))<>
    (SELECT count(DISTINCT value->>'runId') FROM jsonb_array_elements(p_dependencies)) THEN
    RAISE EXCEPTION 'duplicate generation dependency' USING ERRCODE='23514';
  END IF;
  SELECT jsonb_agg(jsonb_build_object('runId',value->>'runId','requiredOutputDigest',value->>'requiredOutputDigest')
    ORDER BY value->>'runId') INTO v_supplied FROM jsonb_array_elements(p_dependencies);

  SELECT e.* INTO v_existing FROM public.generation_executions e
  WHERE e.operation_key=p_operation_key OR e.id=p_execution OR e.run_id=p_run;
  IF FOUND THEN
    SELECT r.* INTO v_run FROM public.generation_runs r WHERE r.id=v_existing.run_id;
    SELECT m.* INTO v_model FROM public.generation_provider_models m
    WHERE m.connection_id=v_existing.connection_id AND m.requested_model=v_existing.requested_model;
    SELECT jsonb_agg(jsonb_build_object('runId',d.depends_on_run_id,'requiredOutputDigest',d.required_output_digest)
      ORDER BY d.depends_on_run_id) INTO v_recorded FROM public.generation_run_dependencies d WHERE d.run_id=v_existing.run_id;
    IF v_existing.id=p_execution AND v_existing.run_id=p_run AND v_existing.organization_id=p_organization
      AND v_existing.budget_id=p_budget AND v_existing.actor_id=v_actor
      AND v_existing.source_asset_id=p_source_asset AND v_existing.source_digest=p_source_digest
      AND v_existing.rights_grant_id=p_rights_grant AND v_existing.connection_id=v_model.connection_id
      AND v_existing.provider_id=(SELECT c.provider FROM public.provider_connections c WHERE c.id=v_model.connection_id)
      AND v_existing.requested_model=(SELECT requested_model FROM public.generation_provider_models WHERE id=p_provider_model)
      AND v_existing.request_digest=p_request_digest AND v_existing.expires_at=p_expires_at
      AND v_existing.reserved_micros=p_reserved_micros AND v_existing.route_sequence=0
      AND v_existing.route_policy_revision=p_route_policy_revision AND v_existing.route_evidence=p_route_evidence
      AND v_run.parent_run_id IS NOT DISTINCT FROM p_parent_run AND v_run.job_type=p_job_type
      AND v_run.job_version=p_job_version AND v_run.input_digest=p_input_digest
      AND v_run.contract_digest=p_contract_digest AND v_run.authorization_digest=p_authorization_digest
      AND v_run.policy_revision=p_policy_revision AND v_run.output_profile=p_output_profile
      AND v_run.maximum_output_tokens=p_maximum_output_tokens
      AND v_run.minimum_context_characters=p_minimum_context_characters
      AND v_run.organization_concurrency_limit=p_organization_concurrency_limit
      AND v_run.organization_backlog_limit=p_organization_backlog_limit
      AND v_run.execution_mode=p_execution_mode AND v_run.lane=p_lane AND v_run.priority=p_priority
      AND v_run.ready_at=p_ready_at AND v_run.deadline_at IS NOT DISTINCT FROM p_deadline_at
      AND v_run.maximum_attempts=p_maximum_attempts AND v_model.id=p_provider_model
      AND v_recorded IS NOT DISTINCT FROM v_supplied THEN RETURN p_run; END IF;
    RAISE EXCEPTION 'generation admission conflict' USING ERRCODE='40001';
  END IF;

  SELECT m.connection_id INTO v_target FROM public.generation_provider_models m
  WHERE m.id=p_provider_model AND m.organization_id=p_organization;
  IF NOT FOUND THEN RAISE EXCEPTION 'generation route unavailable' USING ERRCODE='42501'; END IF;
  IF p_parent_run IS NOT NULL THEN
    PERFORM 1 FROM public.generation_runs r WHERE r.id=p_parent_run AND r.organization_id=p_organization FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'generation parent unavailable' USING ERRCODE='42501'; END IF;
  END IF;
  PERFORM 1 FROM public.generation_runs r
  WHERE r.id IN (SELECT (value->>'runId')::uuid FROM jsonb_array_elements(p_dependencies))
    AND r.organization_id=p_organization ORDER BY r.id FOR UPDATE;
  IF (SELECT count(*) FROM public.generation_runs r WHERE r.id IN
    (SELECT (value->>'runId')::uuid FROM jsonb_array_elements(p_dependencies)) AND r.organization_id=p_organization)
    <>jsonb_array_length(p_dependencies) THEN
    RAISE EXCEPTION 'generation dependency unavailable' USING ERRCODE='42501';
  END IF;
  IF EXISTS(SELECT 1 FROM public.generation_run_dependencies d WHERE d.run_id=p_run OR d.depends_on_run_id=p_run) THEN
    RAISE EXCEPTION 'generation dependency cycle' USING ERRCODE='23514';
  END IF;

  SELECT c.* INTO v_connection FROM public.provider_connections c WHERE c.id=v_target FOR UPDATE;
  SELECT m.* INTO v_model FROM public.generation_provider_models m WHERE m.id=p_provider_model FOR UPDATE;
  IF v_connection.owner_id<>p_organization OR v_connection.provider NOT IN ('gloo','openai')
    OR v_connection.state<>'active' OR v_connection.revoked_at IS NOT NULL
    OR v_connection.credential_reference='fixture-only'
    OR v_connection.generation_policy_revision IS DISTINCT FROM p_policy_revision
    OR NOT v_model.active OR NOT v_model.platform_approved OR v_model.health_state<>'healthy'
    OR v_model.health_checked_at<=statement_timestamp()-interval '5 minutes'
    OR NOT p_output_profile=ANY(v_model.output_profiles) OR NOT p_execution_mode=ANY(v_model.execution_modes)
    OR p_maximum_output_tokens>v_model.maximum_output_tokens
    OR p_minimum_context_characters>v_model.maximum_context_characters THEN
    RAISE EXCEPTION 'generation route unavailable' USING ERRCODE='42501';
  END IF;
  PERFORM 1 FROM public.generation_budgets b WHERE b.organization_id=p_organization ORDER BY b.id FOR UPDATE;
  PERFORM 1 FROM public.generation_budgets b WHERE b.id=p_budget AND b.organization_id=p_organization FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'generation budget unavailable' USING ERRCODE='42501'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.assets a JOIN public.asset_rights_grants g
    ON g.asset_id=a.id AND g.id=p_rights_grant AND g.grantee_id=p_organization AND g.purpose='instruction'
    AND g.revoked_at IS NULL AND g.valid_from<=statement_timestamp()
    AND (g.valid_to IS NULL OR g.valid_to>statement_timestamp())
    WHERE a.id=p_source_asset AND a.owner_id=p_organization AND a.digest=p_source_digest) THEN
    RAISE EXCEPTION 'generation source rights denied' USING ERRCODE='42501';
  END IF;
  IF (SELECT count(*) FROM public.generation_runs r WHERE r.organization_id=p_organization
    AND r.work_state IN ('queued','leased','submitted','reconciling','validating'))>=p_organization_backlog_limit
    OR (SELECT count(*) FROM public.generation_runs r JOIN public.generation_executions e ON e.run_id=r.id
      AND e.route_sequence=(SELECT max(x.route_sequence) FROM public.generation_executions x WHERE x.run_id=r.id)
      WHERE e.connection_id=v_connection.id AND r.work_state IN ('queued','leased','submitted','reconciling','validating'))
      >=v_connection.generation_backlog_limit THEN
    RAISE EXCEPTION 'generation backlog exhausted' USING ERRCODE='42501';
  END IF;
  UPDATE public.generation_budgets b SET reserved_micros=b.reserved_micros+p_reserved_micros
  WHERE b.id=p_budget AND p_reserved_micros<=b.limit_micros-b.committed_micros-b.reserved_micros;
  IF NOT FOUND THEN RAISE EXCEPTION 'generation budget exhausted' USING ERRCODE='42501'; END IF;
  INSERT INTO public.generation_runs(
    id,organization_id,actor_id,parent_run_id,contract_kind,job_type,job_version,input_digest,
    contract_digest,authorization_digest,policy_revision,output_profile,maximum_output_tokens,
    minimum_context_characters,organization_concurrency_limit,organization_backlog_limit,
    execution_mode,lane,priority,ready_at,deadline_at,maximum_attempts)
  VALUES(p_run,p_organization,v_actor,p_parent_run,'typed',p_job_type,p_job_version,p_input_digest,
    p_contract_digest,p_authorization_digest,p_policy_revision,p_output_profile,p_maximum_output_tokens,
    p_minimum_context_characters,p_organization_concurrency_limit,p_organization_backlog_limit,
    p_execution_mode,p_lane,p_priority,p_ready_at,p_deadline_at,p_maximum_attempts);
  INSERT INTO public.generation_run_dependencies(id,organization_id,run_id,depends_on_run_id,required_output_digest)
  SELECT gen_random_uuid(),p_organization,p_run,(value->>'runId')::uuid,value->>'requiredOutputDigest'
  FROM jsonb_array_elements(p_dependencies);
  INSERT INTO public.generation_executions(
    id,operation_key,organization_id,budget_id,actor_id,source_asset_id,source_digest,rights_grant_id,
    connection_id,request_digest,configuration_revision,expires_at,reserved_micros,run_id,provider_id,
    requested_model,adapter_version,route_policy_revision,route_evidence)
  VALUES(p_execution,p_operation_key,p_organization,p_budget,v_actor,p_source_asset,p_source_digest,p_rights_grant,
    v_connection.id,p_request_digest,v_model.configuration_revision,p_expires_at,p_reserved_micros,p_run,
    v_connection.provider,v_model.requested_model,v_model.adapter_version,p_route_policy_revision,p_route_evidence);
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.run_admitted','generation_run',p_run,clock_timestamp(),
    jsonb_build_object('executionId',p_execution,'operationKey',p_operation_key,'requestDigest',p_request_digest));
  RETURN p_run;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.generation_text_array_valid(text[],text[],integer,integer) FROM PUBLIC,becomuna_app,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.generation_route_evidence_valid(jsonb) FROM PUBLIC,becomuna_app,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.generation_actor_permission_valid(uuid,uuid,text) FROM PUBLIC,becomuna_app,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.require_generation_actor(uuid,text,uuid) FROM PUBLIC,becomuna_app,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.generation_execution_rights_valid(uuid) FROM PUBLIC,becomuna_app,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.generation_dependencies_ready(uuid) FROM PUBLIC,becomuna_app,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.configure_generation_provider_model(uuid,uuid,text,text[],text,text,text[],text[],text,text[],boolean,boolean,text,timestamptz,integer,integer,integer,integer,text) FROM PUBLIC,becomuna_app,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.read_generation_provider_models(uuid,text,uuid) FROM PUBLIC,becomuna_generation_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_generation_provider_models(uuid,text,uuid) TO becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.admit_generation_run(uuid,text,uuid,uuid,text,uuid,uuid,uuid,text,text,text,text,text,text,text,integer,integer,integer,integer,text,text,integer,timestamptz,timestamptz,integer,uuid,text,uuid,uuid,text,timestamptz,bigint,text,jsonb,jsonb) FROM PUBLIC,becomuna_generation_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.admit_generation_run(uuid,text,uuid,uuid,text,uuid,uuid,uuid,text,text,text,text,text,text,text,integer,integer,integer,integer,text,text,integer,timestamptz,timestamptz,integer,uuid,text,uuid,uuid,text,timestamptz,bigint,text,jsonb,jsonb) TO becomuna_app;


CREATE OR REPLACE FUNCTION becomuna_auth.claim_generation_run(
  p_worker text,p_limit integer,p_lease_seconds integer,p_operation_key text DEFAULT NULL
) RETURNS TABLE(
  run_id uuid,attempt_id uuid,execution_id uuid,operation_key text,request_digest text,
  configuration_revision text,lease_generation bigint,run_revision integer,reserved_micros bigint,
  provider_id text,connection_id uuid,account_key text,requested_model text,adapter_version text,
  destination text,job_type text,job_version text,input_digest text,contract_digest text,
  output_profile text,execution_mode text,attempt_number integer
) LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_candidate record; v_run public.generation_runs%ROWTYPE;
  v_execution public.generation_executions%ROWTYPE; v_connection public.provider_connections%ROWTYPE;
  v_model public.generation_provider_models%ROWTYPE; v_attempt uuid; v_attempt_number integer;
  v_lease_generation bigint; v_started timestamptz; v_expires timestamptz;
  v_claimed integer:=0; v_scanned integer:=0; v_active integer; v_capacity integer;
  v_reason text;
BEGIN
  IF p_worker IS NULL OR p_worker !~ '^[A-Za-z0-9_.:-]{1,128}$'
    OR p_limit NOT BETWEEN 1 AND 20 OR p_lease_seconds NOT BETWEEN 1 AND 900
    OR (p_operation_key IS NOT NULL AND p_operation_key !~ '^[A-Za-z0-9_-]{1,128}$') THEN
    RAISE EXCEPTION 'invalid generation claim' USING ERRCODE='23514';
  END IF;
  FOR v_candidate IN
    SELECT r.id FROM public.generation_runs r
    WHERE r.contract_kind='typed' AND r.work_state='queued' AND r.ready_at<=statement_timestamp()
      AND r.cancellation_requested_at IS NULL
      AND (p_operation_key IS NULL OR EXISTS(
        SELECT 1 FROM public.generation_executions target
        WHERE target.run_id=r.id AND target.operation_key=p_operation_key
          AND target.route_sequence=(SELECT max(latest.route_sequence) FROM public.generation_executions latest WHERE latest.run_id=r.id)))
    ORDER BY r.priority DESC,r.deadline_at NULLS LAST,r.created_at,r.id
    FOR UPDATE SKIP LOCKED
  LOOP
    v_scanned:=v_scanned+1;
    EXIT WHEN v_scanned>100;
    SELECT r.* INTO v_run FROM public.generation_runs r WHERE r.id=v_candidate.id;
    SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.run_id=v_run.id
      ORDER BY e.route_sequence DESC LIMIT 1;
    IF NOT FOUND THEN CONTINUE; END IF;
    SELECT m.id INTO v_attempt FROM public.generation_provider_models m
    WHERE m.connection_id=v_execution.connection_id AND m.requested_model=v_execution.requested_model
      AND m.organization_id=v_run.organization_id;
    IF NOT FOUND THEN
      UPDATE public.generation_runs r SET work_state='blocked',revision=r.revision+1,disposition_code='route_unavailable'
      WHERE r.id=v_run.id;
      CONTINUE;
    END IF;
    SELECT c.* INTO v_connection FROM public.provider_connections c WHERE c.id=v_execution.connection_id FOR UPDATE;
    SELECT m.* INTO v_model FROM public.generation_provider_models m WHERE m.id=v_attempt FOR UPDATE;
    PERFORM 1 FROM public.generation_budgets b WHERE b.organization_id=v_run.organization_id ORDER BY b.id FOR UPDATE;
    SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.id=v_execution.id FOR UPDATE;
    v_attempt:=NULL;
    v_reason:=NULL;
    IF v_run.work_state<>'queued' OR v_run.ready_at>statement_timestamp()
      OR v_run.cancellation_requested_at IS NOT NULL OR v_execution.state<>'reserved' THEN CONTINUE; END IF;
    IF v_run.deadline_at IS NOT NULL AND v_run.deadline_at<=statement_timestamp() THEN
      v_reason:='deadline_exceeded';
    ELSIF (SELECT count(*) FROM public.generation_execution_attempts a WHERE a.run_id=v_run.id)>=v_run.maximum_attempts THEN
      v_reason:='attempts_exhausted';
    ELSIF NOT becomuna_auth.generation_execution_rights_valid(v_execution.id) THEN
      v_reason:='rights_unavailable';
    ELSIF v_connection.owner_id<>v_run.organization_id OR v_connection.provider<>v_execution.provider_id
      OR v_connection.provider NOT IN ('gloo','openai') OR v_connection.state<>'active'
      OR v_connection.revoked_at IS NOT NULL OR v_connection.credential_reference='fixture-only'
      OR v_connection.generation_policy_revision IS DISTINCT FROM v_run.policy_revision
      OR NOT v_model.active OR NOT v_model.platform_approved OR v_model.health_state<>'healthy'
      OR v_model.health_checked_at<=statement_timestamp()-interval '5 minutes'
      OR v_model.configuration_revision<>v_execution.configuration_revision
      OR v_model.adapter_version<>v_execution.adapter_version
      OR NOT v_run.output_profile=ANY(v_model.output_profiles)
      OR NOT v_run.execution_mode=ANY(v_model.execution_modes)
      OR v_run.maximum_output_tokens>v_model.maximum_output_tokens
      OR v_run.minimum_context_characters>v_model.maximum_context_characters THEN
      v_reason:='route_unavailable';
    ELSIF NOT becomuna_auth.generation_dependencies_ready(v_run.id) THEN
      IF EXISTS(SELECT 1 FROM public.generation_run_dependencies d
        JOIN public.generation_runs target ON target.id=d.depends_on_run_id
        WHERE d.run_id=v_run.id AND (target.work_state IN ('failed','cancelled','blocked')
          OR (target.work_state='accepted' AND target.output_digest IS DISTINCT FROM d.required_output_digest))) THEN
        v_reason:='dependency_unavailable';
      ELSE
        CONTINUE;
      END IF;
    END IF;
    IF v_reason IS NOT NULL THEN
      IF v_reason IN ('deadline_exceeded','attempts_exhausted') AND v_execution.state='reserved' THEN
        UPDATE public.generation_budgets b SET reserved_micros=b.reserved_micros-v_execution.reserved_micros
        WHERE b.id=v_execution.budget_id AND b.reserved_micros>=v_execution.reserved_micros;
        IF NOT FOUND THEN RAISE EXCEPTION 'generation reservation readback mismatch' USING ERRCODE='40001'; END IF;
        UPDATE public.generation_executions e SET state='cancelled',actual_micros=0,revision=e.revision+1
        WHERE e.id=v_execution.id;
      END IF;
      UPDATE public.generation_runs r SET work_state=CASE WHEN v_reason IN ('deadline_exceeded','attempts_exhausted')
        THEN 'failed' ELSE 'blocked' END,finished_at=CASE WHEN v_reason IN ('deadline_exceeded','attempts_exhausted')
        THEN clock_timestamp() ELSE r.finished_at END,disposition_code=v_reason,revision=r.revision+1
      WHERE r.id=v_run.id;
      INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
      VALUES(gen_random_uuid(),'generation.run_unavailable','generation_run',v_run.id,clock_timestamp(),
        jsonb_build_object('reason',v_reason,'revision',v_run.revision+1));
      CONTINUE;
    END IF;

    SELECT count(*) INTO v_active FROM public.generation_runs r
    WHERE r.organization_id=v_run.organization_id AND r.lease_owner IS NOT NULL
      AND r.lease_expires_at>statement_timestamp();
    IF v_active>=v_run.organization_concurrency_limit THEN CONTINUE; END IF;
    SELECT count(DISTINCT r.id) INTO v_active FROM public.generation_runs r
    JOIN public.generation_execution_attempts a ON a.run_id=r.id AND a.ended_at IS NULL
    JOIN public.generation_executions e ON e.id=a.execution_id
    WHERE e.connection_id=v_connection.id AND r.lease_owner IS NOT NULL
      AND r.lease_expires_at>statement_timestamp();
    v_capacity:=v_connection.generation_concurrency_limit-CASE WHEN v_run.lane='interactive'
      THEN 0 ELSE v_connection.generation_interactive_reserved END;
    IF v_active>=v_capacity THEN CONTINUE; END IF;
    SELECT count(DISTINCT r.id) INTO v_active FROM public.generation_runs r
    JOIN public.generation_execution_attempts a ON a.run_id=r.id AND a.ended_at IS NULL
    JOIN public.generation_executions e ON e.id=a.execution_id
    WHERE e.connection_id=v_connection.id AND e.requested_model=v_model.requested_model
      AND r.lease_owner IS NOT NULL AND r.lease_expires_at>statement_timestamp();
    IF v_active>=v_model.model_concurrency_limit THEN CONTINUE; END IF;

    v_attempt_number:=(SELECT count(*)+1 FROM public.generation_execution_attempts a WHERE a.run_id=v_run.id);
    v_lease_generation:=v_run.lease_generation+1;
    v_attempt:=gen_random_uuid(); v_started:=clock_timestamp();
    v_expires:=v_started+make_interval(secs=>p_lease_seconds);
    INSERT INTO public.generation_execution_attempts(
      id,organization_id,run_id,execution_id,attempt_number,lease_generation,worker_id,
      started_at,lease_expires_at,state,provider_id,requested_model,adapter_version,configuration_revision)
    VALUES(v_attempt,v_run.organization_id,v_run.id,v_execution.id,v_attempt_number,v_lease_generation,
      p_worker,v_started,v_expires,'claimed',v_execution.provider_id,v_execution.requested_model,
      v_execution.adapter_version,v_execution.configuration_revision);
    UPDATE public.generation_runs r SET work_state='leased',lease_owner=p_worker,
      lease_generation=v_lease_generation,lease_expires_at=v_expires,revision=r.revision+1
    WHERE r.id=v_run.id;
    INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
    VALUES(gen_random_uuid(),'generation.run_leased','generation_run',v_run.id,clock_timestamp(),
      jsonb_build_object('attemptId',v_attempt,'leaseGeneration',v_lease_generation,'revision',v_run.revision+1));

    run_id:=v_run.id; attempt_id:=v_attempt; execution_id:=v_execution.id;
    operation_key:=v_execution.operation_key; request_digest:=v_execution.request_digest;
    configuration_revision:=v_execution.configuration_revision; lease_generation:=v_lease_generation;
    run_revision:=v_run.revision+1; reserved_micros:=v_execution.reserved_micros;
    provider_id:=v_execution.provider_id; connection_id:=v_connection.id; account_key:=v_connection.account_key;
    requested_model:=v_execution.requested_model; adapter_version:=v_execution.adapter_version;
    destination:=v_model.destination; job_type:=v_run.job_type; job_version:=v_run.job_version;
    input_digest:=v_run.input_digest; contract_digest:=v_run.contract_digest;
    output_profile:=v_run.output_profile; execution_mode:=v_run.execution_mode;
    attempt_number:=v_attempt_number;
    RETURN NEXT;
    v_claimed:=v_claimed+1;
    EXIT WHEN v_claimed>=p_limit;
  END LOOP;
  RETURN;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.begin_generation_attempt(
  p_run uuid,p_attempt uuid,p_worker text,p_lease_generation bigint,p_run_revision integer
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_run public.generation_runs%ROWTYPE; v_execution public.generation_executions%ROWTYPE;
  v_attempt public.generation_execution_attempts%ROWTYPE; v_connection public.provider_connections%ROWTYPE;
  v_model public.generation_provider_models%ROWTYPE;
BEGIN
  SELECT r.* INTO v_run FROM public.generation_runs r WHERE r.id=p_run FOR UPDATE;
  IF NOT FOUND OR v_run.contract_kind<>'typed' THEN RAISE EXCEPTION 'generation attempt unavailable' USING ERRCODE='42501'; END IF;
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.run_id=p_run
    ORDER BY e.route_sequence DESC LIMIT 1;
  SELECT c.* INTO v_connection FROM public.provider_connections c WHERE c.id=v_execution.connection_id FOR UPDATE;
  SELECT m.* INTO v_model FROM public.generation_provider_models m
  WHERE m.connection_id=v_execution.connection_id AND m.requested_model=v_execution.requested_model FOR UPDATE;
  IF v_connection.id IS NULL OR v_model.id IS NULL THEN
    RAISE EXCEPTION 'generation attempt route unavailable' USING ERRCODE='40001';
  END IF;
  PERFORM 1 FROM public.generation_budgets b WHERE b.organization_id=v_run.organization_id ORDER BY b.id FOR UPDATE;
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.id=v_execution.id FOR UPDATE;
  SELECT a.* INTO v_attempt FROM public.generation_execution_attempts a WHERE a.id=p_attempt AND a.run_id=p_run FOR UPDATE;
  IF NOT FOUND OR v_run.revision IS DISTINCT FROM p_run_revision
    OR v_run.lease_generation IS DISTINCT FROM p_lease_generation OR v_run.lease_owner IS DISTINCT FROM p_worker
    OR v_attempt.lease_generation IS DISTINCT FROM p_lease_generation OR v_attempt.worker_id IS DISTINCT FROM p_worker
    OR v_attempt.ended_at IS NOT NULL OR v_attempt.state<>'claimed' OR v_run.work_state<>'leased'
    OR v_run.lease_expires_at<=statement_timestamp() OR v_run.cancellation_requested_at IS NOT NULL
    OR (v_run.deadline_at IS NOT NULL AND v_run.deadline_at<=statement_timestamp())
    OR v_execution.state<>'reserved' OR v_execution.id<>v_attempt.execution_id
    OR NOT becomuna_auth.generation_execution_rights_valid(v_execution.id)
    OR NOT becomuna_auth.generation_dependencies_ready(p_run)
    OR v_connection.state<>'active' OR v_connection.revoked_at IS NOT NULL
    OR v_connection.generation_policy_revision IS DISTINCT FROM v_run.policy_revision
    OR NOT v_model.active OR NOT v_model.platform_approved OR v_model.health_state<>'healthy'
    OR v_model.health_checked_at<=statement_timestamp()-interval '5 minutes'
    OR v_model.configuration_revision<>v_execution.configuration_revision
    OR v_model.adapter_version<>v_execution.adapter_version THEN
    RAISE EXCEPTION 'generation attempt fence rejected' USING ERRCODE='40001';
  END IF;
  UPDATE public.generation_executions e SET state='submitted',revision=e.revision+1 WHERE e.id=v_execution.id;
  UPDATE public.generation_execution_attempts a SET state='submitted',submitted_at=clock_timestamp() WHERE a.id=p_attempt;
  UPDATE public.generation_runs r SET work_state='submitted',revision=r.revision+1 WHERE r.id=p_run;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.attempt_began','generation_run',p_run,clock_timestamp(),
    jsonb_build_object('attemptId',p_attempt,'executionId',v_execution.id,'leaseGeneration',p_lease_generation,
      'executionRevision',v_execution.revision+1,'runRevision',v_run.revision+1));
  RETURN v_execution.revision+1;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.renew_generation_run_lease(
  p_run uuid,p_attempt uuid,p_worker text,p_lease_generation bigint,p_run_revision integer,
  p_lease_seconds integer
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_run public.generation_runs%ROWTYPE; v_attempt public.generation_execution_attempts%ROWTYPE;
  v_expires timestamptz;
BEGIN
  IF p_lease_seconds NOT BETWEEN 1 AND 900 THEN RAISE EXCEPTION 'invalid generation lease' USING ERRCODE='23514'; END IF;
  SELECT r.* INTO v_run FROM public.generation_runs r WHERE r.id=p_run FOR UPDATE;
  SELECT a.* INTO v_attempt FROM public.generation_execution_attempts a WHERE a.id=p_attempt AND a.run_id=p_run FOR UPDATE;
  IF NOT FOUND OR v_run.contract_kind<>'typed' OR v_run.revision IS DISTINCT FROM p_run_revision
    OR v_run.lease_generation IS DISTINCT FROM p_lease_generation OR v_run.lease_owner IS DISTINCT FROM p_worker
    OR v_attempt.lease_generation IS DISTINCT FROM p_lease_generation OR v_attempt.worker_id IS DISTINCT FROM p_worker
    OR v_attempt.ended_at IS NOT NULL OR v_attempt.state NOT IN ('claimed','submitted','receipted')
    OR v_run.work_state NOT IN ('leased','submitted','validating')
    OR v_run.lease_expires_at<=statement_timestamp() OR v_run.cancellation_requested_at IS NOT NULL
    OR (v_run.deadline_at IS NOT NULL AND v_run.deadline_at<=statement_timestamp()) THEN
    RAISE EXCEPTION 'generation lease fence rejected' USING ERRCODE='40001';
  END IF;
  v_expires:=clock_timestamp()+make_interval(secs=>p_lease_seconds);
  IF v_run.deadline_at IS NOT NULL THEN v_expires:=LEAST(v_expires,v_run.deadline_at); END IF;
  UPDATE public.generation_execution_attempts a SET lease_expires_at=v_expires WHERE a.id=p_attempt;
  UPDATE public.generation_runs r SET lease_expires_at=v_expires,revision=r.revision+1 WHERE r.id=p_run;
  RETURN v_run.revision+1;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.claim_generation_run(text,integer,integer,text) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.begin_generation_attempt(uuid,uuid,text,bigint,integer) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.renew_generation_run_lease(uuid,uuid,text,bigint,integer,integer) FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.claim_generation_run(text,integer,integer,text) TO becomuna_generation_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.begin_generation_attempt(uuid,uuid,text,bigint,integer) TO becomuna_generation_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.renew_generation_run_lease(uuid,uuid,text,bigint,integer,integer) TO becomuna_generation_worker;


CREATE OR REPLACE FUNCTION becomuna_auth.record_generation_attempt_receipt(
  p_run uuid,p_attempt uuid,p_worker text,p_lease_generation bigint,p_run_revision integer,
  p_operation_key text,p_request_digest text,p_configuration_revision text,
  p_provider_reference text,p_actual_model text,p_price_revision text,p_usage_status text,
  p_input_tokens bigint,p_output_tokens bigint,p_total_tokens bigint,p_artifact_digest text
) RETURNS TABLE(run_revision integer,execution_revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_run public.generation_runs%ROWTYPE; v_execution public.generation_executions%ROWTYPE;
  v_attempt public.generation_execution_attempts%ROWTYPE; v_model public.generation_provider_models%ROWTYPE;
BEGIN
  IF p_provider_reference IS NULL OR length(p_provider_reference) NOT BETWEEN 1 AND 500
    OR p_actual_model IS NULL OR length(p_actual_model) NOT BETWEEN 1 AND 200
    OR p_price_revision IS NULL OR p_price_revision !~ '^[A-Za-z0-9_.-]{1,80}$'
    OR p_artifact_digest IS NULL OR p_artifact_digest !~ '^[a-f0-9]{64}$'
    OR p_usage_status IS NULL OR p_usage_status NOT IN ('unknown','estimated','actual')
    OR (p_usage_status='unknown' AND num_nonnulls(p_input_tokens,p_output_tokens,p_total_tokens)<>0)
    OR (p_usage_status<>'unknown' AND (p_input_tokens NOT BETWEEN 0 AND 9007199254740991
      OR p_output_tokens NOT BETWEEN 0 AND 9007199254740991 OR p_total_tokens NOT BETWEEN 0 AND 9007199254740991
      OR p_total_tokens<>p_input_tokens+p_output_tokens)) THEN
    RAISE EXCEPTION 'invalid generation receipt' USING ERRCODE='23514';
  END IF;
  SELECT r.* INTO v_run FROM public.generation_runs r WHERE r.id=p_run FOR UPDATE;
  IF NOT FOUND OR v_run.contract_kind<>'typed' THEN RAISE EXCEPTION 'generation receipt unavailable' USING ERRCODE='42501'; END IF;
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.run_id=p_run ORDER BY e.route_sequence DESC LIMIT 1;
  PERFORM 1 FROM public.provider_connections c WHERE c.id=v_execution.connection_id FOR UPDATE;
  SELECT m.* INTO v_model FROM public.generation_provider_models m
  WHERE m.connection_id=v_execution.connection_id AND m.requested_model=v_execution.requested_model FOR UPDATE;
  PERFORM 1 FROM public.generation_budgets b WHERE b.organization_id=v_run.organization_id ORDER BY b.id FOR UPDATE;
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.id=v_execution.id FOR UPDATE;
  SELECT a.* INTO v_attempt FROM public.generation_execution_attempts a WHERE a.id=p_attempt AND a.run_id=p_run FOR UPDATE;
  IF FOUND AND v_run.work_state='validating' AND v_run.revision=p_run_revision+1
    AND v_run.lease_generation=p_lease_generation AND v_run.lease_owner=p_worker
    AND v_attempt.state='receipted' AND v_attempt.lease_generation=p_lease_generation AND v_attempt.worker_id=p_worker
    AND v_attempt.provider_reference=p_provider_reference AND v_attempt.actual_model=p_actual_model
    AND v_attempt.price_revision=p_price_revision AND v_attempt.artifact_digest=p_artifact_digest
    AND (v_attempt.usage_status,v_attempt.input_tokens,v_attempt.output_tokens,v_attempt.total_tokens)
      IS NOT DISTINCT FROM (p_usage_status,p_input_tokens,p_output_tokens,p_total_tokens)
    AND v_execution.operation_key=p_operation_key AND v_execution.request_digest=p_request_digest
    AND v_execution.configuration_revision=p_configuration_revision AND v_execution.artifact_digest=p_artifact_digest THEN
    run_revision:=v_run.revision; execution_revision:=v_execution.revision; RETURN NEXT; RETURN;
  END IF;
  IF NOT FOUND OR v_run.revision IS DISTINCT FROM p_run_revision
    OR v_run.lease_generation IS DISTINCT FROM p_lease_generation OR v_run.lease_owner IS DISTINCT FROM p_worker
    OR v_attempt.lease_generation IS DISTINCT FROM p_lease_generation OR v_attempt.worker_id IS DISTINCT FROM p_worker
    OR v_attempt.execution_id<>v_execution.id OR v_attempt.ended_at IS NOT NULL OR v_attempt.state<>'submitted'
    OR v_run.work_state<>'submitted' OR v_run.lease_expires_at<=statement_timestamp()
    OR v_run.cancellation_requested_at IS NOT NULL OR v_execution.state<>'submitted'
    OR v_execution.artifact_digest IS NOT NULL OR v_execution.operation_key IS DISTINCT FROM p_operation_key
    OR v_execution.request_digest IS DISTINCT FROM p_request_digest
    OR v_execution.configuration_revision IS DISTINCT FROM p_configuration_revision
    OR v_execution.provider_id<>v_attempt.provider_id OR NOT p_actual_model=ANY(v_model.accepted_actual_models)
    OR v_model.configuration_revision<>p_configuration_revision THEN
    RAISE EXCEPTION 'generation receipt fence rejected' USING ERRCODE='40001';
  END IF;
  UPDATE public.generation_execution_attempts a SET state='receipted',provider_reference=p_provider_reference,
    actual_model=p_actual_model,price_revision=p_price_revision,receipted_at=clock_timestamp(),
    usage_status=p_usage_status,input_tokens=p_input_tokens,output_tokens=p_output_tokens,
    total_tokens=p_total_tokens,artifact_digest=p_artifact_digest WHERE a.id=p_attempt;
  UPDATE public.generation_executions e SET artifact_digest=p_artifact_digest,revision=e.revision+1 WHERE e.id=v_execution.id;
  UPDATE public.generation_runs r SET work_state='validating',output_digest=p_artifact_digest,revision=r.revision+1 WHERE r.id=p_run;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.receipt_recorded','generation_run',p_run,clock_timestamp(),
    jsonb_build_object('attemptId',p_attempt,'artifactDigest',p_artifact_digest,'providerReference',p_provider_reference,
      'actualModel',p_actual_model,'priceRevision',p_price_revision,'usageStatus',p_usage_status,
      'runRevision',v_run.revision+1,'executionRevision',v_execution.revision+1));
  run_revision:=v_run.revision+1; execution_revision:=v_execution.revision+1; RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.record_generation_attempt_uncertainty(
  p_run uuid,p_attempt uuid,p_worker text,p_lease_generation bigint,p_run_revision integer,
  p_provider_reference text,p_failure_code text
) RETURNS TABLE(run_revision integer,execution_revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_run public.generation_runs%ROWTYPE; v_execution public.generation_executions%ROWTYPE;
  v_attempt public.generation_execution_attempts%ROWTYPE;
BEGIN
  IF p_provider_reference IS NOT NULL AND length(p_provider_reference) NOT BETWEEN 1 AND 500
    OR p_failure_code IS NULL OR p_failure_code !~ '^[a-z][a-z0-9_.-]{0,79}$' THEN
    RAISE EXCEPTION 'invalid generation uncertainty' USING ERRCODE='23514';
  END IF;
  SELECT r.* INTO v_run FROM public.generation_runs r WHERE r.id=p_run FOR UPDATE;
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.run_id=p_run ORDER BY e.route_sequence DESC LIMIT 1;
  PERFORM 1 FROM public.provider_connections c WHERE c.id=v_execution.connection_id FOR UPDATE;
  PERFORM 1 FROM public.generation_provider_models m WHERE m.connection_id=v_execution.connection_id
    AND m.requested_model=v_execution.requested_model FOR UPDATE;
  PERFORM 1 FROM public.generation_budgets b WHERE b.organization_id=v_run.organization_id ORDER BY b.id FOR UPDATE;
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.id=v_execution.id FOR UPDATE;
  SELECT a.* INTO v_attempt FROM public.generation_execution_attempts a WHERE a.id=p_attempt AND a.run_id=p_run FOR UPDATE;
  IF FOUND AND v_run.work_state='reconciling' AND v_run.revision=p_run_revision+1
    AND v_run.lease_generation=p_lease_generation AND v_attempt.state='reconciling'
    AND v_attempt.lease_generation=p_lease_generation AND v_attempt.worker_id=p_worker
    AND v_attempt.provider_reference IS NOT DISTINCT FROM p_provider_reference
    AND v_attempt.failure_code=p_failure_code AND v_execution.state='uncertain' THEN
    run_revision:=v_run.revision; execution_revision:=v_execution.revision; RETURN NEXT; RETURN;
  END IF;
  IF NOT FOUND OR v_run.contract_kind<>'typed' OR v_run.revision IS DISTINCT FROM p_run_revision
    OR v_run.lease_generation IS DISTINCT FROM p_lease_generation OR v_run.lease_owner IS DISTINCT FROM p_worker
    OR v_attempt.lease_generation IS DISTINCT FROM p_lease_generation OR v_attempt.worker_id IS DISTINCT FROM p_worker
    OR v_attempt.execution_id<>v_execution.id OR v_attempt.ended_at IS NOT NULL OR v_attempt.state<>'submitted'
    OR v_run.work_state<>'submitted' OR v_run.lease_expires_at<=statement_timestamp()
    OR v_execution.state<>'submitted' OR v_execution.artifact_digest IS NOT NULL THEN
    RAISE EXCEPTION 'generation uncertainty fence rejected' USING ERRCODE='40001';
  END IF;
  UPDATE public.generation_execution_attempts a SET state='reconciling',ended_at=clock_timestamp(),
    failure_code=p_failure_code,provider_reference=COALESCE(a.provider_reference,p_provider_reference) WHERE a.id=p_attempt;
  UPDATE public.generation_executions e SET state='uncertain',revision=e.revision+1 WHERE e.id=v_execution.id;
  UPDATE public.generation_runs r SET work_state='reconciling',lease_owner=NULL,lease_expires_at=NULL,
    disposition_code=p_failure_code,revision=r.revision+1 WHERE r.id=p_run;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.attempt_uncertain','generation_run',p_run,clock_timestamp(),
    jsonb_build_object('attemptId',p_attempt,'failureCode',p_failure_code,'runRevision',v_run.revision+1,
      'executionRevision',v_execution.revision+1));
  run_revision:=v_run.revision+1; execution_revision:=v_execution.revision+1; RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.record_generation_attempt_failure(
  p_run uuid,p_attempt uuid,p_worker text,p_lease_generation bigint,p_run_revision integer,
  p_provider_reference text,p_failure_code text
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_run public.generation_runs%ROWTYPE; v_execution public.generation_executions%ROWTYPE;
  v_attempt public.generation_execution_attempts%ROWTYPE;
BEGIN
  IF p_failure_code IS NULL OR p_failure_code !~ '^[a-z][a-z0-9_.-]{0,79}$' THEN
    RAISE EXCEPTION 'invalid generation failure' USING ERRCODE='23514';
  END IF;
  SELECT r.* INTO v_run FROM public.generation_runs r WHERE r.id=p_run FOR UPDATE;
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.run_id=p_run ORDER BY e.route_sequence DESC LIMIT 1;
  PERFORM 1 FROM public.provider_connections c WHERE c.id=v_execution.connection_id FOR UPDATE;
  PERFORM 1 FROM public.generation_provider_models m WHERE m.connection_id=v_execution.connection_id
    AND m.requested_model=v_execution.requested_model FOR UPDATE;
  PERFORM 1 FROM public.generation_budgets b WHERE b.organization_id=v_run.organization_id ORDER BY b.id FOR UPDATE;
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.id=v_execution.id FOR UPDATE;
  SELECT a.* INTO v_attempt FROM public.generation_execution_attempts a WHERE a.id=p_attempt AND a.run_id=p_run FOR UPDATE;
  IF FOUND AND v_run.work_state='failed' AND v_run.revision=p_run_revision+1
    AND v_run.lease_generation=p_lease_generation AND v_attempt.state='failed'
    AND v_attempt.lease_generation=p_lease_generation AND v_attempt.worker_id=p_worker
    AND v_attempt.provider_reference IS NOT DISTINCT FROM p_provider_reference
    AND v_attempt.failure_code=p_failure_code THEN RETURN v_run.revision; END IF;
  IF NOT FOUND OR v_run.revision IS DISTINCT FROM p_run_revision OR v_run.lease_generation IS DISTINCT FROM p_lease_generation
    OR v_run.lease_owner IS DISTINCT FROM p_worker OR v_attempt.lease_generation IS DISTINCT FROM p_lease_generation
    OR v_attempt.worker_id IS DISTINCT FROM p_worker OR v_attempt.execution_id<>v_execution.id
    OR v_attempt.ended_at IS NOT NULL OR v_attempt.state<>'submitted' OR v_run.work_state<>'submitted'
    OR v_run.lease_expires_at<=statement_timestamp() OR v_execution.state<>'submitted'
    OR v_execution.artifact_digest IS NOT NULL OR p_failure_code IN ('transport_unknown','timeout_unknown') THEN
    RAISE EXCEPTION 'generation failure fence rejected' USING ERRCODE='40001';
  END IF;
  UPDATE public.generation_execution_attempts a SET state='failed',ended_at=clock_timestamp(),failure_code=p_failure_code,
    provider_reference=COALESCE(a.provider_reference,p_provider_reference) WHERE a.id=p_attempt;
  UPDATE public.generation_runs r SET work_state='failed',finished_at=clock_timestamp(),lease_owner=NULL,
    lease_expires_at=NULL,disposition_code=p_failure_code,revision=r.revision+1 WHERE r.id=p_run;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.attempt_failed','generation_run',p_run,clock_timestamp(),
    jsonb_build_object('attemptId',p_attempt,'failureCode',p_failure_code,'runRevision',v_run.revision+1));
  RETURN v_run.revision+1;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.accept_generation_run_output(
  p_run uuid,p_attempt uuid,p_worker text,p_lease_generation bigint,p_run_revision integer,
  p_output_digest text,p_validation_digest text
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_run public.generation_runs%ROWTYPE; v_execution public.generation_executions%ROWTYPE;
  v_attempt public.generation_execution_attempts%ROWTYPE;
BEGIN
  IF p_output_digest !~ '^[a-f0-9]{64}$' OR p_validation_digest !~ '^[a-f0-9]{64}$' THEN
    RAISE EXCEPTION 'invalid generation acceptance' USING ERRCODE='23514';
  END IF;
  SELECT r.* INTO v_run FROM public.generation_runs r WHERE r.id=p_run FOR UPDATE;
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.run_id=p_run ORDER BY e.route_sequence DESC LIMIT 1;
  PERFORM 1 FROM public.provider_connections c WHERE c.id=v_execution.connection_id FOR UPDATE;
  PERFORM 1 FROM public.generation_provider_models m WHERE m.connection_id=v_execution.connection_id
    AND m.requested_model=v_execution.requested_model FOR UPDATE;
  PERFORM 1 FROM public.generation_budgets b WHERE b.organization_id=v_run.organization_id ORDER BY b.id FOR UPDATE;
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.id=v_execution.id FOR UPDATE;
  SELECT a.* INTO v_attempt FROM public.generation_execution_attempts a WHERE a.id=p_attempt AND a.run_id=p_run FOR UPDATE;
  IF FOUND AND v_run.work_state='accepted' AND v_run.revision=p_run_revision+1
    AND v_run.lease_generation=p_lease_generation AND v_attempt.state='accepted'
    AND v_attempt.lease_generation=p_lease_generation AND v_attempt.worker_id=p_worker
    AND v_run.output_digest=p_output_digest AND EXISTS(SELECT 1 FROM public.domain_events e
      WHERE e.aggregate_type='generation_run' AND e.aggregate_id=p_run AND e.event_kind='generation.run_accepted'
        AND e.payload->>'validationDigest'=p_validation_digest) THEN RETURN v_run.revision; END IF;
  IF NOT FOUND OR v_run.revision IS DISTINCT FROM p_run_revision OR v_run.lease_generation IS DISTINCT FROM p_lease_generation
    OR (v_attempt.ended_at IS NULL AND v_run.lease_owner IS DISTINCT FROM p_worker)
    OR (v_attempt.ended_at IS NOT NULL AND v_run.lease_owner IS NOT NULL)
    OR v_attempt.lease_generation IS DISTINCT FROM p_lease_generation
    OR v_attempt.worker_id IS DISTINCT FROM p_worker OR v_attempt.execution_id<>v_execution.id
    OR v_attempt.state<>'receipted' OR v_run.work_state<>'validating'
    OR v_attempt.artifact_digest IS DISTINCT FROM p_output_digest OR v_execution.artifact_digest IS DISTINCT FROM p_output_digest
    OR v_run.output_digest IS DISTINCT FROM p_output_digest OR v_run.cancellation_requested_at IS NOT NULL
    OR (v_attempt.ended_at IS NULL AND v_run.lease_expires_at<=statement_timestamp()) THEN
    RAISE EXCEPTION 'generation acceptance fence rejected' USING ERRCODE='40001';
  END IF;
  UPDATE public.generation_execution_attempts a SET state='accepted',ended_at=COALESCE(a.ended_at,clock_timestamp()) WHERE a.id=p_attempt;
  UPDATE public.generation_runs r SET work_state='accepted',accepted_at=clock_timestamp(),finished_at=clock_timestamp(),
    lease_owner=NULL,lease_expires_at=NULL,disposition_code='machine_accepted',revision=r.revision+1 WHERE r.id=p_run;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.run_accepted','generation_run',p_run,clock_timestamp(),
    jsonb_build_object('attemptId',p_attempt,'outputDigest',p_output_digest,'validationDigest',p_validation_digest,
      'runRevision',v_run.revision+1,'approved',false,'readyForRelease',false));
  RETURN v_run.revision+1;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.attach_generation_run_artifact(
  p_session uuid,p_token_digest text,p_run uuid,p_attempt uuid,p_lease_generation bigint,
  p_run_revision integer,p_output_digest text,p_asset uuid
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_run public.generation_runs%ROWTYPE; v_actor uuid;
BEGIN
  SELECT r.* INTO v_run FROM public.generation_runs r WHERE r.id=p_run FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'generation artifact unavailable' USING ERRCODE='42501'; END IF;
  v_actor:=becomuna_auth.require_generation_actor(p_session,p_token_digest,v_run.organization_id);
  IF v_run.work_state='accepted' AND v_run.artifact_asset_id=p_asset
    AND v_run.revision=p_run_revision+1 AND v_run.output_digest=p_output_digest THEN RETURN v_run.revision; END IF;
  IF v_run.contract_kind<>'typed' OR v_run.revision IS DISTINCT FROM p_run_revision
    OR v_run.lease_generation IS DISTINCT FROM p_lease_generation OR v_run.work_state<>'accepted'
    OR v_run.output_digest IS DISTINCT FROM p_output_digest OR v_run.cancellation_requested_at IS NOT NULL
    OR v_run.artifact_asset_id IS NOT NULL OR NOT EXISTS(
      SELECT 1 FROM public.generation_execution_attempts a WHERE a.id=p_attempt AND a.run_id=p_run
        AND a.lease_generation=p_lease_generation AND a.state='accepted' AND a.artifact_digest=p_output_digest)
    OR NOT EXISTS(SELECT 1 FROM public.assets a WHERE a.id=p_asset AND a.owner_id=v_run.organization_id
      AND a.digest=p_output_digest) THEN
    RAISE EXCEPTION 'generation artifact fence rejected' USING ERRCODE='40001';
  END IF;
  UPDATE public.generation_runs r SET artifact_asset_id=p_asset,artifact_attached_at=clock_timestamp(),revision=r.revision+1
  WHERE r.id=p_run;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.artifact_attached','generation_run',p_run,clock_timestamp(),
    jsonb_build_object('attemptId',p_attempt,'assetId',p_asset,'outputDigest',p_output_digest,
      'actorId',v_actor,'runRevision',v_run.revision+1));
  RETURN v_run.revision+1;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.record_generation_attempt_receipt(uuid,uuid,text,bigint,integer,text,text,text,text,text,text,text,bigint,bigint,bigint,text) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.record_generation_attempt_uncertainty(uuid,uuid,text,bigint,integer,text,text) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.record_generation_attempt_failure(uuid,uuid,text,bigint,integer,text,text) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.accept_generation_run_output(uuid,uuid,text,bigint,integer,text,text) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.attach_generation_run_artifact(uuid,text,uuid,uuid,bigint,integer,text,uuid) FROM PUBLIC,becomuna_generation_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_generation_attempt_receipt(uuid,uuid,text,bigint,integer,text,text,text,text,text,text,text,bigint,bigint,bigint,text) TO becomuna_generation_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_generation_attempt_uncertainty(uuid,uuid,text,bigint,integer,text,text) TO becomuna_generation_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_generation_attempt_failure(uuid,uuid,text,bigint,integer,text,text) TO becomuna_generation_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.accept_generation_run_output(uuid,uuid,text,bigint,integer,text,text) TO becomuna_generation_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.attach_generation_run_artifact(uuid,text,uuid,uuid,bigint,integer,text,uuid) TO becomuna_app;


CREATE OR REPLACE FUNCTION becomuna_auth.expire_or_recover_generation_run(
  p_run uuid,p_attempt uuid,p_worker text,p_lease_generation bigint,p_run_revision integer
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_run public.generation_runs%ROWTYPE; v_execution public.generation_executions%ROWTYPE;
  v_attempt public.generation_execution_attempts%ROWTYPE; v_release boolean:=false;
  v_new_state text; v_reason text;
BEGIN
  SELECT r.* INTO v_run FROM public.generation_runs r WHERE r.id=p_run FOR UPDATE;
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.run_id=p_run ORDER BY e.route_sequence DESC LIMIT 1;
  PERFORM 1 FROM public.provider_connections c WHERE c.id=v_execution.connection_id FOR UPDATE;
  PERFORM 1 FROM public.generation_provider_models m WHERE m.connection_id=v_execution.connection_id
    AND m.requested_model=v_execution.requested_model FOR UPDATE;
  PERFORM 1 FROM public.generation_budgets b WHERE b.organization_id=v_run.organization_id ORDER BY b.id FOR UPDATE;
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.id=v_execution.id FOR UPDATE;
  SELECT a.* INTO v_attempt FROM public.generation_execution_attempts a WHERE a.id=p_attempt AND a.run_id=p_run FOR UPDATE;
  IF NOT FOUND OR v_run.contract_kind<>'typed' OR v_run.revision IS DISTINCT FROM p_run_revision
    OR v_run.lease_generation IS DISTINCT FROM p_lease_generation OR v_run.lease_owner IS DISTINCT FROM p_worker
    OR v_attempt.lease_generation IS DISTINCT FROM p_lease_generation OR v_attempt.worker_id IS DISTINCT FROM p_worker
    OR v_attempt.execution_id<>v_execution.id OR v_attempt.ended_at IS NOT NULL
    OR v_run.lease_expires_at IS NULL OR v_run.lease_expires_at>statement_timestamp() THEN
    RAISE EXCEPTION 'generation recovery fence rejected' USING ERRCODE='40001';
  END IF;
  v_release:=v_execution.state='reserved' AND (v_run.cancellation_requested_at IS NOT NULL
    OR (v_run.deadline_at IS NOT NULL AND v_run.deadline_at<=statement_timestamp()));
  IF v_release THEN
    UPDATE public.generation_budgets b SET reserved_micros=b.reserved_micros-v_execution.reserved_micros
    WHERE b.id=v_execution.budget_id AND b.reserved_micros>=v_execution.reserved_micros;
    IF NOT FOUND THEN RAISE EXCEPTION 'generation reservation readback mismatch' USING ERRCODE='40001'; END IF;
    UPDATE public.generation_executions e SET state='cancelled',actual_micros=0,revision=e.revision+1 WHERE e.id=v_execution.id;
  END IF;
  IF v_attempt.state='claimed' THEN
    IF v_run.cancellation_requested_at IS NOT NULL THEN
      v_new_state:='cancelled'; v_reason:='cancellation_requested';
    ELSIF v_run.deadline_at IS NOT NULL AND v_run.deadline_at<=statement_timestamp() THEN
      v_new_state:='failed'; v_reason:='deadline_exceeded';
    ELSIF (SELECT count(*) FROM public.generation_execution_attempts a WHERE a.run_id=p_run)<v_run.maximum_attempts THEN
      v_new_state:='queued'; v_reason:='pre_dispatch_lease_expired';
    ELSE
      v_new_state:='failed'; v_reason:='attempts_exhausted';
      IF v_execution.state='reserved' AND NOT v_release THEN
        UPDATE public.generation_budgets b SET reserved_micros=b.reserved_micros-v_execution.reserved_micros
        WHERE b.id=v_execution.budget_id AND b.reserved_micros>=v_execution.reserved_micros;
        UPDATE public.generation_executions e SET state='cancelled',actual_micros=0,revision=e.revision+1 WHERE e.id=v_execution.id;
      END IF;
    END IF;
    UPDATE public.generation_execution_attempts a SET state=CASE WHEN v_new_state='cancelled' THEN 'cancelled' ELSE 'superseded' END,
      ended_at=clock_timestamp(),failure_code=v_reason WHERE a.id=p_attempt;
  ELSIF v_attempt.state='submitted' THEN
    IF v_run.cancellation_requested_at IS NOT NULL THEN
      v_new_state:='cancelled'; v_reason:='cancellation_requested';
      UPDATE public.generation_execution_attempts a SET state='cancelled',ended_at=clock_timestamp(),failure_code=v_reason WHERE a.id=p_attempt;
    ELSE
      v_new_state:='reconciling'; v_reason:='post_begin_lease_expired';
      UPDATE public.generation_execution_attempts a SET state='reconciling',ended_at=clock_timestamp(),failure_code=v_reason WHERE a.id=p_attempt;
      UPDATE public.generation_executions e SET state='uncertain',revision=e.revision+1 WHERE e.id=v_execution.id;
    END IF;
  ELSIF v_attempt.state='receipted' THEN
    IF v_run.cancellation_requested_at IS NOT NULL THEN
      v_new_state:='cancelled'; v_reason:='cancellation_requested';
      UPDATE public.generation_execution_attempts a SET state='cancelled',ended_at=clock_timestamp(),failure_code=v_reason WHERE a.id=p_attempt;
    ELSE
      v_new_state:='validating'; v_reason:='receipt_recovery_required';
      UPDATE public.generation_execution_attempts a SET ended_at=clock_timestamp(),failure_code=v_reason WHERE a.id=p_attempt;
    END IF;
  ELSE
    RAISE EXCEPTION 'generation recovery state rejected' USING ERRCODE='40001';
  END IF;
  UPDATE public.generation_runs r SET work_state=v_new_state,lease_owner=NULL,lease_expires_at=NULL,
    cancelled_at=CASE WHEN v_new_state='cancelled' THEN clock_timestamp() ELSE r.cancelled_at END,
    finished_at=CASE WHEN v_new_state IN ('cancelled','failed') THEN clock_timestamp() ELSE NULL END,
    disposition_code=v_reason,revision=r.revision+1 WHERE r.id=p_run;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.run_recovered','generation_run',p_run,clock_timestamp(),
    jsonb_build_object('attemptId',p_attempt,'state',v_new_state,'reason',v_reason,'runRevision',v_run.revision+1));
  RETURN v_run.revision+1;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.reconcile_generation_attempt(
  p_run uuid,p_attempt uuid,p_lease_generation bigint,p_run_revision integer,p_execution_revision integer,
  p_outcome text,p_provider_reference text,p_actual_model text,p_price_revision text,p_usage_status text,
  p_input_tokens bigint,p_output_tokens bigint,p_total_tokens bigint,p_artifact_digest text,p_failure_code text
) RETURNS TABLE(run_revision integer,execution_revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_run public.generation_runs%ROWTYPE; v_execution public.generation_executions%ROWTYPE;
  v_attempt public.generation_execution_attempts%ROWTYPE; v_model public.generation_provider_models%ROWTYPE;
BEGIN
  IF p_outcome IS NULL OR p_outcome NOT IN ('receipted','failed','unknown') THEN
    RAISE EXCEPTION 'invalid reconciliation outcome' USING ERRCODE='23514';
  END IF;
  SELECT r.* INTO v_run FROM public.generation_runs r WHERE r.id=p_run FOR UPDATE;
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.run_id=p_run ORDER BY e.route_sequence DESC LIMIT 1;
  PERFORM 1 FROM public.provider_connections c WHERE c.id=v_execution.connection_id FOR UPDATE;
  SELECT m.* INTO v_model FROM public.generation_provider_models m WHERE m.connection_id=v_execution.connection_id
    AND m.requested_model=v_execution.requested_model FOR UPDATE;
  PERFORM 1 FROM public.generation_budgets b WHERE b.organization_id=v_run.organization_id ORDER BY b.id FOR UPDATE;
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.id=v_execution.id FOR UPDATE;
  SELECT a.* INTO v_attempt FROM public.generation_execution_attempts a WHERE a.id=p_attempt AND a.run_id=p_run FOR UPDATE;
  IF NOT FOUND OR v_run.contract_kind<>'typed' OR v_run.revision IS DISTINCT FROM p_run_revision
    OR v_run.lease_generation IS DISTINCT FROM p_lease_generation OR v_attempt.lease_generation IS DISTINCT FROM p_lease_generation
    OR v_attempt.execution_id<>v_execution.id OR v_execution.revision IS DISTINCT FROM p_execution_revision
    OR v_run.work_state NOT IN ('reconciling','blocked') OR v_run.lease_owner IS NOT NULL
    OR v_attempt.state NOT IN ('reconciling','submitted') OR v_attempt.ended_at IS NULL THEN
    RAISE EXCEPTION 'generation reconciliation fence rejected' USING ERRCODE='40001';
  END IF;
  IF p_outcome='unknown' THEN
    run_revision:=v_run.revision; execution_revision:=v_execution.revision; RETURN NEXT; RETURN;
  END IF;
  IF p_outcome='receipted' THEN
    IF p_provider_reference IS NULL OR length(p_provider_reference) NOT BETWEEN 1 AND 500
      OR p_actual_model IS NULL OR NOT p_actual_model=ANY(v_model.accepted_actual_models)
      OR p_price_revision !~ '^[A-Za-z0-9_.-]{1,80}$' OR p_artifact_digest !~ '^[a-f0-9]{64}$'
      OR p_usage_status NOT IN ('unknown','estimated','actual')
      OR (p_usage_status='unknown' AND num_nonnulls(p_input_tokens,p_output_tokens,p_total_tokens)<>0)
      OR (p_usage_status<>'unknown' AND (p_input_tokens NOT BETWEEN 0 AND 9007199254740991
        OR p_output_tokens NOT BETWEEN 0 AND 9007199254740991 OR p_total_tokens NOT BETWEEN 0 AND 9007199254740991
        OR p_total_tokens<>p_input_tokens+p_output_tokens))
      OR (v_attempt.provider_reference IS NOT NULL AND v_attempt.provider_reference<>p_provider_reference) THEN
      RAISE EXCEPTION 'invalid reconciliation receipt' USING ERRCODE='23514';
    END IF;
    UPDATE public.generation_execution_attempts a SET state='receipted',provider_reference=p_provider_reference,
      actual_model=p_actual_model,price_revision=p_price_revision,receipted_at=clock_timestamp(),usage_status=p_usage_status,
      input_tokens=p_input_tokens,output_tokens=p_output_tokens,total_tokens=p_total_tokens,
      artifact_digest=p_artifact_digest,ended_at=clock_timestamp() WHERE a.id=p_attempt;
    UPDATE public.generation_executions e SET state='submitted',artifact_digest=p_artifact_digest,revision=e.revision+1 WHERE e.id=v_execution.id;
    UPDATE public.generation_runs r SET work_state='validating',output_digest=p_artifact_digest,disposition_code='provider_receipt_reconciled',
      revision=r.revision+1 WHERE r.id=p_run;
  ELSE
    IF p_failure_code IS NULL OR p_failure_code !~ '^[a-z][a-z0-9_.-]{0,79}$'
      OR p_artifact_digest IS NOT NULL OR (v_attempt.provider_reference IS NOT NULL AND p_provider_reference IS NOT NULL
      AND v_attempt.provider_reference<>p_provider_reference) THEN
      RAISE EXCEPTION 'invalid reconciliation failure' USING ERRCODE='23514';
    END IF;
    UPDATE public.generation_execution_attempts a SET state='failed',ended_at=clock_timestamp(),failure_code=p_failure_code,
      provider_reference=COALESCE(a.provider_reference,p_provider_reference) WHERE a.id=p_attempt;
    UPDATE public.generation_runs r SET work_state='failed',finished_at=clock_timestamp(),disposition_code=p_failure_code,
      revision=r.revision+1 WHERE r.id=p_run;
  END IF;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.attempt_reconciled','generation_run',p_run,clock_timestamp(),
    jsonb_build_object('attemptId',p_attempt,'outcome',p_outcome,'runRevision',v_run.revision+1,
      'executionRevision',v_execution.revision+CASE p_outcome WHEN 'receipted' THEN 1 ELSE 0 END));
  run_revision:=v_run.revision+1;
  execution_revision:=v_execution.revision+CASE p_outcome WHEN 'receipted' THEN 1 ELSE 0 END;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.request_generation_run_cancellation(
  p_session uuid,p_token_digest text,p_run uuid,p_run_revision integer,p_reason text
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_run public.generation_runs%ROWTYPE; v_actor uuid;
BEGIN
  IF p_reason IS NULL OR p_reason !~ '^[a-z][a-z0-9_.-]{0,79}$' THEN RAISE EXCEPTION 'invalid cancellation reason' USING ERRCODE='23514'; END IF;
  SELECT r.* INTO v_run FROM public.generation_runs r WHERE r.id=p_run FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'generation cancellation unavailable' USING ERRCODE='42501'; END IF;
  v_actor:=becomuna_auth.require_generation_actor(p_session,p_token_digest,v_run.organization_id);
  IF v_run.cancellation_requested_at IS NOT NULL AND v_run.revision=p_run_revision+1
    AND v_run.cancellation_requested_by=v_actor AND v_run.cancellation_reason=p_reason THEN RETURN v_run.revision; END IF;
  IF v_run.contract_kind<>'typed' OR v_run.revision IS DISTINCT FROM p_run_revision
    OR v_run.work_state IN ('accepted','failed','cancelled') OR v_run.cancellation_requested_at IS NOT NULL THEN
    RAISE EXCEPTION 'generation cancellation conflict' USING ERRCODE='40001';
  END IF;
  UPDATE public.generation_runs r SET cancellation_requested_at=clock_timestamp(),cancellation_requested_by=v_actor,
    cancellation_reason=p_reason,revision=r.revision+1 WHERE r.id=p_run;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.cancellation_requested','generation_run',p_run,clock_timestamp(),
    jsonb_build_object('actorId',v_actor,'reason',p_reason,'runRevision',v_run.revision+1,'remoteCancelled',false));
  RETURN v_run.revision+1;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.complete_generation_run_cancellation(
  p_session uuid,p_token_digest text,p_run uuid,p_run_revision integer,p_attempt uuid,p_lease_generation bigint
) RETURNS TABLE(run_revision integer,execution_revision integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_run public.generation_runs%ROWTYPE; v_execution public.generation_executions%ROWTYPE;
  v_attempt public.generation_execution_attempts%ROWTYPE; v_actor uuid;
BEGIN
  SELECT r.* INTO v_run FROM public.generation_runs r WHERE r.id=p_run FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'generation cancellation unavailable' USING ERRCODE='42501'; END IF;
  v_actor:=becomuna_auth.require_generation_actor(p_session,p_token_digest,v_run.organization_id);
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.run_id=p_run ORDER BY e.route_sequence DESC LIMIT 1;
  PERFORM 1 FROM public.provider_connections c WHERE c.id=v_execution.connection_id FOR UPDATE;
  PERFORM 1 FROM public.generation_provider_models m WHERE m.connection_id=v_execution.connection_id
    AND m.requested_model=v_execution.requested_model FOR UPDATE;
  PERFORM 1 FROM public.generation_budgets b WHERE b.organization_id=v_run.organization_id ORDER BY b.id FOR UPDATE;
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.id=v_execution.id FOR UPDATE;
  IF p_attempt IS NOT NULL THEN SELECT a.* INTO v_attempt FROM public.generation_execution_attempts a
    WHERE a.id=p_attempt AND a.run_id=p_run FOR UPDATE; END IF;
  IF v_run.work_state='cancelled' AND v_run.revision=p_run_revision THEN
    run_revision:=v_run.revision; execution_revision:=v_execution.revision; RETURN NEXT; RETURN;
  END IF;
  IF v_run.contract_kind<>'typed' OR v_run.revision IS DISTINCT FROM p_run_revision
    OR v_run.cancellation_requested_at IS NULL OR v_run.work_state IN ('accepted','failed','cancelled')
    OR (v_run.lease_owner IS NOT NULL AND (p_attempt IS NULL OR p_lease_generation IS DISTINCT FROM v_run.lease_generation
      OR v_attempt.id IS NULL OR v_attempt.lease_generation IS DISTINCT FROM p_lease_generation
      OR v_attempt.ended_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'generation cancellation fence rejected' USING ERRCODE='40001';
  END IF;
  IF v_execution.state='reserved' THEN
    UPDATE public.generation_budgets b SET reserved_micros=b.reserved_micros-v_execution.reserved_micros
    WHERE b.id=v_execution.budget_id AND b.reserved_micros>=v_execution.reserved_micros;
    IF NOT FOUND THEN RAISE EXCEPTION 'generation reservation readback mismatch' USING ERRCODE='40001'; END IF;
    UPDATE public.generation_executions e SET state='cancelled',actual_micros=0,revision=e.revision+1 WHERE e.id=v_execution.id;
  END IF;
  IF v_attempt.id IS NOT NULL AND v_attempt.ended_at IS NULL THEN
    UPDATE public.generation_execution_attempts a SET state='cancelled',ended_at=clock_timestamp(),failure_code='cancellation_requested'
    WHERE a.id=v_attempt.id;
  END IF;
  UPDATE public.generation_runs r SET work_state='cancelled',cancelled_at=clock_timestamp(),finished_at=clock_timestamp(),
    lease_owner=NULL,lease_expires_at=NULL,disposition_code='cancelled_locally',revision=r.revision+1 WHERE r.id=p_run;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.cancellation_completed','generation_run',p_run,clock_timestamp(),
    jsonb_build_object('actorId',v_actor,'attemptId',p_attempt,'runRevision',v_run.revision+1,
      'executionRevision',v_execution.revision+CASE WHEN v_execution.state='reserved' THEN 1 ELSE 0 END,
      'reservationReleased',v_execution.state='reserved','remoteCancelled',false));
  run_revision:=v_run.revision+1;
  execution_revision:=v_execution.revision+CASE WHEN v_execution.state='reserved' THEN 1 ELSE 0 END;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.settle_generation_execution(
  p_run uuid,p_attempt uuid,p_lease_generation bigint,p_execution_revision integer,p_actual_micros bigint,
  p_price_revision text,p_usage_status text,p_input_tokens bigint,p_output_tokens bigint,p_total_tokens bigint
) RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_run public.generation_runs%ROWTYPE; v_execution public.generation_executions%ROWTYPE;
  v_attempt public.generation_execution_attempts%ROWTYPE;
BEGIN
  IF p_actual_micros NOT BETWEEN 0 AND 9007199254740991 OR p_price_revision !~ '^[A-Za-z0-9_.-]{1,80}$'
    OR p_usage_status NOT IN ('unknown','estimated','actual')
    OR (p_usage_status='unknown' AND num_nonnulls(p_input_tokens,p_output_tokens,p_total_tokens)<>0)
    OR (p_usage_status<>'unknown' AND (p_input_tokens NOT BETWEEN 0 AND 9007199254740991
      OR p_output_tokens NOT BETWEEN 0 AND 9007199254740991 OR p_total_tokens NOT BETWEEN 0 AND 9007199254740991
      OR p_total_tokens<>p_input_tokens+p_output_tokens)) THEN
    RAISE EXCEPTION 'invalid generation settlement' USING ERRCODE='23514';
  END IF;
  SELECT r.* INTO v_run FROM public.generation_runs r WHERE r.id=p_run FOR UPDATE;
  SELECT a.* INTO v_attempt FROM public.generation_execution_attempts a WHERE a.id=p_attempt AND a.run_id=p_run;
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.id=v_attempt.execution_id;
  PERFORM 1 FROM public.generation_budgets b WHERE b.id=v_execution.budget_id FOR UPDATE;
  SELECT e.* INTO v_execution FROM public.generation_executions e WHERE e.id=v_execution.id FOR UPDATE;
  SELECT a.* INTO v_attempt FROM public.generation_execution_attempts a WHERE a.id=p_attempt FOR UPDATE;
  IF NOT FOUND OR v_run.contract_kind<>'typed' OR v_run.lease_generation IS DISTINCT FROM p_lease_generation
    OR v_attempt.lease_generation IS DISTINCT FROM p_lease_generation OR v_attempt.run_id<>p_run
    OR v_run.lease_owner IS NOT NULL OR v_run.work_state NOT IN ('accepted','failed','cancelled','reconciling','validating')
    OR v_attempt.state NOT IN ('receipted','accepted','failed','cancelled','reconciling')
    OR (v_attempt.price_revision IS NOT NULL AND v_attempt.price_revision<>p_price_revision)
    OR (v_attempt.usage_status<>'unknown' AND (v_attempt.usage_status,v_attempt.input_tokens,v_attempt.output_tokens,v_attempt.total_tokens)
      IS DISTINCT FROM (p_usage_status,p_input_tokens,p_output_tokens,p_total_tokens)) THEN
    RAISE EXCEPTION 'generation settlement fence rejected' USING ERRCODE='40001';
  END IF;
  IF v_execution.state='settled' AND v_execution.revision=p_execution_revision+1
    AND v_execution.actual_micros=p_actual_micros THEN RETURN v_execution.revision; END IF;
  IF v_execution.revision IS DISTINCT FROM p_execution_revision OR v_execution.state NOT IN ('submitted','uncertain') THEN
    RAISE EXCEPTION 'generation settlement conflict' USING ERRCODE='40001';
  END IF;
  UPDATE public.generation_budgets b SET reserved_micros=b.reserved_micros-v_execution.reserved_micros,
    committed_micros=b.committed_micros+p_actual_micros
  WHERE b.id=v_execution.budget_id AND b.reserved_micros>=v_execution.reserved_micros;
  IF NOT FOUND THEN RAISE EXCEPTION 'generation reservation readback mismatch' USING ERRCODE='40001'; END IF;
  UPDATE public.generation_executions e SET state='settled',actual_micros=p_actual_micros,revision=e.revision+1 WHERE e.id=v_execution.id;
  UPDATE public.generation_execution_attempts a SET price_revision=p_price_revision,usage_status=p_usage_status,
    input_tokens=p_input_tokens,output_tokens=p_output_tokens,total_tokens=p_total_tokens WHERE a.id=p_attempt;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.settled','generation_execution',v_execution.id,clock_timestamp(),
    jsonb_build_object('runId',p_run,'attemptId',p_attempt,'actualMicros',p_actual_micros,
      'priceRevision',p_price_revision,'executionRevision',v_execution.revision+1));
  RETURN v_execution.revision+1;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.expire_or_recover_generation_run(uuid,uuid,text,bigint,integer) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.reconcile_generation_attempt(uuid,uuid,bigint,integer,integer,text,text,text,text,text,bigint,bigint,bigint,text,text) FROM PUBLIC,becomuna_app;
REVOKE ALL ON FUNCTION becomuna_auth.request_generation_run_cancellation(uuid,text,uuid,integer,text) FROM PUBLIC,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.complete_generation_run_cancellation(uuid,text,uuid,integer,uuid,bigint) FROM PUBLIC,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.settle_generation_execution(uuid,uuid,bigint,integer,bigint,text,text,bigint,bigint,bigint) FROM PUBLIC,becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.expire_or_recover_generation_run(uuid,uuid,text,bigint,integer) TO becomuna_generation_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.reconcile_generation_attempt(uuid,uuid,bigint,integer,integer,text,text,text,text,text,bigint,bigint,bigint,text,text) TO becomuna_generation_worker;
GRANT EXECUTE ON FUNCTION becomuna_auth.request_generation_run_cancellation(uuid,text,uuid,integer,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.complete_generation_run_cancellation(uuid,text,uuid,integer,uuid,bigint) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.settle_generation_execution(uuid,uuid,bigint,integer,bigint,text,text,bigint,bigint,bigint) TO becomuna_generation_worker;


CREATE OR REPLACE FUNCTION becomuna_auth.reroute_generation_run(
  p_session uuid,p_token_digest text,p_run uuid,p_run_revision integer,p_new_execution uuid,
  p_operation_key text,p_budget uuid,p_provider_model uuid,p_request_digest text,p_expires_at timestamptz,
  p_reserved_micros bigint,p_route_policy_revision text,p_route_evidence jsonb,p_reroute_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_run public.generation_runs%ROWTYPE; v_prior public.generation_executions%ROWTYPE;
  v_connection public.provider_connections%ROWTYPE; v_model public.generation_provider_models%ROWTYPE;
  v_actor uuid; v_connection_id uuid;
BEGIN
  IF p_new_execution IS NULL OR p_operation_key !~ '^[A-Za-z0-9_-]{1,128}$'
    OR p_request_digest !~ '^[a-f0-9]{64}$' OR p_expires_at IS NULL OR p_expires_at<=statement_timestamp()
    OR p_reserved_micros NOT BETWEEN 0 AND 9007199254740991
    OR p_route_policy_revision !~ '^[A-Za-z0-9_.-]{1,80}$'
    OR p_reroute_reason !~ '^[a-z][a-z0-9_.-]{0,79}$'
    OR NOT becomuna_auth.generation_route_evidence_valid(p_route_evidence) THEN
    RAISE EXCEPTION 'invalid generation reroute' USING ERRCODE='23514';
  END IF;
  SELECT r.* INTO v_run FROM public.generation_runs r WHERE r.id=p_run FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'generation reroute unavailable' USING ERRCODE='42501'; END IF;
  v_actor:=becomuna_auth.require_generation_actor(p_session,p_token_digest,v_run.organization_id);
  SELECT e.* INTO v_prior FROM public.generation_executions e WHERE e.run_id=p_run ORDER BY e.route_sequence DESC LIMIT 1;
  SELECT m.connection_id INTO v_connection_id FROM public.generation_provider_models m
  WHERE m.id=p_provider_model AND m.organization_id=v_run.organization_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'generation route unavailable' USING ERRCODE='42501'; END IF;
  SELECT c.* INTO v_connection FROM public.provider_connections c WHERE c.id=v_connection_id FOR UPDATE;
  SELECT m.* INTO v_model FROM public.generation_provider_models m WHERE m.id=p_provider_model FOR UPDATE;
  PERFORM 1 FROM public.generation_budgets b WHERE b.organization_id=v_run.organization_id ORDER BY b.id FOR UPDATE;
  SELECT e.* INTO v_prior FROM public.generation_executions e WHERE e.id=v_prior.id FOR UPDATE;
  IF v_run.contract_kind<>'typed' OR v_run.revision IS DISTINCT FROM p_run_revision OR v_run.work_state<>'failed'
    OR v_run.cancellation_requested_at IS NOT NULL OR v_run.lease_owner IS NOT NULL
    OR v_prior.state<>'settled' OR v_prior.route_sequence>=100
    OR v_actor<>v_run.actor_id OR v_prior.budget_id IS NULL
    OR (v_run.deadline_at IS NOT NULL AND v_run.deadline_at<=statement_timestamp())
    OR (SELECT count(*) FROM public.generation_execution_attempts a WHERE a.run_id=p_run)>=v_run.maximum_attempts
    OR NOT EXISTS(SELECT 1 FROM public.generation_execution_attempts a WHERE a.run_id=p_run
      AND a.execution_id=v_prior.id AND a.state='failed')
    OR EXISTS(SELECT 1 FROM public.generation_execution_attempts a WHERE a.run_id=p_run AND a.ended_at IS NULL)
    OR EXISTS(SELECT 1 FROM public.generation_executions e WHERE e.id=p_new_execution OR e.operation_key=p_operation_key)
    OR v_connection.provider NOT IN ('gloo','openai') OR v_connection.state<>'active'
    OR v_connection.revoked_at IS NOT NULL OR v_connection.credential_reference='fixture-only'
    OR v_connection.generation_policy_revision IS DISTINCT FROM v_run.policy_revision
    OR NOT v_model.active OR NOT v_model.platform_approved OR v_model.health_state<>'healthy'
    OR v_model.health_checked_at<=statement_timestamp()-interval '5 minutes'
    OR NOT v_run.output_profile=ANY(v_model.output_profiles) OR NOT v_run.execution_mode=ANY(v_model.execution_modes)
    OR v_run.maximum_output_tokens>v_model.maximum_output_tokens
    OR v_run.minimum_context_characters>v_model.maximum_context_characters THEN
    RAISE EXCEPTION 'generation reroute fence rejected' USING ERRCODE='40001';
  END IF;
  PERFORM 1 FROM public.generation_budgets b WHERE b.id=p_budget AND b.organization_id=v_run.organization_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'generation budget unavailable' USING ERRCODE='42501'; END IF;
  IF (SELECT count(*) FROM public.generation_runs r JOIN public.generation_executions e ON e.run_id=r.id
    AND e.route_sequence=(SELECT max(x.route_sequence) FROM public.generation_executions x WHERE x.run_id=r.id)
    WHERE e.connection_id=v_connection.id AND r.work_state IN ('queued','leased','submitted','reconciling','validating'))
    >=v_connection.generation_backlog_limit THEN RAISE EXCEPTION 'generation backlog exhausted' USING ERRCODE='42501'; END IF;
  UPDATE public.generation_budgets b SET reserved_micros=b.reserved_micros+p_reserved_micros
  WHERE b.id=p_budget AND p_reserved_micros<=b.limit_micros-b.committed_micros-b.reserved_micros;
  IF NOT FOUND THEN RAISE EXCEPTION 'generation budget exhausted' USING ERRCODE='42501'; END IF;
  INSERT INTO public.generation_executions(
    id,operation_key,organization_id,budget_id,actor_id,source_asset_id,source_digest,rights_grant_id,
    connection_id,request_digest,configuration_revision,expires_at,reserved_micros,run_id,route_sequence,
    reroute_of_execution_id,reroute_reason,provider_id,requested_model,adapter_version,route_policy_revision,route_evidence)
  VALUES(p_new_execution,p_operation_key,v_run.organization_id,p_budget,v_run.actor_id,v_prior.source_asset_id,
    v_prior.source_digest,v_prior.rights_grant_id,v_connection.id,p_request_digest,v_model.configuration_revision,
    p_expires_at,p_reserved_micros,p_run,v_prior.route_sequence+1,v_prior.id,p_reroute_reason,
    v_connection.provider,v_model.requested_model,v_model.adapter_version,p_route_policy_revision,p_route_evidence);
  IF NOT becomuna_auth.generation_execution_rights_valid(p_new_execution) THEN
    RAISE EXCEPTION 'generation source rights denied' USING ERRCODE='42501';
  END IF;
  UPDATE public.generation_runs r SET work_state='queued',ready_at=clock_timestamp(),lease_owner=NULL,lease_expires_at=NULL,
    output_digest=NULL,artifact_asset_id=NULL,artifact_attached_at=NULL,accepted_at=NULL,finished_at=NULL,
    disposition_code='rerouted',revision=r.revision+1 WHERE r.id=p_run;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'generation.run_rerouted','generation_run',p_run,clock_timestamp(),
    jsonb_build_object('priorExecutionId',v_prior.id,'executionId',p_new_execution,'operationKey',p_operation_key,
      'reason',p_reroute_reason,'runRevision',v_run.revision+1));
  RETURN p_new_execution;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.read_generation_run(
  p_session uuid,p_token_digest text,p_run uuid
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_run public.generation_runs%ROWTYPE; v_result jsonb;
BEGIN
  SELECT r.* INTO v_run FROM public.generation_runs r WHERE r.id=p_run;
  PERFORM becomuna_auth.require_generation_actor(p_session,p_token_digest,v_run.organization_id);
  SELECT jsonb_build_object('id',r.id,'organizationId',r.organization_id,'jobType',r.job_type,'jobVersion',r.job_version,
    'inputDigest',r.input_digest,'contractDigest',r.contract_digest,'workState',r.work_state,'revision',r.revision,
    'leaseGeneration',r.lease_generation,'outputDigest',r.output_digest,'artifactAssetId',r.artifact_asset_id,
    'acceptedAt',r.accepted_at,'approved',false,'readyForRelease',false,
    'attempts',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',a.id,'executionId',a.execution_id,
      'attemptNumber',a.attempt_number,'leaseGeneration',a.lease_generation,'state',a.state,
      'provider',a.provider_id,'requestedModel',a.requested_model,'actualModel',a.actual_model,
      'providerReference',a.provider_reference,'artifactDigest',a.artifact_digest,'usageStatus',a.usage_status,
      'inputTokens',a.input_tokens,'outputTokens',a.output_tokens,'totalTokens',a.total_tokens) ORDER BY a.attempt_number)
      FROM public.generation_execution_attempts a WHERE a.run_id=r.id),'[]'::jsonb)) INTO v_result
  FROM public.generation_runs r WHERE r.id=p_run;
  RETURN v_result;
END $$;

-- Preserve the original command signature. Typed executions derive their sole
-- accepted attempt; authored and legacy fixture candidates keep a null attempt.
CREATE OR REPLACE FUNCTION becomuna_auth.record_production_candidate(
  p_session uuid,p_digest text,p_id uuid,p_requirement uuid,p_execution uuid,p_artifact_asset uuid,
  p_artifact_digest text,p_evaluation_digest text,p_findings_asset uuid,p_measured jsonb,
  p_blocking boolean,p_repair_of uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; org uuid; existing public.production_candidates%ROWTYPE;
  v_attempt uuid; v_contract text;
BEGIN
  SELECT organization_id INTO org FROM public.production_requirement_revisions WHERE id=p_requirement;
  actor_id:=becomuna_auth.require_knowledge_actor(p_session,p_digest,org,'evaluate_production_candidate');
  IF p_execution IS NOT NULL THEN
    SELECT r.contract_kind INTO v_contract FROM public.generation_executions e
    JOIN public.generation_runs r ON r.id=e.run_id WHERE e.id=p_execution AND e.organization_id=org;
    IF v_contract='typed' THEN
      SELECT a.id INTO v_attempt FROM public.generation_execution_attempts a
      JOIN public.generation_runs r ON r.id=a.run_id
      WHERE a.execution_id=p_execution AND a.organization_id=org AND a.state='accepted'
        AND r.work_state='accepted' AND r.output_digest=p_artifact_digest
        AND r.artifact_asset_id=p_artifact_asset;
      IF NOT FOUND THEN RAISE EXCEPTION 'typed generation attempt lineage mismatch' USING ERRCODE='23514'; END IF;
    ELSIF v_contract IS NULL THEN
      RAISE EXCEPTION 'generation execution lineage mismatch' USING ERRCODE='23514';
    END IF;
  END IF;
  SELECT * INTO existing FROM public.production_candidates WHERE id=p_id;
  IF FOUND THEN
    IF existing.requirement_revision_id=p_requirement AND existing.execution_id IS NOT DISTINCT FROM p_execution
      AND existing.attempt_id IS NOT DISTINCT FROM v_attempt AND existing.artifact_asset_id=p_artifact_asset
      AND existing.artifact_digest=p_artifact_digest AND existing.evaluation_digest=p_evaluation_digest
      AND existing.findings_asset_id=p_findings_asset AND existing.measured=p_measured
      AND existing.blocking=p_blocking AND existing.repair_of_id IS NOT DISTINCT FROM p_repair_of THEN RETURN p_id; END IF;
    RAISE EXCEPTION 'production candidate conflict' USING ERRCODE='40001';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.assets WHERE id=p_artifact_asset AND owner_id=org AND digest=p_artifact_digest)
    OR NOT EXISTS(SELECT 1 FROM public.assets WHERE id=p_findings_asset AND owner_id=org) THEN
    RAISE EXCEPTION 'production artifact unavailable' USING ERRCODE='23514';
  END IF;
  IF p_execution IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM public.generation_executions x
    JOIN public.production_requirement_revisions q ON q.id=p_requirement
    JOIN public.knowledge_package_revision_sources s ON s.revision_id=q.package_revision_id AND s.role='primary'
    WHERE x.id=p_execution AND x.organization_id=org AND x.state IN ('submitted','settled')
      AND x.artifact_digest=p_artifact_digest AND x.source_asset_id=s.asset_id AND x.source_digest=s.source_digest) THEN
    RAISE EXCEPTION 'generation execution lineage mismatch' USING ERRCODE='23514';
  END IF;
  IF p_repair_of IS NOT NULL AND NOT EXISTS(
    SELECT 1 FROM public.production_candidates p WHERE p.id=p_repair_of
      AND p.requirement_revision_id=p_requirement AND p.state<>'accepted_for_draft') THEN
    RAISE EXCEPTION 'production repair lineage mismatch' USING ERRCODE='23514';
  END IF;
  INSERT INTO public.production_candidates(id,requirement_revision_id,organization_id,execution_id,attempt_id,
    artifact_asset_id,artifact_digest,evaluation_digest,findings_asset_id,measured,blocking,repair_of_id,created_by)
  VALUES(p_id,p_requirement,org,p_execution,v_attempt,p_artifact_asset,p_artifact_digest,p_evaluation_digest,
    p_findings_asset,p_measured,p_blocking,p_repair_of,actor_id);
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'production_candidate.recorded','production_candidate',p_id,clock_timestamp(),
    jsonb_build_object('actorId',actor_id,'requirementId',p_requirement,'artifactDigest',p_artifact_digest,
      'attemptId',v_attempt,'blocking',p_blocking,'repairOfId',p_repair_of));
  RETURN p_id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.reroute_generation_run(uuid,text,uuid,integer,uuid,text,uuid,uuid,text,timestamptz,bigint,text,jsonb,text) FROM PUBLIC,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.read_generation_run(uuid,text,uuid) FROM PUBLIC,becomuna_generation_worker;
REVOKE ALL ON FUNCTION becomuna_auth.record_production_candidate(uuid,text,uuid,uuid,uuid,uuid,text,text,uuid,jsonb,boolean,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reroute_generation_run(uuid,text,uuid,integer,uuid,text,uuid,uuid,text,timestamptz,bigint,text,jsonb,text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_generation_run(uuid,text,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_production_candidate(uuid,text,uuid,uuid,uuid,uuid,text,text,uuid,jsonb,boolean,uuid) TO becomuna_app;
