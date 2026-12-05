-- 0034 operational closure: canonical structural definitions and behavioral integrity.

-- Apply through the existing migration runner after integration acceptance.

-- Exact structure names match compiler conventions. On fresh compiled schema, existing structural objects are skipped.

-- Existing source history and replay pins are not reconstructed from mutable records.

CREATE TABLE IF NOT EXISTS "institution_lifecycle_events" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "organization_id" uuid,
  "operation_id" uuid,
  "site_id" uuid,
  "owner_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "event_kind" text NOT NULL,
  "prior_status" text,
  "status" text NOT NULL,
  "recorded_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
  "actor_context_id" uuid,
  CONSTRAINT "institution_lifecycle_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "institution_lifecycle_events_check" CHECK ((num_nonnulls(organization_id, operation_id, site_id) = 1)),
  CONSTRAINT "institution_lifecycle_events_check1" CHECK (((organization_id IS NULL) OR (organization_id = owner_id))),
  CONSTRAINT "institution_lifecycle_events_check2" CHECK ((((event_kind = 'transition'::text) AND (prior_status IS NOT NULL) AND (prior_status <> status) AND (revision > 1)) OR ((event_kind = ANY (ARRAY['baseline'::text, 'created'::text])) AND (prior_status IS NULL) AND (revision = 1)))),
  CONSTRAINT "institution_lifecycle_events_check3" CHECK ((((organization_id IS NOT NULL) AND (status = ANY (ARRAY['draft'::text, 'active'::text, 'suspended'::text, 'retired'::text]))) OR ((operation_id IS NOT NULL) AND (status = ANY (ARRAY['proposed'::text, 'authorized'::text, 'active'::text, 'suspended'::text, 'closed'::text]))) OR ((site_id IS NOT NULL) AND (status = ANY (ARRAY['draft'::text, 'active'::text, 'suspended'::text, 'closed'::text]))))),
  CONSTRAINT "institution_lifecycle_events_event_kind_check" CHECK ((event_kind = ANY (ARRAY['baseline'::text, 'created'::text, 'transition'::text]))),
  CONSTRAINT "institution_lifecycle_events_revision_check" CHECK ((revision > 0)),
  CONSTRAINT "institution_lifecycle_events_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "institution_lifecycle_events_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "institution_lifecycle_events_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites" ("id"),
  CONSTRAINT "institution_lifecycle_events_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "institution_lifecycle_events_actor_context_id_fkey" FOREIGN KEY ("actor_context_id") REFERENCES "persons" ("id")
);

COMMENT ON TABLE "institution_lifecycle_events" IS 'Recorded institutional lifecycle transitions';

CREATE UNIQUE INDEX IF NOT EXISTS "institution_lifecycle_operation_revision" ON "institution_lifecycle_events" ("operation_id", "revision") WHERE (operation_id IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS "institution_lifecycle_organization_revision" ON "institution_lifecycle_events" ("organization_id", "revision") WHERE (organization_id IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS "institution_lifecycle_site_revision" ON "institution_lifecycle_events" ("site_id", "revision") WHERE (site_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS "ix_institution_lifecycle_events_organization_id" ON "institution_lifecycle_events" ("organization_id");

CREATE INDEX IF NOT EXISTS "ix_institution_lifecycle_events_operation_id" ON "institution_lifecycle_events" ("operation_id");

CREATE INDEX IF NOT EXISTS "ix_institution_lifecycle_events_site_id" ON "institution_lifecycle_events" ("site_id");

CREATE INDEX IF NOT EXISTS "ix_institution_lifecycle_events_owner_id" ON "institution_lifecycle_events" ("owner_id");

CREATE INDEX IF NOT EXISTS "ix_institution_lifecycle_events_actor_context_id" ON "institution_lifecycle_events" ("actor_context_id");

CREATE TABLE IF NOT EXISTS "enrollment_lifecycle_events" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "enrollment_id" uuid NOT NULL,
  "class_enrollment_id" uuid,
  "person_id" uuid NOT NULL,
  "deployment_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "owner_id" uuid NOT NULL,
  "class_id" uuid,
  "previous_enrollment_id" uuid,
  "previous_class_enrollment_id" uuid,
  "admission_offer_id" uuid,
  "consent_id" uuid,
  "revision" integer NOT NULL,
  "event_kind" text NOT NULL,
  "state" text NOT NULL,
  "credit_mode" text,
  "starts_at" timestamptz NOT NULL,
  "ends_at" timestamptz,
  "recorded_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
  "actor_context_id" uuid,
  CONSTRAINT "enrollment_lifecycle_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "enrollment_lifecycle_events_check" CHECK ((((event_kind = 'changed'::text) AND (revision > 1)) OR ((event_kind = ANY (ARRAY['baseline'::text, 'created'::text])) AND (revision = 1)))),
  CONSTRAINT "enrollment_lifecycle_events_check1" CHECK ((((class_enrollment_id IS NULL) AND (class_id IS NULL) AND (credit_mode IS NULL) AND (previous_class_enrollment_id IS NULL) AND (consent_id IS NULL)) OR ((class_enrollment_id IS NOT NULL) AND (class_id IS NOT NULL) AND (credit_mode IS NOT NULL) AND (previous_enrollment_id IS NULL) AND (admission_offer_id IS NULL)))),
  CONSTRAINT "enrollment_lifecycle_events_credit_mode_check" CHECK ((credit_mode = ANY (ARRAY['credit'::text, 'noncredit'::text, 'audit'::text]))),
  CONSTRAINT "enrollment_lifecycle_events_event_kind_check" CHECK ((event_kind = ANY (ARRAY['baseline'::text, 'created'::text, 'changed'::text]))),
  CONSTRAINT "enrollment_lifecycle_events_revision_check" CHECK ((revision > 0)),
  CONSTRAINT "enrollment_lifecycle_events_state_check" CHECK ((state = ANY (ARRAY['pending'::text, 'active'::text, 'withdrawn'::text, 'transferred'::text, 'completed'::text, 'cancelled'::text]))),
  CONSTRAINT "enrollment_lifecycle_events_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "enrollment_lifecycle_events_class_enrollment_id_fkey" FOREIGN KEY ("class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "enrollment_lifecycle_events_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "enrollment_lifecycle_events_deployment_id_fkey" FOREIGN KEY ("deployment_id") REFERENCES "deployments" ("id"),
  CONSTRAINT "enrollment_lifecycle_events_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "enrollment_lifecycle_events_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "enrollment_lifecycle_events_class_id_fkey" FOREIGN KEY ("class_id") REFERENCES "classes" ("id"),
  CONSTRAINT "enrollment_lifecycle_events_previous_enrollment_id_fkey" FOREIGN KEY ("previous_enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "enrollment_lifecycle_events_previous_class_enrollment_id_fkey" FOREIGN KEY ("previous_class_enrollment_id") REFERENCES "class_enrollments" ("id"),
  CONSTRAINT "enrollment_lifecycle_events_admission_offer_id_fkey" FOREIGN KEY ("admission_offer_id") REFERENCES "admission_offers" ("id"),
  CONSTRAINT "enrollment_lifecycle_events_consent_id_fkey" FOREIGN KEY ("consent_id") REFERENCES "consents" ("id"),
  CONSTRAINT "enrollment_lifecycle_events_actor_context_id_fkey" FOREIGN KEY ("actor_context_id") REFERENCES "persons" ("id")
);

COMMENT ON TABLE "enrollment_lifecycle_events" IS 'Recorded program and Class enrollment transitions';

CREATE UNIQUE INDEX IF NOT EXISTS "enrollment_lifecycle_class_revision" ON "enrollment_lifecycle_events" ("class_enrollment_id", "revision") WHERE (class_enrollment_id IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS "enrollment_lifecycle_program_revision" ON "enrollment_lifecycle_events" ("enrollment_id", "revision") WHERE (class_enrollment_id IS NULL);

CREATE INDEX IF NOT EXISTS "ix_enrollment_lifecycle_events_enrollment_id" ON "enrollment_lifecycle_events" ("enrollment_id");

CREATE INDEX IF NOT EXISTS "ix_enrollment_lifecycle_events_class_enrollment_id" ON "enrollment_lifecycle_events" ("class_enrollment_id");

CREATE INDEX IF NOT EXISTS "ix_enrollment_lifecycle_events_person_id" ON "enrollment_lifecycle_events" ("person_id");

CREATE INDEX IF NOT EXISTS "ix_enrollment_lifecycle_events_deployment_id" ON "enrollment_lifecycle_events" ("deployment_id");

CREATE INDEX IF NOT EXISTS "ix_enrollment_lifecycle_events_operation_id" ON "enrollment_lifecycle_events" ("operation_id");

CREATE INDEX IF NOT EXISTS "ix_enrollment_lifecycle_events_owner_id" ON "enrollment_lifecycle_events" ("owner_id");

CREATE INDEX IF NOT EXISTS "ix_enrollment_lifecycle_events_class_id" ON "enrollment_lifecycle_events" ("class_id");

CREATE INDEX IF NOT EXISTS "ix_enrollment_lifecycle_events_previous_enrollment_id" ON "enrollment_lifecycle_events" ("previous_enrollment_id");

CREATE INDEX IF NOT EXISTS "ix_enrollment_lifecycle_events_previous_class_enrollment_id" ON "enrollment_lifecycle_events" ("previous_class_enrollment_id");

CREATE INDEX IF NOT EXISTS "ix_enrollment_lifecycle_events_admission_offer_id" ON "enrollment_lifecycle_events" ("admission_offer_id");

CREATE INDEX IF NOT EXISTS "ix_enrollment_lifecycle_events_consent_id" ON "enrollment_lifecycle_events" ("consent_id");

CREATE INDEX IF NOT EXISTS "ix_enrollment_lifecycle_events_actor_context_id" ON "enrollment_lifecycle_events" ("actor_context_id");

CREATE TABLE IF NOT EXISTS "relationship_lifecycle_events" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "relationship_id" uuid NOT NULL,
  "source_id" uuid NOT NULL,
  "target_id" uuid NOT NULL,
  "type_id" uuid NOT NULL,
  "proposed_by" uuid NOT NULL,
  "accepted_by" uuid,
  "state" text NOT NULL,
  "valid_from" timestamptz NOT NULL,
  "valid_to" timestamptz,
  "revision" integer NOT NULL,
  "event_kind" text NOT NULL,
  "recorded_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
  "actor_context_id" uuid,
  CONSTRAINT "relationship_lifecycle_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "relationship_lifecycle_events_relationship_id_revision_key" UNIQUE ("relationship_id", "revision"),
  CONSTRAINT "relationship_lifecycle_events_check" CHECK ((source_id <> target_id)),
  CONSTRAINT "relationship_lifecycle_events_check1" CHECK (((state <> 'accepted'::text) OR (accepted_by IS NOT NULL))),
  CONSTRAINT "relationship_lifecycle_events_check2" CHECK ((((event_kind = 'changed'::text) AND (revision > 1)) OR ((event_kind = ANY (ARRAY['baseline'::text, 'created'::text])) AND (revision = 1)))),
  CONSTRAINT "relationship_lifecycle_events_event_kind_check" CHECK ((event_kind = ANY (ARRAY['baseline'::text, 'created'::text, 'changed'::text]))),
  CONSTRAINT "relationship_lifecycle_events_revision_check" CHECK ((revision > 0)),
  CONSTRAINT "relationship_lifecycle_events_state_check" CHECK ((state = ANY (ARRAY['proposed'::text, 'accepted'::text, 'rejected'::text, 'expired'::text, 'revoked'::text]))),
  CONSTRAINT "relationship_lifecycle_events_relationship_id_fkey" FOREIGN KEY ("relationship_id") REFERENCES "relationships" ("id"),
  CONSTRAINT "relationship_lifecycle_events_source_id_fkey" FOREIGN KEY ("source_id") REFERENCES "entity_refs" ("id"),
  CONSTRAINT "relationship_lifecycle_events_target_id_fkey" FOREIGN KEY ("target_id") REFERENCES "entity_refs" ("id"),
  CONSTRAINT "relationship_lifecycle_events_type_id_fkey" FOREIGN KEY ("type_id") REFERENCES "relationship_types" ("id"),
  CONSTRAINT "relationship_lifecycle_events_proposed_by_fkey" FOREIGN KEY ("proposed_by") REFERENCES "persons" ("id"),
  CONSTRAINT "relationship_lifecycle_events_accepted_by_fkey" FOREIGN KEY ("accepted_by") REFERENCES "persons" ("id"),
  CONSTRAINT "relationship_lifecycle_events_actor_context_id_fkey" FOREIGN KEY ("actor_context_id") REFERENCES "persons" ("id")
);

COMMENT ON TABLE "relationship_lifecycle_events" IS 'Recorded formal relationship state transitions';

CREATE INDEX IF NOT EXISTS "ix_relationship_lifecycle_events_relationship_id" ON "relationship_lifecycle_events" ("relationship_id");

CREATE INDEX IF NOT EXISTS "ix_relationship_lifecycle_events_source_id" ON "relationship_lifecycle_events" ("source_id");

CREATE INDEX IF NOT EXISTS "ix_relationship_lifecycle_events_target_id" ON "relationship_lifecycle_events" ("target_id");

CREATE INDEX IF NOT EXISTS "ix_relationship_lifecycle_events_type_id" ON "relationship_lifecycle_events" ("type_id");

CREATE INDEX IF NOT EXISTS "ix_relationship_lifecycle_events_proposed_by" ON "relationship_lifecycle_events" ("proposed_by");

CREATE INDEX IF NOT EXISTS "ix_relationship_lifecycle_events_accepted_by" ON "relationship_lifecycle_events" ("accepted_by");

CREATE INDEX IF NOT EXISTS "ix_relationship_lifecycle_events_actor_context_id" ON "relationship_lifecycle_events" ("actor_context_id");

CREATE TABLE IF NOT EXISTS "tag_assignment_events" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "assignment_id" uuid NOT NULL,
  "entity_id" uuid NOT NULL,
  "tag_id" uuid NOT NULL,
  "owner_id" uuid NOT NULL,
  "revision" integer NOT NULL,
  "event_kind" text NOT NULL,
  "recorded_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
  "actor_context_id" uuid,
  CONSTRAINT "tag_assignment_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "tag_assignment_events_assignment_id_revision_key" UNIQUE ("assignment_id", "revision"),
  CONSTRAINT "tag_assignment_events_check" CHECK (((event_kind <> 'baseline'::text) OR (revision = 1))),
  CONSTRAINT "tag_assignment_events_check1" CHECK (((event_kind <> 'removed'::text) OR (revision > 1))),
  CONSTRAINT "tag_assignment_events_event_kind_check" CHECK ((event_kind = ANY (ARRAY['baseline'::text, 'assigned'::text, 'removed'::text]))),
  CONSTRAINT "tag_assignment_events_revision_check" CHECK ((revision > 0)),
  CONSTRAINT "tag_assignment_events_entity_id_fkey" FOREIGN KEY ("entity_id") REFERENCES "entity_refs" ("id"),
  CONSTRAINT "tag_assignment_events_tag_id_fkey" FOREIGN KEY ("tag_id") REFERENCES "tags" ("id"),
  CONSTRAINT "tag_assignment_events_owner_id_fkey" FOREIGN KEY ("owner_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "tag_assignment_events_actor_context_id_fkey" FOREIGN KEY ("actor_context_id") REFERENCES "persons" ("id")
);

COMMENT ON TABLE "tag_assignment_events" IS 'Recorded operational tag assignment and removal';

CREATE INDEX IF NOT EXISTS "ix_tag_assignment_events_entity_id" ON "tag_assignment_events" ("entity_id");

CREATE INDEX IF NOT EXISTS "ix_tag_assignment_events_tag_id" ON "tag_assignment_events" ("tag_id");

CREATE INDEX IF NOT EXISTS "ix_tag_assignment_events_owner_id" ON "tag_assignment_events" ("owner_id");

CREATE INDEX IF NOT EXISTS "ix_tag_assignment_events_actor_context_id" ON "tag_assignment_events" ("actor_context_id");

CREATE TABLE IF NOT EXISTS "instruction_location_evidence" (
  "id" uuid NOT NULL DEFAULT gen_random_uuid(),
  "evidence_kind" text NOT NULL,
  "physical_presence_id" uuid,
  "connection_id" uuid,
  "run_id" uuid,
  "duty_event_id" uuid,
  "participant_id" uuid,
  "enrollment_id" uuid,
  "person_id" uuid NOT NULL,
  "operation_id" uuid NOT NULL,
  "operator_id" uuid NOT NULL,
  "site_id" uuid NOT NULL,
  "site_owner_id" uuid NOT NULL,
  "space_id" uuid,
  "block_id" uuid,
  "registered_device_id" uuid,
  "device_policy_id" uuid,
  "occurred_at" timestamptz NOT NULL,
  "recorded_at" timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT "instruction_location_evidence_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "instruction_location_evidence_check" CHECK ((((evidence_kind = ANY (ARRAY['room_arrival'::text, 'room_departure'::text])) AND (physical_presence_id IS NOT NULL) AND (enrollment_id IS NOT NULL) AND (block_id IS NOT NULL) AND (space_id IS NOT NULL) AND (connection_id IS NULL) AND (run_id IS NULL) AND (duty_event_id IS NULL) AND (participant_id IS NULL) AND (registered_device_id IS NULL) AND (device_policy_id IS NULL)) OR ((evidence_kind = 'registered_device_connection'::text) AND (physical_presence_id IS NULL) AND (connection_id IS NOT NULL) AND (run_id IS NOT NULL) AND (participant_id IS NOT NULL) AND (enrollment_id IS NOT NULL) AND (registered_device_id IS NOT NULL) AND (device_policy_id IS NOT NULL) AND (duty_event_id IS NULL) AND (block_id IS NULL) AND (space_id IS NULL)) OR ((evidence_kind = 'facilitator_check_in_at_run_start'::text) AND (physical_presence_id IS NULL) AND (connection_id IS NULL) AND (run_id IS NOT NULL) AND (duty_event_id IS NOT NULL) AND (block_id IS NOT NULL) AND (space_id IS NOT NULL) AND (participant_id IS NULL) AND (enrollment_id IS NULL) AND (registered_device_id IS NULL) AND (device_policy_id IS NULL)))),
  CONSTRAINT "instruction_location_evidence_evidence_kind_check" CHECK ((evidence_kind = ANY (ARRAY['room_arrival'::text, 'room_departure'::text, 'registered_device_connection'::text, 'facilitator_check_in_at_run_start'::text]))),
  CONSTRAINT "instruction_location_evidence_physical_presence_id_fkey" FOREIGN KEY ("physical_presence_id") REFERENCES "physical_presence" ("id"),
  CONSTRAINT "instruction_location_evidence_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "session_device_connections" ("id"),
  CONSTRAINT "instruction_location_evidence_run_id_fkey" FOREIGN KEY ("run_id") REFERENCES "session_delivery_runs" ("id"),
  CONSTRAINT "instruction_location_evidence_duty_event_id_fkey" FOREIGN KEY ("duty_event_id") REFERENCES "supervision_duty_events" ("id"),
  CONSTRAINT "instruction_location_evidence_participant_id_fkey" FOREIGN KEY ("participant_id") REFERENCES "session_participants" ("id"),
  CONSTRAINT "instruction_location_evidence_enrollment_id_fkey" FOREIGN KEY ("enrollment_id") REFERENCES "enrollments" ("id"),
  CONSTRAINT "instruction_location_evidence_person_id_fkey" FOREIGN KEY ("person_id") REFERENCES "persons" ("id"),
  CONSTRAINT "instruction_location_evidence_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "operations" ("id"),
  CONSTRAINT "instruction_location_evidence_operator_id_fkey" FOREIGN KEY ("operator_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "instruction_location_evidence_site_id_fkey" FOREIGN KEY ("site_id") REFERENCES "sites" ("id"),
  CONSTRAINT "instruction_location_evidence_site_owner_id_fkey" FOREIGN KEY ("site_owner_id") REFERENCES "organizations" ("id"),
  CONSTRAINT "instruction_location_evidence_space_id_fkey" FOREIGN KEY ("space_id") REFERENCES "spaces" ("id"),
  CONSTRAINT "instruction_location_evidence_block_id_fkey" FOREIGN KEY ("block_id") REFERENCES "supervision_blocks" ("id"),
  CONSTRAINT "instruction_location_evidence_registered_device_id_fkey" FOREIGN KEY ("registered_device_id") REFERENCES "site_device_registrations" ("id"),
  CONSTRAINT "instruction_location_evidence_device_policy_id_fkey" FOREIGN KEY ("device_policy_id") REFERENCES "site_device_policies" ("id")
);

COMMENT ON TABLE "instruction_location_evidence" IS 'Recorded instructional location evidence';

CREATE UNIQUE INDEX IF NOT EXISTS "instruction_location_connection" ON "instruction_location_evidence" ("connection_id") WHERE (connection_id IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS "instruction_location_facilitator" ON "instruction_location_evidence" ("run_id", "block_id") WHERE (duty_event_id IS NOT NULL);

CREATE UNIQUE INDEX IF NOT EXISTS "instruction_location_room_event" ON "instruction_location_evidence" ("physical_presence_id", "evidence_kind") WHERE (physical_presence_id IS NOT NULL);

CREATE INDEX IF NOT EXISTS "ix_instruction_location_evidence_physical_presence_id" ON "instruction_location_evidence" ("physical_presence_id");

CREATE INDEX IF NOT EXISTS "ix_instruction_location_evidence_connection_id" ON "instruction_location_evidence" ("connection_id");

CREATE INDEX IF NOT EXISTS "ix_instruction_location_evidence_run_id" ON "instruction_location_evidence" ("run_id");

CREATE INDEX IF NOT EXISTS "ix_instruction_location_evidence_duty_event_id" ON "instruction_location_evidence" ("duty_event_id");

CREATE INDEX IF NOT EXISTS "ix_instruction_location_evidence_participant_id" ON "instruction_location_evidence" ("participant_id");

CREATE INDEX IF NOT EXISTS "ix_instruction_location_evidence_enrollment_id" ON "instruction_location_evidence" ("enrollment_id");

CREATE INDEX IF NOT EXISTS "ix_instruction_location_evidence_person_id" ON "instruction_location_evidence" ("person_id");

CREATE INDEX IF NOT EXISTS "ix_instruction_location_evidence_operation_id" ON "instruction_location_evidence" ("operation_id");

CREATE INDEX IF NOT EXISTS "ix_instruction_location_evidence_operator_id" ON "instruction_location_evidence" ("operator_id");

CREATE INDEX IF NOT EXISTS "ix_instruction_location_evidence_site_id" ON "instruction_location_evidence" ("site_id");

CREATE INDEX IF NOT EXISTS "ix_instruction_location_evidence_site_owner_id" ON "instruction_location_evidence" ("site_owner_id");

CREATE INDEX IF NOT EXISTS "ix_instruction_location_evidence_space_id" ON "instruction_location_evidence" ("space_id");

CREATE INDEX IF NOT EXISTS "ix_instruction_location_evidence_block_id" ON "instruction_location_evidence" ("block_id");

CREATE INDEX IF NOT EXISTS "ix_instruction_location_evidence_registered_device_id" ON "instruction_location_evidence" ("registered_device_id");

CREATE INDEX IF NOT EXISTS "ix_instruction_location_evidence_device_policy_id" ON "instruction_location_evidence" ("device_policy_id");

ALTER TABLE "purchase_order_lines" ADD COLUMN IF NOT EXISTS "requested_deployment_id" uuid;

DO $structural$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='purchase_order_lines'::regclass AND conname='purchase_order_lines_requested_deployment_id_fkey') THEN
  ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_requested_deployment_id_fkey" FOREIGN KEY ("requested_deployment_id") REFERENCES "deployments" ("id");
 END IF;
END $structural$;

DO $structural$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='class_completion_policies'::regclass AND conname='class_completion_policy_nonoverlap') THEN
  ALTER TABLE "class_completion_policies" ADD CONSTRAINT "class_completion_policy_nonoverlap" EXCLUDE USING gist ("class_id" WITH =, tstzrange(valid_from, valid_to, '[)'::text) WITH &&);
 END IF;
END $structural$;

DO $structural$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='class_completion_policies'::regclass AND conname='class_completion_policy_positive_interval') THEN
  ALTER TABLE "class_completion_policies" ADD CONSTRAINT "class_completion_policy_positive_interval" CHECK (((valid_to IS NULL) OR (valid_to > valid_from)));
 END IF;
END $structural$;

DO $structural$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='funding_awards'::regclass AND conname='funding_award_positive_amount') THEN
  ALTER TABLE "funding_awards" ADD CONSTRAINT "funding_award_positive_amount" CHECK ((amount > (0)::numeric));
 END IF;
END $structural$;

DO $structural$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='funding_disbursements'::regclass AND conname='funding_disbursement_positive_amount') THEN
  ALTER TABLE "funding_disbursements" ADD CONSTRAINT "funding_disbursement_positive_amount" CHECK ((amount > (0)::numeric));
 END IF;
