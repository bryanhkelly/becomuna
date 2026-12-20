-- Appointments belong to the person.
--
-- A personal appointment belonged to one operation, so a person in an
-- organization without one, or with only an organization-wide role, could not
-- add any. An appointment now belongs to the person who makes it and needs no
-- organization. It may be related to an organization, program or class the
-- person takes part in. The relation is a label for its participants: it gives
-- nobody else access to the appointment.
--
-- Earlier appointments keep their operation and read as before. The existing
-- commands accept no operation for an appointment of the person's own:
-- create_my_calendar_event, create_my_calendar_series,
-- personal_calendar_invitee_search and personal_calendar_busy.

-- ---------------------------------------------------------------------------
-- 1. A calendar belongs to an operation, to a person, or to both.
-- ---------------------------------------------------------------------------

ALTER TABLE public.calendars ALTER COLUMN operation_id DROP NOT NULL;
ALTER TABLE public.calendars DROP CONSTRAINT IF EXISTS calendars_operation_or_owner;
ALTER TABLE public.calendars ADD CONSTRAINT calendars_operation_or_owner
  CHECK (operation_id IS NOT NULL OR owner_person_id IS NOT NULL);

-- A person's own calendar holds one time zone, so a person who travels has one
-- calendar for each time zone they make appointments in.
CREATE UNIQUE INDEX IF NOT EXISTS calendars_person_timezone_key
  ON public.calendars (owner_person_id, timezone) WHERE operation_id IS NULL;

ALTER TABLE public.calendar_events ADD COLUMN IF NOT EXISTS related_ref_id uuid;
ALTER TABLE public.calendar_events DROP CONSTRAINT IF EXISTS calendar_events_related_ref_id_fkey;
ALTER TABLE public.calendar_events ADD CONSTRAINT calendar_events_related_ref_id_fkey
  FOREIGN KEY (related_ref_id) REFERENCES public.entity_refs (id);

-- ---------------------------------------------------------------------------
-- 2. Who a person may invite, and the name they are shown by.
-- ---------------------------------------------------------------------------

