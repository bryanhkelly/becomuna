-- Candidate, not registered: it needs an allocated migration id first.
--
-- A site leader or organization administrator (manage_organization) can approve
-- their own work; no second person is needed. Before this, website approval,
-- class and program award approval, and taking a credential role each needed
-- somebody else.
--
-- Unchanged: platform launch approval (approve_site_launch), every tenant and
-- scope check, the permission each command needs, and the audit record of who
-- approved. An award author who does not lead the site still cannot approve
-- their own award.
--
-- It changes how existing commands behave, so it is release-first.

ALTER TABLE public.credential_versions
  DROP CONSTRAINT credential_versions_class_award_shape;
ALTER TABLE public.credential_versions
  ADD CONSTRAINT credential_versions_class_award_shape CHECK ((award_kind IS NULL AND award_class_id IS NULL AND award_deployment_id IS NULL AND award_author_id IS NULL AND award_approver_id IS NULL) OR (award_kind IS NOT NULL AND award_kind IN ('completion_certificate','digital_badge') AND num_nonnulls(award_class_id,award_deployment_id)=1 AND award_author_id IS NOT NULL AND ((award_class_id IS NOT NULL AND requires_completion AND minimum_verified_minutes IS NULL) OR (award_deployment_id IS NOT NULL AND ((requires_completion AND minimum_verified_minutes IS NULL) OR (NOT requires_completion AND minimum_verified_minutes IS NOT NULL AND minimum_verified_minutes>0)))) AND ((state='draft' AND award_approver_id IS NULL) OR (state IN ('published','retired') AND award_approver_id IS NOT NULL))));

-- Whether the actor leads this operation: manage_organization over the operation
-- (organization administrator) or over one of its current sites (site leader).
-- It grants nothing; callers check their own permission first.
CREATE FUNCTION becomuna_auth.actor_leads_operation_site(p_operation uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM entity_refs r
    WHERE r.kind='operation' AND r.operation_id=p_operation
      AND becomuna_auth.actor_covers(r.id,'manage_organization')
  ) OR EXISTS (
    SELECT 1 FROM operation_sites l
    JOIN entity_refs r ON r.kind='site' AND r.site_id=l.site_id
    WHERE l.operation_id=p_operation AND l.valid_from<=now()
      AND (l.valid_to IS NULL OR l.valid_to>now())
      AND becomuna_auth.actor_covers(r.id,'manage_organization')
  )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.actor_leads_operation_site(uuid) FROM PUBLIC;

