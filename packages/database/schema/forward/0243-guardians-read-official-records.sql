-- A guardian the school has verified reads their child's official records from
-- their own account: transcripts, graduation progress, diplomas, and the files
-- of all three. Report card grades and awards already answered a guardian in
-- the database.
--
-- The rule is the one those two use, can_guardian_read_achievement: a current
-- authority over this child that names the purpose, and a current guardian
-- role at the school that keeps the record. A guardian reads and never changes.
--
-- The API goes first. Until this is applied, only the child sections that need
-- it fail.

-- Families are invited to a whole organization, so a guardian has no program
-- of their own to choose. These are the programs a child has been in whose
-- records this guardian may read, and which kind.
CREATE FUNCTION becomuna_auth.child_record_programs(p_learner uuid)
RETURNS TABLE(operation_id uuid, operation_name text, issuer_id uuid, issuer_name text,
  academic_records boolean, credentials boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT o.id, o.name, org.id, org.name, a.academic, a.awards
  FROM (
    SELECT d.operation_id FROM enrollments e JOIN deployments d ON d.id = e.deployment_id WHERE e.person_id = p_learner
    UNION
    SELECT i.operation_id FROM academic_record_issuances i
      JOIN academic_student_records s ON s.id = i.student_record_id WHERE s.person_id = p_learner
  ) been
  JOIN operations o ON o.id = been.operation_id
  JOIN organizations org ON org.id = o.operator_id
  CROSS JOIN LATERAL (SELECT
    becomuna_auth.can_guardian_read_achievement(p_learner, o.id, 'academic_records') AS academic,
    becomuna_auth.can_guardian_read_achievement(p_learner, o.id, 'credentials') AS awards) a
  WHERE a.academic OR a.awards
  ORDER BY org.name, o.name, o.id
  LIMIT 100
$$;
REVOKE ALL ON FUNCTION becomuna_auth.child_record_programs(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.child_record_programs(uuid) TO becomuna_app;

-- One more input, to read a single learner's.
DROP FUNCTION becomuna_auth.my_academic_transcripts(uuid,integer,uuid);
CREATE FUNCTION becomuna_auth.my_academic_transcripts(
  p_operation uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL::uuid,
  p_learner uuid DEFAULT NULL::uuid
) RETURNS TABLE(
  issuance_id uuid,
  student_record_id uuid,
  learner_id uuid,
  snapshot jsonb,
  issued_at timestamptz,
  supersedes_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT i.id, i.student_record_id, sr.person_id, i.snapshot,
    i.issued_at, i.supersedes_id
  FROM academic_record_issuances i
  JOIN academic_student_records sr ON sr.id = i.student_record_id
  WHERE i.operation_id = p_operation AND i.kind = 'transcript'
    AND (
      sr.person_id = becomuna_auth.actor()
      OR becomuna_auth.can_read_issuance(i.id)
      OR becomuna_auth.has_role_permission(
        p_operation, NULL, NULL, 'read_academic_record'
      )
      OR becomuna_auth.can_guardian_read_achievement(
        sr.person_id, p_operation, 'academic_records'
      )
    )
    AND (p_learner IS NULL OR sr.person_id = p_learner)
    AND (p_after IS NULL OR i.id > p_after)
  ORDER BY i.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_academic_transcripts(uuid,integer,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_academic_transcripts(uuid,integer,uuid,uuid) TO becomuna_app;

-- The learner, their verified guardian, someone granted their record, or staff
-- who keep records.
CREATE OR REPLACE FUNCTION becomuna_auth.may_read_official_record(p_student uuid, p_operation uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM academic_student_records s
    JOIN operations o ON o.operator_id = s.institution_id AND o.id = p_operation
    WHERE s.id = p_student AND (s.person_id = becomuna_auth.actor()
      OR becomuna_auth.can_guardian_read_achievement(s.person_id, p_operation, 'academic_records')
      OR becomuna_auth.can_read_student_record(s.id, p_operation)
      OR becomuna_auth.keeps_official_records(p_operation)))
$$;

-- The actor's own record, and those of the children they are verified for.
CREATE OR REPLACE FUNCTION becomuna_auth.my_official_records(p_operation uuid)
RETURNS TABLE(student_record_id uuid, learner_id uuid, student_number text, diplomas jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT s.id, s.person_id, s.student_number, (SELECT coalesce(jsonb_agg(jsonb_build_object('id', i.id,
      'issuedAt', i.issued_at, 'state', CASE WHEN r.id IS NULL THEN 'issued' ELSE 'revoked' END)
      ORDER BY i.issued_at DESC, i.id), '[]'::jsonb)
    FROM academic_record_issuances i LEFT JOIN diploma_revocations r ON r.issuance_id = i.id
    WHERE i.student_record_id = s.id AND i.operation_id = p_operation AND i.kind = 'diploma')
  FROM academic_student_records s
  JOIN operations o ON o.operator_id = s.institution_id AND o.id = p_operation
  WHERE s.person_id = becomuna_auth.actor()
    OR (s.person_id IN (SELECT ga.dependent_id FROM guardian_authorities ga WHERE ga.guardian_id = becomuna_auth.actor())
      AND becomuna_auth.can_guardian_read_achievement(s.person_id, p_operation, 'academic_records'))
$$;

-- An award file was only for the person the session represents. A guardian in
-- their own context may also open a verified child's.
CREATE OR REPLACE FUNCTION becomuna_auth.require_current_credential_artifact(
  p_session uuid,p_digest text,p_issuer uuid,p_issuance uuid,p_recipient uuid,p_operation uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE decision record; op uuid;
BEGIN
  IF NOT EXISTS(SELECT 1 FROM public.auth_sessions s WHERE s.id=p_session AND s.token_digest=p_digest
     AND s.actor_person_id=becomuna_auth.actor()) THEN
    RAISE EXCEPTION 'invalid command session' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO decision FROM public.session_status(p_session,transaction_timestamp());
  IF decision.allowed IS DISTINCT FROM true OR (decision.represented_person_id IS DISTINCT FROM p_recipient
     AND NOT (decision.represented_person_id IS NOT DISTINCT FROM becomuna_auth.actor()
       AND becomuna_auth.can_guardian_read_achievement(p_recipient,p_operation,'credentials'))) THEN
    RAISE EXCEPTION 'credential context unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.my_source_backed_credentials(p_issuer,1,NULL,p_issuance,p_recipient,p_operation)
    WHERE status='current' AND award_kind IS NOT NULL) THEN
    RAISE EXCEPTION 'current credential unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT d.operation_id INTO op FROM public.credential_issuances i
    JOIN public.credential_versions v ON v.id=i.credential_version_id
    LEFT JOIN public.classes c ON c.id=v.award_class_id
    JOIN public.deployments d ON d.id=coalesce(v.award_deployment_id,c.deployment_id)
    JOIN public.operations o ON o.id=d.operation_id AND o.operator_id=p_issuer
    WHERE i.id=p_issuance;
  IF op IS NULL OR (p_operation IS NOT NULL AND op<>p_operation) THEN
    RAISE EXCEPTION 'credential scope unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN op;
END $$;

-- As before, and the guardian receives the guardian role at the school that
-- confirms them.
CREATE OR REPLACE FUNCTION becomuna_auth.confirm_guardian_declaration(
  p_session uuid, p_digest text, p_organization uuid, p_declaration uuid,
  p_authority uuid, p_scope jsonb
) RETURNS TABLE (declaration_id uuid, authority_id uuid, scope jsonb, confirmed_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  declaration guardian_declarations%ROWTYPE;
  confirmed guardian_authorities%ROWTYPE;
  school uuid; guardian_role uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_authority IS NULL OR jsonb_typeof(p_scope) IS DISTINCT FROM 'object'
     OR NOT p_scope @> '{"enrollment":true}'::jsonb
     OR EXISTS (
       SELECT 1 FROM jsonb_each(p_scope) AS permission(key, value)
        WHERE permission.key NOT IN (
          'attendance', 'conference', 'custody', 'enrollment', 'gradebook', 'health',
          'instruction', 'learning', 'purchase', 'support', 'academic_records', 'credentials'
        ) OR jsonb_typeof(permission.value) IS DISTINCT FROM 'boolean'
     ) THEN
    RAISE EXCEPTION 'invalid guardian permission scope' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO declaration FROM guardian_declarations d WHERE d.id = p_declaration FOR UPDATE;
  IF NOT FOUND OR declaration.guardian_id = actor_id
     OR NOT becomuna_auth.actor_confirms_guardian_of(p_organization, declaration.dependent_id, false)
     OR ((p_scope @> '{"custody":true}' OR p_scope @> '{"health":true}' OR p_scope @> '{"support":true}')
         AND NOT becomuna_auth.actor_confirms_guardian_of(p_organization, declaration.dependent_id, true)) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF declaration.confirmed_at IS NOT NULL THEN
    SELECT * INTO confirmed FROM guardian_authorities a WHERE a.id = declaration.confirmed_authority_id;
    IF declaration.confirmed_authority_id IS DISTINCT FROM p_authority
       OR declaration.confirmed_organization_id IS DISTINCT FROM p_organization
       OR confirmed.scope IS DISTINCT FROM p_scope THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT declaration.id, confirmed.id, confirmed.scope, declaration.confirmed_at;
    RETURN;
  END IF;
  -- The guardian ended their own access since: there is nothing to confirm.
  UPDATE guardian_authorities SET revoked_at = clock_timestamp()
   WHERE id = declaration.authority_id AND revoked_at IS NULL;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'guardian declaration has ended' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO guardian_authorities (id, guardian_id, dependent_id, scope, verified_by, valid_from)
  VALUES (p_authority, declaration.guardian_id, declaration.dependent_id, p_scope, actor_id, now());
  -- Reading a child's records also needs a guardian role at the school. An
  -- invited guardian has one; someone who made their own account did not.
  SELECT r.id INTO STRICT school FROM entity_refs r
   WHERE r.kind = 'organization' AND r.organization_id = p_organization;
  guardian_role := becomuna_auth.staff_role('guardian', 'organization');
  IF NOT EXISTS (SELECT 1 FROM role_assignments ra
      WHERE ra.person_id = declaration.guardian_id AND ra.role_id = guardian_role AND ra.scope_id = school
        AND ra.revoked_at IS NULL AND ra.valid_from <= now() AND (ra.valid_to IS NULL OR ra.valid_to > now())) THEN
    INSERT INTO role_assignments (id, person_id, role_id, scope_id, valid_from)
    VALUES (gen_random_uuid(), declaration.guardian_id, guardian_role, school, now());
  END IF;
  UPDATE guardian_declarations d
     SET confirmed_at = clock_timestamp(), confirmed_by = actor_id,
         confirmed_organization_id = p_organization, confirmed_authority_id = p_authority
   WHERE d.id = declaration.id
  RETURNING * INTO declaration;
  RETURN QUERY SELECT declaration.id, p_authority, p_scope, declaration.confirmed_at;
END $$;
