-- DB-01: preserve same-operation field-trip participation on upgrade and fresh compilation.
LOCK TABLE public.field_trips, public.field_trip_participants, public.enrollments, public.deployments IN SHARE ROW EXCLUSIVE MODE;

DO $$ BEGIN IF EXISTS (SELECT 1 FROM public.field_trip_participants p JOIN public.field_trips t ON t.id=p.trip_id JOIN public.enrollments e ON e.id=p.enrollment_id JOIN public.deployments d ON d.id=e.deployment_id WHERE t.operation_id<>d.operation_id) THEN RAISE EXCEPTION 'field trip participant operation mismatch requires correction' USING ERRCODE='23514'; END IF; END $$;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.field_trips'::regclass AND conname='field_trips_id_operation_id_key') THEN ALTER TABLE public.field_trips ADD CONSTRAINT field_trips_id_operation_id_key UNIQUE (id,operation_id); END IF; END $$;

ALTER TABLE public.field_trip_participants ADD COLUMN IF NOT EXISTS deployment_id uuid, ADD COLUMN IF NOT EXISTS operation_id uuid;

UPDATE public.field_trip_participants p SET deployment_id=e.deployment_id, operation_id=d.operation_id FROM public.enrollments e JOIN public.deployments d ON d.id=e.deployment_id WHERE e.id=p.enrollment_id AND (p.deployment_id IS NULL OR p.operation_id IS NULL);

ALTER TABLE public.field_trip_participants ALTER COLUMN deployment_id SET NOT NULL, ALTER COLUMN operation_id SET NOT NULL;

DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.field_trip_participants'::regclass AND conname='field_trip_participants_enrollment_deployment') THEN ALTER TABLE public.field_trip_participants ADD CONSTRAINT field_trip_participants_enrollment_deployment FOREIGN KEY (enrollment_id,deployment_id) REFERENCES public.enrollments(id,deployment_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.field_trip_participants'::regclass AND conname='field_trip_participants_deployment_operation') THEN ALTER TABLE public.field_trip_participants ADD CONSTRAINT field_trip_participants_deployment_operation FOREIGN KEY (deployment_id,operation_id) REFERENCES public.deployments(id,operation_id); END IF; END $$;
DO $$ BEGIN IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.field_trip_participants'::regclass AND conname='field_trip_participants_trip_operation') THEN ALTER TABLE public.field_trip_participants ADD CONSTRAINT field_trip_participants_trip_operation FOREIGN KEY (trip_id,operation_id) REFERENCES public.field_trips(id,operation_id); END IF; END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.db01_pin_field_trip_participation() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$ BEGIN IF NEW.deployment_id IS NULL THEN SELECT e.deployment_id INTO NEW.deployment_id FROM public.enrollments e WHERE e.id=NEW.enrollment_id; END IF; IF NEW.operation_id IS NULL THEN SELECT d.operation_id INTO NEW.operation_id FROM public.deployments d WHERE d.id=NEW.deployment_id; END IF; RETURN NEW; END $$;

REVOKE ALL ON FUNCTION becomuna_auth.db01_pin_field_trip_participation() FROM PUBLIC,becomuna_app;

DO $$ BEGIN IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN REVOKE ALL ON FUNCTION becomuna_auth.db01_pin_field_trip_participation() FROM becomuna_api_runtime; END IF; END $$;

CREATE TRIGGER field_trip_participants_pin_scope BEFORE INSERT OR UPDATE ON public.field_trip_participants FOR EACH ROW EXECUTE FUNCTION becomuna_auth.db01_pin_field_trip_participation();

CREATE INDEX IF NOT EXISTS ix_field_trip_participants_deployment_operation ON public.field_trip_participants(deployment_id,operation_id);