END $structural$;

DO $structural$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='guardian_authorities'::regclass AND conname='guardian_authority_distinct_parties') THEN
  ALTER TABLE "guardian_authorities" ADD CONSTRAINT "guardian_authority_distinct_parties" CHECK ((guardian_id <> dependent_id));
 END IF;
END $structural$;

DO $structural$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='guardian_authorities'::regclass AND conname='guardian_authority_valid_interval') THEN
  ALTER TABLE "guardian_authorities" ADD CONSTRAINT "guardian_authority_valid_interval" CHECK (((valid_to IS NULL) OR (valid_to > valid_from)));
 END IF;
END $structural$;

CREATE INDEX IF NOT EXISTS "ix_purchase_order_lines_requested_deployment_id" ON "purchase_order_lines" ("requested_deployment_id");

-- Behavioral source: institution-lifecycle-candidate.sql (9088952a9ab2851fba7542ee84eb87b0ecbf407b)

-- Phase 04B candidate, NOT a numbered migration. Apply only on a disposable database.
-- Acquire source locks before baseline capture; install in one transaction.
LOCK TABLE public.organizations, public.operations, public.sites IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE public.institution_lifecycle_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.institution_lifecycle_events FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON public.institution_lifecycle_events FROM becomuna_api_runtime;
  END IF;
END $runtime$;

INSERT INTO public.institution_lifecycle_events(organization_id,owner_id,revision,event_kind,status)
 SELECT id,id,1,'baseline',status FROM public.organizations;

INSERT INTO public.institution_lifecycle_events(operation_id,owner_id,revision,event_kind,status)
 SELECT id,operator_id,1,'baseline',status FROM public.operations;

INSERT INTO public.institution_lifecycle_events(site_id,owner_id,revision,event_kind,status)
 SELECT id,owner_id,1,'baseline',status FROM public.sites;

CREATE FUNCTION becomuna_auth.capture_institution_lifecycle() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $capture$
DECLARE v_owner uuid; v_org uuid; v_op uuid; v_site uuid; v_revision integer; v_actor uuid; v_prior text; v_kind text;
BEGIN
  IF TG_OP='UPDATE' AND OLD.status IS NOT DISTINCT FROM NEW.status THEN RETURN NEW; END IF;
  CASE TG_TABLE_NAME
    WHEN 'organizations' THEN v_org:=NEW.id; v_owner:=NEW.id;
    WHEN 'operations' THEN v_op:=NEW.id; v_owner:=NEW.operator_id;
    WHEN 'sites' THEN v_site:=NEW.id; v_owner:=NEW.owner_id;
    ELSE RAISE EXCEPTION 'unexpected lifecycle source';
  END CASE;
  IF TG_OP='INSERT' THEN v_revision:=1; v_kind:='created';
  ELSE
    SELECT revision+1 INTO STRICT v_revision
      FROM public.institution_lifecycle_events
      WHERE (v_org IS NOT NULL AND organization_id=v_org)
         OR (v_op IS NOT NULL AND operation_id=v_op)
         OR (v_site IS NOT NULL AND site_id=v_site)
      ORDER BY revision DESC LIMIT 1;
    v_kind:='transition'; v_prior:=OLD.status;
  END IF;
  -- This is request context, not an independent authentication assertion.
  SELECT id INTO v_actor FROM public.persons WHERE id=becomuna_auth.actor();
  INSERT INTO public.institution_lifecycle_events(organization_id,operation_id,site_id,owner_id,revision,event_kind,prior_status,status,actor_context_id)
    VALUES(v_org,v_op,v_site,v_owner,v_revision,v_kind,v_prior,NEW.status,v_actor);
  RETURN NEW;
END $capture$;

REVOKE ALL ON FUNCTION becomuna_auth.capture_institution_lifecycle() FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON FUNCTION becomuna_auth.capture_institution_lifecycle() FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE FUNCTION becomuna_auth.protect_institution_lifecycle() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $protect$
BEGIN RAISE EXCEPTION 'institution lifecycle evidence is append only' USING ERRCODE='check_violation'; END $protect$;

REVOKE ALL ON FUNCTION becomuna_auth.protect_institution_lifecycle() FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON FUNCTION becomuna_auth.protect_institution_lifecycle() FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE TRIGGER institution_lifecycle_immutable BEFORE UPDATE OR DELETE ON public.institution_lifecycle_events FOR EACH ROW EXECUTE FUNCTION becomuna_auth.protect_institution_lifecycle();

CREATE TRIGGER organizations_capture_lifecycle AFTER INSERT OR UPDATE OF status ON public.organizations FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_institution_lifecycle();

CREATE TRIGGER operations_capture_lifecycle AFTER INSERT OR UPDATE OF status ON public.operations FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_institution_lifecycle();

CREATE TRIGGER sites_capture_lifecycle AFTER INSERT OR UPDATE OF status ON public.sites FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_institution_lifecycle();

-- Behavioral source: enrollment-lifecycle-candidate.sql (f5814f77b6606eff131f59dd1d8f6ff0f9559fcc)

-- Unallocated Phase 04B candidate. Disposable databases only. Atomic install.
LOCK TABLE public.enrollments, public.class_enrollments IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE public.enrollment_lifecycle_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.enrollment_lifecycle_events FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON public.enrollment_lifecycle_events FROM becomuna_api_runtime;
  END IF;
END $runtime$;

INSERT INTO public.enrollment_lifecycle_events(enrollment_id,person_id,deployment_id,operation_id,owner_id,previous_enrollment_id,admission_offer_id,revision,event_kind,state,starts_at,ends_at)
 SELECT e.id,e.person_id,e.deployment_id,d.operation_id,o.operator_id,e.previous_enrollment_id,e.admission_offer_id,1,'baseline',e.state,e.starts_at,e.ends_at
 FROM public.enrollments e JOIN public.deployments d ON d.id=e.deployment_id JOIN public.operations o ON o.id=d.operation_id;

INSERT INTO public.enrollment_lifecycle_events(enrollment_id,class_enrollment_id,person_id,deployment_id,operation_id,owner_id,class_id,previous_class_enrollment_id,consent_id,revision,event_kind,state,credit_mode,starts_at,ends_at)
 SELECT e.enrollment_id,e.id,e.person_id,e.deployment_id,e.operation_id,o.operator_id,e.class_id,e.previous_id,e.consent_id,1,'baseline',e.state,e.credit_mode,e.starts_at,e.ends_at
 FROM public.class_enrollments e JOIN public.operations o ON o.id=e.operation_id;

