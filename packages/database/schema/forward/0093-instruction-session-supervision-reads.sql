-- Room supervision reads for the facilitator console and supervision console.
-- Facilitated sessions open only for a checked-in primary on a supervision
-- block for the session's event; these reads expose the room, block, staff
-- and eligible candidates with the same rules the commands enforce.

-- One row for a Class session: its event, confirmed room, block and whether
-- the actor may manage supervision. Visible to session staff and supervision
-- managers of the operation.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_session_supervision(
  p_occurrence uuid
) RETURNS TABLE(
  occurrence_id uuid,
  event_id uuid,
  delivery_mode text,
  starts_at timestamptz,
  ends_at timestamptz,
  space_id uuid,
  space_name text,
  block_id uuid,
  can_manage boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH target AS (
    SELECT s.id, s.event_id, s.delivery_mode, ev.starts_at, ev.ends_at,
      d.operation_id
    FROM class_sessions s
    JOIN calendar_events ev ON ev.id = s.event_id
    JOIN classes c ON c.id = s.class_id
    JOIN deployments d ON d.id = c.deployment_id
    WHERE s.id = p_occurrence
  ), room AS (
    SELECT rr.space_id, sp.name
    FROM target t
    JOIN resource_reservations rr
      ON rr.event_id = t.event_id AND rr.state = 'confirmed'
     AND rr.starts_at = t.starts_at AND rr.ends_at = t.ends_at
    JOIN spaces sp ON sp.id = rr.space_id
    ORDER BY rr.id
    LIMIT 1
  )
  SELECT t.id, t.event_id, t.delivery_mode, t.starts_at, t.ends_at,
    room.space_id, room.name,
    (SELECT b.id FROM supervision_blocks b
      WHERE b.event_id = t.event_id AND b.operation_id = t.operation_id
        AND b.space_id = room.space_id
      ORDER BY b.created_at, b.id LIMIT 1),
    becomuna_auth.has_role_permission(t.operation_id, NULL, NULL, 'manage_supervision')
  FROM target t
  LEFT JOIN room ON true
  WHERE EXISTS (
      SELECT 1 FROM session_staff ss
      WHERE ss.session_id = t.id AND ss.person_id = becomuna_auth.actor()
    )
    OR becomuna_auth.has_role_permission(t.operation_id, NULL, NULL, 'manage_supervision');
$$;

-- Staff on a supervision block with their latest duty state. Visible to the
-- block's own staff, staff of a session on the block's event, and supervision
-- managers of the operation.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_supervision_block_staff(
  p_block uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE(
  supervision_staff_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  role text,
  assigned_at timestamptz,
  released_at timestamptz,
  duty_state text,
  replaces_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT ss.id, ss.person_id, pe.given_name, pe.family_name, ss.role,
    ss.assigned_at, ss.released_at,
    (SELECT de.kind FROM supervision_duty_events de
      WHERE de.supervision_staff_id = ss.id
      ORDER BY de.occurred_at DESC, de.id DESC LIMIT 1),
    ss.replaces_id
  FROM supervision_blocks b
  JOIN supervision_staff ss ON ss.block_id = b.id
  JOIN persons pe ON pe.id = ss.person_id
  WHERE b.id = p_block
    AND (p_after IS NULL OR ss.id > p_after)
    AND (
      EXISTS (
        SELECT 1 FROM supervision_staff mine
        WHERE mine.block_id = b.id AND mine.person_id = becomuna_auth.actor()
      )
      OR EXISTS (
        SELECT 1 FROM class_sessions cs
        JOIN session_staff st ON st.session_id = cs.id
        WHERE cs.event_id = b.event_id AND st.person_id = becomuna_auth.actor()
      )
      OR becomuna_auth.has_role_permission(b.operation_id, NULL, NULL, 'manage_supervision')
    )
  ORDER BY ss.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
$$;

-- Operation staff who may be assigned to the block: the same assignment
-- window and current eligibility decision that
-- instruction_assign_supervision_staff requires, excluding people already
-- holding an unreleased place on the block. Supervision managers only.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_supervision_staff_candidates(
  p_block uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE(
  staff_assignment_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  staff_role text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT sa.id, sa.person_id, pe.given_name, pe.family_name, sa.role
  FROM supervision_blocks b
  JOIN calendar_events ev ON ev.id = b.event_id
  JOIN staff_assignments sa ON sa.operation_id = b.operation_id
  JOIN persons pe ON pe.id = sa.person_id
  WHERE b.id = p_block
    AND (p_after IS NULL OR sa.id > p_after)
    AND becomuna_auth.has_role_permission(b.operation_id, NULL, NULL, 'manage_supervision')
    AND sa.valid_from <= ev.starts_at
    AND (sa.valid_to IS NULL OR sa.valid_to >= ev.ends_at)
    AND EXISTS (
      SELECT 1 FROM staffing_eligibility_decisions ed
      WHERE ed.staff_assignment_id = sa.id AND ed.is_current
        AND ed.decision = 'eligible' AND ed.evaluated_at <= ev.starts_at
        AND (ed.valid_to IS NULL OR ed.valid_to >= ev.ends_at)
    )
    AND NOT EXISTS (
      SELECT 1 FROM supervision_staff held
      WHERE held.block_id = b.id AND held.person_id = sa.person_id
        AND held.released_at IS NULL
    )
  ORDER BY sa.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
$$;

REVOKE ALL ON FUNCTION becomuna_auth.instruction_session_supervision(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_supervision_block_staff(uuid,integer,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_supervision_staff_candidates(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_session_supervision(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_supervision_block_staff(uuid,integer,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_supervision_staff_candidates(uuid,integer,uuid) TO becomuna_app;
