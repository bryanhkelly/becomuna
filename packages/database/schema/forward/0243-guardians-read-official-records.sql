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