CREATE FUNCTION becomuna_auth.capture_enrollment_lifecycle() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $capture$
DECLARE v_revision integer; v_kind text; v_actor uuid; v_operation uuid; v_owner uuid;
BEGIN
  IF TG_OP='UPDATE' AND NEW IS NOT DISTINCT FROM OLD THEN RETURN NEW; END IF;
  IF TG_OP='INSERT' THEN v_revision:=1; v_kind:='created';
  ELSE
    IF TG_TABLE_NAME='enrollments' THEN
      SELECT revision+1 INTO STRICT v_revision FROM public.enrollment_lifecycle_events WHERE enrollment_id=NEW.id AND class_enrollment_id IS NULL ORDER BY revision DESC LIMIT 1;
    ELSIF TG_TABLE_NAME='class_enrollments' THEN
      SELECT revision+1 INTO STRICT v_revision FROM public.enrollment_lifecycle_events WHERE class_enrollment_id=NEW.id ORDER BY revision DESC LIMIT 1;
    ELSE RAISE EXCEPTION 'unexpected lifecycle source';
    END IF;
    v_kind:='changed';
  END IF;
  SELECT id INTO v_actor FROM public.persons WHERE id=becomuna_auth.actor();
  IF TG_TABLE_NAME='enrollments' THEN
    SELECT d.operation_id,o.operator_id INTO STRICT v_operation,v_owner FROM public.deployments d JOIN public.operations o ON o.id=d.operation_id WHERE d.id=NEW.deployment_id;
    INSERT INTO public.enrollment_lifecycle_events(enrollment_id,person_id,deployment_id,operation_id,owner_id,previous_enrollment_id,admission_offer_id,revision,event_kind,state,starts_at,ends_at,actor_context_id)
    VALUES(NEW.id,NEW.person_id,NEW.deployment_id,v_operation,v_owner,NEW.previous_enrollment_id,NEW.admission_offer_id,v_revision,v_kind,NEW.state,NEW.starts_at,NEW.ends_at,v_actor);
  ELSIF TG_TABLE_NAME='class_enrollments' THEN
    SELECT operator_id INTO STRICT v_owner FROM public.operations WHERE id=NEW.operation_id;
    INSERT INTO public.enrollment_lifecycle_events(enrollment_id,class_enrollment_id,person_id,deployment_id,operation_id,owner_id,class_id,previous_class_enrollment_id,consent_id,revision,event_kind,state,credit_mode,starts_at,ends_at,actor_context_id)
    VALUES(NEW.enrollment_id,NEW.id,NEW.person_id,NEW.deployment_id,NEW.operation_id,v_owner,NEW.class_id,NEW.previous_id,NEW.consent_id,v_revision,v_kind,NEW.state,NEW.credit_mode,NEW.starts_at,NEW.ends_at,v_actor);
  ELSE RAISE EXCEPTION 'unexpected lifecycle source';
  END IF;
  RETURN NEW;
END $capture$;

REVOKE ALL ON FUNCTION becomuna_auth.capture_enrollment_lifecycle() FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON FUNCTION becomuna_auth.capture_enrollment_lifecycle() FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE FUNCTION becomuna_auth.protect_enrollment_lifecycle() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $protect$
BEGIN RAISE EXCEPTION 'enrollment lifecycle evidence is append only' USING ERRCODE='check_violation'; END $protect$;

REVOKE ALL ON FUNCTION becomuna_auth.protect_enrollment_lifecycle() FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON FUNCTION becomuna_auth.protect_enrollment_lifecycle() FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE TRIGGER enrollment_lifecycle_immutable BEFORE UPDATE OR DELETE ON public.enrollment_lifecycle_events FOR EACH ROW EXECUTE FUNCTION becomuna_auth.protect_enrollment_lifecycle();

CREATE TRIGGER enrollments_capture_lifecycle AFTER INSERT OR UPDATE ON public.enrollments FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_enrollment_lifecycle();

CREATE TRIGGER class_enrollments_capture_lifecycle AFTER INSERT OR UPDATE ON public.class_enrollments FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_enrollment_lifecycle();

-- Behavioral source: classification-lifecycle-candidate.sql (fa9e13d5ca9cc67037e4edcca88d21cef79cde69)

-- Unallocated candidate: formal affiliation history and tag assignment evidence.
-- Keep current relationships and entity_tags as the operational authority.
LOCK TABLE public.relationships, public.entity_tags IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE public.relationship_lifecycle_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.relationship_lifecycle_events FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON public.relationship_lifecycle_events FROM becomuna_api_runtime;
  END IF;
END $runtime$;

INSERT INTO public.relationship_lifecycle_events(relationship_id,source_id,target_id,type_id,proposed_by,accepted_by,state,valid_from,valid_to,revision,event_kind)
 SELECT id,source_id,target_id,type_id,proposed_by,accepted_by,state,valid_from,valid_to,1,'baseline' FROM public.relationships;

CREATE FUNCTION becomuna_auth.capture_relationship_lifecycle() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $rel$
DECLARE v_revision integer; v_kind text; v_actor uuid;
BEGIN
 IF TG_OP='UPDATE' AND ROW(NEW.source_id,NEW.target_id,NEW.type_id,NEW.proposed_by,NEW.accepted_by,NEW.state,NEW.valid_from,NEW.valid_to) IS NOT DISTINCT FROM ROW(OLD.source_id,OLD.target_id,OLD.type_id,OLD.proposed_by,OLD.accepted_by,OLD.state,OLD.valid_from,OLD.valid_to) THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' THEN v_revision:=1; v_kind:='created';
 ELSE SELECT revision+1 INTO STRICT v_revision FROM public.relationship_lifecycle_events WHERE relationship_id=NEW.id ORDER BY revision DESC LIMIT 1; v_kind:='changed'; END IF;
 SELECT id INTO v_actor FROM public.persons WHERE id=becomuna_auth.actor();
 INSERT INTO public.relationship_lifecycle_events(relationship_id,source_id,target_id,type_id,proposed_by,accepted_by,state,valid_from,valid_to,revision,event_kind,actor_context_id)
 VALUES(NEW.id,NEW.source_id,NEW.target_id,NEW.type_id,NEW.proposed_by,NEW.accepted_by,NEW.state,NEW.valid_from,NEW.valid_to,v_revision,v_kind,v_actor);
 RETURN NEW;
END $rel$;

REVOKE ALL ON FUNCTION becomuna_auth.capture_relationship_lifecycle() FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON FUNCTION becomuna_auth.capture_relationship_lifecycle() FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE TRIGGER relationships_capture_lifecycle AFTER INSERT OR UPDATE ON public.relationships FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_relationship_lifecycle();

ALTER TABLE public.tag_assignment_events ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.tag_assignment_events FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON public.tag_assignment_events FROM becomuna_api_runtime;
  END IF;
END $runtime$;

INSERT INTO public.tag_assignment_events(assignment_id,entity_id,tag_id,owner_id,revision,event_kind)
 SELECT a.id,a.entity_id,a.tag_id,t.owner_id,1,'baseline' FROM public.entity_tags a JOIN public.tags t ON t.id=a.tag_id;

CREATE FUNCTION becomuna_auth.capture_tag_assignment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $tag$
DECLARE v_assignment uuid; v_entity uuid; v_tag uuid; v_owner uuid; v_revision integer; v_prior text; v_actor uuid; v_kind text;
BEGIN
 IF TG_OP='UPDATE' THEN
   IF ROW(NEW.id,NEW.entity_id,NEW.tag_id) IS DISTINCT FROM ROW(OLD.id,OLD.entity_id,OLD.tag_id) THEN
     RAISE EXCEPTION 'tag assignment identity is immutable; use canonical remove and assign commands' USING ERRCODE='check_violation';
   END IF;
   RETURN NEW;
 END IF;
 IF TG_OP='DELETE' THEN v_assignment:=OLD.id; v_entity:=OLD.entity_id; v_tag:=OLD.tag_id; v_kind:='removed';
 ELSE v_assignment:=NEW.id; v_entity:=NEW.entity_id; v_tag:=NEW.tag_id; v_kind:='assigned'; END IF;
 SELECT t.owner_id INTO STRICT v_owner FROM public.tags t WHERE t.id=v_tag;
 SELECT revision,event_kind INTO v_revision,v_prior FROM public.tag_assignment_events WHERE assignment_id=v_assignment ORDER BY revision DESC LIMIT 1;
 IF (v_kind='removed' AND (v_prior IS NULL OR v_prior='removed')) OR (v_kind='assigned' AND v_prior IS NOT NULL AND v_prior<>'removed') THEN
   RAISE EXCEPTION 'tag assignment history conflict' USING ERRCODE='check_violation';
 END IF;
 SELECT id INTO v_actor FROM public.persons WHERE id=becomuna_auth.actor();
 INSERT INTO public.tag_assignment_events(assignment_id,entity_id,tag_id,owner_id,revision,event_kind,actor_context_id)
 VALUES(v_assignment,v_entity,v_tag,v_owner,coalesce(v_revision,0)+1,v_kind,v_actor);
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $tag$;

REVOKE ALL ON FUNCTION becomuna_auth.capture_tag_assignment() FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON FUNCTION becomuna_auth.capture_tag_assignment() FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE TRIGGER entity_tags_capture_assignment AFTER INSERT OR UPDATE OR DELETE ON public.entity_tags FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_tag_assignment();

CREATE FUNCTION becomuna_auth.protect_classification_evidence() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $protect$
BEGIN RAISE EXCEPTION 'classification evidence is append only' USING ERRCODE='check_violation'; END $protect$;

REVOKE ALL ON FUNCTION becomuna_auth.protect_classification_evidence() FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON FUNCTION becomuna_auth.protect_classification_evidence() FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE TRIGGER relationship_lifecycle_immutable BEFORE UPDATE OR DELETE ON public.relationship_lifecycle_events FOR EACH ROW EXECUTE FUNCTION becomuna_auth.protect_classification_evidence();

CREATE TRIGGER tag_assignment_events_immutable BEFORE UPDATE OR DELETE ON public.tag_assignment_events FOR EACH ROW EXECUTE FUNCTION becomuna_auth.protect_classification_evidence();

-- Behavioral source: instruction-location-candidate.sql (cf83c02ea6ae016c865808c8b69a2ded69cfa665)

-- Phase 04B unallocated candidate: observed location evidence, not attendance.
-- No backfill from mutable room/device assignments. Pre-install location unknown.
LOCK TABLE public.physical_presence, public.session_device_connections, public.session_delivery_runs IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE public.instruction_location_evidence ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.instruction_location_evidence FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON public.instruction_location_evidence FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE FUNCTION becomuna_auth.capture_room_location() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $room$
DECLARE v_kind text; v_at timestamptz; v_pin public.instruction_location_evidence%ROWTYPE;
BEGIN
 IF TG_OP='INSERT' THEN v_kind:='room_arrival'; v_at:=NEW.arrived_at;
 ELSIF OLD.departed_at IS NULL AND NEW.departed_at IS NOT NULL THEN v_kind:='room_departure'; v_at:=NEW.departed_at;
 ELSE RETURN NEW; END IF;
 IF v_kind='room_departure' THEN
  -- Use arrival pin, not current room/site ownership. Unknown prior arrival remains unknown.
  SELECT * INTO v_pin FROM public.instruction_location_evidence WHERE physical_presence_id=NEW.id AND evidence_kind='room_arrival';
  IF NOT FOUND THEN RETURN NEW; END IF;
  INSERT INTO public.instruction_location_evidence(evidence_kind,physical_presence_id,enrollment_id,person_id,operation_id,operator_id,site_id,site_owner_id,space_id,block_id,occurred_at)
  VALUES(v_kind,NEW.id,v_pin.enrollment_id,v_pin.person_id,v_pin.operation_id,v_pin.operator_id,v_pin.site_id,v_pin.site_owner_id,v_pin.space_id,v_pin.block_id,v_at);
 ELSE
  INSERT INTO public.instruction_location_evidence(evidence_kind,physical_presence_id,enrollment_id,person_id,operation_id,operator_id,site_id,site_owner_id,space_id,block_id,occurred_at)
  SELECT v_kind,NEW.id,NEW.enrollment_id,NEW.person_id,b.operation_id,o.operator_id,s.id,s.owner_id,sp.id,b.id,v_at
  FROM public.supervision_blocks b JOIN public.spaces sp ON sp.id=b.space_id JOIN public.sites s ON s.id=sp.site_id
  JOIN public.operations o ON o.id=b.operation_id JOIN public.enrollments e ON e.id=NEW.enrollment_id
  JOIN public.deployments d ON d.id=e.deployment_id AND d.operation_id=b.operation_id
  WHERE b.id=NEW.block_id AND s.kind='physical' AND sp.kind<>'virtual'
    AND EXISTS(SELECT 1 FROM public.operation_sites os WHERE os.operation_id=b.operation_id AND os.site_id=s.id AND os.valid_from<=v_at AND (os.valid_to IS NULL OR os.valid_to>v_at));
 END IF;
 RETURN NEW;
END $room$;

CREATE FUNCTION becomuna_auth.capture_registered_device_location() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $device$
BEGIN
 -- Registration is device association only, not verified physical presence.
 INSERT INTO public.instruction_location_evidence(evidence_kind,connection_id,run_id,participant_id,enrollment_id,person_id,operation_id,operator_id,site_id,site_owner_id,registered_device_id,device_policy_id,occurred_at)
 SELECT 'registered_device_connection',NEW.id,NEW.run_id,NEW.participant_id,ce.enrollment_id,ce.person_id,ce.operation_id,o.operator_id,s.id,s.owner_id,dev.id,pol.id,NEW.connected_at
 FROM public.session_participants p JOIN public.class_enrollments ce ON ce.id=p.class_enrollment_id
 JOIN public.session_delivery_runs r ON r.id=NEW.run_id AND r.session_id=p.session_id
 JOIN public.operations o ON o.id=ce.operation_id
 JOIN public.site_device_registrations dev ON dev.id=NEW.registered_device_id
 JOIN public.site_device_policies pol ON pol.id=NEW.device_policy_id AND pol.site_id=dev.site_id
 JOIN public.sites s ON s.id=dev.site_id
 WHERE p.id=NEW.participant_id AND pol.valid_from<=NEW.connected_at AND (pol.valid_to IS NULL OR pol.valid_to>NEW.connected_at)
 AND EXISTS(SELECT 1 FROM public.operation_sites os WHERE os.operation_id=ce.operation_id AND os.site_id=s.id AND os.valid_from<=NEW.connected_at AND (os.valid_to IS NULL OR os.valid_to>NEW.connected_at));
 RETURN NEW;
END $device$;

