-- WS-05 conference command, lifecycle and notification-event contracts.
CREATE OR REPLACE FUNCTION becomuna_auth.require_workspace_operation(
  p_operation uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  organization_setting text := nullif(
    current_setting('becomuna.workspace_organization_id', true), ''
  );
  operation_setting text := coalesce(
    current_setting('becomuna.workspace_operation_ids', true), ''
  );
  organization_wide text := coalesce(
    current_setting('becomuna.workspace_organization_wide', true), 'false'
  );
  operation operations%ROWTYPE;
BEGIN
  IF organization_setting IS NULL THEN
    RETURN p_operation;
  END IF;
  SELECT * INTO operation FROM operations WHERE id = p_operation AND status = 'active';
  IF operation.id IS NULL
    OR operation.operator_id <> organization_setting::uuid
    OR (
      organization_wide <> 'true'
      AND NOT p_operation::text = ANY(string_to_array(operation_setting, ','))
    )
  THEN
    RAISE EXCEPTION 'operation is outside the selected workspace'
      USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN p_operation;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.require_workspace_operation(uuid)
  FROM PUBLIC,becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.require_operation_actor(
  p_session uuid, p_digest text, p_operation uuid, p_deployment uuid,
  p_class uuid, p_permission text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  operator uuid;
  operation_ref uuid;
BEGIN
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT operator_id INTO operator FROM operations
  WHERE id = p_operation AND status = 'active';
  IF operator IS NULL THEN
    RAISE EXCEPTION 'catalog action not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;
  operation_ref := becomuna_auth.resolve_scope_ref(
    operator, 'operation', p_operation
  );
  IF NOT (
    becomuna_auth.actor_covers(operation_ref, p_permission)
    OR becomuna_auth.has_role_permission(
      p_operation, p_deployment, p_class, p_permission
    )
    OR becomuna_auth.actor_has_organization_permission(operator, p_permission)
  ) THEN
    RAISE EXCEPTION 'catalog action not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN actor_id;
END
$$;

ALTER TABLE conference_bookings
  ADD COLUMN IF NOT EXISTS previous_booking_id uuid;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'conference_bookings'::regclass
      AND conname = 'conference_bookings_previous_booking_id_fkey'
  ) THEN
    ALTER TABLE conference_bookings
      ADD CONSTRAINT conference_bookings_previous_booking_id_fkey
      FOREIGN KEY (previous_booking_id) REFERENCES conference_bookings(id);
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS ix_conference_bookings_previous_booking_id
  ON conference_bookings(previous_booking_id);

WITH desired(code) AS (
  VALUES
    ('write_conference'),
    ('issue_academic_record'),
    ('read_academic_record'),
    ('write_attendance'),
    ('write_presence'),
    ('read_attendance'),
    ('read_custody_status'),
    ('write_safeguarding'),
    ('read_safeguarding'),
    ('write_student_health'),
    ('read_student_health'),
    ('write_student_support'),
    ('read_student_support')
)
INSERT INTO permissions(id, code)
SELECT CASE code
    WHEN 'read_academic_record'
      THEN '00000000-0000-4000-8000-000000001607'::uuid
    WHEN 'issue_academic_record'
      THEN '00000000-0000-4000-8000-000000001c00'::uuid
    WHEN 'write_attendance'
      THEN '00000000-0000-4000-8000-000000001720'::uuid
    WHEN 'write_presence'
      THEN '00000000-0000-4000-8000-000000001808'::uuid
    ELSE md5('ws05-permission:' || code)::uuid
  END, code
FROM desired
ON CONFLICT (code) DO NOTHING;

INSERT INTO roles(id, code, name)
VALUES (
  md5('ws05-role:room_facilitator')::uuid,
  'room_facilitator',
  'Room facilitator'
)
ON CONFLICT (code) DO NOTHING;

WITH desired(role_code, permission_code) AS (
  VALUES
    ('teacher', 'write_conference'),
    ('registrar', 'write_conference'),
    ('registrar', 'issue_academic_record'),
    ('registrar', 'read_academic_record'),
    ('registrar', 'write_attendance'),
    ('registrar', 'read_attendance'),
    ('registrar', 'read_custody_status'),
    ('registrar', 'write_safeguarding'),
    ('registrar', 'read_safeguarding'),
    ('registrar', 'write_student_health'),
    ('registrar', 'read_student_health'),
    ('registrar', 'write_student_support'),
    ('registrar', 'read_student_support'),
    ('room_facilitator', 'write_presence')
)
INSERT INTO role_permissions(id, role_id, permission_id)
SELECT md5('ws05-role-permission:' || role_code || ':' || permission_code)::uuid,
  role.id, permission.id
FROM desired
JOIN roles role ON role.code = desired.role_code
JOIN permissions permission ON permission.code = desired.permission_code
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION becomuna_auth.book_conference(
  p_session uuid,
  p_digest text,
  p_slot uuid,
  p_learner uuid,
  p_booking uuid,
  p_replace uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  sl conference_slots%ROWTYPE;
  series conference_series%ROWTYPE;
  ev calendar_events%ROWTYPE;
  old conference_bookings%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF p_learner IS NULL OR (
    actor_id <> p_learner
    AND NOT EXISTS (
      SELECT 1
      FROM guardian_authorities ga
      WHERE ga.guardian_id = actor_id
        AND ga.dependent_id = p_learner
        AND ga.valid_from <= now()
        AND (ga.valid_to IS NULL OR ga.valid_to > now())
        AND ga.revoked_at IS NULL
        AND ga.scope @> '{"conference":true}'::jsonb
    )
  ) THEN
    RAISE EXCEPTION 'conference learner not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM conference_bookings
    WHERE id = p_booking
      AND slot_id = p_slot
      AND booker_id = actor_id
      AND learner_id IS NOT DISTINCT FROM p_learner
      AND previous_booking_id IS NOT DISTINCT FROM p_replace
      AND state = 'booked'
  ) THEN
    RETURN p_booking;
  END IF;
  IF EXISTS (SELECT 1 FROM conference_bookings WHERE id = p_booking) THEN
    RAISE EXCEPTION 'conference command payload conflict'
      USING ERRCODE='unique_violation';
  END IF;

  IF p_replace IS NOT NULL THEN
    SELECT * INTO old FROM conference_bookings WHERE id = p_replace FOR UPDATE;
    IF NOT FOUND OR old.booker_id <> actor_id
      OR old.learner_id IS DISTINCT FROM p_learner
    THEN
      RAISE EXCEPTION 'conference replacement not authorized'
        USING ERRCODE='insufficient_privilege';
    END IF;
  END IF;

  SELECT * INTO sl FROM conference_slots WHERE id = p_slot FOR UPDATE;
  SELECT * INTO series FROM conference_series WHERE id = sl.series_id;
  SELECT * INTO ev FROM calendar_events WHERE id = sl.event_id;
  IF series.id IS NULL OR NOT EXISTS (
    SELECT 1
    FROM enrollments e
    JOIN deployments d ON d.id = e.deployment_id
    WHERE e.person_id = p_learner
      AND d.operation_id = series.operation_id
      AND e.state = 'active'
      AND e.starts_at <= now()
      AND (e.ends_at IS NULL OR e.ends_at > now())
  ) THEN
    RAISE EXCEPTION 'conference operation not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;
  IF series.state <> 'published' OR ev.state <> 'scheduled' OR ev.starts_at <= now() THEN
    RAISE EXCEPTION 'conference is unavailable'
      USING ERRCODE='check_violation';
  END IF;
  IF p_replace IS NOT NULL AND (
    old.state <> 'booked'
    OR NOT EXISTS (
      SELECT 1
      FROM conference_slots old_slot
      WHERE old_slot.id = old.slot_id
        AND old_slot.series_id = series.id
    )
  ) THEN
    RAISE EXCEPTION 'conference replacement is unavailable'
      USING ERRCODE='check_violation';
  END IF;
  IF EXISTS (
    SELECT 1
    FROM conference_bookings
    WHERE slot_id = sl.id AND learner_id = p_learner AND state = 'booked'
  ) THEN
    RAISE EXCEPTION 'learner already booked'
      USING ERRCODE='check_violation';
  END IF;
  IF p_replace IS NOT NULL THEN
    UPDATE conference_bookings SET state = 'cancelled' WHERE id = old.id;
  END IF;
  INSERT INTO conference_bookings(
    id, slot_id, booker_id, learner_id, previous_booking_id, state
  ) VALUES (
    p_booking, sl.id, actor_id, p_learner, p_replace, 'booked'
  );
  RETURN p_booking;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.book_conference(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.book_conference(uuid,text,uuid,uuid,uuid,uuid)
  TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.require_conference_actor(
  p_session uuid,
  p_digest text,
  p_operation uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; operation operations%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO operation FROM operations
  WHERE id = p_operation AND status = 'active';
  IF operation.id IS NULL OR NOT (
    becomuna_auth.has_role_permission(
      p_operation, NULL, NULL, 'write_conference'
    )
    OR EXISTS (
      SELECT 1
      FROM class_staff_assignments assignment
      JOIN classes cls ON cls.id = assignment.class_id
      JOIN deployments deployment ON deployment.id = cls.deployment_id
      WHERE assignment.person_id = actor_id
        AND assignment.role IN ('teacher', 'instructor')
        AND assignment.valid_from <= now()
        AND (assignment.valid_to IS NULL OR assignment.valid_to > now())
        AND deployment.operation_id = p_operation
    )
  ) THEN
    RAISE EXCEPTION 'conference action not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN actor_id;
END;
$$;
REVOKE ALL ON FUNCTION becomuna_auth.require_conference_actor(uuid,text,uuid)
  FROM PUBLIC,becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.create_conference_series(
  p_session uuid,
  p_digest text,
  p_series uuid,
  p_operation uuid,
  p_title text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  existing conference_series%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_conference_actor(
    p_session, p_digest, p_operation
  );
  IF btrim(coalesce(p_title, '')) = '' OR length(p_title) > 200 THEN
    RAISE EXCEPTION 'conference title is invalid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM conference_series WHERE id = p_series;
  IF FOUND THEN
    IF existing.operation_id IS DISTINCT FROM p_operation
      OR existing.organizer_id IS DISTINCT FROM actor_id
      OR existing.title IS DISTINCT FROM p_title
    THEN
      RAISE EXCEPTION 'conference series payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  INSERT INTO conference_series(id, operation_id, organizer_id, title, state)
  VALUES (p_series, p_operation, actor_id, p_title, 'draft');
  RETURN p_series;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.create_conference_series(uuid,text,uuid,uuid,text)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_conference_series(uuid,text,uuid,uuid,text)
  TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.publish_conference_series(
  p_session uuid,
  p_digest text,
  p_series uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  series conference_series%ROWTYPE;
BEGIN
  SELECT * INTO series FROM conference_series WHERE id = p_series FOR UPDATE;
  IF series.id IS NULL THEN
    RAISE EXCEPTION 'conference series not found' USING ERRCODE='insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_conference_actor(
    p_session, p_digest, series.operation_id
  );
  IF series.organizer_id <> actor_id THEN
    RAISE EXCEPTION 'conference series not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;
  IF series.state = 'published' THEN
    RETURN series.id;
  END IF;
  IF series.state <> 'draft' OR NOT EXISTS (
    SELECT 1
    FROM conference_slots sl
    JOIN calendar_events ev ON ev.id = sl.event_id
    WHERE sl.series_id = series.id
      AND ev.state = 'scheduled'
      AND ev.starts_at > now()
  ) THEN
    RAISE EXCEPTION 'conference series cannot be published'
      USING ERRCODE='check_violation';
  END IF;
  UPDATE conference_series SET state = 'published' WHERE id = series.id;
  RETURN series.id;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.publish_conference_series(uuid,text,uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_conference_series(uuid,text,uuid)
  TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.create_conference_slot(
  p_session uuid,
  p_digest text,
  p_series uuid,
  p_slot uuid,
  p_event uuid,
  p_calendar uuid,
  p_title text,
  p_starts timestamptz,
  p_ends timestamptz,
  p_capacity integer
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  series conference_series%ROWTYPE;
  existing_slot conference_slots%ROWTYPE;
  existing_event calendar_events%ROWTYPE;
BEGIN
  SELECT * INTO series FROM conference_series WHERE id = p_series FOR UPDATE;
  IF series.id IS NULL THEN
    RAISE EXCEPTION 'conference series not found' USING ERRCODE='insufficient_privilege';
  END IF;
  actor_id := becomuna_auth.require_conference_actor(
    p_session, p_digest, series.operation_id
  );
  IF series.organizer_id <> actor_id OR series.state NOT IN ('draft', 'published') THEN
    RAISE EXCEPTION 'conference slot not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;
  IF btrim(coalesce(p_title, '')) = '' OR p_starts IS NULL
    OR p_ends IS NULL OR p_ends <= p_starts
    OR p_capacity IS NULL OR p_capacity < 1 OR p_capacity > 99
  THEN
    RAISE EXCEPTION 'conference slot is invalid' USING ERRCODE='check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM calendars
    WHERE id = p_calendar AND operation_id = series.operation_id
  ) THEN
    RAISE EXCEPTION 'conference calendar not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;

  SELECT * INTO existing_slot FROM conference_slots WHERE id = p_slot;
  SELECT * INTO existing_event FROM calendar_events WHERE id = p_event;
  IF existing_slot.id IS NOT NULL THEN
    IF existing_slot.series_id IS DISTINCT FROM p_series
      OR existing_slot.event_id IS DISTINCT FROM p_event
      OR existing_slot.capacity IS DISTINCT FROM p_capacity
      OR existing_event.calendar_id IS DISTINCT FROM p_calendar
      OR existing_event.title IS DISTINCT FROM p_title
      OR existing_event.starts_at IS DISTINCT FROM p_starts
      OR existing_event.ends_at IS DISTINCT FROM p_ends
    THEN
      RAISE EXCEPTION 'conference slot payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    RETURN existing_slot.id;
  END IF;
  IF existing_event.id IS NOT NULL THEN
    RAISE EXCEPTION 'conference event payload conflict'
      USING ERRCODE='unique_violation';
  END IF;
  INSERT INTO calendar_events(id, calendar_id, title, kind, starts_at, ends_at, state)
  VALUES (p_event, p_calendar, p_title, 'conference', p_starts, p_ends, 'scheduled');
  INSERT INTO calendar_participants(id, event_id, person_id, role)
  VALUES (md5('conference-organizer:' || p_event::text)::uuid, p_event, actor_id, 'organizer');
  INSERT INTO conference_slots(id, series_id, event_id, capacity)
  VALUES (p_slot, p_series, p_event, p_capacity);
  RETURN p_slot;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.create_conference_slot(
  uuid,text,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz,integer
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_conference_slot(
  uuid,text,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz,integer
) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.complete_conference_booking(
  p_session uuid,
  p_digest text,
  p_booking uuid,
  p_note uuid,
  p_body text,
  p_visibility text,
  p_outcome text,
  p_follow_up uuid DEFAULT NULL,
  p_follow_up_title text DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  booking conference_bookings%ROWTYPE;
  series conference_series%ROWTYPE;
  slot conference_slots%ROWTYPE;
  ev calendar_events%ROWTYPE;
  existing conference_notes%ROWTYPE;
  completion_event domain_events%ROWTYPE;
  support_plan_id uuid;
  action support_actions%ROWTYPE;
BEGIN
  SELECT * INTO booking FROM conference_bookings WHERE id = p_booking FOR UPDATE;
  IF booking.id IS NULL THEN
    RAISE EXCEPTION 'conference booking not found'
      USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO slot FROM conference_slots WHERE id = booking.slot_id;
  SELECT * INTO series FROM conference_series WHERE id = slot.series_id;
  SELECT * INTO ev FROM calendar_events WHERE id = slot.event_id FOR UPDATE;
  actor_id := becomuna_auth.require_conference_actor(
    p_session, p_digest, series.operation_id
  );
  IF series.organizer_id <> actor_id THEN
    RAISE EXCEPTION 'conference completion not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_visibility NOT IN ('staff_private', 'authorized_participants')
    OR btrim(coalesce(p_body, '')) = '' OR length(p_body) > 10000
    OR p_outcome NOT IN ('held', 'no_show')
    OR ((p_follow_up IS NULL) <> (p_follow_up_title IS NULL))
    OR (p_follow_up_title IS NOT NULL AND (
      btrim(p_follow_up_title) = '' OR length(p_follow_up_title) > 200
    ))
  THEN
    RAISE EXCEPTION 'conference outcome is invalid' USING ERRCODE='check_violation';
  END IF;

  SELECT * INTO existing FROM conference_notes WHERE id = p_note;
  IF FOUND THEN
    SELECT * INTO completion_event
    FROM domain_events
    WHERE id = md5('conference-completion:' || p_note::text)::uuid;
    IF existing.booking_id <> booking.id OR existing.author_id <> actor_id
      OR existing.body <> p_body OR existing.visibility <> p_visibility
      OR booking.state <> (
        CASE WHEN p_outcome = 'held' THEN 'completed' ELSE 'no_show' END
      )
      OR completion_event.id IS NULL
      OR completion_event.payload IS DISTINCT FROM jsonb_build_object(
        'outcome', p_outcome,
        'followUpId', p_follow_up,
        'followUpTitle', p_follow_up_title
      )
    THEN
      RAISE EXCEPTION 'conference completion payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    RETURN booking.id;
  END IF;
  IF booking.state <> 'booked' OR ev.state <> 'scheduled' THEN
    RAISE EXCEPTION 'conference is not completable' USING ERRCODE='check_violation';
  END IF;
  IF p_follow_up IS NOT NULL THEN
    SELECT * INTO action FROM support_actions WHERE id = p_follow_up;
    IF FOUND THEN
      IF action.action <> p_follow_up_title THEN
        RAISE EXCEPTION 'conference follow-up payload conflict'
          USING ERRCODE='unique_violation';
      END IF;
    ELSE
      SELECT id INTO support_plan_id
      FROM support_plans
      WHERE person_id = booking.learner_id
        AND operation_id = series.operation_id
        AND state = 'active'
      ORDER BY created_at, id
      LIMIT 1
      FOR UPDATE;
      IF support_plan_id IS NULL THEN
        support_plan_id := md5(
          'conference-follow-up-plan:' || booking.id::text
        )::uuid;
        INSERT INTO support_plans(
          id, person_id, operation_id, owner_id, state, goals
        ) VALUES (
          support_plan_id, booking.learner_id, series.operation_id,
          actor_id, 'active',
          jsonb_build_object(
            'source', 'conference',
            'bookingId', booking.id
          )
        ) ON CONFLICT (id) DO NOTHING;
      END IF;
      INSERT INTO support_actions(
        id, plan_id, actor_id, action, state
      ) VALUES (
        p_follow_up, support_plan_id, actor_id, p_follow_up_title, 'pending'
      );
    END IF;
  END IF;
  INSERT INTO conference_notes(id, booking_id, author_id, body, visibility)
  VALUES (p_note, booking.id, actor_id, p_body, p_visibility);
  UPDATE conference_bookings
  SET state = CASE WHEN p_outcome = 'held' THEN 'completed' ELSE 'no_show' END
  WHERE id = booking.id;
  IF NOT EXISTS (
    SELECT 1 FROM conference_bookings
    WHERE slot_id = slot.id AND id <> booking.id AND state = 'booked'
  ) THEN
    UPDATE calendar_events SET state = 'completed' WHERE id = ev.id;
  END IF;
  INSERT INTO domain_events(
    id, event_kind, aggregate_type, aggregate_id, occurred_at, payload
  ) VALUES (
    md5('conference-completion:' || p_note::text)::uuid,
    'conference.booking.completed',
    'conference_booking',
    booking.id,
    clock_timestamp(),
    jsonb_build_object(
      'outcome', p_outcome,
      'followUpId', p_follow_up,
      'followUpTitle', p_follow_up_title
    )
  );
  RETURN booking.id;
END;
$$;
REVOKE ALL ON FUNCTION becomuna_auth.complete_conference_booking(
  uuid,text,uuid,uuid,text,text,text,uuid,text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.complete_conference_booking(
  uuid,text,uuid,uuid,text,text,text,uuid,text
) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.prepare_conference_booking(
  p_session uuid,
  p_digest text,
  p_booking uuid,
  p_note uuid,
  p_body text,
  p_visibility text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  booking conference_bookings%ROWTYPE;
  slot conference_slots%ROWTYPE;
  series conference_series%ROWTYPE;
  existing conference_notes%ROWTYPE;
BEGIN
  SELECT * INTO booking FROM conference_bookings WHERE id = p_booking;
  IF booking.id IS NULL THEN
    RAISE EXCEPTION 'conference booking not found'
      USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO slot FROM conference_slots WHERE id = booking.slot_id;
  SELECT * INTO series FROM conference_series WHERE id = slot.series_id;
  actor_id := becomuna_auth.require_conference_actor(
    p_session, p_digest, series.operation_id
  );
  IF series.organizer_id <> actor_id OR booking.state <> 'booked' THEN
    RAISE EXCEPTION 'conference preparation not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_visibility NOT IN ('staff_private', 'authorized_participants')
    OR btrim(coalesce(p_body, '')) = '' OR length(p_body) > 10000
  THEN
    RAISE EXCEPTION 'conference preparation is invalid'
      USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM conference_notes WHERE id = p_note;
  IF FOUND THEN
    IF existing.booking_id <> booking.id OR existing.author_id <> actor_id
      OR existing.body <> p_body OR existing.visibility <> p_visibility
    THEN
      RAISE EXCEPTION 'conference preparation payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    RETURN p_note;
  END IF;
  INSERT INTO conference_notes(id, booking_id, author_id, body, visibility)
  VALUES (p_note, booking.id, actor_id, p_body, p_visibility);
  RETURN p_note;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.prepare_conference_booking(
  uuid,text,uuid,uuid,text,text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.prepare_conference_booking(
  uuid,text,uuid,uuid,text,text
) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.organizer_conference_series(
  p_operation uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL::uuid
) RETURNS TABLE(
  series_id uuid,
  operation_id uuid,
  organizer_id uuid,
  title text,
  state text,
  slot_count bigint
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT cs.id, cs.operation_id, cs.organizer_id, cs.title, cs.state,
    count(sl.id) AS slot_count
  FROM conference_series cs
  LEFT JOIN conference_slots sl ON sl.series_id = cs.id
  WHERE cs.operation_id = p_operation
    AND cs.organizer_id = becomuna_auth.actor()
    AND (p_after IS NULL OR cs.id > p_after)
  GROUP BY cs.id, cs.operation_id, cs.organizer_id, cs.title, cs.state
  ORDER BY cs.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.organizer_conference_series(uuid,integer,uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.organizer_conference_series(uuid,integer,uuid)
  TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.conference_booking_notes(
  p_booking uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL::uuid
) RETURNS TABLE(
  note_id uuid,
  booking_id uuid,
  author_id uuid,
  body text,
  visibility text,
  created_at timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT n.id, n.booking_id, n.author_id, n.body, n.visibility, n.created_at
  FROM conference_notes n
  WHERE n.booking_id = p_booking
    AND becomuna_auth.can_read_conference(
      n.booking_id, n.visibility = 'staff_private'
    )
    AND (p_after IS NULL OR n.id > p_after)
  ORDER BY n.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.conference_booking_notes(uuid,integer,uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.conference_booking_notes(uuid,integer,uuid)
  TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.ws05_conference_event()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  event_type text;
  operation_ref uuid;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.state <> 'booked' THEN
      RETURN NEW;
    END IF;
    event_type := 'conference.booked';
  ELSE
    IF OLD.state <> 'booked' OR NEW.state <> 'cancelled' THEN
      RETURN NEW;
    END IF;
    event_type := 'conference.cancelled';
  END IF;

  SELECT er.id INTO operation_ref
  FROM conference_slots sl
  JOIN conference_series cs ON cs.id = sl.series_id
  JOIN entity_refs er ON er.operation_id = cs.operation_id
  WHERE sl.id = NEW.slot_id
  ORDER BY er.id
  LIMIT 1;
  IF operation_ref IS NULL THEN
    RAISE EXCEPTION 'conference operation scope missing'
      USING ERRCODE='check_violation';
  END IF;

  INSERT INTO domain_events(
    id, scope_id, event_kind, aggregate_type, aggregate_id, occurred_at, payload
  ) VALUES (
    md5('ws05:' || event_type || ':' || NEW.id::text)::uuid,
    operation_ref,
    event_type,
    'conference_booking',
    NEW.id,
    clock_timestamp(),
    jsonb_build_object(
      'bookingId', NEW.id,
      'recipientId', NEW.booker_id,
      'learnerId', NEW.learner_id,
      'replacesBookingId', NEW.previous_booking_id
    )
  ) ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.ws05_conference_event() FROM PUBLIC;

DROP TRIGGER IF EXISTS ws05_conference_event ON conference_bookings;
CREATE TRIGGER ws05_conference_event
AFTER INSERT OR UPDATE OF state ON conference_bookings
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.ws05_conference_event();

CREATE OR REPLACE FUNCTION becomuna_auth.ws07_materialize_conference_intent()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE recipient uuid; notification uuid;
BEGIN
  IF NEW.aggregate_type <> 'conference_booking'
    OR NEW.event_kind NOT IN ('conference.booked', 'conference.cancelled')
  THEN
    RETURN NEW;
  END IF;
  recipient := (NEW.payload->>'recipientId')::uuid;
  IF recipient IS NULL THEN
    RAISE EXCEPTION 'conference notification recipient missing'
      USING ERRCODE='check_violation';
  END IF;
  notification := md5('ws07:intent:' || NEW.id::text)::uuid;
  INSERT INTO notifications(id, person_id, kind, payload, state)
  VALUES (
    notification,
    recipient,
    CASE WHEN NEW.event_kind = 'conference.booked'
      THEN 'reminder' ELSE 'workflow' END,
    jsonb_build_object(
      'eventId', NEW.id,
      'eventKind', NEW.event_kind,
      'bookingId', NEW.aggregate_id,
      'replacesBookingId', NEW.payload->'replacesBookingId'
    ),
    'unread'
  ) ON CONFLICT (id) DO NOTHING;
  IF NEW.event_kind = 'conference.cancelled' THEN
    UPDATE notifications
    SET state = 'archived'
    WHERE person_id = recipient
      AND state <> 'archived'
      AND kind = 'reminder'
      AND payload->>'bookingId' = NEW.aggregate_id::text
      AND payload->>'eventKind' = 'conference.booked';
  END IF;
  RETURN NEW;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.ws07_materialize_conference_intent()
  FROM PUBLIC;

DROP TRIGGER IF EXISTS ws07_materialize_conference_intent ON domain_events;
CREATE TRIGGER ws07_materialize_conference_intent
AFTER INSERT ON domain_events
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.ws07_materialize_conference_intent();

-- Formal SIS commands consume WS-02 enrollment and WS-04 released outcomes.
CREATE OR REPLACE FUNCTION becomuna_auth.create_academic_year(
  p_session uuid,
  p_digest text,
  p_year uuid,
  p_operation uuid,
  p_name text,
  p_starts date,
  p_ends date
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE existing academic_years%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_operation_actor(
    p_session, p_digest, p_operation, NULL, NULL, 'write_catalog'
  );
  IF btrim(coalesce(p_name, '')) = '' OR p_starts IS NULL
    OR p_ends IS NULL OR p_ends < p_starts
  THEN
    RAISE EXCEPTION 'academic year is invalid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM academic_years WHERE id = p_year;
  IF FOUND THEN
    IF existing.operation_id IS DISTINCT FROM p_operation
      OR existing.name IS DISTINCT FROM p_name
      OR existing.starts_on IS DISTINCT FROM p_starts
      OR existing.ends_on IS DISTINCT FROM p_ends
    THEN
      RAISE EXCEPTION 'academic year payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  INSERT INTO academic_years(id, operation_id, name, starts_on, ends_on)
  VALUES (p_year, p_operation, p_name, p_starts, p_ends);
  RETURN p_year;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.create_academic_year(
  uuid,text,uuid,uuid,text,date,date
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_academic_year(
  uuid,text,uuid,uuid,text,date,date
) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.create_academic_term(
  p_session uuid,
  p_digest text,
  p_term uuid,
  p_year uuid,
  p_name text,
  p_starts date,
  p_ends date
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  yr academic_years%ROWTYPE;
  op operations%ROWTYPE;
  existing academic_terms%ROWTYPE;
BEGIN
  SELECT * INTO yr FROM academic_years WHERE id = p_year;
  SELECT * INTO op FROM operations WHERE id = deployment.operation_id;
  IF yr.id IS NULL THEN
    RAISE EXCEPTION 'academic year not found' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.require_operation_actor(
    p_session, p_digest, yr.operation_id, NULL, NULL, 'write_catalog'
  );
  IF btrim(coalesce(p_name, '')) = '' OR p_starts IS NULL
    OR p_ends IS NULL OR p_ends < p_starts
    OR p_starts < yr.starts_on OR p_ends > yr.ends_on
  THEN
    RAISE EXCEPTION 'academic term is invalid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM academic_terms WHERE id = p_term;
  IF FOUND THEN
    IF existing.year_id IS DISTINCT FROM p_year
      OR existing.name IS DISTINCT FROM p_name
      OR existing.starts_on IS DISTINCT FROM p_starts
      OR existing.ends_on IS DISTINCT FROM p_ends
    THEN
      RAISE EXCEPTION 'academic term payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  INSERT INTO academic_terms(id, year_id, name, starts_on, ends_on)
  VALUES (p_term, p_year, p_name, p_starts, p_ends);
  RETURN p_term;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.create_academic_term(
  uuid,text,uuid,uuid,text,date,date
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_academic_term(
  uuid,text,uuid,uuid,text,date,date
) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.create_academic_student(
  p_session uuid,
  p_digest text,
  p_student uuid,
  p_operation uuid,
  p_person uuid,
  p_student_number text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  op operations%ROWTYPE;
  existing academic_student_records%ROWTYPE;
BEGIN
  SELECT * INTO op FROM operations WHERE id = p_operation;
  PERFORM becomuna_auth.require_operation_actor(
    p_session, p_digest, p_operation, NULL, NULL, 'write_enrollment'
  );
  IF op.kind <> 'school' OR btrim(coalesce(p_student_number, '')) = '' THEN
    RAISE EXCEPTION 'institutional student record is invalid'
      USING ERRCODE='check_violation';
  END IF;
  IF NOT EXISTS (
    SELECT 1
    FROM operation_capabilities cap
    WHERE cap.operation_id = p_operation
      AND cap.capability_code = 'institutional_academic_record'
      AND cap.enabled
  ) OR NOT EXISTS (
    SELECT 1
    FROM enrollments enrollment
    JOIN deployments deployment ON deployment.id = enrollment.deployment_id
    WHERE enrollment.person_id = p_person
      AND deployment.operation_id = p_operation
      AND enrollment.state = 'active'
    UNION ALL
    SELECT 1
    FROM admission_offers offer
    JOIN admission_decisions decision ON decision.id = offer.decision_id
    JOIN applications application ON application.id = decision.application_id
    JOIN deployments deployment ON deployment.id = application.deployment_id
    WHERE application.person_id = p_person
      AND deployment.operation_id = p_operation
      AND decision.decision = 'admit'
      AND offer.state IN ('pending', 'accepted')
  ) THEN
    RAISE EXCEPTION 'institutional student admission or enrollment required'
      USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM academic_student_records WHERE id = p_student;
  IF FOUND THEN
    IF existing.person_id IS DISTINCT FROM p_person
      OR existing.institution_id IS DISTINCT FROM op.operator_id
      OR existing.student_number IS DISTINCT FROM p_student_number
    THEN
      RAISE EXCEPTION 'student record payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  INSERT INTO academic_student_records(
    id, person_id, institution_id, student_number, status
  ) VALUES (p_student, p_person, op.operator_id, p_student_number, 'active');
  RETURN p_student;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.create_academic_student(
  uuid,text,uuid,uuid,uuid,text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_academic_student(
  uuid,text,uuid,uuid,uuid,text
) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.place_academic_student(
  p_session uuid,
  p_digest text,
  p_placement uuid,
  p_student uuid,
  p_enrollment uuid,
  p_year uuid,
  p_grade_level text,
  p_valid_from timestamptz,
  p_valid_to timestamptz
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  student academic_student_records%ROWTYPE;
  enrollment enrollments%ROWTYPE;
  deployment deployments%ROWTYPE;
  yr academic_years%ROWTYPE;
  existing academic_placements%ROWTYPE;
BEGIN
  SELECT * INTO student FROM academic_student_records WHERE id = p_student;
  SELECT * INTO enrollment FROM enrollments WHERE id = p_enrollment;
  SELECT * INTO deployment FROM deployments WHERE id = enrollment.deployment_id;
  SELECT * INTO yr FROM academic_years WHERE id = p_year;
  PERFORM becomuna_auth.require_operation_actor(
    p_session, p_digest, deployment.operation_id, deployment.id, NULL, 'write_enrollment'
  );
  IF student.id IS NULL OR yr.id IS NULL
    OR student.institution_id IS DISTINCT FROM op.operator_id
    OR student.person_id IS DISTINCT FROM enrollment.person_id
    OR yr.operation_id IS DISTINCT FROM deployment.operation_id
    OR enrollment.state <> 'active'
    OR btrim(coalesce(p_grade_level, '')) = ''
    OR (p_valid_to IS NOT NULL AND p_valid_to <= p_valid_from)
  THEN
    RAISE EXCEPTION 'academic placement is invalid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM academic_placements WHERE id = p_placement;
  IF FOUND THEN
    IF existing.student_record_id IS DISTINCT FROM p_student
      OR existing.enrollment_id IS DISTINCT FROM p_enrollment
      OR existing.year_id IS DISTINCT FROM p_year
      OR existing.grade_level IS DISTINCT FROM p_grade_level
      OR existing.valid_from IS DISTINCT FROM p_valid_from
      OR existing.valid_to IS DISTINCT FROM p_valid_to
    THEN
      RAISE EXCEPTION 'academic placement payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  INSERT INTO academic_placements(
    id, student_record_id, enrollment_id, year_id, grade_level, valid_from, valid_to
  ) VALUES (
    p_placement, p_student, p_enrollment, p_year, p_grade_level, p_valid_from, p_valid_to
  );
  RETURN p_placement;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.place_academic_student(
  uuid,text,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.place_academic_student(
  uuid,text,uuid,uuid,uuid,uuid,text,timestamptz,timestamptz
) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.record_daily_attendance_decision(
  p_session uuid,
  p_digest text,
  p_attendance uuid,
  p_enrollment uuid,
  p_date date,
  p_state text,
  p_prior uuid,
  p_presence uuid[]
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  enrollment enrollments%ROWTYPE;
  deployment deployments%ROWTYPE;
  prior daily_attendance%ROWTYPE;
  existing daily_attendance%ROWTYPE;
BEGIN
  SELECT * INTO enrollment FROM enrollments WHERE id = p_enrollment;
  SELECT * INTO deployment FROM deployments WHERE id = enrollment.deployment_id;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, deployment.operation_id, deployment.id, NULL, 'write_attendance'
  );
  IF enrollment.id IS NULL OR enrollment.state <> 'active'
    OR p_date IS NULL
    OR p_state NOT IN ('present', 'absent', 'late', 'excused', 'partial')
    OR (p_state IN ('present', 'late', 'partial') AND coalesce(array_length(p_presence, 1), 0) = 0)
    OR (p_state IN ('absent', 'excused') AND coalesce(array_length(p_presence, 1), 0) > 0)
  THEN
    RAISE EXCEPTION 'daily attendance is invalid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM daily_attendance WHERE id = p_attendance;
  IF FOUND THEN
    IF existing.enrollment_id IS DISTINCT FROM p_enrollment
      OR existing.attendance_date IS DISTINCT FROM p_date
      OR existing.state IS DISTINCT FROM p_state
      OR existing.supersedes_id IS DISTINCT FROM p_prior
    THEN
      RAISE EXCEPTION 'attendance command payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    IF (
      SELECT coalesce(array_agg(pin.presence_id ORDER BY pin.presence_id), ARRAY[]::uuid[])
      FROM daily_attendance_presence_pins pin
      WHERE pin.attendance_id = p_attendance
    ) IS DISTINCT FROM (
      SELECT coalesce(array_agg(value ORDER BY value), ARRAY[]::uuid[])
      FROM unnest(coalesce(p_presence, ARRAY[]::uuid[])) AS value
    ) THEN
      RAISE EXCEPTION 'attendance evidence payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;

  IF p_prior IS NULL AND EXISTS (
    SELECT 1 FROM daily_attendance
    WHERE enrollment_id = p_enrollment AND attendance_date = p_date AND is_current
  ) THEN
    RAISE EXCEPTION 'current attendance already exists' USING ERRCODE='check_violation';
  END IF;
  IF p_prior IS NOT NULL THEN
    SELECT * INTO prior FROM daily_attendance
    WHERE id = p_prior AND enrollment_id = p_enrollment AND attendance_date = p_date
    FOR UPDATE;
    IF prior.id IS NULL OR NOT prior.is_current THEN
      RAISE EXCEPTION 'attendance correction source is unavailable'
        USING ERRCODE='check_violation';
    END IF;
  END IF;
  IF EXISTS (
    SELECT 1
    FROM unnest(coalesce(p_presence, ARRAY[]::uuid[])) AS requested(value)
    WHERE NOT EXISTS (
      SELECT 1 FROM physical_presence presence
      WHERE presence.id = requested.value
        AND presence.enrollment_id = p_enrollment
        AND presence.person_id = enrollment.person_id
        AND presence.arrived_at::date = p_date
    )
  ) THEN
    RAISE EXCEPTION 'attendance presence evidence mismatch'
      USING ERRCODE='check_violation';
  END IF;

  IF p_prior IS NOT NULL THEN
    UPDATE daily_attendance SET is_current = false WHERE id = p_prior;
  END IF;
  INSERT INTO daily_attendance(
    id, enrollment_id, attendance_date, state, recorded_by, supersedes_id, is_current
  ) VALUES (
    p_attendance, p_enrollment, p_date, p_state, actor_id, p_prior, true
  );
  INSERT INTO daily_attendance_presence_pins(
    id, attendance_id, presence_id, enrollment_id, person_id
  )
  SELECT md5('attendance-pin:' || p_attendance::text || ':' || value::text)::uuid,
    p_attendance, value, p_enrollment, enrollment.person_id
  FROM unnest(coalesce(p_presence, ARRAY[]::uuid[])) AS value;
  RETURN p_attendance;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.record_daily_attendance_decision(
  uuid,text,uuid,uuid,date,text,uuid,uuid[]
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_daily_attendance_decision(
  uuid,text,uuid,uuid,date,text,uuid,uuid[]
) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.adopt_official_grade(
  p_session uuid,
  p_digest text,
  p_grade uuid,
  p_student uuid,
  p_outcome uuid,
  p_term uuid,
  p_prior uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  student academic_student_records%ROWTYPE;
  outcome class_outcomes%ROWTYPE;
  class_enrollment class_enrollments%ROWTYPE;
  cap operation_capabilities%ROWTYPE;
  op operations%ROWTYPE;
  prior official_academic_grades%ROWTYPE;
  existing official_academic_grades%ROWTYPE;
BEGIN
  SELECT * INTO student FROM academic_student_records WHERE id = p_student;
  SELECT * INTO outcome FROM class_outcomes WHERE id = p_outcome FOR UPDATE;
  SELECT * INTO class_enrollment FROM class_enrollments
  WHERE id = outcome.class_enrollment_id;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, class_enrollment.operation_id, class_enrollment.deployment_id,
    class_enrollment.class_id, 'issue_academic_record'
  );
  SELECT * INTO cap FROM operation_capabilities
  WHERE operation_id = class_enrollment.operation_id
    AND capability_code = 'institutional_academic_record' AND enabled;
  SELECT * INTO op FROM operations WHERE id = class_enrollment.operation_id;
  IF student.id IS NULL OR outcome.id IS NULL OR outcome.kind <> 'grade'
    OR student.institution_id IS DISTINCT FROM op.operator_id
    OR NOT outcome.is_current OR class_enrollment.credit_mode <> 'credit'
    OR class_enrollment.person_id <> student.person_id OR cap.id IS NULL
  THEN
    RAISE EXCEPTION 'official grade adoption is not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT * INTO existing FROM official_academic_grades WHERE id = p_grade;
  IF FOUND THEN
    IF existing.student_record_id IS DISTINCT FROM p_student
      OR existing.outcome_id IS DISTINCT FROM p_outcome
      OR existing.term_id IS DISTINCT FROM p_term
      OR existing.supersedes_id IS DISTINCT FROM p_prior
    THEN
      RAISE EXCEPTION 'official grade payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  IF p_prior IS NOT NULL THEN
    SELECT * INTO prior FROM official_academic_grades
    WHERE id = p_prior
      AND student_record_id = p_student
      AND class_enrollment_id = class_enrollment.id
      AND grade_checkpoint_id = outcome.grade_checkpoint_id
    FOR UPDATE;
    IF prior.id IS NULL OR NOT prior.is_current THEN
      RAISE EXCEPTION 'official grade correction source is unavailable'
        USING ERRCODE='check_violation';
    END IF;
    UPDATE official_academic_grades SET is_current = false WHERE id = p_prior;
  END IF;
  INSERT INTO official_academic_grades(
    id, student_record_id, outcome_id, term_id, issuer_id, actor_id, result,
    finalized_at, supersedes_id, class_enrollment_id, operation_id,
    operation_capability_id, capability_code, capability_enabled,
    is_current, grade_checkpoint_id
  ) VALUES (
    p_grade, p_student, p_outcome, p_term, student.institution_id, actor_id,
    outcome.result, clock_timestamp(), p_prior, class_enrollment.id,
    class_enrollment.operation_id, cap.id, cap.capability_code, true, true,
    outcome.grade_checkpoint_id
  );
  RETURN p_grade;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.adopt_official_grade(
  uuid,text,uuid,uuid,uuid,uuid,uuid
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.adopt_official_grade(
  uuid,text,uuid,uuid,uuid,uuid,uuid
) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.award_academic_credit(
  p_session uuid,
  p_digest text,
  p_award uuid,
  p_grade uuid,
  p_credits numeric,
  p_subject text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  grade official_academic_grades%ROWTYPE;
  existing credit_awards%ROWTYPE;
BEGIN
  SELECT * INTO grade FROM official_academic_grades WHERE id = p_grade FOR UPDATE;
  PERFORM becomuna_auth.require_operation_actor(
    p_session, p_digest, grade.operation_id, NULL, NULL, 'issue_academic_record'
  );
  IF grade.id IS NULL OR NOT grade.is_current OR p_credits <= 0
    OR btrim(coalesce(p_subject, '')) = ''
  THEN
    RAISE EXCEPTION 'academic credit is invalid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM credit_awards WHERE id = p_award;
  IF FOUND THEN
    IF existing.grade_id IS DISTINCT FROM p_grade
      OR existing.credits IS DISTINCT FROM p_credits
      OR existing.subject IS DISTINCT FROM p_subject
    THEN
      RAISE EXCEPTION 'credit award payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  INSERT INTO credit_awards(
    id, student_record_id, grade_id, issuer_id, operation_id,
    operation_capability_id, capability_code, capability_enabled,
    credits, subject, awarded_at
  ) VALUES (
    p_award, grade.student_record_id, grade.id, grade.issuer_id,
    grade.operation_id, grade.operation_capability_id,
    grade.capability_code, true, p_credits, p_subject, clock_timestamp()
  );
  RETURN p_award;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.award_academic_credit(
  uuid,text,uuid,uuid,numeric,text
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.award_academic_credit(
  uuid,text,uuid,uuid,numeric,text
) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.record_graduation_decision(
  p_session uuid,
  p_digest text,
  p_decision_id uuid,
  p_student uuid,
  p_requirement uuid,
  p_decision text,
  p_prior uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  student academic_student_records%ROWTYPE;
  requirement graduation_requirements%ROWTYPE;
  cap operation_capabilities%ROWTYPE;
  op operations%ROWTYPE;
  prior graduation_decisions%ROWTYPE;
  existing graduation_decisions%ROWTYPE;
  required_count integer;
  fulfilled_count integer;
BEGIN
  SELECT * INTO student FROM academic_student_records WHERE id = p_student;
  SELECT * INTO requirement FROM graduation_requirements WHERE id = p_requirement;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, requirement.operation_id, NULL, NULL, 'issue_academic_record'
  );
  SELECT * INTO cap FROM operation_capabilities
  WHERE operation_id = requirement.operation_id
    AND capability_code = 'institutional_academic_record' AND enabled;
  SELECT * INTO op FROM operations WHERE id = requirement.operation_id;
  IF student.id IS NULL OR requirement.id IS NULL OR cap.id IS NULL
    OR student.institution_id IS DISTINCT FROM op.operator_id
    OR p_decision NOT IN ('approved', 'denied', 'deferred')
  THEN
    RAISE EXCEPTION 'graduation decision is invalid' USING ERRCODE='check_violation';
  END IF;
  SELECT count(*) INTO required_count
  FROM graduation_requirement_lines
  WHERE graduation_requirement_id = requirement.id AND required;
  SELECT count(*) INTO fulfilled_count
  FROM graduation_requirement_lines line
  JOIN requirement_versions version ON version.id = line.requirement_version_id
  JOIN requirements source ON source.id = version.requirement_id
  WHERE line.graduation_requirement_id = requirement.id
    AND line.required
    AND EXISTS (
      SELECT 1 FROM academic_requirement_fulfillments fulfillment
      WHERE fulfillment.student_record_id = student.id
        AND fulfillment.requirement_set_id = requirement.id
        AND fulfillment.requirement_key = source.code
    );
  IF p_decision = 'approved' AND fulfilled_count < required_count THEN
    RAISE EXCEPTION 'graduation requirements are incomplete'
      USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM graduation_decisions WHERE id = p_decision_id;
  IF FOUND THEN
    IF existing.student_record_id IS DISTINCT FROM p_student
      OR existing.requirement_id IS DISTINCT FROM p_requirement
      OR existing.decision IS DISTINCT FROM p_decision
      OR existing.supersedes_id IS DISTINCT FROM p_prior
    THEN
      RAISE EXCEPTION 'graduation decision payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  IF p_prior IS NOT NULL THEN
    SELECT * INTO prior FROM graduation_decisions
    WHERE id = p_prior
      AND student_record_id = p_student
      AND requirement_id = p_requirement
    FOR UPDATE;
    IF prior.id IS NULL OR NOT prior.is_current THEN
      RAISE EXCEPTION 'graduation correction source is unavailable'
        USING ERRCODE='check_violation';
    END IF;
  END IF;
  INSERT INTO graduation_decisions(
    id, student_record_id, requirement_id, operation_id,
    operation_capability_id, capability_code, capability_enabled,
    actor_id, decision, decided_at, supersedes_id, is_current
  ) VALUES (
    p_decision_id, p_student, p_requirement, requirement.operation_id,
    cap.id, cap.capability_code, true, actor_id, p_decision,
    clock_timestamp(), p_prior, true
  );
  IF p_prior IS NOT NULL THEN
    UPDATE graduation_decisions SET is_current = false WHERE id = p_prior;
  END IF;
  RETURN p_decision_id;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.record_graduation_decision(
  uuid,text,uuid,uuid,uuid,text,uuid
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_graduation_decision(
  uuid,text,uuid,uuid,uuid,text,uuid
) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_academic_students(
  p_operation uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL::uuid
) RETURNS TABLE(
  student_record_id uuid,
  person_id uuid,
  institution_id uuid,
  student_number text,
  status text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT sr.id, sr.person_id, sr.institution_id, sr.student_number, sr.status
  FROM academic_student_records sr
  JOIN operations op ON op.operator_id = sr.institution_id AND op.id = p_operation
  WHERE (
    sr.person_id = becomuna_auth.actor()
    OR becomuna_auth.can_read_student_record(sr.id, p_operation)
    OR becomuna_auth.has_role_permission(
      p_operation, NULL, NULL, 'read_academic_record'
    )
  )
    AND (p_after IS NULL OR sr.id > p_after)
  ORDER BY sr.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_academic_students(uuid,integer,uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_academic_students(uuid,integer,uuid)
  TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_daily_attendance(
  p_operation uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL::uuid
) RETURNS TABLE(
  attendance_id uuid,
  enrollment_id uuid,
  learner_id uuid,
  attendance_date date,
  state text,
  recorded_by uuid,
  is_current boolean,
  supersedes_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT a.id, a.enrollment_id, e.person_id, a.attendance_date, a.state,
    a.recorded_by, a.is_current, a.supersedes_id
  FROM daily_attendance a
  JOIN enrollments e ON e.id = a.enrollment_id
  JOIN deployments d ON d.id = e.deployment_id
  WHERE d.operation_id = p_operation
    AND (
      e.person_id = becomuna_auth.actor()
      OR becomuna_auth.effective_grant(
        e.person_id, p_operation, d.id, NULL, 'read_attendance'
      )
      OR EXISTS (
        SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id = becomuna_auth.actor()
          AND ga.dependent_id = e.person_id
          AND ga.valid_from <= now()
          AND (ga.valid_to IS NULL OR ga.valid_to > now())
          AND ga.revoked_at IS NULL
          AND ga.scope @> '{"attendance":true}'::jsonb
      )
    )
    AND (p_after IS NULL OR a.id > p_after)
  ORDER BY a.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_daily_attendance(uuid,integer,uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_daily_attendance(uuid,integer,uuid)
  TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_academic_transcripts(
  p_operation uuid,
  p_limit integer DEFAULT 50,
  p_after uuid DEFAULT NULL::uuid
) RETURNS TABLE(
  issuance_id uuid,
  student_record_id uuid,
  learner_id uuid,
  snapshot jsonb,
  issued_at timestamptz,
  supersedes_id uuid
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT i.id, i.student_record_id, sr.person_id, i.snapshot,
    i.issued_at, i.supersedes_id
  FROM academic_record_issuances i
  JOIN academic_student_records sr ON sr.id = i.student_record_id
  WHERE i.operation_id = p_operation AND i.kind = 'transcript'
    AND (
      sr.person_id = becomuna_auth.actor()
      OR becomuna_auth.can_read_issuance(i.id)
      OR becomuna_auth.has_role_permission(
        p_operation, NULL, NULL, 'read_academic_record'
      )
    )
    AND (p_after IS NULL OR i.id > p_after)
  ORDER BY i.id
  LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_academic_transcripts(uuid,integer,uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_academic_transcripts(uuid,integer,uuid)
  TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.graduation_eligibility(
  p_student uuid,
  p_requirement uuid
) RETURNS TABLE(
  student_record_id uuid,
  requirement_id uuid,
  required_count bigint,
  fulfilled_count bigint,
  eligible boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH counts AS (
    SELECT
      count(*) FILTER (WHERE line.required) AS required_count,
      count(*) FILTER (
        WHERE line.required AND EXISTS (
          SELECT 1
          FROM requirement_versions version
          JOIN requirements source ON source.id = version.requirement_id
          JOIN academic_requirement_fulfillments fulfillment
            ON fulfillment.requirement_key = source.code
            AND fulfillment.student_record_id = p_student
            AND fulfillment.requirement_set_id = requirement.id
          WHERE version.id = line.requirement_version_id
        )
      ) AS fulfilled_count
    FROM graduation_requirements requirement
    JOIN graduation_requirement_lines line
      ON line.graduation_requirement_id = requirement.id
    WHERE requirement.id = p_requirement
  )
  SELECT sr.id, requirement.id, counts.required_count, counts.fulfilled_count,
    counts.fulfilled_count >= counts.required_count
  FROM academic_student_records sr
  JOIN graduation_requirements requirement ON requirement.id = p_requirement
  JOIN counts ON true
  WHERE sr.id = p_student
    AND (
      sr.person_id = becomuna_auth.actor()
      OR becomuna_auth.can_read_student_record(sr.id, requirement.operation_id)
      OR becomuna_auth.has_role_permission(
        requirement.operation_id, NULL, NULL, 'read_academic_record'
      )
    )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.graduation_eligibility(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.graduation_eligibility(uuid,uuid)
  TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.issue_transcript(
  p_session uuid,
  p_digest text,
  p_student uuid,
  p_operation uuid,
  p_issuance uuid,
  p_prior uuid DEFAULT NULL
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  sr academic_student_records%ROWTYPE;
  cap operation_capabilities%ROWTYPE;
  prev academic_record_issuances%ROWTYPE;
  snap jsonb;
BEGIN
  PERFORM becomuna_auth.require_operation_actor(
    p_session, p_digest, p_operation, NULL, NULL, 'issue_academic_record'
  );
  SELECT * INTO sr FROM academic_student_records WHERE id = p_student FOR UPDATE;
  SELECT * INTO cap FROM operation_capabilities
  WHERE operation_id = p_operation
    AND capability_code = 'institutional_academic_record' AND enabled;
  IF sr.id IS NULL OR cap.id IS NULL OR NOT EXISTS (
    SELECT 1 FROM operations
    WHERE id = p_operation AND operator_id = sr.institution_id
  ) THEN
    RAISE EXCEPTION 'transcript issuance not authorized'
      USING ERRCODE='insufficient_privilege';
  END IF;
  IF EXISTS (
    SELECT 1 FROM academic_record_issuances
    WHERE id = p_issuance AND student_record_id = sr.id
      AND operation_id = p_operation AND kind = 'transcript'
      AND supersedes_id IS NOT DISTINCT FROM p_prior
  ) THEN
    RETURN p_issuance;
  END IF;
  IF EXISTS (SELECT 1 FROM academic_record_issuances WHERE id = p_issuance) THEN
    RAISE EXCEPTION 'transcript payload conflict' USING ERRCODE='unique_violation';
  END IF;
  IF p_prior IS NOT NULL THEN
    SELECT * INTO prev FROM academic_record_issuances
    WHERE id = p_prior FOR UPDATE;
    IF prev.id IS NULL OR prev.student_record_id <> sr.id
      OR prev.operation_id <> p_operation OR prev.kind <> 'transcript'
      OR EXISTS (
        SELECT 1 FROM academic_record_issuances
        WHERE supersedes_id = prev.id
      )
    THEN
      RAISE EXCEPTION 'transcript correction source mismatch'
        USING ERRCODE='check_violation';
    END IF;
  END IF;
  PERFORM id FROM official_academic_grades
  WHERE student_record_id = sr.id AND operation_id = p_operation AND is_current
  ORDER BY id FOR UPDATE;
  SELECT jsonb_build_object(
    'student_number', sr.student_number,
    'grades', coalesce(jsonb_agg(
      jsonb_build_object(
        'grade_id', grade.id,
        'class_id', enrollment.class_id,
        'result', grade.result,
        'credits', (
          SELECT coalesce(sum(award.credits), 0)
          FROM credit_awards award
          JOIN official_academic_grades awarded_grade
            ON awarded_grade.id = award.grade_id
          WHERE awarded_grade.student_record_id = grade.student_record_id
            AND awarded_grade.class_enrollment_id = grade.class_enrollment_id
            AND awarded_grade.grade_checkpoint_id = grade.grade_checkpoint_id
        )
      ) ORDER BY grade.id
    ), '[]'::jsonb)
  ) INTO snap
  FROM official_academic_grades grade
  JOIN class_enrollments enrollment ON enrollment.id = grade.class_enrollment_id
  WHERE grade.student_record_id = sr.id
    AND grade.operation_id = p_operation
    AND grade.is_current;
  IF jsonb_array_length(snap->'grades') = 0 THEN
    RAISE EXCEPTION 'transcript has no adopted grades'
      USING ERRCODE='check_violation';
  END IF;
  INSERT INTO academic_record_issuances(
    id, student_record_id, issuer_id, operation_id,
    operation_capability_id, capability_code, capability_enabled,
    kind, snapshot, issued_at, supersedes_id
  ) VALUES (
    p_issuance, sr.id, sr.institution_id, p_operation,
    cap.id, cap.capability_code, true, 'transcript', snap,
    clock_timestamp(), p_prior
  );
  INSERT INTO academic_record_grade_pins(id, issuance_id, grade_id)
  SELECT gen_random_uuid(), p_issuance, id
  FROM official_academic_grades
  WHERE student_record_id = sr.id
    AND operation_id = p_operation AND is_current;
  RETURN p_issuance;
END;
$$;
REVOKE ALL ON FUNCTION becomuna_auth.issue_transcript(uuid,text,uuid,uuid,uuid,uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_transcript(uuid,text,uuid,uuid,uuid,uuid)
  TO becomuna_app;

-- Purpose-limited sensitive student records. These functions are the only
-- application mutation/read boundary for the underlying restricted tables.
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
      OR existing.valid_to IS DISTINCT FROM p_valid_to
    THEN
      RAISE EXCEPTION 'custody hold payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  INSERT INTO custody_holds(
    id, dependent_id, recorded_by, reason, valid_from, valid_to
  ) VALUES (p_hold, p_person, actor_id, p_reason, p_valid_from, p_valid_to);
  RETURN p_hold;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.record_custody_hold(
  uuid,text,uuid,uuid,uuid,text,timestamptz,timestamptz
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_custody_hold(
  uuid,text,uuid,uuid,uuid,text,timestamptz,timestamptz
) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.record_health_visit(
  p_session uuid,
  p_digest text,
  p_visit uuid,
  p_operation uuid,
  p_person uuid,
  p_occurred_at timestamptz,
  p_details jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; existing health_visits%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, p_operation, NULL, NULL, 'write_student_health'
  );
  IF p_occurred_at IS NULL OR p_details IS NULL OR p_details = '{}'::jsonb
    OR NOT EXISTS (
      SELECT 1 FROM enrollments e
      JOIN deployments d ON d.id = e.deployment_id
      WHERE e.person_id = p_person AND d.operation_id = p_operation
        AND e.state = 'active'
    )
  THEN
    RAISE EXCEPTION 'health visit is invalid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM health_visits WHERE id = p_visit;
  IF FOUND THEN
    IF existing.person_id IS DISTINCT FROM p_person
      OR existing.operation_id IS DISTINCT FROM p_operation
      OR existing.actor_id IS DISTINCT FROM actor_id
      OR existing.occurred_at IS DISTINCT FROM p_occurred_at
      OR existing.details IS DISTINCT FROM p_details
    THEN
      RAISE EXCEPTION 'health visit payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  INSERT INTO health_visits(
    id, person_id, operation_id, actor_id, occurred_at, details
  ) VALUES (p_visit, p_person, p_operation, actor_id, p_occurred_at, p_details);
  RETURN p_visit;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.record_health_visit(
  uuid,text,uuid,uuid,uuid,timestamptz,jsonb
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_health_visit(
  uuid,text,uuid,uuid,uuid,timestamptz,jsonb
) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.create_support_plan(
  p_session uuid,
  p_digest text,
  p_plan uuid,
  p_operation uuid,
  p_person uuid,
  p_goals jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid; existing support_plans%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, p_operation, NULL, NULL, 'write_student_support'
  );
  IF p_goals IS NULL OR p_goals = '{}'::jsonb
    OR NOT EXISTS (
      SELECT 1 FROM enrollments e
      JOIN deployments d ON d.id = e.deployment_id
      WHERE e.person_id = p_person AND d.operation_id = p_operation
        AND e.state = 'active'
    )
  THEN
    RAISE EXCEPTION 'support plan is invalid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM support_plans WHERE id = p_plan;
  IF FOUND THEN
    IF existing.person_id IS DISTINCT FROM p_person
      OR existing.operation_id IS DISTINCT FROM p_operation
      OR existing.owner_id IS DISTINCT FROM actor_id
      OR existing.goals IS DISTINCT FROM p_goals
    THEN
      RAISE EXCEPTION 'support plan payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  INSERT INTO support_plans(id, person_id, operation_id, owner_id, state, goals)
  VALUES (p_plan, p_person, p_operation, actor_id, 'active', p_goals);
  RETURN p_plan;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.create_support_plan(
  uuid,text,uuid,uuid,uuid,jsonb
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.create_support_plan(
  uuid,text,uuid,uuid,uuid,jsonb
) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.open_safeguarding_case(
  p_session uuid,
  p_digest text,
  p_case uuid,
  p_access uuid,
  p_operation uuid,
  p_person uuid,
  p_details jsonb
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  existing safeguarding_cases%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, p_operation, NULL, NULL, 'write_safeguarding'
  );
  IF p_details IS NULL OR p_details = '{}'::jsonb
    OR NOT EXISTS (
      SELECT 1 FROM enrollments e
      JOIN deployments d ON d.id = e.deployment_id
      WHERE e.person_id = p_person
        AND d.operation_id = p_operation
        AND e.state = 'active'
    )
  THEN
    RAISE EXCEPTION 'safeguarding case is invalid' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO existing FROM safeguarding_cases WHERE id = p_case;
  IF FOUND THEN
    IF existing.operation_id IS DISTINCT FROM p_operation
      OR existing.subject_id IS DISTINCT FROM p_person
      OR existing.case_owner_id IS DISTINCT FROM actor_id
      OR existing.details IS DISTINCT FROM p_details
      OR NOT EXISTS (
        SELECT 1 FROM safeguarding_case_access
        WHERE id = p_access AND case_id = p_case AND person_id = actor_id
          AND purpose = 'case_owner'
      )
    THEN
      RAISE EXCEPTION 'safeguarding case payload conflict'
        USING ERRCODE='unique_violation';
    END IF;
    RETURN existing.id;
  END IF;
  INSERT INTO safeguarding_cases(
    id, operation_id, subject_id, case_owner_id, state, details
  ) VALUES (p_case, p_operation, p_person, actor_id, 'open', p_details);
  INSERT INTO safeguarding_case_access(
    id, case_id, person_id, granted_by, purpose, valid_from, valid_to
  ) VALUES (p_access, p_case, actor_id, actor_id, 'case_owner', now(), NULL);
  RETURN p_case;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.open_safeguarding_case(
  uuid,text,uuid,uuid,uuid,uuid,jsonb
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.open_safeguarding_case(
  uuid,text,uuid,uuid,uuid,uuid,jsonb
) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.record_pickup_decision(
  p_session uuid,
  p_digest text,
  p_pickup uuid,
  p_presence uuid,
  p_collector uuid
) RETURNS TABLE(pickup_id uuid, decision text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid;
  presence physical_presence%ROWTYPE;
  enrollment enrollments%ROWTYPE;
  deployment deployments%ROWTYPE;
  existing pickup_events%ROWTYPE;
  auth_id uuid;
  result text;
BEGIN
  SELECT * INTO presence FROM physical_presence WHERE id = p_presence FOR UPDATE;
  SELECT * INTO enrollment FROM enrollments WHERE id = presence.enrollment_id;
  SELECT * INTO deployment FROM deployments WHERE id = enrollment.deployment_id;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, deployment.operation_id, deployment.id,
    NULL, 'write_presence'
  );
  SELECT * INTO existing FROM pickup_events WHERE id = p_pickup;
  IF FOUND THEN
    IF existing.presence_id IS DISTINCT FROM p_presence
      OR existing.collector_id IS DISTINCT FROM p_collector
    THEN
      RAISE EXCEPTION 'pickup payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT existing.id, existing.decision;
    RETURN;
  END IF;
  IF presence.id IS NULL OR presence.departed_at IS NOT NULL THEN
    RAISE EXCEPTION 'pickup presence is unavailable'
      USING ERRCODE='check_violation';
  END IF;
  IF EXISTS (
    SELECT 1 FROM custody_holds hold
    WHERE hold.dependent_id = presence.person_id
      AND hold.valid_from <= now()
      AND (hold.valid_to IS NULL OR hold.valid_to > now())
  ) THEN
    result := 'denied';
  ELSE
    SELECT pa.id INTO auth_id
    FROM pickup_authorizations pa
    JOIN guardian_authorities ga ON ga.id = pa.guardian_authority_id
    WHERE pa.dependent_id = presence.person_id
      AND pa.collector_id = p_collector
      AND pa.valid_from <= now()
      AND (pa.valid_to IS NULL OR pa.valid_to > now())
      AND pa.revoked_at IS NULL
      AND ga.revoked_at IS NULL
      AND ga.valid_from <= now()
      AND (ga.valid_to IS NULL OR ga.valid_to > now())
    ORDER BY pa.id LIMIT 1;
    result := CASE WHEN auth_id IS NULL THEN 'denied' ELSE 'released' END;
  END IF;
  INSERT INTO pickup_events(
    id, presence_id, dependent_person_id, collector_id,
    authorization_id, actor_id, decision, occurred_at
  ) VALUES (
    p_pickup, p_presence, presence.person_id, p_collector,
    CASE WHEN result = 'released' THEN auth_id END,
    actor_id, result, clock_timestamp()
  );
  RETURN QUERY SELECT p_pickup, result;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.record_pickup_decision(
  uuid,text,uuid,uuid,uuid
) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_pickup_decision(
  uuid,text,uuid,uuid,uuid
) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.my_restricted_student_records(
  p_operation uuid,
  p_person uuid
) RETURNS TABLE(record_type text, record_id uuid, state text, details jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT 'health_visit', visit.id, 'recorded', visit.details
  FROM health_visits visit
  WHERE visit.operation_id = p_operation AND visit.person_id = p_person
    AND (
      visit.person_id = becomuna_auth.actor()
      OR becomuna_auth.effective_grant(
        visit.person_id, visit.operation_id, NULL, NULL, 'read_student_health'
      )
      OR EXISTS (
        SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id = becomuna_auth.actor()
          AND ga.dependent_id = visit.person_id
          AND ga.scope @> '{"health":true}'::jsonb
          AND ga.valid_from <= now()
          AND (ga.valid_to IS NULL OR ga.valid_to > now())
          AND ga.revoked_at IS NULL
      )
    )
  UNION ALL
  SELECT 'support_plan', plan.id, plan.state, plan.goals
  FROM support_plans plan
  WHERE plan.operation_id = p_operation AND plan.person_id = p_person
    AND (
      plan.person_id = becomuna_auth.actor()
      OR plan.owner_id = becomuna_auth.actor()
      OR becomuna_auth.effective_grant(
        plan.person_id, plan.operation_id, NULL, NULL, 'read_student_support'
      )
      OR EXISTS (
        SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id = becomuna_auth.actor()
          AND ga.dependent_id = plan.person_id
          AND ga.scope @> '{"support":true}'::jsonb
          AND ga.valid_from <= now()
          AND (ga.valid_to IS NULL OR ga.valid_to > now())
          AND ga.revoked_at IS NULL
      )
    )
  UNION ALL
  SELECT 'safeguarding_case', c.id, c.state, c.details
  FROM safeguarding_cases c
  WHERE c.operation_id = p_operation AND c.subject_id = p_person
    AND (
      c.case_owner_id = becomuna_auth.actor()
      OR EXISTS (
        SELECT 1 FROM safeguarding_case_access access
        WHERE access.case_id = c.id
          AND access.person_id = becomuna_auth.actor()
          AND access.valid_from <= now()
          AND (access.valid_to IS NULL OR access.valid_to > now())
          AND access.revoked_at IS NULL
      )
    )
  UNION ALL
  SELECT 'custody_hold', hold.id, 'active',
    jsonb_build_object('validFrom', hold.valid_from, 'validTo', hold.valid_to)
  FROM custody_holds hold
  WHERE hold.dependent_id = p_person
    AND hold.valid_from <= now()
    AND (hold.valid_to IS NULL OR hold.valid_to > now())
    AND (
      hold.dependent_id = becomuna_auth.actor()
      OR EXISTS (
        SELECT 1 FROM guardian_authorities ga
        WHERE ga.guardian_id = becomuna_auth.actor()
          AND ga.dependent_id = hold.dependent_id
          AND ga.scope @> '{"custody":true}'::jsonb
          AND ga.valid_from <= now()
          AND (ga.valid_to IS NULL OR ga.valid_to > now())
          AND ga.revoked_at IS NULL
      )
      OR EXISTS (
        SELECT 1 FROM enrollments e
        JOIN deployments d ON d.id = e.deployment_id
        WHERE e.person_id = hold.dependent_id AND d.operation_id = p_operation
          AND becomuna_auth.effective_grant(
            e.person_id, p_operation, d.id, NULL, 'read_custody_status'
          )
      )
    )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_restricted_student_records(uuid,uuid)
  FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_restricted_student_records(uuid,uuid)
  TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.actor_workspace_items(
  p_operation uuid DEFAULT NULL::uuid
) RETURNS TABLE(
  section text,
  item_id uuid,
  title text,
  state text,
  effective_at timestamptz,
  details jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT 'teaching_classes', c.id, c.title, c.state, c.starts_at,
    jsonb_build_object('classId', c.id, 'deliveryMode', c.delivery_mode)
  FROM class_staff_assignments assignment
  JOIN classes c ON c.id = assignment.class_id
  JOIN deployments d ON d.id = c.deployment_id
  WHERE assignment.person_id = becomuna_auth.actor()
    AND assignment.valid_from <= now()
    AND (assignment.valid_to IS NULL OR assignment.valid_to > now())
    AND (p_operation IS NULL OR d.operation_id = p_operation)

  UNION ALL

  SELECT 'learning_classes', ce.id, c.title, ce.state, c.starts_at,
    jsonb_build_object(
      'classId', c.id, 'creditMode', ce.credit_mode,
      'deploymentId', ce.deployment_id
    )
  FROM class_enrollments ce
  JOIN classes c ON c.id = ce.class_id
  WHERE ce.person_id = becomuna_auth.actor()
    AND ce.state IN ('pending', 'active')
    AND (p_operation IS NULL OR ce.operation_id = p_operation)

  UNION ALL

  SELECT 'conferences', b.id, series.title, b.state, event.starts_at,
    jsonb_build_object(
      'seriesId', series.id, 'learnerId', b.learner_id,
      'slotId', b.slot_id
    )
  FROM conference_bookings b
  JOIN conference_slots slot ON slot.id = b.slot_id
  JOIN conference_series series ON series.id = slot.series_id
  JOIN calendar_events event ON event.id = slot.event_id
  WHERE (
      b.booker_id = becomuna_auth.actor()
      OR b.learner_id = becomuna_auth.actor()
      OR series.organizer_id = becomuna_auth.actor()
    )
    AND (p_operation IS NULL OR series.operation_id = p_operation)

  UNION ALL

  SELECT 'dependents', ga.id,
    coalesce(person.given_name || ' ' || person.family_name, person.given_name),
    'authorized', ga.valid_from,
    jsonb_build_object('personId', ga.dependent_id, 'scope', ga.scope)
  FROM guardian_authorities ga
  JOIN persons person ON person.id = ga.dependent_id
  WHERE ga.guardian_id = becomuna_auth.actor()
    AND ga.valid_from <= now()
    AND (ga.valid_to IS NULL OR ga.valid_to > now())
    AND ga.revoked_at IS NULL

  UNION ALL

  SELECT 'admissions', a.id, 'Admission ' || a.id::text, a.state, a.submitted_at,
    jsonb_build_object('personId', a.person_id, 'deploymentId', a.deployment_id)
  FROM applications a
  JOIN deployments d ON d.id = a.deployment_id
  WHERE (p_operation IS NULL OR d.operation_id = p_operation)
    AND (
      a.person_id = becomuna_auth.actor()
      OR becomuna_auth.effective_grant(
        a.person_id, d.operation_id, d.id, NULL, 'read_enrollment'
      )
    )

  UNION ALL

  SELECT 'academic_records', sr.id, sr.student_number, sr.status, sr.created_at,
    jsonb_build_object('personId', sr.person_id, 'institutionId', sr.institution_id)
  FROM academic_student_records sr
  JOIN operations op ON op.operator_id = sr.institution_id
  WHERE (p_operation IS NULL OR op.id = p_operation)
    AND (
      sr.person_id = becomuna_auth.actor()
      OR becomuna_auth.can_read_student_record(sr.id, op.id)
    )

  UNION ALL

  SELECT 'facilitation', ss.id,
    coalesce(event.title, 'Supervision'), 'assigned',
    event.starts_at,
    jsonb_build_object(
      'blockId', block.id, 'operationId', block.operation_id,
      'role', ss.role
    )
  FROM supervision_staff ss
  JOIN supervision_blocks block ON block.id = ss.block_id
  LEFT JOIN calendar_events event ON event.id = block.event_id
  WHERE ss.person_id = becomuna_auth.actor()
    AND ss.released_at IS NULL
    AND (p_operation IS NULL OR block.operation_id = p_operation)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.actor_workspace_items(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.actor_workspace_items(uuid) TO becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.actor_dashboard_highlights()
RETURNS TABLE(
  highlight_id uuid,
  title text,
  link text,
  media_ref text,
  sort_position integer,
  effective_from timestamptz,
  effective_to timestamptz
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT n.id,
    coalesce(n.payload->>'title', 'Announcement'),
    n.payload->>'link',
    n.payload->>'mediaRef',
    greatest(0, coalesce((n.payload->>'position')::integer, 1000000)),
    CASE WHEN n.payload ? 'effectiveFrom'
      THEN (n.payload->>'effectiveFrom')::timestamptz END,
    CASE WHEN n.payload ? 'effectiveTo'
      THEN (n.payload->>'effectiveTo')::timestamptz END
  FROM notifications n
  WHERE n.person_id = becomuna_auth.actor()
    AND n.kind = 'announcement'
    AND n.state <> 'archived'
    AND (
      n.payload->>'effectiveFrom' IS NULL
      OR (n.payload->>'effectiveFrom')::timestamptz <= now()
    )
    AND (
      n.payload->>'effectiveTo' IS NULL
      OR (n.payload->>'effectiveTo')::timestamptz > now()
    )
  ORDER BY
    greatest(0, coalesce((n.payload->>'position')::integer, 1000000)),
    n.created_at, n.id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.actor_dashboard_highlights() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.actor_dashboard_highlights()
  TO becomuna_app;
