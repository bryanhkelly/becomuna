-- Deployment awards use the same definitions, versions, issuances and evidence
-- pins as Class awards. A published definition fixes its required native Classes.
-- Program completion requires current completion of every pinned Class within
-- one program enrollment; activity awards require independent verified time
-- within that enrollment, never mere attendance or estimated study telemetry.
CREATE FUNCTION becomuna_auth.deployment_award_command_scope(
 p_session uuid,p_digest text,p_deployment uuid,p_permission text
) RETURNS TABLE(organization_id uuid,operation_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE dep public.deployments%ROWTYPE;
BEGIN
 IF p_permission IS NULL OR p_permission NOT IN ('author_learning_credential','approve_learning_credential',
 'issue_learning_credential','revoke_learning_credential') THEN
   RAISE EXCEPTION 'award scope unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO dep FROM public.deployments WHERE id=p_deployment;
 IF dep.id IS NULL THEN RAISE EXCEPTION 'award scope unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,dep.operation_id,dep.id,NULL,p_permission);
 RETURN QUERY SELECT o.operator_id,o.id FROM public.operations o WHERE o.id=dep.operation_id;
END $$;

CREATE FUNCTION becomuna_auth.create_deployment_award_draft(
 p_session uuid,p_digest text,p_deployment uuid,p_definition uuid,p_version uuid,p_revision integer,
 p_title text,p_kind text,p_classes uuid[],p_minimum_minutes numeric
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; issuer uuid; def public.credential_definitions%ROWTYPE;
 ver public.credential_versions%ROWTYPE; actual uuid[]; requested uuid[];
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,'author_learning_credential');
 actor_id:=becomuna_auth.actor();
 SELECT o.operator_id INTO STRICT issuer FROM public.deployments d JOIN public.operations o ON o.id=d.operation_id WHERE d.id=p_deployment;
 IF p_definition IS NULL OR p_version IS NULL OR p_revision IS NULL OR p_revision<1
 OR p_title IS NULL OR char_length(btrim(p_title)) NOT BETWEEN 1 AND 200
 OR p_kind IS NULL OR p_kind NOT IN ('completion_certificate','digital_badge')
 OR p_classes IS NULL OR cardinality(p_classes) NOT BETWEEN 1 AND 200
 OR array_position(p_classes,NULL::uuid) IS NOT NULL
 OR (p_minimum_minutes IS NOT NULL AND (p_minimum_minutes<=0 OR p_minimum_minutes>1000000
   OR p_minimum_minutes<>round(p_minimum_minutes,6))) THEN
  RAISE EXCEPTION 'invalid deployment award definition' USING ERRCODE='check_violation';
 END IF;
 SELECT array_agg(DISTINCT x ORDER BY x) INTO requested FROM unnest(p_classes) AS t(x);
 IF cardinality(requested)<>cardinality(p_classes) OR EXISTS (
  SELECT 1 FROM unnest(requested) x WHERE NOT EXISTS(
   SELECT 1 FROM public.classes c WHERE c.id=x AND c.deployment_id=p_deployment AND c.state<>'cancelled')
 ) THEN RAISE EXCEPTION 'award Class requirements invalid' USING ERRCODE='check_violation'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('class-award:'||p_definition::text,0));
 SELECT * INTO def FROM public.credential_definitions WHERE id=p_definition FOR UPDATE;
 IF def.id IS NULL THEN
  IF p_revision<>1 THEN RAISE EXCEPTION 'first award version must be revision one' USING ERRCODE='check_violation'; END IF;
  INSERT INTO public.credential_definitions(id,issuer_id,title) VALUES(p_definition,issuer,btrim(p_title));
 ELSIF def.issuer_id<>issuer OR def.title<>btrim(p_title)
 OR NOT EXISTS(SELECT 1 FROM public.credential_versions v WHERE v.definition_id=def.id AND v.award_deployment_id=p_deployment AND v.award_kind=p_kind)
 OR EXISTS(SELECT 1 FROM public.credential_versions v WHERE v.definition_id=def.id AND
  (v.award_deployment_id IS DISTINCT FROM p_deployment OR v.award_kind IS DISTINCT FROM p_kind)) THEN
  RAISE EXCEPTION 'award definition unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO ver FROM public.credential_versions WHERE id=p_version;
 IF FOUND THEN
  SELECT array_agg(r.class_id ORDER BY r.class_id) INTO actual
  FROM public.credential_version_class_requirements r WHERE r.credential_version_id=p_version;
  IF ver.definition_id IS DISTINCT FROM p_definition OR ver.revision IS DISTINCT FROM p_revision
  OR ver.award_deployment_id IS DISTINCT FROM p_deployment OR ver.award_kind IS DISTINCT FROM p_kind
  OR ver.award_author_id IS DISTINCT FROM actor_id OR ver.minimum_verified_minutes IS DISTINCT FROM p_minimum_minutes
  OR actual IS DISTINCT FROM requested THEN RAISE EXCEPTION 'award draft replay conflict' USING ERRCODE='unique_violation'; END IF;
  RETURN p_version;
 END IF;
 IF p_revision<>(SELECT coalesce(max(v.revision),0)+1 FROM public.credential_versions v WHERE v.definition_id=p_definition) THEN
  RAISE EXCEPTION 'award revision must advance' USING ERRCODE='check_violation';
 END IF;
 INSERT INTO public.credential_versions(id,definition_id,revision,requires_completion,requirements,state,
 award_kind,award_deployment_id,award_author_id,minimum_verified_minutes)
 VALUES(p_version,p_definition,p_revision,p_minimum_minutes IS NULL,'{}','draft',
 p_kind,p_deployment,actor_id,p_minimum_minutes);
 INSERT INTO public.credential_version_class_requirements(credential_version_id,class_id)
 SELECT p_version,x FROM unnest(requested) AS t(x);
 INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),actor_id,'credential.draft','credential_version',p_version,now(),'{}',p_session);
 RETURN p_version;
