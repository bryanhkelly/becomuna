-- Child pickup, lifting custody holds and overdue safeguarding reports
-- (WS-PRODUCT-COHESION, product-owner directed, December 28). Unregistered
-- candidate: it holds no migration id until one is allocated on main.
--
-- 1. A guardian with custody authority says who may collect their child, and
--    can stop it. Until now nothing in the product could write a pickup
--    authorization, although releasing a child needs one.
-- 2. A custody hold can be lifted: one safeguarding team member asks, giving
--    the basis and the evidence, and a different one approves.
-- 3. A safety report or alert nobody has taken up, and an alert whose learner
--    is waiting for an answer, is raised again. Managers are told when it goes
--    on, or when nobody is left to act.
-- 4. Health updates, health visits, support referrals and requests to lift a
--    custody hold tell the people who act on them, and the answer goes back.

-- 1. Child pickup ----------------------------------------------------------

ALTER TABLE public.pickup_authorizations
  ADD COLUMN IF NOT EXISTS relationship text
    CONSTRAINT pickup_authorizations_relationship_length
      CHECK (relationship IS NULL OR char_length(btrim(relationship)) BETWEEN 1 AND 60),
  ADD COLUMN IF NOT EXISTS revoked_by uuid
    CONSTRAINT pickup_authorizations_revoked_by_fkey REFERENCES public.persons(id);

-- The guardian's current custody authority over the child, or nothing.
CREATE FUNCTION becomuna_auth.pickup_authority(p_guardian uuid, p_dependent uuid)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT ga.id FROM guardian_authorities ga
  JOIN persons child ON child.id = ga.dependent_id AND child.status = 'active'
  WHERE ga.guardian_id = p_guardian AND ga.dependent_id = p_dependent
    AND ga.guardian_id <> ga.dependent_id
    AND ga.scope->'custody' = 'true'::jsonb AND ga.revoked_at IS NULL
    AND ga.valid_from <= clock_timestamp() AND (ga.valid_to IS NULL OR ga.valid_to > clock_timestamp())
  ORDER BY ga.valid_to DESC NULLS FIRST, ga.valid_from DESC, ga.id LIMIT 1
$$;

CREATE FUNCTION becomuna_auth.custody_hold_in_effect(p_person uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM custody_holds ch WHERE ch.dependent_id = p_person
    AND ch.valid_from <= clock_timestamp() AND (ch.valid_to IS NULL OR ch.valid_to > clock_timestamp()))
$$;

-- The guardian adds themself, or an adult by legal name. The adult becomes a
-- person with no account and no role; staff check their ID at release. No ID
-- number is asked for or kept.
CREATE FUNCTION becomuna_auth.authorize_pickup_collector(
  p_session uuid, p_digest text, p_authorization uuid, p_new_person uuid, p_dependent uuid,
  p_self boolean, p_given_name text, p_family_name text, p_relationship text, p_valid_to timestamptz
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_authority uuid;
  v_collector uuid;
  v_given text := regexp_replace(btrim(coalesce(p_given_name, '')), '\s+', ' ', 'g');
  v_family text := regexp_replace(btrim(coalesce(p_family_name, '')), '\s+', ' ', 'g');
  v_relationship text := regexp_replace(btrim(coalesce(p_relationship, '')), '\s+', ' ', 'g');
BEGIN
  v_authority := becomuna_auth.pickup_authority(v_actor, p_dependent);
  IF v_authority IS NULL THEN
    RAISE EXCEPTION 'pickup authority denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_authorization IS NULL OR p_self IS NULL THEN
    RAISE EXCEPTION 'pickup authorization is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF p_self THEN
    SELECT given_name, family_name INTO v_given, v_family FROM persons WHERE id = v_actor;
    v_relationship := 'Guardian';
  ELSIF char_length(v_given) NOT BETWEEN 1 AND 100 OR char_length(v_family) NOT BETWEEN 1 AND 100
    OR char_length(v_relationship) NOT BETWEEN 1 AND 60 OR p_new_person IS NULL THEN
    RAISE EXCEPTION 'pickup authorization is invalid' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('pickup-collectors:' || p_dependent::text, 0));

  IF EXISTS (SELECT 1 FROM pickup_authorizations WHERE id = p_authorization) THEN
    IF EXISTS (
      SELECT 1 FROM pickup_authorizations pa
      JOIN guardian_authorities ga ON ga.id = pa.guardian_authority_id AND ga.guardian_id = v_actor
      JOIN persons c ON c.id = pa.collector_id
      WHERE pa.id = p_authorization AND pa.dependent_id = p_dependent
        AND (pa.collector_id = v_actor) = p_self
        AND (p_self OR (c.given_name = v_given AND c.family_name = v_family))
        AND pa.relationship = v_relationship AND pa.valid_to IS NOT DISTINCT FROM p_valid_to
    ) THEN RETURN p_authorization; END IF;
    RAISE EXCEPTION 'pickup authorization payload conflict' USING ERRCODE = 'unique_violation';
  END IF;

  IF p_valid_to IS NOT NULL AND p_valid_to <= clock_timestamp() THEN
    RAISE EXCEPTION 'pickup authorization has already ended' USING ERRCODE = 'check_violation';
  END IF;
  -- Nobody is added to a disputed child. Existing people stay listed and stay
  -- blocked at release until the hold is lifted.
  IF becomuna_auth.custody_hold_in_effect(p_dependent) THEN
    RAISE EXCEPTION 'a custody hold is in effect' USING ERRCODE = 'check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pickup_authorizations pa
    JOIN guardian_authorities ga ON ga.id = pa.guardian_authority_id AND ga.guardian_id = v_actor
      AND ga.revoked_at IS NULL AND (ga.valid_to IS NULL OR ga.valid_to > clock_timestamp())
    JOIN persons c ON c.id = pa.collector_id
    WHERE pa.dependent_id = p_dependent AND pa.revoked_at IS NULL
      AND (pa.valid_to IS NULL OR pa.valid_to > clock_timestamp())
      AND CASE WHEN p_self THEN pa.collector_id = v_actor
        ELSE lower(c.given_name) = lower(v_given) AND lower(c.family_name) = lower(v_family) END
  ) THEN
    RAISE EXCEPTION 'this adult may already collect the child' USING ERRCODE = 'unique_violation';
  END IF;
  IF (SELECT count(*) FROM pickup_authorizations pa
      JOIN guardian_authorities ga ON ga.id = pa.guardian_authority_id AND ga.guardian_id = v_actor
      WHERE pa.dependent_id = p_dependent AND pa.revoked_at IS NULL
        AND (pa.valid_to IS NULL OR pa.valid_to > clock_timestamp())) >= 20 THEN
    RAISE EXCEPTION 'too many people may collect the child' USING ERRCODE = 'check_violation';
  END IF;

  IF p_self THEN
    v_collector := v_actor;
  ELSE
    -- The same adult this guardian named before stays one person.
    SELECT c.id INTO v_collector FROM pickup_authorizations pa
    JOIN guardian_authorities ga ON ga.id = pa.guardian_authority_id AND ga.guardian_id = v_actor
    JOIN persons c ON c.id = pa.collector_id AND c.status = 'active'
    WHERE pa.collector_id <> v_actor AND pa.relationship = v_relationship
      AND c.given_name = v_given AND c.family_name = v_family
    ORDER BY pa.created_at DESC, pa.id LIMIT 1;
    IF v_collector IS NULL THEN
      INSERT INTO persons(id, given_name, family_name, status)
      VALUES (p_new_person, v_given, v_family, 'active');
      v_collector := p_new_person;
    END IF;
  END IF;
  INSERT INTO pickup_authorizations(
    id, dependent_id, collector_id, guardian_authority_id, valid_from, valid_to, relationship
  ) VALUES (p_authorization, p_dependent, v_collector, v_authority, clock_timestamp(), p_valid_to, v_relationship);
  RETURN p_authorization;
