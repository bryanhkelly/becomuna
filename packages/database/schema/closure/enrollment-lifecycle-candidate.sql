-- Unallocated Phase 04B candidate. Disposable databases only. Atomic install.
LOCK TABLE public.enrollments, public.class_enrollments IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE public.enrollment_lifecycle_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id uuid NOT NULL REFERENCES public.enrollments(id),
  class_enrollment_id uuid REFERENCES public.class_enrollments(id),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  deployment_id uuid NOT NULL REFERENCES public.deployments(id),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  owner_id uuid NOT NULL REFERENCES public.organizations(id),
  class_id uuid REFERENCES public.classes(id),
  previous_enrollment_id uuid REFERENCES public.enrollments(id),
  previous_class_enrollment_id uuid REFERENCES public.class_enrollments(id),
  admission_offer_id uuid REFERENCES public.admission_offers(id),
  consent_id uuid REFERENCES public.consents(id),
  revision integer NOT NULL CHECK (revision>0),
  event_kind text NOT NULL CHECK (event_kind IN ('baseline','created','changed')),
  state text NOT NULL CHECK (state IN ('pending','active','withdrawn','transferred','completed','cancelled')),
  credit_mode text CHECK (credit_mode IN ('credit','noncredit','audit')),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_context_id uuid REFERENCES public.persons(id),
  CHECK ((event_kind='changed' AND revision>1) OR (event_kind IN ('baseline','created') AND revision=1)),
  CHECK ((class_enrollment_id IS NULL AND class_id IS NULL AND credit_mode IS NULL AND previous_class_enrollment_id IS NULL AND consent_id IS NULL)
      OR (class_enrollment_id IS NOT NULL AND class_id IS NOT NULL AND credit_mode IS NOT NULL AND previous_enrollment_id IS NULL AND admission_offer_id IS NULL))
);
CREATE UNIQUE INDEX enrollment_lifecycle_program_revision ON public.enrollment_lifecycle_events(enrollment_id,revision) WHERE class_enrollment_id IS NULL;
CREATE UNIQUE INDEX enrollment_lifecycle_class_revision ON public.enrollment_lifecycle_events(class_enrollment_id,revision) WHERE class_enrollment_id IS NOT NULL;
CREATE INDEX enrollment_lifecycle_owner_time ON public.enrollment_lifecycle_events(owner_id,recorded_at,id);
CREATE INDEX enrollment_lifecycle_operation_time ON public.enrollment_lifecycle_events(operation_id,recorded_at,id);
ALTER TABLE public.enrollment_lifecycle_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.enrollment_lifecycle_events FROM PUBLIC,becomuna_app,becomuna_api_runtime;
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
REVOKE ALL ON FUNCTION becomuna_auth.capture_enrollment_lifecycle() FROM PUBLIC,becomuna_app,becomuna_api_runtime;
CREATE FUNCTION becomuna_auth.protect_enrollment_lifecycle() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $protect$
BEGIN RAISE EXCEPTION 'enrollment lifecycle evidence is append only' USING ERRCODE='check_violation'; END $protect$;
REVOKE ALL ON FUNCTION becomuna_auth.protect_enrollment_lifecycle() FROM PUBLIC,becomuna_app,becomuna_api_runtime;
CREATE TRIGGER enrollment_lifecycle_immutable BEFORE UPDATE OR DELETE ON public.enrollment_lifecycle_events FOR EACH ROW EXECUTE FUNCTION becomuna_auth.protect_enrollment_lifecycle();
CREATE TRIGGER enrollments_capture_lifecycle AFTER INSERT OR UPDATE ON public.enrollments FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_enrollment_lifecycle();
CREATE TRIGGER class_enrollments_capture_lifecycle AFTER INSERT OR UPDATE ON public.class_enrollments FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_enrollment_lifecycle();
