-- Unallocated candidate: explicit Class-completion awards on the canonical
-- credential ledger. Apply only after allocation/model review and isolated acceptance.
-- Existing generic credential versions remain untyped and are not treated as awards.
ALTER TABLE public.credential_versions
  ADD COLUMN IF NOT EXISTS award_kind text,
  ADD COLUMN IF NOT EXISTS award_class_id uuid REFERENCES public.classes(id),
  ADD COLUMN IF NOT EXISTS award_deployment_id uuid REFERENCES public.deployments(id),
  ADD COLUMN IF NOT EXISTS award_author_id uuid REFERENCES public.persons(id),
  ADD COLUMN IF NOT EXISTS award_approver_id uuid REFERENCES public.persons(id);
DO $constraints$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_constraint WHERE conrelid='public.credential_versions'::regclass AND conname='credential_versions_class_award_shape') THEN
  ALTER TABLE public.credential_versions ADD CONSTRAINT credential_versions_class_award_shape
  CHECK (
    (award_kind IS NULL AND award_class_id IS NULL AND award_deployment_id IS NULL AND award_author_id IS NULL AND award_approver_id IS NULL)
    OR (award_kind IS NOT NULL AND award_kind IN ('completion_certificate','digital_badge')
        AND num_nonnulls(award_class_id,award_deployment_id)=1 AND award_author_id IS NOT NULL
        AND ((award_class_id IS NOT NULL AND requires_completion AND minimum_verified_minutes IS NULL)
          OR (award_deployment_id IS NOT NULL AND ((requires_completion AND minimum_verified_minutes IS NULL)
            OR (NOT requires_completion AND minimum_verified_minutes IS NOT NULL AND minimum_verified_minutes>0))))
        AND ((state='draft' AND award_approver_id IS NULL)
          OR (state IN ('published','retired') AND award_approver_id IS NOT NULL
              AND award_approver_id<>award_author_id)))
  );
 END IF;
END
$constraints$;
ALTER TABLE public.credential_issuances ADD COLUMN award_enrollment_id uuid REFERENCES public.enrollments(id);
-- Required native Class pins are part of the immutable deployment credential version.
CREATE TABLE IF NOT EXISTS public.credential_version_class_requirements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  credential_version_id uuid NOT NULL REFERENCES public.credential_versions(id),
  class_id uuid NOT NULL REFERENCES public.classes(id),
  UNIQUE(credential_version_id,class_id)
);
ALTER TABLE public.credential_version_class_requirements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.credential_version_class_requirements FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.guard_credential_class_requirement()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF TG_OP<>'INSERT' THEN
    RAISE EXCEPTION 'credential requirements are immutable' USING ERRCODE='check_violation';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM public.credential_versions v JOIN public.classes c ON c.id=NEW.class_id
    WHERE v.id=NEW.credential_version_id AND v.award_deployment_id=c.deployment_id AND v.state='draft'
      AND NOT EXISTS(SELECT 1 FROM public.credential_issuances i WHERE i.credential_version_id=v.id)) THEN
    RAISE EXCEPTION 'credential requirement scope mismatch' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER credential_class_requirement_guard BEFORE INSERT OR UPDATE OR DELETE ON public.credential_version_class_requirements
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_credential_class_requirement();
REVOKE ALL ON FUNCTION becomuna_auth.guard_credential_class_requirement() FROM PUBLIC,becomuna_app;
-- No role receives these permissions implicitly. Provision only through the
-- canonical grant mechanism with separately approved issuer authority.
INSERT INTO public.permissions(id,code)
VALUES (gen_random_uuid(),'author_learning_credential'),
       (gen_random_uuid(),'approve_learning_credential'),
       (gen_random_uuid(),'issue_learning_credential'),
       (gen_random_uuid(),'revoke_learning_credential')
ON CONFLICT (code) DO NOTHING;