END $$;

-- Only the guardian who added the person can stop it here. It works during a
-- hold and after their own authority has ended: it can only make things safer.
CREATE FUNCTION becomuna_auth.revoke_pickup_collector(p_session uuid, p_digest text, p_authorization uuid)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_revoked timestamptz;
BEGIN
  SELECT pa.revoked_at INTO v_revoked FROM pickup_authorizations pa
  JOIN guardian_authorities ga ON ga.id = pa.guardian_authority_id
  WHERE pa.id = p_authorization AND ga.guardian_id = v_actor
  FOR UPDATE OF pa;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'pickup authority denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_revoked IS NULL THEN
    UPDATE pickup_authorizations SET revoked_at = clock_timestamp(), revoked_by = v_actor
    WHERE id = p_authorization RETURNING revoked_at INTO v_revoked;
  END IF;
  RETURN v_revoked;
END $$;

-- What a guardian sees: the people they added, never another guardian's.
CREATE FUNCTION becomuna_auth.my_pickup_collectors(p_session uuid, p_digest text, p_dependent uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_may boolean := becomuna_auth.pickup_authority(v_actor, p_dependent) IS NOT NULL;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM guardian_authorities ga
    WHERE ga.guardian_id = v_actor AND ga.dependent_id = p_dependent AND ga.guardian_id <> ga.dependent_id
      AND ga.revoked_at IS NULL AND ga.valid_from <= now() AND (ga.valid_to IS NULL OR ga.valid_to > now())) THEN
    RAISE EXCEPTION 'pickup authority denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN jsonb_build_object(
    'mayAuthorize', v_may,
    'onHold', v_may AND becomuna_auth.custody_hold_in_effect(p_dependent),
    'items', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'authorizationId', pa.id, 'givenName', c.given_name, 'familyName', c.family_name,
        'relationship', pa.relationship, 'isSelf', pa.collector_id = v_actor,
        'validFrom', pa.valid_from, 'validTo', pa.valid_to
      ) ORDER BY pa.collector_id = v_actor DESC, c.family_name, c.given_name, pa.id), '[]'::jsonb)
      FROM pickup_authorizations pa
      JOIN guardian_authorities ga ON ga.id = pa.guardian_authority_id AND ga.guardian_id = v_actor
        AND ga.revoked_at IS NULL AND ga.valid_from <= now() AND (ga.valid_to IS NULL OR ga.valid_to > now())
      JOIN persons c ON c.id = pa.collector_id
      WHERE pa.dependent_id = p_dependent AND pa.revoked_at IS NULL
        AND (pa.valid_to IS NULL OR pa.valid_to > now()))
  );
END $$;