-- The active operations a person takes part in, by the rule operation
-- appointments already use.
CREATE FUNCTION becomuna_auth.calendar_person_operations(p_person uuid)
RETURNS TABLE(operation_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT op.id FROM public.operations op
  WHERE op.status='active' AND op.id IN (
    SELECT profile.operation_id FROM public.person_operation_profiles profile
      WHERE profile.person_id=p_person
    UNION ALL
    SELECT scope.operation_id FROM public.role_assignments assignment
      JOIN public.entity_refs scope ON scope.id=assignment.scope_id
      WHERE assignment.person_id=p_person AND assignment.revoked_at IS NULL
        AND assignment.valid_from<=now()
        AND (assignment.valid_to IS NULL OR assignment.valid_to>now())
    UNION ALL
    SELECT enrollment.operation_id FROM public.class_enrollments enrollment
      WHERE enrollment.person_id=p_person AND enrollment.state IN ('active','pending')
        AND enrollment.starts_at<=now()
        AND (enrollment.ends_at IS NULL OR enrollment.ends_at>now()))
$$;

-- People the signed-in person shares an active operation with, organization-level
-- staff of an organization the person is also staff in, and people in any scope
-- whose directory the person reads. Sharing an organization as a learner or
-- guardian is not enough.
CREATE FUNCTION becomuna_auth.calendar_colleague(p_person uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT p_person IS DISTINCT FROM becomuna_auth.actor()
    AND EXISTS(SELECT 1 FROM public.persons WHERE id=p_person AND status='active')
    AND (
      EXISTS(
        SELECT 1 FROM becomuna_auth.calendar_person_operations(becomuna_auth.actor()) mine
        JOIN becomuna_auth.calendar_person_operations(p_person) theirs USING (operation_id)) OR
      EXISTS(
        SELECT 1 FROM public.role_assignments theirs
        JOIN public.roles their_role ON their_role.id=theirs.role_id
        JOIN public.entity_refs scope ON scope.id=theirs.scope_id
        WHERE theirs.person_id=p_person AND theirs.revoked_at IS NULL
          AND theirs.valid_from<=now() AND (theirs.valid_to IS NULL OR theirs.valid_to>now())
          AND (
            (scope.kind='organization' AND their_role.code NOT IN ('learner','guardian')
              AND EXISTS(SELECT 1 FROM public.role_assignments mine
                JOIN public.roles my_role ON my_role.id=mine.role_id
                WHERE mine.person_id=becomuna_auth.actor()
                  AND my_role.code NOT IN ('learner','guardian')
                  AND mine.revoked_at IS NULL AND mine.valid_from<=now()
                  AND (mine.valid_to IS NULL OR mine.valid_to>now())
                  AND becomuna_auth.organization_of_ref(mine.scope_id)=scope.organization_id))
            OR becomuna_auth.actor_reads_scope(scope.id))) OR
      EXISTS(
        SELECT 1 FROM becomuna_auth.calendar_person_operations(p_person) theirs
        JOIN public.entity_refs scope ON scope.operation_id=theirs.operation_id
        WHERE becomuna_auth.actor_reads_scope(scope.id))
    )
$$;

-- The display name a person uses in the given operation, or without one in an
-- operation they share with the signed-in person; otherwise their name.
CREATE FUNCTION becomuna_auth.calendar_person_name(p_person uuid,p_operation uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT coalesce(
    (SELECT profile.display_name FROM public.person_operation_profiles profile
      WHERE profile.person_id=p.id AND CASE WHEN p_operation IS NOT NULL
        THEN profile.operation_id=p_operation
        ELSE profile.operation_id IN (SELECT mine.operation_id
          FROM becomuna_auth.calendar_person_operations(becomuna_auth.actor()) mine) END
      ORDER BY profile.created_at,profile.id LIMIT 1),
    btrim(p.given_name||' '||p.family_name))
  FROM public.persons p WHERE p.id=p_person
$$;

-- ---------------------------------------------------------------------------
-- 3. What an appointment may be related to.
-- ---------------------------------------------------------------------------

CREATE FUNCTION becomuna_auth.calendar_event_relation(p_ref uuid)
RETURNS TABLE(kind text,id uuid,label text,organization_id uuid,organization_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT ref.kind,coalesce(ref.organization_id,ref.program_id,ref.class_id),
    coalesce(program.title,class.title,organization.name),organization.id,organization.name
  FROM public.entity_refs ref
  LEFT JOIN public.programs program ON program.id=ref.program_id
  LEFT JOIN public.classes class ON class.id=ref.class_id
  LEFT JOIN public.deployments deployment ON deployment.id=class.deployment_id
  LEFT JOIN public.operations operation ON operation.id=deployment.operation_id
  JOIN public.organizations organization
    ON organization.id=coalesce(ref.organization_id,program.publisher_id,operation.operator_id)
  WHERE ref.id=p_ref AND ref.kind IN ('organization','program','class')
$$;

-- The organizations, programs and classes the signed-in person takes part in.
CREATE FUNCTION becomuna_auth.my_calendar_relations(
  p_query text,p_limit integer DEFAULT 25,p_kind text DEFAULT NULL,p_id uuid DEFAULT NULL
) RETURNS TABLE(kind text,id uuid,label text,organization_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH mine AS MATERIALIZED (
    SELECT op.id,op.operator_id FROM public.operations op
    WHERE op.status='active' AND (
      op.id IN (SELECT taking.operation_id
        FROM becomuna_auth.calendar_person_operations(becomuna_auth.actor()) taking)
      OR EXISTS(SELECT 1 FROM public.entity_refs scope
        WHERE scope.operation_id=op.id AND becomuna_auth.actor_reads_scope(scope.id)))
  ), organizations_in AS MATERIALIZED (
    SELECT operator_id AS id FROM mine
    UNION
    SELECT becomuna_auth.organization_of_ref(ra.scope_id) FROM public.role_assignments ra
    WHERE ra.person_id=becomuna_auth.actor() AND ra.revoked_at IS NULL
      AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
  ), found AS (
    SELECT 'organization'::text AS kind,o.id,o.name AS label,o.name AS organization_name
    FROM public.organizations o JOIN organizations_in member ON member.id=o.id
    WHERE o.status IN ('draft','active')
    UNION ALL
    SELECT 'program',p.id,p.title,o.name
    FROM public.programs p JOIN public.organizations o ON o.id=p.publisher_id
    WHERE p.status<>'retired' AND (
      becomuna_auth.actor_has_any_directory(p.publisher_id)
      OR (p.status='active' AND EXISTS(
        SELECT 1 FROM public.offerings f
        JOIN public.offering_versions v ON v.offering_id=f.id
        JOIN public.deployments d ON d.offering_version_id=v.id AND d.state IN ('planned','active')
        JOIN mine ON mine.id=d.operation_id
        WHERE f.program_id=p.id)))
    UNION ALL
    SELECT 'class',cl.id,cl.title,o.name
    FROM public.classes cl
    JOIN public.deployments d ON d.id=cl.deployment_id
    JOIN public.operations op ON op.id=d.operation_id
    JOIN public.organizations o ON o.id=op.operator_id
    WHERE cl.state IN ('planned','active') AND op.status='active' AND (
      EXISTS(SELECT 1 FROM public.class_enrollments ce
        WHERE ce.class_id=cl.id AND ce.person_id=becomuna_auth.actor()
          AND ce.state IN ('active','pending') AND (ce.ends_at IS NULL OR ce.ends_at>now()))
      OR EXISTS(SELECT 1 FROM public.class_staff_assignments a
        WHERE a.class_id=cl.id AND a.person_id=becomuna_auth.actor()
          AND (a.valid_to IS NULL OR a.valid_to>now()))
      OR EXISTS(SELECT 1 FROM public.entity_refs scope
        WHERE scope.operation_id=op.id AND becomuna_auth.actor_reads_scope(scope.id)))
  )
  SELECT found.kind,found.id,found.label,found.organization_name FROM found
  WHERE becomuna_auth.actor() IS NOT NULL
    AND (p_kind IS NULL OR found.kind=p_kind) AND (p_id IS NULL OR found.id=p_id)
    AND (btrim(coalesce(p_query,''))=''
      OR strpos(lower(found.label||' '||found.organization_name),lower(btrim(p_query)))>0)
  ORDER BY array_position(ARRAY['organization','program','class'],found.kind),
    lower(found.label),found.id
  LIMIT greatest(1,least(coalesce(p_limit,25),50))
$$;

-- What one of the person's appointments is related to.
CREATE FUNCTION becomuna_auth.my_calendar_event_relation(p_event uuid)
RETURNS TABLE(kind text,id uuid,label text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT related.kind,related.id,related.label
  FROM public.calendar_events e
  CROSS JOIN LATERAL becomuna_auth.calendar_event_relation(e.related_ref_id) related
  WHERE e.id=p_event AND EXISTS(SELECT 1 FROM public.calendar_participants cp
    WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor())
$$;

-- Relates the organizer's own appointments, or with no kind removes the relation.
CREATE FUNCTION becomuna_auth.relate_my_calendar_events(
  p_session uuid,p_digest text,p_events uuid[],p_kind text,p_id uuid
) RETURNS integer
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; v_ref uuid; v_event uuid; v_changed integer:=0;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  IF p_events IS NULL OR cardinality(p_events) NOT BETWEEN 1 AND 52
    OR (p_kind IS NULL)<>(p_id IS NULL)
    OR (p_kind IS NOT NULL AND p_kind NOT IN ('organization','program','class')) THEN
    RAISE EXCEPTION 'invalid appointment relation' USING ERRCODE='23514';
  END IF;
  IF EXISTS(SELECT 1 FROM unnest(p_events) requested(id) WHERE NOT EXISTS(
    SELECT 1 FROM public.calendar_events e JOIN public.calendars c ON c.id=e.calendar_id
    WHERE e.id=requested.id AND c.owner_person_id=actor_id)) THEN
    RAISE EXCEPTION 'personal calendar event not found' USING ERRCODE='02000';
  END IF;
  IF p_kind IS NOT NULL THEN
    IF NOT EXISTS(SELECT 1 FROM becomuna_auth.my_calendar_relations(NULL,1,p_kind,p_id)) THEN
      RAISE EXCEPTION 'appointment relation not found' USING ERRCODE='02000';
    END IF;
    INSERT INTO public.entity_refs(id,kind,organization_id,program_id,class_id)
    VALUES(gen_random_uuid(),p_kind,
      CASE WHEN p_kind='organization' THEN p_id END,
      CASE WHEN p_kind='program' THEN p_id END,
      CASE WHEN p_kind='class' THEN p_id END)
    ON CONFLICT DO NOTHING;
    SELECT ref.id INTO STRICT v_ref FROM public.entity_refs ref
    WHERE ref.kind=p_kind AND CASE p_kind WHEN 'organization' THEN ref.organization_id
      WHEN 'program' THEN ref.program_id ELSE ref.class_id END=p_id;
  END IF;
  FOR v_event IN
    UPDATE public.calendar_events e SET related_ref_id=v_ref
    WHERE e.id=ANY(p_events) AND e.related_ref_id IS DISTINCT FROM v_ref
    RETURNING e.id
  LOOP
    v_changed:=v_changed+1;
    INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
    VALUES(gen_random_uuid(),actor_id,p_session,'personal_calendar.event_related','calendar_event',
      v_event,clock_timestamp(),jsonb_strip_nulls(jsonb_build_object('kind',p_kind,'id',p_id)));
  END LOOP;
  RETURN v_changed;
END $$;

-- ---------------------------------------------------------------------------
-- 4. The existing calendar functions, for appointments without an operation.
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.my_calendar_range(
  p_start timestamptz,p_end timestamptz,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL::uuid
) RETURNS TABLE(
  event_id uuid,source_id uuid,calendar_id uuid,title text,source_kind text,event_state text,
  organization_id uuid,organization_name text,operation_id uuid,starts_at timestamptz,
  ends_at timestamptz,timezone text,organizer_person_id uuid,participant_id uuid,
  response_state text,responded_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT * FROM (
  SELECT e.id,
         CASE WHEN c.owner_person_id IS NOT NULL THEN e.id
           WHEN closure.id IS NOT NULL THEN closure.id
           WHEN e.kind='community_event' THEN (
             SELECT i.id FROM public.interest_events i
             WHERE i.event_id=e.id ORDER BY i.id LIMIT 1)
           WHEN e.kind='tutoring' THEN (
             SELECT sg.id FROM public.study_group_sessions sg
             WHERE sg.event_id=e.id ORDER BY sg.id LIMIT 1)
           WHEN e.kind='conference' THEN (
             SELECT cs.series_id FROM public.conference_slots cs
             WHERE cs.event_id=e.id ORDER BY cs.id LIMIT 1)
           WHEN e.kind='supervision' THEN (
             SELECT b.id FROM public.supervision_blocks b
             WHERE b.event_id=e.id ORDER BY b.id LIMIT 1)
           WHEN teaching.class_id IS NOT NULL THEN teaching.class_id
           ELSE (
             SELECT s.id FROM public.class_sessions s
             WHERE s.event_id=e.id ORDER BY s.id LIMIT 1) END,
         c.id,e.title,
         CASE WHEN c.owner_person_id IS NOT NULL THEN 'personal'
           WHEN closure.id IS NOT NULL THEN 'closure'
           WHEN e.kind='community_event' THEN 'event'
           WHEN e.kind='conference' THEN 'conference'
           WHEN e.kind='supervision' THEN 'supervision'
           WHEN teaching.class_id IS NOT NULL THEN 'teaching'
           ELSE 'learning' END,
         e.state,coalesce(o.id,related.organization_id),coalesce(o.name,related.organization_name),op.id,
         e.starts_at,e.ends_at,c.timezone,c.owner_person_id,
         (SELECT cp.id FROM public.calendar_participants cp
           WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() LIMIT 1),
         (SELECT cp.response_state FROM public.calendar_participants cp
           WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() LIMIT 1),
         (SELECT cp.responded_at FROM public.calendar_participants cp
           WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() LIMIT 1)
  FROM public.calendar_events e
  JOIN public.calendars c ON c.id=e.calendar_id
  LEFT JOIN public.operations op ON op.id=c.operation_id
  LEFT JOIN public.organizations o ON o.id=op.operator_id
  LEFT JOIN LATERAL becomuna_auth.calendar_event_relation(e.related_ref_id) related ON true
  LEFT JOIN public.operation_closures closure
    ON closure.event_id=e.id AND closure.withdrawn_at IS NULL AND c.owner_person_id IS NULL
  LEFT JOIN LATERAL (
    SELECT s.class_id FROM public.class_sessions s
    JOIN public.class_staff_assignments a ON a.class_id=s.class_id
    WHERE c.owner_person_id IS NULL AND e.kind IN ('instruction','field_trip','meeting','other')
      AND s.event_id=e.id AND a.person_id=becomuna_auth.actor()
      AND a.valid_from<=e.starts_at AND (a.valid_to IS NULL OR a.valid_to>e.starts_at)
    ORDER BY s.class_id LIMIT 1
  ) teaching ON true
  WHERE p_end>p_start AND p_end-p_start<=interval '93 days'
    AND e.starts_at<p_end AND e.ends_at>p_start
    AND (p_after IS NULL OR e.id>p_after)
    AND (
      (closure.id IS NOT NULL
        AND becomuna_auth.personal_calendar_operation_person(op.id,becomuna_auth.actor()) IS TRUE) OR
      (c.owner_person_id IS NULL AND e.kind<>'community_event' AND EXISTS(
        SELECT 1 FROM public.class_sessions s
        JOIN public.class_enrollments ce ON ce.class_id=s.class_id
        WHERE s.event_id=e.id AND ce.person_id=becomuna_auth.actor()
          AND ce.operation_id=op.id AND ce.starts_at<=e.starts_at
          AND (ce.ends_at IS NULL OR e.starts_at<ce.ends_at)
          AND ((ce.state IN ('active','pending') AND ce.starts_at<=now()
              AND (ce.ends_at IS NULL OR ce.ends_at>now()))
            OR (ce.state IN ('completed','withdrawn','transferred')
              AND ce.ends_at IS NOT NULL AND e.ends_at<=now())))) OR
      (c.owner_person_id IS NULL AND e.kind='tutoring' AND op.status='active' AND EXISTS(
        SELECT 1 FROM public.study_group_sessions sg_session
        JOIN public.study_groups sg ON sg.id=sg_session.group_id
        JOIN public.classes cls ON cls.id=sg.class_id
        JOIN public.deployments dep ON dep.id=cls.deployment_id
        WHERE sg_session.event_id=e.id AND dep.operation_id=op.id
          AND sg.state='active'
          AND (
            EXISTS(
              SELECT 1 FROM public.study_group_members m
              JOIN public.class_enrollments ce ON ce.id=m.class_enrollment_id
              JOIN public.enrollments en ON en.id=ce.enrollment_id
              WHERE m.group_id=sg.id AND m.class_id=cls.id AND m.state='active'
                AND ce.class_id=cls.id AND ce.operation_id=op.id
                AND ce.person_id=becomuna_auth.actor() AND ce.state='active'
                AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
                AND ce.starts_at<=e.starts_at AND (ce.ends_at IS NULL OR ce.ends_at>e.starts_at)
                AND en.state='active' AND en.starts_at<=now() AND (en.ends_at IS NULL OR en.ends_at>now())
                AND becomuna_auth.study_group_participation_allowed(sg.id,ce.id)
            ) OR (
              becomuna_auth.has_role_permission(op.id,dep.id,cls.id,'manage_delivery')
              AND EXISTS(
                SELECT 1 FROM public.class_staff_assignments a
                WHERE a.class_id=cls.id AND a.person_id=becomuna_auth.actor()
                  AND a.role IN ('teacher','instructor','facilitator')
                  AND a.valid_from<=now() AND (a.valid_to IS NULL OR a.valid_to>now())
              )
            )
          ))) OR
      (c.owner_person_id IS NULL AND e.kind='community_event' AND EXISTS(
        SELECT 1 FROM public.interest_events i
        JOIN public.interest_event_registrations r ON r.event_id=i.id
        JOIN public.prospects p ON p.id=r.prospect_id
        WHERE i.event_id=e.id AND p.person_id=becomuna_auth.actor()
          AND p.owner_id=o.id AND r.state IN ('registered','attended','no_show'))) OR
      (c.owner_person_id IS NOT NULL AND EXISTS(
        SELECT 1 FROM public.calendar_participants cp
        WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor())) OR
      (c.owner_person_id IS NULL AND e.kind='community_event' AND EXISTS(
        SELECT 1 FROM public.calendar_participants cp
        JOIN public.interest_events i ON i.event_id=e.id AND i.publication_state='published'
        WHERE cp.event_id=e.id AND cp.person_id=becomuna_auth.actor() AND cp.role='invitee')) OR
      teaching.class_id IS NOT NULL OR
      (c.owner_person_id IS NULL AND e.kind='conference' AND EXISTS(
        SELECT 1 FROM public.conference_slots cs
        JOIN public.conference_series sr ON sr.id=cs.series_id
        JOIN public.conference_bookings b ON b.slot_id=cs.id
        WHERE cs.event_id=e.id AND sr.operation_id=op.id
          AND b.state IN ('booked','completed','no_show')
          AND (sr.organizer_id=becomuna_auth.actor() OR b.booker_id=becomuna_auth.actor()
            OR b.learner_id=becomuna_auth.actor()))) OR
      (c.owner_person_id IS NULL AND e.kind='supervision' AND EXISTS(
        SELECT 1 FROM public.supervision_blocks b
        JOIN public.supervision_staff st ON st.block_id=b.id
        WHERE b.event_id=e.id AND b.operation_id=op.id
          AND st.person_id=becomuna_auth.actor() AND st.released_at IS NULL))
    )
  UNION ALL
  SELECT d.assignment_id,d.class_id,NULL::uuid,d.title,'due','scheduled',o.id,o.name,op.id,
    d.due_at,d.due_at,
    coalesce((SELECT c.timezone FROM public.calendars c
      WHERE c.operation_id=op.id AND c.owner_person_id IS NULL
      ORDER BY c.created_at,c.id LIMIT 1),'UTC'),
    NULL::uuid,NULL::uuid,NULL::text,NULL::timestamptz
  FROM becomuna_auth.person_assignment_due_dates(becomuna_auth.actor(),p_start,p_end) d
  JOIN public.operations op ON op.id=d.operation_id
  JOIN public.organizations o ON o.id=op.operator_id
  WHERE p_end>p_start AND p_end-p_start<=interval '93 days'
    AND (p_after IS NULL OR d.assignment_id>p_after)
  UNION ALL
  SELECT fam.row_id,fam.class_id,NULL::uuid,fam.title,'family',fam.record_state,o.id,o.name,op.id,
    fam.starts_at,fam.ends_at,fam.timezone,NULL::uuid,NULL::uuid,NULL::text,NULL::timestamptz
  FROM becomuna_auth.my_family_calendar(p_start,p_end) fam
  JOIN public.operations op ON op.id=fam.operation_id
  JOIN public.organizations o ON o.id=op.operator_id
  WHERE p_end>p_start AND p_end-p_start<=interval '93 days'
    AND (p_after IS NULL OR fam.row_id>p_after)
  ) entries
  ORDER BY 1
  LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.my_calendar_event(p_event uuid)
RETURNS TABLE(
  event_id uuid,calendar_id uuid,title text,event_state text,
  organization_id uuid,organization_name text,operation_id uuid,
  starts_at timestamptz,ends_at timestamptz,timezone text,
  organizer_person_id uuid,participants jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT e.id,c.id,e.title,e.state,coalesce(o.id,related.organization_id),
         coalesce(o.name,related.organization_name),op.id,e.starts_at,e.ends_at,c.timezone,
         c.owner_person_id,
         (SELECT jsonb_agg(jsonb_build_object(
            'id',cp.id,'personId',cp.person_id,'personName',becomuna_auth.calendar_person_name(cp.person_id,op.id),
            'role',cp.role,'responseState',cp.response_state,'respondedAt',cp.responded_at
          ) ORDER BY cp.role DESC,becomuna_auth.calendar_person_name(cp.person_id,op.id),cp.id)
          FROM public.calendar_participants cp
          WHERE cp.event_id=e.id
            AND (c.owner_person_id=becomuna_auth.actor()
              OR cp.person_id=becomuna_auth.actor()
              OR (c.owner_person_id IS NOT NULL AND cp.person_id=c.owner_person_id)))
  FROM public.calendar_events e
  JOIN public.calendars c ON c.id=e.calendar_id
  LEFT JOIN public.operations op ON op.id=c.operation_id
  LEFT JOIN public.organizations o ON o.id=op.operator_id
  LEFT JOIN LATERAL becomuna_auth.calendar_event_relation(e.related_ref_id) related ON true
  WHERE e.id=p_event AND (
    (c.owner_person_id IS NOT NULL
      AND EXISTS(SELECT 1 FROM public.calendar_participants own
        WHERE own.event_id=e.id AND own.person_id=becomuna_auth.actor()))
    OR (c.owner_person_id IS NULL AND e.kind='community_event'
      AND EXISTS(SELECT 1 FROM public.interest_events i
        WHERE i.event_id=e.id AND i.publication_state='published')
      AND EXISTS(SELECT 1 FROM public.calendar_participants own
        WHERE own.event_id=e.id AND own.person_id=becomuna_auth.actor() AND own.role='invitee')))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.create_my_calendar_event(
  p_session uuid,p_digest text,p_operation uuid,p_event uuid,
  p_title text,p_starts timestamptz,p_ends timestamptz,p_timezone text,
  p_invitees uuid[]
) RETURNS TABLE(
  event_id uuid,calendar_id uuid,title text,event_state text,
  organization_id uuid,organization_name text,operation_id uuid,
  starts_at timestamptz,ends_at timestamptz,timezone text,
  organizer_person_id uuid,participants jsonb
)
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  calendar_id uuid;
  existing_event public.calendar_events%ROWTYPE;
  expected_invitees uuid[];
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  -- An appointment without an operation belongs to the person alone.
  IF p_operation IS NOT NULL THEN
    PERFORM becomuna_auth.require_workspace_operation(p_operation);
  END IF;
  IF p_event IS NULL OR p_title IS NULL OR btrim(p_title)='' OR length(p_title)>200
    OR p_starts IS NULL OR p_ends IS NULL OR p_ends<=p_starts
    OR p_ends-p_starts>interval '366 days'
    OR p_timezone IS NULL OR NOT EXISTS(SELECT 1 FROM pg_catalog.pg_timezone_names WHERE name=p_timezone)
    OR cardinality(coalesce(p_invitees,'{}'::uuid[]))>25 OR actor_id=ANY(coalesce(p_invitees,'{}'::uuid[]))
    OR (SELECT count(DISTINCT invitee) FROM unnest(coalesce(p_invitees,'{}'::uuid[])) invitee)<>cardinality(coalesce(p_invitees,'{}'::uuid[])) THEN
    RAISE EXCEPTION 'invalid personal calendar event' USING ERRCODE='23514';
  END IF;
  IF p_operation IS NOT NULL THEN
    PERFORM 1 FROM public.operations WHERE id=p_operation AND status='active';
    IF NOT FOUND THEN RAISE EXCEPTION 'operation not found' USING ERRCODE='02000'; END IF;
    IF NOT becomuna_auth.personal_calendar_operation_person(p_operation,actor_id) THEN
      RAISE EXCEPTION 'personal calendar organizer not found' USING ERRCODE='42501';
    END IF;
  END IF;
  IF EXISTS(
    SELECT 1
    FROM unnest(coalesce(p_invitees,'{}'::uuid[])) requested(person_id)
    WHERE NOT CASE WHEN p_operation IS NULL
      THEN becomuna_auth.calendar_colleague(requested.person_id)
      ELSE becomuna_auth.personal_calendar_operation_person(p_operation,requested.person_id) END
  ) THEN
    RAISE EXCEPTION 'personal calendar invitee not found' USING ERRCODE='02000';
  END IF;

  PERFORM pg_advisory_xact_lock(173,hashtext(p_event::text));
  SELECT e.* INTO existing_event FROM public.calendar_events e WHERE e.id=p_event FOR UPDATE;
  SELECT array_agg(invitee ORDER BY invitee) INTO expected_invitees
    FROM unnest(coalesce(p_invitees,'{}'::uuid[])) invitee;
  expected_invitees:=coalesce(expected_invitees,'{}'::uuid[]);

  IF existing_event.id IS NOT NULL THEN
    SELECT c.id INTO calendar_id FROM public.calendars c
      WHERE c.id=existing_event.calendar_id AND c.owner_person_id=actor_id
        AND c.operation_id IS NOT DISTINCT FROM p_operation;
    IF calendar_id IS NULL OR existing_event.title<>btrim(p_title)
      OR existing_event.starts_at<>p_starts OR existing_event.ends_at<>p_ends
      OR existing_event.state<>'scheduled' OR existing_event.kind<>'other'
      OR (SELECT c.timezone FROM public.calendars c WHERE c.id=calendar_id)<>p_timezone
      OR NOT EXISTS(SELECT 1 FROM public.calendar_participants cp
        WHERE cp.event_id=p_event AND cp.person_id=actor_id AND cp.role='organizer'
          AND cp.response_state='accepted')
      OR (SELECT count(*) FROM public.calendar_participants cp WHERE cp.event_id=p_event)
        <>cardinality(coalesce(p_invitees,'{}'::uuid[]))+1
      OR coalesce((SELECT array_agg(cp.person_id ORDER BY cp.person_id)
        FROM public.calendar_participants cp WHERE cp.event_id=p_event AND cp.role='invitee'),'{}'::uuid[])
        <>expected_invitees THEN
      RAISE EXCEPTION 'personal calendar event idempotency conflict' USING ERRCODE='23505';
    END IF;
    RETURN QUERY SELECT * FROM becomuna_auth.my_calendar_event(p_event);
    RETURN;
  END IF;

  calendar_id:=md5('personal-calendar:'||coalesce(p_operation::text,p_timezone)||':'||actor_id::text)::uuid;
  INSERT INTO public.calendars(id,operation_id,name,timezone,owner_person_id)
  VALUES(calendar_id,p_operation,'Personal calendar',p_timezone,actor_id)
  ON CONFLICT DO NOTHING;
  SELECT c.id INTO calendar_id FROM public.calendars c
    WHERE c.owner_person_id=actor_id AND c.operation_id IS NOT DISTINCT FROM p_operation
      AND (p_operation IS NOT NULL OR c.timezone=p_timezone);
  IF calendar_id IS NULL THEN
    RAISE EXCEPTION 'personal calendar conflict' USING ERRCODE='23505';
  END IF;
  IF (SELECT c.timezone FROM public.calendars c WHERE c.id=calendar_id)<>p_timezone THEN
    RAISE EXCEPTION 'personal calendar timezone is fixed' USING ERRCODE='23514';
  END IF;

  INSERT INTO public.calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
  VALUES(p_event,calendar_id,btrim(p_title),'other',p_starts,p_ends,'scheduled');
  INSERT INTO public.calendar_participants(id,event_id,person_id,role,response_state,responded_at)
  VALUES(md5('personal-calendar-participant:'||p_event::text||':'||actor_id::text)::uuid,
    p_event,actor_id,'organizer','accepted',clock_timestamp());
  INSERT INTO public.calendar_participants(id,event_id,person_id,role,response_state)
  SELECT md5('personal-calendar-participant:'||p_event::text||':'||invitee::text)::uuid,
    p_event,invitee,'invitee','invited'
  FROM unnest(coalesce(p_invitees,'{}'::uuid[])) invitee;
  INSERT INTO public.audit_events(id,actor_id,auth_session_id,action,object_type,object_id,occurred_at,details)
  VALUES(md5('personal-calendar-created:'||p_event::text)::uuid,actor_id,p_session,
    'personal_calendar.event_created','calendar_event',p_event,clock_timestamp(),
    jsonb_strip_nulls(jsonb_build_object('operationId',p_operation,'inviteePersonIds',expected_invitees)));
  RETURN QUERY SELECT * FROM becomuna_auth.my_calendar_event(p_event);
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.personal_calendar_invitee_search(
  p_operation uuid,p_query text,p_limit integer DEFAULT 10
) RETURNS TABLE(person_id uuid,display_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid:=becomuna_auth.actor();
  pattern text;
BEGIN
  IF p_operation IS NOT NULL THEN
    PERFORM becomuna_auth.require_workspace_operation(p_operation);
  END IF;
  IF actor_id IS NULL
    OR (p_operation IS NOT NULL
      AND becomuna_auth.personal_calendar_operation_person(p_operation,actor_id) IS NOT TRUE)
    OR p_query IS NULL OR length(btrim(p_query))<2 OR length(p_query)>100 THEN
    RETURN;
  END IF;
  pattern:='%'||replace(replace(replace(btrim(p_query),'\','\\'),'%','\%'),'_','\_')||'%';
  IF p_operation IS NULL THEN
    RETURN QUERY
    SELECT found.id,found.name FROM (
      SELECT p.id,becomuna_auth.calendar_person_name(p.id,NULL) AS name
      FROM public.persons p
      WHERE p.id<>actor_id AND p.status='active'
        AND (btrim(p.given_name||' '||p.family_name) ILIKE pattern
          OR EXISTS(SELECT 1 FROM public.person_operation_profiles profile
            WHERE profile.person_id=p.id AND profile.display_name ILIKE pattern))
        AND becomuna_auth.calendar_colleague(p.id)
    ) found
    WHERE found.name ILIKE pattern
    ORDER BY 2,1
    LIMIT greatest(1,least(coalesce(p_limit,10),25));
    RETURN;
  END IF;
  RETURN QUERY
  SELECT p.id,coalesce(profile.display_name,btrim(p.given_name||' '||p.family_name))
  FROM public.persons p
  LEFT JOIN public.person_operation_profiles profile
    ON profile.person_id=p.id AND profile.operation_id=p_operation
  WHERE p.id<>actor_id AND p.status='active'
    AND (coalesce(profile.display_name,'') ILIKE pattern
      OR btrim(p.given_name||' '||p.family_name) ILIKE pattern)
    AND becomuna_auth.personal_calendar_operation_person(p_operation,p.id) IS TRUE
  ORDER BY 2,1
  LIMIT greatest(1,least(coalesce(p_limit,10),25));
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.personal_calendar_busy(
  p_operation uuid,p_persons uuid[],p_start timestamptz,p_end timestamptz
) RETURNS TABLE(person_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF p_persons IS NULL OR cardinality(p_persons) NOT BETWEEN 1 AND 25
    OR p_start IS NULL OR p_end IS NULL OR p_end<=p_start OR p_end-p_start>interval '24 hours' THEN
    RAISE EXCEPTION 'busy time request is invalid' USING ERRCODE='23514';
  END IF;
  IF becomuna_auth.actor() IS NULL OR (p_operation IS NOT NULL
    AND NOT becomuna_auth.personal_calendar_operation_person(p_operation,becomuna_auth.actor())) THEN
    RAISE EXCEPTION 'calendar operation not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT DISTINCT p.id FROM unnest(p_persons) p(id)
  WHERE CASE WHEN p_operation IS NULL
      THEN p.id=becomuna_auth.actor() OR becomuna_auth.calendar_colleague(p.id)
      ELSE becomuna_auth.personal_calendar_operation_person(p_operation,p.id) END
    AND becomuna_auth.calendar_person_busy(p.id,p_start,p_end)
  ORDER BY p.id;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.calendar_colleague(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.calendar_person_operations(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.calendar_person_name(uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.calendar_event_relation(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_calendar_relations(text,integer,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_calendar_event_relation(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.relate_my_calendar_events(uuid,text,uuid[],text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_calendar_relations(text,integer,text,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_calendar_event_relation(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.relate_my_calendar_events(uuid,text,uuid[],text,uuid) TO becomuna_app;
