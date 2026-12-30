-- Student care records: behavior incidents, health alerts, immunizations and
-- medication. Support staff keep behavior and health staff keep the rest; each
-- opens only with its own permission. The front desk sees only the alerts that
-- health staff chose to show it.

CREATE TABLE public.health_alerts (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  operation_id uuid NOT NULL REFERENCES public.operations(id),
  learner_id uuid NOT NULL REFERENCES public.persons(id),
  kind text NOT NULL,
  name text NOT NULL,
  instructions text,
  severe boolean NOT NULL,
  shown_at_desk boolean NOT NULL,
  request_digest text NOT NULL,
  recorded_by uuid NOT NULL REFERENCES public.persons(id),
  ended_at timestamptz,
  ended_by uuid REFERENCES public.persons(id),
  CONSTRAINT health_alerts_kind_allowed CHECK (kind IN ('allergy', 'condition', 'other')),
  CONSTRAINT health_alerts_name_length CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  CONSTRAINT health_alerts_instructions_length CHECK (instructions IS NULL OR char_length(btrim(instructions)) BETWEEN 1 AND 500),
  CONSTRAINT health_alerts_ended CHECK (num_nonnulls(ended_at, ended_by) IN (0, 2))
);
CREATE INDEX health_alerts_learner ON public.health_alerts(operation_id, learner_id);

CREATE TABLE public.incident_entries (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  incident_id uuid NOT NULL REFERENCES public.incidents(id),
  kind text NOT NULL,
  action text,
  starts_on date,
  ends_on date,
  contact_name text,
  method text,
  outcome text,
  note text,
  request_digest text NOT NULL,
  recorded_by uuid NOT NULL REFERENCES public.persons(id),
  CONSTRAINT incident_entries_shape CHECK (CASE kind
    WHEN 'action' THEN action IS NOT NULL AND num_nonnulls(contact_name, method, outcome) = 0
    WHEN 'contact' THEN num_nonnulls(contact_name, method, outcome) = 3 AND num_nonnulls(action, starts_on, ends_on) = 0
    ELSE false END),
  CONSTRAINT incident_entries_action_allowed CHECK (action IS NULL OR action IN ('conversation', 'warning', 'restorative', 'loss_of_privilege', 'detention', 'in_school_suspension', 'out_of_school_suspension', 'expulsion', 'referral', 'none', 'other')),
  CONSTRAINT incident_entries_method_allowed CHECK (method IS NULL OR method IN ('phone', 'email', 'in_person')),
  CONSTRAINT incident_entries_outcome_allowed CHECK (outcome IS NULL OR outcome IN ('reached', 'left_message', 'no_answer', 'wrong_details')),
  CONSTRAINT incident_entries_days CHECK (ends_on IS NULL OR ends_on >= starts_on),
  CONSTRAINT incident_entries_contact_length CHECK (contact_name IS NULL OR char_length(btrim(contact_name)) BETWEEN 1 AND 200),
  CONSTRAINT incident_entries_note_length CHECK (note IS NULL OR char_length(btrim(note)) BETWEEN 1 AND 2000)
);
CREATE INDEX incident_entries_incident ON public.incident_entries(incident_id, created_at);

ALTER TABLE public.incidents DROP CONSTRAINT IF EXISTS incidents_category_allowed;
ALTER TABLE public.incidents DROP CONSTRAINT IF EXISTS incidents_removal_reason_length;
ALTER TABLE public.incidents
  ADD COLUMN IF NOT EXISTS category text,
  ADD COLUMN IF NOT EXISTS finished_at timestamptz,
  ADD COLUMN IF NOT EXISTS finished_by uuid REFERENCES public.persons(id),
  ADD COLUMN IF NOT EXISTS removal_reason text,
  ADD COLUMN IF NOT EXISTS request_digest text,
  ADD CONSTRAINT incidents_category_allowed CHECK (category IS NULL OR category IN ('disruption', 'disrespect', 'bullying', 'fighting', 'property', 'substance', 'weapon', 'technology', 'attendance', 'other')),
  ADD CONSTRAINT incidents_removal_reason_length CHECK (removal_reason IS NULL OR char_length(removal_reason) BETWEEN 1 AND 500);
ALTER TABLE public.health_compliance_records DROP CONSTRAINT IF EXISTS health_compliance_records_exemption_allowed;
ALTER TABLE public.health_compliance_records
  ADD COLUMN IF NOT EXISTS dose_dates text[],
  ADD COLUMN IF NOT EXISTS exemption text,
  ADD COLUMN IF NOT EXISTS superseded_at timestamptz,
  ADD COLUMN IF NOT EXISTS request_digest text,
  ADD CONSTRAINT health_compliance_records_exemption_allowed CHECK (exemption IS NULL OR exemption IN ('medical', 'religious', 'personal'));
ALTER TABLE public.medication_authorizations DROP CONSTRAINT IF EXISTS medication_authorizations_permission;
ALTER TABLE public.medication_authorizations DROP CONSTRAINT IF EXISTS medication_authorizations_min_hours;
ALTER TABLE public.medication_authorizations
  ADD COLUMN IF NOT EXISTS operation_id uuid REFERENCES public.operations(id),
  ADD COLUMN IF NOT EXISTS permitted_by uuid REFERENCES public.persons(id),
  ADD COLUMN IF NOT EXISTS signed_by_name text,
  ADD COLUMN IF NOT EXISTS min_hours_between integer,
  ADD COLUMN IF NOT EXISTS recorded_by uuid REFERENCES public.persons(id),
  ADD COLUMN IF NOT EXISTS ended_at timestamptz,
  ADD COLUMN IF NOT EXISTS ended_by uuid REFERENCES public.persons(id),
  ADD COLUMN IF NOT EXISTS request_digest text,
  ADD CONSTRAINT medication_authorizations_permission CHECK (num_nonnulls(consent_id, permitted_by, signed_by_name) > 0),
  ADD CONSTRAINT medication_authorizations_min_hours CHECK (min_hours_between IS NULL OR min_hours_between BETWEEN 1 AND 168);
ALTER TABLE public.medication_administrations DROP CONSTRAINT IF EXISTS medication_administrations_outcome_allowed;
ALTER TABLE public.medication_administrations
  ADD COLUMN IF NOT EXISTS outcome text,
  ADD COLUMN IF NOT EXISTS removed_at timestamptz,
  ADD COLUMN IF NOT EXISTS removed_by uuid REFERENCES public.persons(id),
  ADD COLUMN IF NOT EXISTS removal_reason text,
  ADD COLUMN IF NOT EXISTS request_digest text,
  ADD CONSTRAINT medication_administrations_outcome_allowed CHECK (outcome IS NULL OR outcome IN ('given', 'refused', 'missed'));

ALTER TABLE public.medication_authorizations ALTER COLUMN consent_id DROP NOT NULL;