END $$;

CREATE FUNCTION becomuna_auth.transition_deployment_award_version(
 p_session uuid,p_digest text,p_deployment uuid,p_version uuid,p_next text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; ver public.credential_versions%ROWTYPE; def public.credential_definitions%ROWTYPE; issuer uuid;
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,'approve_learning_credential');
 actor_id:=becomuna_auth.actor();
 SELECT o.operator_id INTO STRICT issuer FROM public.deployments d JOIN public.operations o ON o.id=d.operation_id WHERE d.id=p_deployment;
 SELECT * INTO ver FROM public.credential_versions WHERE id=p_version AND award_deployment_id=p_deployment;
 IF ver.id IS NULL THEN RAISE EXCEPTION 'award unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO def FROM public.credential_definitions WHERE id=ver.definition_id FOR UPDATE;
 SELECT * INTO ver FROM public.credential_versions WHERE id=p_version FOR UPDATE;
 IF def.issuer_id<>issuer OR actor_id=ver.award_author_id THEN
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

-- All required Classes must have recipient-specific authority. A role alone
-- cannot disclose/award learning evidence from an arbitrary learner.
CREATE FUNCTION becomuna_auth.deployment_award_recipient_allowed(p_version uuid,p_enrollment uuid,p_permission text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
 SELECT coalesce(EXISTS (
  SELECT 1 FROM public.credential_versions v JOIN public.enrollments e ON e.id=p_enrollment AND e.deployment_id=v.award_deployment_id
  JOIN public.deployments d ON d.id=e.deployment_id
  WHERE v.id=p_version AND v.award_deployment_id IS NOT NULL AND e.person_id<>becomuna_auth.actor()
  AND EXISTS(SELECT 1 FROM public.credential_version_class_requirements r WHERE r.credential_version_id=v.id)
  AND NOT EXISTS(SELECT 1 FROM public.credential_version_class_requirements r
    WHERE r.credential_version_id=v.id AND NOT becomuna_auth.effective_grant(e.person_id,d.operation_id,d.id,r.class_id,p_permission))
 ),false)
$$;

CREATE FUNCTION becomuna_auth.issue_deployment_award(
 p_session uuid,p_digest text,p_deployment uuid,p_version uuid,p_enrollment uuid,p_issuance uuid,p_prior uuid DEFAULT NULL
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; dep public.deployments%ROWTYPE; ver public.credential_versions%ROWTYPE;
 def public.credential_definitions%ROWTYPE; enr public.enrollments%ROWTYPE;
 prior public.credential_issuances%ROWTYPE; existing public.credential_issuances%ROWTYPE;
 required_count integer; outcomes uuid[]; times uuid[]; minutes numeric;
 issued timestamptz:=transaction_timestamp();
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,'issue_learning_credential');
 actor_id:=becomuna_auth.actor();
 SELECT * INTO dep FROM public.deployments WHERE id=p_deployment;
 SELECT * INTO ver FROM public.credential_versions WHERE id=p_version AND award_deployment_id=p_deployment;
 IF ver.id IS NULL THEN RAISE EXCEPTION 'award unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO def FROM public.credential_definitions WHERE id=ver.definition_id FOR UPDATE;
 SELECT * INTO ver FROM public.credential_versions WHERE id=p_version FOR SHARE;
 SELECT * INTO enr FROM public.enrollments WHERE id=p_enrollment AND deployment_id=p_deployment FOR UPDATE;
 IF enr.id IS NULL OR def.issuer_id IS DISTINCT FROM (SELECT operator_id FROM public.operations WHERE id=dep.operation_id)
 OR NOT becomuna_auth.deployment_award_recipient_allowed(p_version,p_enrollment,'issue_learning_credential') THEN
  RAISE EXCEPTION 'award recipient unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO existing FROM public.credential_issuances WHERE id=p_issuance;
 IF FOUND THEN
  IF existing.credential_version_id IS DISTINCT FROM p_version OR existing.award_enrollment_id IS DISTINCT FROM p_enrollment
  OR existing.issued_by IS DISTINCT FROM actor_id OR existing.supersedes_id IS DISTINCT FROM p_prior THEN
   RAISE EXCEPTION 'award issuance replay conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN p_issuance;
 END IF;
 IF p_issuance IS NULL OR ver.state<>'published' OR enr.state NOT IN ('active','completed') THEN
  RAISE EXCEPTION 'award source unavailable' USING ERRCODE='check_violation';
 END IF;
 -- Lock the relevant evidence heads before reading or pinning them. A later
 -- source correction invalidates the award rather than mutating the snapshot.
 PERFORM ce.id FROM public.class_enrollments ce JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
 WHERE ce.enrollment_id=enr.id AND r.credential_version_id=ver.id ORDER BY ce.id FOR UPDATE OF ce;
 SELECT count(*) INTO required_count FROM public.credential_version_class_requirements r WHERE r.credential_version_id=ver.id;
 IF ver.requires_completion THEN
  PERFORM o.id FROM public.class_outcomes o JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
   JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
   WHERE r.credential_version_id=ver.id AND ce.enrollment_id=enr.id AND o.kind='completion' AND o.is_current
   ORDER BY o.id FOR SHARE OF o;
  -- Select exactly one completed placement per required native Class.
  SELECT array_agg(selected.id ORDER BY selected.id) INTO outcomes FROM (
   SELECT DISTINCT ON (ce.class_id) o.id FROM public.class_outcomes o
   JOIN public.class_enrollments ce ON ce.id=o.class_enrollment_id
   JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
   WHERE r.credential_version_id=ver.id AND ce.enrollment_id=enr.id AND ce.person_id=enr.person_id
    AND ce.state='completed' AND o.kind='completion' AND o.is_current
    AND o.completion_policy_version_id IS NOT NULL AND o.decided_at<=issued
   ORDER BY ce.class_id,o.decided_at DESC,o.id
  ) selected;
  IF coalesce(cardinality(outcomes),0)<>required_count OR required_count=0 THEN
   RAISE EXCEPTION 'all required Class completion decisions must be current' USING ERRCODE='check_violation';
  END IF;
 ELSE
  PERFORM vt.id FROM public.verified_learning_time vt JOIN public.class_enrollments ce ON ce.id=vt.class_enrollment_id
    JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
    WHERE r.credential_version_id=ver.id AND vt.enrollment_id=enr.id AND vt.is_current
    ORDER BY vt.id FOR SHARE OF vt;
  SELECT array_agg(vt.id ORDER BY vt.id),coalesce(sum(vt.minutes),0) INTO times,minutes
  FROM public.verified_learning_time vt JOIN public.class_enrollments ce ON ce.id=vt.class_enrollment_id
  JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id
  WHERE r.credential_version_id=ver.id AND vt.enrollment_id=enr.id AND ce.enrollment_id=enr.id
    AND ce.person_id=enr.person_id AND vt.is_current AND vt.decision='verified'
    AND vt.verified_at<=issued AND vt.verified_by NOT IN (actor_id,enr.person_id);
  IF coalesce(cardinality(times),0)=0 OR minutes<ver.minimum_verified_minutes THEN
   RAISE EXCEPTION 'independently verified activity time requirement unmet' USING ERRCODE='check_violation';
  END IF;
 END IF;
 IF p_prior IS NOT NULL THEN
  SELECT * INTO prior FROM public.credential_issuances WHERE id=p_prior FOR UPDATE;
  IF prior.id IS NULL OR prior.person_id<>enr.person_id OR prior.issuer_id<>def.issuer_id
   OR prior.award_enrollment_id IS DISTINCT FROM enr.id
   OR NOT EXISTS(SELECT 1 FROM public.credential_versions v WHERE v.id=prior.credential_version_id AND v.definition_id=def.id)
   OR EXISTS(SELECT 1 FROM public.credential_issuances n WHERE n.supersedes_id=prior.id) THEN
    RAISE EXCEPTION 'award predecessor mismatch' USING ERRCODE='check_violation';
  END IF;
 END IF;
 IF EXISTS(SELECT 1 FROM public.credential_issuances i JOIN public.credential_versions v ON v.id=i.credential_version_id
  WHERE v.definition_id=def.id AND i.award_enrollment_id=enr.id
   AND i.id IS DISTINCT FROM p_prior AND NOT EXISTS(SELECT 1 FROM public.credential_issuances n WHERE n.supersedes_id=i.id)) THEN
   RAISE EXCEPTION 'award head exists; explicit replacement required' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO public.credential_issuances(id,credential_version_id,person_id,issued_by,issued_at,snapshot,
 issuer_id,verification_code,supersedes_id,award_enrollment_id)
 VALUES(p_issuance,ver.id,enr.person_id,actor_id,issued,
 jsonb_build_object('kind',ver.award_kind,'title',def.title,'deploymentId',dep.id,
  'source',CASE WHEN ver.requires_completion THEN 'program_completion' ELSE 'verified_activity_time' END,
  'issuerName',(SELECT name FROM public.organizations WHERE id=def.issuer_id),'classTitle',dep.name,
  'recipientName',(SELECT concat_ws(' ',given_name,family_name) FROM public.persons WHERE id=enr.person_id),
  'verifiedMinutes',minutes),
 def.issuer_id,gen_random_uuid()::text,p_prior,enr.id);
 INSERT INTO public.credential_outcome_evidence(id,issuance_id,outcome_id)
 SELECT gen_random_uuid(),p_issuance,x FROM unnest(outcomes) AS t(x);
 INSERT INTO public.credential_time_pins(id,issuance_id,verified_time_id)
 SELECT gen_random_uuid(),p_issuance,x FROM unnest(times) AS t(x);
 INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
 VALUES(gen_random_uuid(),actor_id,'credential.issue','credential_issuance',p_issuance,issued,'{}',p_session);
 RETURN p_issuance;
END $$;

CREATE FUNCTION becomuna_auth.revoke_deployment_award(
 p_session uuid,p_digest text,p_deployment uuid,p_issuance uuid,p_reason text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE actor_id uuid; award public.credential_issuances%ROWTYPE; ver public.credential_versions%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,'revoke_learning_credential');
 actor_id:=becomuna_auth.actor();
 SELECT * INTO award FROM public.credential_issuances WHERE id=p_issuance;
 SELECT * INTO ver FROM public.credential_versions WHERE id=award.credential_version_id AND award_deployment_id=p_deployment;
 IF ver.id IS NULL OR NOT becomuna_auth.deployment_award_recipient_allowed(ver.id,award.award_enrollment_id,'revoke_learning_credential') THEN
  RAISE EXCEPTION 'award unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 PERFORM 1 FROM public.credential_definitions WHERE id=ver.definition_id FOR UPDATE;
 SELECT * INTO award FROM public.credential_issuances WHERE id=p_issuance FOR UPDATE;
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
REVOKE ALL ON FUNCTION becomuna_auth.deployment_award_recipient_allowed(uuid,uuid,text),
 becomuna_auth.deployment_award_command_scope(uuid,text,uuid,text),
 becomuna_auth.create_deployment_award_draft(uuid,text,uuid,uuid,uuid,integer,text,text,uuid[],numeric),
 becomuna_auth.transition_deployment_award_version(uuid,text,uuid,uuid,text),
 becomuna_auth.issue_deployment_award(uuid,text,uuid,uuid,uuid,uuid,uuid),
 becomuna_auth.revoke_deployment_award(uuid,text,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.deployment_award_command_scope(uuid,text,uuid,text),
 becomuna_auth.create_deployment_award_draft(uuid,text,uuid,uuid,uuid,integer,text,text,uuid[],numeric),
 becomuna_auth.transition_deployment_award_version(uuid,text,uuid,uuid,text),
 becomuna_auth.issue_deployment_award(uuid,text,uuid,uuid,uuid,uuid,uuid),
 becomuna_auth.revoke_deployment_award(uuid,text,uuid,uuid,text) TO becomuna_app;

CREATE FUNCTION becomuna_auth.deployment_award_versions(
 p_session uuid,p_digest text,p_deployment uuid,p_permission text,p_limit integer,p_after uuid
) RETURNS TABLE(version_id uuid,definition_id uuid,title text,kind text,revision integer,state text,author_id uuid,
 approver_id uuid,required_class_ids uuid[],minimum_minutes text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,p_permission);
 RETURN QUERY SELECT v.id,d.id,d.title,v.award_kind,v.revision,v.state,v.award_author_id,v.award_approver_id,
  ARRAY(SELECT r.class_id FROM public.credential_version_class_requirements r WHERE r.credential_version_id=v.id ORDER BY r.class_id),
  v.minimum_verified_minutes::text
 FROM public.credential_versions v JOIN public.credential_definitions d ON d.id=v.definition_id
 WHERE v.award_deployment_id=p_deployment AND v.award_kind IS NOT NULL AND (p_after IS NULL OR v.id>p_after)
 ORDER BY v.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;

CREATE FUNCTION becomuna_auth.deployment_award_classes(
 p_session uuid,p_digest text,p_deployment uuid,p_permission text,p_limit integer,p_after uuid
) RETURNS TABLE(class_id uuid,title text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,p_permission);
 RETURN QUERY SELECT c.id,c.title FROM public.classes c WHERE c.deployment_id=p_deployment
  AND c.state<>'cancelled' AND (p_after IS NULL OR c.id>p_after)
 ORDER BY c.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;

CREATE FUNCTION becomuna_auth.deployment_award_eligible_enrollments(
 p_session uuid,p_digest text,p_deployment uuid,p_version uuid,p_limit integer,p_after uuid
) RETURNS TABLE(enrollment_id uuid,learner_id uuid,learner_name text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE ver public.credential_versions%ROWTYPE; actor_id uuid;
BEGIN
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,'issue_learning_credential');
 actor_id:=becomuna_auth.actor();
 SELECT * INTO ver FROM public.credential_versions WHERE id=p_version AND award_deployment_id=p_deployment AND state='published';
 IF ver.id IS NULL THEN RAISE EXCEPTION 'award unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN QUERY SELECT e.id,e.person_id,concat_ws(' ',p.given_name,p.family_name)
 FROM public.enrollments e JOIN public.persons p ON p.id=e.person_id
 WHERE e.deployment_id=p_deployment AND e.state IN ('active','completed')
 AND becomuna_auth.deployment_award_recipient_allowed(p_version,e.id,'issue_learning_credential')
 AND (CASE WHEN ver.requires_completion THEN NOT EXISTS(
  SELECT 1 FROM public.credential_version_class_requirements r WHERE r.credential_version_id=ver.id
  AND NOT EXISTS(SELECT 1 FROM public.class_enrollments ce JOIN public.class_outcomes o ON o.class_enrollment_id=ce.id
    WHERE ce.enrollment_id=e.id AND ce.class_id=r.class_id AND ce.state='completed' AND o.kind='completion'
    AND o.is_current AND o.completion_policy_version_id IS NOT NULL AND o.decided_at<=transaction_timestamp()))
 ELSE (
  SELECT coalesce(sum(vt.minutes),0) FROM public.verified_learning_time vt
  JOIN public.class_enrollments ce ON ce.id=vt.class_enrollment_id
  JOIN public.credential_version_class_requirements r ON r.class_id=ce.class_id AND r.credential_version_id=ver.id
  WHERE vt.enrollment_id=e.id AND ce.enrollment_id=e.id AND vt.is_current AND vt.decision='verified'
    AND vt.verified_at<=transaction_timestamp() AND vt.verified_by NOT IN (actor_id,e.person_id)
 )>=ver.minimum_verified_minutes END)
 AND (p_after IS NULL OR e.id>p_after)
 ORDER BY e.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;

CREATE FUNCTION becomuna_auth.deployment_award_issuances(
 p_session uuid,p_digest text,p_deployment uuid,p_permission text,p_limit integer,p_after uuid
) RETURNS TABLE(issuance_id uuid,version_id uuid,learner_id uuid,learner_name text,title text,kind text,
 issued_at timestamptz,revoked_at timestamptz,supersedes_id uuid,replaced boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF p_permission IS NULL OR p_permission NOT IN ('issue_learning_credential','revoke_learning_credential') THEN
  RAISE EXCEPTION 'award list unavailable' USING ERRCODE='insufficient_privilege';
 END IF;
 PERFORM becomuna_auth.deployment_award_command_scope(p_session,p_digest,p_deployment,p_permission);
 RETURN QUERY SELECT i.id,v.id,i.person_id,i.snapshot->>'recipientName',i.snapshot->>'title',
 v.award_kind,i.issued_at,i.revoked_at,i.supersedes_id,
 EXISTS(SELECT 1 FROM public.credential_issuances n WHERE n.supersedes_id=i.id)
 FROM public.credential_issuances i JOIN public.credential_versions v ON v.id=i.credential_version_id
 WHERE v.award_deployment_id=p_deployment AND v.award_kind IS NOT NULL
 AND becomuna_auth.deployment_award_recipient_allowed(v.id,i.award_enrollment_id,p_permission)
 AND (p_after IS NULL OR i.id>p_after)
 ORDER BY i.id LIMIT greatest(1,least(coalesce(p_limit,50),101));
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.deployment_award_versions(uuid,text,uuid,text,integer,uuid),
 becomuna_auth.deployment_award_classes(uuid,text,uuid,text,integer,uuid),
 becomuna_auth.deployment_award_eligible_enrollments(uuid,text,uuid,uuid,integer,uuid),
 becomuna_auth.deployment_award_issuances(uuid,text,uuid,text,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.deployment_award_versions(uuid,text,uuid,text,integer,uuid),
 becomuna_auth.deployment_award_classes(uuid,text,uuid,text,integer,uuid),
 becomuna_auth.deployment_award_eligible_enrollments(uuid,text,uuid,uuid,integer,uuid),
 becomuna_auth.deployment_award_issuances(uuid,text,uuid,text,integer,uuid) TO becomuna_app;
