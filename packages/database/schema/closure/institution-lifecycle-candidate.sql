-- Phase 04B candidate, NOT a numbered migration. Apply only on a disposable database.
-- Acquire source locks before baseline capture; install in one transaction.
LOCK TABLE public.organizations, public.operations, public.sites IN SHARE ROW EXCLUSIVE MODE;
CREATE TABLE public.institution_lifecycle_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid REFERENCES public.organizations(id),
  operation_id uuid REFERENCES public.operations(id),
  site_id uuid REFERENCES public.sites(id),
  owner_id uuid NOT NULL REFERENCES public.organizations(id),
  revision integer NOT NULL CHECK (revision > 0),
  event_kind text NOT NULL CHECK (event_kind IN ('baseline','created','transition')),
  prior_status text,
  status text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_context_id uuid REFERENCES public.persons(id),
  CHECK (num_nonnulls(organization_id,operation_id,site_id)=1),
  CHECK (organization_id IS NULL OR organization_id=owner_id),
  CHECK ((event_kind='transition' AND prior_status IS NOT NULL AND prior_status<>status AND revision>1)
      OR (event_kind IN ('baseline','created') AND prior_status IS NULL AND revision=1)),
  CHECK ((organization_id IS NOT NULL AND status IN ('draft','active','suspended','retired'))
      OR (operation_id IS NOT NULL AND status IN ('proposed','authorized','active','suspended','closed'))
      OR (site_id IS NOT NULL AND status IN ('draft','active','suspended','closed')))
);
CREATE UNIQUE INDEX institution_lifecycle_organization_revision ON public.institution_lifecycle_events(organization_id,revision) WHERE organization_id IS NOT NULL;
CREATE UNIQUE INDEX institution_lifecycle_operation_revision ON public.institution_lifecycle_events(operation_id,revision) WHERE operation_id IS NOT NULL;
CREATE UNIQUE INDEX institution_lifecycle_site_revision ON public.institution_lifecycle_events(site_id,revision) WHERE site_id IS NOT NULL;
CREATE INDEX institution_lifecycle_owner_time ON public.institution_lifecycle_events(owner_id,recorded_at,id);
ALTER TABLE public.institution_lifecycle_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.institution_lifecycle_events FROM PUBLIC, becomuna_app, becomuna_api_runtime;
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
REVOKE ALL ON FUNCTION becomuna_auth.capture_institution_lifecycle() FROM PUBLIC,becomuna_app,becomuna_api_runtime;
CREATE FUNCTION becomuna_auth.protect_institution_lifecycle() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $protect$
BEGIN RAISE EXCEPTION 'institution lifecycle evidence is append only' USING ERRCODE='check_violation'; END $protect$;
REVOKE ALL ON FUNCTION becomuna_auth.protect_institution_lifecycle() FROM PUBLIC,becomuna_app,becomuna_api_runtime;
CREATE TRIGGER institution_lifecycle_immutable BEFORE UPDATE OR DELETE ON public.institution_lifecycle_events FOR EACH ROW EXECUTE FUNCTION becomuna_auth.protect_institution_lifecycle();
CREATE TRIGGER organizations_capture_lifecycle AFTER INSERT OR UPDATE OF status ON public.organizations FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_institution_lifecycle();
CREATE TRIGGER operations_capture_lifecycle AFTER INSERT OR UPDATE OF status ON public.operations FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_institution_lifecycle();
CREATE TRIGGER sites_capture_lifecycle AFTER INSERT OR UPDATE OF status ON public.sites FOR EACH ROW EXECUTE FUNCTION becomuna_auth.capture_institution_lifecycle();
