-- One occurrence per canonical calendar event, authorized by personal records.
CREATE FUNCTION becomuna_auth.my_calendar_range(
  p_start timestamptz, p_end timestamptz,
  p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid
) RETURNS TABLE(
  event_id uuid, title text, source_kind text, event_state text,
  organization_id uuid, organization_name text, operation_id uuid,
  starts_at timestamptz, ends_at timestamptz, timezone text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp
AS $$
  SELECT e.id, e.title,
         CASE WHEN e.kind='community_event' THEN 'event' ELSE 'learning' END,
         e.state, o.id, o.name, op.id, e.starts_at, e.ends_at, c.timezone
  FROM public.calendar_events e
  JOIN public.calendars c ON c.id=e.calendar_id
  JOIN public.operations op ON op.id=c.operation_id
  JOIN public.organizations o ON o.id=op.operator_id
  WHERE p_end>p_start AND p_end-p_start<=interval '93 days'
    AND e.starts_at<p_end AND e.ends_at>p_start
    AND (p_after IS NULL OR e.id>p_after)
    AND (
      (e.kind<>'community_event' AND EXISTS (
        SELECT 1 FROM public.class_sessions s
        JOIN public.class_enrollments ce ON ce.class_id=s.class_id
        WHERE s.event_id=e.id AND ce.person_id=becomuna_auth.actor()
          AND ce.operation_id=op.id
          AND ce.starts_at<=e.starts_at
          AND (ce.ends_at IS NULL OR e.starts_at<ce.ends_at)
          AND (
            (ce.state IN ('active','pending') AND ce.starts_at<=now()
              AND (ce.ends_at IS NULL OR ce.ends_at>now()))
            OR (ce.state IN ('completed','withdrawn','transferred')
              AND ce.ends_at IS NOT NULL AND e.ends_at<=now())
          )
      )) OR
      (e.kind='community_event' AND EXISTS (
        SELECT 1 FROM public.interest_events i
        JOIN public.interest_event_registrations r ON r.event_id=i.id
        JOIN public.prospects p ON p.id=r.prospect_id
        WHERE i.event_id=e.id AND p.person_id=becomuna_auth.actor()
          AND p.owner_id=o.id AND r.state IN ('registered','attended','no_show')
      ))
    )
  ORDER BY e.id
  LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

REVOKE ALL ON FUNCTION becomuna_auth.my_calendar_range(timestamptz,timestamptz,integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_calendar_range(timestamptz,timestamptz,integer,uuid) TO becomuna_app;
