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
REVOKE ALL ON FUNCTION becomuna_auth.guard_consent_lineage() FROM PUBLIC,becomuna_app,becomuna_api_runtime;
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

CREATE OR REPLACE FUNCTION becomuna_auth.revoke_enrollment_consent(p_session uuid, p_digest text, p_prior uuid, p_consent uuid)
 RETURNS TABLE(consent_id uuid, prior_consent_id uuid, subject_id uuid, decision text, is_current boolean)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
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
  IF prior.id IS NULL OR prior.purpose<>'class_enrollment' OR prior.decision <> 'granted' THEN
    RAISE EXCEPTION 'enrollment consent unavailable' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO scope FROM consent_scopes WHERE id = prior.consent_scope_id;
  IF scope.purpose IS DISTINCT FROM 'class_enrollment' THEN RAISE EXCEPTION 'enrollment consent unavailable' USING ERRCODE='check_violation'; END IF;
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
       OR existing.consent_scope_id IS DISTINCT FROM prior.consent_scope_id THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY
    SELECT existing.id, existing.supersedes_id, existing.subject_id, existing.decision, existing.is_current;
    RETURN;
  END IF;
  IF NOT prior.is_current THEN RAISE EXCEPTION 'enrollment consent unavailable' USING ERRCODE='check_violation'; END IF;
  UPDATE consents SET is_current = false WHERE id = p_prior AND is_current;
  INSERT INTO consents(
    id, subject_id, actor_id, purpose, policy_revision, decision, recorded_at,
    is_current, supersedes_id, expires_at, consent_scope_id
  ) VALUES (
    p_consent, prior.subject_id, actor_id, prior.purpose, prior.policy_revision, 'revoked',
    now(), true, prior.id, NULL, prior.consent_scope_id
  );
  RETURN QUERY SELECT p_consent, prior.id, prior.subject_id, 'revoked'::text, true;
END $command$;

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
