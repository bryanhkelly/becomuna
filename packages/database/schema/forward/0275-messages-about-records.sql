-- A conversation can say which record it is about.
--
-- Who may write to whom does not change. The two functions here call the
-- existing ones first, so contact, blocks, minors and what guardians can read
-- are decided exactly as before. Only then is the record considered: the
-- sender must be able to open it, and the other person must belong to it.
--
-- A record's title is never copied into the conversation. It is read each
-- time, for the person reading, and only while they can open the record.

CREATE TABLE public.communication_thread_records (
  thread_id uuid PRIMARY KEY REFERENCES public.communication_threads(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL REFERENCES public.persons(id),
  assignment_id uuid REFERENCES public.assignments(id),
  application_id uuid REFERENCES public.applications(id),
  invoice_id uuid REFERENCES public.invoices(id),
  conference_booking_id uuid REFERENCES public.conference_bookings(id),
  CONSTRAINT communication_thread_records_one_record
    CHECK (num_nonnulls(assignment_id, application_id, invoice_id, conference_booking_id) = 1)
);
COMMENT ON TABLE public.communication_thread_records IS 'The one record a private conversation was started about';
CREATE INDEX communication_thread_records_created_by_idx ON public.communication_thread_records (created_by);
CREATE INDEX communication_thread_records_assignment_idx ON public.communication_thread_records (assignment_id);
CREATE INDEX communication_thread_records_application_idx ON public.communication_thread_records (application_id);
CREATE INDEX communication_thread_records_invoice_idx ON public.communication_thread_records (invoice_id);
CREATE INDEX communication_thread_records_conference_idx ON public.communication_thread_records (conference_booking_id);
ALTER TABLE public.communication_thread_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.communication_thread_records FORCE ROW LEVEL SECURITY;
REVOKE ALL ON public.communication_thread_records FROM PUBLIC, becomuna_app;

CREATE FUNCTION becomuna_auth.keep_thread_record() RETURNS trigger
LANGUAGE plpgsql SET search_path=public, pg_temp AS $$
BEGIN
  RAISE EXCEPTION 'what a conversation is about never changes' USING ERRCODE='check_violation';
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.keep_thread_record() FROM PUBLIC;
CREATE TRIGGER communication_thread_records_immutable BEFORE UPDATE OR DELETE ON public.communication_thread_records
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.keep_thread_record();

-- The record as the signed-in person may open it now, or no row.
-- side: 'own' for the learner, applicant, payer or a person in the meeting;
-- 'staff' for the people who work on it; 'family' for a guardian reading their
-- child's conversation. It decides which page opens the record.
CREATE FUNCTION becomuna_auth.message_record(p_kind text, p_record uuid, p_child uuid DEFAULT NULL)
RETURNS TABLE(title text, side text, organization_id uuid, class_id uuid, deployment_id uuid, person_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.actor();
BEGIN
  IF v_actor IS NULL OR p_record IS NULL THEN RETURN; END IF;
  IF p_kind = 'assignment' THEN
    RETURN QUERY
    SELECT a.title, found.side, o.operator_id, c.id, d.id, found.learner
    FROM assignments a JOIN classes c ON c.id = a.class_id
    JOIN deployments d ON d.id = c.deployment_id JOIN operations o ON o.id = d.operation_id
    CROSS JOIN LATERAL (
      SELECT 'staff'::text AS side, NULL::uuid AS learner, 1 AS place WHERE EXISTS (
        SELECT 1 FROM class_staff_assignments s WHERE s.class_id = c.id AND s.person_id = v_actor
          AND s.role IN ('teacher', 'instructor', 'grader')
          AND s.valid_from <= now() AND (s.valid_to IS NULL OR s.valid_to > now()))
      UNION ALL
      SELECT CASE WHEN ce.person_id = v_actor THEN 'own' ELSE 'family' END, ce.person_id, 2
      FROM class_enrollments ce
      WHERE a.state IN ('published', 'closed') AND ce.class_id = c.id AND ce.state IN ('active', 'completed')
        AND (ce.person_id = v_actor OR (ce.person_id = p_child
          AND (becomuna_auth.effective_grant(ce.person_id, ce.operation_id, ce.deployment_id, ce.class_id, 'read_gradebook')
            OR becomuna_auth.can_guardian_read_gradebook(ce.person_id, ce.operation_id))))
        AND EXISTS (SELECT 1 FROM assignment_recipients r JOIN assignment_revisions rev ON rev.id = r.assignment_revision_id
          WHERE rev.assignment_id = a.id AND r.class_enrollment_id = ce.id AND rev.published_at <= now())
    ) found
    WHERE a.id = p_record ORDER BY found.place, found.side DESC LIMIT 1;
  ELSIF p_kind = 'application' THEN
    RETURN QUERY
    SELECT CASE WHEN access.person_id = v_actor THEN 'Application to ' || d.name
        ELSE becomuna_auth.private_message_name(access.organization_id, access.person_id) || '''s application to ' || d.name END,
      CASE WHEN access.represents THEN 'own' ELSE 'staff' END,
      access.organization_id, NULL::uuid, access.deployment_id, access.person_id
    FROM becomuna_auth.application_access(p_record) access JOIN deployments d ON d.id = access.deployment_id
    WHERE access.represents OR access.state <> 'draft';
  ELSIF p_kind = 'invoice' THEN
    -- A person's invoice. One company billing another has no person to write to.
    RETURN QUERY
    SELECT coalesce('Invoice for ' || (SELECT l.description FROM invoice_lines l WHERE l.invoice_id = inv.id
        ORDER BY l.created_at, l.id LIMIT 1), 'Invoice from ' || org.name),
      CASE WHEN inv.payer_person_id = v_actor THEN 'own' ELSE 'staff' END,
      inv.issuer_id, NULL::uuid, NULL::uuid, inv.payer_person_id
    FROM invoices inv JOIN organizations org ON org.id = inv.issuer_id
    WHERE inv.id = p_record AND inv.payer_person_id IS NOT NULL AND inv.state <> 'draft'
      AND becomuna_auth.can_read_invoice(inv.id);
  ELSIF p_kind = 'conference' THEN
    RETURN QUERY
    SELECT s.title, CASE WHEN s.organizer_id = v_actor THEN 'staff' ELSE 'own' END,
      o.operator_id, NULL::uuid, NULL::uuid, b.learner_id
    FROM conference_bookings b JOIN conference_slots sl ON sl.id = b.slot_id
    JOIN conference_series s ON s.id = sl.series_id JOIN operations o ON o.id = s.operation_id
    WHERE b.id = p_record AND becomuna_auth.can_read_conference(b.id, false);
  END IF;
END $$;

-- The people who belong to that record from the signed-in person's side of it.
-- This only narrows: private_message_allowed still decides who may be written to.
CREATE FUNCTION becomuna_auth.message_record_people(p_kind text, p_record uuid)
RETURNS SETOF uuid
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.actor();
BEGIN
  IF p_kind = 'assignment' THEN
    -- A learner and the class's teachers.
    RETURN QUERY
    WITH teachers AS (
      SELECT s.person_id FROM assignments a JOIN class_staff_assignments s ON s.class_id = a.class_id
      WHERE a.id = p_record AND s.role IN ('teacher', 'instructor')
        AND s.valid_from <= now() AND (s.valid_to IS NULL OR s.valid_to > now())
    ), learners AS (
      SELECT ce.person_id FROM assignments a JOIN class_enrollments ce ON ce.class_id = a.class_id AND ce.state = 'active'
      WHERE a.id = p_record AND a.state IN ('published', 'closed') AND EXISTS (
        SELECT 1 FROM assignment_recipients r JOIN assignment_revisions rev ON rev.id = r.assignment_revision_id
        WHERE rev.assignment_id = a.id AND r.class_enrollment_id = ce.id AND rev.published_at <= now())
    )
    SELECT person_id FROM teachers WHERE v_actor IN (SELECT person_id FROM learners)
    UNION
    SELECT person_id FROM learners WHERE v_actor IN (SELECT person_id FROM teachers);
  ELSIF p_kind = 'application' THEN
    -- The applicant or a guardian who handles enrollment, and admissions staff.
    RETURN QUERY
    SELECT member FROM becomuna_auth.application_access(p_record) access
      CROSS JOIN LATERAL becomuna_auth.operation_people_with(access.operation_id, 'write_enrollment') member
      WHERE access.represents
    UNION
    SELECT access.person_id FROM becomuna_auth.application_access(p_record) access
      WHERE access.staff AND access.state <> 'draft'
    UNION
    SELECT ga.guardian_id FROM becomuna_auth.application_access(p_record) access
      JOIN guardian_authorities ga ON ga.dependent_id = access.person_id
      WHERE access.staff AND access.state <> 'draft'
        AND ga.revoked_at IS NULL AND ga.valid_from <= now() AND (ga.valid_to IS NULL OR ga.valid_to > now())
        AND ga.scope @> '{"enrollment":true}'::jsonb;
  ELSIF p_kind = 'invoice' THEN
    -- The payer, and staff of the billing organization who work with billing.
    RETURN QUERY
    SELECT member FROM invoices inv JOIN operations o ON o.operator_id = inv.issuer_id AND o.status = 'active'
      CROSS JOIN LATERAL becomuna_auth.operation_people_with(o.id, 'read_finance') member
      WHERE inv.id = p_record AND inv.payer_person_id = v_actor
    UNION
    SELECT inv.payer_person_id FROM invoices inv
      WHERE inv.id = p_record AND inv.payer_person_id IS NOT NULL AND inv.payer_person_id <> v_actor
        AND becomuna_auth.can_read_invoice(inv.id);
  ELSIF p_kind = 'conference' THEN
    -- The organizer, and whoever booked or attends.
    RETURN QUERY
    SELECT other.person_id FROM conference_bookings b JOIN conference_slots sl ON sl.id = b.slot_id
      JOIN conference_series s ON s.id = sl.series_id
      CROSS JOIN LATERAL (
        SELECT s.organizer_id WHERE v_actor IN (b.booker_id, b.learner_id)
        UNION SELECT b.booker_id WHERE v_actor = s.organizer_id
        UNION SELECT b.learner_id WHERE v_actor = s.organizer_id
      ) other(person_id)
      WHERE b.id = p_record AND other.person_id IS NOT NULL;
  END IF;
END $$;

-- Ties a conversation just started to its record, in the same transaction. A
-- repeated request must name the same record as the first one, or none.
CREATE FUNCTION becomuna_auth.set_thread_record(
  p_thread uuid, p_recipient uuid, p_organization uuid, p_class uuid, p_repeated boolean, p_kind text, p_record uuid)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_kind text; v_record uuid;
BEGIN
  IF p_repeated THEN
    SELECT CASE WHEN r.assignment_id IS NOT NULL THEN 'assignment' WHEN r.application_id IS NOT NULL THEN 'application'
        WHEN r.invoice_id IS NOT NULL THEN 'invoice' ELSE 'conference' END,
      coalesce(r.assignment_id, r.application_id, r.invoice_id, r.conference_booking_id)
    INTO v_kind, v_record FROM communication_thread_records r WHERE r.thread_id = p_thread;
    IF v_kind IS DISTINCT FROM p_kind OR v_record IS DISTINCT FROM p_record THEN
      RAISE EXCEPTION 'thread replay mismatch' USING ERRCODE='unique_violation';
    END IF;
    RETURN;
  END IF;
  IF p_kind IS NULL AND p_record IS NULL THEN RETURN; END IF;
  IF p_kind IS NULL OR p_record IS NULL OR p_kind NOT IN ('assignment', 'application', 'invoice', 'conference') THEN
    RAISE EXCEPTION 'invalid record' USING ERRCODE='check_violation';
  END IF;
  -- An assignment stays in its own class; every record stays in its organization.
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.message_record(p_kind, p_record) m
      WHERE m.organization_id = p_organization
        AND (p_class IS NULL OR m.class_id IS NULL OR m.class_id = p_class))
    OR NOT EXISTS (SELECT 1 FROM becomuna_auth.message_record_people(p_kind, p_record) person WHERE person = p_recipient) THEN
    RAISE EXCEPTION 'record unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  INSERT INTO communication_thread_records(thread_id, created_by, assignment_id, application_id, invoice_id, conference_booking_id)
  VALUES (p_thread, becomuna_auth.actor(),
    CASE WHEN p_kind = 'assignment' THEN p_record END, CASE WHEN p_kind = 'application' THEN p_record END,
    CASE WHEN p_kind = 'invoice' THEN p_record END, CASE WHEN p_kind = 'conference' THEN p_record END);
END $$;

CREATE FUNCTION becomuna_auth.start_private_thread_about(
  p_session uuid, p_digest text, p_organization uuid, p_recipient uuid, p_thread uuid, p_message uuid,
  p_actor_member uuid, p_peer_member uuid, p_event uuid, p_subject text, p_body text, p_kind text, p_record uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_repeated boolean; v_thread uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_event::text, 0));
  v_repeated := EXISTS (SELECT 1 FROM domain_events WHERE id = p_event);
  v_thread := becomuna_auth.start_private_thread(p_session, p_digest, p_organization, p_recipient, p_thread, p_message,
    p_actor_member, p_peer_member, p_event, p_subject, p_body);
  PERFORM becomuna_auth.set_thread_record(v_thread, p_recipient, p_organization, NULL, v_repeated, p_kind, p_record);
  RETURN v_thread;
END $$;

CREATE FUNCTION becomuna_auth.start_private_class_thread_about(
  p_session uuid, p_digest text, p_class uuid, p_recipient uuid, p_thread uuid, p_message uuid,
  p_actor_member uuid, p_peer_member uuid, p_event uuid, p_subject text, p_body text, p_guardian_authority uuid,
  p_kind text, p_record uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_repeated boolean; v_thread uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_event::text, 0));
  v_repeated := EXISTS (SELECT 1 FROM domain_events WHERE id = p_event);
  v_thread := becomuna_auth.start_private_class_thread(p_session, p_digest, p_class, p_recipient, p_thread, p_message,
    p_actor_member, p_peer_member, p_event, p_subject, p_body, p_guardian_authority);
  PERFORM becomuna_auth.set_thread_record(v_thread, p_recipient,
    (SELECT o.operator_id FROM classes c JOIN deployments d ON d.id = c.deployment_id
      JOIN operations o ON o.id = d.operation_id WHERE c.id = p_class),
    p_class, v_repeated, p_kind, p_record);
  RETURN v_thread;
END $$;

-- What each of these conversations is about, for one of the two people in it or
-- a guardian who may read it. No row when there is no record, or when this
-- reader cannot open it now.
CREATE FUNCTION becomuna_auth.list_thread_records(p_session uuid, p_digest text, p_threads uuid[])
RETURNS TABLE(thread_id uuid, kind text, record_id uuid, title text, side text, organization_id uuid, class_id uuid,
  deployment_id uuid, person_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY
  SELECT readable.thread_id, readable.kind, readable.record_id, m.title, m.side, m.organization_id, m.class_id,
    m.deployment_id, m.person_id
  FROM (
    SELECT r.thread_id, CASE WHEN r.assignment_id IS NOT NULL THEN 'assignment' WHEN r.application_id IS NOT NULL THEN 'application'
        WHEN r.invoice_id IS NOT NULL THEN 'invoice' ELSE 'conference' END AS kind,
      coalesce(r.assignment_id, r.application_id, r.invoice_id, r.conference_booking_id) AS record_id,
      CASE WHEN mine.here THEN NULL ELSE becomuna_auth.private_thread_shared_child(r.thread_id) END AS child, mine.here
    FROM communication_thread_records r
    CROSS JOIN LATERAL (SELECT EXISTS (SELECT 1 FROM communication_participants cp
      WHERE cp.thread_id = r.thread_id AND cp.person_id = v_actor AND cp.revoked_at IS NULL) AS here) mine
    WHERE r.thread_id = ANY(p_threads)
  ) readable
  CROSS JOIN LATERAL becomuna_auth.message_record(readable.kind, readable.record_id, readable.child) m
  WHERE readable.here OR (readable.child IS NOT NULL AND becomuna_auth.guardian_reads_messages(v_actor, readable.child));
END $$;

-- A record someone is about to write about. Refused when they cannot open it.
CREATE FUNCTION becomuna_auth.read_message_record(p_session uuid, p_digest text, p_kind text, p_record uuid)
RETURNS TABLE(title text, side text, organization_id uuid, class_id uuid, deployment_id uuid, person_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  RETURN QUERY SELECT * FROM becomuna_auth.message_record(p_kind, p_record);
  IF NOT FOUND THEN RAISE EXCEPTION 'record unavailable' USING ERRCODE='insufficient_privilege'; END IF;
END $$;

-- Whom they may write to about it: the people who belong to the record and whom
-- the existing contact rules already allow. Nobody while another organization's
-- workspace is selected.
CREATE FUNCTION becomuna_auth.list_message_record_people(p_session uuid, p_digest text, p_kind text, p_record uuid)
RETURNS TABLE(person_id uuid, display_name text, relationship text, about text, organization_id uuid,
  organization_name text, guardians_can_read boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_selected text := nullif(current_setting('becomuna.workspace_organization_id', true), '');
  v_organization uuid;
BEGIN
  SELECT m.organization_id INTO v_organization FROM becomuna_auth.message_record(p_kind, p_record) m;
  IF v_organization IS NULL OR (v_selected IS NOT NULL AND v_selected <> v_organization::text) THEN RETURN; END IF;
  RETURN QUERY
  SELECT peers.peer_id, becomuna_auth.private_message_name(org.id, peers.peer_id), peers.relationship, peers.about,
    org.id, org.name, becomuna_auth.private_message_shared_child(org.id, v_actor, peers.peer_id) IS NOT NULL
  FROM organizations org
  CROSS JOIN LATERAL becomuna_auth.private_message_peers(org.id, v_actor, NULL) peers
  WHERE org.id = v_organization AND org.status = 'active'
    AND peers.peer_id IN (SELECT becomuna_auth.message_record_people(p_kind, p_record))
    AND NOT becomuna_auth.private_message_blocked(org.id, v_actor, peers.peer_id)
  ORDER BY 2, 1 LIMIT 500;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.message_record(text, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.message_record_people(text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_thread_record(uuid, uuid, uuid, uuid, boolean, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.start_private_thread_about(uuid, text, uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.start_private_class_thread_about(uuid, text, uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text, uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_thread_records(uuid, text, uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.read_message_record(uuid, text, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_message_record_people(uuid, text, text, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.start_private_thread_about(uuid, text, uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.start_private_class_thread_about(uuid, text, uuid, uuid, uuid, uuid, uuid, uuid, uuid, text, text, uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_thread_records(uuid, text, uuid[]) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.read_message_record(uuid, text, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_message_record_people(uuid, text, text, uuid) TO becomuna_app;
