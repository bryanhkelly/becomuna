-- Actor-owned registration history; no institutional or prospect-contact disclosure.
CREATE FUNCTION becomuna_auth.my_event_participation(
  p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid
) RETURNS TABLE(
  registration_id uuid, event_id uuid, calendar_event_id uuid, title text,
  registration_state text, event_state text, organization_id uuid,
  organization_name text, operation_id uuid, starts_at timestamptz,
  ends_at timestamptz, timezone text
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp
AS $$
  SELECT r.id, i.id, e.id, e.title, r.state, e.state, o.id, o.name,
         op.id, e.starts_at, e.ends_at, c.timezone
  FROM public.interest_event_registrations r
  JOIN public.prospects p ON p.id=r.prospect_id
  JOIN public.interest_events i ON i.id=r.event_id
  JOIN public.calendar_events e ON e.id=i.event_id
  JOIN public.calendars c ON c.id=e.calendar_id
  JOIN public.operations op ON op.id=c.operation_id
  JOIN public.organizations o ON o.id=op.operator_id
  WHERE p.person_id=becomuna_auth.actor()
    AND p.owner_id=o.id
    AND e.kind='community_event'
    AND (p_after IS NULL OR r.id>p_after)
  ORDER BY r.id
  LIMIT greatest(1,least(coalesce(p_limit,50),100))
$$;

REVOKE ALL ON FUNCTION becomuna_auth.my_event_participation(integer,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_event_participation(integer,uuid) TO becomuna_app;
