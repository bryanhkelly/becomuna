-- WS-CLASSROOM-CONNECT safe pickup.
-- Departure from a supervised physical room follows the adult rule of
-- 0103-classroom-adult-departure: a learner whose canonical operation-scoped
-- birth date makes them 18 on the session's local date may leave on their
-- own; anyone else (a minor, an unknown birth date, or a session whose
-- calendar time zone cannot be resolved) leaves only through authorized
-- release to a verified collector (instruction_checkout_presence). The room
-- roster states which applies, and supervising staff can read the verified
-- collectors for a learner who needs release. Function-only; the logical
-- model is unchanged.

-- Internal: true when the person is a verified adult on the block's session
-- local date. Invoked only by the owner-defined functions below; not
-- executable by PUBLIC or the application role.
CREATE FUNCTION becomuna_auth.instruction_learner_is_adult(
 p_block uuid,p_person uuid,p_at timestamptz
) RETURNS boolean LANGUAGE plpgsql STABLE SET search_path=public,pg_temp AS $$
DECLARE local_date date; v_operation uuid;
BEGIN
 BEGIN
  SELECT (p_at AT TIME ZONE cal.timezone)::date,b.operation_id INTO local_date,v_operation
  FROM supervision_blocks b JOIN calendar_events ev ON ev.id=b.event_id
  JOIN calendars cal ON cal.id=ev.calendar_id
  WHERE b.id=p_block;
 EXCEPTION WHEN invalid_parameter_value THEN RETURN false;
 END;
 RETURN local_date IS NOT NULL AND EXISTS(
  SELECT 1 FROM person_operation_profiles pop
  WHERE pop.person_id=p_person AND pop.operation_id=v_operation
   AND pop.birth_date IS NOT NULL
   AND pop.birth_date<=local_date-interval '18 years'
 );
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.instruction_learner_is_adult(uuid,uuid,timestamptz) FROM PUBLIC;

-- The room roster now states each learner's departure rule: 'self' for a
-- verified adult, 'release_required' for everyone else. The return type
-- changes, so the function is replaced rather than redefined.
DROP FUNCTION becomuna_auth.instruction_supervision_block_roster(uuid,integer,uuid);