CREATE FUNCTION becomuna_auth.capture_run_facilitator_location() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $run$
BEGIN
 IF NEW.state<>'running' OR NEW.started_at IS NULL THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND OLD.state='running' THEN RETURN NEW; END IF;
 INSERT INTO public.instruction_location_evidence(evidence_kind,run_id,duty_event_id,person_id,operation_id,operator_id,site_id,site_owner_id,space_id,block_id,occurred_at)
 SELECT 'facilitator_check_in_at_run_start',NEW.id,de.id,NEW.facilitator_id,o.id,o.operator_id,s.id,s.owner_id,sp.id,b.id,NEW.started_at
 FROM public.class_sessions cs JOIN public.classes c ON c.id=cs.class_id JOIN public.deployments d ON d.id=c.deployment_id
 JOIN public.operations o ON o.id=d.operation_id
 JOIN public.supervision_blocks b ON b.event_id=cs.event_id AND b.operation_id=o.id
 JOIN public.spaces sp ON sp.id=b.space_id JOIN public.sites s ON s.id=sp.site_id
 JOIN public.supervision_staff ss ON ss.block_id=b.id AND ss.person_id=NEW.facilitator_id AND ss.role='primary'
 JOIN public.staff_assignments sa ON sa.id=ss.staff_assignment_id AND sa.person_id=ss.person_id AND sa.operation_id=o.id
 JOIN LATERAL (SELECT x.id,x.kind FROM public.supervision_duty_events x WHERE x.supervision_staff_id=ss.id AND x.occurred_at<=NEW.started_at ORDER BY x.occurred_at DESC,x.id DESC LIMIT 1) de ON de.kind='check_in'
 WHERE cs.id=NEW.session_id AND s.kind='physical' AND sp.kind<>'virtual'
 AND ss.assigned_at<=NEW.started_at AND (ss.released_at IS NULL OR ss.released_at>NEW.started_at)
 AND sa.valid_from<=NEW.started_at AND (sa.valid_to IS NULL OR sa.valid_to>NEW.started_at)
 AND EXISTS(SELECT 1 FROM public.operation_sites os WHERE os.operation_id=o.id AND os.site_id=s.id AND os.valid_from<=NEW.started_at AND (os.valid_to IS NULL OR os.valid_to>NEW.started_at));
 RETURN NEW;
END $run$;

CREATE FUNCTION becomuna_auth.protect_instruction_location() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $protect$
BEGIN RAISE EXCEPTION 'instruction location evidence is append only' USING ERRCODE='check_violation'; END $protect$;

REVOKE ALL ON FUNCTION becomuna_auth.capture_room_location(),becomuna_auth.capture_registered_device_location(),becomuna_auth.capture_run_facilitator_location(),becomuna_auth.protect_instruction_location() FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON FUNCTION becomuna_auth.capture_room_location(),becomuna_auth.capture_registered_device_location(),becomuna_auth.capture_run_facilitator_location(),becomuna_auth.protect_instruction_location() FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE TRIGGER physical_presence_capture_location AFTER INSERT OR UPDATE OF departed_at ON public.physical_presence FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_room_location();

CREATE TRIGGER session_device_capture_location AFTER INSERT ON public.session_device_connections FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_registered_device_location();

CREATE TRIGGER session_run_capture_facilitator_location AFTER INSERT OR UPDATE OF state ON public.session_delivery_runs FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_run_facilitator_location();

CREATE TRIGGER instruction_location_immutable BEFORE UPDATE OR DELETE ON public.instruction_location_evidence FOR EACH ROW EXECUTE FUNCTION becomuna_auth.protect_instruction_location();

-- Behavioral source: completion-policy-integrity-candidate.sql (43e8495fcf5d66474ed09aa1747515f09a15a580)

-- Unallocated Phase 04B completion policy integrity candidate. Apply only to isolated database.
-- Existing outcome evidence/version tables remain canonical.
LOCK TABLE public.completion_policy_versions, public.class_completion_policies IN SHARE ROW EXCLUSIVE MODE;

CREATE FUNCTION becomuna_auth.protect_published_completion_policy() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $guard$
BEGIN
 IF OLD.state IN ('published','retired') AND
    ((to_jsonb(NEW)-'state') IS DISTINCT FROM (to_jsonb(OLD)-'state')
      OR (OLD.state='published' AND NEW.state NOT IN ('published','retired'))
      OR (OLD.state='retired' AND NEW.state<>'retired')) THEN
   RAISE EXCEPTION 'published completion policy content is immutable' USING ERRCODE='check_violation';
 END IF;
 RETURN NEW;
END $guard$;

REVOKE ALL ON FUNCTION becomuna_auth.protect_published_completion_policy() FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON FUNCTION becomuna_auth.protect_published_completion_policy() FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE TRIGGER completion_policy_published_immutable BEFORE UPDATE ON public.completion_policy_versions FOR EACH ROW EXECUTE FUNCTION becomuna_auth.protect_published_completion_policy();

