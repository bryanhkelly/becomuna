-- The bell names the learner (0251).
-- Notices about a report card, a credential, an answered support referral, a
-- decided request to lift a custody hold and a guardian's class session said
-- only that something changed. This read says whom and what each is about.
--
-- It answers only for the reader's own notifications, and only while they may
-- still read the record itself, by the rule that record already uses. Nothing
-- is stored: a report card or credential notice holds no id, so its record is
-- found by the id the notice was derived from, which also names notices sent
-- before this. Email and push do not use this and keep their fixed titles.
CREATE FUNCTION becomuna_auth.my_notification_learners(p_notifications uuid[])
RETURNS TABLE(notification_id uuid, learner_name text, title text, class_title text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  WITH mine AS (
    SELECT n.id, n.person_id, n.kind, n.payload
    FROM public.notifications n
    WHERE n.id = ANY(p_notifications[1:100]) AND n.person_id = becomuna_auth.actor()
  ), learner AS (
    SELECT becomuna_auth.actor() AS id, NULL::text AS name
    UNION
    SELECT p.id, p.given_name FROM public.guardian_authorities ga
    JOIN public.persons p ON p.id = ga.dependent_id
    WHERE ga.guardian_id = becomuna_auth.actor() AND ga.revoked_at IS NULL AND ga.valid_from <= now()
      AND (ga.valid_to IS NULL OR ga.valid_to > now())
  )
  SELECT n.id, learner.name, NULL::text, c.title
  FROM mine n
  CROSS JOIN learner
  JOIN public.academic_student_records sr ON sr.person_id = learner.id
  JOIN public.official_academic_grades g ON g.student_record_id = sr.id
    AND n.id = md5('achievement-notification:report_card:' || (n.payload->>'event') || ':'
      || g.id::text || ':' || n.person_id::text)::uuid
  JOIN public.class_enrollments ce ON ce.id = g.class_enrollment_id
  JOIN public.classes c ON c.id = ce.class_id
  WHERE n.kind = 'academic' AND n.payload->>'source' = 'report_card'
    AND (becomuna_auth.can_read_student_record(sr.id, g.operation_id)
      OR becomuna_auth.can_guardian_read_achievement(sr.person_id, g.operation_id, 'academic_records'))
  UNION ALL
  SELECT n.id, learner.name, nullif(i.snapshot->>'title', ''), NULL
  FROM mine n
  CROSS JOIN learner
  JOIN public.credential_issuances i ON i.person_id = learner.id
    AND n.id = md5('achievement-notification:learning_credential:' || (n.payload->>'event') || ':'
      || i.id::text || ':' || n.person_id::text)::uuid
  JOIN public.credential_versions v ON v.id = i.credential_version_id
  LEFT JOIN public.classes c ON c.id = v.award_class_id
  JOIN public.deployments d ON d.id = coalesce(v.award_deployment_id, c.deployment_id)
  WHERE n.kind = 'academic' AND n.payload->>'source' = 'learning_credential'
    AND (i.person_id = n.person_id
      OR becomuna_auth.can_guardian_read_achievement(i.person_id, d.operation_id, 'credentials'))
  UNION ALL
  -- Whoever made the referral, while they still work with student support or
  -- still teach the student.
  SELECT n.id, concat_ws(' ', p.given_name, p.family_name), NULL, NULL
  FROM mine n
  JOIN public.support_referrals r ON r.id::text = n.payload->>'itemId' AND r.referred_by = n.person_id
  JOIN public.persons p ON p.id = r.person_id
  WHERE n.kind = 'workflow' AND n.payload->>'event' = 'support.referral.answered'
    AND (EXISTS (SELECT 1 FROM public.entity_refs ref WHERE ref.kind = 'operation'
        AND ref.operation_id = r.operation_id AND becomuna_auth.actor_covers(ref.id, 'write_student_support'))
      OR EXISTS (SELECT 1 FROM public.class_staff_assignments a
        JOIN public.class_enrollments e ON e.class_id = a.class_id AND e.person_id = r.person_id
          AND e.operation_id = r.operation_id AND e.state = 'active' AND e.starts_at <= now()
          AND (e.ends_at IS NULL OR e.ends_at > now())
        WHERE a.person_id = n.person_id
          AND a.role IN ('teacher', 'instructor', 'tutor', 'assistant', 'facilitator')
          AND a.valid_from <= now() AND (a.valid_to IS NULL OR a.valid_to > now())))
  UNION ALL
  -- Whoever asked to lift the hold, while they may still open custody holds.
  SELECT n.id, concat_ws(' ', p.given_name, p.family_name), NULL, NULL
  FROM mine n
  JOIN public.custody_hold_releases r ON r.id::text = n.payload->>'itemId' AND r.requested_by = n.person_id
  JOIN public.custody_holds ch ON ch.id = r.hold_id
  JOIN public.persons p ON p.id = ch.dependent_id
  JOIN public.operations o ON o.id = r.operation_id AND o.status = 'active'
  WHERE n.kind = 'workflow' AND n.payload->>'event' = 'custody.release.decided'
    AND (EXISTS (SELECT 1 FROM public.entity_refs ref WHERE ref.kind = 'operation'
        AND ref.operation_id = o.id AND becomuna_auth.actor_covers(ref.id, 'write_safeguarding'))
      OR becomuna_auth.has_role_permission(o.id, NULL, NULL, 'write_safeguarding')
      OR becomuna_auth.actor_has_organization_permission(o.operator_id, 'write_safeguarding'))
    AND NOT becomuna_auth.safeguarding_left_out(n.person_id, ch.dependent_id, NULL)
  UNION ALL
  -- Every child of this guardian in the class, by the rule that chose whom to
  -- tell (calendar_notice_recipients).
  SELECT n.id, string_agg(DISTINCT p.given_name, ' and '), NULL, c.title
  FROM mine n
  JOIN public.class_sessions s ON s.event_id::text = n.payload->>'eventId'
  JOIN public.classes c ON c.id = s.class_id
  JOIN public.calendar_events e ON e.id = s.event_id
  JOIN public.calendars cal ON cal.id = e.calendar_id
  JOIN public.class_enrollments ce ON ce.class_id = s.class_id AND ce.state = 'active'
    AND ce.starts_at <= e.starts_at AND (ce.ends_at IS NULL OR ce.ends_at > e.starts_at)
  JOIN learner ON learner.id = ce.person_id AND learner.name IS NOT NULL
  JOIN public.persons p ON p.id = ce.person_id
  WHERE n.payload->>'context' = 'class_session' AND (n.payload->>'family')::boolean
    AND ((n.kind = 'workflow' AND n.payload->>'event' = 'calendar.event.changed')
      OR (n.kind = 'reminder' AND n.payload->>'source' = 'calendar_reminder'))
    AND n.person_id IN (
      SELECT becomuna_auth.notification_guardians(ce.person_id, ce.operation_id, 'attendance')
      UNION
      SELECT becomuna_auth.notification_guardians(ce.person_id, ce.operation_id, 'enrollment'))
    AND NOT becomuna_auth.calendar_person_is_adult(ce.person_id, ce.operation_id, e.starts_at, cal.timezone)
  GROUP BY n.id, c.title
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_notification_learners(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_notification_learners(uuid[]) TO becomuna_app;
