-- Attendance by the people who hold the session.
--
-- A teacher, instructor or facilitator on a session's staff records attendance
-- for the learners in it, while they are still assigned to the class, until 96
-- hours after it ends. Until now this needed a separate grant for each learner
-- that no teaching role could hold. The office (whoever may write attendance
-- for the class: registrar, administrator or site leader) may correct it at any
-- time. A facilitated session still needs its exact run and a reason.
--
-- Changes no rows but the room facilitator role, which gains the permission to
-- open, run and finish the sessions it is on the staff of. Every command that
-- reads that permission also requires a place on the session's or class's staff.
-- A new school also gets its calendar when its first class needs one, and
-- an organization administrator can book a room.

-- What the caller may do with a session's attendance. Every attendance read
-- and command decides by this. For staff the run is the one they host.
CREATE FUNCTION becomuna_auth.session_attendance_access(p_occurrence uuid)
RETURNS TABLE(staff boolean, office boolean, facilitated boolean, run_id uuid, ended_at timestamptz,
  closes_at timestamptz, may_record boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH held AS MATERIALIZED (
    SELECT cs.id,cs.state,cs.delivery_mode='facilitated' AS facilitated,
      coalesce(cs.actual_end,ev.ends_at) AS planned_end,
      becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'manage_delivery')
        AND EXISTS (SELECT 1 FROM session_staff ss
          JOIN class_staff_assignments a ON a.class_id=c.id AND a.person_id=ss.person_id
            AND a.role IN ('teacher','instructor','facilitator') AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now())
          WHERE ss.session_id=cs.id AND ss.person_id=becomuna_auth.actor()
            AND ss.role IN ('teacher','instructor','facilitator')) AS staff,
      becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_attendance') AS office
    FROM class_sessions cs JOIN calendar_events ev ON ev.id=cs.event_id
    JOIN classes c ON c.id=cs.class_id JOIN deployments d ON d.id=c.deployment_id
    WHERE cs.id=p_occurrence
  ), decided AS (
    SELECT h.*,r.id AS run_id,
      CASE WHEN h.facilitated THEN r.ended ELSE h.planned_end END AS ended_at
    FROM held h LEFT JOIN LATERAL (
      SELECT run.id,
        least(coalesce(run.ended_at,run.started_at+interval '8 hours'),run.started_at+interval '8 hours') AS ended
      FROM session_delivery_runs run
      WHERE h.facilitated AND run.session_id=h.id AND run.delivery_mode='facilitated'
        AND (h.office OR run.facilitator_id=becomuna_auth.actor())
        AND run.state IN ('running','ended') AND run.started_at<=now()
      ORDER BY run.started_at DESC,run.id LIMIT 1
    ) r ON true
  )
  SELECT x.staff,x.office,x.facilitated,x.run_id,x.ended_at,x.ended_at+interval '96 hours',
    x.state IN ('in_progress','completed') AND (NOT x.facilitated OR x.run_id IS NOT NULL)
      AND (x.office OR (x.staff AND now()<x.ended_at+interval '96 hours'))
  FROM decided x
