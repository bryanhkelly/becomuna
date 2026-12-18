-- WS-CLASSROOM-CONNECT Class age policy.
-- A Class may be designated 18+ ('adult_only'), under 18 ('minor_only') or
-- all ages ('all_ages'), with whether minors leave a supervised room only by
-- authorized pickup. An 18+ Class never requires pickup. A Class with no
-- designation (both columns null) keeps the existing rules unchanged.
--
-- Eligibility is enforced on every enrollment path by a trigger on
-- class_enrollments, from the canonical operation-scoped birth date on the
-- organization's local date when the enrollment (or the Class, if later)
-- starts. A designated 18+ or under-18 Class needs a recorded birth date.
-- Departure from a supervised room follows the Class: a verified adult, or a
-- learner whose every Class on the room's session does not require pickup,
-- leaves on their own; anyone else is released to a verified collector.
-- Supersedes the class-age-policy candidate.

ALTER TABLE public.classes
  ADD COLUMN IF NOT EXISTS age_classification text,
  ADD COLUMN IF NOT EXISTS authorized_pickup_required boolean;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.classes'::regclass
      AND conname = 'classes_age_policy_allowed'
  ) THEN
    ALTER TABLE public.classes
      ADD CONSTRAINT classes_age_policy_allowed CHECK (
        (age_classification IS NULL AND authorized_pickup_required IS NULL)
        OR (
          age_classification IN ('adult_only', 'minor_only', 'all_ages')
          AND authorized_pickup_required IS NOT NULL
          AND (age_classification <> 'adult_only' OR NOT authorized_pickup_required)
        )
      );
  END IF;
END
$$;

-- Internal: a learner's eligibility for an age designation at an instant,
-- on the operator organization's local date (UTC when it has none).
-- 'eligible', 'birth_date_required' or 'ineligible'. Not executable by
-- PUBLIC or the application role.
CREATE FUNCTION becomuna_auth.class_age_eligibility(
  p_classification text, p_person uuid, p_operation uuid, p_at timestamptz
) RETURNS text LANGUAGE plpgsql STABLE SET search_path=public,pg_temp AS $$
DECLARE zone text; as_of date; birth date;
BEGIN
  IF p_classification IS NULL OR p_classification = 'all_ages' THEN
    RETURN 'eligible';
  END IF;
  SELECT o.settings_timezone INTO zone
  FROM operations op JOIN organizations o ON o.id = op.operator_id
  WHERE op.id = p_operation;
  as_of := (p_at AT TIME ZONE coalesce(zone, 'UTC'))::date;
  SELECT pop.birth_date INTO birth FROM person_operation_profiles pop
  WHERE pop.person_id = p_person AND pop.operation_id = p_operation;
  IF birth IS NULL OR birth > as_of THEN
    RETURN 'birth_date_required';
  END IF;
  IF (p_classification = 'adult_only') = (birth <= as_of - interval '18 years') THEN
    RETURN 'eligible';
  END IF;
  RETURN 'ineligible';
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.class_age_eligibility(text,uuid,uuid,timestamptz) FROM PUBLIC;

-- Every enrollment path: a pending or active Class enrollment must satisfy
-- the Class's designation when it is placed or moved to another Class.
CREATE FUNCTION becomuna_auth.enforce_class_age_policy()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE cls classes%ROWTYPE; verdict text;
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.state IN ('pending', 'active')
     AND OLD.class_id = NEW.class_id THEN
    RETURN NEW;
  END IF;
  SELECT * INTO cls FROM classes WHERE id = NEW.class_id;
  verdict := becomuna_auth.class_age_eligibility(
    cls.age_classification, NEW.person_id, NEW.operation_id,
    greatest(NEW.starts_at, coalesce(cls.starts_at, NEW.starts_at))
  );
  IF verdict = 'birth_date_required' THEN
    RAISE EXCEPTION 'class age policy requires a recorded birth date'
      USING ERRCODE = 'check_violation';
  ELSIF verdict = 'ineligible' THEN
    RAISE EXCEPTION 'learner is not eligible for the class age policy'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.enforce_class_age_policy() FROM PUBLIC;

DROP TRIGGER IF EXISTS class_enrollments_age_policy ON public.class_enrollments;
CREATE TRIGGER class_enrollments_age_policy
  BEFORE INSERT OR UPDATE OF state, class_id ON public.class_enrollments
  FOR EACH ROW
  WHEN (NEW.state IN ('pending', 'active'))
  EXECUTE FUNCTION becomuna_auth.enforce_class_age_policy();

