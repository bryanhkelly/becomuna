-- Indexed restricted learning lookups; preserve installed actor visibility and ordering.
CREATE OR REPLACE FUNCTION becomuna_auth.my_assignment_recipient_by_id(
  p_assignment uuid
) RETURNS TABLE (
  recipient_id uuid,
  assignment_id uuid,
  title text,
  revision_id uuid,
  instructions jsonb,
  due_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT ar.id, a.id, a.title, r.id, to_jsonb(r.instructions), r.due_at
  FROM assignments a
  JOIN assignment_revisions r ON r.assignment_id = a.id
  JOIN assignment_recipients ar ON ar.assignment_revision_id = r.id
  JOIN class_enrollments ce ON ce.id = ar.class_enrollment_id
  JOIN classes c ON c.id = ce.class_id
  JOIN LATERAL (
    SELECT own.id AS first_class_cursor
    FROM class_enrollments own
    WHERE own.class_id = ce.class_id
      AND own.person_id = becomuna_auth.actor()
    ORDER BY own.id
    LIMIT 1
  ) first_class ON true
  WHERE a.id = p_assignment
    AND ce.person_id = becomuna_auth.actor()
    AND r.published_at <= now()
  ORDER BY first_class.first_class_cursor, ar.id
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION becomuna_auth.my_assignment_recipient_by_id(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_assignment_recipient_by_id(uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.teacher_submission_by_id(
  p_submission uuid
) RETURNS TABLE (
  class_id uuid,
  submission_id uuid,
  revision_id uuid,
  recipient_id uuid,
  assignment_id uuid,
  evaluation_id uuid,
  learner_person_id uuid,
  given_name text,
  family_name text,
  state text,
  revision integer,
  expected_head integer,
  points numeric,
  feedback text,
  released_at timestamptz,
  response jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT ce.class_id, s.id, sr.id, s.recipient_id, a.id, e.id, ce.person_id, p.given_name, p.family_name, s.state,
         sr.revision,
         COALESCE((SELECT max(v.revision) FROM evaluation_revisions v WHERE v.evaluation_id = e.id), 0),
         head.points, head.feedback, head.released_at, sr.response
  FROM submissions s
  JOIN assignment_recipients ar ON ar.id = s.recipient_id
  JOIN class_enrollments ce ON ce.id = ar.class_enrollment_id
  JOIN classes c ON c.id = ce.class_id
  JOIN deployments d ON d.id = c.deployment_id
  JOIN persons p ON p.id = ce.person_id
  JOIN assignment_revisions r ON r.id = ar.assignment_revision_id
  JOIN assignments a ON a.id = r.assignment_id
  JOIN LATERAL (
    SELECT x.* FROM submission_revisions x
    WHERE x.submission_id = s.id
    ORDER BY x.revision DESC
    LIMIT 1
  ) sr ON true
  LEFT JOIN gradebook_items i
    ON i.assignment_id = a.id AND i.class_id = ce.class_id AND i.administration_key = 'none'
  LEFT JOIN evaluations e ON e.item_id = i.id AND e.class_enrollment_id = ce.id
  LEFT JOIN LATERAL (
    SELECT v.points, v.feedback, v.released_at
    FROM evaluation_revisions v
    WHERE v.evaluation_id = e.id
    ORDER BY v.revision DESC
    LIMIT 1
  ) head ON true
  WHERE s.id = p_submission
    AND EXISTS (
      SELECT 1 FROM class_staff_assignments ca
      WHERE ca.class_id = ce.class_id AND ca.person_id = becomuna_auth.actor()
        AND ca.role IN ('teacher', 'instructor', 'grader')
        AND ca.valid_from <= now() AND (ca.valid_to IS NULL OR ca.valid_to > now())
    )
  LIMIT 1
$$;

REVOKE ALL ON FUNCTION becomuna_auth.teacher_submission_by_id(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.teacher_submission_by_id(uuid) TO becomuna_app;