$$;
REVOKE ALL ON FUNCTION becomuna_auth.session_attendance_access(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.session_attendance_verification_context(p_occurrence uuid)
RETURNS TABLE(requires_verification boolean, run_id uuid, closes_at timestamptz, verification_open boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH named AS MATERIALIZED (
    SELECT cs.id,d.operation_id
    FROM class_sessions cs JOIN classes c ON c.id=cs.class_id JOIN deployments d ON d.id=c.deployment_id
    WHERE cs.id=p_occurrence
  )
  SELECT a.facilitated,a.run_id,CASE WHEN NOT a.office THEN a.closes_at END,a.may_record
  FROM named n CROSS JOIN LATERAL becomuna_auth.session_attendance_access(n.id) a
  WHERE becomuna_auth.require_workspace_operation(n.operation_id)=n.operation_id AND (a.staff OR a.office)
$$;

-- One session for the people on its staff, whatever way it is taught.
CREATE FUNCTION becomuna_auth.my_staffed_session(p_occurrence uuid)
RETURNS TABLE(session_id uuid,class_id uuid,run_id uuid,state text,title text,
  starts_at timestamptz,ends_at timestamptz,actual_start timestamptz,actual_end timestamptz,
  operation_id uuid,site_id uuid,delivery_mode text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT s.id,s.class_id,r.id,s.state,e.title,e.starts_at,e.ends_at,s.actual_start,s.actual_end,
    scope.operation_id,scope.site_id,s.delivery_mode
  FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id
  CROSS JOIN LATERAL becomuna_auth.instruction_resource_scope('occurrence',s.id) scope
  LEFT JOIN LATERAL (
    SELECT run.id FROM session_delivery_runs run WHERE run.session_id=s.id
    ORDER BY run.started_at DESC NULLS LAST,run.id DESC LIMIT 1
  ) r ON true
  WHERE s.id=p_occurrence AND EXISTS (SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id
    AND ss.person_id=becomuna_auth.actor() AND ss.role IN ('teacher','instructor','facilitator'))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_staffed_session(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_staffed_session(uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.record_attendance(
 p_session uuid,p_token_digest text,p_participant uuid,p_revision uuid,
 p_expected_head uuid,p_state text,p_run uuid,p_reason text,p_site uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
 v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_token_digest);
 ce class_enrollments%ROWTYPE; sp session_participants%ROWTYPE;
 cs class_sessions%ROWTYPE; prior session_attendance%ROWTYPE;
 existing session_attendance%ROWTYPE; access record;
 receipt audit_events%ROWTYPE; v_now timestamptz:=clock_timestamp();
 reason_text text:=nullif(btrim(p_reason),''); audit_key uuid;
BEGIN
 IF p_revision IS NULL OR p_state IS NULL OR p_state NOT IN ('present','absent','late','excused','partial')
 THEN RAISE EXCEPTION 'invalid session attendance decision' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO sp FROM session_participants WHERE id=p_participant FOR UPDATE;
 SELECT * INTO ce FROM class_enrollments WHERE id=sp.class_enrollment_id;
 SELECT * INTO cs FROM class_sessions WHERE id=sp.session_id;
 SELECT * INTO access FROM becomuna_auth.session_attendance_access(sp.session_id);
 -- Nobody records their own attendance.
 IF ce.id IS NULL OR ce.person_id=v_actor OR NOT coalesce(access.staff OR access.office,false)
 THEN RAISE EXCEPTION 'attendance command not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_workspace_operation(ce.operation_id);
 IF p_site IS NOT NULL AND (
   (NOT access.staff AND NOT becomuna_auth.site_attendance_authorized(
     ce.operation_id,p_site,ce.deployment_id,ce.class_id,ce.person_id,'write_attendance'))
   OR NOT EXISTS(SELECT 1 FROM resource_reservations rr JOIN spaces s ON s.id=rr.space_id
     WHERE rr.event_id=cs.event_id AND rr.state IN ('confirmed','released') AND s.site_id=p_site AND s.kind<>'virtual')
   OR EXISTS(SELECT 1 FROM resource_reservations rr JOIN spaces s ON s.id=rr.space_id
     WHERE rr.event_id=cs.event_id AND rr.state IN ('confirmed','released') AND s.site_id<>p_site)
 ) THEN RAISE EXCEPTION 'attendance outside authorized site' USING ERRCODE='insufficient_privilege'; END IF;
 IF access.facilitated THEN
   IF p_run IS NULL OR access.run_id IS DISTINCT FROM p_run
   THEN RAISE EXCEPTION 'exact facilitated run and host required' USING ERRCODE='insufficient_privilege'; END IF;
   IF reason_text IS NULL OR length(reason_text)>2000
   THEN RAISE EXCEPTION 'independent verification explanation required' USING ERRCODE='check_violation'; END IF;
 ELSIF p_run IS NOT NULL THEN
   RAISE EXCEPTION 'exact facilitated run and host required' USING ERRCODE='insufficient_privilege';
 ELSIF reason_text IS NOT NULL THEN
   RAISE EXCEPTION 'verification explanation requires an exact run' USING ERRCODE='check_violation';
 END IF;
 audit_key:=md5('session-attendance-verification:'||p_revision::text)::uuid;
 SELECT * INTO existing FROM session_attendance WHERE id=p_revision;
 IF FOUND THEN
   IF existing.participant_id<>p_participant OR existing.recorded_by<>v_actor OR existing.state<>p_state
      OR existing.supersedes_id IS DISTINCT FROM p_expected_head
   THEN RAISE EXCEPTION 'session attendance replay conflict' USING ERRCODE='unique_violation'; END IF;
   SELECT * INTO receipt FROM audit_events WHERE id=audit_key;
   IF p_run IS NOT NULL AND (receipt.id IS NULL OR receipt.details->>'runId' IS DISTINCT FROM p_run::text
      OR receipt.details->>'explanation' IS DISTINCT FROM reason_text)
   THEN RAISE EXCEPTION 'verification replay conflict' USING ERRCODE='unique_violation'; END IF;
   RETURN existing.id;
 END IF;
 IF cs.state NOT IN ('in_progress','completed')
 THEN RAISE EXCEPTION 'attendance requires open or completed session' USING ERRCODE='check_violation'; END IF;
 IF NOT access.may_record
 THEN RAISE EXCEPTION 'attendance window closed' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO prior FROM session_attendance WHERE participant_id=sp.id AND is_current FOR UPDATE;
 IF prior.id IS DISTINCT FROM p_expected_head
 THEN RAISE EXCEPTION 'attendance revision conflict' USING ERRCODE='serialization_failure'; END IF;
 IF prior.id IS NOT NULL THEN UPDATE session_attendance SET is_current=false WHERE id=prior.id; END IF;
 INSERT INTO session_attendance(id,participant_id,recorded_by,state,observed_at,supersedes_id,is_current)
 VALUES(p_revision,p_participant,v_actor,p_state,v_now,prior.id,true);
 IF p_run IS NOT NULL THEN
   INSERT INTO audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
   VALUES(audit_key,v_actor,'session.attendance.independently_verified','session_attendance',p_revision,v_now,
     jsonb_build_object('runId',p_run,'participantId',p_participant,'explanation',reason_text,
       'effectiveEnd',access.ended_at,'windowClosesAt',access.closes_at),p_session);
 END IF;
 RETURN p_revision;
END $$;

-- The room facilitator role as it is granted from now on, then where it already exists.
CREATE OR REPLACE FUNCTION becomuna_auth.staff_role(p_code text, p_scope_kind text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE role_id uuid;
BEGIN
  -- Separate delegated award duties, never implicitly widen existing staff roles.
  IF p_code IN ('credential_author','credential_approver','credential_issuer','credential_revoker') THEN
    IF p_scope_kind IS DISTINCT FROM 'operation' THEN
      RAISE EXCEPTION 'credential responsibility requires operation scope' USING ERRCODE='check_violation';
    END IF;
    role_id:=becomuna_auth.ensure_role(p_code,CASE p_code
      WHEN 'credential_author' THEN 'Credential author'
      WHEN 'credential_approver' THEN 'Credential approver'
      WHEN 'credential_issuer' THEN 'Credential issuer'
      ELSE 'Credential revoker' END);
    PERFORM becomuna_auth.ensure_role_permission(role_id,CASE p_code
      WHEN 'credential_author' THEN 'author_learning_credential'
      WHEN 'credential_approver' THEN 'approve_learning_credential'
      WHEN 'credential_issuer' THEN 'issue_learning_credential'
      ELSE 'revoke_learning_credential' END);
    RETURN role_id;
  END IF;
  IF p_code = 'organization_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('organization_administrator', 'Organization administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_completion');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_supervision');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_devices');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    -- What the registrar, the teacher and the finance role do, anywhere in the
    -- organization. Never safeguarding, health, support, custody or awards.
    PERFORM becomuna_auth.ensure_role_permission(role_id, permission) FROM unnest(ARRAY[
      'read_catalog', 'write_catalog', 'write_enrollment', 'read_attendance', 'write_attendance',
      'read_academic_record', 'issue_academic_record', 'write_conference', 'write_event',
      'read_gradebook', 'write_gradebook', 'read_submission', 'record_completion', 'manage_delivery',
      'read_finance', 'write_finance']) permission;
    RETURN role_id;
  END IF;
  IF p_code = 'partner_administrator' THEN
    IF p_scope_kind IS DISTINCT FROM 'organization' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('partner_administrator', 'Partner administrator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'coordinate_partner');
    RETURN role_id;
  END IF;
  IF p_code = 'registrar' THEN
    IF p_scope_kind NOT IN ('organization', 'operation', 'site', 'network') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('registrar', 'Registrar');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_directory');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_catalog');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_catalog');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_enrollment');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_conference');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_attendance');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_attendance');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'issue_academic_record');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_academic_record');
    RETURN role_id;
  END IF;
  IF p_code = 'site_leader' THEN
    IF p_scope_kind IS DISTINCT FROM 'site' THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('site_leader', 'Site leader');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_organization');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_devices');
    -- The same at the site, but for money, which is the organization's.
    -- site_leader_reaches keeps every one of these to the site.
    PERFORM becomuna_auth.ensure_role_permission(role_id, permission) FROM unnest(ARRAY[
      'read_directory', 'read_catalog', 'write_catalog', 'write_enrollment', 'read_attendance',
      'write_attendance', 'read_academic_record', 'issue_academic_record', 'write_conference', 'write_event',
      'read_gradebook', 'write_gradebook', 'read_submission', 'record_completion', 'manage_delivery']) permission;
    RETURN role_id;
  END IF;
  IF p_code = 'room_facilitator' THEN
    IF p_scope_kind NOT IN ('operation', 'site') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('room_facilitator', 'Room facilitator');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'facilitate_room');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_presence');
    -- Opening, running and finishing the sessions they are on the staff of.
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_delivery');
    RETURN role_id;
  END IF;
  -- Safeguarding, health and support records open only to people given one of
  -- these, for the whole organization or one program. Each finds learners in
  -- the directory.
  IF p_code IN ('safeguarding_team', 'health_staff', 'support_coordinator') THEN
    IF p_scope_kind IS NULL OR p_scope_kind NOT IN ('organization', 'operation') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role(p_code, CASE p_code
      WHEN 'safeguarding_team' THEN 'Safeguarding team'
      WHEN 'health_staff' THEN 'Health staff'
      ELSE 'Support coordinator' END);
    PERFORM becomuna_auth.ensure_role_permission(role_id, permission) FROM unnest(CASE p_code
      WHEN 'safeguarding_team' THEN ARRAY['read_directory', 'read_custody_status', 'read_safeguarding', 'write_safeguarding']
      WHEN 'health_staff' THEN ARRAY['read_directory', 'read_student_health', 'write_student_health']
      ELSE ARRAY['read_directory', 'read_student_support', 'write_student_support'] END) permission;
    RETURN role_id;
  END IF;
  -- Billing, purchases, sales and payouts, for the organization or one program.
  IF p_code = 'finance' THEN
    IF p_scope_kind IS NULL OR p_scope_kind NOT IN ('organization', 'operation') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('finance', 'Finance');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_finance');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_finance');
    RETURN role_id;
  END IF;
  IF p_code = 'teacher' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('teacher', 'Teacher');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_learner');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_gradebook');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_gradebook');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_submission');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'record_completion');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_conference');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'write_event');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'manage_delivery');
    RETURN role_id;
  END IF;
  IF p_code = 'learner' THEN
    IF p_scope_kind NOT IN ('operation', 'site', 'class') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('learner', 'Learner');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'read_learner');
    RETURN role_id;
  END IF;
  IF p_code = 'guardian' THEN
    IF p_scope_kind NOT IN ('organization', 'operation') THEN
      RAISE EXCEPTION 'scope is not valid' USING ERRCODE = 'check_violation';
    END IF;
    role_id := becomuna_auth.ensure_role('guardian', 'Guardian');
    PERFORM becomuna_auth.ensure_role_permission(role_id, 'guardian_relationship');
    RETURN role_id;
  END IF;
  RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