-- Readable by anyone who can see the Class (as the Class registration read);
-- can_manage says whether the actor may change it.
CREATE FUNCTION becomuna_auth.class_age_policy(p_class uuid)
RETURNS TABLE(
  class_id uuid,
  age_classification text,
  authorized_pickup_required boolean,
  can_manage boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT c.id, c.age_classification, c.authorized_pickup_required,
    (
      becomuna_auth.has_role_permission(d.operation_id, d.id, c.id, 'write_catalog')
      OR becomuna_auth.actor_has_organization_permission(op.operator_id, 'write_catalog')
      OR becomuna_auth.actor_covers(
        becomuna_auth.resolve_scope_ref(op.operator_id, 'operation', d.operation_id),
        'write_catalog'
      )
    )
  FROM classes c
  JOIN deployments d ON d.id = c.deployment_id
  JOIN operations op ON op.id = d.operation_id
  WHERE c.id = p_class AND (
    becomuna_auth.can_see_deployment(d.id)
    OR EXISTS (
      SELECT 1 FROM class_enrollments ce
      WHERE ce.class_id = c.id AND ce.person_id = becomuna_auth.actor()
    )
    OR EXISTS (
      SELECT 1 FROM class_staff_assignments sa
      WHERE sa.class_id = c.id AND sa.person_id = becomuna_auth.actor()
        AND sa.valid_from <= now() AND (sa.valid_to IS NULL OR sa.valid_to > now())
    )
  );
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_age_policy(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_age_policy(uuid) TO becomuna_app;

-- Set a Class's designation. Requires write_catalog on the Class, as Class
-- placement does. A designation cannot be cleared, and is refused while any
-- pending or active enrollment would not satisfy it. Replays by command id.
CREATE FUNCTION becomuna_auth.set_class_age_policy(
  p_session uuid, p_digest text, p_class uuid,
  p_classification text, p_pickup_required boolean, p_command uuid
) RETURNS TABLE(
  class_id uuid, age_classification text, authorized_pickup_required boolean
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  cls classes%ROWTYPE;
  dep deployments%ROWTYPE;
  request_data jsonb;
  saved jsonb;
BEGIN
  SELECT * INTO cls FROM classes WHERE id = p_class FOR UPDATE;
  SELECT * INTO dep FROM deployments WHERE id = cls.deployment_id;
  IF cls.id IS NULL THEN
    RAISE EXCEPTION 'class age policy not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_operation_actor(
    p_session, p_digest, dep.operation_id, dep.id, cls.id, 'write_catalog'
  );
  request_data := jsonb_build_object(
    'classId', p_class, 'ageClassification', p_classification,
    'authorizedPickupRequired', p_pickup_required
  );
  SELECT a.details->'result' INTO saved FROM audit_events a WHERE a.id = p_command;
  IF FOUND THEN
    PERFORM becomuna_auth.assert_program_replay(p_command, 'set_class_age_policy', request_data);
    RETURN QUERY SELECT p_class, saved->>'ageClassification',
      (saved->>'authorizedPickupRequired')::boolean;
    RETURN;
  END IF;
  IF p_classification IS NULL
     OR p_classification NOT IN ('adult_only', 'minor_only', 'all_ages')
     OR p_pickup_required IS NULL
     OR (p_classification = 'adult_only' AND p_pickup_required) THEN
    RAISE EXCEPTION 'class age policy is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM class_enrollments ce
    WHERE ce.class_id = cls.id AND ce.state IN ('pending', 'active')
      AND becomuna_auth.class_age_eligibility(
        p_classification, ce.person_id, ce.operation_id,
        greatest(ce.starts_at, coalesce(cls.starts_at, ce.starts_at))
      ) <> 'eligible'
  ) THEN
    RAISE EXCEPTION 'current enrollments do not satisfy the class age policy'
      USING ERRCODE = 'check_violation';
  END IF;
  UPDATE classes SET age_classification = p_classification,
    authorized_pickup_required = p_pickup_required
  WHERE id = cls.id;
  PERFORM becomuna_auth.record_program_receipt(
    p_command, p_session, 'set_class_age_policy', request_data,
    jsonb_build_object(
      'ageClassification', p_classification,
      'authorizedPickupRequired', p_pickup_required
    )
  );
  RETURN QUERY SELECT p_class, p_classification, p_pickup_required;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.set_class_age_policy(uuid,text,uuid,text,boolean,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_class_age_policy(uuid,text,uuid,text,boolean,uuid) TO becomuna_app;

-- Internal: whether a learner may leave the block's room on their own: a
-- verified adult (0103 rule), or a learner whose every active Class on the
-- room's session is designated and does not require pickup. Not executable
-- by PUBLIC or the application role.
CREATE FUNCTION becomuna_auth.instruction_learner_departs_alone(
 p_block uuid,p_person uuid,p_at timestamptz
) RETURNS boolean LANGUAGE sql STABLE SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.instruction_learner_is_adult(p_block,p_person,p_at)
  OR (
   EXISTS(
    SELECT 1 FROM supervision_blocks b
    JOIN class_sessions cs ON cs.event_id=b.event_id
    JOIN class_enrollments ce ON ce.class_id=cs.class_id
     AND ce.person_id=p_person AND ce.state='active'
    WHERE b.id=p_block
   )
   AND NOT EXISTS(
    SELECT 1 FROM supervision_blocks b
    JOIN class_sessions cs ON cs.event_id=b.event_id
    JOIN class_enrollments ce ON ce.class_id=cs.class_id
     AND ce.person_id=p_person AND ce.state='active'
    JOIN classes c ON c.id=cs.class_id
    WHERE b.id=p_block AND c.authorized_pickup_required IS DISTINCT FROM false
   )
  )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_learner_departs_alone(uuid,uuid,timestamptz) FROM PUBLIC;

-- Room roster, release collectors and room check-out follow the Class rule.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_supervision_block_roster(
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
      WHEN becomuna_auth.instruction_learner_departs_alone(b.id, pe.id, now())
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

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_presence_release_collectors(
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
    AND NOT becomuna_auth.instruction_learner_departs_alone(
      pp.block_id, pp.person_id, clock_timestamp()
    )
  ORDER BY c.family_name, c.given_name, pa.id
  LIMIT 50;
$$;
REVOKE ALL ON FUNCTION becomuna_auth.instruction_presence_release_collectors(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.instruction_presence_release_collectors(uuid) TO becomuna_app;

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
   IF NOT becomuna_auth.instruction_learner_departs_alone(b.id,presence.person_id,clock_timestamp()) THEN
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