CREATE FUNCTION becomuna_auth.guard_class_award_version()
RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.award_kind IS NULL THEN RETURN OLD; END IF;
    RAISE EXCEPTION 'award version identity is immutable' USING ERRCODE='check_violation';
  END IF;
  IF OLD.award_kind IS NULL AND NEW.award_kind IS NULL THEN RETURN NEW; END IF;
  IF OLD.award_kind IS NULL THEN
    RAISE EXCEPTION 'award version identity is immutable' USING ERRCODE='check_violation';
  END IF;
  IF (to_jsonb(NEW)-'state'-'award_approver_id') IS DISTINCT FROM
     (to_jsonb(OLD)-'state'-'award_approver_id')
     OR NOT ((OLD.state='draft' AND NEW.state='published' AND NEW.award_approver_id IS NOT NULL)
          OR (OLD.state='published' AND NEW.state='retired' AND NEW.award_approver_id=OLD.award_approver_id)) THEN
    RAISE EXCEPTION 'invalid award version transition' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER class_award_version_guard BEFORE UPDATE OR DELETE ON public.credential_versions
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_class_award_version();

CREATE FUNCTION becomuna_auth.create_class_award_draft(
  p_session uuid,p_digest text,p_class uuid,p_definition uuid,p_version uuid,
  p_revision integer,p_title text,p_kind text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; dep public.deployments%ROWTYPE; cls public.classes%ROWTYPE;
  issuer uuid; def public.credential_definitions%ROWTYPE; ver public.credential_versions%ROWTYPE;
BEGIN
  SELECT * INTO cls FROM public.classes WHERE id=p_class;
  SELECT * INTO dep FROM public.deployments WHERE id=cls.deployment_id;
  IF dep.id IS NULL THEN RAISE EXCEPTION 'award not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  actor_id:=becomuna_auth.require_operation_actor(p_session,p_digest,dep.operation_id,dep.id,cls.id,'author_learning_credential');
  SELECT operator_id INTO issuer FROM public.operations WHERE id=dep.operation_id;
  IF p_definition IS NULL OR p_version IS NULL OR p_revision IS NULL OR p_revision<1
     OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 200
     OR p_kind IS NULL OR p_kind NOT IN ('completion_certificate','digital_badge') THEN
    RAISE EXCEPTION 'invalid award definition' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('class-award:'||p_definition::text,0));
  SELECT * INTO def FROM public.credential_definitions WHERE id=p_definition FOR UPDATE;
  IF def.id IS NULL THEN
    IF p_revision<>1 THEN RAISE EXCEPTION 'first award version must be revision one' USING ERRCODE='check_violation'; END IF;
    INSERT INTO public.credential_definitions(id,issuer_id,title) VALUES(p_definition,issuer,btrim(p_title));
  ELSIF def.issuer_id<>issuer OR def.title<>btrim(p_title)
    OR NOT EXISTS(SELECT 1 FROM public.credential_versions v
                  WHERE v.definition_id=def.id AND v.award_class_id=p_class AND v.award_kind=p_kind)
    OR EXISTS(SELECT 1 FROM public.credential_versions v
              WHERE v.definition_id=def.id AND
                (v.award_class_id IS DISTINCT FROM p_class OR v.award_kind IS DISTINCT FROM p_kind)) THEN
    RAISE EXCEPTION 'award definition not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO ver FROM public.credential_versions WHERE id=p_version;
  IF FOUND THEN
    IF ver.definition_id IS DISTINCT FROM p_definition OR ver.revision IS DISTINCT FROM p_revision
      OR ver.award_kind IS DISTINCT FROM p_kind OR ver.award_class_id IS DISTINCT FROM p_class
      OR ver.award_author_id IS DISTINCT FROM actor_id THEN
      RAISE EXCEPTION 'award draft replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN p_version;
  END IF;
  IF p_revision<>(SELECT coalesce(max(v.revision),0)+1 FROM public.credential_versions v WHERE v.definition_id=p_definition) THEN
    RAISE EXCEPTION 'award revision must advance' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO public.credential_versions(id,definition_id,revision,requires_completion,requirements,state,
    award_kind,award_class_id,award_author_id)
  VALUES(p_version,p_definition,p_revision,true,'{}','draft',p_kind,p_class,actor_id);
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,'credential.draft','credential_version',p_version,now(),'{}',p_session);
  RETURN p_version;
END $$;