CREATE FUNCTION becomuna_auth.instruction_supervision_block_roster(
  p_block uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL
) RETURNS TABLE(
  enrollment_id uuid,
  person_id uuid,
  given_name text,
  family_name text,
  presence_id uuid,
  arrived_at timestamptz,
  on_site boolean,
  departure text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT DISTINCT ON (e.id)
    e.id,
    pe.id,
    pe.given_name,
    pe.family_name,
    pp.id,
    pp.arrived_at,
    (pp.id IS NOT NULL AND pp.departed_at IS NULL) AS on_site,
    CASE
      WHEN becomuna_auth.instruction_learner_is_adult(b.id, pe.id, now())
        THEN 'self'
      ELSE 'release_required'
    END AS departure
  FROM supervision_blocks b
  JOIN spaces block_space ON block_space.id = b.space_id
  JOIN class_sessions cs ON cs.event_id = b.event_id
  -- Learners arrive before the facilitator opens the run, so eligibility is
  -- the Class's current enrollment, not run-time session participants.
  JOIN class_enrollments ce
    ON ce.class_id = cs.class_id AND ce.state = 'active'
   AND ce.starts_at <= now() AND (ce.ends_at IS NULL OR ce.ends_at > now())
  JOIN enrollments e ON e.id = ce.enrollment_id AND e.state = 'active'
  JOIN deployments d ON d.id = e.deployment_id AND d.operation_id = b.operation_id
  JOIN persons pe ON pe.id = e.person_id
  LEFT JOIN physical_presence pp
    ON pp.block_id = b.id AND pp.enrollment_id = e.id AND pp.departed_at IS NULL
  WHERE b.id = p_block
    AND (p_after IS NULL OR e.id > p_after)
    AND becomuna_auth.effective_grant(
      e.person_id, b.operation_id, d.id, NULL, 'write_presence'
    )
    AND EXISTS (
      SELECT 1 FROM supervision_staff ss
      WHERE ss.block_id = b.id
        AND ss.person_id = becomuna_auth.actor()
        AND ss.released_at IS NULL
    )
    AND EXISTS (
      SELECT 1 FROM operation_sites os
      WHERE os.operation_id = b.operation_id
        AND os.site_id = block_space.site_id
        AND os.valid_from <= now()
        AND (os.valid_to IS NULL OR os.valid_to > now())
    )
  ORDER BY e.id, pp.arrived_at DESC NULLS LAST
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100));
$$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_supervision_block_roster(uuid,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_supervision_block_roster(uuid,integer,uuid) TO becomuna_app;

-- Verified collectors for an open presence that requires release: the same
-- authorization and guardian-authority conditions the release command
-- enforces. A current custody hold returns no collectors, without saying
-- why, so release stays blocked. Visible only to unreleased supervising
-- staff of the presence's block; an adult's presence has no collectors.
CREATE FUNCTION becomuna_auth.instruction_presence_release_collectors(
  p_presence uuid
) RETURNS TABLE(
  authorization_id uuid,
  collector_id uuid,
  given_name text,
  family_name text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT pa.id, pa.collector_id, c.given_name, c.family_name
  FROM physical_presence pp
  JOIN pickup_authorizations pa ON pa.dependent_id = pp.person_id
  JOIN guardian_authorities ga ON ga.id = pa.guardian_authority_id
  JOIN persons c ON c.id = pa.collector_id
  WHERE pp.id = p_presence
    AND pp.departed_at IS NULL
    AND pa.valid_from <= clock_timestamp()
    AND (pa.valid_to IS NULL OR pa.valid_to > clock_timestamp())
    AND pa.revoked_at IS NULL
    AND ga.guardian_id <> pp.person_id
    AND ga.dependent_id = pp.person_id
    AND ga.valid_from <= clock_timestamp()
    AND (ga.valid_to IS NULL OR ga.valid_to > clock_timestamp())
    AND ga.revoked_at IS NULL
    AND NOT EXISTS (
      SELECT 1 FROM custody_holds ch
      WHERE ch.dependent_id = pp.person_id
        AND ch.valid_from <= clock_timestamp()
        AND (ch.valid_to IS NULL OR ch.valid_to > clock_timestamp())
    )
    AND EXISTS (
      SELECT 1 FROM supervision_staff ss
      WHERE ss.block_id = pp.block_id
        AND ss.person_id = becomuna_auth.actor()
        AND ss.released_at IS NULL
    )
    AND NOT becomuna_auth.instruction_learner_is_adult(
      pp.block_id, pp.person_id, clock_timestamp()
    )
  ORDER BY c.family_name, c.given_name, pa.id
  LIMIT 50;
$$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_presence_release_collectors(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_presence_release_collectors(uuid) TO becomuna_app;

-- Room check-out records departure only for a verified adult. Anyone else
-- is refused and must be released through instruction_checkout_presence.
-- Check-in, replay of a recorded departure and authorization are unchanged.
CREATE OR REPLACE FUNCTION becomuna_auth.record_room_presence(
 p_session uuid,p_digest text,p_block uuid,p_enrollment uuid,p_presence uuid,p_depart boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; b supervision_blocks%ROWTYPE; e enrollments%ROWTYPE; d deployments%ROWTYPE;
 ev calendar_events%ROWTYPE; presence physical_presence%ROWTYPE; last_kind text;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO b FROM supervision_blocks WHERE id=p_block FOR UPDATE;
 SELECT * INTO e FROM enrollments WHERE id=p_enrollment;
 SELECT * INTO d FROM deployments WHERE id=e.deployment_id;
 SELECT * INTO ev FROM calendar_events WHERE id=b.event_id;
 SELECT de.kind INTO last_kind FROM supervision_staff ss
 JOIN supervision_duty_events de ON de.supervision_staff_id=ss.id
 WHERE ss.block_id=b.id AND ss.person_id=actor_id AND ss.role='primary'
  AND ss.released_at IS NULL
 ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1;
 IF b.id IS NULL OR e.id IS NULL OR d.operation_id<>b.operation_id
  OR NOT becomuna_auth.effective_grant(e.person_id,b.operation_id,d.id,NULL,'write_presence')
  OR last_kind IS DISTINCT FROM 'check_in'
  OR NOT EXISTS(
   SELECT 1 FROM supervision_staff ss JOIN staff_assignments sa ON sa.id=ss.staff_assignment_id
   WHERE ss.block_id=b.id AND ss.person_id=actor_id AND ss.role='primary'
    AND ss.released_at IS NULL AND ss.assigned_at<=clock_timestamp()
    AND sa.valid_from<=clock_timestamp() AND (sa.valid_to IS NULL OR sa.valid_to>clock_timestamp())
  ) THEN RAISE EXCEPTION 'room presence not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO presence FROM physical_presence WHERE id=p_presence FOR UPDATE;
 IF presence.id IS NOT NULL THEN
  IF presence.block_id<>b.id OR presence.enrollment_id<>e.id THEN
   RAISE EXCEPTION 'presence record mismatch' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_depart AND presence.departed_at IS NULL THEN
   IF NOT becomuna_auth.instruction_learner_is_adult(b.id,presence.person_id,clock_timestamp()) THEN
    RAISE EXCEPTION 'learner requires release to an authorized collector'
      USING ERRCODE='check_violation';
   END IF;
   UPDATE physical_presence SET departed_at=clock_timestamp() WHERE id=presence.id;
  END IF;
  RETURN presence.id;
 END IF;
 IF p_depart OR ev.state<>'scheduled' OR clock_timestamp()<ev.starts_at OR clock_timestamp()>=ev.ends_at
  OR e.state<>'active' THEN
  RAISE EXCEPTION 'room check-in unavailable' USING ERRCODE='check_violation';
 END IF;
 PERFORM id FROM persons WHERE id=e.person_id FOR UPDATE;
 INSERT INTO physical_presence(id,block_id,enrollment_id,person_id,recorded_by,arrived_at)
 VALUES(p_presence,b.id,e.id,e.person_id,actor_id,clock_timestamp());
 RETURN p_presence;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.record_room_presence(uuid,text,uuid,uuid,uuid,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_room_presence(uuid,text,uuid,uuid,uuid,boolean) TO becomuna_app;