END $function$;

SELECT becomuna_auth.ensure_role_permission(role.id, 'manage_delivery')
FROM public.roles role WHERE role.code = 'room_facilitator';

-- Staff of another class who also teach may manage a session's online meeting.
-- A room facilitator manages only the meetings of their own classes.
CREATE OR REPLACE FUNCTION becomuna_auth.class_session_native_meeting_manager(
  p_actor uuid,p_occurrence uuid,p_operation uuid
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(
      SELECT 1 FROM public.session_staff ss
      WHERE ss.session_id=p_occurrence AND ss.person_id=p_actor
        AND ss.role IN ('teacher','instructor','facilitator'))
    OR EXISTS(
      SELECT 1 FROM public.class_sessions s JOIN public.class_staff_assignments a ON a.class_id=s.class_id
      WHERE s.id=p_occurrence AND a.person_id=p_actor AND a.role IN ('teacher','instructor','facilitator')
        AND a.valid_from<=clock_timestamp() AND (a.valid_to IS NULL OR a.valid_to>clock_timestamp()))
    OR EXISTS(
      SELECT 1 FROM public.class_sessions s JOIN public.classes c ON c.id=s.class_id
      WHERE s.id=p_occurrence
        AND becomuna_auth.has_role_permission(p_operation,c.deployment_id,c.id,'manage_delivery')
        AND becomuna_auth.has_role_permission(p_operation,c.deployment_id,c.id,'read_gradebook'));
$$;

-- One site's sessions on one day, for the office.
CREATE OR REPLACE FUNCTION becomuna_auth.site_session_attendance_rows(
 p_operation uuid,p_site uuid,p_date date,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(
 participant_id uuid,occurrence_id uuid,class_id uuid,class_title text,
 enrollment_id uuid,learner_id uuid,given_name text,family_name text,
 starts_at timestamptz,ends_at timestamptz,session_state text,
 revision_id uuid,attendance_state text,run_id uuid,verification_closes_at timestamptz,can_record boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT sp.id,cs.id,c.id,c.title,e.id,e.person_id,p.given_name,p.family_name,
   ev.starts_at,ev.ends_at,cs.state,a.id,a.state,access.run_id,
   -- The deadline is the session staff's; the office has none.
   CASE WHEN access.staff AND NOT access.office THEN access.closes_at END,
   coalesce(access.may_record,false) AND e.person_id<>becomuna_auth.actor()
     AND (access.staff
       OR becomuna_auth.site_attendance_authorized(p_operation,p_site,d.id,c.id,e.person_id,'write_attendance'))
 FROM session_participants sp
 JOIN class_sessions cs ON cs.id=sp.session_id
 JOIN classes c ON c.id=cs.class_id
 JOIN deployments d ON d.id=c.deployment_id
 JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id AND ce.class_id=c.id
 JOIN enrollments e ON e.id=ce.enrollment_id AND e.person_id=ce.person_id AND e.deployment_id=d.id
 JOIN persons p ON p.id=e.person_id
 JOIN calendar_events ev ON ev.id=cs.event_id
 JOIN calendars cal ON cal.id=ev.calendar_id AND cal.operation_id=p_operation
 JOIN sites site ON site.id=p_site
 LEFT JOIN session_attendance a ON a.participant_id=sp.id AND a.is_current
 LEFT JOIN LATERAL becomuna_auth.session_attendance_access(cs.id) access ON true
 WHERE d.operation_id=p_operation AND p_date IS NOT NULL
   AND cs.delivery_mode IN ('onsite','facilitated')
   AND cs.state IN ('scheduled','in_progress','completed')
   AND ev.state IN ('scheduled','completed')
   AND (ev.starts_at AT TIME ZONE site.timezone)::date=p_date
   AND EXISTS(SELECT 1 FROM resource_reservations rr JOIN spaces s ON s.id=rr.space_id
     WHERE rr.event_id=ev.id AND rr.state IN ('confirmed','released') AND s.site_id=p_site AND s.kind<>'virtual')
   AND NOT EXISTS(SELECT 1 FROM resource_reservations rr JOIN spaces s ON s.id=rr.space_id
     WHERE rr.event_id=ev.id AND rr.state IN ('confirmed','released') AND s.site_id<>p_site)
   AND e.state IN ('active','completed','transferred','withdrawn')
   AND ce.state IN ('active','completed','transferred','withdrawn')
   AND (e.state='active' OR e.ends_at IS NOT NULL)
   AND (ce.state='active' OR ce.ends_at IS NOT NULL)
   AND e.starts_at<ev.ends_at AND (e.ends_at IS NULL OR e.ends_at>ev.starts_at)
   AND ce.starts_at<ev.ends_at AND (ce.ends_at IS NULL OR ce.ends_at>ev.starts_at)
   AND becomuna_auth.site_attendance_authorized(p_operation,p_site,d.id,c.id,e.person_id,'read_attendance')
   AND (p_after IS NULL OR sp.id>p_after)
 ORDER BY sp.id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

-- The Work list of a person: a teacher sees attendance to record as well.
CREATE OR REPLACE FUNCTION becomuna_auth.staff_work_rows(p_session uuid, p_digest text, p_operation uuid, p_site_only boolean, p_today date, p_day_start timestamp with time zone, p_day_end timestamp with time zone)
 RETURNS TABLE(item_key text, kind text, role text, record_id uuid, title text, context text, person_id uuid, state text, amount integer, total integer, due_at timestamp with time zone, due_on date, since timestamp with time zone, operation_id uuid, class_id uuid, deployment_id uuid, site_id uuid, launch_id uuid)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  v_actor uuid := becomuna_auth.actor();
  v_organization uuid := nullif(current_setting('becomuna.workspace_organization_id',true),'')::uuid;
  v_operations uuid[]; v_roles text[]; v_permissions text[]; v_sites jsonb;
  v_leads boolean; v_registrar boolean; v_instructs boolean;
BEGIN
  IF v_organization IS NULL THEN
    SELECT o.operator_id INTO v_organization FROM operations o WHERE o.id=p_operation;
  END IF;
  IF v_organization IS NULL THEN RETURN; END IF;
  SELECT coalesce(array_agg(o.id),'{}') INTO v_operations FROM operations o
  WHERE o.operator_id=v_organization AND o.status='active' AND CASE
    WHEN p_operation IS NOT NULL THEN o.id=p_operation
    ELSE coalesce(current_setting('becomuna.workspace_organization_wide',true),'')='true'
      OR o.id::text=ANY(string_to_array(coalesce(current_setting('becomuna.workspace_operation_ids',true),''),',')) END;
  SELECT coalesce(array_agg(DISTINCT w.role_code),'{}'),coalesce(array_agg(DISTINCT w.permission_code),'{}')
    INTO v_roles,v_permissions
  FROM becomuna_auth.actor_workspaces() w
  WHERE w.organization_id=v_organization AND (w.operation_id IS NULL OR w.operation_id=ANY(v_operations));
  -- The pages these items open are offered by the same roles; the permission
  -- of each record is checked below as well.
  v_instructs := EXISTS (SELECT 1 FROM unnest(v_roles) r(code)
    WHERE r.code ~* '(teacher|instructor|educator|facilitator|scorer|assessor|supervisor)');
  v_leads := 'manage_organization'=ANY(v_permissions);
  v_registrar := EXISTS (SELECT 1 FROM unnest(v_roles) r(code) WHERE r.code ~* 'registrar')
    OR (NOT v_leads AND v_permissions && ARRAY['write_academic_record','issue_academic_record','write_enrollment']);

  IF v_instructs THEN
    -- Work to grade and grades to release, by the rule of the class's grader.
    -- A grade belongs to the assignment, so work sent after it was returned,
    -- or after the last released grade, is new.
    RETURN QUERY
    WITH mine AS MATERIALIZED (
      SELECT c.id,c.title,d.operation_id FROM classes c JOIN deployments d ON d.id=c.deployment_id
      WHERE d.operation_id=ANY(v_operations) AND becomuna_auth.is_class_grader(c.id)
        AND EXISTS (SELECT 1 FROM class_staff_assignments ca WHERE ca.class_id=c.id AND ca.person_id=v_actor)
    ), sent AS (
      SELECT s.id,s.state,s.recipient_id,m.id AS class_id,m.title AS class_title,m.operation_id,a.title,
        ce.person_id,sr.id AS revision_id,sr.submitted_at,e.id AS evaluation_id
      FROM mine m JOIN class_enrollments ce ON ce.class_id=m.id
      JOIN assignment_recipients ar ON ar.class_enrollment_id=ce.id
      JOIN assignment_revisions r ON r.id=ar.assignment_revision_id
      JOIN assignments a ON a.id=r.assignment_id AND a.state<>'withdrawn'
      JOIN submissions s ON s.recipient_id=ar.id
      JOIN LATERAL (SELECT x.id,x.submitted_at FROM submission_revisions x
        WHERE x.submission_id=s.id ORDER BY x.revision DESC LIMIT 1) sr ON true
      LEFT JOIN gradebook_items i ON i.assignment_id=a.id AND i.class_id=m.id AND i.administration_key='none'
      LEFT JOIN evaluations e ON e.item_id=i.id AND e.class_enrollment_id=ce.id
    ), judged AS (
      SELECT s.*,CASE
        WHEN head.state='finalized' AND head.released_at IS NULL AND head.submission_revision_id=s.revision_id THEN 'release'
        WHEN s.state<>'submitted' THEN NULL
        WHEN head.id IS NULL THEN 'grade'
        WHEN head.released_at IS NOT NULL THEN CASE WHEN s.submitted_at>head.released_at THEN 'grade' END
        WHEN EXISTS (SELECT 1 FROM sent o WHERE o.evaluation_id=s.evaluation_id AND o.state='returned'
          AND o.submitted_at<s.submitted_at) THEN 'grade' END AS need
      FROM sent s LEFT JOIN LATERAL (SELECT v.id,v.state,v.released_at,v.submission_revision_id
        FROM evaluation_revisions v WHERE v.evaluation_id=s.evaluation_id ORDER BY v.revision DESC LIMIT 1) head ON true
    )
    SELECT j.need||':'||j.id,j.need,'teacher',j.id,j.title,j.class_title,j.person_id,NULL::text,NULL::integer,NULL::integer,
      NULL::timestamptz,NULL::date,j.submitted_at,j.operation_id,j.class_id,NULL::uuid,NULL::uuid,NULL::uuid
    FROM judged j WHERE j.need IS NOT NULL;

    -- Learners who asked for a grade to be looked at again, by class.
    RETURN QUERY
    SELECT 'grade-reviews:'||c.id,'grade-reviews','teacher',c.id,c.title,NULL::text,NULL::uuid,NULL::text,count(*)::integer,NULL::integer,
      NULL::timestamptz,NULL::date,min(q.created_at),d.operation_id,c.id,NULL::uuid,NULL::uuid,NULL::uuid
    FROM learner_requests q JOIN classes c ON c.id=q.class_id JOIN deployments d ON d.id=c.deployment_id
    WHERE q.kind='grade_review' AND q.state='open' AND q.requested_by<>v_actor AND d.operation_id=ANY(v_operations)
      AND becomuna_auth.may_answer_learner_request(q.kind,q.operation_id,q.class_id)
      AND NOT becomuna_auth.may_request_for_learner(q.kind,q.learner_id,q.operation_id)
    GROUP BY c.id,c.title,d.operation_id;

    -- Ended sessions whose attendance this person can still record.
    RETURN QUERY
    WITH ended AS MATERIALIZED (
      SELECT cs.id,cs.class_id,c.title AS class_title,ev.title,ev.ends_at,d.id AS deployment_id,d.operation_id
      FROM class_sessions cs JOIN calendar_events ev ON ev.id=cs.event_id
      JOIN classes c ON c.id=cs.class_id JOIN deployments d ON d.id=c.deployment_id
      WHERE d.operation_id=ANY(v_operations) AND cs.state IN ('in_progress','completed')
        AND ev.ends_at<=now() AND ev.ends_at>now()-interval '14 days'
        AND EXISTS (SELECT 1 FROM session_staff ss WHERE ss.session_id=cs.id AND ss.person_id=v_actor
          AND ss.role IN ('teacher','instructor','facilitator'))
    )
    SELECT 'session-attendance:'||s.id,'session-attendance',
      CASE WHEN EXISTS (SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id AND ss.person_id=v_actor
        AND ss.role IN ('teacher','instructor')) THEN 'teacher' ELSE 'facilitator' END,s.id,s.title,s.class_title,NULL::uuid,NULL::text,n.missing,n.learners,
      s.ends_at,NULL::date,s.ends_at,s.operation_id,s.class_id,NULL::uuid,NULL::uuid,NULL::uuid
    FROM ended s JOIN LATERAL becomuna_auth.session_attendance_access(s.id) v ON v.staff AND v.may_record
    CROSS JOIN LATERAL (
      SELECT count(*)::integer AS learners,
        (count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM session_attendance a WHERE a.participant_id=sp.id AND a.is_current)))::integer AS missing
      FROM session_participants sp JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
      WHERE sp.session_id=s.id AND ce.person_id<>v_actor) n
    WHERE n.missing>0;

    -- Room duties for today that are not over or released.
    RETURN QUERY
    SELECT 'room-duties:'||ss.id,'room-duties','facilitator',ss.id,sp.name,NULL::text,NULL::uuid,NULL::text,NULL::integer,NULL::integer,
      greatest(ev.starts_at,p_day_start),NULL::date,ev.starts_at,b.operation_id,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
    FROM supervision_staff ss JOIN supervision_blocks b ON b.id=ss.block_id
    JOIN calendar_events ev ON ev.id=b.event_id JOIN spaces sp ON sp.id=b.space_id
    WHERE ss.person_id=v_actor AND ss.released_at IS NULL AND ev.state<>'cancelled'
      AND ev.ends_at>now() AND ev.starts_at<p_day_end AND b.operation_id=ANY(v_operations);
  END IF;

  -- Tutoring given and not yet marked as held. Anyone on staff can be a tutor.
  IF EXISTS (SELECT 1 FROM professional_service_engagements g WHERE g.provider_person_id=v_actor) THEN
    RETURN QUERY
    SELECT 'tutoring-sessions:'||s.session_id,'tutoring-sessions','tutor',s.event_id,b.title,NULL::text,b.learner_id,NULL::text,NULL::integer,NULL::integer,
      NULL::timestamptz,NULL::date,s.starts_at,b.operation_id,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
    FROM becomuna_auth.bought_tutoring() b CROSS JOIN LATERAL becomuna_auth.tutoring_sessions_of(b.entitlement_id) s
    WHERE s.tutor_id=v_actor AND s.state='planned' AND s.ends_at<now() AND s.starts_at>now()-interval '60 days'
      AND b.operation_id=ANY(v_operations);
  END IF;

  -- Requests for the registrar of one operation.
  IF v_registrar AND p_operation=ANY(v_operations) THEN
    IF NOT p_site_only AND 'write_enrollment'=ANY(v_permissions) THEN
      RETURN QUERY
      SELECT 'applications:'||a.id,'applications','registrar',a.id,d.name,NULL::text,a.person_id,NULL::text,NULL::integer,NULL::integer,
        NULL::timestamptz,NULL::date,a.submitted_at,d.operation_id,NULL::uuid,d.id,NULL::uuid,NULL::uuid
      FROM applications a JOIN deployments d ON d.id=a.deployment_id
      JOIN entity_refs scope ON scope.kind='operation' AND scope.operation_id=d.operation_id
      WHERE d.operation_id=p_operation AND a.state IN ('submitted','under_review')
        AND NOT EXISTS (SELECT 1 FROM admission_decisions x WHERE x.application_id=a.id)
        AND becomuna_auth.actor_covers(scope.id,'write_enrollment');

      -- A pending guardian decides first.
      IF becomuna_auth.school_ops_staff(p_operation,'write_enrollment') THEN
        RETURN QUERY
        SELECT 'course-changes:'||r.id,'course-changes','registrar',r.id,c.title,NULL::text,r.learner_id,r.kind,NULL::integer,NULL::integer,
          NULL::timestamptz,NULL::date,r.created_at,r.operation_id,r.class_id,NULL::uuid,NULL::uuid,NULL::uuid
        FROM course_change_requests r JOIN classes c ON c.id=r.class_id
        WHERE r.operation_id=p_operation AND r.state='open' AND r.guardian_state<>'pending';
      END IF;

      IF becomuna_auth.has_role_permission(p_operation,NULL,NULL,'write_enrollment') THEN
        -- Bought tutoring that needs a held session confirmed, a tutor or a time.
        RETURN QUERY
        SELECT 'tutoring:'||q.entitlement_id,'tutoring','registrar',q.entitlement_id,q.title,NULL::text,q.learner_id,
          CASE WHEN q.past>0 THEN 'confirm' WHEN q.tutor_id IS NULL THEN 'needs_tutor' ELSE 'needs_times' END,
          CASE WHEN q.past>0 THEN q.past WHEN q.tutor_id IS NULL THEN NULL ELSE q.session_count-q.planned END,NULL::integer,
          NULL::timestamptz,NULL::date,q.bought_at,q.operation_id,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
        FROM (
          SELECT b.*,n.past,n.planned,n.confirmed FROM becomuna_auth.bought_tutoring() b
          CROSS JOIN LATERAL (SELECT (count(*) FILTER (WHERE s.state='confirmed'))::integer AS confirmed,
              (count(*) FILTER (WHERE s.state='held' OR (s.state='planned' AND s.ends_at<now())))::integer AS past,
              count(*)::integer AS planned
            FROM becomuna_auth.tutoring_sessions_of(b.entitlement_id) s WHERE s.state<>'cancelled') n
          WHERE b.operation_id=p_operation
        ) q WHERE q.confirmed<q.session_count AND (q.past>0 OR q.tutor_id IS NULL OR q.planned<q.session_count);

        RETURN QUERY
        SELECT 'record-corrections:'||p_operation,'record-corrections','registrar',p_operation,o.name,NULL::text,NULL::uuid,NULL::text,
          count(*)::integer,NULL::integer,NULL::timestamptz,NULL::date,min(q.created_at),p_operation,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
        FROM learner_requests q JOIN operations o ON o.id=q.operation_id
        WHERE q.operation_id=p_operation AND q.kind='record_correction' AND q.state='open' AND q.requested_by<>v_actor
          AND NOT becomuna_auth.may_request_for_learner(q.kind,q.learner_id,q.operation_id)
        GROUP BY o.name;
      END IF;

      -- Only how many: who asks to be whose guardian stays on its own page.
      RETURN QUERY
      SELECT 'guardians:'||p_operation,'guardians','registrar',p_operation,o.name,NULL::text,NULL::uuid,NULL::text,
        count(*)::integer,NULL::integer,NULL::timestamptz,NULL::date,min(g.created_at),p_operation,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
      FROM guardian_declarations g JOIN guardian_authorities a ON a.id=g.authority_id AND a.revoked_at IS NULL
      JOIN operations o ON o.id=p_operation
      WHERE g.confirmed_at IS NULL AND g.guardian_id<>v_actor
        AND becomuna_auth.actor_confirms_guardian_of(v_organization,g.dependent_id,false)
      GROUP BY o.name;
    END IF;

    IF NOT p_site_only AND 'write_attendance'=ANY(v_permissions) THEN
      -- Absences are the school's own day, whatever the reader's clock says.
      IF becomuna_auth.has_role_permission(p_operation,NULL,NULL,'read_attendance') THEN
        RETURN QUERY
        SELECT 'absence-calls:'||r.enrollment_id,'absence-calls','registrar',r.enrollment_id,r.program_name,NULL::text,r.learner_id,r.status,
          r.contact_attempts,NULL::integer,p_day_start+interval '12 hours',p_today,NULL::timestamptz,p_operation,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
        FROM becomuna_auth.school_office_rows(p_operation,becomuna_auth.school_office_date(p_operation,NULL)) r
        WHERE r.needs_follow_up;
      END IF;

      RETURN QUERY
      SELECT 'absence-notices:'||n.id,'absence-notices','registrar',n.id,d.name,NULL::text,e.person_id,NULL::text,NULL::integer,NULL::integer,
        p_day_start+(n.attendance_date-p_today)*interval '24 hours'+interval '12 hours',n.attendance_date,n.created_at,
        d.operation_id,NULL::uuid,d.id,NULL::uuid,NULL::uuid
      FROM attendance_absence_notices n JOIN enrollments e ON e.id=n.enrollment_id JOIN deployments d ON d.id=e.deployment_id
      WHERE d.operation_id=p_operation AND n.state='submitted'
        AND becomuna_auth.has_role_permission(p_operation,d.id,NULL,'write_attendance');

      RETURN QUERY
      SELECT 'excuses:'||x.id,'excuses','registrar',x.id,d.name,NULL::text,e.person_id,NULL::text,NULL::integer,NULL::integer,
        NULL::timestamptz,a.attendance_date,x.created_at,d.operation_id,NULL::uuid,d.id,NULL::uuid,NULL::uuid
      FROM attendance_excuses x JOIN daily_attendance a ON a.id=x.attendance_id AND a.is_current AND a.state='absent'
      JOIN enrollments e ON e.id=a.enrollment_id JOIN deployments d ON d.id=e.deployment_id
      WHERE d.operation_id=p_operation AND x.decision='pending'
        AND NOT EXISTS (SELECT 1 FROM attendance_excuses z WHERE z.attendance_id=a.id AND z.decision IN ('approved','denied'))
        AND becomuna_auth.has_role_permission(p_operation,d.id,NULL,'write_attendance');
    END IF;

    IF becomuna_auth.school_ops_staff(p_operation,'write_academic_record')
      OR becomuna_auth.school_ops_staff(p_operation,'write_enrollment') THEN
      RETURN QUERY
      SELECT 'transfers:'||r.id,'transfers','registrar',r.id,r.destination_name,NULL::text,r.learner_id,
        CASE WHEN NOT EXISTS (SELECT 1 FROM academic_record_issuances i JOIN academic_student_records s ON s.id=i.student_record_id
          WHERE s.person_id=r.learner_id AND i.operation_id=r.operation_id AND i.kind='transcript'
            AND becomuna_auth.school_ops_issuance_current(i.id)) THEN 'needs_transcript' END,NULL::integer,NULL::integer,
        p_day_start+(r.last_day-p_today)*interval '24 hours'+interval '12 hours',r.last_day,r.created_at,
        r.operation_id,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
      FROM records_transfer_requests r WHERE r.operation_id=p_operation AND r.state IN ('open','handoff');
    END IF;
  END IF;

  IF v_leads THEN
    -- The person's own sites in this organization, as My sites lists them.
    SELECT coalesce(jsonb_agg(x.site),'[]') INTO v_sites
    FROM jsonb_array_elements(becomuna_auth.my_sites(p_session,p_digest)) x(site)
    WHERE x.site->>'organizationId'=v_organization::text;
    RETURN QUERY
    SELECT 'site-setup:'||s."siteId",'site-setup','site-leader',s."siteId",s."siteName",NULL::text,NULL::uuid,
      CASE WHEN s."openLaunchId" IS NULL THEN 'not_started' ELSE 'started' END,NULL::integer,NULL::integer,
      NULL::timestamptz,NULL::date,NULL::timestamptz,s."operationId",NULL::uuid,NULL::uuid,s."siteId",s."openLaunchId"
    FROM jsonb_to_recordset(v_sites) s("siteId" uuid,"siteName" text,"operationId" uuid,"openLaunchId" uuid,"launchCompleted" boolean)
    WHERE s."openLaunchId" IS NOT NULL OR NOT s."launchCompleted";
    RETURN QUERY
    WITH own AS MATERIALIZED (
      SELECT s.* FROM jsonb_to_recordset(v_sites) s("siteId" uuid,"siteName" text,"operationId" uuid)
      WHERE s."operationId"=ANY(v_operations)
    )
    SELECT 'websites:'||w.id||':'||own."siteId",'websites','site-leader',w.id,w.name,own."siteName",NULL::uuid,
      CASE WHEN w.published_revision IS NULL THEN 'not_published' ELSE 'changed' END,NULL::integer,NULL::integer,
      NULL::timestamptz,NULL::date,NULL::timestamptz,own."operationId",NULL::uuid,NULL::uuid,own."siteId",NULL::uuid
    FROM own CROSS JOIN LATERAL becomuna_auth.ws06_list_site_websites(v_organization,own."operationId",own."siteId",100,NULL) w
    WHERE w.latest_revision IS NOT NULL AND w.latest_revision IS DISTINCT FROM w.published_revision;

    IF p_operation=ANY(v_operations) AND becomuna_auth.has_role_permission(p_operation,NULL,NULL,'read_attendance') THEN
      RETURN QUERY
      SELECT 'attendance-gaps:'||g.attendance_date,'attendance-gaps','site-leader',NULL::uuid,NULL::text,NULL::text,NULL::uuid,NULL::text,
        g.unmarked::integer,g.expected::integer,
        p_day_start+(g.attendance_date-p_today)*interval '24 hours'+interval '12 hours',g.attendance_date,NULL::timestamptz,
        p_operation,NULL::uuid,NULL::uuid,NULL::uuid,NULL::uuid
      FROM becomuna_auth.attendance_period_summary(p_operation,least(p_today,current_date)-6,least(p_today,current_date)) g
      WHERE g.unmarked>0;
    END IF;

    RETURN QUERY
    SELECT 'learning-hours:'||s.id,'learning-hours','site-leader',s.id,s.title,NULL::text,NULL::uuid,NULL::text,n.waiting,NULL::integer,
      NULL::timestamptz,NULL::date,s.ends_at,s.operation_id,s.class_id,NULL::uuid,s.site_id,NULL::uuid
    FROM (
      SELECT cs.id,cs.class_id,c.title,ev.ends_at,d.operation_id,becomuna_auth.session_learning_site(cs.id) AS site_id
      FROM class_sessions cs JOIN classes c ON c.id=cs.class_id JOIN deployments d ON d.id=c.deployment_id
      JOIN calendar_events ev ON ev.id=cs.event_id
      WHERE d.operation_id=ANY(v_operations) AND cs.state IN ('in_progress','completed')
        AND (cs.state='completed' OR ev.ends_at<=now())
        AND EXISTS (SELECT 1 FROM session_participants sp JOIN session_attendance a ON a.participant_id=sp.id AND a.is_current
          WHERE sp.session_id=cs.id)
    ) s CROSS JOIN LATERAL (SELECT (count(*) FILTER (WHERE t.waiting))::integer AS waiting
      FROM becomuna_auth.session_learning_time(s.id) t) n
    WHERE n.waiting>0 AND becomuna_auth.may_confirm_learning_hours(s.operation_id,s.site_id);
  END IF;

  IF 'approve_site_launch'=ANY(v_permissions) AND becomuna_auth.actor_has_permission('approve_site_launch') THEN
    RETURN QUERY
    SELECT 'launch-approvals:'||s."siteId",'launch-approvals','platform',s."siteId",s."siteName",s."organizationName",NULL::uuid,NULL::text,
      NULL::integer,NULL::integer,NULL::timestamptz,NULL::date,s."requestedAt",s."operationId",NULL::uuid,NULL::uuid,s."siteId",NULL::uuid
    FROM jsonb_to_recordset(becomuna_auth.list_site_launch_approvals('pending',200))
      s("siteId" uuid,"siteName" text,"organizationName" text,"operationId" uuid,"requestedAt" timestamptz);
  END IF;
END $function$;

-- The school's calendar that holds its classes, in its own time zone when it
-- has one. A new school has none until its first class needs it, and could not
-- schedule that class. The key is the one the school's closures use.
CREATE FUNCTION becomuna_auth.class_calendar_id(p_operation uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_zone text := becomuna_auth.school_office_timezone(p_operation); v_calendar uuid;
BEGIN
  SELECT c.id INTO v_calendar FROM calendars c
  WHERE c.operation_id=p_operation AND c.owner_person_id IS NULL
  ORDER BY (c.timezone=v_zone) DESC,c.id LIMIT 1;
  IF v_calendar IS NULL THEN
    v_calendar := md5('school-calendar:'||p_operation::text||':'||v_zone)::uuid;
    INSERT INTO calendars(id,operation_id,name,timezone,owner_person_id)
    VALUES(v_calendar,p_operation,'School calendar',v_zone,NULL) ON CONFLICT DO NOTHING;
  END IF;
  RETURN v_calendar;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.class_calendar_id(uuid) FROM PUBLIC;

CREATE OR REPLACE FUNCTION becomuna_auth.place_class(p_session uuid, p_digest text, p_deployment uuid, p_class uuid, p_title text, p_delivery_mode text, p_capacity integer, p_starts timestamp with time zone, p_ends timestamp with time zone, p_session_count integer, p_session_ids uuid[], p_event_ids uuid[])
 RETURNS TABLE(class_id uuid, deployment_id uuid, delivery_mode text, session_count integer, state text, capacity integer)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  dep deployments%ROWTYPE;
  calendar_id uuid;
  v_zone text;
  existing classes%ROWTYPE;
  placed integer;
  i integer;
BEGIN
  SELECT * INTO dep FROM deployments WHERE id = p_deployment;
  IF dep.id IS NULL THEN
    RAISE EXCEPTION 'catalog action not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_catalog');
  IF dep.state <> 'active' OR btrim(p_title) = '' OR p_capacity IS NOT NULL AND p_capacity < 1 THEN
    RAISE EXCEPTION 'class placement is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF becomuna_auth.operating_authorization_for(dep.operation_id, dep.id) IS NULL THEN
    RAISE EXCEPTION 'operating authorization is required' USING ERRCODE = 'check_violation';
  END IF;
  IF p_delivery_mode = 'self_paced' THEN
    IF p_session_count <> 0 OR cardinality(p_session_ids) <> 0 OR cardinality(p_event_ids) <> 0 THEN
      RAISE EXCEPTION 'self-paced class has no sessions' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF p_delivery_mode NOT IN ('onsite', 'online_live', 'blended', 'facilitated')
     OR p_session_count < 1
     OR cardinality(p_session_ids) <> p_session_count
     OR cardinality(p_event_ids) <> p_session_count
     OR p_starts IS NULL OR p_ends IS NULL OR p_ends <= p_starts THEN
    RAISE EXCEPTION 'session placement does not match the class' USING ERRCODE = 'check_violation';
  ELSE
    -- The organization's calendar in the program's own time zone, when it has
    -- one. A person's calendar never holds a class.
    v_zone := becomuna_auth.school_office_timezone(dep.operation_id);
    PERFORM becomuna_auth.class_calendar_id(dep.operation_id);
    SELECT c.id, c.timezone INTO calendar_id, v_zone FROM calendars c
    WHERE c.operation_id = dep.operation_id AND c.owner_person_id IS NULL
    ORDER BY (c.timezone = v_zone) DESC, c.id LIMIT 1;
    -- Days are counted on that calendar's clock, so a class at 3 PM stays at
    -- 3 PM when clocks change.
    IF calendar_id IS NOT NULL
       AND ((p_starts AT TIME ZONE v_zone) + (p_session_count - 1) * interval '1 day') AT TIME ZONE v_zone
         + interval '1 hour' > p_ends THEN
      RAISE EXCEPTION 'session placement does not match the class' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  SELECT * INTO existing FROM classes WHERE id = p_class;
  IF NOT FOUND THEN
    INSERT INTO classes (id, deployment_id, title, state, delivery_mode, capacity, starts_at, ends_at)
    VALUES (p_class, dep.id, p_title, 'active', p_delivery_mode, p_capacity, p_starts, p_ends);
  ELSIF existing.deployment_id <> dep.id OR existing.title <> p_title OR existing.delivery_mode <> p_delivery_mode
     OR existing.capacity IS DISTINCT FROM p_capacity OR existing.state <> 'active'
     OR existing.starts_at IS DISTINCT FROM p_starts OR existing.ends_at IS DISTINCT FROM p_ends THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  -- Class scope identity is not an access grant; create it atomically with placement.
  INSERT INTO entity_refs(id,kind,class_id)
  VALUES(gen_random_uuid(),'class',p_class)
  ON CONFLICT (class_id) WHERE class_id IS NOT NULL DO NOTHING;
  SELECT count(*) INTO placed FROM class_sessions WHERE class_id = p_class;
  IF placed <> 0 AND placed <> p_session_count THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  IF p_session_count > 0 AND placed = 0 THEN
    IF calendar_id IS NULL THEN
      RAISE EXCEPTION 'operation calendar is required' USING ERRCODE = 'check_violation';
    END IF;
    FOR i IN 1..p_session_count LOOP
      INSERT INTO calendar_events (id, calendar_id, title, kind, starts_at, ends_at, state)
      VALUES (
        p_event_ids[i], calendar_id, p_title || ' session ' || i, 'instruction',
        ((p_starts AT TIME ZONE v_zone) + (i - 1) * interval '1 day') AT TIME ZONE v_zone,
        ((p_starts AT TIME ZONE v_zone) + (i - 1) * interval '1 day') AT TIME ZONE v_zone + interval '1 hour',
        'scheduled'
      );
      INSERT INTO class_sessions (id, class_id, delivery_mode, event_id, state)
      VALUES (p_session_ids[i], p_class, p_delivery_mode, p_event_ids[i], 'scheduled');
    END LOOP;
  END IF;
  RETURN QUERY
  SELECT p_class, dep.id, p_delivery_mode, p_session_count, 'active'::text, p_capacity;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.instruction_schedule_occurrence(
 p_session uuid,p_digest text,p_class uuid,p_occurrence uuid,p_event uuid,p_calendar uuid,
 p_title text,p_start timestamptz,p_end timestamptz,p_organization uuid,p_operation uuid
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c classes%ROWTYPE; d deployments%ROWTYPE; cal calendars%ROWTYPE;
 prior class_sessions%ROWTYPE; ev calendar_events%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO c FROM classes WHERE id=p_class FOR UPDATE;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF c.id IS NULL OR d.operation_id IS DISTINCT FROM p_operation OR NOT EXISTS(
  SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.operator_id=p_organization
 ) THEN RAISE EXCEPTION 'class not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
 p_calendar:=coalesce(p_calendar,becomuna_auth.class_calendar_id(d.operation_id));
 SELECT * INTO cal FROM calendars WHERE id=p_calendar AND operation_id=d.operation_id;
 IF cal.id IS NULL THEN RAISE EXCEPTION 'calendar not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF c.state NOT IN ('planned','active') OR c.delivery_mode='self_paced'
   OR d.state NOT IN ('planned','active') OR p_start IS NULL OR p_end IS NULL OR p_end<=p_start
   OR p_title IS NULL OR btrim(p_title)='' OR p_start<c.starts_at OR p_end>c.ends_at
   OR p_start<d.starts_at OR p_end>d.ends_at THEN
   RAISE EXCEPTION 'occurrence unavailable' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO prior FROM class_sessions WHERE id=p_occurrence;
 IF prior.id IS NOT NULL THEN
  SELECT * INTO ev FROM calendar_events WHERE id=prior.event_id;
  IF prior.class_id=c.id AND prior.event_id=p_event AND ev.calendar_id=cal.id
    AND ev.title=p_title AND ev.starts_at=p_start AND ev.ends_at=p_end THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'occurrence replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(
  SELECT 1 FROM class_sessions cs JOIN calendar_events e ON e.id=cs.event_id
  WHERE cs.class_id=c.id AND cs.state IN ('scheduled','in_progress')
   AND e.state='scheduled' AND e.starts_at<p_end AND e.ends_at>p_start
 ) THEN RAISE EXCEPTION 'class occurrence overlaps' USING ERRCODE='unique_violation'; END IF;
 IF NOT EXISTS(
  SELECT 1 FROM class_staff_assignments a WHERE a.class_id=c.id
   AND a.role IN ('teacher','instructor','facilitator')
   AND a.valid_from<=p_start AND (a.valid_to IS NULL OR a.valid_to>=p_end)
 ) THEN RAISE EXCEPTION 'session staffing unavailable' USING ERRCODE='check_violation'; END IF;
 INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
 VALUES(p_event,cal.id,p_title,'instruction',p_start,p_end,'scheduled');
 INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state)
 VALUES(p_occurrence,c.id,c.delivery_mode,p_event,'scheduled');
 INSERT INTO session_staff(id,session_id,person_id,role)
 SELECT gen_random_uuid(),p_occurrence,a.person_id,a.role
 FROM class_staff_assignments a
 WHERE a.class_id=c.id AND a.role IN ('teacher','instructor','facilitator','assistant')
  AND a.valid_from<=p_start AND (a.valid_to IS NULL OR a.valid_to>=p_end)
 ON CONFLICT (session_id,person_id,role) DO NOTHING;
 RETURN p_occurrence;
