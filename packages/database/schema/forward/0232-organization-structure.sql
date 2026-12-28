-- 0232-organization-structure
-- Whether an organization teaches at more than one site and whether it runs
-- separate operations. Most run one of each, created for them when they sign
-- up, and need not be shown either level. An administrator answers during
-- setup and can change the answers later. No answer means one of each.
--
-- What an organization already has wins over its answer: a level counts as
-- used while more than one site or operation is open, so an answer can never
-- hide a record, and it cannot be turned off until only one is open.

CREATE TABLE public.organization_structures (
  organization_id uuid PRIMARY KEY REFERENCES public.organizations(id),
  multiple_sites boolean NOT NULL,
  multiple_operations boolean NOT NULL,
  updated_by uuid NOT NULL REFERENCES public.persons(id),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
REVOKE ALL ON public.organization_structures FROM PUBLIC, becomuna_app;

-- Read by anyone who takes part in the organization, since every screen
-- depends on it. The only operation and the only site are named so that forms
-- can fill them in; they are NULL when there are several or none.
CREATE FUNCTION becomuna_auth.organization_structure(p_organization uuid)
RETURNS TABLE(
  multiple_sites boolean,multiple_operations boolean,
  site_count integer,operation_count integer,
  only_site_id uuid,only_operation_id uuid,answered_at timestamptz
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.actor();
  v_sites uuid[];
  v_operations uuid[];
BEGIN
  IF v_actor IS NULL OR p_organization IS NULL OR NOT (
    EXISTS (SELECT 1 FROM public.role_assignments assignment
      WHERE assignment.person_id=v_actor AND assignment.revoked_at IS NULL
        AND assignment.valid_from<=now()
        AND (assignment.valid_to IS NULL OR assignment.valid_to>now())
        AND becomuna_auth.organization_of_ref(assignment.scope_id)=p_organization)
    OR EXISTS (SELECT 1 FROM public.operations op
      WHERE op.operator_id=p_organization
        AND becomuna_auth.personal_calendar_operation_person(op.id,v_actor) IS TRUE)
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT coalesce(array_agg(op.id),'{}') INTO v_operations
    FROM public.operations op
    WHERE op.operator_id=p_organization AND op.status<>'closed';
  SELECT coalesce(array_agg(site.id),'{}') INTO v_sites
    FROM public.sites site
    WHERE site.status<>'closed' AND (site.owner_id=p_organization
      OR EXISTS (SELECT 1 FROM public.operation_sites link
        WHERE link.site_id=site.id AND link.operation_id=ANY(v_operations)
          AND link.valid_from<=now() AND (link.valid_to IS NULL OR link.valid_to>now())));
  RETURN QUERY
  SELECT coalesce(answer.multiple_sites,false) OR cardinality(v_sites)>1,
         coalesce(answer.multiple_operations,false) OR cardinality(v_operations)>1,
         cardinality(v_sites),cardinality(v_operations),
         CASE WHEN cardinality(v_sites)=1 THEN v_sites[1] END,
         CASE WHEN cardinality(v_operations)=1 THEN v_operations[1] END,
         answer.updated_at
  FROM (SELECT p_organization AS id) asked
  LEFT JOIN public.organization_structures answer ON answer.organization_id=asked.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.organization_structure(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_structure(uuid) TO becomuna_app;

-- Repeating the current answers records nothing. One audit row per change.
CREATE FUNCTION becomuna_auth.set_organization_structure(
  p_session uuid,p_digest text,p_organization uuid,
  p_multiple_sites boolean,p_multiple_operations boolean
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_principal record;
  v_context uuid;
  v_current record;
  v_previous public.organization_structures%ROWTYPE;
BEGIN
  SELECT * INTO v_principal FROM becomuna_auth.resolve_session(p_digest);
  IF NOT FOUND OR v_principal.allowed IS DISTINCT FROM true
     OR v_principal.session_id IS DISTINCT FROM p_session
     OR v_principal.actor_person_id IS DISTINCT FROM becomuna_auth.actor() THEN
    RAISE EXCEPTION 'invalid command session' USING ERRCODE='insufficient_privilege';
  END IF;
  IF v_principal.grant_kind IS DISTINCT FROM 'self'
     OR v_principal.represented_person_id IS DISTINCT FROM v_principal.actor_person_id THEN
    RAISE EXCEPTION 'command requires active self context' USING ERRCODE='insufficient_privilege';
  END IF;
  IF NOT becomuna_auth.actor_has_organization_permission(p_organization,'manage_organization') THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_multiple_sites IS NULL OR p_multiple_operations IS NULL THEN
    RAISE EXCEPTION 'organization structure is not valid' USING ERRCODE='check_violation';
  END IF;
  PERFORM 1 FROM public.organizations WHERE id=p_organization FOR UPDATE;
  SELECT * INTO v_current FROM becomuna_auth.organization_structure(p_organization);
  IF NOT p_multiple_sites AND v_current.site_count>1 THEN
    RAISE EXCEPTION 'organization has several sites' USING ERRCODE='check_violation';
  END IF;
  IF NOT p_multiple_operations AND v_current.operation_count>1 THEN
    RAISE EXCEPTION 'organization has several operations' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO v_previous FROM public.organization_structures WHERE organization_id=p_organization;
  IF FOUND AND v_previous.multiple_sites=p_multiple_sites
     AND v_previous.multiple_operations=p_multiple_operations THEN
    RETURN;
  END IF;
  SELECT c.id INTO STRICT v_context FROM public.auth_session_contexts c
    WHERE c.session_id=p_session AND c.ended_at IS NULL
      AND c.representation_grant_id=v_principal.grant_id;
  INSERT INTO public.organization_structures(organization_id,multiple_sites,multiple_operations,updated_by)
    VALUES (p_organization,p_multiple_sites,p_multiple_operations,v_principal.actor_person_id)
    ON CONFLICT (organization_id) DO UPDATE SET
      multiple_sites=EXCLUDED.multiple_sites,multiple_operations=EXCLUDED.multiple_operations,
      updated_by=EXCLUDED.updated_by,updated_at=clock_timestamp();
  INSERT INTO public.audit_events(
    id,actor_id,action,object_type,object_id,occurred_at,details,
    auth_session_id,represented_person_id,session_context_id
  ) VALUES (
    gen_random_uuid(),v_principal.actor_person_id,'organization.structure.changed','organization',
    p_organization,clock_timestamp(),
    jsonb_build_object('multipleSites',p_multiple_sites,'multipleOperations',p_multiple_operations),
    p_session,v_principal.actor_person_id,v_context
  );
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.set_organization_structure(uuid,text,uuid,boolean,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_organization_structure(uuid,text,uuid,boolean,boolean) TO becomuna_app;