CREATE OR REPLACE FUNCTION becomuna_auth.publish_completion_policy(p_session uuid, p_digest text, p_owner uuid, p_policy uuid, p_code text, p_revision integer, p_requires_course boolean, p_requires_time boolean, p_minimum_minutes integer, p_rules jsonb)
 RETURNS TABLE(policy_id uuid, code text, revision integer, state text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
DECLARE actor_id uuid; existing completion_policy_versions%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT becomuna_auth.actor_has_organization_permission(p_owner, 'write_catalog')
     AND NOT becomuna_auth.actor_has_organization_permission(p_owner, 'manage_organization') THEN
    RAISE EXCEPTION 'completion policy not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM completion_policy_versions WHERE id = p_policy;
  IF FOUND THEN
    IF existing.owner_id IS DISTINCT FROM p_owner OR existing.code IS DISTINCT FROM p_code
       OR existing.revision IS DISTINCT FROM p_revision
       OR existing.requires_course_completion IS DISTINCT FROM p_requires_course
       OR existing.requires_verified_time IS DISTINCT FROM p_requires_time
       OR existing.minimum_verified_minutes IS DISTINCT FROM p_minimum_minutes
       OR existing.rules IS DISTINCT FROM COALESCE(p_rules, '{}'::jsonb) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.code, existing.revision, existing.state;
    RETURN;
  END IF;
  INSERT INTO completion_policy_versions(
    id, owner_id, code, revision, requires_course_completion, requires_verified_time,
    minimum_verified_minutes, rules, state
  ) VALUES (
    p_policy, p_owner, p_code, p_revision, p_requires_course, p_requires_time,
    p_minimum_minutes, COALESCE(p_rules, '{}'::jsonb), 'published'
  );
  RETURN QUERY SELECT p_policy, p_code, p_revision, 'published'::text;
END $command$;

CREATE OR REPLACE FUNCTION becomuna_auth.adopt_class_completion_policy(p_session uuid, p_digest text, p_adoption uuid, p_class uuid, p_policy uuid, p_valid_from timestamp with time zone)
 RETURNS TABLE(adoption_id uuid, class_id uuid, policy_id uuid, valid_from timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  policy completion_policy_versions%ROWTYPE;
  existing class_completion_policies%ROWTYPE;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL OR dep.id IS NULL THEN
    RAISE EXCEPTION 'completion adoption not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, dep.operation_id, dep.id, cls.id, 'write_enrollment'
  );
  SELECT * INTO policy FROM completion_policy_versions WHERE id = p_policy FOR SHARE;
  SELECT * INTO existing FROM class_completion_policies WHERE id = p_adoption;
  IF FOUND THEN
    IF existing.class_id IS DISTINCT FROM p_class
       OR existing.policy_version_id IS DISTINCT FROM p_policy
       OR existing.valid_from IS DISTINCT FROM p_valid_from THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.class_id, existing.policy_version_id, existing.valid_from;
    RETURN;
  END IF;
  IF policy.id IS NULL OR policy.state <> 'published' THEN
    RAISE EXCEPTION 'completion policy unavailable' USING ERRCODE = 'check_violation';
  END IF;
  IF p_valid_from IS NULL OR EXISTS (
    SELECT 1 FROM class_completion_policies cp
    WHERE cp.class_id=p_class AND cp.valid_from>=p_valid_from
  ) THEN
    RAISE EXCEPTION 'completion policy adoption must advance timeline' USING ERRCODE='check_violation';
  END IF;
  UPDATE class_completion_policies
  SET valid_to = p_valid_from
  WHERE class_id = p_class AND valid_from < p_valid_from
    AND (valid_to IS NULL OR valid_to > p_valid_from);
  INSERT INTO class_completion_policies(id, class_id, policy_version_id, valid_from, valid_to)
  VALUES (p_adoption, p_class, p_policy, p_valid_from, NULL);
  RETURN QUERY SELECT p_adoption, p_class, p_policy, p_valid_from;
END $command$;

CREATE OR REPLACE FUNCTION becomuna_auth.record_class_completion(p_session uuid, p_digest text, p_class_enrollment uuid, p_outcome uuid, p_policy uuid, p_result jsonb)
 RETURNS TABLE(outcome_id uuid, class_enrollment_id uuid, kind text, policy_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  ce class_enrollments%ROWTYPE;
  policy completion_policy_versions%ROWTYPE;
  adoption class_completion_policies%ROWTYPE;
  existing class_outcomes%ROWTYPE;
  verified_minutes numeric(18,6);
  activity_count integer;
  prior_outcome_id uuid;
BEGIN
  SELECT * INTO ce FROM class_enrollments WHERE id = p_class_enrollment FOR UPDATE;
  IF ce.id IS NULL THEN
    RAISE EXCEPTION 'completion not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, ce.operation_id, ce.deployment_id, ce.class_id, 'write_enrollment'
  );
  SELECT * INTO existing FROM class_outcomes WHERE id = p_outcome;
  IF FOUND THEN
    IF existing.class_enrollment_id IS DISTINCT FROM p_class_enrollment
       OR existing.completion_policy_version_id IS DISTINCT FROM p_policy
       OR existing.kind IS DISTINCT FROM 'completion'
       OR existing.result IS DISTINCT FROM COALESCE(p_result, '{}'::jsonb) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.class_enrollment_id, existing.kind,
      existing.completion_policy_version_id;
    RETURN;
  END IF;
  SELECT * INTO policy FROM completion_policy_versions WHERE id = p_policy FOR SHARE;
  IF policy.id IS NULL OR policy.state <> 'published' THEN
    RAISE EXCEPTION 'completion policy unavailable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO adoption FROM class_completion_policies
  WHERE class_id = ce.class_id
    AND policy_version_id = p_policy
    AND valid_from <= now()
    AND (valid_to IS NULL OR valid_to > now())
  ORDER BY valid_from DESC
  LIMIT 1;
  IF adoption.id IS NULL THEN
    RAISE EXCEPTION 'completion policy not adopted for class' USING ERRCODE = 'check_violation';
  END IF;
  IF policy.requires_verified_time THEN
    SELECT COALESCE(SUM(minutes), 0) INTO verified_minutes
    FROM verified_learning_time
    WHERE class_enrollment_id = ce.id
      AND decision = 'verified'
      AND is_current;
    IF verified_minutes < COALESCE(policy.minimum_verified_minutes, 0) THEN
      RAISE EXCEPTION 'verified learning time requirement unmet' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF policy.requires_course_completion THEN
    SELECT count(*) INTO activity_count
    FROM activity_completions
    WHERE class_enrollment_id = ce.id;
    IF activity_count < 1 THEN
      RAISE EXCEPTION 'course completion evidence unmet' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  SELECT outcome.id INTO prior_outcome_id
  FROM class_outcomes AS outcome
  WHERE outcome.class_enrollment_id = p_class_enrollment
    AND outcome.kind = 'completion'
    AND outcome.is_current
  ORDER BY outcome.decided_at DESC
  LIMIT 1;
  UPDATE class_outcomes AS outcome
  SET is_current = false
  WHERE outcome.class_enrollment_id = p_class_enrollment
    AND outcome.kind = 'completion'
    AND outcome.is_current;
  INSERT INTO class_outcomes(
    id, class_enrollment_id, kind, result, actor_id, decided_at, is_current,
    completion_policy_version_id, class_id, supersedes_id
  ) VALUES (
    p_outcome, p_class_enrollment, 'completion', COALESCE(p_result, '{}'::jsonb),
    actor_id, now(), true, p_policy, ce.class_id, prior_outcome_id
  );
  INSERT INTO class_outcome_evidence(id, outcome_id, activity_completion_id)
  SELECT gen_random_uuid(), p_outcome, ac.id
  FROM activity_completions ac
  WHERE ac.class_enrollment_id = ce.id
    AND NOT EXISTS (
      SELECT 1 FROM class_outcome_evidence e
      WHERE e.outcome_id = p_outcome AND e.activity_completion_id = ac.id
    );
  INSERT INTO class_outcome_evidence(id, outcome_id, verified_learning_time_id)
  SELECT gen_random_uuid(), p_outcome, vlt.id
  FROM verified_learning_time vlt
  WHERE vlt.class_enrollment_id = ce.id
    AND vlt.decision = 'verified'
    AND vlt.is_current
    AND NOT EXISTS (
      SELECT 1 FROM class_outcome_evidence e
      WHERE e.outcome_id = p_outcome AND e.verified_learning_time_id = vlt.id
    );
  UPDATE class_enrollments AS enrollment
  SET state = 'completed', ends_at = now()
  WHERE enrollment.id = p_class_enrollment AND enrollment.state = 'active';
  RETURN QUERY SELECT p_outcome, p_class_enrollment, 'completion'::text, p_policy;
END $command$;

-- Behavioral source: learning-evidence-lineage-candidate.sql (152f163094f013812a3ef83e856d05db4e0b6ad1)

-- Unallocated Phase 04B candidate. Preserve existing typed evidence tables.
-- Guard exact enrollment lineage on outcome evidence and person lineage on credential evidence.
CREATE FUNCTION becomuna_auth.guard_class_outcome_evidence_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $outcome$
DECLARE expected uuid; actual uuid;
BEGIN
 SELECT class_enrollment_id INTO STRICT expected FROM public.class_outcomes WHERE id=NEW.outcome_id;
 IF NEW.evaluation_revision_id IS NOT NULL THEN
  SELECT class_enrollment_id INTO actual FROM public.evaluation_revisions WHERE id=NEW.evaluation_revision_id;
 ELSIF NEW.attendance_id IS NOT NULL THEN
  SELECT p.class_enrollment_id INTO actual FROM public.session_attendance a JOIN public.session_participants p ON p.id=a.participant_id WHERE a.id=NEW.attendance_id;
 ELSIF NEW.competency_determination_id IS NOT NULL THEN
  SELECT class_enrollment_id INTO actual FROM public.competency_determinations WHERE id=NEW.competency_determination_id;
 ELSIF NEW.activity_completion_id IS NOT NULL THEN
  SELECT class_enrollment_id INTO actual FROM public.activity_completions WHERE id=NEW.activity_completion_id;
 ELSIF NEW.verified_learning_time_id IS NOT NULL THEN
  SELECT class_enrollment_id INTO actual FROM public.verified_learning_time WHERE id=NEW.verified_learning_time_id AND decision='verified';
 ELSIF NEW.correction_request_id IS NOT NULL THEN
  SELECT class_enrollment_id INTO actual FROM public.learning_outcome_correction_requests WHERE id=NEW.correction_request_id;
 END IF;
 IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'outcome evidence enrollment mismatch' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $outcome$;

CREATE FUNCTION becomuna_auth.guard_credential_evidence_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $credential$
DECLARE expected uuid; actual uuid;
BEGIN
 SELECT person_id INTO STRICT expected FROM public.credential_issuances WHERE id=NEW.issuance_id;
 IF TG_TABLE_NAME='credential_outcome_evidence' THEN
  SELECT ce.person_id INTO actual FROM public.class_outcomes o JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id WHERE o.id=NEW.outcome_id;
 ELSIF TG_TABLE_NAME='credential_time_pins' THEN
  SELECT e.person_id INTO actual FROM public.verified_learning_time t JOIN public.enrollments e ON e.id=t.enrollment_id WHERE t.id=NEW.verified_time_id AND t.decision='verified';
 ELSE RAISE EXCEPTION 'unexpected credential evidence source';
 END IF;
 IF actual IS DISTINCT FROM expected THEN RAISE EXCEPTION 'credential evidence learner mismatch' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $credential$;

REVOKE ALL ON FUNCTION becomuna_auth.guard_class_outcome_evidence_lineage(),becomuna_auth.guard_credential_evidence_lineage() FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON FUNCTION becomuna_auth.guard_class_outcome_evidence_lineage(),becomuna_auth.guard_credential_evidence_lineage() FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE TRIGGER class_outcome_evidence_lineage BEFORE INSERT OR UPDATE ON public.class_outcome_evidence FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_class_outcome_evidence_lineage();

CREATE TRIGGER credential_outcome_evidence_lineage BEFORE INSERT OR UPDATE ON public.credential_outcome_evidence FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_credential_evidence_lineage();

CREATE TRIGGER credential_time_pins_lineage BEFORE INSERT OR UPDATE ON public.credential_time_pins FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_credential_evidence_lineage();

-- Behavioral source: funding-integrity-candidate.sql (4760c98e67240ab6cc534cffb592a1cfe56dac02)

-- Unallocated Phase 04B candidate; use existing operational facts, no new ledger.
LOCK TABLE public.funding_applications, public.funding_awards, public.funding_allocations, public.funding_claims, public.funding_disbursements IN SHARE ROW EXCLUSIVE MODE;

-- Reject preexisting overcommitments rather than rewriting historical facts.
DO $preflight$
BEGIN
 IF EXISTS(SELECT 1 FROM public.funding_claims c JOIN public.funding_allocations a ON a.id=c.allocation_id WHERE c.state IN ('submitted','approved') GROUP BY a.id,a.amount HAVING sum(c.amount)>a.amount)
 OR EXISTS(SELECT 1 FROM public.funding_awards a JOIN public.funding_applications f ON f.id=a.application_id WHERE a.state<>'revoked' GROUP BY f.id,f.amount HAVING sum(a.amount)>f.amount)
 OR EXISTS(SELECT 1 FROM public.funding_disbursements d JOIN public.funding_awards a ON a.id=d.award_id WHERE d.state<>'reversed' GROUP BY a.id,a.amount HAVING sum(d.amount)>a.amount)
 OR EXISTS(SELECT 1 FROM public.funding_disbursements d JOIN public.funding_claims c ON c.id=d.claim_id WHERE d.state<>'reversed' GROUP BY c.id,c.amount HAVING sum(d.amount)>c.amount)
 THEN RAISE EXCEPTION 'funding preflight found overcommitted source rows' USING ERRCODE='check_violation'; END IF;
END $preflight$;

CREATE FUNCTION becomuna_auth.guard_funding_claim_cap() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $claim$
DECLARE cap numeric; used numeric;
BEGIN
 IF NEW.state NOT IN ('submitted','approved') THEN RETURN NEW; END IF;
 SELECT amount INTO STRICT cap FROM public.funding_allocations WHERE id=NEW.allocation_id FOR UPDATE;
 SELECT coalesce(sum(amount),0) INTO used FROM public.funding_claims WHERE allocation_id=NEW.allocation_id AND state IN ('submitted','approved') AND id IS DISTINCT FROM NEW.id;
 IF used+NEW.amount>cap THEN RAISE EXCEPTION 'claims exceed funding allocation' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $claim$;

CREATE FUNCTION becomuna_auth.guard_funding_award_cap() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $award$
DECLARE cap numeric; used numeric;
BEGIN
 IF NEW.application_id IS NOT NULL AND NEW.state<>'revoked' THEN
  SELECT amount INTO STRICT cap FROM public.funding_applications WHERE id=NEW.application_id FOR UPDATE;
  SELECT coalesce(sum(amount),0) INTO used FROM public.funding_awards WHERE application_id=NEW.application_id AND state<>'revoked' AND id IS DISTINCT FROM NEW.id;
  IF used+NEW.amount>cap THEN RAISE EXCEPTION 'awards exceed funding application' USING ERRCODE='check_violation'; END IF;
 END IF;
 IF TG_OP='UPDATE' AND NEW.amount IS DISTINCT FROM OLD.amount THEN
  IF NEW.amount<(SELECT coalesce(sum(amount),0) FROM public.funding_allocations WHERE award_id=NEW.id)
    OR NEW.amount<(SELECT coalesce(sum(amount),0) FROM public.funding_disbursements WHERE award_id=NEW.id AND state<>'reversed') THEN
   RAISE EXCEPTION 'award amount below committed funding' USING ERRCODE='check_violation';
  END IF;
 END IF;
 RETURN NEW;
END $award$;

CREATE FUNCTION becomuna_auth.guard_funding_disbursement_cap() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $disb$
DECLARE cap numeric; used numeric; claim_cap numeric;
BEGIN
 IF NEW.state='reversed' THEN RETURN NEW; END IF;
 -- Same lock order as canonical reconciliation: claim first, then award.
 IF NEW.claim_id IS NOT NULL THEN
  SELECT amount INTO STRICT claim_cap FROM public.funding_claims WHERE id=NEW.claim_id FOR UPDATE;
  SELECT coalesce(sum(amount),0) INTO used FROM public.funding_disbursements WHERE claim_id=NEW.claim_id AND state<>'reversed' AND id IS DISTINCT FROM NEW.id;
  IF used+NEW.amount>claim_cap THEN RAISE EXCEPTION 'disbursements exceed funding claim' USING ERRCODE='check_violation'; END IF;
 END IF;
 SELECT amount INTO STRICT cap FROM public.funding_awards WHERE id=NEW.award_id FOR UPDATE;
 SELECT coalesce(sum(amount),0) INTO used FROM public.funding_disbursements WHERE award_id=NEW.award_id AND state<>'reversed' AND id IS DISTINCT FROM NEW.id;
 IF used+NEW.amount>cap THEN RAISE EXCEPTION 'disbursements exceed funding award' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $disb$;

CREATE FUNCTION becomuna_auth.guard_funding_allocation_floor() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $floor$
BEGIN
 IF NEW.amount<(SELECT coalesce(sum(amount),0) FROM public.funding_claims WHERE allocation_id=NEW.id AND state IN ('submitted','approved')) THEN
  RAISE EXCEPTION 'allocation below committed claims' USING ERRCODE='check_violation';
 END IF;
 RETURN NEW;
END $floor$;

REVOKE ALL ON FUNCTION becomuna_auth.guard_funding_claim_cap(),becomuna_auth.guard_funding_award_cap(),becomuna_auth.guard_funding_disbursement_cap(),becomuna_auth.guard_funding_allocation_floor() FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON FUNCTION becomuna_auth.guard_funding_claim_cap(),becomuna_auth.guard_funding_award_cap(),becomuna_auth.guard_funding_disbursement_cap(),becomuna_auth.guard_funding_allocation_floor() FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE TRIGGER funding_claims_cap BEFORE INSERT OR UPDATE OF allocation_id,amount,state ON public.funding_claims FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_funding_claim_cap();

CREATE TRIGGER funding_awards_cap BEFORE INSERT OR UPDATE OF application_id,amount,state ON public.funding_awards FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_funding_award_cap();

CREATE TRIGGER funding_disbursements_cap BEFORE INSERT OR UPDATE OF award_id,claim_id,amount,state ON public.funding_disbursements FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_funding_disbursement_cap();

CREATE TRIGGER funding_allocations_claim_floor BEFORE UPDATE OF amount ON public.funding_allocations FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_funding_allocation_floor();

CREATE OR REPLACE FUNCTION becomuna_auth.award_funding_application(p_session uuid, p_digest text, p_application uuid, p_award uuid, p_allocation uuid, p_deployment uuid, p_amount numeric, p_benefit uuid, p_learner uuid, p_quantity numeric, p_unit text)
 RETURNS TABLE(award_id uuid, allocation_id uuid, benefit_id uuid, state text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
DECLARE
  actor_id uuid;
  app funding_applications%ROWTYPE;
  opp funding_opportunities%ROWTYPE;
  prog funding_programs%ROWTYPE;
  dep deployments%ROWTYPE;
  existing funding_awards%ROWTYPE;
BEGIN
  SELECT * INTO app FROM funding_applications WHERE id = p_application FOR UPDATE;
  SELECT * INTO opp FROM funding_opportunities WHERE id = app.opportunity_id;
  SELECT * INTO prog FROM funding_programs WHERE id = opp.program_id;
  actor_id := becomuna_auth.require_finance_actor(p_session, p_digest, prog.sponsor_id);
  SELECT * INTO dep FROM deployments WHERE id = p_deployment FOR SHARE;
  SELECT * INTO existing FROM funding_awards WHERE id = p_award;
  IF FOUND THEN
    IF existing.application_id IS DISTINCT FROM p_application
       OR existing.amount IS DISTINCT FROM p_amount
       OR NOT EXISTS (SELECT 1 FROM funding_allocations al WHERE al.id=p_allocation AND al.award_id=existing.id AND al.deployment_id=p_deployment AND al.amount=p_amount)
       OR NOT EXISTS (SELECT 1 FROM learner_benefits lb WHERE lb.id=p_benefit AND lb.award_id=existing.id AND lb.person_id=p_learner AND lb.unit=p_unit AND lb.authorized_quantity=p_quantity) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, p_allocation, p_benefit, existing.state;
    RETURN;
  END IF;
  IF app.id IS NULL OR app.state NOT IN ('submitted', 'approved') OR opp.state <> 'open'
     OR dep.id IS NULL OR p_amount IS NULL OR p_amount <= 0 OR p_amount > app.amount
     OR p_quantity IS NULL OR p_quantity <= 0
     OR (p_unit='money' AND p_quantity>p_amount) THEN
    RAISE EXCEPTION 'funding award is invalid' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE funding_applications SET state = 'approved' WHERE id = p_application;
  INSERT INTO funding_awards(
    id, program_id, recipient_id, amount, currency, terms, valid_from, state,
    application_id, program_version_id
  ) VALUES (
    p_award, prog.id, app.applicant_id, p_amount, app.currency, '{}'::jsonb, now(), 'active',
    p_application, opp.program_version_id
  );
  INSERT INTO funding_allocations(id, award_id, deployment_id, amount)
  VALUES (p_allocation, p_award, p_deployment, p_amount);
  INSERT INTO learner_benefits(
    id, person_id, award_id, unit, currency, authorized_quantity, valid_from
  ) VALUES (
    p_benefit, p_learner, p_award, p_unit,
    CASE WHEN p_unit = 'money' THEN app.currency ELSE NULL END,
    p_quantity, now()
  );
  RETURN QUERY SELECT p_award, p_allocation, p_benefit, 'active'::text;
END $command$;

CREATE OR REPLACE FUNCTION becomuna_auth.submit_funding_claim(p_session uuid, p_digest text, p_allocation uuid, p_claim uuid, p_amount numeric, p_budget uuid, p_request uuid)
 RETURNS TABLE(claim_id uuid, allocation_id uuid, state text, amount numeric)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
DECLARE
  actor_id uuid;
  alloc funding_allocations%ROWTYPE;
  award funding_awards%ROWTYPE;
  existing funding_claims%ROWTYPE;
BEGIN
  SELECT * INTO alloc FROM funding_allocations WHERE id = p_allocation FOR UPDATE;
  SELECT * INTO award FROM funding_awards WHERE id = alloc.award_id FOR UPDATE;
  actor_id := becomuna_auth.require_finance_actor(
    p_session, p_digest,
    (SELECT sponsor_id FROM funding_programs WHERE id = award.program_id)
  );
  SELECT * INTO existing FROM funding_claims WHERE id = p_claim;
  IF FOUND THEN
    IF existing.allocation_id IS DISTINCT FROM p_allocation
       OR existing.amount IS DISTINCT FROM p_amount
       OR existing.budget_version_id IS DISTINCT FROM p_budget THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.allocation_id, existing.state, existing.amount;
    RETURN;
  END IF;
  IF alloc.id IS NULL OR award.state <> 'active' OR p_amount IS NULL OR p_amount <= 0 OR p_amount > alloc.amount
      OR award.valid_from > now() OR (award.valid_to IS NOT NULL AND award.valid_to <= now()) THEN
    RAISE EXCEPTION 'funding claim is invalid' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO funding_budget_versions(id, award_id, revision, state, approved_by)
  VALUES (p_budget, award.id, 1, 'approved', actor_id)
  ON CONFLICT (id) DO NOTHING;
  IF NOT EXISTS (SELECT 1 FROM funding_budget_versions b WHERE b.id=p_budget AND b.award_id=award.id AND b.state='approved') THEN
    RAISE EXCEPTION 'approved funding budget required' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO funding_claims(
    id, allocation_id, amount, state, submitted_at, award_id, deployment_id,
    currency, budget_version_id
  ) VALUES (
    p_claim, p_allocation, p_amount, 'submitted', now(), award.id, alloc.deployment_id,
    award.currency, p_budget
  );
  RETURN QUERY SELECT p_claim, p_allocation, 'submitted'::text, p_amount;
END $command$;

-- Behavioral source: financial-evidence-integrity-candidate.sql (40dfdb836154e2e8fab0cbfde183326fe38eb43d)

-- Unallocated Phase 04B candidate. Financial source facts, not a new ledger.
-- Provider signature verification is still the responsibility of the verified ingestion path.
CREATE FUNCTION becomuna_auth.guard_settled_financial_fact() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $guard$
BEGIN
 IF OLD.state='settled' AND NEW IS DISTINCT FROM OLD THEN
  RAISE EXCEPTION 'settled financial fact is immutable; record a separate correction' USING ERRCODE='check_violation';
 END IF;
 RETURN NEW;
END $guard$;

CREATE FUNCTION becomuna_auth.guard_provider_event_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $provider$
DECLARE actual_provider text; actual_account text;
BEGIN
 IF TG_OP='UPDATE' AND OLD.state='applied' AND NEW IS DISTINCT FROM OLD THEN
  RAISE EXCEPTION 'applied provider evidence is immutable' USING ERRCODE='check_violation';
 END IF;
 IF NEW.payment_id IS NOT NULL THEN
  SELECT provider,provider_account INTO actual_provider,actual_account FROM public.payments WHERE id=NEW.payment_id;
 ELSIF NEW.refund_id IS NOT NULL THEN
  SELECT p.provider,p.provider_account INTO actual_provider,actual_account FROM public.refunds r JOIN public.payments p ON p.id=r.payment_id WHERE r.id=NEW.refund_id;
 ELSE
  RETURN NEW;
 END IF;
 IF actual_provider IS DISTINCT FROM NEW.provider OR actual_account IS DISTINCT FROM NEW.provider_account THEN
  RAISE EXCEPTION 'provider evidence account mismatch' USING ERRCODE='check_violation';
 END IF;
 RETURN NEW;
END $provider$;

REVOKE ALL ON FUNCTION becomuna_auth.guard_settled_financial_fact(),becomuna_auth.guard_provider_event_lineage() FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON FUNCTION becomuna_auth.guard_settled_financial_fact(),becomuna_auth.guard_provider_event_lineage() FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE TRIGGER payments_settled_immutable BEFORE UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_settled_financial_fact();

CREATE TRIGGER refunds_settled_immutable BEFORE UPDATE ON public.refunds FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_settled_financial_fact();

CREATE TRIGGER payment_provider_events_lineage BEFORE INSERT OR UPDATE ON public.payment_provider_events FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_provider_event_lineage();

-- Existing append-only mechanism used by assessment and credit issuance evidence.
CREATE TRIGGER payment_line_allocations_immutable BEFORE UPDATE OR DELETE ON public.payment_line_allocations FOR EACH ROW EXECUTE FUNCTION public.preserve_issued_evidence();

-- Behavioral source: communications-evidence-integrity-candidate.sql (5c860598563f5002513439493ee77fc68643843e)

-- Unallocated Phase 04B candidate. Existing campaign events are authoritative.
-- No provider traffic, no new engagement facts and no inferred delivery timestamps.
CREATE FUNCTION becomuna_auth.protect_campaign_evidence() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $guard$
BEGIN
 IF OLD.event_kind LIKE 'campaign.delivery.%' OR OLD.event_kind='campaign.scheduled' THEN
  IF TG_OP='DELETE' THEN
   RAISE EXCEPTION 'campaign evidence is append only' USING ERRCODE='check_violation';
  END IF;
  IF (to_jsonb(NEW)-'published_at') IS DISTINCT FROM (to_jsonb(OLD)-'published_at') THEN
   RAISE EXCEPTION 'campaign evidence is append only' USING ERRCODE='check_violation';
  END IF;
 END IF;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $guard$;

REVOKE ALL ON FUNCTION becomuna_auth.protect_campaign_evidence() FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON FUNCTION becomuna_auth.protect_campaign_evidence() FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE TRIGGER campaign_event_evidence_immutable BEFORE UPDATE OR DELETE ON public.domain_events FOR EACH ROW EXECUTE FUNCTION becomuna_auth.protect_campaign_evidence();

CREATE VIEW becomuna_auth.campaign_delivery_evidence AS
 SELECT d.id AS delivery_id,r.id AS recipient_id,c.id AS campaign_id,c.owner_id,
 d.state AS current_state,
 intent.prepared_at,
 evidence.first_attempt_at,evidence.last_attempt_at,coalesce(evidence.attempt_count,0) AS attempt_count,
 evidence.first_delivered_occurred_at,evidence.first_delivered_recorded_at,
 evidence.last_receipt_occurred_at,evidence.last_receipt_recorded_at,
 (d.state='delivered' AND evidence.first_delivered_occurred_at IS NOT NULL) AS confirmed_current_delivery,
 (evidence.first_delivered_occurred_at IS NOT NULL) AS has_delivery_receipt
 FROM public.campaign_deliveries d
 JOIN public.campaign_recipients r ON r.id=d.recipient_id
 JOIN public.campaigns c ON c.id=r.campaign_id
 LEFT JOIN LATERAL (
  SELECT min(e.occurred_at) AS prepared_at FROM public.domain_events e
  WHERE e.aggregate_type='campaign_recipient' AND e.aggregate_id=r.id
  AND e.event_kind='campaign.delivery.intent_recorded' AND e.payload->>'deliveryId'=d.id::text
 ) intent ON true
 LEFT JOIN LATERAL (
  SELECT min(e.occurred_at) FILTER(WHERE e.event_kind='campaign.delivery.attempt_started') AS first_attempt_at,
  max(e.occurred_at) FILTER(WHERE e.event_kind='campaign.delivery.attempt_started') AS last_attempt_at,
  count(*) FILTER(WHERE e.event_kind='campaign.delivery.attempt_started') AS attempt_count,
  min(e.occurred_at) FILTER(WHERE e.event_kind='campaign.delivery.receipt_recorded' AND e.payload->>'state'='delivered') AS first_delivered_occurred_at,
  min(e.created_at) FILTER(WHERE e.event_kind='campaign.delivery.receipt_recorded' AND e.payload->>'state'='delivered') AS first_delivered_recorded_at,
  max(e.occurred_at) FILTER(WHERE e.event_kind='campaign.delivery.receipt_recorded') AS last_receipt_occurred_at,
  max(e.created_at) FILTER(WHERE e.event_kind='campaign.delivery.receipt_recorded') AS last_receipt_recorded_at
  FROM public.domain_events e WHERE e.aggregate_type='campaign_delivery' AND e.aggregate_id=d.id
 ) evidence ON true;

REVOKE ALL ON becomuna_auth.campaign_delivery_evidence FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON becomuna_auth.campaign_delivery_evidence FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE OR REPLACE FUNCTION becomuna_auth.record_campaign_delivery_outcome(p_delivery uuid, p_claim uuid, p_attempt uuid, p_provider text, p_state text, p_reference text, p_retryable boolean)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
DECLARE v_current public.campaign_deliveries%ROWTYPE; v_started jsonb; v_prior jsonb;
  v_payload jsonb; v_retry_after timestamptz; v_first timestamptz;
BEGIN
  IF p_state IS NULL OR p_state NOT IN ('accepted','rejected','unconfirmed')
    OR p_retryable IS NULL OR (p_state='accepted' AND (p_reference IS NULL OR p_reference !~ '^[A-Za-z0-9_-]{1,128}$'))
    OR (p_state<>'accepted' AND p_reference IS NOT NULL) THEN
    RAISE EXCEPTION 'Invalid dispatch outcome' USING ERRCODE='22023';
  END IF;
  SELECT d.* INTO v_current FROM public.campaign_deliveries d WHERE d.id=p_delivery FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT e.payload INTO v_started FROM public.domain_events e WHERE e.id=p_attempt
    AND e.aggregate_type='campaign_delivery' AND e.aggregate_id=p_delivery
    AND e.event_kind='campaign.delivery.attempt_started' AND e.payload->>'claimId'=p_claim::text
    AND e.payload->>'provider'=p_provider;
  IF NOT FOUND THEN RETURN false; END IF;
  v_payload:=jsonb_build_object('attemptId',p_attempt::text,'provider',p_provider,
    'state',p_state,'reference',p_reference,'retryable',p_retryable);
  SELECT e.payload INTO v_prior FROM public.domain_events e
  WHERE e.aggregate_type='campaign_delivery' AND e.aggregate_id=p_delivery
    AND e.event_kind='campaign.delivery.outcome_recorded' AND e.payload->>'attemptId'=p_attempt::text;
  IF FOUND THEN RETURN (v_prior-'retryAfter')=v_payload; END IF;
  IF p_state='accepted' THEN
    IF v_current.provider_ref IS NOT NULL AND v_current.provider_ref<>p_reference THEN RETURN false; END IF;
    -- Share the receipt path's provider-reference lock and collision check.
    PERFORM pg_advisory_xact_lock(hashtextextended('campaign-reference/'||p_provider||'/'||p_reference,0));
    IF EXISTS (
      SELECT 1 FROM public.campaign_deliveries d
      JOIN public.domain_events e ON e.aggregate_type='campaign_delivery' AND e.aggregate_id=d.id
        AND e.event_kind='campaign.delivery.attempt_started' AND e.payload->>'provider'=p_provider
      WHERE d.id<>p_delivery AND d.provider_ref=p_reference
    ) THEN RETURN false; END IF;
    UPDATE public.campaign_deliveries SET provider_ref=p_reference,
      state=CASE WHEN state='unconfirmed' THEN 'accepted' ELSE state END WHERE id=p_delivery;
  ELSIF p_state='rejected' AND v_current.state='unconfirmed' THEN
    SELECT min(e.occurred_at) INTO v_first FROM public.domain_events e
      WHERE e.aggregate_type='campaign_delivery' AND e.aggregate_id=p_delivery
      AND e.event_kind='campaign.delivery.attempt_started';
    IF p_retryable AND (v_started->>'attemptNo')::integer<4 AND v_first>now()-interval '20 hours' THEN
      v_retry_after:=now()+interval '2 minutes';
      UPDATE public.campaign_deliveries SET state='queued' WHERE id=p_delivery;
    ELSE
      UPDATE public.campaign_deliveries SET state='failed' WHERE id=p_delivery;
    END IF;
  END IF;
  INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),'campaign.delivery.outcome_recorded','campaign_delivery',p_delivery,now(),
    v_payload||jsonb_build_object('retryAfter',v_retry_after));
  RETURN true;
