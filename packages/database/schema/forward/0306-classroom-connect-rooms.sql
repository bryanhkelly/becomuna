-- 0306-classroom-connect-rooms: running one class across several rooms.
-- 1. Everyone who leads a session can open it and take its attendance, until
--    96 hours after it ends. Before, writing needed a grant for each learner
--    that nothing in the product gives out. The office may correct it at any
--    time, nobody records their own, and only an absence needs a reason.
-- 2. The rooms of a session: who is in charge of each room, which learners sit
--    where, and what somebody in the room last reported about its connection
--    and equipment. Nothing here claims that a room is on a call.
-- Adds tables and functions and replaces functions with the same signatures.
-- No stored row is changed when it is applied. Clearances, supervision duty,
-- room check-in and pickup keep their own rules and are not touched.

CREATE TABLE public.session_room_staff (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  session_id uuid NOT NULL REFERENCES public.class_sessions(id),
  space_id uuid NOT NULL REFERENCES public.spaces(id),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  assigned_by uuid NOT NULL REFERENCES public.persons(id),
  last_contact_at timestamptz,
  ended_at timestamptz,
  ended_by uuid REFERENCES public.persons(id),
  end_reason text,
  CONSTRAINT session_room_staff_end_check CHECK ((ended_at IS NULL) = (ended_by IS NULL)),
  CONSTRAINT session_room_staff_reason_check CHECK (end_reason = btrim(end_reason) AND char_length(end_reason) BETWEEN 1 AND 500)
);
CREATE UNIQUE INDEX session_room_staff_one_place ON public.session_room_staff(session_id, person_id) WHERE ended_at IS NULL;
CREATE INDEX session_room_staff_space_idx ON public.session_room_staff(space_id);
CREATE INDEX session_room_staff_person_idx ON public.session_room_staff(person_id);
CREATE INDEX session_room_staff_assigned_by_idx ON public.session_room_staff(assigned_by);
CREATE INDEX session_room_staff_ended_by_idx ON public.session_room_staff(ended_by);
COMMENT ON TABLE public.session_room_staff IS
  'Who is in charge of a room during one class session. Somebody replaced keeps an ended row.';

CREATE TABLE public.session_room_learners (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  session_id uuid NOT NULL REFERENCES public.class_sessions(id),
  class_enrollment_id uuid NOT NULL REFERENCES public.class_enrollments(id),
  space_id uuid REFERENCES public.spaces(id),
  placed_by uuid NOT NULL REFERENCES public.persons(id),
  placed_at timestamptz NOT NULL,
  UNIQUE (session_id, class_enrollment_id)
);
CREATE INDEX session_room_learners_class_enrollment_idx ON public.session_room_learners(class_enrollment_id);
CREATE INDEX session_room_learners_space_idx ON public.session_room_learners(space_id);
CREATE INDEX session_room_learners_placed_by_idx ON public.session_room_learners(placed_by);
COMMENT ON TABLE public.session_room_learners IS
  'Where a learner takes part in one class session. No room means online. Later sessions keep the last place.';

CREATE TABLE public.session_room_updates (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  session_id uuid NOT NULL REFERENCES public.class_sessions(id),
  space_id uuid REFERENCES public.spaces(id),
  author_id uuid NOT NULL REFERENCES public.persons(id),
  connection text,
  equipment text,
  needs_help boolean,
  note text,
  CONSTRAINT session_room_updates_connection_check CHECK (connection IN ('connected', 'unstable', 'lost', 'not_used')),
  CONSTRAINT session_room_updates_equipment_check CHECK (equipment IN ('working', 'problem')),
  CONSTRAINT session_room_updates_note_check CHECK (note = btrim(note) AND char_length(note) BETWEEN 1 AND 1000),
  CONSTRAINT session_room_updates_content_check CHECK (num_nonnulls(connection, equipment, needs_help, note) > 0),
  CONSTRAINT session_room_updates_everyone_check CHECK (space_id IS NOT NULL OR num_nonnulls(connection, equipment, needs_help) = 0)
);
CREATE INDEX session_room_updates_session_idx ON public.session_room_updates(session_id, created_at);
CREATE INDEX session_room_updates_space_idx ON public.session_room_updates(space_id);
CREATE INDEX session_room_updates_author_idx ON public.session_room_updates(author_id);
COMMENT ON TABLE public.session_room_updates IS
  'What staff reported from a room, and notes between the rooms. Never changed; the latest report counts.';

CREATE TABLE public.session_staff_substitutions (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  session_id uuid NOT NULL REFERENCES public.class_sessions(id),
  outgoing_id uuid NOT NULL REFERENCES public.persons(id),
  incoming_id uuid NOT NULL REFERENCES public.persons(id),
  reason text NOT NULL,
  arranged_by uuid NOT NULL REFERENCES public.persons(id),
  CONSTRAINT session_staff_substitutions_people_check CHECK (outgoing_id <> incoming_id),
  CONSTRAINT session_staff_substitutions_reason_check CHECK (reason = btrim(reason) AND char_length(reason) BETWEEN 1 AND 500)
);
CREATE INDEX session_staff_substitutions_session_idx ON public.session_staff_substitutions(session_id, created_at);
CREATE INDEX session_staff_substitutions_outgoing_idx ON public.session_staff_substitutions(outgoing_id);
CREATE INDEX session_staff_substitutions_incoming_idx ON public.session_staff_substitutions(incoming_id);
CREATE INDEX session_staff_substitutions_arranged_by_idx ON public.session_staff_substitutions(arranged_by);
COMMENT ON TABLE public.session_staff_substitutions IS
  'Somebody teaching one class session in place of a colleague. The staff of the class do not change.';
ALTER TABLE public.session_staff_substitutions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.session_staff_substitutions FROM PUBLIC, becomuna_app;

ALTER TABLE public.session_room_staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_room_learners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.session_room_updates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.session_room_staff, public.session_room_learners, public.session_room_updates FROM PUBLIC, becomuna_app;

