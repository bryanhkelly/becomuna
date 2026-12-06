-- Version 2 academic transcript snapshots: institutional identity metadata and
-- credit provenance for newly issued transcripts. Existing snapshots are never rewritten.
-- Promoted from candidate SQL; apply only through the numbered migration runner.

-- Source: candidates/academic-transcript-snapshot-v2.sql
-- Unallocated forward candidate: version 2 of newly issued academic transcripts.
-- Integrate through the canonical migration owner. Never rewrite old snapshots.
-- No new tables; recognition-only credit is not implied by coursework credit.
CREATE OR REPLACE FUNCTION becomuna_auth.issue_transcript(
  p_session uuid,
  p_digest text,
  p_student uuid,
  p_operation uuid,
  p_issuance uuid,
  p_prior uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  sr academic_student_records%ROWTYPE;
  cap operation_capabilities%ROWTYPE;
  prev academic_record_issuances%ROWTYPE;
  snap jsonb;
BEGIN
  PERFORM becomuna_auth.require_operation_actor(
    p_session, p_digest, p_operation, NULL, NULL, 'issue_academic_record'
  );
  SELECT * INTO sr FROM academic_student_records WHERE id = p_student FOR UPDATE;
  SELECT * INTO cap FROM operation_capabilities
  WHERE operation_id = p_operation
    AND capability_code = 'institutional_academic_record' AND enabled;
  IF sr.id IS NULL OR cap.id IS NULL OR NOT EXISTS (
    SELECT 1 FROM operations
    WHERE id = p_operation AND operator_id = sr.institution_id
  ) THEN
    RAISE EXCEPTION 'transcript issuance not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;
  IF EXISTS (
    SELECT 1 FROM academic_record_issuances
    WHERE id = p_issuance AND student_record_id = sr.id
      AND operation_id = p_operation AND kind = 'transcript'
      AND supersedes_id IS NOT DISTINCT FROM p_prior
  ) THEN
    RETURN p_issuance;
  END IF;
  IF EXISTS (SELECT 1 FROM academic_record_issuances WHERE id = p_issuance) THEN
    RAISE EXCEPTION 'transcript payload conflict' USING ERRCODE='unique_violation';
  END IF;
  IF p_prior IS NOT NULL THEN
    SELECT * INTO prev FROM academic_record_issuances
    WHERE id = p_prior FOR UPDATE;
    IF prev.id IS NULL OR prev.student_record_id <> sr.id
      OR prev.operation_id <> p_operation OR prev.kind <> 'transcript'
      OR EXISTS (
        SELECT 1 FROM academic_record_issuances
        WHERE supersedes_id = prev.id
      )
    THEN
      RAISE EXCEPTION 'transcript correction source mismatch'
        USING ERRCODE='check_violation';
    END IF;
  END IF;
  PERFORM id FROM official_academic_grades
  WHERE student_record_id = sr.id AND operation_id = p_operation AND is_current
  ORDER BY id FOR UPDATE;
  SELECT jsonb_build_object(
    'student_number', sr.student_number,
    'metadata', jsonb_build_object(
      'version', 2,
      'student_name', concat_ws(' ', person.given_name, person.family_name),
      'issuer_id', issuer.id,
      'issuer_name', coalesce(issuer.legal_name, issuer.name),
      'operation_id', p_operation
    ),
    'grades', coalesce(jsonb_agg(
      jsonb_build_object(
        'grade_id', grade.id,
        'class_id', enrollment.class_id,
        'result', grade.result,
        'credits', coalesce(credit.total, 0),
        'metadata', jsonb_build_object(
          'class_title', class.title,
          'checkpoint_title', checkpoint.title,
          'checkpoint_kind', checkpoint.kind,
          'term_id', term.id,
          'term_name', term.name,
          'year_name', year.name,
          'recorded_credit_units', credit.total::text,
          'credit_awards', coalesce(credit.awards, '[]'::jsonb)
        )
      ) ORDER BY grade.id
    ), '[]'::jsonb)
  ) INTO snap
  FROM official_academic_grades grade
  JOIN class_enrollments enrollment ON enrollment.id = grade.class_enrollment_id
    AND enrollment.person_id = sr.person_id
    AND enrollment.operation_id = p_operation
  JOIN classes class ON class.id = enrollment.class_id
  JOIN class_grade_checkpoints checkpoint
    ON checkpoint.id = grade.grade_checkpoint_id AND checkpoint.class_id = class.id
  JOIN persons person ON person.id = sr.person_id
  JOIN organizations issuer ON issuer.id = sr.institution_id
  LEFT JOIN academic_terms term ON term.id = grade.term_id
  LEFT JOIN academic_years year ON year.id = term.year_id AND year.operation_id = p_operation
  LEFT JOIN LATERAL (
    SELECT sum(award.credits) AS total,
      jsonb_agg(jsonb_build_object(
        'award_id', award.id,
        'grade_id', awarded_grade.id,
        'subject', award.subject,
        'credit_units', award.credits::text
      ) ORDER BY award.id) AS awards
    FROM credit_awards award
    JOIN official_academic_grades awarded_grade ON awarded_grade.id = award.grade_id
    WHERE award.student_record_id = sr.id
      AND award.operation_id = p_operation
      AND award.issuer_id = sr.institution_id
      AND awarded_grade.student_record_id = grade.student_record_id
      AND awarded_grade.operation_id = grade.operation_id
      AND awarded_grade.issuer_id = grade.issuer_id
      AND awarded_grade.class_enrollment_id = grade.class_enrollment_id
      AND awarded_grade.grade_checkpoint_id = grade.grade_checkpoint_id
  ) credit ON true
  WHERE grade.student_record_id = sr.id
    AND grade.operation_id = p_operation
    AND grade.issuer_id = sr.institution_id
    AND grade.is_current
  GROUP BY person.given_name, person.family_name, issuer.id, issuer.legal_name, issuer.name;
  IF snap IS NULL OR jsonb_array_length(snap->'grades') = 0 THEN
    RAISE EXCEPTION 'transcript has no adopted grades'
      USING ERRCODE='check_violation';
  END IF;
  INSERT INTO academic_record_issuances(
    id, student_record_id, issuer_id, operation_id,
    operation_capability_id, capability_code, capability_enabled,
    kind, snapshot, issued_at, supersedes_id
  ) VALUES (
    p_issuance, sr.id, sr.institution_id, p_operation,
    cap.id, cap.capability_code, true, 'transcript', snap,
    clock_timestamp(), p_prior
  );
  INSERT INTO academic_record_grade_pins(id, issuance_id, grade_id)
  SELECT gen_random_uuid(), p_issuance, (entry->>'grade_id')::uuid
  FROM jsonb_array_elements(snap->'grades') AS entries(entry);
  RETURN p_issuance;
END;
$$;
REVOKE ALL ON FUNCTION becomuna_auth.issue_transcript(uuid,text,uuid,uuid,uuid,uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_transcript(uuid,text,uuid,uuid,uuid,uuid)
  TO becomuna_app;