CREATE FUNCTION becomuna_auth.transition_class_award_version(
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
     OR actor_id=ver.award_author_id THEN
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

CREATE FUNCTION becomuna_auth.issue_class_completion_award(
  p_session uuid,p_digest text,p_version uuid,p_outcome uuid,p_issuance uuid,p_prior uuid DEFAULT NULL,
  p_expected_class uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; ver public.credential_versions%ROWTYPE; def public.credential_definitions%ROWTYPE;
  outcome public.class_outcomes%ROWTYPE; ce public.class_enrollments%ROWTYPE;
  existing public.credential_issuances%ROWTYPE; prior public.credential_issuances%ROWTYPE;
  issued timestamptz;
BEGIN
  SELECT * INTO ver FROM public.credential_versions WHERE id=p_version;
  SELECT * INTO outcome FROM public.class_outcomes WHERE id=p_outcome;
  SELECT * INTO ce FROM public.class_enrollments WHERE id=outcome.class_enrollment_id;
  IF ver.award_kind IS NULL OR ce.id IS NULL OR ver.award_class_id IS DISTINCT FROM ce.class_id
     OR (p_expected_class IS NOT NULL AND ce.class_id IS DISTINCT FROM p_expected_class) THEN
    RAISE EXCEPTION 'award not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  actor_id:=becomuna_auth.require_operation_actor(p_session,p_digest,ce.operation_id,ce.deployment_id,ce.class_id,'issue_learning_credential');
  IF actor_id=ce.person_id OR NOT coalesce(becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'issue_learning_credential'),false) THEN
    RAISE EXCEPTION 'recipient-specific issuer authority required' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO def FROM public.credential_definitions WHERE id=ver.definition_id FOR UPDATE;
  SELECT * INTO ver FROM public.credential_versions WHERE id=p_version FOR SHARE;
  SELECT * INTO ce FROM public.class_enrollments WHERE id=ce.id FOR UPDATE;
  SELECT * INTO outcome FROM public.class_outcomes WHERE id=p_outcome FOR SHARE;
  IF def.issuer_id IS DISTINCT FROM (SELECT operator_id FROM public.operations WHERE id=ce.operation_id) THEN
    RAISE EXCEPTION 'issuer mismatch' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM public.credential_issuances WHERE id=p_issuance;
  IF FOUND THEN
    IF existing.credential_version_id IS DISTINCT FROM p_version OR existing.person_id IS DISTINCT FROM ce.person_id
      OR existing.issued_by IS DISTINCT FROM actor_id OR existing.supersedes_id IS DISTINCT FROM p_prior
      OR NOT EXISTS(SELECT 1 FROM public.credential_outcome_evidence e WHERE e.issuance_id=p_issuance AND e.outcome_id=p_outcome) THEN
      RAISE EXCEPTION 'award issuance replay conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN p_issuance;
  END IF;
  IF p_issuance IS NULL OR ver.state IS DISTINCT FROM 'published' OR outcome.kind IS DISTINCT FROM 'completion'
     OR NOT outcome.is_current OR outcome.completion_policy_version_id IS NULL OR ce.state<>'completed'
     OR outcome.decided_at>transaction_timestamp() THEN
    RAISE EXCEPTION 'current completed Class decision required' USING ERRCODE='check_violation';
  END IF;
  IF p_prior IS NOT NULL THEN
    SELECT * INTO prior FROM public.credential_issuances WHERE id=p_prior FOR UPDATE;
    IF prior.id IS NULL OR prior.person_id<>ce.person_id OR prior.issuer_id<>def.issuer_id
      OR NOT EXISTS(SELECT 1 FROM public.credential_versions v WHERE v.id=prior.credential_version_id AND v.definition_id=def.id)
      OR NOT EXISTS(SELECT 1 FROM public.credential_outcome_evidence e JOIN public.class_outcomes o ON o.id=e.outcome_id
                    WHERE e.issuance_id=prior.id AND o.class_enrollment_id=ce.id)
      OR EXISTS(SELECT 1 FROM public.credential_issuances n WHERE n.supersedes_id=prior.id) THEN
      RAISE EXCEPTION 'award predecessor mismatch' USING ERRCODE='check_violation';
    END IF;
  END IF;
  -- The definition lock serializes initial issuance and replacement, including
  -- across version revisions. A different idempotency key must not fork a head.
  IF EXISTS(
    SELECT 1 FROM public.credential_issuances i
    JOIN public.credential_versions v ON v.id=i.credential_version_id
    JOIN public.credential_outcome_evidence e ON e.issuance_id=i.id
    JOIN public.class_outcomes o ON o.id=e.outcome_id
    WHERE v.definition_id=def.id AND i.person_id=ce.person_id AND o.class_enrollment_id=ce.id
      AND NOT EXISTS(SELECT 1 FROM public.credential_issuances n WHERE n.supersedes_id=i.id)
      AND i.id IS DISTINCT FROM p_prior
  ) THEN RAISE EXCEPTION 'award head exists; explicit replacement required' USING ERRCODE='unique_violation'; END IF;
  issued:=transaction_timestamp();
  INSERT INTO public.credential_issuances(id,credential_version_id,person_id,issued_by,issued_at,snapshot,
    issuer_id,verification_code,supersedes_id)
  VALUES(p_issuance,p_version,ce.person_id,actor_id,issued,
    jsonb_build_object('kind',ver.award_kind,'title',def.title,'classId',ce.class_id,'outcomeId',p_outcome,
      'issuerName',(SELECT name FROM public.organizations WHERE id=def.issuer_id),
      'classTitle',(SELECT title FROM public.classes WHERE id=ce.class_id),
      'recipientName',(SELECT concat_ws(' ',given_name,family_name) FROM public.persons WHERE id=ce.person_id)),
    def.issuer_id,gen_random_uuid()::text,p_prior);
  INSERT INTO public.credential_outcome_evidence(id,issuance_id,outcome_id)
  VALUES(gen_random_uuid(),p_issuance,p_outcome);
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,'credential.issue','credential_issuance',p_issuance,issued,'{}',p_session);
  RETURN p_issuance;