ALTER TABLE public.health_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.incident_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.health_alerts, public.incident_entries, public.incidents, public.medication_authorizations,
  public.medication_administrations, public.health_compliance_records FROM PUBLIC, becomuna_app;

-- Shared checks -------------------------------------------------------------

CREATE FUNCTION becomuna_auth.require_care_reader(p_operation uuid, p_permission text)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  IF becomuna_auth.actor() IS NULL OR NOT becomuna_auth.has_role_permission(p_operation, NULL, NULL, p_permission) THEN
    RAISE EXCEPTION 'student care access denied' USING ERRCODE='insufficient_privilege';
  END IF;
END $$;

-- Every student enrolled now, once, with their grade.
CREATE FUNCTION becomuna_auth.care_learners(p_operation uuid)
RETURNS TABLE(learner_id uuid, given_name text, family_name text, grade_level text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT DISTINCT ON (e.person_id) e.person_id, p.given_name, p.family_name, pl.grade_level
    FROM enrollments e JOIN deployments d ON d.id = e.deployment_id AND d.operation_id = p_operation
    JOIN persons p ON p.id = e.person_id
    LEFT JOIN LATERAL (SELECT ap.grade_level FROM academic_placements ap WHERE ap.enrollment_id = e.id
      AND ap.valid_from <= now() AND (ap.valid_to IS NULL OR ap.valid_to > now()) ORDER BY ap.valid_from DESC, ap.id LIMIT 1) pl ON true
   WHERE e.state = 'active' ORDER BY e.person_id, pl.grade_level NULLS LAST, e.id
$$;

CREATE FUNCTION becomuna_auth.care_writer(p_session uuid, p_digest text, p_operation uuid, p_learner uuid, p_permission text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, p_permission);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM enrollments e JOIN deployments d ON d.id = e.deployment_id
      WHERE e.person_id = p_learner AND e.state = 'active' AND d.operation_id = p_operation) THEN
    RAISE EXCEPTION 'student care access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN v_actor;
END $$;

-- True when this exact request was already accepted; a different one is refused.
CREATE FUNCTION becomuna_auth.care_replayed(p_held text, p_request text)
RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog, pg_temp AS $$
BEGIN
  IF p_held IS NOT NULL AND p_held <> p_request THEN
    RAISE EXCEPTION 'student care replay conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN p_held IS NOT NULL;
END $$;

CREATE FUNCTION becomuna_auth.care_audit(p_session uuid, p_actor uuid, p_action text, p_type text, p_id uuid, p_operation uuid, p_learner uuid)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public, pg_temp AS $$
  INSERT INTO audit_events(id, actor_id, action, object_type, object_id, occurred_at, details, auth_session_id)
  VALUES (gen_random_uuid(), p_actor, p_action, p_type, p_id, clock_timestamp(),
    jsonb_strip_nulls(jsonb_build_object('operationId', p_operation, 'learnerId', p_learner)), p_session)
$$;

-- Staff never keep behavior records about their own child.
CREATE FUNCTION becomuna_auth.care_own_child(p_learner uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT p_learner = becomuna_auth.actor() OR EXISTS (SELECT 1 FROM guardian_authorities g
    WHERE g.dependent_id = p_learner AND g.guardian_id = becomuna_auth.actor())
$$;

CREATE FUNCTION becomuna_auth.care_guardians(p_learner uuid, p_scope jsonb)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('personId', g.id, 'name', g.given_name || ' ' || g.family_name,
      'phone', (SELECT c.value FROM person_contacts c WHERE c.person_id = g.id AND c.kind = 'phone'
        ORDER BY c.verified_at DESC NULLS LAST, c.created_at DESC, c.id LIMIT 1)) ORDER BY g.family_name, g.given_name, g.id), '[]'::jsonb)
    FROM persons g WHERE g.id IN (SELECT ga.guardian_id FROM guardian_authorities ga WHERE ga.dependent_id = p_learner
      AND ga.guardian_id <> p_learner AND ga.revoked_at IS NULL AND ga.valid_from <= now()
      AND (ga.valid_to IS NULL OR ga.valid_to > now()) AND ga.scope @> p_scope)
$$;

-- Behavior ------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.behavior_students(p_operation uuid, p_search text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_care_reader(p_operation, 'write_student_support');
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('learnerId', s.learner_id, 'givenName', s.given_name,
      'familyName', s.family_name, 'gradeLevel', s.grade_level) ORDER BY s.family_name, s.given_name, s.learner_id), '[]'::jsonb)
    FROM (SELECT * FROM becomuna_auth.care_learners(p_operation) l
      WHERE strpos(lower(l.given_name || ' ' || l.family_name), lower(btrim(coalesce(p_search, '')))) > 0
        AND NOT becomuna_auth.care_own_child(l.learner_id)
      ORDER BY l.family_name, l.given_name, l.learner_id LIMIT 20) s);
END $$;

CREATE FUNCTION becomuna_auth.record_behavior_incident(p_session uuid, p_digest text, p_id uuid, p_operation uuid, p_learner uuid,
  p_occurred timestamptz, p_category text, p_place text, p_description text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.care_writer(p_session, p_digest, p_operation, p_learner, 'write_student_support');
  v_request text := md5(jsonb_build_array(v_actor, p_operation, p_learner, p_occurred, p_category, p_place, p_description)::text);
BEGIN
  IF becomuna_auth.care_own_child(p_learner) THEN
    RAISE EXCEPTION 'behavior record is about your own child' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('care:' || p_id::text, 0));
  IF becomuna_auth.care_replayed((SELECT request_digest FROM incidents WHERE id = p_id), v_request) THEN RETURN p_id; END IF;
  IF p_occurred IS NULL OR p_occurred > clock_timestamp() + interval '1 minute' OR p_occurred < clock_timestamp() - interval '400 days'
    OR p_category IS NULL OR char_length(btrim(coalesce(p_description, ''))) NOT BETWEEN 1 AND 4000
    OR char_length(btrim(coalesce(p_place, ''))) > 120 THEN
    RAISE EXCEPTION 'behavior incident is not valid' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO incidents(id, operation_id, person_id, reporter_id, occurred_at, details, state, category, request_digest)
  VALUES (p_id, p_operation, p_learner, v_actor, p_occurred, jsonb_strip_nulls(jsonb_build_object('description', btrim(p_description),
    'place', nullif(btrim(coalesce(p_place, '')), ''))), 'open', p_category, v_request);
  PERFORM becomuna_auth.care_audit(p_session, v_actor, 'behavior_incident.recorded', 'incident', p_id, p_operation, p_learner);
  RETURN p_id;
END $$;

-- Holds an incident for one change by someone who may make it.
CREATE FUNCTION becomuna_auth.behavior_incident_writer(p_session uuid, p_digest text, p_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE held incidents%ROWTYPE; v_actor uuid;
BEGIN
  SELECT * INTO held FROM incidents WHERE id = p_id AND category IS NOT NULL FOR UPDATE;
  IF held.id IS NULL THEN RAISE EXCEPTION 'student care access denied' USING ERRCODE='insufficient_privilege'; END IF;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, held.operation_id, NULL, NULL, 'write_student_support');
  IF becomuna_auth.care_own_child(held.person_id) THEN
    RAISE EXCEPTION 'student care access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN v_actor;