END $$;

-- The room says which site it is at. Someone who works for the whole
-- organization has no site of their own to name, and could book none.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_reserve_room(p_session uuid, p_digest text, p_occurrence uuid, p_space uuid, p_reservation uuid, p_organization uuid, p_operation uuid, p_site uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE s class_sessions%ROWTYPE; c classes%ROWTYPE; d deployments%ROWTYPE;
 e calendar_events%ROWTYPE; sp spaces%ROWTYPE; prior resource_reservations%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO s FROM class_sessions WHERE id=p_occurrence FOR UPDATE;
 SELECT * INTO c FROM classes WHERE id=s.class_id;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF s.id IS NULL OR d.operation_id IS DISTINCT FROM p_operation OR NOT EXISTS(
  SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.operator_id=p_organization
 ) THEN RAISE EXCEPTION 'resource not found' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
 SELECT * INTO e FROM calendar_events WHERE id=s.event_id FOR UPDATE;
 SELECT * INTO sp FROM spaces WHERE id=p_space FOR UPDATE;
 PERFORM becomuna_auth.require_led_sites(d.operation_id,d.id,c.id,'write_catalog',ARRAY[sp.site_id]);
 IF sp.id IS NULL OR sp.site_id<>coalesce(p_site,sp.site_id) OR NOT EXISTS(
  SELECT 1 FROM operation_sites os WHERE os.operation_id=d.operation_id AND os.site_id=sp.site_id
   AND os.valid_from<=e.starts_at AND (os.valid_to IS NULL OR os.valid_to>=e.ends_at)
 ) THEN RAISE EXCEPTION 'room not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF s.state<>'scheduled' OR e.state<>'scheduled' OR e.ends_at<=e.starts_at
  OR s.delivery_mode NOT IN ('onsite','blended','facilitated') OR sp.status<>'active' THEN
  RAISE EXCEPTION 'room reservation unavailable' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO prior FROM resource_reservations WHERE id=p_reservation;
 IF prior.id IS NOT NULL THEN
  IF prior.event_id=e.id AND prior.space_id=sp.id AND prior.starts_at=e.starts_at
    AND prior.ends_at=e.ends_at AND prior.state='confirmed' THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'reservation replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF EXISTS(
  SELECT 1 FROM resource_reservations rr WHERE rr.space_id=sp.id
   AND rr.state IN ('held','confirmed') AND rr.starts_at<e.ends_at AND rr.ends_at>e.starts_at
 ) THEN RAISE EXCEPTION 'room already reserved' USING ERRCODE='unique_violation'; END IF;
 IF sp.capacity IS NOT NULL AND (
  SELECT count(*) FROM class_enrollments ce
  WHERE ce.class_id=c.id AND ce.state='active'
   AND ce.starts_at<e.ends_at AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)
 )>sp.capacity THEN
  RAISE EXCEPTION 'room capacity conflict' USING ERRCODE='unique_violation';
 END IF;
 INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state)
 VALUES(p_reservation,e.id,sp.id,e.starts_at,e.ends_at,'confirmed');
 RETURN p_reservation;
END $function$;