-- The supervisor also sees how the collector knows the child. Everything else
-- is as 0119 left it.
DROP FUNCTION becomuna_auth.instruction_presence_release_collectors(uuid);
CREATE FUNCTION becomuna_auth.instruction_presence_release_collectors(
  p_presence uuid
) RETURNS TABLE(
  authorization_id uuid,
  collector_id uuid,
  given_name text,
  family_name text,
  relationship text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT pa.id, pa.collector_id, c.given_name, c.family_name, pa.relationship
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

REVOKE ALL ON FUNCTION becomuna_auth.pickup_authority(uuid,uuid),
  becomuna_auth.custody_hold_in_effect(uuid),
  becomuna_auth.authorize_pickup_collector(uuid,text,uuid,uuid,uuid,boolean,text,text,text,timestamptz),
  becomuna_auth.revoke_pickup_collector(uuid,text,uuid),
  becomuna_auth.my_pickup_collectors(uuid,text,uuid),
  becomuna_auth.instruction_presence_release_collectors(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.authorize_pickup_collector(uuid,text,uuid,uuid,uuid,boolean,text,text,text,timestamptz),
  becomuna_auth.revoke_pickup_collector(uuid,text,uuid),
  becomuna_auth.my_pickup_collectors(uuid,text,uuid),
  becomuna_auth.instruction_presence_release_collectors(uuid) TO becomuna_app;

-- 2. Lifting a custody hold ------------------------------------------------

ALTER TABLE public.custody_holds
  ADD COLUMN IF NOT EXISTS operation_id uuid
    CONSTRAINT custody_holds_operation_id_fkey REFERENCES public.operations(id);
CREATE INDEX IF NOT EXISTS ix_custody_holds_operation_id ON public.custody_holds (operation_id);

CREATE TABLE public.custody_hold_releases (
  id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  hold_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  requested_by uuid NOT NULL,
  requested_at timestamptz NOT NULL,
  basis text NOT NULL,
  evidence text NOT NULL,
  state text NOT NULL,
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  CONSTRAINT custody_hold_releases_pkey PRIMARY KEY (id),
  CONSTRAINT custody_hold_releases_hold_id_fkey FOREIGN KEY (hold_id) REFERENCES public.custody_holds(id),
  CONSTRAINT custody_hold_releases_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.operations(id),
  CONSTRAINT custody_hold_releases_requested_by_fkey FOREIGN KEY (requested_by) REFERENCES public.persons(id),
  CONSTRAINT custody_hold_releases_decided_by_fkey FOREIGN KEY (decided_by) REFERENCES public.persons(id),
  CONSTRAINT custody_hold_releases_basis_allowed
    CHECK (basis IN ('court_order', 'guardian_agreement', 'emergency_over', 'recorded_in_error')),
  CONSTRAINT custody_hold_releases_state_allowed CHECK (state IN ('requested', 'approved', 'declined')),
  CONSTRAINT custody_hold_releases_evidence_length CHECK (char_length(btrim(evidence)) BETWEEN 15 AND 2000),
  CONSTRAINT custody_hold_releases_decided CHECK (
    (state = 'requested') = (decided_by IS NULL)
    AND (decided_by IS NULL) = (decided_at IS NULL)
    AND (decided_by IS NULL) = (decision_note IS NULL)),
  CONSTRAINT custody_hold_releases_second_person CHECK (state <> 'approved' OR decided_by <> requested_by)
);
CREATE UNIQUE INDEX custody_hold_releases_one_open ON public.custody_hold_releases (hold_id)
  WHERE state = 'requested';
CREATE INDEX ix_custody_hold_releases_hold_id ON public.custody_hold_releases (hold_id);
CREATE INDEX ix_custody_hold_releases_operation_id ON public.custody_hold_releases (operation_id);
CREATE INDEX ix_custody_hold_releases_requested_by ON public.custody_hold_releases (requested_by);
CREATE INDEX ix_custody_hold_releases_decided_by ON public.custody_hold_releases (decided_by);
REVOKE ALL ON public.custody_hold_releases FROM PUBLIC, becomuna_app;

-- A hold blocks release everywhere, but only the program that recorded it can
-- lift it. Holds from before this migration name no program, so any program
-- the child is or was enrolled in can.
CREATE FUNCTION becomuna_auth.custody_hold_belongs(p_hold uuid, p_operation uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM custody_holds ch WHERE ch.id = p_hold AND (
    ch.operation_id = p_operation
    OR (ch.operation_id IS NULL AND EXISTS (SELECT 1 FROM enrollments e
      JOIN deployments d ON d.id = e.deployment_id
      WHERE e.person_id = ch.dependent_id AND d.operation_id = p_operation))))
$$;

CREATE FUNCTION becomuna_auth.custody_hold_lifted(p_hold uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM custody_hold_releases r WHERE r.hold_id = p_hold AND r.state = 'approved')
$$;

-- As before, and the hold now keeps its program. Repeating the command after
-- the hold was lifted still answers with the same hold.
CREATE OR REPLACE FUNCTION becomuna_auth.record_custody_hold(
  p_session uuid,
  p_digest text,
  p_hold uuid,
  p_operation uuid,
  p_person uuid,
  p_reason text,
  p_valid_from timestamptz,
  p_valid_to timestamptz
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; existing custody_holds%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, p_operation, NULL, NULL, 'write_safeguarding'
  );
  IF btrim(coalesce(p_reason, '')) = '' OR p_valid_from IS NULL
    OR (p_valid_to IS NOT NULL AND p_valid_to <= p_valid_from)
    OR NOT EXISTS (
      SELECT 1 FROM enrollments e
      JOIN deployments d ON d.id = e.deployment_id
      WHERE e.person_id = p_person AND d.operation_id = p_operation
        AND e.state = 'active'
    )
  THEN
    RAISE EXCEPTION 'custody hold is invalid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM custody_holds WHERE id = p_hold;
  IF FOUND THEN
    IF existing.dependent_id IS DISTINCT FROM p_person
      OR existing.recorded_by IS DISTINCT FROM actor_id
      OR existing.reason IS DISTINCT FROM p_reason
      OR existing.valid_from IS DISTINCT FROM p_valid_from
      OR coalesce(existing.operation_id, p_operation) <> p_operation
      OR (existing.valid_to IS DISTINCT FROM p_valid_to AND NOT becomuna_auth.custody_hold_lifted(existing.id))
    THEN
      RAISE EXCEPTION 'custody hold payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  INSERT INTO custody_holds(
    id, dependent_id, recorded_by, reason, valid_from, valid_to, operation_id
  ) VALUES (p_hold, p_person, actor_id, p_reason, p_valid_from, p_valid_to, p_operation);
  RETURN p_hold;
END
$$;

-- Holds in effect or still to start. A team member who is the child, or has
-- ever been the child's guardian, sees none of the child's holds here.
CREATE FUNCTION becomuna_auth.list_custody_holds(
  p_session uuid, p_digest text, p_operation uuid, p_limit integer, p_after uuid
) RETURNS TABLE(hold_id uuid, person_id uuid, given_name text, family_name text, reason text,
  recorded_by_name text, valid_from timestamptz, valid_to timestamptz, release jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_safeguarding');
BEGIN
  RETURN QUERY
  SELECT ch.id, child.id, child.given_name, child.family_name, ch.reason,
    recorder.given_name || ' ' || recorder.family_name, ch.valid_from, ch.valid_to,
    (SELECT jsonb_build_object('releaseId', r.id, 'basis', r.basis, 'evidence', r.evidence,
        'requestedByName', asker.given_name || ' ' || asker.family_name,
        'requestedAt', r.requested_at, 'requestedByMe', r.requested_by = v_actor)
      FROM custody_hold_releases r JOIN persons asker ON asker.id = r.requested_by
      WHERE r.hold_id = ch.id AND r.state = 'requested')
  FROM custody_holds ch
  JOIN persons child ON child.id = ch.dependent_id
  JOIN persons recorder ON recorder.id = ch.recorded_by
  WHERE becomuna_auth.custody_hold_belongs(ch.id, p_operation)
    AND (ch.valid_to IS NULL OR ch.valid_to > now()) AND NOT becomuna_auth.custody_hold_lifted(ch.id)
    AND NOT becomuna_auth.safeguarding_left_out(v_actor, ch.dependent_id, NULL)
    AND (p_after IS NULL OR ch.id > p_after)
  ORDER BY ch.id LIMIT greatest(1, least(coalesce(p_limit, 50), 101));
END $$;

CREATE FUNCTION becomuna_auth.request_custody_hold_release(
  p_session uuid, p_digest text, p_operation uuid, p_hold uuid, p_release uuid, p_basis text, p_evidence text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_safeguarding');
  v_hold custody_holds%ROWTYPE;
  v_prior custody_hold_releases%ROWTYPE;
  v_evidence text := btrim(coalesce(p_evidence, ''));
BEGIN
  SELECT * INTO v_hold FROM custody_holds WHERE id = p_hold FOR UPDATE;
  IF v_hold.id IS NULL OR NOT becomuna_auth.custody_hold_belongs(p_hold, p_operation)
    OR becomuna_auth.safeguarding_left_out(v_actor, v_hold.dependent_id, NULL) THEN
    RAISE EXCEPTION 'custody hold unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO v_prior FROM custody_hold_releases WHERE id = p_release;
  IF FOUND THEN
    IF v_prior.hold_id = p_hold AND v_prior.operation_id = p_operation AND v_prior.requested_by = v_actor
      AND v_prior.basis = p_basis AND v_prior.evidence = v_evidence THEN RETURN v_prior.id; END IF;
    RAISE EXCEPTION 'custody hold release payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF p_release IS NULL OR p_basis IS NULL OR char_length(v_evidence) NOT BETWEEN 15 AND 2000
    OR (v_hold.valid_to IS NOT NULL AND v_hold.valid_to <= clock_timestamp())
    OR becomuna_auth.custody_hold_lifted(p_hold) THEN
    RAISE EXCEPTION 'custody hold release is invalid' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO custody_hold_releases(id, hold_id, operation_id, requested_by, requested_at, basis, evidence, state)
  VALUES (p_release, p_hold, p_operation, v_actor, clock_timestamp(), p_basis, v_evidence, 'requested');
  RETURN p_release;
END $$;

-- Approving takes a second person. The person who asked may take the request
-- back, which is recorded as declined by them.
CREATE FUNCTION becomuna_auth.decide_custody_hold_release(
  p_session uuid, p_digest text, p_operation uuid, p_hold uuid, p_release uuid, p_approve boolean, p_note text
) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_safeguarding');
  v_hold custody_holds%ROWTYPE;
  v_release custody_hold_releases%ROWTYPE;
  v_state text := CASE WHEN p_approve THEN 'approved' ELSE 'declined' END;
  v_note text := btrim(coalesce(p_note, ''));
BEGIN
  SELECT * INTO v_hold FROM custody_holds WHERE id = p_hold FOR UPDATE;
  SELECT * INTO v_release FROM custody_hold_releases
  WHERE id = p_release AND hold_id = p_hold AND operation_id = p_operation FOR UPDATE;
  IF v_hold.id IS NULL OR v_release.id IS NULL
    OR becomuna_auth.safeguarding_left_out(v_actor, v_hold.dependent_id, NULL) THEN
    RAISE EXCEPTION 'custody hold release unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_approve IS NULL OR char_length(v_note) NOT BETWEEN 15 AND 2000 THEN
    RAISE EXCEPTION 'custody hold decision is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF p_approve AND v_release.requested_by = v_actor THEN
    RAISE EXCEPTION 'a second person must approve lifting a custody hold' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_release.state <> 'requested' THEN
    IF v_release.state = v_state AND v_release.decided_by = v_actor AND v_release.decision_note = v_note THEN
      RETURN v_state;
    END IF;
    RAISE EXCEPTION 'custody hold release already decided' USING ERRCODE = 'unique_violation';
  END IF;
  UPDATE custody_hold_releases
  SET state = v_state, decided_by = v_actor, decided_at = clock_timestamp(), decision_note = v_note
  WHERE id = p_release;
  -- One that has not started keeps its start and ends in the same instant.
  IF p_approve THEN
    UPDATE custody_holds
    SET valid_to = least(valid_to, greatest(clock_timestamp(), valid_from + interval '1 microsecond'))
    WHERE id = p_hold;
  END IF;
  RETURN v_state;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.custody_hold_belongs(uuid,uuid),
  becomuna_auth.custody_hold_lifted(uuid),
  becomuna_auth.list_custody_holds(uuid,text,uuid,integer,uuid),
  becomuna_auth.request_custody_hold_release(uuid,text,uuid,uuid,uuid,text,text),
  becomuna_auth.decide_custody_hold_release(uuid,text,uuid,uuid,uuid,boolean,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_custody_holds(uuid,text,uuid,integer,uuid),
  becomuna_auth.request_custody_hold_release(uuid,text,uuid,uuid,uuid,text,text),
  becomuna_auth.decide_custody_hold_release(uuid,text,uuid,uuid,uuid,boolean,text) TO becomuna_app;

-- 3. Safety reports and alerts nobody answers ------------------------------

CREATE FUNCTION becomuna_auth.person_signs_in(p_person uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.account_person_grants g JOIN public.accounts a ON a.id = g.account_id
    WHERE g.person_id = p_person AND g.grant_kind = 'self' AND g.revoked_at IS NULL
      AND g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now()) AND a.status = 'active')
$$;

-- Active people who hold a permission over the program and can sign in.
CREATE FUNCTION becomuna_auth.operation_people_with(p_operation uuid, p_permission text)
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
  SELECT DISTINCT pe.id
  FROM public.entity_refs ref
  JOIN public.role_assignments ra ON becomuna_auth.scope_covers(ra.scope_id, ref.id)
    AND ra.revoked_at IS NULL AND ra.valid_from <= now() AND (ra.valid_to IS NULL OR ra.valid_to > now())
  JOIN public.role_permissions rp ON rp.role_id = ra.role_id
  JOIN public.permissions perm ON perm.id = rp.permission_id AND perm.code = p_permission
  JOIN public.persons pe ON pe.id = ra.person_id AND pe.status = 'active'
  WHERE ref.kind = 'operation' AND ref.operation_id = p_operation AND becomuna_auth.person_signs_in(pe.id)
$$;

-- Who manages the organization or program, leaving out the people the report
-- itself leaves out.
CREATE FUNCTION becomuna_auth.safeguarding_report_managers(p_report uuid)
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
  SELECT manager FROM public.safeguarding_reports r
  CROSS JOIN LATERAL becomuna_auth.operation_people_with(r.operation_id, 'manage_organization') manager
  WHERE r.id = p_report AND manager IS DISTINCT FROM r.reporter_id
    AND NOT becomuna_auth.safeguarding_report_left_out(manager, r.id)
$$;

-- Tells one person once for each step that a report or alert is still
-- waiting. It names nobody and says nothing from it. A later notice replaces
-- the earlier one.
CREATE FUNCTION becomuna_auth.raise_waiting_report(
  p_person uuid, p_source text, p_stage text, p_step text, p_report uuid, p_operation uuid)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
DECLARE
  v_notice uuid := md5('safeguarding-overdue:' || p_report::text || ':' || p_step || ':' || p_person::text)::uuid;
BEGIN
  IF EXISTS (SELECT 1 FROM public.notifications n WHERE n.id = v_notice) THEN RETURN 0; END IF;
  UPDATE public.notifications n SET state = 'archived'
  WHERE n.person_id = p_person AND n.kind = 'safety' AND n.payload ? 'stage'
    AND n.payload->>'reportId' = p_report::text AND n.state <> 'archived';
  INSERT INTO public.notifications(id, person_id, kind, payload, state)
  VALUES (v_notice, p_person, 'safety', jsonb_build_object('source', p_source, 'stage', p_stage,
    'reportId', p_report::text, 'operationId', p_operation::text), 'unread')
  ON CONFLICT (id) DO NOTHING;
  RETURN 1;
END $$;

-- A report is raised again after one hour, four hours and each full day; an
-- alert a learner sent, first after fifteen minutes. Managers are told after a
-- day, for an alert after four hours, and at once when no reviewer is left.
CREATE FUNCTION becomuna_auth.issue_safeguarding_overdue_notices(p_limit integer)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
DECLARE
  v_report record;
  v_reviewers uuid[];
  v_person record;
  v_age interval;
  v_step text;
  v_count integer := 0;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 1000 THEN
    RAISE EXCEPTION 'Invalid notice batch' USING ERRCODE = '22023';
  END IF;
  -- The same reports the team's queue shows, oldest first. One being taken up
  -- at this moment is locked and left alone.
  FOR v_report IN
    SELECT r.id, r.operation_id, r.reporter_id, r.received_at, (r.report->>'subjectId')::uuid AS subject_id,
      alert.id IS NOT NULL AS is_alert
    FROM public.safeguarding_reports r LEFT JOIN public.safety_alerts alert ON alert.report_id = r.id
    WHERE r.case_id IS NULL AND r.mode = 'identified'
      AND r.received_at <= now() - CASE WHEN alert.id IS NULL THEN interval '1 hour' ELSE interval '15 minutes' END
    ORDER BY r.received_at, r.id
    FOR UPDATE OF r SKIP LOCKED
  LOOP
    EXIT WHEN v_count >= p_limit;
    v_age := now() - v_report.received_at;
    v_step := CASE
      WHEN v_age >= interval '24 hours' THEN 'day-' || floor(extract(epoch FROM v_age) / 86400)::bigint::text
      WHEN v_age >= interval '4 hours' THEN 'hours-4'
      WHEN v_age >= interval '1 hour' THEN 'hours-1'
      ELSE 'minutes-15' END;
    v_reviewers := ARRAY(
      SELECT reviewer FROM becomuna_auth.safeguarding_report_reviewers(
        v_report.operation_id, v_report.reporter_id, v_report.subject_id) reviewer
      WHERE NOT becomuna_auth.safeguarding_report_left_out(reviewer, v_report.id));
    FOR v_person IN
      SELECT reviewer AS id, 'overdue' AS stage FROM unnest(v_reviewers) reviewer
      UNION ALL
      SELECT manager, 'unattended' FROM becomuna_auth.safeguarding_report_managers(v_report.id) manager
      WHERE manager <> ALL (v_reviewers) AND (cardinality(v_reviewers) = 0
        OR v_age >= CASE WHEN v_report.is_alert THEN interval '4 hours' ELSE interval '24 hours' END)
    LOOP
      v_count := v_count + becomuna_auth.raise_waiting_report(v_person.id,
        CASE WHEN v_report.is_alert THEN 'safety_alert' ELSE 'safeguarding_report' END,
        v_person.stage, v_step, v_report.id, v_report.operation_id);
    END LOOP;
  END LOOP;
  -- An alert that was taken up, where the learner wrote last and nobody has
  -- answered. If the person who took it up can no longer open it, managers
  -- are told at once.
  FOR v_report IN
    SELECT r.id, r.operation_id, last.id AS message_id, last.sent_at
    FROM public.safeguarding_reports r
    JOIN public.safety_alerts alert ON alert.report_id = r.id
    JOIN public.safeguarding_cases c ON c.id = r.case_id AND c.state NOT IN ('resolved', 'closed')
    CROSS JOIN LATERAL (SELECT m.id, m.sender_id, m.sent_at FROM public.safety_alert_messages m
      WHERE m.report_id = r.id ORDER BY m.sent_at DESC, m.id DESC LIMIT 1) last
    WHERE last.sender_id = r.reporter_id AND last.sent_at <= now() - interval '1 hour'
    ORDER BY last.sent_at, r.id
    FOR UPDATE OF r SKIP LOCKED
  LOOP
    EXIT WHEN v_count >= p_limit;
    v_age := now() - v_report.sent_at;
    v_step := 'reply-' || v_report.message_id::text || CASE
      WHEN v_age >= interval '24 hours' THEN '-day-' || floor(extract(epoch FROM v_age) / 86400)::bigint::text
      WHEN v_age >= interval '4 hours' THEN '-hours-4'
      ELSE '-hours-1' END;
    v_reviewers := ARRAY(
      SELECT team.person_id FROM becomuna_auth.safeguarding_team(v_report.operation_id) team
      WHERE becomuna_auth.safety_alert_opens(v_report.id, team.person_id));
    FOR v_person IN
      SELECT reviewer AS id, 'overdue' AS stage FROM unnest(v_reviewers) reviewer
      UNION ALL
      SELECT manager, 'unattended' FROM becomuna_auth.safeguarding_report_managers(v_report.id) manager
      WHERE manager <> ALL (v_reviewers) AND (cardinality(v_reviewers) = 0 OR v_age >= interval '4 hours')
    LOOP
      v_count := v_count + becomuna_auth.raise_waiting_report(
        v_person.id, 'safety_alert', v_person.stage, v_step, v_report.id, v_report.operation_id);
    END LOOP;
  END LOOP;
  RETURN v_count;
END $$;

-- 0206 archived a report's notices when it is taken up. An alert's notices
-- open nothing for the rest of the team from then on, so they go too.
CREATE OR REPLACE FUNCTION becomuna_auth.archive_safeguarding_report_notice()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  UPDATE public.notifications n SET state='archived'
  WHERE n.kind='safety' AND n.payload->>'source' IN ('safeguarding_report','safety_alert')
    AND n.payload->>'reportId'=NEW.id::text AND n.state<>'archived';
  RETURN NEW;
END $$;

CREATE FUNCTION becomuna_auth.archive_answered_safety_alert()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.notifications n SET state = 'archived'
  FROM public.safeguarding_reports r
  WHERE r.id = NEW.report_id AND r.case_id IS NOT NULL AND r.reporter_id <> NEW.sender_id
    AND n.kind = 'safety' AND n.payload ? 'stage'
    AND n.payload->>'reportId' = NEW.report_id::text AND n.state <> 'archived';
  RETURN NEW;
END $$;
CREATE TRIGGER archive_answered_safety_alert AFTER INSERT ON public.safety_alert_messages
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.archive_answered_safety_alert();

-- 4. Health, support and custody hold notices ------------------------------
--
-- Nobody was told of a health update, a health visit, a support referral or a
-- request to lift a custody hold. No notice carries health details, a reason
-- or a name.

-- Who can act on one, without the person who sent it, the learner, or anyone
-- who is or was the learner's guardian.
CREATE FUNCTION becomuna_auth.care_item_people(
  p_event text, p_operation uuid, p_sender uuid, p_learner uuid, p_managers boolean)
RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
  SELECT person FROM becomuna_auth.operation_people_with(p_operation, CASE
    WHEN p_managers THEN 'manage_organization'
    WHEN p_event = 'health.update.submitted' THEN 'write_student_health'
    WHEN p_event = 'support.referral.submitted' THEN 'write_student_support'
    WHEN p_event = 'custody.release.requested' THEN 'write_safeguarding' END) person
  WHERE person <> p_sender AND NOT coalesce(becomuna_auth.safeguarding_left_out(person, p_learner, NULL), false)
$$;

-- Tells the people who can act, and the managers when nobody can or p_late.
CREATE FUNCTION becomuna_auth.tell_care_people(
  p_event text, p_item uuid, p_operation uuid, p_sender uuid, p_learner uuid, p_step text, p_late boolean)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
DECLARE
  v_people uuid[] := ARRAY(SELECT becomuna_auth.care_item_people(p_event, p_operation, p_sender, p_learner, false));
  v_person record;
  v_notice uuid;
  v_count integer := 0;
BEGIN
  FOR v_person IN
    SELECT person AS id, CASE WHEN p_step <> 'new' THEN 'overdue' END AS stage FROM unnest(v_people) person
    UNION ALL
    SELECT manager, 'unattended' FROM becomuna_auth.care_item_people(p_event, p_operation, p_sender, p_learner, true) manager
    WHERE (p_late OR cardinality(v_people) = 0) AND manager <> ALL (v_people)
  LOOP
    v_notice := md5('care:' || p_item::text || ':' || p_step || ':' || v_person.id::text)::uuid;
    CONTINUE WHEN EXISTS (SELECT 1 FROM public.notifications n WHERE n.id = v_notice);
    UPDATE public.notifications n SET state = 'archived'
    WHERE n.person_id = v_person.id AND n.kind = 'workflow' AND n.payload->>'event' = p_event
      AND n.payload->>'itemId' = p_item::text AND n.state <> 'archived';
    INSERT INTO public.notifications(id, person_id, kind, payload, state)
    VALUES (v_notice, v_person.id, 'workflow', jsonb_strip_nulls(jsonb_build_object('event', p_event,
      'itemId', p_item::text, 'operationId', p_operation::text, 'stage', v_person.stage)), 'unread')
    ON CONFLICT (id) DO NOTHING;
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END $$;

-- As in 0206, a record is kept even when its notice fails.
CREATE FUNCTION becomuna_auth.notify_care_item_received()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'guardian_health_updates' THEN
    PERFORM becomuna_auth.tell_care_people(
      'health.update.submitted', NEW.id, NEW.operation_id, NEW.actor_id, NEW.learner_id, 'new', false);
  ELSIF TG_TABLE_NAME = 'support_referrals' THEN
    PERFORM becomuna_auth.tell_care_people(
      'support.referral.submitted', NEW.id, NEW.operation_id, NEW.referred_by, NEW.person_id, 'new', false);
  ELSE
    PERFORM becomuna_auth.tell_care_people('custody.release.requested', NEW.id, NEW.operation_id, NEW.requested_by,
      (SELECT ch.dependent_id FROM public.custody_holds ch WHERE ch.id = NEW.hold_id), 'new', false);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING '% % was kept, but its notice failed: %', TG_TABLE_NAME, NEW.id, SQLSTATE;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_care_item_received AFTER INSERT ON public.guardian_health_updates
FOR EACH ROW WHEN (NEW.state = 'pending') EXECUTE FUNCTION becomuna_auth.notify_care_item_received();
CREATE TRIGGER notify_care_item_received AFTER INSERT ON public.support_referrals
FOR EACH ROW WHEN (NEW.state = 'open') EXECUTE FUNCTION becomuna_auth.notify_care_item_received();
CREATE TRIGGER notify_care_item_received AFTER INSERT ON public.custody_hold_releases
FOR EACH ROW WHEN (NEW.state = 'requested') EXECUTE FUNCTION becomuna_auth.notify_care_item_received();

-- The answer goes to the person who asked, unless they gave it themself.
CREATE FUNCTION becomuna_auth.notify_care_item_answered()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
BEGIN
  UPDATE public.notifications n SET state = 'archived'
  WHERE n.kind = 'workflow' AND n.payload->>'itemId' = NEW.id::text AND n.state <> 'archived'
    AND n.payload->>'event' IN ('health.update.submitted', 'support.referral.submitted', 'custody.release.requested');
  IF TG_TABLE_NAME = 'guardian_health_updates' THEN
    INSERT INTO public.notifications(id, person_id, kind, payload, state)
    SELECT gen_random_uuid(), NEW.actor_id, 'workflow', jsonb_build_object('event', 'health.update.reviewed',
      'itemId', NEW.id::text, 'learnerId', NEW.learner_id::text, 'state', NEW.state,
      'family', NEW.actor_id <> NEW.learner_id), 'unread'
    WHERE NEW.actor_id IS DISTINCT FROM NEW.decided_by
      AND (NEW.actor_id = NEW.learner_id OR becomuna_auth.school_ops_person_guards(NEW.actor_id, NEW.learner_id));
  ELSIF TG_TABLE_NAME = 'support_referrals' THEN
    INSERT INTO public.notifications(id, person_id, kind, payload, state)
    SELECT gen_random_uuid(), NEW.referred_by, 'workflow', jsonb_build_object('event', 'support.referral.answered',
      'itemId', NEW.id::text, 'state', NEW.state), 'unread'
    WHERE NEW.state IN ('accepted', 'declined', 'completed') AND NEW.referred_by IS DISTINCT FROM NEW.assigned_to;
  ELSE
    INSERT INTO public.notifications(id, person_id, kind, payload, state)
    SELECT gen_random_uuid(), NEW.requested_by, 'workflow', jsonb_build_object('event', 'custody.release.decided',
      'itemId', NEW.id::text, 'state', NEW.state), 'unread'
    WHERE NEW.requested_by IS DISTINCT FROM NEW.decided_by;
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING '% % was answered, but its notice failed: %', TG_TABLE_NAME, NEW.id, SQLSTATE;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_care_item_answered AFTER UPDATE OF state ON public.guardian_health_updates
FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state) EXECUTE FUNCTION becomuna_auth.notify_care_item_answered();
CREATE TRIGGER notify_care_item_answered AFTER UPDATE OF state ON public.support_referrals
FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state) EXECUTE FUNCTION becomuna_auth.notify_care_item_answered();
CREATE TRIGGER notify_care_item_answered AFTER UPDATE OF state ON public.custody_hold_releases
FOR EACH ROW WHEN (OLD.state IS DISTINCT FROM NEW.state) EXECUTE FUNCTION becomuna_auth.notify_care_item_answered();

-- A child's health visit goes to the guardians who can already read it, the
-- ones with health authority. An adult's does not. While a safeguarding
-- concern about the child is open, nobody is prompted: what the visit shows
-- may concern the family.
CREATE FUNCTION becomuna_auth.notify_health_visit_recorded()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
BEGIN
  INSERT INTO public.notifications(id, person_id, kind, payload, state)
  SELECT md5('health-visit:' || NEW.id::text || ':' || guardian.id::text)::uuid, guardian.id, 'workflow',
    jsonb_build_object('event', 'health.visit.recorded', 'itemId', NEW.id::text,
      'learnerId', NEW.person_id::text), 'unread'
  FROM (SELECT DISTINCT ga.guardian_id AS id FROM public.guardian_authorities ga
    JOIN public.persons pe ON pe.id = ga.guardian_id AND pe.status = 'active'
    WHERE ga.dependent_id = NEW.person_id AND ga.scope @> '{"health":true}'::jsonb AND ga.revoked_at IS NULL
      AND ga.valid_from <= now() AND (ga.valid_to IS NULL OR ga.valid_to > now())) guardian
  WHERE guardian.id <> NEW.actor_id AND becomuna_auth.person_signs_in(guardian.id)
    AND NOT becomuna_auth.contact_sharing_adult(NEW.person_id, NEW.operation_id)
    AND NOT EXISTS (SELECT 1 FROM public.safeguarding_reports r
      WHERE r.case_id IS NULL AND r.report->>'subjectId' = NEW.person_id::text)
    AND NOT EXISTS (SELECT 1 FROM public.safeguarding_cases c
      WHERE c.subject_id = NEW.person_id AND c.state NOT IN ('resolved', 'closed'))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'health visit % was kept, but its notice failed: %', NEW.id, SQLSTATE;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_health_visit_recorded AFTER INSERT ON public.health_visits
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_health_visit_recorded();

-- What still waits is raised again after one day, three days and each week.
-- Managers are told from the third day.
CREATE FUNCTION becomuna_auth.issue_care_overdue_notices(p_limit integer)
RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
DECLARE
  v_item record;
  v_age interval;
  v_count integer := 0;
BEGIN
  IF p_limit IS NULL OR p_limit < 1 OR p_limit > 1000 THEN
    RAISE EXCEPTION 'Invalid notice batch' USING ERRCODE = '22023';
  END IF;
  FOR v_item IN
    SELECT waiting.* FROM (
      SELECT 'health.update.submitted' AS event, u.id, u.operation_id, u.actor_id AS sender, u.learner_id AS learner, u.created_at
      FROM public.guardian_health_updates u WHERE u.state = 'pending'
      UNION ALL
      SELECT 'support.referral.submitted', r.id, r.operation_id, r.referred_by, r.person_id, r.created_at
      FROM public.support_referrals r WHERE r.state = 'open'
      UNION ALL
      SELECT 'custody.release.requested', cr.id, cr.operation_id, cr.requested_by, ch.dependent_id, cr.requested_at
      FROM public.custody_hold_releases cr JOIN public.custody_holds ch ON ch.id = cr.hold_id WHERE cr.state = 'requested'
    ) waiting
    JOIN public.operations o ON o.id = waiting.operation_id AND o.status = 'active'
    WHERE waiting.created_at <= now() - interval '1 day'
    ORDER BY waiting.created_at, waiting.id
  LOOP
    EXIT WHEN v_count >= p_limit;
    v_age := now() - v_item.created_at;
    v_count := v_count + becomuna_auth.tell_care_people(
      v_item.event, v_item.id, v_item.operation_id, v_item.sender, v_item.learner,
      CASE WHEN v_age >= interval '7 days' THEN 'week-' || floor(extract(epoch FROM v_age) / 604800)::bigint::text
        WHEN v_age >= interval '3 days' THEN 'days-3' ELSE 'day-1' END,
      v_age >= interval '3 days');
  END LOOP;
  RETURN v_count;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.operation_people_with(uuid, text),
  becomuna_auth.person_signs_in(uuid),
  becomuna_auth.safeguarding_report_managers(uuid),
  becomuna_auth.raise_waiting_report(uuid, text, text, text, uuid, uuid),
  becomuna_auth.issue_safeguarding_overdue_notices(integer),
  becomuna_auth.archive_answered_safety_alert(),
  becomuna_auth.care_item_people(text, uuid, uuid, uuid, boolean),
  becomuna_auth.tell_care_people(text, uuid, uuid, uuid, uuid, text, boolean),
  becomuna_auth.notify_care_item_received(),
  becomuna_auth.notify_care_item_answered(),
  becomuna_auth.notify_health_visit_recorded(),
  becomuna_auth.issue_care_overdue_notices(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_safeguarding_overdue_notices(integer),
  becomuna_auth.issue_care_overdue_notices(integer)
  TO becomuna_communications_worker, becomuna_api_email;

-- 5. Class, email choice and email title ------------------------------------
-- Every earlier branch is as the latest migration left it.

CREATE OR REPLACE FUNCTION becomuna_auth.notification_class(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event' IN (
      'account.sign_in.new_device','account.sessions.revoked_by_administrator')
      THEN 'security'
    WHEN p_kind='academic' AND p_payload->>'source'='grade' THEN
      CASE WHEN p_payload->>'event'='missing' THEN 'action_required' ELSE 'activity' END
    WHEN p_kind='academic' AND p_payload->>'source' IN ('report_card','learning_credential')
      THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'action_required'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'activity'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'action_required'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'activity'
    WHEN p_kind='safety' AND p_payload->>'source' IN ('organization_alert','safety_alert','safeguarding_report') THEN 'emergency'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN 'action_required'
      WHEN 'attendance.absence.recorded' THEN 'action_required'
      WHEN 'attendance.excuse.reviewed' THEN 'transactional'
      WHEN 'attendance.notice.acknowledged' THEN 'transactional'
      WHEN 'enrollment.changed' THEN 'transactional'
      WHEN 'purchase.fulfilled' THEN 'transactional'
      WHEN 'purchase.refunded' THEN 'transactional'
      WHEN 'admission.application.submitted' THEN 'action_required'
      WHEN 'admission.decided' THEN 'transactional'
      WHEN 'admission.offer.responded' THEN 'action_required'
      WHEN 'admission.offer.changed' THEN 'transactional'
      WHEN 'admission.information.requested' THEN 'action_required'
      WHEN 'requirement.changed' THEN 'transactional'
      WHEN 'assessment.scorer.appointed' THEN 'action_required'
      WHEN 'assessment.access.granted' THEN 'action_required'
      WHEN 'health.update.submitted' THEN 'action_required'
      WHEN 'health.visit.recorded' THEN 'action_required'
      WHEN 'support.referral.submitted' THEN 'action_required'
      WHEN 'custody.release.requested' THEN 'action_required'
      WHEN 'health.update.reviewed' THEN 'transactional'
      WHEN 'support.referral.answered' THEN 'transactional'
      WHEN 'custody.release.decided' THEN 'transactional'
      END
  END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_purpose(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'learning'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'schedule'
    WHEN p_kind='workflow' AND p_payload->>'event'='calendar.event.changed' THEN 'schedule'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'communications'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('purchase.fulfilled','purchase.refunded') THEN 'purchases'
    WHEN p_kind='workflow' AND p_payload->>'event' IN (
      'attendance.excuse.reviewed','attendance.notice.acknowledged',
      'attendance.absence.recorded','enrollment.changed',
      'admission.application.submitted','admission.decided','admission.offer.responded',
      'admission.offer.changed','admission.information.requested','requirement.changed',
      'assessment.scorer.appointed','assessment.access.granted',
      'health.update.submitted','health.update.reviewed','health.visit.recorded',
      'support.referral.submitted','support.referral.answered',
      'custody.release.requested','custody.release.decided') THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source' IN (
      'report_card','learning_credential','grade') THEN 'learning'
  END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event'='account.sign_in.new_device' THEN 'New sign-in to your account'
    WHEN p_kind='other' AND p_payload->>'event'='account.sessions.revoked_by_administrator' THEN 'Signed out by an administrator'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN CASE p_payload->>'context'
      WHEN 'appointment' THEN 'Upcoming appointment'
      WHEN 'class_session' THEN 'Upcoming class session'
      WHEN 'organization_event' THEN 'Upcoming event' END
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'Assignment due tomorrow'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN CASE p_payload->>'stage'
      WHEN 'ending' THEN 'Launch approval ending soon'
      WHEN 'ended' THEN 'Launch approval ended'
      WHEN 'withdrawn' THEN 'Launch approval withdrawn' END
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN CASE p_payload->>'stage'
      WHEN 'expiring' THEN 'Site document expiring soon'
      WHEN 'expired' THEN 'Site document expired' END
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'New message'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'Message reported'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'New class announcement'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' AND p_payload->>'stage'='overdue' THEN 'Safety alert still waiting'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' AND p_payload->>'stage'='unattended' THEN 'Safety alert not answered'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' THEN 'Safety alert needs attention'
    WHEN p_kind='safety' AND p_payload->>'source'='organization_alert' THEN 'Urgent notice'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' AND p_payload->>'stage'='overdue' THEN 'Safety report still waiting'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' AND p_payload->>'stage'='unattended' THEN 'Safety report not taken up'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' THEN 'New safety report to review'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.fulfilled' THEN 'Purchase complete'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.refunded' THEN 'Refund issued'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN CASE p_payload->>'context'||'.'||(p_payload->>'change')
        WHEN 'appointment.rescheduled' THEN 'Appointment rescheduled'
        WHEN 'appointment.cancelled' THEN 'Appointment cancelled'
        WHEN 'class_session.rescheduled' THEN 'Class session rescheduled'
        WHEN 'class_session.cancelled' THEN 'Class session cancelled'
        WHEN 'organization_event.rescheduled' THEN 'Event rescheduled'
        WHEN 'organization_event.cancelled' THEN 'Event cancelled'
        WHEN 'organization_event.invited' THEN 'Event invitation' END
      WHEN 'attendance.excuse.reviewed' THEN CASE p_payload->>'decision'
        WHEN 'approved' THEN 'Absence excuse approved'
        WHEN 'denied' THEN 'Absence excuse declined' END
      WHEN 'attendance.notice.acknowledged' THEN 'Absence notice acknowledged'
      WHEN 'attendance.absence.recorded' THEN 'Absence recorded'
      WHEN 'enrollment.changed' THEN CASE p_payload->>'state'
        WHEN 'active' THEN 'Enrollment confirmed'
        WHEN 'withdrawn' THEN 'Enrollment withdrawn'
        WHEN 'transferred' THEN 'Enrollment transferred'
        WHEN 'completed' THEN 'Enrollment completed'
        WHEN 'cancelled' THEN 'Enrollment cancelled' END
      WHEN 'admission.application.submitted' THEN 'New application to review'
      WHEN 'admission.decided' THEN 'Admission decision'
      WHEN 'admission.offer.responded' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Admission offer accepted'
        WHEN 'declined' THEN 'Admission offer declined' END
      WHEN 'admission.offer.changed' THEN CASE p_payload->>'state'
        WHEN 'expired' THEN 'Admission offer expired'
        WHEN 'withdrawn' THEN 'Admission offer withdrawn' END
      WHEN 'admission.information.requested' THEN 'More information needed for an application'
      WHEN 'requirement.changed' THEN CASE p_payload->>'state'
        WHEN 'satisfied' THEN 'Program requirement met'
        WHEN 'waived' THEN 'Program requirement waived'
        WHEN 'cancelled' THEN 'Program requirement removed'
        WHEN 'expired' THEN 'Program requirement expired' END
      WHEN 'assessment.scorer.appointed' THEN 'You were asked to score an assessment'
      WHEN 'assessment.access.granted' THEN 'An assessment is open to you'
      WHEN 'health.update.submitted' THEN CASE p_payload->>'stage'
        WHEN 'overdue' THEN 'Health update still waiting'
        WHEN 'unattended' THEN 'Health update not reviewed'
        ELSE 'Health update to review' END
      WHEN 'health.update.reviewed' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Health update accepted'
        WHEN 'returned' THEN 'Health update returned' END
      WHEN 'health.visit.recorded' THEN 'Health visit recorded'
      WHEN 'support.referral.submitted' THEN CASE p_payload->>'stage'
        WHEN 'overdue' THEN 'Support referral still waiting'
        WHEN 'unattended' THEN 'Support referral not taken up'
        ELSE 'New support referral' END
      WHEN 'support.referral.answered' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Support referral accepted'
        WHEN 'declined' THEN 'Support referral declined'
        WHEN 'completed' THEN 'Support referral completed' END
      WHEN 'custody.release.requested' THEN CASE p_payload->>'stage'
        WHEN 'overdue' THEN 'Custody hold request still waiting'
        WHEN 'unattended' THEN 'Custody hold request not reviewed'
        ELSE 'Custody hold request to review' END
      WHEN 'custody.release.decided' THEN CASE p_payload->>'state'
        WHEN 'approved' THEN 'Custody hold lifted'
        WHEN 'declined' THEN 'Custody hold kept' END
      END
    WHEN p_kind='academic' THEN CASE p_payload->>'source'
      WHEN 'report_card' THEN CASE p_payload->>'event'
        WHEN 'published' THEN 'Report card published'
        WHEN 'corrected' THEN 'Report card corrected' END
      WHEN 'learning_credential' THEN CASE p_payload->>'event'
        WHEN 'issued' THEN 'Credential issued'
        WHEN 'reissued' THEN 'Credential replaced'
        WHEN 'revoked' THEN 'Credential revoked' END
      WHEN 'grade' THEN CASE p_payload->>'event'
        WHEN 'feedback' THEN 'New feedback'
        WHEN 'missing' THEN 'Missing work'
        WHEN 'corrected' THEN 'Grade updated'
        WHEN 'released' THEN CASE WHEN p_payload->>'hasFeedback'='true'
          THEN 'Grade and feedback released' ELSE 'Grade released' END
        END
      END
  END
$$;