END $$;

CREATE FUNCTION becomuna_auth.revoke_class_completion_award(
  p_session uuid,p_digest text,p_issuance uuid,p_reason text,p_expected_class uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; award public.credential_issuances%ROWTYPE; ver public.credential_versions%ROWTYPE;
  cls public.classes%ROWTYPE; dep public.deployments%ROWTYPE; def public.credential_definitions%ROWTYPE;
BEGIN
  SELECT * INTO award FROM public.credential_issuances WHERE id=p_issuance;
  SELECT * INTO ver FROM public.credential_versions WHERE id=award.credential_version_id;
  SELECT * INTO cls FROM public.classes WHERE id=ver.award_class_id;
  SELECT * INTO dep FROM public.deployments WHERE id=cls.deployment_id;
  IF award.id IS NULL OR ver.award_kind IS NULL OR dep.id IS NULL
     OR (p_expected_class IS NOT NULL AND ver.award_class_id IS DISTINCT FROM p_expected_class) THEN
    RAISE EXCEPTION 'award not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  actor_id:=becomuna_auth.require_operation_actor(p_session,p_digest,dep.operation_id,dep.id,cls.id,'revoke_learning_credential');
  IF actor_id=award.person_id OR NOT coalesce(becomuna_auth.effective_grant(award.person_id,dep.operation_id,dep.id,cls.id,'revoke_learning_credential'),false) THEN
    RAISE EXCEPTION 'recipient-specific issuer authority required' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO def FROM public.credential_definitions WHERE id=ver.definition_id FOR UPDATE;
  SELECT * INTO award FROM public.credential_issuances WHERE id=p_issuance FOR UPDATE;
  IF award.issuer_id<>def.issuer_id OR def.issuer_id IS DISTINCT FROM (SELECT operator_id FROM public.operations WHERE id=dep.operation_id) THEN
    RAISE EXCEPTION 'issuer mismatch' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_reason IS NULL OR char_length(btrim(p_reason)) NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'revocation reason required' USING ERRCODE='check_violation';
  END IF;
  IF award.revoked_at IS NOT NULL THEN
    IF award.revoked_by=actor_id AND award.revocation_reason=btrim(p_reason) THEN RETURN p_issuance; END IF;
    RAISE EXCEPTION 'award already revoked' USING ERRCODE='unique_violation';
  END IF;
  UPDATE public.credential_issuances SET revoked_at=clock_timestamp(),revoked_by=actor_id,revocation_reason=btrim(p_reason)
  WHERE id=p_issuance;
  INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
  VALUES(gen_random_uuid(),actor_id,'credential.revoke','credential_issuance',p_issuance,now(),'{}',p_session);
  RETURN p_issuance;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.guard_class_award_version(),
  becomuna_auth.create_class_award_draft(uuid,text,uuid,uuid,uuid,integer,text,text),
  becomuna_auth.transition_class_award_version(uuid,text,uuid,text,uuid),
  becomuna_auth.issue_class_completion_award(uuid,text,uuid,uuid,uuid,uuid,uuid),
  becomuna_auth.revoke_class_completion_award(uuid,text,uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.create_class_award_draft(uuid,text,uuid,uuid,uuid,integer,text,text),
  becomuna_auth.transition_class_award_version(uuid,text,uuid,text,uuid),
  becomuna_auth.issue_class_completion_award(uuid,text,uuid,uuid,uuid,uuid,uuid),
  becomuna_auth.revoke_class_completion_award(uuid,text,uuid,text,uuid) TO becomuna_app;

-- Preserve issued snapshots and evidence lineage independently of application code.
CREATE FUNCTION becomuna_auth.guard_class_award_issuance()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.credential_versions v
                 WHERE v.id=OLD.credential_version_id AND v.award_kind IS NOT NULL) THEN
    IF TG_OP='DELETE' THEN RETURN OLD; END IF;
    IF EXISTS (SELECT 1 FROM public.credential_versions v
               WHERE v.id=NEW.credential_version_id AND v.award_kind IS NOT NULL) THEN
      RAISE EXCEPTION 'cannot convert an existing generic credential into an award' USING ERRCODE='check_violation';
    END IF;
    RETURN NEW;
  END IF;
  IF TG_OP='DELETE' THEN
    RAISE EXCEPTION 'issued award is immutable' USING ERRCODE='check_violation';
  END IF;
  IF OLD.revoked_at IS NOT NULL OR NEW.revoked_at IS NULL
     OR NEW.revoked_by IS NULL OR NEW.revocation_reason IS NULL
     OR (to_jsonb(NEW)-'revoked_at'-'revoked_by'-'revocation_reason')
       IS DISTINCT FROM (to_jsonb(OLD)-'revoked_at'-'revoked_by'-'revocation_reason') THEN
    RAISE EXCEPTION 'only first revocation may change an issued award' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER class_award_issuance_guard BEFORE UPDATE OR DELETE ON public.credential_issuances
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_class_award_issuance();
CREATE FUNCTION becomuna_auth.guard_class_award_pin()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.credential_issuances i
    JOIN public.credential_versions v ON v.id=i.credential_version_id
    WHERE i.id=OLD.issuance_id AND v.award_kind IS NOT NULL) THEN
    RAISE EXCEPTION 'issued award evidence is immutable' USING ERRCODE='check_violation';
  END IF;
  IF TG_OP='DELETE' THEN RETURN OLD; END IF;
  IF EXISTS (SELECT 1 FROM public.credential_issuances i
    JOIN public.credential_versions v ON v.id=i.credential_version_id
    WHERE i.id=NEW.issuance_id AND v.award_kind IS NOT NULL) THEN
    RAISE EXCEPTION 'cannot move evidence into an issued award' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER class_award_outcome_pin_guard BEFORE UPDATE OR DELETE ON public.credential_outcome_evidence
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_class_award_pin();
CREATE TRIGGER class_award_time_pin_guard BEFORE UPDATE OR DELETE ON public.credential_time_pins
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_class_award_pin();
REVOKE ALL ON FUNCTION becomuna_auth.guard_class_award_issuance(),becomuna_auth.guard_class_award_pin()
FROM PUBLIC,becomuna_app;