END $command$;

-- Behavioral source: communications-receipt-clock-candidate.sql (6a6b2f5f4b3f5f2536f48e466f9c46953e718436)

-- Record ingestion time at the actual insertion, not transaction start.
-- Historical created_at values retain their original meaning and are not backfilled.
CREATE OR REPLACE FUNCTION becomuna_auth.record_campaign_delivery_receipt(p_delivery uuid, p_provider text, p_event text, p_reference text, p_occurred timestamp with time zone, p_state text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $receipt$
DECLARE
  v_delivery public.campaign_deliveries%ROWTYPE;
  v_prior public.domain_events%ROWTYPE;
  v_first timestamptz; v_owner uuid; v_address text;
  v_payload jsonb; v_next text;
BEGIN
  IF p_delivery IS NULL OR p_provider IS NULL OR p_provider !~ '^[a-z][a-z0-9_-]{0,63}$'
    OR p_event IS NULL OR p_event !~ '^[A-Za-z0-9_-]{1,128}$'
    OR p_reference IS NULL OR p_reference !~ '^[A-Za-z0-9_-]{1,128}$'
    OR p_occurred IS NULL OR NOT isfinite(p_occurred)
    OR p_occurred>clock_timestamp()+interval '5 minutes'
    OR p_state IS NULL OR p_state NOT IN ('accepted','sent','delivered','bounced','complained','failed','suppressed') THEN
    RAISE EXCEPTION 'Invalid campaign delivery receipt' USING ERRCODE='22023';
  END IF;
  -- Serialize event identity across deliveries, including conflicting replays.
  PERFORM pg_advisory_xact_lock(hashtextextended('campaign-receipt/'||p_provider||'/'||p_event,0));
  v_payload:=jsonb_build_object('provider',p_provider,'eventId',p_event,
    'reference',p_reference,'state',p_state);
  SELECT e.* INTO v_prior FROM public.domain_events e
  WHERE e.aggregate_type='campaign_delivery' AND e.event_kind='campaign.delivery.receipt_recorded'
    AND e.payload->>'provider'=p_provider AND e.payload->>'eventId'=p_event;
  IF FOUND THEN
    RETURN v_prior.aggregate_id=p_delivery AND v_prior.payload=v_payload
      AND v_prior.occurred_at=p_occurred;
  END IF;
  SELECT d.* INTO v_delivery FROM public.campaign_deliveries d WHERE d.id=p_delivery FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT min(e.occurred_at) INTO v_first FROM public.domain_events e
  WHERE e.aggregate_type='campaign_delivery' AND e.aggregate_id=p_delivery
    AND e.event_kind='campaign.delivery.attempt_started' AND e.payload->>'provider'=p_provider;
  IF v_first IS NULL OR p_occurred<v_first-interval '5 minutes'
    OR (v_delivery.provider_ref IS NOT NULL AND v_delivery.provider_ref<>p_reference)
    OR (v_delivery.provider_ref IS NULL AND v_delivery.state<>'unconfirmed') THEN
    RETURN false;
  END IF;
  -- A signed correlation tag may recover an uncertain submission. It may not
  -- attach a receipt to a different delivery already bound to that reference.
  PERFORM pg_advisory_xact_lock(hashtextextended('campaign-reference/'||p_provider||'/'||p_reference,0));
  IF EXISTS (
    SELECT 1 FROM public.campaign_deliveries d
    JOIN public.domain_events e ON e.aggregate_type='campaign_delivery' AND e.aggregate_id=d.id
      AND e.event_kind='campaign.delivery.attempt_started' AND e.payload->>'provider'=p_provider
    WHERE d.id<>p_delivery AND d.provider_ref=p_reference
  ) THEN RETURN false; END IF;

  -- Keep every authentic event, even when a late weaker receipt cannot
  -- downgrade the projection. A complaint or bounce overrides delivery.
  v_next:=CASE
    WHEN v_delivery.state='complained' OR p_state='complained' THEN 'complained'
    WHEN v_delivery.state='bounced' OR p_state='bounced' THEN 'bounced'
    WHEN v_delivery.state='delivered' OR p_state='delivered' THEN 'delivered'
    WHEN v_delivery.state='suppressed' OR p_state='suppressed' THEN 'suppressed'
    WHEN v_delivery.state='failed' OR p_state='failed' THEN 'failed'
    WHEN v_delivery.state='sent' OR p_state='sent' THEN 'sent'
    ELSE 'accepted' END;
  UPDATE public.campaign_deliveries SET provider_ref=p_reference,state=v_next WHERE id=p_delivery;
  INSERT INTO public.domain_events(id,created_at,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
  VALUES(gen_random_uuid(),clock_timestamp(),'campaign.delivery.receipt_recorded','campaign_delivery',p_delivery,p_occurred,v_payload);
  IF p_state IN ('bounced','complained','suppressed') THEN
    SELECT c.owner_id,r.normalized_destination INTO v_owner,v_address
    FROM public.campaign_recipients r JOIN public.campaigns c ON c.id=r.campaign_id
    WHERE r.id=v_delivery.recipient_id;
    INSERT INTO public.contact_suppressions(id,organization_id,channel,address,reason,recorded_at)
    VALUES(gen_random_uuid(),v_owner,'email',v_address,'provider_'||p_state,now())
    ON CONFLICT (organization_id,channel,address) DO NOTHING;
  END IF;
  RETURN true;
END $receipt$;

-- Behavioral source: consent-integrity-candidate.sql (98237216cb14667023d876cbc1bc1d124424c668)

-- Unallocated Phase 04B privacy candidate; no new privacy data stores.
CREATE FUNCTION becomuna_auth.guard_consent_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $consent$
DECLARE prior public.consents%ROWTYPE; actual_purpose text;
BEGIN
 IF TG_OP='UPDATE' THEN
  IF (to_jsonb(NEW)-'is_current') IS DISTINCT FROM (to_jsonb(OLD)-'is_current')
     OR (NOT OLD.is_current AND NEW.is_current) THEN
   RAISE EXCEPTION 'consent decision is immutable; append a successor' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
 END IF;
 SELECT purpose INTO STRICT actual_purpose FROM public.consent_scopes WHERE id=NEW.consent_scope_id;
 IF actual_purpose IS DISTINCT FROM NEW.purpose THEN RAISE EXCEPTION 'consent purpose mismatch' USING ERRCODE='check_violation'; END IF;
 IF NEW.supersedes_id IS NOT NULL THEN
  SELECT * INTO STRICT prior FROM public.consents WHERE id=NEW.supersedes_id FOR SHARE;
  IF prior.is_current OR prior.recorded_at>NEW.recorded_at OR prior.purpose<>NEW.purpose THEN
   RAISE EXCEPTION 'invalid consent successor' USING ERRCODE='check_violation';
  END IF;
 END IF;
 RETURN NEW;
END $consent$;

REVOKE ALL ON FUNCTION becomuna_auth.guard_consent_lineage() FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON FUNCTION becomuna_auth.guard_consent_lineage() FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE TRIGGER consent_decision_lineage BEFORE INSERT OR UPDATE ON public.consents FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_consent_lineage();

CREATE TRIGGER consent_scope_immutable BEFORE UPDATE OR DELETE ON public.consent_scopes FOR EACH ROW EXECUTE FUNCTION public.preserve_issued_evidence();

CREATE TRIGGER consent_decision_no_delete BEFORE DELETE ON public.consents FOR EACH ROW EXECUTE FUNCTION public.preserve_issued_evidence();

CREATE TRIGGER audit_event_immutable BEFORE UPDATE OR DELETE ON public.audit_events FOR EACH ROW EXECUTE FUNCTION public.preserve_issued_evidence();

CREATE OR REPLACE FUNCTION becomuna_auth.accept_enrollment_consent(p_session uuid, p_digest text, p_person uuid, p_class uuid, p_consent uuid, p_scope uuid, p_version text, p_policy_digest text, p_accepted boolean)
 RETURNS TABLE(consent_id uuid, consent_scope_id uuid, subject_id uuid, actor_id uuid, policy_revision text, decision text, recorded_at timestamp with time zone)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  op operations%ROWTYPE;
  win registration_windows%ROWTYPE;
  existing consents%ROWTYPE;
  scope consent_scopes%ROWTYPE;
  prior_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO cls FROM classes WHERE id = p_class FOR SHARE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  SELECT * INTO op FROM operations WHERE id = dep.operation_id;
  IF cls.id IS NULL OR op.id IS NULL
     OR NOT becomuna_auth.enrollment_actor_may_represent(
       actor_id, p_person, dep.operation_id, dep.id, cls.id
     ) THEN
    RAISE EXCEPTION 'enrollment consent not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_accepted IS DISTINCT FROM true THEN
    RAISE EXCEPTION 'current terms must be accepted' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO win FROM registration_windows
  WHERE class_id = cls.id AND state = 'open'
    AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
  ORDER BY opens_at DESC LIMIT 1;
  IF win.id IS NULL OR win.consent_digest IS NULL THEN
    RAISE EXCEPTION 'enrollment consent policy is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  IF btrim(p_version) IS DISTINCT FROM win.consent_version
     OR p_policy_digest IS DISTINCT FROM win.consent_digest THEN
    RAISE EXCEPTION 'consent policy does not match' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM consents WHERE id = p_consent;
  IF FOUND THEN
    IF existing.subject_id IS DISTINCT FROM p_person
       OR existing.actor_id IS DISTINCT FROM actor_id
       OR existing.purpose IS DISTINCT FROM 'class_enrollment'
       OR existing.policy_revision IS DISTINCT FROM p_policy_digest
       OR existing.decision IS DISTINCT FROM 'granted'
       OR existing.consent_scope_id IS DISTINCT FROM p_scope THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.consent_scope_id, existing.subject_id,
      existing.actor_id, existing.policy_revision, existing.decision, existing.recorded_at;
    RETURN;
  END IF;
  -- Serialize all decisions for this subject, including first acceptance.
  PERFORM 1 FROM persons WHERE id=p_person FOR UPDATE;
  SELECT * INTO scope FROM consent_scopes WHERE id = p_scope;
  IF FOUND THEN
    IF scope.controller_id IS DISTINCT FROM op.operator_id
       OR scope.purpose IS DISTINCT FROM 'class_enrollment'
       OR scope.policy_version IS DISTINCT FROM win.consent_version
       OR (scope.recipient_id IS NOT NULL AND scope.recipient_id<>op.operator_id)
       OR (scope.scope_id IS NOT NULL AND NOT becomuna_auth.scope_matches(scope.scope_id,dep.operation_id,dep.id,cls.id)) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO consent_scopes(id, controller_id, purpose, policy_version)
    VALUES (p_scope, op.operator_id, 'class_enrollment', win.consent_version);
  END IF;
  SELECT id INTO prior_id FROM consents
  WHERE subject_id=p_person AND consent_scope_id=p_scope AND is_current FOR UPDATE;
  UPDATE consents SET is_current = false WHERE id=prior_id;
  INSERT INTO consents(
    id, subject_id, actor_id, purpose, policy_revision, decision,
    recorded_at, is_current, consent_scope_id, supersedes_id
  ) VALUES (
    p_consent, p_person, actor_id, 'class_enrollment', p_policy_digest, 'granted',
    now(), true, p_scope, prior_id
  );
  RETURN QUERY SELECT p_consent, p_scope, p_person, actor_id, p_policy_digest,
    'granted'::text, now();
END $command$;

CREATE OR REPLACE FUNCTION becomuna_auth.revoke_enrollment_consent(
  p_session uuid, p_digest text, p_prior uuid, p_consent uuid
) RETURNS TABLE (
  consent_id uuid, prior_consent_id uuid, subject_id uuid, decision text, is_current boolean
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  prior consents%ROWTYPE;
  existing consents%ROWTYPE;
  scope consent_scopes%ROWTYPE;
  allowed boolean := false;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO prior FROM consents WHERE id = p_prior FOR UPDATE;
  IF prior.id IS NULL OR prior.decision <> 'granted'
     OR prior.purpose IS DISTINCT FROM 'class_enrollment' THEN
    RAISE EXCEPTION 'enrollment consent unavailable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO scope FROM consent_scopes WHERE id = prior.consent_scope_id;
  IF scope.id IS NULL OR scope.purpose IS DISTINCT FROM 'class_enrollment' THEN
    RAISE EXCEPTION 'enrollment consent unavailable' USING ERRCODE = 'check_violation';
  END IF;
  IF actor_id = prior.subject_id THEN
    allowed := true;
  ELSIF EXISTS (
    SELECT 1 FROM guardian_authorities authority
    WHERE authority.guardian_id = actor_id
      AND authority.dependent_id = prior.subject_id
      AND authority.revoked_at IS NULL
      AND authority.valid_from <= now()
      AND (authority.valid_to IS NULL OR authority.valid_to > now())
      AND authority.scope @> '{"enrollment":true}'::jsonb
  ) THEN
    allowed := true;
  ELSIF becomuna_auth.actor_has_organization_permission(scope.controller_id, 'write_enrollment')
     OR becomuna_auth.actor_has_organization_permission(scope.controller_id, 'manage_organization') THEN
    allowed := true;
  END IF;
  IF NOT allowed THEN
    RAISE EXCEPTION 'enrollment consent not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM consents WHERE id = p_consent;
  IF FOUND THEN
    IF existing.supersedes_id IS DISTINCT FROM p_prior
       OR existing.decision IS DISTINCT FROM 'revoked'
       OR existing.subject_id IS DISTINCT FROM prior.subject_id
       OR existing.actor_id IS DISTINCT FROM actor_id
       OR existing.consent_scope_id IS DISTINCT FROM prior.consent_scope_id
       OR existing.purpose IS DISTINCT FROM prior.purpose
       OR existing.policy_revision IS DISTINCT FROM prior.policy_revision THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY
    SELECT existing.id, existing.supersedes_id, existing.subject_id, existing.decision, existing.is_current;
    RETURN;
  END IF;
  IF NOT prior.is_current THEN
    RAISE EXCEPTION 'enrollment consent unavailable' USING ERRCODE = 'check_violation';
  END IF;
  UPDATE consents SET is_current = false WHERE id = p_prior AND is_current;
  INSERT INTO consents(
    id, subject_id, actor_id, purpose, policy_revision, decision, recorded_at,
    is_current, supersedes_id, expires_at, consent_scope_id
  ) VALUES (
    p_consent, prior.subject_id, actor_id, prior.purpose, prior.policy_revision, 'revoked',
    now(), true, prior.id, NULL, prior.consent_scope_id
  );
  RETURN QUERY SELECT p_consent, prior.id, prior.subject_id, 'revoked'::text, true;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.revoke_enrollment_consent(uuid,text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.revoke_enrollment_consent(uuid,text,uuid,uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.require_enrollment_consent(p_actor uuid, p_person uuid, p_class uuid, p_purpose text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
#variable_conflict use_column
DECLARE
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  op operations%ROWTYPE;
  win registration_windows%ROWTYPE;
  prior class_enrollments%ROWTYPE;
  consent_row consents%ROWTYPE;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  SELECT * INTO op FROM operations WHERE id = dep.operation_id;
  SELECT * INTO win FROM registration_windows
  WHERE class_id = cls.id AND state = 'open'
    AND opens_at <= now() AND (closes_at IS NULL OR closes_at > now())
  ORDER BY opens_at DESC LIMIT 1;
  IF win.id IS NULL OR win.consent_digest IS NULL THEN
    RETURN NULL;
  END IF;
  IF p_purpose = 'transfer' THEN
    SELECT * INTO prior FROM class_enrollments
    WHERE person_id = p_person AND deployment_id = dep.id AND state = 'active'
    ORDER BY created_at DESC LIMIT 1;
    IF prior.consent_id IS NOT NULL THEN
      SELECT * INTO consent_row FROM consents WHERE id = prior.consent_id;
      IF consent_row.id IS NOT NULL
         AND consent_row.is_current
         AND consent_row.decision = 'granted'
         AND consent_row.subject_id = p_person
         AND consent_row.policy_revision = win.consent_digest
         AND consent_row.purpose='class_enrollment'
         AND consent_row.recorded_at<=now()
         AND EXISTS (SELECT 1 FROM consent_scopes s WHERE s.id=consent_row.consent_scope_id
           AND s.controller_id=op.operator_id AND s.purpose='class_enrollment' AND s.policy_version=win.consent_version
           AND (s.recipient_id IS NULL OR s.recipient_id=op.operator_id)
           AND (s.scope_id IS NULL OR becomuna_auth.scope_matches(s.scope_id,dep.operation_id,dep.id,cls.id)))
         AND (consent_row.expires_at IS NULL OR consent_row.expires_at > now()) THEN
        IF consent_row.actor_id IS DISTINCT FROM p_actor
           AND NOT becomuna_auth.enrollment_actor_may_represent(
             p_actor, p_person, dep.operation_id, dep.id, cls.id
           ) THEN
          RAISE EXCEPTION 'enrollment consent not authorized' USING ERRCODE = 'insufficient_privilege';
        END IF;
        RETURN prior.consent_id;
      END IF;
    END IF;
  END IF;
  SELECT c.* INTO consent_row
  FROM consents c
  JOIN consent_scopes s ON s.id = c.consent_scope_id
  WHERE c.subject_id = p_person
    AND c.is_current
    AND c.decision = 'granted'
    AND c.purpose = 'class_enrollment'
    AND c.policy_revision = win.consent_digest
    AND s.controller_id = op.operator_id
    AND s.purpose = 'class_enrollment'
    AND s.policy_version = win.consent_version
    AND c.recorded_at<=now()
    AND (s.recipient_id IS NULL OR s.recipient_id=op.operator_id)
    AND (s.scope_id IS NULL OR becomuna_auth.scope_matches(s.scope_id,dep.operation_id,dep.id,cls.id))
    AND (c.expires_at IS NULL OR c.expires_at > now())
  ORDER BY c.recorded_at DESC
  LIMIT 1;
  IF consent_row.id IS NULL THEN
    RAISE EXCEPTION 'enrollment consent required' USING ERRCODE = 'check_violation';
  END IF;
  IF consent_row.actor_id IS DISTINCT FROM p_actor
     AND NOT becomuna_auth.enrollment_actor_may_represent(
       p_actor, p_person, dep.operation_id, dep.id, cls.id
     ) THEN
    RAISE EXCEPTION 'enrollment consent not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN consent_row.id;
END $command$;

-- Behavioral source: privacy-lineage-candidate.sql (96454f5419a6479439e536c9b5ba29969e9b8c22)

CREATE FUNCTION becomuna_auth.guard_guardian_authority_history() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $guardian$
BEGIN
 IF (to_jsonb(NEW)-'revoked_at') IS DISTINCT FROM (to_jsonb(OLD)-'revoked_at')
   OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at) THEN
  RAISE EXCEPTION 'guardian authority cannot be rewritten or restored; issue a new authority' USING ERRCODE='check_violation';
 END IF;
 RETURN NEW;
END $guardian$;

CREATE FUNCTION becomuna_auth.guard_individual_grant_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $grant$
BEGIN
 IF NEW.basis='consent' AND NOT EXISTS (
  SELECT 1 FROM public.consents c JOIN public.consent_scopes s ON s.id=c.consent_scope_id
  WHERE c.id=NEW.consent_id AND c.subject_id=NEW.subject_id AND c.purpose=NEW.purpose AND s.purpose=NEW.purpose
 ) THEN RAISE EXCEPTION 'access grant consent lineage mismatch' USING ERRCODE='check_violation'; END IF;
 IF NEW.basis='guardian_authority' AND NOT EXISTS (
  SELECT 1 FROM public.guardian_authorities g WHERE g.id=NEW.guardian_authority_id AND g.guardian_id=NEW.grantee_id AND g.dependent_id=NEW.subject_id
 ) THEN RAISE EXCEPTION 'access grant guardian lineage mismatch' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $grant$;

CREATE FUNCTION becomuna_auth.guard_individual_disclosure_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $disclosure$
BEGIN
 IF NEW.access_grant_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM public.individual_access_grants g WHERE g.id=NEW.access_grant_id AND g.subject_id=NEW.subject_id AND g.purpose=NEW.purpose
 ) THEN RAISE EXCEPTION 'disclosure access grant lineage mismatch' USING ERRCODE='check_violation'; END IF;
 IF NEW.consent_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM public.consents c JOIN public.consent_scopes s ON s.id=c.consent_scope_id
  WHERE c.id=NEW.consent_id AND c.subject_id=NEW.subject_id AND c.purpose=NEW.purpose AND s.purpose=NEW.purpose
    AND (s.recipient_id IS NULL OR s.recipient_id=NEW.recipient_organization_id)
 ) THEN RAISE EXCEPTION 'disclosure consent lineage mismatch' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $disclosure$;

REVOKE ALL ON FUNCTION becomuna_auth.guard_guardian_authority_history(),becomuna_auth.guard_individual_grant_lineage(),becomuna_auth.guard_individual_disclosure_lineage() FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON FUNCTION becomuna_auth.guard_guardian_authority_history(),becomuna_auth.guard_individual_grant_lineage(),becomuna_auth.guard_individual_disclosure_lineage() FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE TRIGGER guardian_authority_history BEFORE UPDATE ON public.guardian_authorities FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_guardian_authority_history();

CREATE TRIGGER individual_grant_lineage BEFORE INSERT OR UPDATE OF subject_id,grantee_id,basis,consent_id,guardian_authority_id,purpose ON public.individual_access_grants FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_individual_grant_lineage();

CREATE TRIGGER individual_disclosure_lineage BEFORE INSERT OR UPDATE ON public.individual_data_disclosures FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_individual_disclosure_lineage();

CREATE TRIGGER individual_disclosure_immutable BEFORE UPDATE OR DELETE ON public.individual_data_disclosures FOR EACH ROW EXECUTE FUNCTION public.preserve_issued_evidence();

-- Behavioral source: multisite-pairing-candidate.sql (515a232c4ef7a4c2528360fff81e95ca3b1b2dce)

-- V1 focused multi-site pairing; use existing event reservations and checked-in supervision.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_pair_device(p_session uuid, p_digest text, p_run uuid, p_participant uuid, p_connection uuid, p_client uuid, p_device uuid, p_pairing_digest text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
DECLARE actor_id uuid; r session_delivery_runs%ROWTYPE; sp session_participants%ROWTYPE;
 ce class_enrollments%ROWTYPE; s class_sessions%ROWTYPE; dev site_device_registrations%ROWTYPE;
 policy site_device_policies%ROWTYPE; site_key uuid; prior session_device_connections%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO r FROM session_delivery_runs WHERE id=p_run FOR UPDATE;
 SELECT * INTO s FROM class_sessions WHERE id=r.session_id;
 SELECT * INTO sp FROM session_participants WHERE id=p_participant AND session_id=r.session_id;
 SELECT * INTO ce FROM class_enrollments WHERE id=sp.class_enrollment_id;
 PERFORM becomuna_auth.require_workspace_operation(ce.operation_id);
 SELECT * INTO dev FROM site_device_registrations WHERE id=p_device FOR SHARE;
 IF r.id IS NULL OR r.state<>'running' OR sp.id IS NULL OR dev.id IS NULL OR dev.state<>'active'
  OR ce.state<>'active' OR ce.starts_at>clock_timestamp() OR (ce.ends_at IS NOT NULL AND ce.ends_at<=clock_timestamp())
  OR NOT EXISTS(SELECT 1 FROM enrollments e WHERE e.id=ce.enrollment_id AND e.state='active' AND e.starts_at<=clock_timestamp() AND (e.ends_at IS NULL OR e.ends_at>clock_timestamp()))
  OR r.pairing_digest IS DISTINCT FROM p_pairing_digest
  OR r.pairing_expires_at IS NULL OR r.pairing_expires_at<=clock_timestamp()
  OR NOT (
   ce.person_id=actor_id OR EXISTS(
    SELECT 1 FROM session_staff ss WHERE ss.session_id=r.session_id AND ss.person_id=actor_id
   )
  ) THEN RAISE EXCEPTION 'device pairing not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 -- Authorize each device's own site, not an arbitrary single reservation.
 -- A site must be in the operation and explicitly scheduled or supervised for this event.
 site_key:=dev.site_id;
 IF NOT EXISTS(
  SELECT 1 FROM operation_sites os JOIN sites si ON si.id=os.site_id
  WHERE os.operation_id=ce.operation_id AND os.site_id=site_key AND si.status='active' AND si.kind='physical'
   AND os.valid_from<=clock_timestamp() AND (os.valid_to IS NULL OR os.valid_to>clock_timestamp())
 ) OR NOT (
  EXISTS(SELECT 1 FROM spaces room JOIN resource_reservations rr ON rr.space_id=room.id
   WHERE room.site_id=site_key AND room.status='active' AND room.kind<>'virtual' AND rr.event_id=s.event_id AND rr.state='confirmed'
   AND rr.starts_at<=clock_timestamp() AND rr.ends_at>clock_timestamp())
  OR EXISTS(SELECT 1 FROM supervision_blocks b JOIN spaces room ON room.id=b.space_id
   JOIN supervision_staff ss ON ss.block_id=b.id AND ss.role='primary'
   JOIN staff_assignments sa ON sa.id=ss.staff_assignment_id AND sa.operation_id=b.operation_id AND sa.person_id=ss.person_id
   WHERE b.event_id=s.event_id AND b.operation_id=ce.operation_id AND room.site_id=site_key AND room.status='active' AND room.kind<>'virtual'
    AND ss.assigned_at<=clock_timestamp() AND ss.released_at IS NULL
    AND sa.valid_from<=clock_timestamp() AND (sa.valid_to IS NULL OR sa.valid_to>clock_timestamp())
    AND (SELECT de.kind FROM supervision_duty_events de WHERE de.supervision_staff_id=ss.id
         AND de.occurred_at<=clock_timestamp() ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1)='check_in')
 ) THEN RAISE EXCEPTION 'device site mismatch' USING ERRCODE='insufficient_privilege'; END IF;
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
END $command$;

-- Behavioral source: purchase-deployment-pin-candidate.sql (133ad6e790feb3461e7aaa5963e4dc10ef431d3d)

CREATE FUNCTION becomuna_auth.guard_purchase_deployment_pin() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $guard$
BEGIN
 IF TG_OP='UPDATE' AND NEW.requested_deployment_id IS DISTINCT FROM OLD.requested_deployment_id THEN
  RAISE EXCEPTION 'purchase deployment pin is immutable' USING ERRCODE='check_violation';
 END IF;
 IF NEW.requested_deployment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.deployments d WHERE d.id=NEW.requested_deployment_id AND d.offering_version_id=NEW.offering_version_id) THEN
  RAISE EXCEPTION 'purchase deployment offering mismatch' USING ERRCODE='check_violation';
 END IF;
 RETURN NEW;
END $guard$;

REVOKE ALL ON FUNCTION becomuna_auth.guard_purchase_deployment_pin() FROM PUBLIC,becomuna_app;
DO $runtime$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname='becomuna_api_runtime') THEN
    REVOKE ALL ON FUNCTION becomuna_auth.guard_purchase_deployment_pin() FROM becomuna_api_runtime;
  END IF;
END $runtime$;

CREATE TRIGGER purchase_deployment_pin BEFORE INSERT OR UPDATE OF requested_deployment_id,offering_version_id ON public.purchase_order_lines FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_purchase_deployment_pin();

CREATE OR REPLACE FUNCTION becomuna_auth.submit_guardian_purchase(p_session uuid, p_digest text, p_deployment uuid, p_price uuid, p_beneficiary uuid, p_order uuid, p_line uuid, p_request uuid)
 RETURNS TABLE(order_id uuid, line_id uuid, offering_version_id uuid, price_id uuid, currency text, unit_amount numeric, quantity integer, state text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  price_row prices%ROWTYPE;
  order_row purchase_orders%ROWTYPE;
  line_row purchase_order_lines%ROWTYPE;
  seller_id uuid;
  version_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM pg_advisory_xact_lock(hashtextextended('ws08-guardian-purchase:' || p_request::text,0));
  SELECT * INTO order_row FROM purchase_orders WHERE request_key=p_request;
  IF FOUND THEN
    IF order_row.buyer_person_id IS DISTINCT FROM actor_id THEN
      RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
    SELECT * INTO line_row FROM purchase_order_lines
      WHERE id=p_line AND order_id=order_row.id;
    IF order_row.id IS DISTINCT FROM p_order OR line_row.id IS NULL
       OR line_row.price_id IS DISTINCT FROM p_price OR line_row.quantity<>1
       OR line_row.beneficiary_person_id IS DISTINCT FROM p_beneficiary
       OR line_row.requested_deployment_id IS DISTINCT FROM p_deployment THEN
      RAISE EXCEPTION 'purchase payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT order_row.id,line_row.id,line_row.offering_version_id,
      line_row.price_id,line_row.currency,line_row.unit_amount,line_row.quantity,order_row.state;
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM guardian_authorities authority
    WHERE authority.guardian_id=actor_id
      AND authority.dependent_id=p_beneficiary
      AND authority.revoked_at IS NULL
      AND authority.valid_from<=now()
      AND (authority.valid_to IS NULL OR authority.valid_to>now())
      AND authority.scope @> '{"purchase":true}'::jsonb
  ) THEN
    RAISE EXCEPTION 'guardian purchase not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF NOT becomuna_auth.can_see_deployment(p_deployment)
     AND NOT EXISTS (
       SELECT 1 FROM enrollments enrollment
       WHERE enrollment.deployment_id=p_deployment
         AND enrollment.person_id=p_beneficiary
         AND enrollment.state IN ('pending','active','completed')
     ) THEN
    RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT program.publisher_id,version.id INTO seller_id,version_id
  FROM deployments deployment
  JOIN offering_versions version ON version.id=deployment.offering_version_id
  JOIN offerings offering ON offering.id=version.offering_id
  JOIN programs program ON program.id=offering.program_id
  WHERE deployment.id=p_deployment AND deployment.state='active'
    AND version.state='published' AND offering.status='available'
    AND program.status='active'
  FOR SHARE OF deployment,version,offering,program;
  SELECT * INTO price_row FROM prices
  WHERE id=p_price AND offering_version_id=version_id
    AND valid_from<=now() AND (valid_to IS NULL OR valid_to>now()) FOR SHARE;
  IF seller_id IS NULL OR price_row.id IS NULL THEN
    RAISE EXCEPTION 'offering unavailable' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO purchase_orders(
    id,buyer_person_id,seller_organization_id,currency,request_key,state
  ) VALUES(p_order,actor_id,seller_id,price_row.currency,p_request,'submitted');
  INSERT INTO purchase_order_lines(
    id,order_id,offering_version_id,price_id,quantity,unit_amount,currency,
    beneficiary_person_id,state,requested_deployment_id
  ) VALUES(
    p_line,p_order,version_id,price_row.id,1,price_row.amount,
    price_row.currency,p_beneficiary,'open',p_deployment
  );
  RETURN QUERY SELECT p_order,p_line,version_id,price_row.id,price_row.currency,
    price_row.amount,1,'submitted'::text;
END $command$;

CREATE OR REPLACE FUNCTION becomuna_auth.submit_institutional_purchase(p_session uuid, p_digest text, p_organization uuid, p_deployment uuid, p_price uuid, p_quantity integer, p_order uuid, p_line uuid, p_request uuid)
 RETURNS TABLE(order_id uuid, line_id uuid, offering_version_id uuid, price_id uuid, currency text, unit_amount numeric, quantity integer, state text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  price_row prices%ROWTYPE;
  order_row purchase_orders%ROWTYPE;
  line_row purchase_order_lines%ROWTYPE;
  seller_id uuid;
  version_id uuid;
BEGIN
  actor_id := becomuna_auth.require_finance_actor(
    p_session,p_digest,p_organization
  );
  IF p_quantity IS NULL OR p_quantity<=0 THEN
    RAISE EXCEPTION 'purchase quantity invalid' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ws08-institutional-purchase:' || p_request::text,0));
  SELECT * INTO order_row FROM purchase_orders WHERE request_key=p_request;
  IF FOUND THEN
    IF order_row.buyer_organization_id IS DISTINCT FROM p_organization THEN
      RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
    SELECT * INTO line_row FROM purchase_order_lines
      WHERE id=p_line AND order_id=order_row.id;
    IF order_row.id IS DISTINCT FROM p_order OR line_row.id IS NULL
       OR line_row.price_id IS DISTINCT FROM p_price
       OR line_row.quantity IS DISTINCT FROM p_quantity
       OR line_row.beneficiary_organization_id IS DISTINCT FROM p_organization
       OR line_row.requested_deployment_id IS DISTINCT FROM p_deployment THEN
      RAISE EXCEPTION 'purchase payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT order_row.id,line_row.id,line_row.offering_version_id,
      line_row.price_id,line_row.currency,line_row.unit_amount,line_row.quantity,order_row.state;
    RETURN;
  END IF;
  IF NOT becomuna_auth.can_see_deployment(p_deployment)
     AND NOT EXISTS (
       SELECT 1 FROM deployments deployment
       WHERE deployment.id=p_deployment
         AND becomuna_auth.has_role_permission(
           deployment.operation_id,deployment.id,NULL,'write_finance'
         )
     ) THEN
    RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT program.publisher_id,version.id INTO seller_id,version_id
  FROM deployments deployment
  JOIN offering_versions version ON version.id=deployment.offering_version_id
  JOIN offerings offering ON offering.id=version.offering_id
  JOIN programs program ON program.id=offering.program_id
  WHERE deployment.id=p_deployment AND deployment.state='active'
    AND version.state='published' AND offering.status='available'
    AND program.status='active'
  FOR SHARE OF deployment,version,offering,program;
  SELECT * INTO price_row FROM prices
  WHERE id=p_price AND offering_version_id=version_id
    AND valid_from<=now() AND (valid_to IS NULL OR valid_to>now()) FOR SHARE;
  IF seller_id IS NULL OR price_row.id IS NULL THEN
    RAISE EXCEPTION 'offering unavailable' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO purchase_orders(
    id,buyer_organization_id,seller_organization_id,currency,request_key,state
  ) VALUES(p_order,p_organization,seller_id,price_row.currency,p_request,'submitted');
  INSERT INTO purchase_order_lines(
    id,order_id,offering_version_id,price_id,quantity,unit_amount,currency,
    beneficiary_organization_id,state,requested_deployment_id
  ) VALUES(
    p_line,p_order,version_id,price_row.id,p_quantity,price_row.amount,
    price_row.currency,p_organization,'open',p_deployment
  );
  RETURN QUERY SELECT p_order,p_line,version_id,price_row.id,price_row.currency,
    price_row.amount,p_quantity,'submitted'::text;
END $command$;

CREATE OR REPLACE FUNCTION becomuna_auth.submit_personal_purchase(p_session uuid, p_digest text, p_deployment uuid, p_price uuid, p_order uuid, p_line uuid, p_request uuid)
 RETURNS TABLE(order_id uuid, line_id uuid, offering_version_id uuid, price_id uuid, currency text, unit_amount numeric, quantity integer, state text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
#variable_conflict use_column
DECLARE
  v_actor uuid;
  v_price prices%ROWTYPE;
  v_order purchase_orders%ROWTYPE;
  v_line purchase_order_lines%ROWTYPE;
  v_seller uuid;
  v_version uuid;
BEGIN
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  -- Lock by request to serialize exact replay before looking at current catalog state.
  PERFORM pg_advisory_xact_lock(hashtextextended('ws08-purchase:' || p_request::text,0));
  SELECT * INTO v_order FROM purchase_orders WHERE request_key=p_request;
  IF FOUND THEN
    IF v_order.buyer_person_id IS DISTINCT FROM v_actor THEN
      RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
    SELECT * INTO v_line FROM purchase_order_lines WHERE id=p_line AND order_id=v_order.id;
    IF v_order.id IS DISTINCT FROM p_order OR v_line.id IS NULL
       OR v_line.price_id IS DISTINCT FROM p_price OR v_line.quantity<>1
       OR v_line.requested_deployment_id IS DISTINCT FROM p_deployment THEN
      RAISE EXCEPTION 'purchase payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT v_order.id,v_line.id,v_line.offering_version_id,
      v_line.price_id,v_line.currency,v_line.unit_amount,v_line.quantity,v_order.state;
    RETURN;
  END IF;
  IF NOT becomuna_auth.can_see_deployment(p_deployment) THEN
    RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT pr.publisher_id, ov.id INTO v_seller,v_version
  FROM deployments d
  JOIN offering_versions ov ON ov.id=d.offering_version_id
  JOIN offerings o ON o.id=ov.offering_id
  JOIN programs pr ON pr.id=o.program_id
  WHERE d.id=p_deployment AND d.state='active' AND ov.state='published'
    AND o.status='available' AND pr.status='active'
  FOR SHARE OF d,ov,o,pr;
  IF v_seller IS NULL THEN
    RAISE EXCEPTION 'offering unavailable' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO v_price FROM prices WHERE id=p_price AND offering_version_id=v_version
    AND valid_from<=now() AND (valid_to IS NULL OR valid_to>now()) FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'price unavailable' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO purchase_orders(id,buyer_person_id,seller_organization_id,currency,request_key,state)
  VALUES(p_order,v_actor,v_seller,v_price.currency,p_request,'submitted');
  INSERT INTO purchase_order_lines(
    id,order_id,offering_version_id,price_id,quantity,unit_amount,currency,
    beneficiary_person_id,state,requested_deployment_id
  )
  VALUES(
    p_line,p_order,v_version,v_price.id,1,v_price.amount,v_price.currency,
    v_actor,'open',p_deployment
  );
  RETURN QUERY SELECT p_order,p_line,v_version,v_price.id,v_price.currency,v_price.amount,1,'submitted'::text;
END $command$;

-- Behavioral source: guardian-grant-purpose-candidate.sql (edde2231aefaf61c94782294b74bd1940b7b84fd)

-- V1 guardian authority must be purpose-bound; unsupported guardian-grant permissions fail closed.
-- Preserve existing dedicated read/registration/purchase/conference policies; guardian authority alone
-- is not staff grading, finance, physical presence recording or attendance-writing authority.
CREATE OR REPLACE FUNCTION becomuna_auth.effective_grant(p_subject uuid, p_operation uuid, p_deployment uuid, p_class uuid, p_permission text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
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
           AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now()) AND ga.revoked_at IS NULL
           AND CASE perm.code
             WHEN 'read_learner' THEN g.purpose='instruction' AND ga.scope @> '{"instruction":true}'::jsonb
             WHEN 'read_gradebook' THEN g.purpose='learning' AND ga.scope @> '{"gradebook":true}'::jsonb
             WHEN 'read_attendance' THEN ga.scope @> '{"attendance":true}'::jsonb
             WHEN 'read_enrollment' THEN ga.scope @> '{"enrollment":true}'::jsonb
             WHEN 'write_enrollment' THEN ga.scope @> '{"enrollment":true}'::jsonb
             WHEN 'read_student_health' THEN ga.scope @> '{"health":true}'::jsonb
             WHEN 'read_student_support' THEN ga.scope @> '{"support":true}'::jsonb
             WHEN 'read_custody_status' THEN ga.scope @> '{"custody":true}'::jsonb
             ELSE false
           END))
       OR (g.basis IN ('statutory','institutional_duty','emergency') AND g.evidence_id IS NOT NULL)
     )
 )
$command$;
