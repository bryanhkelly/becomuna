-- What the people on a session's staff need to run it.
--
-- One session can be read by the people on its staff, whatever way it is
-- taught. A new school gets its calendar when its first class needs one. Who
-- takes attendance is decided in 0306-classroom-connect-rooms.
--
-- Changes no rows but the room facilitator role, which gains the permission to
-- open, run and finish the sessions it is on the staff of. Every command that
-- reads that permission also requires a place on the session's or class's staff.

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
     OR p_session_count < 0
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
    IF calendar_id IS NOT NULL AND p_session_count > 0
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