END $$;

CREATE FUNCTION becomuna_auth.add_incident_entry(p_session uuid, p_digest text, p_id uuid, p_incident uuid, p_kind text,
  p_action text, p_starts date, p_ends date, p_contact text, p_method text, p_outcome text, p_note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.behavior_incident_writer(p_session, p_digest, p_incident); held incidents%ROWTYPE;
  v_request text := md5(jsonb_build_array(v_actor, p_incident, p_kind, p_action, p_starts, p_ends, p_contact, p_method, p_outcome, p_note)::text);
BEGIN
  IF becomuna_auth.care_replayed((SELECT request_digest FROM incident_entries WHERE id = p_id), v_request) THEN RETURN p_id; END IF;
  SELECT * INTO held FROM incidents WHERE id = p_incident;
  IF held.state <> 'open' THEN
    RAISE EXCEPTION 'behavior incident is finished' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO incident_entries(id, incident_id, kind, action, starts_on, ends_on, contact_name, method, outcome, note, request_digest, recorded_by)
  VALUES (p_id, p_incident, p_kind, p_action, p_starts, coalesce(p_ends, p_starts), nullif(btrim(coalesce(p_contact, '')), ''), p_method,
    p_outcome, nullif(btrim(coalesce(p_note, '')), ''), v_request, v_actor);
  PERFORM becomuna_auth.care_audit(p_session, v_actor, 'behavior_incident.' || p_kind, 'incident', p_incident, held.operation_id, held.person_id);
  RETURN p_id;
EXCEPTION WHEN check_violation THEN
  IF SQLERRM = 'behavior incident is finished' THEN RAISE; END IF;
  RAISE EXCEPTION 'behavior entry is not valid' USING ERRCODE='check_violation';
END $$;

-- Finishes an incident once an action is recorded, or removes one recorded by
-- mistake with the reason. Neither deletes anything.
CREATE FUNCTION becomuna_auth.finish_behavior_incident(p_session uuid, p_digest text, p_id uuid, p_state text, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.behavior_incident_writer(p_session, p_digest, p_id); held incidents%ROWTYPE;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
BEGIN
  SELECT * INTO held FROM incidents WHERE id = p_id;
  IF held.state = p_state THEN RETURN p_id; END IF;
  IF p_state IS NULL OR p_state NOT IN ('resolved', 'closed') OR held.state = 'closed'
    OR (p_state = 'closed' AND char_length(coalesce(v_reason, '')) NOT BETWEEN 1 AND 500) THEN
    RAISE EXCEPTION 'behavior entry is not valid' USING ERRCODE='check_violation';
  END IF;
  IF p_state = 'resolved' AND NOT EXISTS (SELECT 1 FROM incident_entries x WHERE x.incident_id = p_id AND x.kind = 'action') THEN
    RAISE EXCEPTION 'behavior incident needs an action' USING ERRCODE='check_violation';
  END IF;
  UPDATE incidents SET state = p_state, finished_at = clock_timestamp(), finished_by = v_actor,
    removal_reason = CASE p_state WHEN 'closed' THEN v_reason END WHERE id = p_id;
  PERFORM becomuna_auth.care_audit(p_session, v_actor, CASE p_state WHEN 'closed' THEN 'behavior_incident.removed' ELSE 'behavior_incident.resolved' END,
    'incident', p_id, held.operation_id, held.person_id);
  RETURN p_id;
END $$;

CREATE FUNCTION becomuna_auth.behavior_incidents(p_operation uuid, p_view text, p_search text, p_limit integer, p_offset integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_care_reader(p_operation, 'read_student_support');
  RETURN (WITH found AS (
    SELECT i.*, p.given_name, p.family_name, r.given_name || ' ' || r.family_name AS reporter,
      (SELECT x.action FROM incident_entries x WHERE x.incident_id = i.id AND x.kind = 'action' ORDER BY x.created_at DESC, x.id LIMIT 1) AS last_action,
      EXISTS (SELECT 1 FROM incident_entries x WHERE x.incident_id = i.id AND x.outcome = 'reached') AS family_reached
      FROM incidents i JOIN persons p ON p.id = i.person_id JOIN persons r ON r.id = i.reporter_id
     WHERE i.operation_id = p_operation AND i.category IS NOT NULL AND i.state <> 'closed' AND (p_view = 'all' OR i.state = 'open')
       AND strpos(lower(p.given_name || ' ' || p.family_name), lower(btrim(coalesce(p_search, '')))) > 0
       AND NOT becomuna_auth.care_own_child(i.person_id)
  ) SELECT jsonb_build_object('total', (SELECT count(*) FROM found), 'items', coalesce((SELECT jsonb_agg(jsonb_build_object(
      'incidentId', s.id, 'learnerId', s.person_id, 'givenName', s.given_name, 'familyName', s.family_name, 'occurredAt', s.occurred_at,
      'category', s.category, 'state', s.state, 'lastAction', s.last_action, 'familyReached', s.family_reached,
      'reportedByName', s.reporter) ORDER BY s.occurred_at DESC, s.id)
    FROM (SELECT * FROM found ORDER BY occurred_at DESC, id LIMIT least(greatest(coalesce(p_limit, 50), 1), 100) OFFSET greatest(coalesce(p_offset, 0), 0)) s), '[]'::jsonb)));
END $$;

CREATE FUNCTION becomuna_auth.behavior_incident(p_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE held incidents%ROWTYPE;
BEGIN
  SELECT * INTO held FROM incidents WHERE id = p_id AND category IS NOT NULL;
  IF held.id IS NULL OR becomuna_auth.care_own_child(held.person_id) THEN
    RAISE EXCEPTION 'student care access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_care_reader(held.operation_id, 'read_student_support');
  RETURN jsonb_build_object('incidentId', held.id, 'learnerId', held.person_id, 'occurredAt', held.occurred_at, 'category', held.category,
    'state', held.state, 'description', held.details->>'description', 'place', held.details->>'place',
    'earlier', (SELECT count(*) FROM incidents o WHERE o.person_id = held.person_id AND o.operation_id = held.operation_id
      AND o.category IS NOT NULL AND o.state <> 'closed' AND o.occurred_at < held.occurred_at),
    'guardians', becomuna_auth.care_guardians(held.person_id, '{}'::jsonb),
    'entries', coalesce((SELECT jsonb_agg(jsonb_build_object('entryId', x.id, 'recordedAt', x.created_at, 'kind', x.kind, 'action', x.action,
        'startsOn', x.starts_on, 'endsOn', x.ends_on, 'contactName', x.contact_name, 'method', x.method, 'outcome', x.outcome, 'note', x.note,
        'recordedByName', r.given_name || ' ' || r.family_name) ORDER BY x.created_at, x.id)
      FROM incident_entries x JOIN persons r ON r.id = x.recorded_by WHERE x.incident_id = held.id), '[]'::jsonb));
END $$;

-- Health alerts -------------------------------------------------------------

CREATE FUNCTION becomuna_auth.add_health_alert(p_session uuid, p_digest text, p_id uuid, p_operation uuid, p_learner uuid,
  p_kind text, p_name text, p_instructions text, p_severe boolean, p_desk boolean)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.care_writer(p_session, p_digest, p_operation, p_learner, 'write_student_health');
  v_request text := md5(jsonb_build_array(v_actor, p_operation, p_learner, p_kind, p_name, p_instructions, p_severe, p_desk)::text);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('care:' || p_id::text, 0));
  IF becomuna_auth.care_replayed((SELECT request_digest FROM health_alerts WHERE id = p_id), v_request) THEN RETURN p_id; END IF;
  INSERT INTO health_alerts(id, operation_id, learner_id, kind, name, instructions, severe, shown_at_desk, request_digest, recorded_by)
  VALUES (p_id, p_operation, p_learner, p_kind, btrim(p_name), nullif(btrim(coalesce(p_instructions, '')), ''), p_severe, p_desk, v_request, v_actor);
  PERFORM becomuna_auth.care_audit(p_session, v_actor, 'health_alert.added', 'health_alert', p_id, p_operation, p_learner);
  RETURN p_id;
END $$;

CREATE FUNCTION becomuna_auth.end_health_alert(p_session uuid, p_digest text, p_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE held health_alerts%ROWTYPE; v_actor uuid;
BEGIN
  SELECT * INTO held FROM health_alerts WHERE id = p_id FOR UPDATE;
  IF held.id IS NULL THEN RAISE EXCEPTION 'student care access denied' USING ERRCODE='insufficient_privilege'; END IF;
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, held.operation_id, NULL, NULL, 'write_student_health');
  IF held.ended_at IS NULL THEN
    UPDATE health_alerts SET ended_at = clock_timestamp(), ended_by = v_actor WHERE id = p_id;
    PERFORM becomuna_auth.care_audit(p_session, v_actor, 'health_alert.ended', 'health_alert', p_id, held.operation_id, held.learner_id);
  END IF;
  RETURN p_id;
END $$;

-- Immunizations -------------------------------------------------------------
-- The school enters its own state's list. A requirement is a published version
-- of a shared requirement, so a later change keeps what was true before.

CREATE FUNCTION becomuna_auth.immunization_requirement_rows(p_operation uuid)
RETURNS TABLE(requirement_id uuid, version_id uuid, title text, doses integer, from_grade integer, to_grade integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT r.id, v.id, r.title, (v.criteria->>'doses')::integer, (v.criteria->>'fromGrade')::integer, (v.criteria->>'toGrade')::integer
    FROM operations o JOIN requirements r ON r.owner_id = o.operator_id AND r.code LIKE 'immunization:' || o.id::text || ':%'
    JOIN requirement_versions v ON v.requirement_id = r.id AND v.state = 'published'
   WHERE o.id = p_operation
$$;

CREATE FUNCTION becomuna_auth.immunization_requirements(p_operation uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_care_reader(p_operation, 'read_student_health');
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('requirementId', q.requirement_id, 'title', q.title, 'doses', q.doses,
    'fromGrade', q.from_grade, 'toGrade', q.to_grade) ORDER BY q.title, q.requirement_id), '[]'::jsonb)
    FROM becomuna_auth.immunization_requirement_rows(p_operation) q);
END $$;

-- Grades are -1 for pre-kindergarten, 0 for kindergarten and 1 to 12.
CREATE FUNCTION becomuna_auth.save_immunization_requirement(p_session uuid, p_digest text, p_operation uuid, p_title text,
  p_doses integer, p_from integer, p_to integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_student_health');
  v_title text := regexp_replace(btrim(coalesce(p_title, '')), '\s+', ' ', 'g'); v_requirement uuid; v_owner uuid;
  v_code text := 'immunization:' || p_operation::text || ':' || md5(lower(v_title));
  v_criteria jsonb := jsonb_build_object('kind', 'immunization', 'doses', p_doses, 'fromGrade', p_from, 'toGrade', p_to);
BEGIN
  IF char_length(v_title) NOT BETWEEN 1 AND 120 OR p_doses IS NULL OR p_doses NOT BETWEEN 1 AND 10
    OR p_from NOT BETWEEN -1 AND 12 OR p_to NOT BETWEEN -1 AND 12 OR p_to < p_from THEN
    RAISE EXCEPTION 'immunization requirement is not valid' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('immunizations:' || p_operation::text, 0));
  SELECT operator_id INTO v_owner FROM operations WHERE id = p_operation;
  INSERT INTO requirements(id, owner_id, code, title) VALUES (gen_random_uuid(), v_owner, v_code, v_title) ON CONFLICT (owner_id, code) DO NOTHING;
  SELECT id INTO STRICT v_requirement FROM requirements WHERE owner_id = v_owner AND code = v_code;
  IF EXISTS (SELECT 1 FROM requirement_versions v WHERE v.requirement_id = v_requirement AND v.state = 'published' AND v.criteria = v_criteria) THEN
    RETURN v_requirement;
  END IF;
  UPDATE requirement_versions SET state = 'retired' WHERE requirement_id = v_requirement AND state = 'published';
  INSERT INTO requirement_versions(id, requirement_id, revision, criteria, state)
  SELECT gen_random_uuid(), v_requirement, coalesce(max(v.revision), 0) + 1, v_criteria, 'published' FROM requirement_versions v WHERE v.requirement_id = v_requirement;
  PERFORM becomuna_auth.care_audit(p_session, v_actor, 'immunization_requirement.saved', 'requirement', v_requirement, p_operation, NULL);
  RETURN v_requirement;
END $$;

CREATE FUNCTION becomuna_auth.retire_immunization_requirement(p_session uuid, p_digest text, p_operation uuid, p_requirement uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_student_health');
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('immunizations:' || p_operation::text, 0));
  IF NOT EXISTS (SELECT 1 FROM requirements r JOIN operations o ON o.operator_id = r.owner_id
      WHERE r.id = p_requirement AND o.id = p_operation AND r.code LIKE 'immunization:' || p_operation::text || ':%') THEN
    RAISE EXCEPTION 'student care access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  UPDATE requirement_versions SET state = 'retired' WHERE requirement_id = p_requirement AND state = 'published';
  IF FOUND THEN
    PERFORM becomuna_auth.care_audit(p_session, v_actor, 'immunization_requirement.retired', 'requirement', p_requirement, p_operation, NULL);
  END IF;
  RETURN p_requirement;
END $$;

CREATE FUNCTION becomuna_auth.record_immunization(p_session uuid, p_digest text, p_id uuid, p_operation uuid, p_learner uuid, p_requirement uuid,
  p_doses date[], p_exemption text, p_exempt_until date, p_due date)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.care_writer(p_session, p_digest, p_operation, p_learner, 'write_student_health');
  v_doses date[] := coalesce((SELECT array_agg(DISTINCT x ORDER BY x) FROM unnest(p_doses) x), '{}');
  v_request text := md5(jsonb_build_array(v_actor, p_operation, p_learner, p_requirement, v_doses, p_exemption, p_exempt_until, p_due)::text);
  v_today date := (clock_timestamp() AT TIME ZONE becomuna_auth.school_office_timezone(p_operation))::date; v_version uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('immunization:' || p_operation::text || p_learner::text, 0));
  IF becomuna_auth.care_replayed((SELECT request_digest FROM health_compliance_records WHERE id = p_id), v_request) THEN RETURN p_id; END IF;
  SELECT q.version_id INTO v_version FROM becomuna_auth.immunization_requirement_rows(p_operation) q WHERE q.requirement_id = p_requirement;
  IF v_version IS NULL THEN
    RAISE EXCEPTION 'student care access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  IF cardinality(v_doses) > 10 OR cardinality(v_doses) <> cardinality(coalesce(p_doses, '{}'))
    OR EXISTS (SELECT 1 FROM unnest(v_doses) x WHERE x > v_today OR x < v_today - 36525)
    OR (p_exempt_until IS NOT NULL AND (p_exemption IS NULL OR p_exempt_until < v_today))
    OR (p_due IS NOT NULL AND (p_due < v_today OR p_exemption IS NOT NULL)) THEN
    RAISE EXCEPTION 'immunization record is not valid' USING ERRCODE='check_violation';
  END IF;
  -- One current answer for each student and requirement; earlier ones stay.
  UPDATE health_compliance_records h SET superseded_at = clock_timestamp() FROM requirement_versions v
   WHERE v.id = h.requirement_version_id AND v.requirement_id = p_requirement AND h.person_id = p_learner
     AND h.operation_id = p_operation AND h.superseded_at IS NULL;
  INSERT INTO health_compliance_records(id, person_id, operation_id, requirement_version_id, reviewer_id, state, due_on, expires_on, reviewed_at,
    dose_dates, exemption, request_digest)
  VALUES (p_id, p_learner, p_operation, v_version, v_actor, 'verified', p_due, p_exempt_until, clock_timestamp(),
    ARRAY(SELECT to_char(x, 'YYYY-MM-DD') FROM unnest(v_doses) x ORDER BY x), p_exemption, v_request);
  PERFORM becomuna_auth.care_audit(p_session, v_actor, 'immunization.recorded', 'health_compliance_record', p_id, p_operation, p_learner);
  RETURN p_id;
END $$;

-- Where each enrolled student stands on each requirement for their grade. A
-- student whose grade is unknown is held to every requirement, not to none.
CREATE FUNCTION becomuna_auth.immunization_rows(p_operation uuid)
RETURNS TABLE(learner_id uuid, requirement_id uuid, title text, doses_needed integer, dose_dates text[], exemption text,
  exempt_until date, due_on date, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH today AS (SELECT (now() AT TIME ZONE becomuna_auth.school_office_timezone(p_operation))::date AS d)
  SELECT l.learner_id, q.requirement_id, q.title, q.doses, coalesce(h.dose_dates, '{}'), h.exemption, h.expires_on, h.due_on,
    CASE WHEN cardinality(h.dose_dates) >= q.doses THEN 'met'
      WHEN h.exemption IS NOT NULL AND (h.expires_on IS NULL OR h.expires_on >= t.d) THEN 'exempt'
      WHEN h.due_on >= t.d THEN 'due' ELSE 'missing' END
    FROM today t CROSS JOIN becomuna_auth.care_learners(p_operation) l
    JOIN becomuna_auth.immunization_requirement_rows(p_operation) q
      ON becomuna_auth.program_grade_number(l.grade_level) IS NULL
        OR becomuna_auth.program_grade_number(l.grade_level) BETWEEN coalesce(q.from_grade, -1) AND coalesce(q.to_grade, 12)
    LEFT JOIN (SELECT c.*, v.requirement_id FROM health_compliance_records c JOIN requirement_versions v ON v.id = c.requirement_version_id
      WHERE c.operation_id = p_operation AND c.superseded_at IS NULL) h
      ON h.person_id = l.learner_id AND h.requirement_id = q.requirement_id
$$;

-- Medication ----------------------------------------------------------------

CREATE FUNCTION becomuna_auth.permit_medication(p_session uuid, p_digest text, p_id uuid, p_operation uuid, p_learner uuid, p_medicine text,
  p_dose text, p_instructions text, p_prescriber text, p_guardian uuid, p_signed_by text, p_from date, p_until date, p_hours integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.care_writer(p_session, p_digest, p_operation, p_learner, 'write_student_health');
  v_zone text := becomuna_auth.school_office_timezone(p_operation); v_today date := (clock_timestamp() AT TIME ZONE v_zone)::date;
  v_signed text := nullif(btrim(coalesce(p_signed_by, '')), '');
  v_request text := md5(jsonb_build_array(v_actor, p_operation, p_learner, p_medicine, p_dose, p_instructions, p_prescriber, p_guardian,
    p_signed_by, p_from, p_until, p_hours)::text);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('care:' || p_id::text, 0));
  IF becomuna_auth.care_replayed((SELECT request_digest FROM medication_authorizations WHERE id = p_id), v_request) THEN RETURN p_id; END IF;
  IF p_guardian IS NOT NULL THEN
    SELECT p.given_name || ' ' || p.family_name INTO v_signed FROM persons p WHERE p.id = p_guardian
      AND EXISTS (SELECT 1 FROM jsonb_array_elements(becomuna_auth.care_guardians(p_learner, '{"health":true}'::jsonb)) g
        WHERE g->>'personId' = p_guardian::text);
  END IF;
  IF v_signed IS NULL THEN
    RAISE EXCEPTION 'medication needs a guardian permission' USING ERRCODE='check_violation';
  END IF;
  IF char_length(btrim(coalesce(p_medicine, ''))) NOT BETWEEN 1 AND 120 OR char_length(btrim(coalesce(p_dose, ''))) NOT BETWEEN 1 AND 120
    OR char_length(btrim(coalesce(p_instructions, ''))) NOT BETWEEN 1 AND 1000 OR char_length(coalesce(p_prescriber, '')) > 200
    OR char_length(v_signed) > 200 OR p_from IS NULL OR p_from < v_today - 400 OR p_from > v_today + 400
    OR p_until IS NULL OR p_until < p_from OR p_until < v_today OR p_until > p_from + 400 OR p_hours NOT BETWEEN 1 AND 168 THEN
    RAISE EXCEPTION 'medication permission is not valid' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO medication_authorizations(id, person_id, details, valid_from, valid_to, operation_id, permitted_by, signed_by_name,
    min_hours_between, recorded_by, request_digest)
  VALUES (p_id, p_learner, jsonb_strip_nulls(jsonb_build_object('medicine', btrim(p_medicine), 'dose', btrim(p_dose),
      'instructions', btrim(p_instructions), 'prescriber', nullif(btrim(coalesce(p_prescriber, '')), ''))),
    p_from::timestamp AT TIME ZONE v_zone, (p_until + 1)::timestamp AT TIME ZONE v_zone, p_operation, p_guardian, v_signed, p_hours, v_actor, v_request);
  PERFORM becomuna_auth.care_audit(p_session, v_actor, 'medication.permitted', 'medication_authorization', p_id, p_operation, p_learner);
  RETURN p_id;
END $$;

CREATE FUNCTION becomuna_auth.medication_writer(p_session uuid, p_digest text, p_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_operation uuid;
BEGIN
  SELECT operation_id INTO v_operation FROM medication_authorizations WHERE id = p_id FOR UPDATE;
  IF v_operation IS NULL THEN RAISE EXCEPTION 'student care access denied' USING ERRCODE='insufficient_privilege'; END IF;
  RETURN becomuna_auth.require_operation_actor(p_session, p_digest, v_operation, NULL, NULL, 'write_student_health');
END $$;

CREATE FUNCTION becomuna_auth.end_medication(p_session uuid, p_digest text, p_id uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.medication_writer(p_session, p_digest, p_id); held medication_authorizations%ROWTYPE;
BEGIN
  SELECT * INTO held FROM medication_authorizations WHERE id = p_id;
  IF held.ended_at IS NULL THEN
    UPDATE medication_authorizations SET ended_at = clock_timestamp(), ended_by = v_actor WHERE id = p_id;
    PERFORM becomuna_auth.care_audit(p_session, v_actor, 'medication.ended', 'medication_authorization', p_id, held.operation_id, held.person_id);
  END IF;
  RETURN p_id;
END $$;

CREATE FUNCTION becomuna_auth.record_medication_dose(p_session uuid, p_digest text, p_id uuid, p_authorization uuid, p_at timestamptz,
  p_outcome text, p_note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.medication_writer(p_session, p_digest, p_authorization); held medication_authorizations%ROWTYPE;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_request text := md5(jsonb_build_array(v_actor, p_authorization, p_at, p_outcome, p_note)::text);
BEGIN
  IF becomuna_auth.care_replayed((SELECT request_digest FROM medication_administrations WHERE id = p_id), v_request) THEN RETURN p_id; END IF;
  SELECT * INTO held FROM medication_authorizations WHERE id = p_authorization;
  IF p_at IS NULL OR p_at > clock_timestamp() + interval '1 minute' OR p_at < clock_timestamp() - interval '7 days'
    OR p_outcome IS NULL OR p_outcome NOT IN ('given', 'refused', 'missed') OR char_length(v_note) > 500
    OR (p_outcome <> 'given' AND v_note IS NULL) THEN
    RAISE EXCEPTION 'medication dose is not valid' USING ERRCODE='check_violation';
  END IF;
  -- What was given is the fact; but nobody gives a dose without permission.
  IF p_at < held.valid_from OR p_at >= held.valid_to OR p_at > held.ended_at THEN
    RAISE EXCEPTION 'medication permission does not cover this time' USING ERRCODE='check_violation';
  END IF;
  IF p_outcome = 'given' AND EXISTS (SELECT 1 FROM medication_administrations a WHERE a.authorization_id = p_authorization
      AND a.outcome = 'given' AND a.removed_at IS NULL
      AND abs(extract(epoch FROM a.administered_at - p_at)) < coalesce(held.min_hours_between * 3600, 60)) THEN
    RAISE EXCEPTION 'medication dose is too soon' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO medication_administrations(id, authorization_id, actor_id, administered_at, details, outcome, request_digest)
  VALUES (p_id, p_authorization, v_actor, p_at, jsonb_strip_nulls(jsonb_build_object('note', v_note)), p_outcome, v_request);
  PERFORM becomuna_auth.care_audit(p_session, v_actor, 'medication.dose_recorded', 'medication_administration', p_id, held.operation_id, held.person_id);
  RETURN p_id;
END $$;

CREATE FUNCTION becomuna_auth.remove_medication_dose(p_session uuid, p_digest text, p_id uuid, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE held medication_administrations%ROWTYPE; v_actor uuid; v_reason text := btrim(coalesce(p_reason, ''));
BEGIN
  SELECT * INTO held FROM medication_administrations WHERE id = p_id;
  IF held.id IS NULL THEN RAISE EXCEPTION 'student care access denied' USING ERRCODE='insufficient_privilege'; END IF;
  v_actor := becomuna_auth.medication_writer(p_session, p_digest, held.authorization_id);
  IF char_length(v_reason) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'medication dose is not valid' USING ERRCODE='check_violation';
  END IF;
  UPDATE medication_administrations SET removed_at = clock_timestamp(), removed_by = v_actor, removal_reason = v_reason
   WHERE id = p_id AND removed_at IS NULL;
  IF FOUND THEN
    PERFORM becomuna_auth.care_audit(p_session, v_actor, 'medication.dose_removed', 'medication_administration', p_id,
      (SELECT operation_id FROM medication_authorizations WHERE id = held.authorization_id),
      (SELECT person_id FROM medication_authorizations WHERE id = held.authorization_id));
  END IF;
  RETURN p_id;
END $$;

-- Reads ---------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.student_health_list(p_operation uuid, p_view text, p_search text, p_limit integer, p_offset integer)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_care_reader(p_operation, 'read_student_health');
  RETURN (WITH shots AS (
    SELECT i.learner_id, count(*) FILTER (WHERE i.status = 'missing') AS missing, count(*) FILTER (WHERE i.status = 'due') AS due,
      min(i.due_on) FILTER (WHERE i.status = 'due') AS next_due,
      array_agg(i.title ORDER BY i.title) FILTER (WHERE i.status IN ('missing', 'due')) AS titles
      FROM becomuna_auth.immunization_rows(p_operation) i GROUP BY i.learner_id
  ), rows AS (
    SELECT l.*, coalesce(s.missing, 0) AS missing, coalesce(s.due, 0) AS due, s.next_due, s.titles,
      (SELECT count(*) FROM health_alerts a WHERE a.operation_id = p_operation AND a.learner_id = l.learner_id AND a.ended_at IS NULL) AS alerts,
      (SELECT count(*) FROM medication_authorizations m WHERE m.operation_id = p_operation AND m.person_id = l.learner_id
        AND m.ended_at IS NULL AND m.valid_from <= now() AND m.valid_to > now()) AS medications
      FROM becomuna_auth.care_learners(p_operation) l LEFT JOIN shots s ON s.learner_id = l.learner_id
  ), found AS (
    SELECT * FROM rows r WHERE strpos(lower(r.given_name || ' ' || r.family_name), lower(btrim(coalesce(p_search, '')))) > 0
      AND CASE p_view WHEN 'missing' THEN r.missing > 0 WHEN 'due' THEN r.due > 0 WHEN 'alerts' THEN r.alerts > 0
        WHEN 'medication' THEN r.medications > 0 ELSE true END
  ) SELECT jsonb_build_object('total', (SELECT count(*) FROM found), 'enrolled', (SELECT count(*) FROM rows),
      'missing', (SELECT count(*) FROM rows WHERE missing > 0), 'due', (SELECT count(*) FROM rows WHERE due > 0 AND missing = 0),
      'items', coalesce((SELECT jsonb_agg(jsonb_build_object('learnerId', s.learner_id, 'givenName', s.given_name, 'familyName', s.family_name,
        'gradeLevel', s.grade_level, 'missing', s.missing, 'due', s.due, 'nextDueOn', s.next_due, 'needed', coalesce(to_jsonb(s.titles), '[]'::jsonb),
        'alerts', s.alerts, 'medications', s.medications) ORDER BY s.family_name, s.given_name, s.learner_id)
      FROM (SELECT * FROM found ORDER BY family_name, given_name, learner_id
        LIMIT least(greatest(coalesce(p_limit, 50), 1), 100) OFFSET greatest(coalesce(p_offset, 0), 0)) s), '[]'::jsonb)));
END $$;

CREATE FUNCTION becomuna_auth.student_health_record(p_operation uuid, p_learner uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT jsonb_build_object(
    'alerts', coalesce((SELECT jsonb_agg(jsonb_build_object('alertId', a.id, 'kind', a.kind, 'name', a.name, 'instructions', a.instructions,
        'severe', a.severe, 'shownAtDesk', a.shown_at_desk) ORDER BY a.severe DESC, a.name, a.id)
      FROM health_alerts a WHERE a.operation_id = p_operation AND a.learner_id = p_learner AND a.ended_at IS NULL), '[]'::jsonb),
    'immunizations', coalesce((SELECT jsonb_agg(jsonb_build_object('requirementId', i.requirement_id, 'title', i.title, 'dosesNeeded', i.doses_needed,
        'doseDates', to_jsonb(i.dose_dates), 'exemption', i.exemption, 'exemptUntil', i.exempt_until, 'dueOn', i.due_on, 'status', i.status)
        ORDER BY i.title, i.requirement_id)
      FROM becomuna_auth.immunization_rows(p_operation) i WHERE i.learner_id = p_learner), '[]'::jsonb),
    'medications', coalesce((SELECT jsonb_agg(jsonb_build_object('medicationId', m.id, 'medicine', m.details->>'medicine', 'dose', m.details->>'dose',
        'instructions', m.details->>'instructions', 'prescriber', m.details->>'prescriber', 'signedByName', m.signed_by_name,
        'startsOn', (m.valid_from AT TIME ZONE z.zone)::date, 'endsOn', (m.valid_to AT TIME ZONE z.zone)::date - 1,
        'minHoursBetween', m.min_hours_between,
        'state', CASE WHEN m.ended_at IS NOT NULL THEN 'stopped' WHEN m.valid_to <= now() THEN 'expired' WHEN m.valid_from > now() THEN 'upcoming' ELSE 'current' END,
        'doses', coalesce((SELECT jsonb_agg(jsonb_build_object('doseId', a.id, 'at', a.administered_at, 'outcome', a.outcome,
            'note', a.details->>'note', 'recordedByName', r.given_name || ' ' || r.family_name) ORDER BY a.administered_at DESC, a.id)
          FROM (SELECT * FROM medication_administrations x WHERE x.authorization_id = m.id AND x.removed_at IS NULL
            ORDER BY x.administered_at DESC, x.id LIMIT 30) a JOIN persons r ON r.id = a.actor_id), '[]'::jsonb))
        ORDER BY (m.ended_at IS NULL AND m.valid_to > now()) DESC, m.created_at DESC, m.id)
      FROM medication_authorizations m WHERE m.operation_id = p_operation AND m.person_id = p_learner), '[]'::jsonb))
    FROM (SELECT becomuna_auth.school_office_timezone(p_operation) AS zone) z
$$;

CREATE FUNCTION becomuna_auth.student_health(p_operation uuid, p_learner uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_learner record;
BEGIN
  PERFORM becomuna_auth.require_care_reader(p_operation, 'read_student_health');
  SELECT * INTO v_learner FROM becomuna_auth.care_learners(p_operation) l WHERE l.learner_id = p_learner;
  IF v_learner.learner_id IS NULL THEN RAISE EXCEPTION 'student care access denied' USING ERRCODE='insufficient_privilege'; END IF;
  RETURN becomuna_auth.student_health_record(p_operation, p_learner) || jsonb_build_object('learnerId', p_learner,
    'givenName', v_learner.given_name, 'familyName', v_learner.family_name, 'gradeLevel', v_learner.grade_level,
    'timezone', becomuna_auth.school_office_timezone(p_operation),
    'guardians', becomuna_auth.care_guardians(p_learner, '{"health":true}'::jsonb));
END $$;

-- What each school holds about a child, for a guardian whose authority covers
-- health. Read only.
CREATE FUNCTION becomuna_auth.my_student_health(p_session uuid, p_digest text, p_learner uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  IF NOT EXISTS (SELECT 1 FROM guardian_authorities g WHERE g.guardian_id = v_actor AND g.dependent_id = p_learner AND g.revoked_at IS NULL
      AND g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now()) AND g.scope @> '{"health":true}'::jsonb) THEN
    RAISE EXCEPTION 'student care access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN (SELECT coalesce(jsonb_agg(becomuna_auth.student_health_record(o.id, p_learner)
      || jsonb_build_object('operationId', o.id, 'operationName', o.name, 'timezone', becomuna_auth.school_office_timezone(o.id)) ORDER BY o.name, o.id), '[]'::jsonb)
    FROM operations o WHERE o.status = 'active' AND EXISTS (SELECT 1 FROM enrollments e JOIN deployments d ON d.id = e.deployment_id
      WHERE e.person_id = p_learner AND e.state = 'active' AND d.operation_id = o.id));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.school_office_student(p_operation uuid, p_enrollment uuid, p_date date)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_card jsonb := becomuna_auth.school_office_student_day(p_operation, p_enrollment, p_date);
  v_day date := becomuna_auth.school_office_date(p_operation, p_date); v_learner uuid;
BEGIN
  SELECT e.person_id INTO v_learner FROM enrollments e WHERE e.id = p_enrollment;
  RETURN v_card || jsonb_build_object(
    -- Only what health staff chose to show the desk: a name and what to do.
    'healthAlerts', coalesce((SELECT jsonb_agg(jsonb_build_object('alertId', a.id, 'kind', a.kind, 'name', a.name,
        'instructions', a.instructions, 'severe', a.severe) ORDER BY a.severe DESC, a.name, a.id)
      FROM health_alerts a WHERE a.operation_id = p_operation AND a.learner_id = v_learner AND a.shown_at_desk
        AND a.ended_at IS NULL), '[]'::jsonb),
    'emergencyContacts', becomuna_auth.emergency_contact_list(p_operation, v_learner, NULL),
    'households', coalesce((SELECT jsonb_agg(jsonb_build_object('householdId', h.id, 'name', h.name, 'address', h.address,
        'phone', h.phone, 'members', (SELECT jsonb_agg(jsonb_build_object('personId', p.id, 'givenName', p.given_name,
          'familyName', p.family_name) ORDER BY p.family_name, p.given_name, p.id) FROM household_memberships o
          JOIN persons p ON p.id = o.person_id WHERE o.household_id = h.id AND o.valid_to IS NULL)) ORDER BY h.name, h.id)
      FROM household_memberships m JOIN households h ON h.id = m.household_id AND h.operation_id = p_operation
      WHERE m.person_id = v_learner AND m.valid_to IS NULL), '[]'::jsonb),
    'siblings', coalesce((SELECT jsonb_agg(jsonb_build_object('enrollmentId', r.enrollment_id, 'givenName', r.given_name,
        'familyName', r.family_name, 'gradeLevel', r.grade_level, 'status', r.status,
        -- Which of this student's collectors may also take the sibling.
        'release', coalesce((SELECT jsonb_agg(jsonb_build_object('authorizationId', mine.authorization_id,
            'siblingAuthorizationId', theirs.authorization_id))
          FROM becomuna_auth.school_office_collectors(v_learner) mine
          JOIN pickup_authorizations a ON a.id = mine.authorization_id
          JOIN LATERAL (SELECT c.authorization_id FROM becomuna_auth.school_office_collectors(r.learner_id) c
            JOIN pickup_authorizations b ON b.id = c.authorization_id AND b.collector_id = a.collector_id LIMIT 1) theirs ON true),
          '[]'::jsonb)) ORDER BY r.given_name, r.family_name, r.enrollment_id)
      FROM becomuna_auth.school_office_rows(p_operation, v_day) r
      WHERE r.learner_id <> v_learner AND (becomuna_auth.shares_guardian(v_learner, r.learner_id)
        OR becomuna_auth.shares_household(p_operation, v_learner, r.learner_id))), '[]'::jsonb),
    'contacts', coalesce((SELECT jsonb_agg(c.item || jsonb_build_object('emergencyContactName',
        (SELECT ec.given_name || ' ' || ec.family_name FROM absence_contacts a JOIN emergency_contacts ec
          ON ec.id = a.emergency_contact_id WHERE a.id = (c.item->>'contactId')::uuid)) ORDER BY c.n)
      FROM jsonb_array_elements(v_card->'contacts') WITH ORDINALITY c(item, n)), '[]'::jsonb));
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.require_care_reader(uuid, text),
  becomuna_auth.care_learners(uuid),
  becomuna_auth.care_writer(uuid, text, uuid, uuid, text),
  becomuna_auth.care_replayed(text, text),
  becomuna_auth.care_audit(uuid, uuid, text, text, uuid, uuid, uuid),
  becomuna_auth.care_own_child(uuid),
  becomuna_auth.care_guardians(uuid, jsonb),
  becomuna_auth.behavior_students(uuid, text),
  becomuna_auth.record_behavior_incident(uuid, text, uuid, uuid, uuid, timestamptz, text, text, text),
  becomuna_auth.behavior_incident_writer(uuid, text, uuid),
  becomuna_auth.add_incident_entry(uuid, text, uuid, uuid, text, text, date, date, text, text, text, text),
  becomuna_auth.finish_behavior_incident(uuid, text, uuid, text, text),
  becomuna_auth.behavior_incidents(uuid, text, text, integer, integer),
  becomuna_auth.behavior_incident(uuid),
  becomuna_auth.add_health_alert(uuid, text, uuid, uuid, uuid, text, text, text, boolean, boolean),
  becomuna_auth.end_health_alert(uuid, text, uuid),
  becomuna_auth.immunization_requirement_rows(uuid),
  becomuna_auth.immunization_requirements(uuid),
  becomuna_auth.save_immunization_requirement(uuid, text, uuid, text, integer, integer, integer),
  becomuna_auth.retire_immunization_requirement(uuid, text, uuid, uuid),
  becomuna_auth.record_immunization(uuid, text, uuid, uuid, uuid, uuid, date[], text, date, date),
  becomuna_auth.immunization_rows(uuid),
  becomuna_auth.permit_medication(uuid, text, uuid, uuid, uuid, text, text, text, text, uuid, text, date, date, integer),
  becomuna_auth.medication_writer(uuid, text, uuid),
  becomuna_auth.end_medication(uuid, text, uuid),
  becomuna_auth.record_medication_dose(uuid, text, uuid, uuid, timestamptz, text, text),
  becomuna_auth.remove_medication_dose(uuid, text, uuid, text),
  becomuna_auth.student_health_list(uuid, text, text, integer, integer),
  becomuna_auth.student_health_record(uuid, uuid),
  becomuna_auth.student_health(uuid, uuid),
  becomuna_auth.my_student_health(uuid, text, uuid)
  FROM PUBLIC, becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.behavior_students(uuid, text),
  becomuna_auth.record_behavior_incident(uuid, text, uuid, uuid, uuid, timestamptz, text, text, text),
  becomuna_auth.add_incident_entry(uuid, text, uuid, uuid, text, text, date, date, text, text, text, text),
  becomuna_auth.finish_behavior_incident(uuid, text, uuid, text, text),
  becomuna_auth.behavior_incidents(uuid, text, text, integer, integer),
  becomuna_auth.behavior_incident(uuid),
  becomuna_auth.add_health_alert(uuid, text, uuid, uuid, uuid, text, text, text, boolean, boolean),
  becomuna_auth.end_health_alert(uuid, text, uuid),
  becomuna_auth.immunization_requirements(uuid),
  becomuna_auth.save_immunization_requirement(uuid, text, uuid, text, integer, integer, integer),
  becomuna_auth.retire_immunization_requirement(uuid, text, uuid, uuid),
  becomuna_auth.record_immunization(uuid, text, uuid, uuid, uuid, uuid, date[], text, date, date),
  becomuna_auth.permit_medication(uuid, text, uuid, uuid, uuid, text, text, text, text, uuid, text, date, date, integer),
  becomuna_auth.end_medication(uuid, text, uuid),
  becomuna_auth.record_medication_dose(uuid, text, uuid, uuid, timestamptz, text, text),
  becomuna_auth.remove_medication_dose(uuid, text, uuid, text),
  becomuna_auth.student_health_list(uuid, text, text, integer, integer),
  becomuna_auth.student_health(uuid, uuid),
  becomuna_auth.my_student_health(uuid, text, uuid)
  TO becomuna_app;