-- ---------------------------------------------------------------------------
-- 1. Rooms, places and who may act
-- ---------------------------------------------------------------------------
CREATE FUNCTION becomuna_auth.session_rooms(p_session uuid)
RETURNS TABLE(space_id uuid,room_name text,site_id uuid,site_name text,capacity integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT DISTINCT sp.id,sp.name,si.id,si.name,sp.capacity
  FROM class_sessions s JOIN resource_reservations rr ON rr.event_id=s.event_id AND rr.state IN ('confirmed','released')
  JOIN spaces sp ON sp.id=rr.space_id AND sp.kind<>'virtual' JOIN sites si ON si.id=sp.site_id
  WHERE s.id=p_session
$$;

-- Where one learner takes part: what staff said for this session, the only
-- room of a class that meets in person, or where they sat last time. No row
-- means nobody has said yet.
CREATE FUNCTION becomuna_auth.session_learner_room(p_session uuid,p_enrollment uuid)
RETURNS TABLE(space_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH this AS (
    SELECT s.id,s.class_id,s.delivery_mode,e.starts_at
    FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id WHERE s.id=p_session
  ), rooms AS MATERIALIZED (
    SELECT r.space_id FROM becomuna_auth.session_rooms(p_session) r
  ), known AS (
    SELECT 1 AS rank,l.space_id,NULL::timestamptz AS held FROM session_room_learners l
    WHERE l.session_id=p_session AND l.class_enrollment_id=p_enrollment
    UNION ALL
    SELECT 2,r.space_id,NULL FROM rooms r
    WHERE (SELECT count(*) FROM rooms)=1 AND (SELECT delivery_mode FROM this) IN ('onsite','facilitated')
    UNION ALL
    (SELECT 3,l.space_id,e.starts_at FROM this
     JOIN class_sessions s ON s.class_id=this.class_id AND s.id<>this.id
     JOIN calendar_events e ON e.id=s.event_id AND e.starts_at<this.starts_at
     JOIN session_room_learners l ON l.session_id=s.id AND l.class_enrollment_id=p_enrollment
     ORDER BY e.starts_at DESC,s.id LIMIT 1)
  )
  SELECT k.space_id FROM known k
  WHERE k.space_id IS NULL OR EXISTS(SELECT 1 FROM rooms r WHERE r.space_id=k.space_id)
  ORDER BY k.rank LIMIT 1
$$;

-- Everyone expected: the session's participants once it has opened, before
-- that the learners enrolled when it starts.
CREATE FUNCTION becomuna_auth.session_expected_learners(p_session uuid)
RETURNS TABLE(class_enrollment_id uuid,person_id uuid,participant_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT ce.id,ce.person_id,sp.id
  FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id
  JOIN class_enrollments ce ON ce.class_id=s.class_id
  LEFT JOIN session_participants sp ON sp.session_id=s.id AND sp.class_enrollment_id=ce.id
  WHERE s.id=p_session AND CASE WHEN s.state IN ('in_progress','completed') THEN sp.id IS NOT NULL
    ELSE s.state='scheduled' AND ce.state='active' AND ce.starts_at<=greatest(e.starts_at,now())
      AND (ce.ends_at IS NULL OR ce.ends_at>greatest(e.starts_at,now())) END
$$;

CREATE FUNCTION becomuna_auth.staff_member_may(p_person uuid,p_operation uuid,p_deployment uuid,p_class uuid,p_permissions text[])
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM role_assignments ra JOIN role_permissions rp ON rp.role_id=ra.role_id
    JOIN permissions p ON p.id=rp.permission_id
    WHERE ra.person_id=p_person AND p.code=ANY(p_permissions) AND ra.revoked_at IS NULL
      AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
      AND becomuna_auth.scope_matches(ra.scope_id,p_operation,p_deployment,p_class))
$$;

-- Why this person cannot take a room of this session, or null: they are not
-- working in the program then, have no role for it, are under 18, or need the
-- room supervision approval that working with minors takes. Every learner who
-- is not known to be an adult counts as a minor.
CREATE FUNCTION becomuna_auth.session_room_staff_blocker(p_session uuid,p_person uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT CASE
    WHEN NOT becomuna_auth.staff_member_may(p_person,t.operation_id,t.deployment_id,t.class_id,ARRAY['facilitate_room','manage_delivery'])
      OR NOT EXISTS(SELECT 1 FROM staff_assignments a WHERE a.operation_id=t.operation_id AND a.person_id=p_person
        AND a.valid_from<=t.starts_at AND (a.valid_to IS NULL OR a.valid_to>=t.ends_at)) THEN 'role'
    WHEN EXISTS(SELECT 1 FROM person_operation_profiles pp WHERE pp.person_id=p_person
      AND pp.birth_date>becomuna_auth.operation_earliest_date(pp.operation_id)-interval '18 years') THEN 'minor'
    WHEN EXISTS(SELECT 1 FROM becomuna_auth.session_expected_learners(t.id) x WHERE NOT EXISTS(
        SELECT 1 FROM person_operation_profiles pp WHERE pp.person_id=x.person_id AND pp.operation_id=t.operation_id
          AND pp.birth_date<=becomuna_auth.operation_earliest_date(t.operation_id)-interval '18 years'))
      AND NOT EXISTS(SELECT 1 FROM staff_assignments a JOIN staffing_eligibility_decisions ed ON ed.staff_assignment_id=a.id
        WHERE a.operation_id=t.operation_id AND a.person_id=p_person AND ed.is_current AND ed.decision='eligible'
          AND a.valid_from<=t.starts_at AND (a.valid_to IS NULL OR a.valid_to>=t.ends_at)
          AND (ed.valid_to IS NULL OR ed.valid_to>=t.ends_at)) THEN 'clearance'
  END
  FROM (SELECT s.id,s.class_id,d.id AS deployment_id,d.operation_id,e.starts_at,e.ends_at
    FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id JOIN classes c ON c.id=s.class_id
    JOIN deployments d ON d.id=c.deployment_id WHERE s.id=p_session) t
$$;

-- The actor is in charge of this room now, or of any room of the session. The
-- learners of a room are open to them from a day before to two days after.
CREATE FUNCTION becomuna_auth.runs_session_room(p_session uuid,p_space uuid,p_with_learners boolean)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(
    SELECT 1 FROM session_room_staff rs JOIN class_sessions s ON s.id=rs.session_id
    JOIN calendar_events e ON e.id=s.event_id JOIN classes c ON c.id=s.class_id
    JOIN deployments d ON d.id=c.deployment_id
    WHERE rs.session_id=p_session AND rs.person_id=becomuna_auth.actor() AND rs.ended_at IS NULL
      AND (p_space IS NULL OR rs.space_id=p_space)
      AND EXISTS(SELECT 1 FROM becomuna_auth.session_rooms(p_session) r WHERE r.space_id=rs.space_id)
      AND (NOT p_with_learners OR (now() BETWEEN e.starts_at-interval '1 day' AND e.ends_at+interval '2 days'
        -- Whoever could not be placed today, because a minor joined or an
        -- approval or place ended, no longer sees the learners either.
        AND becomuna_auth.session_room_staff_blocker(p_session,rs.person_id) IS NULL))
      AND (becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'facilitate_room')
        OR becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'manage_delivery')))
$$;

-- The adult now in charge of the learner's supervised room, checked in as its
-- primary. After a handoff that is the person who took over.
CREATE FUNCTION becomuna_auth.supervises_session_room(p_session uuid,p_space uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(
    SELECT 1 FROM class_sessions s JOIN supervision_blocks b ON b.event_id=s.event_id
    JOIN calendar_events e ON e.id=s.event_id
    JOIN supervision_staff ss ON ss.block_id=b.id AND ss.role='primary' AND ss.released_at IS NULL
    WHERE s.id=p_session AND ss.person_id=becomuna_auth.actor() AND (p_space IS NULL OR b.space_id=p_space)
      AND now()<=e.ends_at+interval '2 days'
      AND (SELECT de.kind FROM supervision_duty_events de WHERE de.supervision_staff_id=ss.id
        ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1) IN ('check_in','check_out')
      AND (becomuna_auth.has_role_permission(b.operation_id,NULL,NULL,'facilitate_room')
        OR becomuna_auth.has_role_permission(b.operation_id,NULL,NULL,'manage_delivery')))
$$;

-- Leads the whole session: its teaching staff, with the permission to deliver.
CREATE FUNCTION becomuna_auth.leads_session(p_session uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(
    SELECT 1 FROM session_staff ss JOIN class_sessions s ON s.id=ss.session_id
    JOIN classes c ON c.id=s.class_id JOIN deployments d ON d.id=c.deployment_id
    WHERE ss.session_id=p_session AND ss.person_id=becomuna_auth.actor()
      AND ss.role IN ('teacher','instructor','facilitator')
      AND becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'manage_delivery'))
$$;

-- Runs the learner's room of this session, or is its checked-in supervisor.
CREATE FUNCTION becomuna_auth.takes_room_attendance(p_session uuid,p_enrollment uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM becomuna_auth.session_learner_room(p_session,p_enrollment) r
    WHERE r.space_id IS NOT NULL AND (becomuna_auth.runs_session_room(p_session,r.space_id,true)
      OR becomuna_auth.supervises_session_room(p_session,r.space_id)))
$$;

-- Who reads a learner's attendance in this session: its teaching staff,
-- whoever runs the learner's room, or its checked-in supervisor.
CREATE FUNCTION becomuna_auth.takes_session_attendance(p_session uuid,p_enrollment uuid)
RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  RETURN becomuna_auth.leads_session(p_session) OR becomuna_auth.takes_room_attendance(p_session,p_enrollment);
END $$;

-- What the caller may do with a session's attendance now. Every attendance
-- command, roster and reminder decides by this.
--   staff   teaches the session, and still teaches the class or was arranged as
--           a substitute: everyone in it, until 96 hours after it ends
--   office  may write attendance for the class (registrar, administrator or
--           site leader): everyone in it, at any time
--   room    runs or supervises a room: only its learners, until two days after
-- whole_class says the first two are open, may_record any of the three. A
-- supervised session also needs its run, the caller's own unless they are the
-- office or in charge of a room.
CREATE FUNCTION becomuna_auth.session_attendance_access(p_occurrence uuid)
RETURNS TABLE(staff boolean, office boolean, room boolean, facilitated boolean, run_id uuid, ended_at timestamptz,
  closes_at timestamptz, whole_class boolean, may_record boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH known AS MATERIALIZED (
    SELECT cs.id,cs.state,cs.delivery_mode='facilitated' AS facilitated,ev.ends_at,
      coalesce(cs.actual_end,ev.ends_at) AS session_end,
      becomuna_auth.leads_session(cs.id) AND (EXISTS(SELECT 1 FROM class_staff_assignments a
          WHERE a.class_id=c.id AND a.person_id=becomuna_auth.actor() AND a.role IN ('teacher','instructor','facilitator')
            AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now()))
        OR EXISTS(SELECT 1 FROM session_staff_substitutions x
          WHERE x.session_id=cs.id AND x.incoming_id=becomuna_auth.actor())) AS staff,
      becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'write_attendance') AS office
    FROM class_sessions cs JOIN calendar_events ev ON ev.id=cs.event_id
    JOIN classes c ON c.id=cs.class_id JOIN deployments d ON d.id=c.deployment_id
    WHERE cs.id=p_occurrence
  ), held AS MATERIALIZED (
    SELECT k.*,CASE WHEN k.facilitated OR NOT (k.staff OR k.office)
      THEN becomuna_auth.runs_session_room(k.id,NULL,true) OR becomuna_auth.supervises_session_room(k.id,NULL)
      ELSE false END AS room
    FROM known k
  ), decided AS (
    SELECT h.*,r.id AS run_id,CASE WHEN h.facilitated THEN r.ended ELSE h.session_end END AS ended_at,
      h.state IN ('in_progress','completed') AND (NOT h.facilitated OR r.id IS NOT NULL) AS ready
    FROM held h LEFT JOIN LATERAL (
      SELECT run.id,
        least(coalesce(run.ended_at,run.started_at+interval '8 hours'),run.started_at+interval '8 hours') AS ended
      FROM session_delivery_runs run
      WHERE h.facilitated AND run.session_id=h.id AND run.delivery_mode='facilitated'
        AND (h.office OR h.room OR run.facilitator_id=becomuna_auth.actor())
        AND run.state IN ('running','ended') AND run.started_at<=now()
      ORDER BY run.started_at DESC,run.id LIMIT 1
    ) r ON true
  ), timed AS (
    SELECT x.*,x.ready AND (x.office OR (x.staff AND now()<x.ended_at+interval '96 hours')) AS whole_class FROM decided x
  )
  SELECT t.staff,t.office,t.room,t.facilitated,t.run_id,t.ended_at,
    CASE WHEN t.office THEN NULL WHEN t.staff THEN t.ended_at+interval '96 hours' WHEN t.room THEN t.ends_at+interval '2 days' END,
    t.whole_class,t.whole_class OR (t.ready AND t.room)
  FROM timed t
$$;

-- ---------------------------------------------------------------------------
-- 2. Leading a session: opening it, attendance, answers and the meeting link
-- ---------------------------------------------------------------------------
-- Everyone who leads the session, and whoever runs one of its rooms. Before,
-- only a person named "facilitator" found it.
CREATE OR REPLACE FUNCTION becomuna_auth.my_facilitated_sessions(
 p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL
) RETURNS TABLE(
 session_id uuid,class_id uuid,run_id uuid,state text,title text,
 starts_at timestamptz,ends_at timestamptz,actual_start timestamptz,actual_end timestamptz,
 operation_id uuid,site_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT s.id,s.class_id,r.id,s.state,e.title,e.starts_at,e.ends_at,
  s.actual_start,s.actual_end,d.operation_id,location.site_id
 FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id
 JOIN classes c ON c.id=s.class_id JOIN deployments d ON d.id=c.deployment_id
 LEFT JOIN LATERAL (
  SELECT rr.id AS run_id FROM session_delivery_runs rr
  WHERE rr.session_id=s.id ORDER BY rr.started_at DESC NULLS LAST,rr.id DESC LIMIT 1
 ) r0 ON true
 LEFT JOIN session_delivery_runs r ON r.id=r0.run_id
 LEFT JOIN LATERAL (
  SELECT CASE WHEN count(DISTINCT sp.site_id)=1 THEN min(sp.site_id::text)::uuid END AS site_id
  FROM resource_reservations rr JOIN spaces sp ON sp.id=rr.space_id
  WHERE rr.event_id=e.id AND rr.state IN ('confirmed','released')
 ) location ON true
 WHERE EXISTS(
  SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id
   AND ss.person_id=becomuna_auth.actor() AND ss.role IN ('teacher','instructor','facilitator')
  UNION ALL SELECT 1 FROM session_room_staff rs WHERE rs.session_id=s.id
   AND rs.person_id=becomuna_auth.actor() AND rs.ended_at IS NULL
 ) AND (p_after IS NULL OR s.id>p_after)
 ORDER BY s.id
 LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

-- A supervised session still takes its exact run; after a handoff the person
-- who took over the room records it, not only whoever opened the run.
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
 reason_text text:=nullif(btrim(p_reason),''); in_room boolean; audit_key uuid;
BEGIN
 IF p_revision IS NULL OR p_state IS NULL OR p_state NOT IN ('present','absent','late','excused','partial')
 THEN RAISE EXCEPTION 'invalid session attendance decision' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO sp FROM session_participants WHERE id=p_participant FOR UPDATE;
 SELECT * INTO ce FROM class_enrollments WHERE id=sp.class_enrollment_id;
 SELECT * INTO cs FROM class_sessions WHERE id=sp.session_id;
 SELECT * INTO access FROM becomuna_auth.session_attendance_access(sp.session_id);
 in_room:=coalesce(access.room,false) AND becomuna_auth.takes_room_attendance(sp.session_id,ce.id);
 -- Nobody records their own attendance.
 IF ce.id IS NULL OR ce.person_id=v_actor OR NOT coalesce(access.staff OR access.office OR in_room,false)
 THEN RAISE EXCEPTION 'attendance command not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_workspace_operation(ce.operation_id);
 IF p_site IS NOT NULL AND (
   (NOT access.staff AND NOT in_room AND NOT becomuna_auth.site_attendance_authorized(
     ce.operation_id,p_site,ce.deployment_id,ce.class_id,ce.person_id,'write_attendance'))
   OR NOT EXISTS(SELECT 1 FROM resource_reservations rr JOIN spaces s ON s.id=rr.space_id
     WHERE rr.event_id=cs.event_id AND rr.state IN ('confirmed','released') AND s.site_id=p_site AND s.kind<>'virtual')
   OR EXISTS(SELECT 1 FROM resource_reservations rr JOIN spaces s ON s.id=rr.space_id
     WHERE rr.event_id=cs.event_id AND rr.state IN ('confirmed','released') AND s.site_id<>p_site)
 ) THEN RAISE EXCEPTION 'attendance outside authorized site' USING ERRCODE='insufficient_privilege'; END IF;
 IF access.facilitated AND (p_run IS NULL OR access.run_id IS DISTINCT FROM p_run) OR NOT access.facilitated AND p_run IS NOT NULL
 THEN RAISE EXCEPTION 'exact facilitated run and host required' USING ERRCODE='insufficient_privilege'; END IF;
 -- Somebody who was there needs no reason. An absence does, excused or not.
 IF p_state IN ('absent','excused') AND reason_text IS NULL OR length(reason_text)>2000
 THEN RAISE EXCEPTION 'absence needs a reason' USING ERRCODE='check_violation'; END IF;
 audit_key:=md5('session-attendance-verification:'||p_revision::text)::uuid;
 SELECT * INTO existing FROM session_attendance WHERE id=p_revision;
 IF FOUND THEN
   IF existing.participant_id<>p_participant OR existing.recorded_by<>v_actor OR existing.state<>p_state
      OR existing.supersedes_id IS DISTINCT FROM p_expected_head
   THEN RAISE EXCEPTION 'session attendance replay conflict' USING ERRCODE='unique_violation'; END IF;
   SELECT * INTO receipt FROM audit_events WHERE id=audit_key;
   IF receipt.details->>'runId' IS DISTINCT FROM p_run::text OR receipt.details->>'explanation' IS DISTINCT FROM reason_text
   THEN RAISE EXCEPTION 'verification replay conflict' USING ERRCODE='unique_violation'; END IF;
   RETURN existing.id;
 END IF;
 IF cs.state NOT IN ('in_progress','completed')
 THEN RAISE EXCEPTION 'attendance requires open or completed session' USING ERRCODE='check_violation'; END IF;
 IF NOT (access.whole_class OR (access.may_record AND in_room))
 THEN RAISE EXCEPTION 'attendance window closed' USING ERRCODE='check_violation'; END IF;
 SELECT * INTO prior FROM session_attendance WHERE participant_id=sp.id AND is_current FOR UPDATE;
 IF prior.id IS DISTINCT FROM p_expected_head
 THEN RAISE EXCEPTION 'attendance revision conflict' USING ERRCODE='serialization_failure'; END IF;
 IF prior.id IS NOT NULL THEN UPDATE session_attendance SET is_current=false WHERE id=prior.id; END IF;
 INSERT INTO session_attendance(id,participant_id,recorded_by,state,observed_at,supersedes_id,is_current)
 VALUES(p_revision,p_participant,v_actor,p_state,v_now,prior.id,true);
 IF p_run IS NOT NULL OR reason_text IS NOT NULL THEN
   INSERT INTO audit_events(id,actor_id,action,object_type,object_id,occurred_at,details,auth_session_id)
   VALUES(audit_key,v_actor,CASE WHEN p_run IS NULL THEN 'session.attendance.explained' ELSE 'session.attendance.independently_verified' END,
     'session_attendance',p_revision,v_now,
     jsonb_strip_nulls(jsonb_build_object('runId',p_run,'participantId',p_participant,'explanation',reason_text,
       'effectiveEnd',access.ended_at,'windowClosesAt',access.closes_at)),p_session);
 END IF;
 RETURN p_revision;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.session_attendance_history(
  p_occurrence uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL,p_subject uuid DEFAULT NULL
) RETURNS TABLE(revision_id uuid, participant_id uuid, learner_id uuid, state text, recorded_by uuid,
  observed_at timestamptz, is_current boolean, supersedes_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH named AS MATERIALIZED (
    SELECT sp.id AS participant_id,sp.session_id,ce.id AS enrollment_id,ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id
    FROM session_participants sp JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
    WHERE sp.session_id=p_occurrence AND (p_subject IS NULL OR ce.person_id=p_subject)
  )
  SELECT a.id,n.participant_id,n.person_id,a.state,a.recorded_by,a.observed_at,a.is_current,a.supersedes_id
  FROM named n JOIN session_attendance a ON a.participant_id=n.participant_id
  WHERE becomuna_auth.require_workspace_operation(n.operation_id)=n.operation_id
    AND (
      n.person_id=becomuna_auth.actor()
      OR (
        EXISTS (SELECT 1 FROM session_staff ss WHERE ss.session_id=n.session_id
          AND ss.person_id=becomuna_auth.actor() AND ss.role IN ('teacher','instructor','facilitator'))
        AND (becomuna_auth.has_role_permission(n.operation_id,n.deployment_id,n.class_id,'manage_delivery')
          OR becomuna_auth.effective_grant(n.person_id,n.operation_id,n.deployment_id,n.class_id,'write_attendance'))
      )
      OR becomuna_auth.effective_grant(n.person_id,n.operation_id,n.deployment_id,n.class_id,'read_attendance')
      OR becomuna_auth.takes_session_attendance(n.session_id,n.enrollment_id)
      OR EXISTS (SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id=becomuna_auth.actor() AND ga.dependent_id=n.person_id AND ga.revoked_at IS NULL
          AND ga.valid_from<=now() AND (ga.valid_to IS NULL OR ga.valid_to>now())
          AND ga.scope @> '{"attendance":true}'::jsonb)
    )
    AND (p_after IS NULL OR a.id>p_after)
  ORDER BY a.id
  LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.session_attendance_verification_context(p_occurrence uuid)
RETURNS TABLE(requires_verification boolean, run_id uuid, closes_at timestamptz, verification_open boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH named AS MATERIALIZED (
    SELECT cs.id,d.operation_id
    FROM class_sessions cs JOIN classes c ON c.id=cs.class_id JOIN deployments d ON d.id=c.deployment_id
    WHERE cs.id=p_occurrence
  )
  SELECT a.facilitated,a.run_id,a.closes_at,a.may_record
  FROM named n CROSS JOIN LATERAL becomuna_auth.session_attendance_access(n.id) a
  WHERE becomuna_auth.require_workspace_operation(n.operation_id)=n.operation_id AND (a.staff OR a.office OR a.room)
$$;

-- An answer given aloud in a room can be entered by whoever runs that room.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_record_activity_response(
 p_session uuid,p_digest text,p_release uuid,p_participant uuid,p_response_id uuid,
 p_submission uuid,p_response jsonb,p_assisted boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $classroom$
DECLARE actor_id uuid; in_room boolean; rel session_activity_releases%ROWTYPE; r session_delivery_runs%ROWTYPE;
 sp session_participants%ROWTYPE; ce class_enrollments%ROWTYPE; prior session_activity_responses%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO rel FROM session_activity_releases WHERE id=p_release;
 SELECT * INTO r FROM session_delivery_runs WHERE id=rel.run_id FOR UPDATE;
 SELECT * INTO rel FROM session_activity_releases WHERE id=p_release FOR UPDATE;
 SELECT * INTO sp FROM session_participants WHERE id=p_participant;
 SELECT * INTO ce FROM class_enrollments WHERE id=sp.class_enrollment_id;
 in_room:=p_assisted AND NOT EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=r.session_id
   AND ss.person_id=actor_id AND ss.role IN ('teacher','instructor','facilitator'))
  AND EXISTS(SELECT 1 FROM becomuna_auth.session_learner_room(r.session_id,ce.id) x
   WHERE x.space_id IS NOT NULL AND becomuna_auth.runs_session_room(r.session_id,x.space_id,true));
 IF rel.id IS NULL OR r.id IS NULL OR sp.id IS NULL OR sp.session_id<>r.session_id OR ce.id IS NULL
  OR ce.state<>'active' OR ce.starts_at>clock_timestamp()
  OR (ce.ends_at IS NOT NULL AND ce.ends_at<=clock_timestamp())
  OR NOT EXISTS(SELECT 1 FROM enrollments e WHERE e.id=ce.enrollment_id AND e.state='active'
     AND e.starts_at<=clock_timestamp() AND (e.ends_at IS NULL OR e.ends_at>clock_timestamp()))
  OR p_response IS NULL OR p_assisted IS NULL
  OR NOT (p_assisted=false AND ce.person_id=actor_id OR p_assisted=true AND (EXISTS(
    SELECT 1 FROM session_staff ss WHERE ss.session_id=r.session_id AND ss.person_id=actor_id
    AND ss.role IN ('teacher','instructor','facilitator')) OR in_room))
 THEN RAISE EXCEPTION 'activity response not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_workspace_operation(ce.operation_id);
 IF p_assisted AND NOT in_room THEN PERFORM becomuna_auth.require_session_staff(r.session_id,actor_id); END IF;
 SELECT * INTO prior FROM session_activity_responses WHERE id=p_response_id;
 IF prior.id IS NOT NULL THEN
  IF prior.release_id=rel.id AND prior.participant_id=sp.id
    AND prior.client_submission_id=p_submission AND prior.response=p_response
    AND prior.recorded_by=actor_id AND prior.assisted=p_assisted THEN RETURN prior.id; END IF;
  RAISE EXCEPTION 'activity response replay mismatch' USING ERRCODE='unique_violation';
 END IF;
 IF r.state<>'running' OR rel.closed_at IS NOT NULL
 THEN RAISE EXCEPTION 'activity response not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 INSERT INTO session_activity_responses(id,release_id,participant_id,recorded_by,client_submission_id,response,assisted,submitted_at)
 VALUES(p_response_id,rel.id,sp.id,actor_id,p_submission,p_response,p_assisted,clock_timestamp());
 RETURN p_response_id;
END $classroom$;

CREATE OR REPLACE FUNCTION enforce_delivery_response() RETURNS trigger
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE release_row session_activity_releases%ROWTYPE; run_row session_delivery_runs%ROWTYPE; learner uuid;
BEGIN
  SELECT * INTO release_row FROM session_activity_releases WHERE id=NEW.release_id;
  SELECT * INTO run_row FROM session_delivery_runs WHERE id=release_row.run_id;
  SELECT e.person_id INTO learner FROM session_participants sp JOIN class_enrollments e ON e.id=sp.class_enrollment_id
    WHERE sp.id=NEW.participant_id AND sp.session_id=run_row.session_id;
  IF learner IS NULL OR NEW.submitted_at<release_row.released_at OR
     (release_row.closed_at IS NOT NULL AND NEW.submitted_at>release_row.closed_at) OR
     (run_row.ended_at IS NOT NULL AND NEW.submitted_at>run_row.ended_at) OR
     (NOT NEW.assisted AND NEW.recorded_by<>learner) OR
     (NEW.assisted AND NOT EXISTS(SELECT 1 FROM session_staff WHERE session_id=run_row.session_id AND person_id=NEW.recorded_by)
       AND NOT EXISTS(SELECT 1 FROM session_room_staff WHERE session_id=run_row.session_id AND person_id=NEW.recorded_by AND ended_at IS NULL)) THEN
    RAISE EXCEPTION 'invalid session response context' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;

-- The meeting link also opens for whoever runs a room, so the room can join.
-- Staff can open it half an hour early, to set up and test the room.
CREATE OR REPLACE FUNCTION becomuna_auth.resolve_class_session_meeting_eligibility(
  p_session uuid,p_digest text,p_occurrence uuid,p_organization uuid,
  p_operation uuid,p_site uuid,p_kind text
) RETURNS TABLE(association_id uuid,meeting_id uuid,resource_id uuid,
  version_id uuid,owner_id uuid,provider text,canonical_url text,access_envelope text,
  connection_id uuid,actor_id uuid,participation text,consumer_id uuid)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session,p_digest);
  v_now timestamptz := clock_timestamp();
  v_scope record;
  v_session record;
  v_launch record;
  v_is_learner boolean;
  v_is_staff boolean;
BEGIN
  IF p_kind IS NULL OR p_kind NOT IN ('external','native') THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  SELECT * INTO v_scope FROM becomuna_auth.instruction_resource_scope('occurrence',p_occurrence);
  IF NOT FOUND OR v_scope.organization_id IS DISTINCT FROM p_organization
    OR (p_operation IS NOT NULL AND v_scope.operation_id IS DISTINCT FROM p_operation)
    OR (p_site IS NOT NULL AND v_scope.site_id IS DISTINCT FROM p_site) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  SELECT s.id,s.class_id,s.event_id,s.delivery_mode,d.id AS deployment_id,e.starts_at
    INTO v_session
    FROM public.class_sessions s
    JOIN public.classes c ON c.id=s.class_id
    JOIN public.deployments d ON d.id=c.deployment_id
    JOIN public.operations o ON o.id=d.operation_id
    JOIN public.organizations org ON org.id=o.operator_id
    JOIN public.calendar_events e ON e.id=s.event_id
    JOIN public.calendars cal ON cal.id=e.calendar_id AND cal.operation_id=o.id
    WHERE s.id=p_occurrence AND s.state IN ('scheduled','in_progress')
      AND s.delivery_mode IN ('online_live','blended','facilitated')
      AND e.state='scheduled' AND e.starts_at-interval '30 minutes'<=v_now AND e.ends_at>v_now
      AND c.state='active' AND (c.ends_at IS NULL OR c.ends_at>v_now)
      AND d.state='active' AND (d.ends_at IS NULL OR d.ends_at>v_now)
      AND o.status='active' AND org.status='active';
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  -- Only active enrolled learners and assigned instructional staff may launch.
  -- Facilitated delivery uses the local staff-controlled shared launch.
  v_is_learner := v_session.starts_at<=v_now AND v_session.delivery_mode IN ('online_live','blended') AND EXISTS(
    SELECT 1 FROM public.class_enrollments ce JOIN public.enrollments en ON en.id=ce.enrollment_id
    WHERE ce.class_id=v_session.class_id AND ce.person_id=v_actor
      AND ce.state='active' AND ce.starts_at<=v_now AND (ce.ends_at IS NULL OR ce.ends_at>v_now)
      AND en.state='active' AND en.starts_at<=v_now AND (en.ends_at IS NULL OR en.ends_at>v_now)
  );
  v_is_staff := EXISTS(
    SELECT 1 FROM public.session_staff ss
    WHERE ss.session_id=p_occurrence AND ss.person_id=v_actor
      AND ss.role IN ('teacher','instructor','facilitator')
  ) AND becomuna_auth.has_role_permission(v_scope.operation_id,v_session.deployment_id,v_session.class_id,'manage_delivery');
  IF NOT v_is_staff AND v_session.delivery_mode IN ('online_live','blended') THEN
    v_is_staff := EXISTS(
      SELECT 1 FROM public.class_staff_assignments a
      WHERE a.class_id=v_session.class_id AND a.person_id=v_actor
        AND a.role IN ('teacher','instructor','facilitator')
        AND a.valid_from<=v_now AND (a.valid_to IS NULL OR a.valid_to>v_now)
    );
  END IF;
  IF NOT v_is_staff THEN v_is_staff := becomuna_auth.runs_session_room(p_occurrence,NULL,true); END IF;
  IF NOT COALESCE(v_is_learner,false) AND NOT COALESCE(v_is_staff,false) THEN
    RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501';
  END IF;
  IF v_session.delivery_mode='facilitated' THEN
    PERFORM becomuna_auth.require_session_staff(p_occurrence,v_actor);
  END IF;
  SELECT a.id AS association_id,m.id AS meeting_id,r.id AS resource_id,
    v.id AS version_id,r.owner_id,r.provider,v.canonical_url,v.access_envelope,r.connection_id
    INTO v_launch
    FROM public.event_virtual_meetings a
    JOIN public.virtual_meetings m ON m.id=a.meeting_id AND m.resource_id=a.resource_id
    JOIN public.external_resources r ON r.id=m.resource_id
    JOIN public.organizations own ON own.id=r.owner_id
    JOIN public.external_resource_versions v ON v.id=a.resource_version_id AND v.resource_id=r.id
    LEFT JOIN public.external_resource_grants g ON g.id=a.grant_id
      AND g.resource_id=r.id AND g.grantee_id=a.consumer_id
    WHERE a.event_id=v_session.event_id AND a.consumer_id=v_scope.organization_id
      AND a.detached_at IS NULL AND m.state='active' AND r.state='active'
      AND own.status='active' AND r.resource_kind='meeting'
      AND ((p_kind='external' AND r.provider IN ('zoom','teams','google_meet'))
        OR (p_kind='native' AND r.provider='native' AND EXISTS (
          SELECT 1 FROM public.provider_connections pc
          WHERE pc.id=r.connection_id AND pc.owner_id=r.owner_id
            AND pc.provider='native' AND pc.state='active'
        )))
      AND v.resolution_state IN ('recognized','resolved','restricted')
      AND ((r.owner_id=a.consumer_id AND a.grant_id IS NULL) OR
        (r.owner_id<>a.consumer_id AND g.purpose='meeting' AND g.revoked_at IS NULL
          AND g.valid_from<=v_now AND (g.valid_to IS NULL OR g.valid_to>v_now)));
  IF NOT FOUND THEN RAISE EXCEPTION 'Meeting unavailable' USING ERRCODE='42501'; END IF;
  RETURN QUERY SELECT v_launch.association_id,v_launch.meeting_id,v_launch.resource_id,
    v_launch.version_id,v_launch.owner_id,v_launch.provider,v_launch.canonical_url,v_launch.access_envelope,
    v_launch.connection_id,v_actor,
    CASE WHEN COALESCE(v_is_staff,false) THEN 'presenter' ELSE 'participant' END,
    v_scope.organization_id;
END $$;

-- Rooms of one class can share its learners when some of them join online, so
-- a room need not hold the whole class. Its places are checked when learners
-- are put in it. Without a chosen site the room's own site is used, so one
-- session can take rooms at several sites.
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
  PERFORM becomuna_auth.require_led_sites(d.operation_id,d.id,c.id,'write_catalog',ARRAY[(SELECT x.site_id FROM spaces x WHERE x.id=p_space)]);
 SELECT * INTO e FROM calendar_events WHERE id=s.event_id FOR UPDATE;
 SELECT * INTO sp FROM spaces WHERE id=p_space FOR UPDATE;
 IF sp.id IS NULL OR (p_site IS NOT NULL AND sp.site_id IS DISTINCT FROM p_site) OR NOT EXISTS(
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
 IF s.delivery_mode<>'blended' AND sp.capacity IS NOT NULL AND (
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

-- ---------------------------------------------------------------------------
-- 3. The rooms of a session on one page
-- ---------------------------------------------------------------------------
-- 'lead' sees every room, 'room' only their own. Whoever schedules the class
-- sees it as a lead does.
CREATE FUNCTION becomuna_auth.session_room_access(p_session uuid)
RETURNS TABLE(role text,can_place_staff boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH target AS MATERIALIZED (
    SELECT s.id,s.class_id,d.operation_id FROM class_sessions s JOIN classes c ON c.id=s.class_id
    JOIN deployments d ON d.id=c.deployment_id WHERE s.id=p_session AND becomuna_auth.actor() IS NOT NULL
  ), rights AS MATERIALIZED (
    SELECT t.operation_id,becomuna_auth.can_schedule_class(t.class_id) AS schedules,
      becomuna_auth.leads_session(t.id) AS leads,becomuna_auth.runs_session_room(t.id,NULL,false) AS runs
    FROM target t
  )
  SELECT CASE WHEN r.leads OR r.schedules THEN 'lead' ELSE 'room' END,r.schedules
  FROM rights r WHERE (r.leads OR r.schedules OR r.runs)
    AND becomuna_auth.require_workspace_operation(r.operation_id)=r.operation_id
$$;

CREATE FUNCTION becomuna_auth.session_room_overview(p_session uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_role text; v_place boolean; v_leads boolean; v_run session_delivery_runs%ROWTYPE; v_result jsonb;
BEGIN
  SELECT a.role,a.can_place_staff INTO v_role,v_place FROM becomuna_auth.session_room_access(p_session) a;
  IF v_role IS NULL THEN RETURN NULL; END IF;
  v_leads:=becomuna_auth.leads_session(p_session);
  SELECT * INTO v_run FROM session_delivery_runs r WHERE r.session_id=p_session AND r.started_at IS NOT NULL
  ORDER BY r.started_at DESC,r.id LIMIT 1;
  -- Names and marks go to whoever leads the session or runs the room. Somebody
  -- who only schedules sees the counts of places, and a name or a mark only
  -- where they may already read it.
  WITH rooms AS MATERIALIZED (
    SELECT r.*,v_leads OR becomuna_auth.runs_session_room(p_session,r.space_id,true) AS taught
    FROM becomuna_auth.session_rooms(p_session) r
    WHERE v_role='lead' OR becomuna_auth.runs_session_room(p_session,r.space_id,false)
  ), people AS MATERIALIZED (
    SELECT x.class_enrollment_id,x.person_id,x.participant_id,place.space_id,place.known,
      att.id AS revision_id,att.state AS mark,ce.operation_id,ce.deployment_id,ce.class_id,
      v_leads OR EXISTS(SELECT 1 FROM rooms r WHERE r.space_id=place.space_id AND r.taught) AS taught
    FROM becomuna_auth.session_expected_learners(p_session) x
    JOIN class_enrollments ce ON ce.id=x.class_enrollment_id
    LEFT JOIN LATERAL (SELECT l.space_id,true AS known
      FROM becomuna_auth.session_learner_room(p_session,x.class_enrollment_id) l) place ON true
    LEFT JOIN session_attendance att ON att.participant_id=x.participant_id AND att.is_current
  ), seen AS MATERIALIZED (
    SELECT p.*,p.taught OR becomuna_auth.effective_grant(p.person_id,p.operation_id,p.deployment_id,p.class_id,'read_learner') AS named,
      p.taught OR becomuna_auth.effective_grant(p.person_id,p.operation_id,p.deployment_id,p.class_id,'read_attendance') AS marks_shown
    FROM people p WHERE v_role='lead' OR p.taught
  ), answers AS MATERIALIZED (
    SELECT DISTINCT rel.id AS release_id,s.space_id,s.class_enrollment_id,resp.response->>'answer' AS answer
    FROM session_activity_releases rel JOIN session_activity_responses resp ON resp.release_id=rel.id
    JOIN seen s ON s.participant_id=resp.participant_id
    WHERE rel.run_id=v_run.id AND s.taught
  )
  SELECT jsonb_build_object(
    'occurrenceId',s.id,'classId',s.class_id,'title',e.title,'state',s.state,'deliveryMode',s.delivery_mode,
    'startsAt',e.starts_at,'endsAt',e.ends_at,'timezone',becomuna_auth.event_time_zone(e.id),
    'readAt',clock_timestamp(),'runId',v_run.id,'running',coalesce(v_run.state='running',false),
    'role',v_role,'canPlaceStaff',v_place,'teaches',v_leads,
    'learnersShown',v_leads OR EXISTS(SELECT 1 FROM rooms r WHERE r.taught),
    'attendanceOpen',coalesce((SELECT x.may_record FROM becomuna_auth.session_attendance_access(p_session) x),false),
    'lead',coalesce((SELECT jsonb_agg(DISTINCT concat_ws(' ',coalesce(nullif(btrim(p.preferred_name),''),p.given_name),p.family_name))
      FROM session_staff ss JOIN persons p ON p.id=ss.person_id
      WHERE ss.session_id=s.id AND ss.role IN ('teacher','instructor','facilitator')),'[]'::jsonb),
    'rooms',coalesce((SELECT jsonb_agg(jsonb_build_object(
      'spaceId',r.space_id,'name',r.room_name,'siteName',r.site_name,'capacity',r.capacity,
      'expected',(SELECT count(*) FROM seen x WHERE x.space_id=r.space_id),
      'attendanceShown',r.taught,
      'marked',(SELECT count(*) FROM seen x WHERE x.space_id=r.space_id AND x.taught AND x.mark IS NOT NULL),
      'present',(SELECT count(*) FROM seen x WHERE x.space_id=r.space_id AND x.taught AND x.mark IN ('present','late','partial')),
      'staff',coalesce((SELECT jsonb_agg(jsonb_build_object('id',rs.id,'personId',rs.person_id,
          'name',concat_ws(' ',coalesce(nullif(btrim(p.preferred_name),''),p.given_name),p.family_name),
          'isActor',rs.person_id=becomuna_auth.actor(),'lastContactAt',rs.last_contact_at,
          'recentlySeen',coalesce(rs.last_contact_at>=now()-interval '90 seconds',false)) ORDER BY rs.created_at,rs.id)
        FROM session_room_staff rs JOIN persons p ON p.id=rs.person_id
        WHERE rs.session_id=s.id AND rs.space_id=r.space_id AND rs.ended_at IS NULL),'[]'::jsonb),
      'connection',(SELECT jsonb_build_object('state',u.connection,'reportedAt',u.created_at,'reportedBy',
          concat_ws(' ',coalesce(nullif(btrim(p.preferred_name),''),p.given_name),p.family_name),
          'old',u.created_at<now()-interval '15 minutes')
        FROM session_room_updates u JOIN persons p ON p.id=u.author_id
        WHERE u.session_id=s.id AND u.space_id=r.space_id AND u.connection IS NOT NULL ORDER BY u.created_at DESC,u.id LIMIT 1),
      'equipment',(SELECT jsonb_build_object('state',u.equipment,'reportedAt',u.created_at,'reportedBy',
          concat_ws(' ',coalesce(nullif(btrim(p.preferred_name),''),p.given_name),p.family_name),
          'old',u.created_at<now()-interval '15 minutes')
        FROM session_room_updates u JOIN persons p ON p.id=u.author_id
        WHERE u.session_id=s.id AND u.space_id=r.space_id AND u.equipment IS NOT NULL ORDER BY u.created_at DESC,u.id LIMIT 1),
      'helpAskedAt',(SELECT CASE WHEN u.needs_help THEN u.created_at END FROM session_room_updates u
        WHERE u.session_id=s.id AND u.space_id=r.space_id AND u.needs_help IS NOT NULL ORDER BY u.created_at DESC,u.id LIMIT 1)
      ) ORDER BY r.site_name,r.room_name,r.space_id) FROM rooms r),'[]'::jsonb),
    'learners',coalesce((SELECT jsonb_agg(jsonb_build_object('classEnrollmentId',x.class_enrollment_id,
        'participantId',x.participant_id,'personId',x.person_id,
        'name',concat_ws(' ',coalesce(nullif(btrim(p.preferred_name),''),p.given_name),p.family_name),
        'spaceId',x.space_id,'placed',coalesce(x.known,false),'canMark',x.taught AND x.person_id<>becomuna_auth.actor(),
        'attendance',CASE WHEN x.marks_shown AND x.revision_id IS NOT NULL THEN jsonb_build_object('revisionId',x.revision_id,'state',x.mark) END)
        ORDER BY p.family_name,p.given_name,x.class_enrollment_id)
      FROM seen x JOIN persons p ON p.id=x.person_id WHERE x.named),'[]'::jsonb),
    'unnamedLearners',(SELECT count(*) FROM seen x WHERE NOT x.named),
    'updates',coalesce((SELECT jsonb_agg(jsonb_build_object('id',u.id,'at',u.created_at,'spaceId',u.space_id,
        'by',concat_ws(' ',coalesce(nullif(btrim(p.preferred_name),''),p.given_name),p.family_name),
        'connection',u.connection,'equipment',u.equipment,'needsHelp',u.needs_help,'note',u.note)
        ORDER BY u.created_at DESC,u.id)
      FROM (SELECT x.* FROM session_room_updates x WHERE x.session_id=s.id
          AND (v_role='lead' OR x.space_id IS NULL OR x.space_id IN (SELECT r.space_id FROM rooms r))
        ORDER BY x.created_at DESC,x.id LIMIT 50) u JOIN persons p ON p.id=u.author_id),'[]'::jsonb),
    'activities',coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,
        'title',CASE WHEN jsonb_typeof(a.prompt->'title')='string' THEN a.prompt->>'title' ELSE 'Activity' END,
        'body',CASE WHEN jsonb_typeof(a.prompt->'body')='string' THEN a.prompt->>'body' ELSE '' END,
        'options',CASE WHEN a.prompt->>'kind'='poll' THEN a.prompt->'options' ELSE '[]'::jsonb END,
        'releasedAt',a.released_at,'closedAt',a.closed_at,
        'places',(SELECT coalesce(jsonb_agg(jsonb_build_object('spaceId',pl.space_id,
            'expected',(SELECT count(*) FROM seen x WHERE x.space_id IS NOT DISTINCT FROM pl.space_id),
            'answered',(SELECT count(DISTINCT w.class_enrollment_id) FROM answers w
              WHERE w.release_id=a.id AND w.space_id IS NOT DISTINCT FROM pl.space_id),
            'counts',CASE WHEN a.prompt->>'kind'='poll' THEN (SELECT jsonb_agg((SELECT count(DISTINCT w.class_enrollment_id)
                FROM answers w WHERE w.release_id=a.id AND w.space_id IS NOT DISTINCT FROM pl.space_id AND w.answer=o.value) ORDER BY o.ordinality)
              FROM jsonb_array_elements_text(a.prompt->'options') WITH ORDINALITY o(value,ordinality)) ELSE '[]'::jsonb END)
            ORDER BY pl.position),'[]'::jsonb)
          FROM (SELECT r.space_id,row_number() OVER (ORDER BY r.site_name,r.room_name,r.space_id) AS position FROM rooms r WHERE r.taught
            UNION ALL SELECT NULL,1000000 WHERE EXISTS(SELECT 1 FROM seen x WHERE x.taught AND x.space_id IS NULL)) pl))
        ORDER BY a.released_at DESC,a.id)
      FROM (SELECT rel.* FROM session_activity_releases rel WHERE rel.run_id=v_run.id AND EXISTS(SELECT 1 FROM rooms r WHERE r.taught)
        ORDER BY rel.released_at DESC,rel.id LIMIT 20) a),'[]'::jsonb)
  ) INTO v_result
  FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id WHERE s.id=p_session;
  RETURN v_result;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Putting somebody in charge of a room, and replacing them
-- ---------------------------------------------------------------------------
CREATE FUNCTION becomuna_auth.session_person_busy(p_session uuid,p_person uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id
    CROSS JOIN LATERAL becomuna_auth.calendar_person_bookings(p_person,e.starts_at,e.ends_at) b
    WHERE s.id=p_session AND b.event_id<>e.id)
$$;

CREATE FUNCTION becomuna_auth.session_room_staff_choices(p_session uuid)
RETURNS TABLE(person_id uuid,person_name text,busy boolean,needs_approval boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH target AS MATERIALIZED (
    SELECT s.id,d.operation_id FROM class_sessions s JOIN classes c ON c.id=s.class_id
    JOIN deployments d ON d.id=c.deployment_id WHERE s.id=p_session AND becomuna_auth.can_schedule_class(c.id)
  ), allowed AS MATERIALIZED (
    SELECT t.* FROM target t WHERE becomuna_auth.require_workspace_operation(t.operation_id)=t.operation_id
  ), working AS MATERIALIZED (
    SELECT DISTINCT t.id AS session_id,a.person_id FROM allowed t JOIN staff_assignments a ON a.operation_id=t.operation_id
    WHERE NOT EXISTS(SELECT 1 FROM session_room_staff rs
      WHERE rs.session_id=t.id AND rs.person_id=a.person_id AND rs.ended_at IS NULL)
  ), judged AS MATERIALIZED (
    SELECT w.*,becomuna_auth.session_room_staff_blocker(w.session_id,w.person_id) AS blocker FROM working w
  )
  SELECT j.person_id,concat_ws(' ',coalesce(nullif(btrim(p.preferred_name),''),p.given_name),p.family_name),
    becomuna_auth.session_person_busy(j.session_id,j.person_id),j.blocker IS NOT NULL
  FROM judged j JOIN persons p ON p.id=j.person_id AND p.status='active'
  WHERE j.blocker IS NULL OR j.blocker='clearance'
  ORDER BY p.family_name,p.given_name,j.person_id LIMIT 201
$$;

-- Tells a person that their part in a session changed.
CREATE FUNCTION becomuna_auth.notify_session_staff(p_source uuid,p_session uuid,p_person uuid,p_change text)
RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=public,pg_temp AS $$
  INSERT INTO notifications(id,person_id,kind,payload,state)
  SELECT md5('session-staff:'||p_change||':'||p_source::text||':'||p_person::text)::uuid,p_person,'workflow',
    jsonb_build_object('event','session.staff.changed','change',p_change,'classSessionId',s.id::text,
      'startsAt',to_char(e.starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"')),'unread'
  FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id
  WHERE s.id=p_session AND p_person IS DISTINCT FROM becomuna_auth.actor()
  ON CONFLICT (id) DO NOTHING
$$;

-- Places somebody in a room, in the same step replacing whoever had it when
-- one is named. With p_later the same change is made to the class's later
-- sessions in that room; a session they cannot take is left as it is.
CREATE FUNCTION becomuna_auth.place_session_room_staff(
  p_session uuid,p_digest text,p_id uuid,p_occurrence uuid,p_space uuid,p_person uuid,
  p_replaces uuid,p_reason text,p_accept_busy boolean,p_later boolean
) RETURNS TABLE(placement_id uuid,later_placed integer,later_left integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_digest); v_reason text:=nullif(btrim(p_reason),'');
  v_scope record; v_old session_room_staff%ROWTYPE; v_prior session_room_staff%ROWTYPE; v_now timestamptz:=clock_timestamp();
  v_blocker text; v_later record; v_placed integer:=0; v_left integer:=0;
BEGIN
  SELECT s.id,s.class_id,s.state,d.operation_id,d.id AS deployment_id,e.starts_at,e.ends_at,r.site_id INTO v_scope
  FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id JOIN classes c ON c.id=s.class_id
  JOIN deployments d ON d.id=c.deployment_id
  JOIN LATERAL (SELECT x.site_id FROM becomuna_auth.session_rooms(s.id) x WHERE x.space_id=p_space) r ON true
  WHERE s.id=p_occurrence FOR UPDATE OF s;
  IF v_scope.id IS NULL OR NOT becomuna_auth.can_schedule_class(v_scope.class_id) THEN
    RAISE EXCEPTION 'session room not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_workspace_operation(v_scope.operation_id);
  PERFORM becomuna_auth.require_led_sites(v_scope.operation_id,v_scope.deployment_id,v_scope.class_id,'write_catalog',ARRAY[v_scope.site_id]);
  SELECT * INTO v_prior FROM session_room_staff WHERE id=p_id;
  IF v_prior.id IS NOT NULL THEN
    IF v_prior.session_id=p_occurrence AND v_prior.space_id=p_space AND v_prior.person_id=p_person
      AND v_prior.assigned_by=v_actor THEN RETURN QUERY SELECT v_prior.id,NULL::integer,NULL::integer; RETURN; END IF;
    RAISE EXCEPTION 'room placement replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  IF v_scope.state NOT IN ('scheduled','in_progress') OR (v_scope.state='scheduled' AND v_scope.ends_at<=v_now) THEN
    RAISE EXCEPTION 'session staffing is closed' USING ERRCODE='check_violation';
  END IF;
  IF p_replaces IS NOT NULL THEN
    SELECT * INTO v_old FROM session_room_staff
    WHERE id=p_replaces AND session_id=p_occurrence AND space_id=p_space FOR UPDATE;
    IF v_old.id IS NULL OR v_old.ended_at IS NOT NULL OR v_old.person_id=p_person THEN
      RAISE EXCEPTION 'room placement has changed' USING ERRCODE='serialization_failure';
    END IF;
    IF v_reason IS NULL OR char_length(v_reason)>500 THEN
      RAISE EXCEPTION 'room replacement needs a reason' USING ERRCODE='check_violation';
    END IF;
  END IF;
  IF EXISTS(SELECT 1 FROM session_room_staff WHERE session_id=p_occurrence AND person_id=p_person AND ended_at IS NULL) THEN
    RAISE EXCEPTION 'person already has a room in this session' USING ERRCODE='check_violation';
  END IF;
  v_blocker:=becomuna_auth.session_room_staff_blocker(p_occurrence,p_person);
  IF v_blocker='clearance' THEN
    RAISE EXCEPTION 'room supervision approval needed' USING ERRCODE='check_violation';
  ELSIF v_blocker IS NOT NULL THEN
    RAISE EXCEPTION 'person cannot take this room' USING ERRCODE='check_violation';
  END IF;
  IF becomuna_auth.session_person_busy(p_occurrence,p_person) AND p_accept_busy IS NOT TRUE THEN
    RAISE EXCEPTION 'class session clash not accepted' USING ERRCODE='exclusion_violation';
  END IF;
  IF v_old.id IS NOT NULL THEN
    UPDATE session_room_staff SET ended_at=v_now,ended_by=v_actor,end_reason=v_reason WHERE id=v_old.id;
    PERFORM becomuna_auth.notify_session_staff(v_old.id,p_occurrence,v_old.person_id,'room_ended');
  END IF;
  INSERT INTO session_room_staff(id,session_id,space_id,person_id,assigned_by) VALUES(p_id,p_occurrence,p_space,p_person,v_actor);
  PERFORM becomuna_auth.notify_session_staff(p_id,p_occurrence,p_person,'room');
  IF p_later THEN
    FOR v_later IN SELECT s.id FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id
      WHERE s.class_id=v_scope.class_id AND s.state='scheduled' AND e.state='scheduled' AND e.starts_at>v_scope.starts_at
        AND EXISTS(SELECT 1 FROM becomuna_auth.session_rooms(s.id) r WHERE r.space_id=p_space)
      ORDER BY e.starts_at,s.id LIMIT 200 FOR UPDATE OF s
    LOOP
      IF EXISTS(SELECT 1 FROM session_room_staff x WHERE x.session_id=v_later.id AND x.person_id=p_person AND x.ended_at IS NULL)
        OR becomuna_auth.session_room_staff_blocker(v_later.id,p_person) IS NOT NULL
        OR becomuna_auth.session_person_busy(v_later.id,p_person) THEN
        v_left:=v_left+1;
        CONTINUE;
      END IF;
      IF v_old.id IS NOT NULL THEN
        UPDATE session_room_staff SET ended_at=v_now,ended_by=v_actor,end_reason=v_reason
        WHERE session_id=v_later.id AND space_id=p_space AND person_id=v_old.person_id AND ended_at IS NULL;
      END IF;
      INSERT INTO session_room_staff(id,session_id,space_id,person_id,assigned_by)
      VALUES(md5('session-room-later:'||p_id::text||':'||v_later.id::text)::uuid,v_later.id,p_space,p_person,v_actor);
      v_placed:=v_placed+1;
    END LOOP;
  END IF;
  INSERT INTO audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
  VALUES(gen_random_uuid(),v_actor,p_session,'class_session.room_staff_placed','class_session',p_occurrence,v_now,
    jsonb_strip_nulls(jsonb_build_object('placementId',p_id,'spaceId',p_space,'personId',p_person,
      'replacedPersonId',v_old.person_id,'reason',CASE WHEN v_old.id IS NOT NULL THEN v_reason END,'laterSessions',v_placed)));
  RETURN QUERY SELECT p_id,v_placed,v_left;
END $$;

CREATE FUNCTION becomuna_auth.end_session_room_staff(p_session uuid,p_digest text,p_occurrence uuid,p_placement uuid,p_reason text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_digest); v_reason text:=nullif(btrim(p_reason),'');
  v_old session_room_staff%ROWTYPE; v_class uuid; v_operation uuid; v_now timestamptz:=clock_timestamp();
BEGIN
  SELECT * INTO v_old FROM session_room_staff WHERE id=p_placement AND session_id=p_occurrence FOR UPDATE;
  SELECT s.class_id,d.operation_id INTO v_class,v_operation FROM class_sessions s JOIN classes c ON c.id=s.class_id
  JOIN deployments d ON d.id=c.deployment_id WHERE s.id=v_old.session_id;
  IF v_class IS NULL OR NOT becomuna_auth.can_schedule_class(v_class) THEN
    RAISE EXCEPTION 'session room not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_workspace_operation(v_operation);
  IF v_reason IS NULL OR char_length(v_reason)>500 THEN
    RAISE EXCEPTION 'room replacement needs a reason' USING ERRCODE='check_violation';
  END IF;
  IF v_old.ended_at IS NOT NULL THEN RETURN v_old.id; END IF;
  UPDATE session_room_staff SET ended_at=v_now,ended_by=v_actor,end_reason=v_reason WHERE id=v_old.id;
  PERFORM becomuna_auth.notify_session_staff(v_old.id,v_old.session_id,v_old.person_id,'room_ended');
  INSERT INTO audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
  VALUES(gen_random_uuid(),v_actor,p_session,'class_session.room_staff_ended','class_session',v_old.session_id,v_now,
    jsonb_build_object('placementId',v_old.id,'spaceId',v_old.space_id,'personId',v_old.person_id,'reason',v_reason));
  RETURN v_old.id;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Learners' places, reports from a room, and the open page of its staff
-- ---------------------------------------------------------------------------
CREATE FUNCTION becomuna_auth.place_session_learners(
  p_session uuid,p_digest text,p_occurrence uuid,p_space uuid,p_enrollments uuid[]
) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_digest); v_role text; v_state text; v_capacity integer;
  v_wanted uuid[];
BEGIN
  SELECT a.role INTO v_role FROM becomuna_auth.session_room_access(p_occurrence) a;
  IF v_role IS DISTINCT FROM 'lead' THEN
    RAISE EXCEPTION 'session room not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT s.state INTO v_state FROM class_sessions s WHERE s.id=p_occurrence FOR UPDATE;
  SELECT array_agg(DISTINCT x.class_enrollment_id) INTO v_wanted FROM becomuna_auth.session_expected_learners(p_occurrence) x
  WHERE x.class_enrollment_id=ANY(p_enrollments);
  IF v_state='cancelled' OR coalesce(cardinality(p_enrollments),0) NOT BETWEEN 1 AND 500
    OR cardinality(v_wanted) IS DISTINCT FROM (SELECT count(DISTINCT i)::integer FROM unnest(p_enrollments) i)
    OR (p_space IS NOT NULL AND NOT EXISTS(SELECT 1 FROM becomuna_auth.session_rooms(p_occurrence) r WHERE r.space_id=p_space)) THEN
    RAISE EXCEPTION 'learner places have changed' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO session_room_learners(id,session_id,class_enrollment_id,space_id,placed_by,placed_at)
  SELECT gen_random_uuid(),p_occurrence,i,p_space,v_actor,clock_timestamp() FROM unnest(v_wanted) i
  ON CONFLICT (session_id,class_enrollment_id)
  DO UPDATE SET space_id=EXCLUDED.space_id,placed_by=EXCLUDED.placed_by,placed_at=EXCLUDED.placed_at
  WHERE session_room_learners.space_id IS DISTINCT FROM EXCLUDED.space_id;
  SELECT r.capacity INTO v_capacity FROM becomuna_auth.session_rooms(p_occurrence) r WHERE r.space_id=p_space;
  IF v_capacity<(SELECT count(*) FROM becomuna_auth.session_expected_learners(p_occurrence) x
    CROSS JOIN LATERAL becomuna_auth.session_learner_room(p_occurrence,x.class_enrollment_id) l WHERE l.space_id=p_space) THEN
    RAISE EXCEPTION 'room has no space for these learners' USING ERRCODE='check_violation';
  END IF;
  RETURN cardinality(v_wanted);
END $$;

CREATE FUNCTION becomuna_auth.post_session_room_update(
  p_session uuid,p_digest text,p_id uuid,p_occurrence uuid,p_space uuid,
  p_connection text,p_equipment text,p_needs_help boolean,p_note text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_digest); v_role text; v_prior session_room_updates%ROWTYPE;
  v_note text:=nullif(btrim(p_note),''); v_open boolean;
BEGIN
  SELECT a.role INTO v_role FROM becomuna_auth.session_room_access(p_occurrence) a;
  IF v_role IS NULL OR (v_role='room' AND (p_space IS NULL OR NOT becomuna_auth.runs_session_room(p_occurrence,p_space,false)))
    OR (p_space IS NOT NULL AND NOT EXISTS(SELECT 1 FROM becomuna_auth.session_rooms(p_occurrence) r WHERE r.space_id=p_space)) THEN
    RAISE EXCEPTION 'session room not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO v_prior FROM session_room_updates WHERE id=p_id;
  IF v_prior.id IS NOT NULL THEN
    IF v_prior.session_id=p_occurrence AND v_prior.author_id=v_actor AND v_prior.space_id IS NOT DISTINCT FROM p_space
      AND v_prior.connection IS NOT DISTINCT FROM p_connection AND v_prior.equipment IS NOT DISTINCT FROM p_equipment
      AND v_prior.needs_help IS NOT DISTINCT FROM p_needs_help AND v_prior.note IS NOT DISTINCT FROM v_note THEN RETURN v_prior.id; END IF;
    RAISE EXCEPTION 'room update replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  SELECT s.state<>'cancelled' AND now() BETWEEN e.starts_at-interval '1 day' AND e.ends_at+interval '1 day' INTO v_open
  FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id WHERE s.id=p_occurrence;
  IF v_open IS NOT TRUE THEN RAISE EXCEPTION 'room updates are closed' USING ERRCODE='check_violation'; END IF;
  INSERT INTO session_room_updates(id,session_id,space_id,author_id,connection,equipment,needs_help,note)
  VALUES(p_id,p_occurrence,p_space,v_actor,p_connection,p_equipment,p_needs_help,v_note);
  RETURN p_id;
END $$;

-- The room's page is open on its staff's device. It says nothing about a call.
CREATE FUNCTION becomuna_auth.touch_session_room(p_session uuid,p_digest text,p_occurrence uuid)
RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_digest); v_now timestamptz:=clock_timestamp();
BEGIN
  IF NOT becomuna_auth.runs_session_room(p_occurrence,NULL,false) THEN
    RAISE EXCEPTION 'session room not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  UPDATE session_room_staff SET last_contact_at=v_now WHERE session_id=p_occurrence AND person_id=v_actor AND ended_at IS NULL;
  RETURN v_now;
END $$;

-- ---------------------------------------------------------------------------
-- 6. Being busy: a room to run, or learners to supervise, counts as booked
-- ---------------------------------------------------------------------------
-- This person was replaced for this session and does not teach it.
CREATE FUNCTION becomuna_auth.replaced_in_session(p_session uuid,p_person uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT EXISTS(SELECT 1 FROM public.session_staff_substitutions x WHERE x.session_id=p_session AND x.outgoing_id=p_person)
    AND NOT EXISTS(SELECT 1 FROM public.session_staff ss WHERE ss.session_id=p_session AND ss.person_id=p_person)
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.calendar_person_bookings(
  p_person uuid,p_start timestamptz,p_end timestamptz
) RETURNS TABLE(event_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT e.id FROM public.calendar_events e JOIN public.calendars c ON c.id=e.calendar_id
  WHERE c.owner_person_id=p_person AND e.state='scheduled'
    AND e.starts_at<p_end AND e.ends_at>p_start
  UNION
  SELECT e.id FROM public.calendar_participants cp JOIN public.calendar_events e ON e.id=cp.event_id
  WHERE cp.person_id=p_person AND e.state='scheduled'
    AND coalesce(cp.response_state,'accepted') IN ('accepted','tentative')
    AND e.starts_at<p_end AND e.ends_at>p_start
  UNION
  SELECT e.id FROM public.class_staff_assignments a JOIN public.class_sessions s ON s.class_id=a.class_id
  JOIN public.calendar_events e ON e.id=s.event_id
  WHERE a.person_id=p_person AND e.state='scheduled'
    AND e.starts_at<p_end AND e.ends_at>p_start
    AND a.valid_from<=e.starts_at AND (a.valid_to IS NULL OR a.valid_to>e.starts_at)
    AND NOT becomuna_auth.replaced_in_session(s.id,p_person)
  UNION
  SELECT e.id FROM public.class_enrollments ce JOIN public.class_sessions s ON s.class_id=ce.class_id
  JOIN public.calendar_events e ON e.id=s.event_id
  WHERE ce.person_id=p_person AND ce.state='active' AND e.state='scheduled'
    AND e.starts_at<p_end AND e.ends_at>p_start
    AND ce.starts_at<=e.starts_at AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)
  UNION
  SELECT e.id FROM public.conference_series cs JOIN public.conference_slots sl ON sl.series_id=cs.id
  JOIN public.calendar_events e ON e.id=sl.event_id
  WHERE cs.organizer_id=p_person AND e.state='scheduled'
    AND EXISTS(SELECT 1 FROM public.conference_bookings b WHERE b.slot_id=sl.id AND b.state='booked')
    AND e.starts_at<p_end AND e.ends_at>p_start
  UNION
  SELECT e.id FROM public.session_room_staff rs JOIN public.class_sessions s ON s.id=rs.session_id
  JOIN public.calendar_events e ON e.id=s.event_id
  WHERE rs.person_id=p_person AND rs.ended_at IS NULL AND e.state='scheduled'
    AND e.starts_at<p_end AND e.ends_at>p_start
  UNION
  SELECT e.id FROM public.supervision_staff st JOIN public.supervision_blocks b ON b.id=st.block_id
  JOIN public.calendar_events e ON e.id=b.event_id
  WHERE st.person_id=p_person AND st.released_at IS NULL AND e.state='scheduled'
    AND e.starts_at<p_end AND e.ends_at>p_start
  UNION
  SELECT e.id FROM public.session_staff_substitutions x JOIN public.class_sessions s ON s.id=x.session_id
  JOIN public.session_staff ss ON ss.session_id=s.id AND ss.person_id=x.incoming_id
  JOIN public.calendar_events e ON e.id=s.event_id
  WHERE x.incoming_id=p_person AND e.state='scheduled'
    AND e.starts_at<p_end AND e.ends_at>p_start
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.class_session_clashes(
  p_class uuid,p_session uuid,p_start timestamptz,p_end timestamptz
) RETURNS TABLE(clash_key text,kind text,person_id uuid,person_name text,closure_id uuid,
  title text,starts_at timestamptz,ends_at timestamptz,time_zone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH staff AS (
    SELECT ss.person_id FROM session_staff ss WHERE ss.session_id=p_session
    UNION
    SELECT rs.person_id FROM session_room_staff rs WHERE rs.session_id=p_session AND rs.ended_at IS NULL
    UNION
    SELECT a.person_id FROM class_staff_assignments a
    WHERE p_session IS NULL AND a.class_id=p_class
      AND a.role IN ('teacher','instructor','facilitator','assistant')
      AND a.valid_from<=p_start AND (a.valid_to IS NULL OR a.valid_to>=p_end)
  ), booked AS MATERIALIZED (
    SELECT staff.person_id,b.event_id,other.class_id
    FROM staff
    CROSS JOIN LATERAL becomuna_auth.calendar_person_bookings(staff.person_id,p_start,p_end) b
    LEFT JOIN class_sessions other ON other.event_id=b.event_id
    WHERE b.event_id IS DISTINCT FROM (SELECT s.event_id FROM class_sessions s WHERE s.id=p_session)
  ), known AS MATERIALIZED (
    SELECT cls.class_id FROM (SELECT DISTINCT booked.class_id FROM booked WHERE booked.class_id IS NOT NULL) cls
    WHERE becomuna_auth.can_schedule_class(cls.class_id)
  )
  SELECT md5('staff:'||b.person_id::text||':'||b.event_id::text),'staff'::text,b.person_id,
    coalesce(nullif(btrim(p.preferred_name),''),p.given_name)||' '||p.family_name,NULL::uuid,
    CASE WHEN k.class_id IS NOT NULL THEN e.title END,
    CASE WHEN k.class_id IS NOT NULL THEN e.starts_at END,
    CASE WHEN k.class_id IS NOT NULL THEN e.ends_at END,
    CASE WHEN k.class_id IS NOT NULL THEN becomuna_auth.event_time_zone(e.id) END
  FROM booked b JOIN persons p ON p.id=b.person_id JOIN calendar_events e ON e.id=b.event_id
  LEFT JOIN known k ON k.class_id=b.class_id
  UNION ALL
  SELECT md5('closure:'||oc.id::text),'closure',NULL,NULL,oc.id,oc.name,e.starts_at,e.ends_at,cal.timezone
  FROM classes c JOIN deployments d ON d.id=c.deployment_id
  JOIN operation_closures oc ON oc.operation_id=d.operation_id AND oc.withdrawn_at IS NULL
  JOIN calendar_events e ON e.id=oc.event_id AND e.state='scheduled'
  JOIN calendars cal ON cal.id=e.calendar_id
  WHERE c.id=p_class AND e.starts_at<p_end AND e.ends_at>p_start
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.my_schedule_time_zones(p_kind text,p_ids uuid[])
RETURNS TABLE(id uuid,time_zone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH asked AS MATERIALIZED (
    SELECT DISTINCT i.id FROM unnest(p_ids[1:200]) i(id) WHERE becomuna_auth.actor() IS NOT NULL
  )
  SELECT c.id,becomuna_auth.school_office_timezone(d.operation_id)
  FROM asked JOIN classes c ON c.id=asked.id JOIN deployments d ON d.id=c.deployment_id
  WHERE p_kind='class' AND (
    EXISTS(SELECT 1 FROM class_enrollments ce WHERE ce.class_id=c.id AND ce.person_id=becomuna_auth.actor())
    OR EXISTS(SELECT 1 FROM class_staff_assignments a WHERE a.class_id=c.id AND a.person_id=becomuna_auth.actor())
    OR EXISTS(SELECT 1 FROM class_sessions s JOIN session_staff ss ON ss.session_id=s.id
      WHERE s.class_id=c.id AND ss.person_id=becomuna_auth.actor()))
  UNION ALL
  SELECT s.id,becomuna_auth.event_time_zone(s.event_id)
  FROM asked JOIN class_sessions s ON s.id=asked.id
  WHERE p_kind='session' AND (EXISTS(SELECT 1 FROM session_staff ss
    WHERE ss.session_id=s.id AND ss.person_id=becomuna_auth.actor())
    OR EXISTS(SELECT 1 FROM session_room_staff rs
    WHERE rs.session_id=s.id AND rs.person_id=becomuna_auth.actor() AND rs.ended_at IS NULL))
  UNION ALL
  SELECT ss.id,becomuna_auth.event_time_zone(b.event_id)
  FROM asked JOIN supervision_staff ss ON ss.id=asked.id JOIN supervision_blocks b ON b.id=ss.block_id
  WHERE p_kind='duty' AND ss.person_id=becomuna_auth.actor()
$$;

-- ---------------------------------------------------------------------------
-- 7. The notice a person gets when their part in a session changes
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event'='account.sign_in.new_device' THEN 'New sign-in to your account'
    WHEN p_kind='other' AND p_payload->>'event'='account.sessions.revoked_by_administrator' THEN 'Signed out by an administrator'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN CASE p_payload->>'context'
      WHEN 'appointment' THEN 'Upcoming appointment'
      WHEN 'class_session' THEN 'Upcoming class session'
      WHEN 'study_group' THEN 'Upcoming study group session'
      WHEN 'organization_event' THEN 'Upcoming event' END
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'Assignment due tomorrow'
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'Your teacher reopened an assignment'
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
    WHEN p_kind='announcement' AND p_payload->>'source'='organization_announcement' THEN 'New announcement'
    WHEN p_kind='reminder' AND p_payload->>'source'='class_starting' THEN 'Your class starts soon'
    WHEN p_kind='reminder' AND p_payload->>'source'='application_waiting' THEN 'Your application still needs information'
    WHEN p_kind='reminder' AND p_payload->>'source'='offer_ending' THEN 'Your offer ends soon'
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
        WHEN 'study_group.scheduled' THEN 'Study group session scheduled'
        WHEN 'study_group.rescheduled' THEN 'Study group session rescheduled'
        WHEN 'study_group.cancelled' THEN 'Study group session cancelled'
        WHEN 'organization_event.rescheduled' THEN 'Event rescheduled'
        WHEN 'organization_event.cancelled' THEN 'Event cancelled'
        WHEN 'organization_event.invited' THEN 'Event invitation' END
      WHEN 'conference.class.clash' THEN 'Class clashes with your conference'
      WHEN 'session.staff.changed' THEN CASE p_payload->>'change'
        WHEN 'room' THEN 'You are running a room for a class'
        WHEN 'room_ended' THEN 'You no longer run a room for a class'
        WHEN 'substitute' THEN 'You are teaching a class session'
        WHEN 'replaced' THEN 'Someone else is teaching your class session' END
      WHEN 'study_group.invited' THEN 'Study group invitation'
      WHEN 'study_group.permission.requested' THEN 'Your permission is needed for a study group'
      WHEN 'study_group.permission.granted' THEN 'You can take part in a study group'
      WHEN 'attendance.excuse.reviewed' THEN CASE p_payload->>'decision'
        WHEN 'approved' THEN 'Absence excuse approved'
        WHEN 'denied' THEN 'Absence excuse declined' END
      WHEN 'attendance.notice.acknowledged' THEN 'Absence notice acknowledged'
      WHEN 'attendance.absence.recorded' THEN 'Absence recorded'
      WHEN 'attendance.letter.sent' THEN 'Attendance letter'
      WHEN 'enrollment.changed' THEN CASE p_payload->>'state'
        WHEN 'active' THEN 'Enrollment confirmed'
        WHEN 'withdrawn' THEN 'Enrollment withdrawn'
        WHEN 'transferred' THEN 'Enrollment transferred'
        WHEN 'completed' THEN 'Enrollment completed'
        WHEN 'cancelled' THEN 'Enrollment cancelled' END
      WHEN 'class.seat.offered' THEN 'A class seat is being held'
      WHEN 'admission.application.submitted' THEN 'New application to review'
      WHEN 'prospect.inquiry.received' THEN 'New question or interest in a program'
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
$function$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_class(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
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
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'action_required'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'activity'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'action_required'
    WHEN p_kind='announcement' AND p_payload->>'source' IN ('class_announcement','organization_announcement') THEN 'activity'
    WHEN p_kind='reminder' AND p_payload->>'source' IN ('class_starting','application_waiting','offer_ending') THEN 'action_required'
    WHEN p_kind='safety' AND p_payload->>'source' IN ('organization_alert','safety_alert','safeguarding_report') THEN 'emergency'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN 'action_required'
      WHEN 'conference.class.clash' THEN 'action_required'
      WHEN 'session.staff.changed' THEN 'action_required'
      WHEN 'study_group.invited' THEN 'action_required'
      WHEN 'study_group.permission.requested' THEN 'action_required'
      WHEN 'study_group.permission.granted' THEN 'action_required'
      WHEN 'attendance.absence.recorded' THEN 'action_required'
      WHEN 'attendance.letter.sent' THEN 'transactional'
      WHEN 'attendance.excuse.reviewed' THEN 'transactional'
      WHEN 'attendance.notice.acknowledged' THEN 'transactional'
      WHEN 'enrollment.changed' THEN 'transactional'
      WHEN 'purchase.fulfilled' THEN 'transactional'
      WHEN 'purchase.refunded' THEN 'transactional'
      WHEN 'class.seat.offered' THEN 'action_required'
      WHEN 'admission.application.submitted' THEN 'action_required'
      WHEN 'prospect.inquiry.received' THEN 'action_required'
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
$function$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_purpose(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'learning'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'schedule'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('calendar.event.changed','conference.class.clash','session.staff.changed') THEN 'schedule'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'communications'
    WHEN p_kind='announcement' AND p_payload->>'source' IN ('class_announcement','organization_announcement') THEN 'communications'
    WHEN p_kind='reminder' AND p_payload->>'source' IN ('class_starting','application_waiting','offer_ending') THEN 'learning'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('purchase.fulfilled','purchase.refunded') THEN 'purchases'
    WHEN p_kind='workflow' AND p_payload->>'event' IN (
      'attendance.excuse.reviewed','attendance.notice.acknowledged',
      'attendance.absence.recorded','attendance.letter.sent','enrollment.changed',
      'class.seat.offered','admission.application.submitted','prospect.inquiry.received','admission.decided','admission.offer.responded',
      'admission.offer.changed','admission.information.requested','requirement.changed',
      'assessment.scorer.appointed','assessment.access.granted',
      'health.update.submitted','health.update.reviewed','health.visit.recorded',
      'support.referral.submitted','support.referral.answered',
      'custody.release.requested','custody.release.decided',
      'study_group.invited','study_group.permission.requested','study_group.permission.granted') THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source' IN (
      'report_card','learning_credential','grade') THEN 'learning'
  END
$function$;

-- ---------------------------------------------------------------------------
-- 8. The site roster and the Work queue follow the same rule
-- ---------------------------------------------------------------------------
-- Whoever takes a session's attendance finds its learners in the site roster
-- and may record there, by the rule of record_attendance. Everyone else reads
-- what they read before.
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
   ev.starts_at,ev.ends_at,cs.state,a.id,a.state,access.run_id,access.closes_at,
   e.person_id<>becomuna_auth.actor() AND coalesce(
     access.whole_class AND (access.staff
       OR becomuna_auth.site_attendance_authorized(p_operation,p_site,d.id,c.id,e.person_id,'write_attendance'))
     OR access.may_record AND access.room AND becomuna_auth.takes_room_attendance(cs.id,ce.id),false)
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
   AND (becomuna_auth.site_attendance_authorized(p_operation,p_site,d.id,c.id,e.person_id,'read_attendance')
    OR (becomuna_auth.require_workspace_operation(p_operation)=p_operation
     AND becomuna_auth.takes_session_attendance(cs.id,ce.id)))
   AND (p_after IS NULL OR sp.id>p_after)
 ORDER BY sp.id LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

-- Ended sessions wait for everyone who may still record them. Before, only a
-- person named "facilitator" with a grant for each learner had this item.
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
        AND (EXISTS (SELECT 1 FROM session_staff ss WHERE ss.session_id=cs.id AND ss.person_id=v_actor
            AND ss.role IN ('teacher','instructor','facilitator'))
          OR EXISTS (SELECT 1 FROM session_room_staff rs WHERE rs.session_id=cs.id AND rs.person_id=v_actor AND rs.ended_at IS NULL))
    )
    SELECT 'session-attendance:'||s.id,'session-attendance',
      CASE WHEN EXISTS (SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id AND ss.person_id=v_actor
        AND ss.role IN ('teacher','instructor')) THEN 'teacher' ELSE 'facilitator' END,s.id,s.title,s.class_title,NULL::uuid,NULL::text,n.missing,n.learners,
      s.ends_at,NULL::date,s.ends_at,s.operation_id,s.class_id,NULL::uuid,NULL::uuid,NULL::uuid
    FROM ended s JOIN LATERAL becomuna_auth.session_attendance_access(s.id) v ON v.may_record AND (v.staff OR v.room)
    CROSS JOIN LATERAL (
      SELECT count(*)::integer AS learners,
        (count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM session_attendance a WHERE a.participant_id=sp.id AND a.is_current)))::integer AS missing
      FROM session_participants sp JOIN class_enrollments ce ON ce.id=sp.class_enrollment_id
      WHERE sp.session_id=s.id AND ce.person_id<>v_actor
        AND (v.staff AND v.whole_class OR v.room AND becomuna_auth.takes_room_attendance(s.id,ce.id))) n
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
    WITH mine AS MATERIALIZED (
      SELECT * FROM becomuna_auth.confirmable_learning_sessions(v_operations)
    )
    SELECT 'learning-hours:'||s.session_id,'learning-hours','site-leader',s.session_id,c.title,NULL::text,NULL::uuid,NULL::text,n.waiting,NULL::integer,
      NULL::timestamptz,NULL::date,s.ends_at,s.operation_id,s.class_id,NULL::uuid,s.site_id,NULL::uuid
    FROM becomuna_auth.learning_time_counts(ARRAY(SELECT m.session_id FROM mine m)) n
    JOIN mine s ON s.session_id=n.session_id JOIN classes c ON c.id=s.class_id
    WHERE n.waiting>0;
  END IF;

  IF 'approve_site_launch'=ANY(v_permissions) AND becomuna_auth.actor_has_permission('approve_site_launch') THEN
    RETURN QUERY
    SELECT 'launch-approvals:'||s."siteId",'launch-approvals','platform',s."siteId",s."siteName",s."organizationName",NULL::uuid,NULL::text,
      NULL::integer,NULL::integer,NULL::timestamptz,NULL::date,s."requestedAt",s."operationId",NULL::uuid,NULL::uuid,s."siteId",NULL::uuid
    FROM jsonb_to_recordset(becomuna_auth.list_site_launch_approvals('pending',200))
      s("siteId" uuid,"siteName" text,"organizationName" text,"operationId" uuid,"requestedAt" timestamptz);
  END IF;
END $function$;

-- ---------------------------------------------------------------------------
-- 9. Substitutes: teaching one session in place of a colleague
-- ---------------------------------------------------------------------------
-- Why this person cannot teach this session. A substitute teaches under a role
-- of their own that delivers sessions, holds a place in the program that day,
-- and is an adult as far as the program knows.
CREATE FUNCTION becomuna_auth.session_substitute_blocker(p_session uuid,p_person uuid)
RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT CASE
    WHEN NOT becomuna_auth.staff_member_may(p_person,d.operation_id,d.id,c.id,ARRAY['manage_delivery'])
      -- Running rooms is not teaching.
      OR NOT becomuna_auth.staff_member_may(p_person,d.operation_id,d.id,c.id,ARRAY['read_gradebook'])
      OR NOT EXISTS(SELECT 1 FROM staff_assignments a WHERE a.operation_id=d.operation_id AND a.person_id=p_person
        AND a.valid_from<=e.starts_at AND (a.valid_to IS NULL OR a.valid_to>=e.ends_at)) THEN 'role'
    WHEN EXISTS(SELECT 1 FROM person_operation_profiles pp WHERE pp.person_id=p_person
      AND pp.birth_date>becomuna_auth.operation_earliest_date(pp.operation_id)-interval '18 years') THEN 'minor'
  END
  FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id JOIN classes c ON c.id=s.class_id
  JOIN deployments d ON d.id=c.deployment_id WHERE s.id=p_session
$$;

CREATE FUNCTION becomuna_auth.session_substitute_choices(p_session uuid)
RETURNS TABLE(person_id uuid,person_name text,busy boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH target AS MATERIALIZED (
    SELECT s.id,d.operation_id FROM class_sessions s JOIN classes c ON c.id=s.class_id
    JOIN deployments d ON d.id=c.deployment_id WHERE s.id=p_session AND becomuna_auth.can_schedule_class(c.id)
  ), allowed AS MATERIALIZED (
    SELECT t.* FROM target t WHERE becomuna_auth.require_workspace_operation(t.operation_id)=t.operation_id
  ), working AS MATERIALIZED (
    SELECT DISTINCT t.id AS session_id,a.person_id FROM allowed t JOIN staff_assignments a ON a.operation_id=t.operation_id
    WHERE NOT EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=t.id AND ss.person_id=a.person_id
      AND ss.role IN ('teacher','instructor','facilitator'))
  ), judged AS MATERIALIZED (
    SELECT w.*,becomuna_auth.session_substitute_blocker(w.session_id,w.person_id) AS blocker FROM working w
  )
  SELECT j.person_id,concat_ws(' ',coalesce(nullif(btrim(p.preferred_name),''),p.given_name),p.family_name),
    becomuna_auth.session_person_busy(j.session_id,j.person_id)
  FROM judged j JOIN persons p ON p.id=j.person_id AND p.status='active'
  WHERE j.blocker IS NULL
  ORDER BY p.family_name,p.given_name,j.person_id LIMIT 201
$$;

-- Who teaches this session now, and for whom. Reasons stay in the record.
CREATE FUNCTION becomuna_auth.session_teaching_staff(p_session uuid)
RETURNS TABLE(person_id uuid,person_name text,role text,in_place_of text,arranged_at timestamptz,can_change boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH access AS MATERIALIZED (
    SELECT a.can_place_staff FROM becomuna_auth.session_room_access(p_session) a WHERE a.role='lead'
  )
  SELECT ss.person_id,concat_ws(' ',coalesce(nullif(btrim(p.preferred_name),''),p.given_name),p.family_name),ss.role,
    came.name,came.created_at,a.can_place_staff
  FROM access a JOIN session_staff ss ON ss.session_id=p_session AND ss.role IN ('teacher','instructor','facilitator')
  JOIN persons p ON p.id=ss.person_id
  LEFT JOIN LATERAL (
    SELECT x.created_at,concat_ws(' ',coalesce(nullif(btrim(o.preferred_name),''),o.given_name),o.family_name) AS name
    FROM session_staff_substitutions x JOIN persons o ON o.id=x.outgoing_id
    WHERE x.session_id=p_session AND x.incoming_id=ss.person_id
      -- Somebody who came back teaches in nobody's place.
      AND NOT EXISTS(SELECT 1 FROM session_staff_substitutions y WHERE y.session_id=p_session
        AND y.outgoing_id=ss.person_id AND y.created_at<x.created_at)
    ORDER BY x.created_at DESC,x.id LIMIT 1) came ON true
  ORDER BY p.family_name,p.given_name,ss.person_id,ss.role
$$;

-- Moves one session to a substitute, also while it is running. The class keeps
-- its staff, so the substitute gets this session and not the class.
CREATE FUNCTION becomuna_auth.substitute_session_staff(
  p_session uuid,p_digest text,p_id uuid,p_occurrence uuid,p_outgoing uuid,p_incoming uuid,p_reason text,p_accept_busy boolean
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_digest); v_reason text:=nullif(btrim(p_reason),'');
  v_scope record; v_prior session_staff_substitutions%ROWTYPE;
BEGIN
  SELECT s.id,s.class_id,s.state,s.delivery_mode,s.event_id,d.operation_id,d.id AS deployment_id,e.ends_at INTO v_scope
  FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id JOIN classes c ON c.id=s.class_id
  JOIN deployments d ON d.id=c.deployment_id WHERE s.id=p_occurrence FOR UPDATE OF s;
  IF v_scope.id IS NULL OR NOT becomuna_auth.can_schedule_class(v_scope.class_id) THEN
    RAISE EXCEPTION 'session staff not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_workspace_operation(v_scope.operation_id);
  SELECT * INTO v_prior FROM session_staff_substitutions WHERE id=p_id;
  IF v_prior.id IS NOT NULL THEN
    IF v_prior.session_id=p_occurrence AND v_prior.outgoing_id=p_outgoing AND v_prior.incoming_id=p_incoming
      AND v_prior.arranged_by=v_actor THEN RETURN v_prior.id; END IF;
    RAISE EXCEPTION 'substitution replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  IF v_scope.state NOT IN ('scheduled','in_progress') OR (v_scope.state='scheduled' AND v_scope.ends_at<=clock_timestamp()) THEN
    RAISE EXCEPTION 'session staffing is closed' USING ERRCODE='check_violation';
  END IF;
  IF v_reason IS NULL OR char_length(v_reason)>500 THEN
    RAISE EXCEPTION 'room replacement needs a reason' USING ERRCODE='check_violation';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=p_occurrence AND ss.person_id=p_outgoing
      AND ss.role IN ('teacher','instructor','facilitator'))
    OR EXISTS(SELECT 1 FROM session_staff ss WHERE ss.session_id=p_occurrence AND ss.person_id=p_incoming
      AND ss.role IN ('teacher','instructor','facilitator')) THEN
    RAISE EXCEPTION 'session staff have changed' USING ERRCODE='serialization_failure';
  END IF;
  IF becomuna_auth.session_substitute_blocker(p_occurrence,p_incoming) IS NOT NULL THEN
    RAISE EXCEPTION 'person cannot teach this session' USING ERRCODE='check_violation';
  END IF;
  -- A supervised run belongs to whoever is on duty in the room, so the room is
  -- handed over first, exactly as before.
  IF v_scope.delivery_mode='facilitated' AND v_scope.state='in_progress' AND NOT EXISTS(
    SELECT 1 FROM supervision_blocks b JOIN supervision_staff st ON st.block_id=b.id
    WHERE b.event_id=v_scope.event_id AND st.person_id=p_incoming AND st.role='primary' AND st.released_at IS NULL
      AND (SELECT de.kind FROM supervision_duty_events de WHERE de.supervision_staff_id=st.id
        ORDER BY de.occurred_at DESC,de.id DESC LIMIT 1)='check_in') THEN
    RAISE EXCEPTION 'hand over the supervised room first' USING ERRCODE='check_violation';
  END IF;
  IF becomuna_auth.session_person_busy(p_occurrence,p_incoming) AND p_accept_busy IS NOT TRUE THEN
    RAISE EXCEPTION 'class session clash not accepted' USING ERRCODE='exclusion_violation';
  END IF;
  INSERT INTO session_staff_substitutions(id,session_id,outgoing_id,incoming_id,reason,arranged_by)
  VALUES(p_id,p_occurrence,p_outgoing,p_incoming,v_reason,v_actor);
  UPDATE session_staff SET person_id=p_incoming WHERE session_id=p_occurrence AND person_id=p_outgoing
    AND role IN ('teacher','instructor','facilitator');
  UPDATE session_delivery_runs SET facilitator_id=p_incoming
  WHERE session_id=p_occurrence AND state='running' AND facilitator_id=p_outgoing;
  PERFORM becomuna_auth.notify_session_staff(p_id,p_occurrence,p_outgoing,'replaced');
  PERFORM becomuna_auth.notify_session_staff(p_id,p_occurrence,p_incoming,'substitute');
  INSERT INTO audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
  VALUES(gen_random_uuid(),v_actor,p_session,'class_session.substitute_arranged','class_session',p_occurrence,clock_timestamp(),
    jsonb_build_object('substitutionId',p_id,'outgoingId',p_outgoing,'incomingId',p_incoming,'reason',v_reason));
  RETURN p_id;
END $$;
-- A substitute has no place in the class itself, so moving the session asks
-- only the class's own staff whether they still cover the new time.
CREATE OR REPLACE FUNCTION becomuna_auth.instruction_change_occurrence(
 p_session uuid,p_digest text,p_occurrence uuid,p_organization uuid,p_operation uuid,
 p_expected_start timestamptz,p_expected_end timestamptz,
 p_start timestamptz,p_end timestamptz,p_cancel boolean
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE c classes%ROWTYPE; d deployments%ROWTYPE; s class_sessions%ROWTYPE;
 e calendar_events%ROWTYPE; class_key uuid;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT class_id INTO class_key FROM class_sessions WHERE id=p_occurrence;
 SELECT * INTO c FROM classes WHERE id=class_key FOR UPDATE;
 SELECT * INTO s FROM class_sessions WHERE id=p_occurrence AND class_id=c.id FOR UPDATE;
 SELECT * INTO d FROM deployments WHERE id=c.deployment_id;
 IF s.id IS NULL OR d.operation_id IS DISTINCT FROM p_operation OR NOT EXISTS(
  SELECT 1 FROM operations o WHERE o.id=d.operation_id AND o.operator_id=p_organization
 ) THEN RAISE EXCEPTION 'occurrence not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM becomuna_auth.require_operation_actor(p_session,p_digest,d.operation_id,d.id,c.id,'write_catalog');
 SELECT * INTO e FROM calendar_events WHERE id=s.event_id FOR UPDATE;
 IF p_cancel AND s.state='cancelled' AND e.state='cancelled' THEN RETURN s.id; END IF;
 IF NOT p_cancel AND s.state='scheduled' AND e.state='scheduled'
   AND e.starts_at=p_start AND e.ends_at=p_end THEN RETURN s.id; END IF;
 IF s.state<>'scheduled' OR e.state<>'scheduled' OR s.actual_start IS NOT NULL
  OR EXISTS(SELECT 1 FROM session_delivery_runs dr WHERE dr.session_id=s.id)
  OR EXISTS(SELECT 1 FROM supervision_blocks b WHERE b.event_id=e.id)
  OR e.template_period_id IS NOT NULL THEN
  RAISE EXCEPTION 'occurrence cannot be changed' USING ERRCODE='check_violation';
 END IF;
 IF e.starts_at IS DISTINCT FROM p_expected_start OR e.ends_at IS DISTINCT FROM p_expected_end THEN
  RAISE EXCEPTION 'schedule changed' USING ERRCODE='serialization_failure';
 END IF;
 PERFORM sp.id FROM spaces sp WHERE EXISTS(
  SELECT 1 FROM resource_reservations rr WHERE rr.event_id=e.id AND rr.space_id=sp.id
   AND rr.state IN ('held','confirmed')
 ) ORDER BY sp.id FOR UPDATE;
 IF p_cancel THEN
  UPDATE resource_reservations SET state='cancelled' WHERE event_id=e.id AND state IN ('held','confirmed');
  UPDATE calendar_events SET state='cancelled' WHERE id=e.id;
  UPDATE class_sessions SET state='cancelled' WHERE id=s.id;
  DELETE FROM session_staff WHERE session_id=s.id;
  DELETE FROM session_participants WHERE session_id=s.id;
  RETURN s.id;
 END IF;
 IF p_start IS NULL OR p_end IS NULL OR p_start>=p_end OR p_start<now()
  OR p_start<c.starts_at OR p_end>c.ends_at OR p_start<d.starts_at OR p_end>d.ends_at THEN
  RAISE EXCEPTION 'invalid occurrence interval' USING ERRCODE='check_violation';
 END IF;
 IF EXISTS(
  SELECT 1 FROM class_sessions cs JOIN calendar_events ce ON ce.id=cs.event_id
  WHERE cs.class_id=c.id AND cs.id<>s.id AND cs.state IN ('scheduled','in_progress')
   AND ce.state='scheduled' AND ce.starts_at<p_end AND ce.ends_at>p_start
 ) THEN RAISE EXCEPTION 'class schedule conflict' USING ERRCODE='unique_violation'; END IF;
 IF EXISTS(
  SELECT 1 FROM resource_reservations own JOIN resource_reservations other
   ON other.space_id=own.space_id AND other.event_id<>e.id
  WHERE own.event_id=e.id AND own.state IN ('held','confirmed')
   AND other.state IN ('held','confirmed') AND other.starts_at<p_end AND other.ends_at>p_start
 ) THEN RAISE EXCEPTION 'room schedule conflict' USING ERRCODE='unique_violation'; END IF;
 IF EXISTS(
  SELECT 1 FROM session_staff ss WHERE ss.session_id=s.id AND NOT EXISTS(
   SELECT 1 FROM class_staff_assignments a WHERE a.class_id=c.id
    AND a.person_id=ss.person_id AND a.role=ss.role
    AND a.valid_from<=p_start AND (a.valid_to IS NULL OR a.valid_to>=p_end)
  ) AND NOT EXISTS(SELECT 1 FROM session_staff_substitutions x
   WHERE x.session_id=s.id AND x.incoming_id=ss.person_id)
 ) THEN RAISE EXCEPTION 'staff assignment unavailable for new interval' USING ERRCODE='check_violation'; END IF;
 UPDATE resource_reservations SET starts_at=p_start,ends_at=p_end
 WHERE event_id=e.id AND state IN ('held','confirmed');
 UPDATE calendar_events SET starts_at=p_start,ends_at=p_end WHERE id=e.id;
 RETURN s.id;
END $$;

-- ---------------------------------------------------------------------------
-- 10. A session that was held while Becomuna could not be reached
-- ---------------------------------------------------------------------------
-- Opening a session needs a connection while it is on. Afterwards whoever led
-- it says when it really began and ended; attendance is then taken as usual. A
-- supervised room is never recorded this way: its duty and check-ins are
-- evidence nobody can add later.
CREATE FUNCTION becomuna_auth.record_held_session(
  p_session uuid,p_digest text,p_id uuid,p_occurrence uuid,p_started timestamptz,p_ended timestamptz,p_reason text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_actor uuid:=becomuna_auth.require_command_actor(p_session,p_digest); v_reason text:=nullif(btrim(p_reason),'');
  v_s class_sessions%ROWTYPE; v_e calendar_events%ROWTYPE; v_prior session_delivery_runs%ROWTYPE; v_operation uuid;
  v_now timestamptz:=clock_timestamp();
BEGIN
  SELECT * INTO v_s FROM class_sessions WHERE id=p_occurrence FOR UPDATE;
  IF v_s.id IS NULL OR NOT becomuna_auth.leads_session(p_occurrence) THEN
    RAISE EXCEPTION 'session staff not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT d.operation_id INTO v_operation FROM classes c JOIN deployments d ON d.id=c.deployment_id WHERE c.id=v_s.class_id;
  PERFORM becomuna_auth.require_workspace_operation(v_operation);
  SELECT * INTO v_e FROM calendar_events WHERE id=v_s.event_id FOR UPDATE;
  SELECT * INTO v_prior FROM session_delivery_runs WHERE id=p_id;
  IF v_prior.id IS NOT NULL THEN
    IF v_prior.session_id=p_occurrence AND v_prior.facilitator_id=v_actor AND v_prior.started_at=p_started
      AND v_prior.ended_at=p_ended THEN RETURN v_prior.id; END IF;
    RAISE EXCEPTION 'held session replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  IF v_s.delivery_mode='facilitated' OR EXISTS(SELECT 1 FROM supervision_blocks b WHERE b.event_id=v_s.event_id) THEN
    RAISE EXCEPTION 'supervised session cannot be recorded later' USING ERRCODE='check_violation';
  END IF;
  IF v_s.state<>'scheduled' OR v_e.state<>'scheduled' OR v_e.ends_at>v_now OR v_e.ends_at<v_now-interval '14 days' THEN
    RAISE EXCEPTION 'session cannot be recorded as held' USING ERRCODE='check_violation';
  END IF;
  IF p_started IS NULL OR p_ended IS NULL OR p_started>=p_ended OR p_ended>v_now
    OR p_started<v_e.starts_at-interval '2 hours' OR p_started>=v_e.ends_at OR p_ended>v_e.ends_at+interval '4 hours' THEN
    RAISE EXCEPTION 'held session times do not fit' USING ERRCODE='check_violation';
  END IF;
  IF v_reason IS NULL OR char_length(v_reason)>500 THEN
    RAISE EXCEPTION 'room replacement needs a reason' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO session_participants(id,session_id,class_enrollment_id)
  SELECT gen_random_uuid(),v_s.id,ce.id FROM class_enrollments ce
  WHERE ce.class_id=v_s.class_id AND ce.state NOT IN ('pending','cancelled')
    AND ce.starts_at<=p_started AND (ce.ends_at IS NULL OR ce.ends_at>p_started)
  ON CONFLICT (session_id,class_enrollment_id) DO NOTHING;
  INSERT INTO session_delivery_runs(id,session_id,delivery_mode,facilitator_id,state,started_at,ended_at)
  VALUES(p_id,v_s.id,v_s.delivery_mode,v_actor,'ended',p_started,p_ended);
  UPDATE class_sessions SET state='completed',actual_start=p_started,actual_end=p_ended WHERE id=v_s.id;
  UPDATE calendar_events SET state='completed' WHERE id=v_e.id;
  UPDATE resource_reservations SET state='released' WHERE event_id=v_e.id AND state IN ('held','confirmed');
  INSERT INTO audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
  VALUES(gen_random_uuid(),v_actor,p_session,'class_session.held_recorded','class_session',v_s.id,v_now,
    jsonb_build_object('runId',p_id,'startedAt',p_started,'endedAt',p_ended,'reason',v_reason));
  RETURN p_id;
END $$;

-- ---------------------------------------------------------------------------
-- 11. How each room of a class is doing
-- ---------------------------------------------------------------------------
-- For the class's own teachers, who read all of this per learner already. The
-- last 40 sessions count. A learner belongs to the room of their latest
-- session for the average grade, which is the gradebook's own percentage and
-- only includes learners whose grades the reader may open.
CREATE FUNCTION becomuna_auth.class_room_measures(p_class uuid)
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_grades boolean; v_result jsonb;
BEGIN
  IF NOT EXISTS(
    SELECT 1 FROM class_staff_assignments ca JOIN classes c ON c.id=ca.class_id JOIN deployments d ON d.id=c.deployment_id
    WHERE ca.class_id=p_class AND ca.person_id=becomuna_auth.actor() AND ca.role IN ('teacher','instructor')
      AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
      AND becomuna_auth.has_role_permission(d.operation_id,d.id,c.id,'manage_delivery')
  ) THEN RETURN NULL; END IF;
  v_grades:=becomuna_auth.is_class_grader(p_class);
  WITH held AS MATERIALIZED (
    SELECT s.id,e.starts_at,row_number() OVER (ORDER BY e.starts_at DESC,s.id) AS n
    FROM class_sessions s JOIN calendar_events e ON e.id=s.event_id
    WHERE s.class_id=p_class AND s.state='completed' ORDER BY e.starts_at DESC,s.id LIMIT 41
  ), counted AS MATERIALIZED (SELECT * FROM held WHERE n<=40),
  questions AS MATERIALIZED (
    SELECT h.id AS session_id,rel.id AS release_id FROM counted h
    JOIN session_delivery_runs r ON r.session_id=h.id JOIN session_activity_releases rel ON rel.run_id=r.id
  ), seats AS MATERIALIZED (
    SELECT h.id AS session_id,h.starts_at,sp.class_enrollment_id,place.space_id,coalesce(place.known,false) AS placed,
      att.state AS mark,coalesce(att.state IN ('present','late','partial'),false) AS there,
      (SELECT count(*) FROM questions q WHERE q.session_id=h.id) AS asked,
      (SELECT count(DISTINCT resp.release_id) FROM questions q JOIN session_activity_responses resp ON resp.release_id=q.release_id
        WHERE q.session_id=h.id AND resp.participant_id=sp.id) AS answered
    FROM counted h JOIN session_participants sp ON sp.session_id=h.id
    LEFT JOIN LATERAL (SELECT l.space_id,true AS known
      FROM becomuna_auth.session_learner_room(h.id,sp.class_enrollment_id) l) place ON true
    LEFT JOIN session_attendance att ON att.participant_id=sp.id AND att.is_current
  ), latest AS MATERIALIZED (
    SELECT DISTINCT ON (x.class_enrollment_id) x.class_enrollment_id,x.space_id,x.placed FROM seats x
    ORDER BY x.class_enrollment_id,x.starts_at DESC,x.session_id
  ), grades AS MATERIALIZED (
    SELECT l.space_id,l.placed,g.percentage FROM latest l JOIN class_enrollments ce ON ce.id=l.class_enrollment_id
    CROSS JOIN LATERAL becomuna_auth.class_current_grade(ce.id,false) g
    WHERE v_grades AND ce.credit_mode<>'audit' AND ce.state IN ('active','completed') AND g.percentage IS NOT NULL
      AND becomuna_auth.effective_grant(ce.person_id,ce.operation_id,ce.deployment_id,ce.class_id,'read_gradebook')
  ), reports AS MATERIALIZED (
    SELECT u.space_id,count(DISTINCT u.session_id) FILTER (WHERE u.connection IN ('lost','unstable')) AS troubled,
      count(DISTINCT u.session_id) FILTER (WHERE u.equipment='problem') AS broken,
      count(DISTINCT u.session_id) FILTER (WHERE u.needs_help) AS helped
    FROM session_room_updates u JOIN counted h ON h.id=u.session_id WHERE u.space_id IS NOT NULL GROUP BY u.space_id
  ), places AS (
    SELECT x.space_id,x.placed FROM seats x
    UNION SELECT r.space_id,true FROM counted h CROSS JOIN LATERAL becomuna_auth.session_rooms(h.id) r
  ), totals AS (
    SELECT p.space_id,p.placed,
      (SELECT count(DISTINCT x.class_enrollment_id) FROM latest x WHERE x.space_id IS NOT DISTINCT FROM p.space_id AND x.placed=p.placed) AS learners,
      s.*,g.*
    FROM places p
    CROSS JOIN LATERAL (SELECT count(DISTINCT x.session_id) AS sessions,count(x.session_id) AS expected,
        count(x.mark) AS marked,count(*) FILTER (WHERE x.there) AS present,
        coalesce(sum(x.asked) FILTER (WHERE x.there),0) AS asked,coalesce(sum(least(x.answered,x.asked)) FILTER (WHERE x.there),0) AS answered
      FROM seats x WHERE x.space_id IS NOT DISTINCT FROM p.space_id AND x.placed=p.placed) s
    CROSS JOIN LATERAL (SELECT count(*) AS graded,round(avg(x.percentage),1) AS average
      FROM grades x WHERE x.space_id IS NOT DISTINCT FROM p.space_id AND x.placed=p.placed) g
  )
  SELECT jsonb_build_object(
    'sessions',(SELECT count(*) FROM counted),'complete',(SELECT count(*) FROM held)<=40,'gradesShown',v_grades,
    'overall',(SELECT jsonb_build_object('learners',(SELECT count(*) FROM latest),'expected',count(*),
        'marked',count(x.mark),'present',count(*) FILTER (WHERE x.there),
        'asked',coalesce(sum(x.asked) FILTER (WHERE x.there),0),'answered',coalesce(sum(least(x.answered,x.asked)) FILTER (WHERE x.there),0),
        'graded',(SELECT count(*) FROM grades),'averagePercent',(SELECT round(avg(g.percentage),1) FROM grades g)) FROM seats x),
    'rooms',coalesce((SELECT jsonb_agg(jsonb_build_object('spaceId',t.space_id,
        'place',CASE WHEN NOT t.placed THEN 'unknown' WHEN t.space_id IS NULL THEN 'online' ELSE 'room' END,
        'name',sp.name,'siteName',si.name,'sessions',t.sessions,'learners',t.learners,'expected',t.expected,'marked',t.marked,
        'present',t.present,'asked',t.asked,'answered',t.answered,'graded',t.graded,'averagePercent',t.average,
        'connectionTrouble',coalesce(r.troubled,0),'equipmentTrouble',coalesce(r.broken,0),'helpCalls',coalesce(r.helped,0))
        ORDER BY t.placed DESC,t.space_id IS NULL,si.name,sp.name,t.space_id)
      FROM totals t LEFT JOIN spaces sp ON sp.id=t.space_id LEFT JOIN sites si ON si.id=sp.site_id
      LEFT JOIN reports r ON r.space_id=t.space_id),'[]'::jsonb))
  INTO v_result;
  RETURN v_result;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.session_rooms(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.session_learner_room(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.session_expected_learners(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.staff_member_may(uuid, uuid, uuid, uuid, text[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.session_room_staff_blocker(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.runs_session_room(uuid, uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.supervises_session_room(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.leads_session(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.takes_room_attendance(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.session_attendance_access(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.takes_session_attendance(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.session_room_access(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.session_room_overview(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.session_person_busy(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.session_room_staff_choices(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.notify_session_staff(uuid, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.place_session_room_staff(uuid, text, uuid, uuid, uuid, uuid, uuid, text, boolean, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.end_session_room_staff(uuid, text, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.place_session_learners(uuid, text, uuid, uuid, uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.post_session_room_update(uuid, text, uuid, uuid, uuid, text, text, boolean, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.touch_session_room(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.replaced_in_session(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.session_substitute_blocker(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.session_substitute_choices(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.session_teaching_staff(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.substitute_session_staff(uuid, text, uuid, uuid, uuid, uuid, text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.record_held_session(uuid, text, uuid, uuid, timestamptz, timestamptz, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.class_room_measures(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.session_room_overview(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.session_room_staff_choices(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.place_session_room_staff(uuid, text, uuid, uuid, uuid, uuid, uuid, text, boolean, boolean) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.end_session_room_staff(uuid, text, uuid, uuid, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.place_session_learners(uuid, text, uuid, uuid, uuid[]) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.post_session_room_update(uuid, text, uuid, uuid, uuid, text, text, boolean, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.touch_session_room(uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.session_substitute_choices(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.session_teaching_staff(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.substitute_session_staff(uuid, text, uuid, uuid, uuid, uuid, text, boolean) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_held_session(uuid, text, uuid, uuid, timestamptz, timestamptz, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.class_room_measures(uuid) TO becomuna_app;