-- ws06_launch_scope already requires manage_organization over the site.
CREATE OR REPLACE FUNCTION becomuna_auth.ws06_approve_website_revision(p_session uuid, p_digest text, p_organization uuid, p_operation uuid, p_site uuid, p_website uuid, p_revision_id uuid, p_review_id uuid, p_evidence uuid)
 RETURNS TABLE(id uuid, state text, review_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE actor uuid; target uuid; existing website_revisions%ROWTYPE;
        prior_review publication_review_decisions%ROWTYPE;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  SELECT r.* INTO existing
  FROM website_revisions r JOIN website_bindings b ON b.website_id=r.website_id
  JOIN websites w ON w.id=r.website_id
  WHERE r.id=p_revision_id AND r.website_id=p_website
    AND w.owner_id=p_organization AND b.entity_id=target
  FOR UPDATE;
  IF NOT FOUND OR existing.state NOT IN ('draft','approved') THEN
    RAISE EXCEPTION 'website revision cannot be approved' USING ERRCODE='23514';
  END IF;
  IF NOT becomuna_auth.ws06_site_story_consent_current(p_website,existing.content) THEN
    RAISE EXCEPTION 'site story requires current publication consent' USING ERRCODE='23514';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM document_versions version
    JOIN documents document ON document.id=version.document_id
    WHERE version.id=p_evidence AND document.owner_id=p_organization
  ) THEN
    RAISE EXCEPTION 'publication evidence is outside the organization'
      USING ERRCODE='23514';
  END IF;
  SELECT * INTO prior_review
  FROM publication_review_decisions decision
  WHERE decision.id=p_review_id;
  IF FOUND THEN
    IF prior_review.website_revision_id IS DISTINCT FROM existing.id
      OR prior_review.reviewer_id IS DISTINCT FROM actor
      OR prior_review.decision IS DISTINCT FROM 'approved'
      OR prior_review.claim_key IS DISTINCT FROM 'site_publication'
      OR prior_review.evidence_id IS DISTINCT FROM p_evidence
    THEN
      RAISE EXCEPTION 'publication review payload conflict'
        USING ERRCODE='23505';
    END IF;
  ELSE
    INSERT INTO publication_review_decisions(
    id,website_revision_id,reviewer_id,decision,claim_key,evidence_id,decided_at
    ) VALUES(
      p_review_id,existing.id,actor,'approved','site_publication',p_evidence,clock_timestamp()
    );
  END IF;
  UPDATE website_revisions r SET state='approved'
  WHERE r.id=existing.id RETURNING * INTO existing;
  RETURN QUERY SELECT existing.id,existing.state,p_review_id;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.transition_class_award_version(
  p_session uuid,p_digest text,p_version uuid,p_next text,p_expected_class uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; ver public.credential_versions%ROWTYPE; def public.credential_definitions%ROWTYPE;
  cls public.classes%ROWTYPE; dep public.deployments%ROWTYPE;
BEGIN
  SELECT * INTO ver FROM public.credential_versions WHERE id=p_version;
  SELECT * INTO cls FROM public.classes WHERE id=ver.award_class_id;
  SELECT * INTO dep FROM public.deployments WHERE id=cls.deployment_id;
  IF ver.award_kind IS NULL OR dep.id IS NULL OR (p_expected_class IS NOT NULL AND ver.award_class_id IS DISTINCT FROM p_expected_class) THEN
    RAISE EXCEPTION 'award not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  actor_id:=becomuna_auth.require_operation_actor(p_session,p_digest,dep.operation_id,dep.id,cls.id,'approve_learning_credential');
  SELECT * INTO def FROM public.credential_definitions WHERE id=ver.definition_id FOR UPDATE;
  SELECT * INTO ver FROM public.credential_versions WHERE id=p_version FOR UPDATE;
  IF def.issuer_id IS DISTINCT FROM (SELECT operator_id FROM public.operations WHERE id=dep.operation_id)
     OR (actor_id=ver.award_author_id
       AND NOT becomuna_auth.actor_leads_operation_site(dep.operation_id)) THEN
    RAISE EXCEPTION 'independent award approval required' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_next IS NULL OR p_next NOT IN ('published','retired') THEN RAISE EXCEPTION 'invalid award transition' USING ERRCODE='check_violation'; END IF;
  IF ver.state=p_next THEN RETURN p_version; END IF;
  IF p_next='published' AND ver.state='draft' THEN
    -- At most one published version of a Class award at any time.
    IF EXISTS(SELECT 1 FROM public.credential_versions v WHERE v.definition_id=def.id AND v.state='published') THEN
      RAISE EXCEPTION 'retire previous award version before publication' USING ERRCODE='check_violation';
    END IF;
    UPDATE public.credential_versions SET state='published',award_approver_id=actor_id WHERE id=p_version;
  ELSIF p_next='retired' AND ver.state='published' THEN
    UPDATE public.credential_versions SET state='retired' WHERE id=p_version;
  ELSE
    RAISE EXCEPTION 'invalid award transition' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,'credential.'||p_next,'credential_version',p_version,now(),'{}',p_session);
  RETURN p_version;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.transition_deployment_award_version(
 p_session uuid,p_digest text,p_deployment uuid,p_version uuid,p_next text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; ver public.credential_versions%ROWTYPE; def public.credential_definitions%ROWTYPE; issuer uuid; v_operation uuid;
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,'approve_learning_credential');
 actor_id:=becomuna_auth.actor();
 SELECT o.operator_id,o.id INTO STRICT issuer,v_operation FROM public.deployments d JOIN public.operations o ON o.id=d.operation_id WHERE d.id=p_deployment;
 SELECT * INTO ver FROM public.credential_versions WHERE id=p_version AND award_deployment_id=p_deployment;
 IF ver.id IS NULL THEN RAISE EXCEPTION 'award unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO def FROM public.credential_definitions WHERE id=ver.definition_id FOR UPDATE;
 SELECT * INTO ver FROM public.credential_versions WHERE id=p_version FOR UPDATE;
 IF def.issuer_id<>issuer OR (actor_id=ver.award_author_id
   AND NOT becomuna_auth.actor_leads_operation_site(v_operation)) THEN
  RAISE EXCEPTION 'independent award approval required' USING ERRCODE='insufficient_privilege';
 END IF;
 IF p_next IS NULL OR p_next NOT IN ('published','retired') THEN RAISE EXCEPTION 'invalid award transition' USING ERRCODE='check_violation'; END IF;
 IF ver.state=p_next THEN RETURN p_version; END IF;
 IF p_next='published' AND ver.state='draft' THEN
  IF NOT EXISTS(SELECT 1 FROM public.credential_version_class_requirements WHERE credential_version_id=p_version)
  OR EXISTS(SELECT 1 FROM public.credential_version_class_requirements r JOIN public.classes c ON c.id=r.class_id
    WHERE r.credential_version_id=p_version AND (c.deployment_id<>p_deployment OR c.state='cancelled'))
  OR EXISTS(SELECT 1 FROM public.credential_versions v WHERE v.definition_id=def.id AND v.state='published') THEN
   RAISE EXCEPTION 'award requirements or prior publication unavailable' USING ERRCODE='check_violation';
  END IF;
  UPDATE public.credential_versions SET state='published',award_approver_id=actor_id WHERE id=p_version;
 ELSIF p_next='retired' AND ver.state='published' THEN
  UPDATE public.credential_versions SET state='retired' WHERE id=p_version;
 ELSE RAISE EXCEPTION 'invalid award transition' USING ERRCODE='check_violation'; END IF;
 INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),actor_id,'credential.'||p_next,'credential_version',p_version,now(),'{}',p_session);
 RETURN p_version;
END $$;

-- actor_covers already requires manage_organization over the assigned scope.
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
    'room_facilitator', 'site_leader', 'learner', 'guardian',
    'credential_author','credential_approver','credential_issuer','credential_revoker'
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
