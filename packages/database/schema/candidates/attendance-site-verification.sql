-- Candidate only: promote with the attendance restoration migration.
-- The site console is an occurrence/evidence view, not schoolwide SIS access.
-- Explicit site authority plus program/class/individual authority is required.
CREATE OR REPLACE FUNCTION becomuna_auth.site_attendance_authorized(
 p_operation uuid,p_site uuid,p_deployment uuid,p_class uuid,p_subject uuid,p_permission text
) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT EXISTS (
   SELECT 1 FROM operation_sites os
   JOIN sites s ON s.id=os.site_id
   JOIN deployment_sites ds ON ds.site_id=s.id AND ds.deployment_id=p_deployment
   JOIN deployments d ON d.id=ds.deployment_id AND d.operation_id=os.operation_id
   JOIN entity_refs sr ON sr.kind='site' AND sr.site_id=s.id
   JOIN role_assignments ra ON ra.scope_id=sr.id AND ra.person_id=becomuna_auth.actor()
   JOIN role_permissions rp ON rp.role_id=ra.role_id
   JOIN permissions perm ON perm.id=rp.permission_id
   WHERE os.operation_id=p_operation AND s.id=p_site AND s.kind='physical'
     AND s.status='active' AND os.valid_from<=now() AND (os.valid_to IS NULL OR os.valid_to>now())
     AND ra.revoked_at IS NULL AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
     AND perm.code=p_permission
     AND becomuna_auth.require_workspace_operation(p_operation)=p_operation
     AND (
       becomuna_auth.has_role_permission(p_operation,p_deployment,p_class,p_permission)
       OR becomuna_auth.effective_grant(p_subject,p_operation,p_deployment,p_class,p_permission)
     )
 )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.site_attendance_authorized(uuid,uuid,uuid,uuid,uuid,text) FROM PUBLIC;

-- A physical session with several candidate locations is intentionally omitted.
-- A learner is only visible through an eligible enrollment at this exact site.
CREATE OR REPLACE FUNCTION becomuna_auth.site_session_attendance_roster(
 p_operation uuid,p_site uuid,p_date date,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(
 participant_id uuid,occurrence_id uuid,class_id uuid,class_title text,
 enrollment_id uuid,learner_id uuid,given_name text,family_name text,
 starts_at timestamptz,ends_at timestamptz,session_state text,
 revision_id uuid,attendance_state text,run_id uuid,verification_closes_at timestamptz,can_record boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT sp.id,cs.id,c.id,c.title,e.id,e.person_id,p.given_name,p.family_name,
   ev.starts_at,ev.ends_at,cs.state,a.id,a.state,run.id,run.closes_at,
   (cs.state IN ('in_progress','completed')
    AND (cs.delivery_mode<>'facilitated' OR (run.id IS NOT NULL AND now()<run.closes_at AND now()>=run.started_at))
    AND becomuna_auth.site_attendance_authorized(p_operation,p_site,d.id,c.id,e.person_id,'write_attendance')
    AND becomuna_auth.effective_grant(e.person_id,p_operation,d.id,c.id,'write_attendance')
    AND EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=cs.id
      AND ss.person_id=becomuna_auth.actor() AND ss.role IN ('teacher','instructor','facilitator')))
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
 LEFT JOIN LATERAL (
   SELECT r.id,r.started_at,
     least(coalesce(r.ended_at,r.started_at+interval '8 hours'),r.started_at+interval '8 hours')+interval '48 hours' AS closes_at
   FROM session_delivery_runs r
   WHERE r.session_id=cs.id AND r.delivery_mode='facilitated'
     AND r.facilitator_id=becomuna_auth.actor() AND r.state IN ('running','ended') AND r.started_at IS NOT NULL
   ORDER BY r.started_at DESC,r.id LIMIT 1
 ) run ON true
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
REVOKE ALL ON FUNCTION becomuna_auth.site_session_attendance_roster(uuid,uuid,date,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.site_session_attendance_roster(uuid,uuid,date,integer,uuid) TO becomuna_app;

-- Independent facilitated-room verification reuses the existing attestation
-- ledger. The run and explanation are pinned in the existing audit stream.
-- Pairing, device contact and playback never authorize or synthesize a mark.
CREATE OR REPLACE FUNCTION becomuna_auth.record_attendance(
 p_session uuid,p_token_digest text,p_participant uuid,p_revision uuid,
 p_expected_head uuid,p_state text,p_run uuid,p_reason text,p_site uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
 v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_token_digest);
 ce class_enrollments%ROWTYPE; sp session_participants%ROWTYPE;
 cs class_sessions%ROWTYPE; prior session_attendance%ROWTYPE;
 existing session_attendance%ROWTYPE; r session_delivery_runs%ROWTYPE;
 receipt audit_events%ROWTYPE; v_end timestamptz; v_now timestamptz:=clock_timestamp();
 reason_text text:=nullif(btrim(p_reason),''); audit_key uuid;
BEGIN
 IF p_revision IS NULL OR p_state IS NULL OR p_state NOT IN ('present','absent','late','excused','partial')
 THEN RAISE EXCEPTION 'invalid session attendance decision' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO sp FROM session_participants WHERE id=p_participant FOR UPDATE;
 SELECT * INTO ce FROM class_enrollments WHERE id=sp.class_enrollment_id;
 SELECT * INTO cs FROM class_sessions WHERE id=sp.session_id;
 IF ce.id IS NULL OR NOT becomuna_auth.effective_grant(
   ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'write_attendance')
   OR NOT EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=sp.session_id
     AND ss.person_id=v_actor AND ss.role IN ('teacher','instructor','facilitator'))
 THEN RAISE EXCEPTION 'attendance command not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_workspace_operation(ce.operation_id);
 IF p_site IS NOT NULL AND (
   NOT becomuna_auth.site_attendance_authorized(ce.operation_id,p_site,ce.deployment_id,ce.class_id,ce.person_id,'write_attendance')
   OR NOT EXISTS(SELECT 1 FROM resource_reservations rr JOIN spaces s ON s.id=rr.space_id
     WHERE rr.event_id=cs.event_id AND rr.state IN ('confirmed','released') AND s.site_id=p_site AND s.kind<>'virtual')
   OR EXISTS(SELECT 1 FROM resource_reservations rr JOIN spaces s ON s.id=rr.space_id
     WHERE rr.event_id=cs.event_id AND rr.state IN ('confirmed','released') AND s.site_id<>p_site)
 ) THEN RAISE EXCEPTION 'attendance outside authorized site' USING ERRCODE='insufficient_privilege'; END IF;
 IF cs.delivery_mode='facilitated' OR p_run IS NOT NULL THEN
   SELECT * INTO r FROM session_delivery_runs WHERE id=p_run AND session_id=cs.id FOR SHARE;
   IF r.id IS NULL OR r.delivery_mode<>'facilitated' OR r.facilitator_id<>v_actor
      OR r.started_at IS NULL OR r.state NOT IN ('running','ended')
   THEN RAISE EXCEPTION 'exact facilitated run and host required' USING ERRCODE='insufficient_privilege'; END IF;
   IF reason_text IS NULL OR length(reason_text)>2000
   THEN RAISE EXCEPTION 'independent verification explanation required' USING ERRCODE='check_violation'; END IF;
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
 IF p_run IS NOT NULL THEN
   v_end:=least(coalesce(r.ended_at,r.started_at+interval '8 hours'),r.started_at+interval '8 hours');
   IF v_now<r.started_at OR v_now>=v_end+interval '48 hours'
   THEN RAISE EXCEPTION 'independent verification window closed' USING ERRCODE='check_violation'; END IF;
 END IF;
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
       'effectiveEnd',v_end,'windowClosesAt',v_end+interval '48 hours'),p_session);
 END IF;
 RETURN p_revision;