-- Explicit workspace preflight for the canonical HTTP commands. The commands
-- themselves independently check authorization and bind the path Class.
CREATE FUNCTION becomuna_auth.class_award_command_scope(
  p_session uuid,p_digest text,p_class uuid,p_permission text
) RETURNS TABLE(organization_id uuid,operation_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE dep public.deployments%ROWTYPE;
BEGIN
  IF p_permission IS NULL OR p_permission NOT IN ('author_learning_credential','approve_learning_credential',
    'issue_learning_credential','revoke_learning_credential') THEN
    RAISE EXCEPTION 'award scope unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT d.* INTO dep FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id WHERE c.id=p_class;
  IF dep.id IS NULL THEN RAISE EXCEPTION 'award scope unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,dep.operation_id,dep.id,p_class,p_permission);
  RETURN QUERY SELECT o.operator_id,o.id FROM public.operations o WHERE o.id=dep.operation_id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.class_award_command_scope(uuid,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_award_command_scope(uuid,text,uuid,text) TO becomuna_app;

-- Staff lists use the same explicit permission as the action they enable.
CREATE FUNCTION becomuna_auth.class_award_versions(
  p_session uuid,p_digest text,p_class uuid,p_permission text,p_limit integer,p_after uuid
) RETURNS TABLE(version_id uuid,definition_id uuid,title text,kind text,revision integer,state text,author_id uuid,approver_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.class_award_command_scope(p_session,p_digest,p_class,p_permission);
  RETURN QUERY SELECT v.id,d.id,d.title,v.award_kind,v.revision,v.state,v.award_author_id,v.award_approver_id
  FROM public.credential_versions v JOIN public.credential_definitions d ON d.id=v.definition_id
  WHERE v.award_class_id=p_class AND v.award_kind IS NOT NULL
    AND (p_after IS NULL OR v.id>p_after)
  ORDER BY v.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;
CREATE FUNCTION becomuna_auth.class_award_eligible_outcomes(
  p_session uuid,p_digest text,p_class uuid,p_limit integer,p_after uuid
) RETURNS TABLE(outcome_id uuid,learner_id uuid,learner_name text,completed_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.class_award_command_scope(p_session,p_digest,p_class,'issue_learning_credential');
  RETURN QUERY SELECT o.id,ce.person_id,concat_ws(' ',p.given_name,p.family_name),o.decided_at
  FROM public.class_outcomes o JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
  JOIN public.persons p ON p.id=ce.person_id
  WHERE ce.class_id=p_class AND ce.state='completed' AND o.kind='completion'
    AND o.is_current AND o.completion_policy_version_id IS NOT NULL
    AND o.decided_at<=transaction_timestamp() AND ce.person_id<>becomuna_auth.actor()
    AND becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'issue_learning_credential')
    AND (p_after IS NULL OR o.id>p_after)
  ORDER BY o.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;
CREATE FUNCTION becomuna_auth.class_award_issuances(
  p_session uuid,p_digest text,p_class uuid,p_permission text,p_limit integer,p_after uuid
) RETURNS TABLE(issuance_id uuid,version_id uuid,learner_id uuid,learner_name text,title text,kind text,
  issued_at timestamptz,revoked_at timestamptz,supersedes_id uuid,replaced boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF p_permission IS NULL OR p_permission NOT IN ('issue_learning_credential','revoke_learning_credential') THEN
    RAISE EXCEPTION 'award list unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.class_award_command_scope(p_session,p_digest,p_class,p_permission);
  RETURN QUERY SELECT i.id,v.id,i.person_id,i.snapshot->>'recipientName',i.snapshot->>'title',
    v.award_kind,i.issued_at,i.revoked_at,i.supersedes_id,
    EXISTS(SELECT 1 FROM public.credential_issuances n WHERE n.supersedes_id=i.id)
  FROM public.credential_issuances i JOIN public.credential_versions v ON v.id=i.credential_version_id
  JOIN public.classes c ON c.id=v.award_class_id JOIN public.deployments d ON d.id=c.deployment_id
  WHERE v.award_class_id=p_class AND v.award_kind IS NOT NULL
    AND becomuna_auth.effective_grant(i.person_id,d.operation_id,d.id,c.id,p_permission)
    AND (p_after IS NULL OR i.id>p_after)
  ORDER BY i.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.class_award_versions(uuid,text,uuid,text,integer,uuid),
  becomuna_auth.class_award_eligible_outcomes(uuid,text,uuid,integer,uuid),
  becomuna_auth.class_award_issuances(uuid,text,uuid,text,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_award_versions(uuid,text,uuid,text,integer,uuid),
  becomuna_auth.class_award_eligible_outcomes(uuid,text,uuid,integer,uuid),
  becomuna_auth.class_award_issuances(uuid,text,uuid,text,integer,uuid) TO becomuna_app;