END $$;

-- Preserve the pre-existing signature, but never let it bypass facilitated
-- verification. Non-facilitated attendance retains its canonical workflow.
CREATE OR REPLACE FUNCTION becomuna_auth.record_attendance(
 p_session uuid,p_token_digest text,p_participant uuid,p_revision uuid,p_expected_head uuid,p_state text
) RETURNS uuid
LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.record_attendance(p_session,p_token_digest,p_participant,p_revision,p_expected_head,p_state,NULL::uuid,NULL::text,NULL::uuid)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.record_attendance(uuid,text,uuid,uuid,uuid,text,uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_attendance(uuid,text,uuid,uuid,uuid,text,uuid,text,uuid) TO becomuna_app;

-- A staff-only precondition for the existing session attendance UI.
-- The client never guesses a delivery mode or computes authority from pairing.
CREATE OR REPLACE FUNCTION becomuna_auth.session_attendance_verification_context(p_occurrence uuid)
RETURNS TABLE(
 requires_verification boolean,run_id uuid,closes_at timestamptz,verification_open boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT cs.delivery_mode='facilitated',r.id,r.closes_at,
   cs.state IN ('in_progress','completed') AND
   (cs.delivery_mode<>'facilitated' OR (r.id IS NOT NULL AND now()>=r.started_at AND now()<r.closes_at))
 FROM class_sessions cs JOIN classes c ON c.id=cs.class_id JOIN deployments d ON d.id=c.deployment_id
 LEFT JOIN LATERAL (
   SELECT run.id,run.started_at,
     least(coalesce(run.ended_at,run.started_at+interval '8 hours'),run.started_at+interval '8 hours')+interval '48 hours' closes_at
   FROM session_delivery_runs run
   WHERE run.session_id=cs.id AND run.delivery_mode='facilitated'
     AND run.facilitator_id=becomuna_auth.actor() AND run.state IN ('running','ended') AND run.started_at IS NOT NULL
   ORDER BY run.started_at DESC,run.id LIMIT 1
 ) r ON true
 WHERE cs.id=p_occurrence AND becomuna_auth.require_workspace_operation(d.operation_id)=d.operation_id
   AND EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=cs.id AND ss.person_id=becomuna_auth.actor()
     AND ss.role IN ('teacher','instructor','facilitator'))
   AND (becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'manage_delivery')
     OR EXISTS(SELECT 1 FROM session_participants sp JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
       WHERE sp.session_id=cs.id AND becomuna_auth.effective_grant(ce.person_id,d.operation_id,d.id,c.id,'write_attendance')))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.session_attendance_verification_context(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.session_attendance_verification_context(uuid) TO becomuna_app;
