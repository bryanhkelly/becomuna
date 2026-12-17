-- WS-CALENDAR: lookups the event editor and appointment screen need.
-- Rooms are listed under the same authority and site rules as the event
-- commands, with availability for a proposed interval. Invitee search finds
-- only people the existing appointment rule would accept, by name, and
-- discloses nothing beyond a display name.

CREATE FUNCTION becomuna_auth.organization_event_rooms(
  p_operation uuid,p_starts timestamptz,p_ends timestamptz,p_event uuid DEFAULT NULL::uuid
) RETURNS TABLE(space_id uuid,space_name text,space_kind text,capacity integer,
  site_id uuid,site_name text,available boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  IF becomuna_auth.organization_event_authorized(p_operation) IS NOT TRUE
    OR p_starts IS NULL OR p_ends IS NULL OR p_ends<=p_starts
    OR p_ends-p_starts>interval '366 days' THEN
    RETURN;
  END IF;
  RETURN QUERY
  SELECT sp.id,sp.name,sp.kind,sp.capacity,st.id,st.name,
    NOT EXISTS(SELECT 1 FROM public.resource_reservations r
      WHERE r.space_id=sp.id AND r.state IN ('held','confirmed')
        AND (p_event IS NULL OR r.event_id IS DISTINCT FROM
          (SELECT i.event_id FROM public.interest_events i WHERE i.id=p_event))
        AND r.starts_at<p_ends AND r.ends_at>p_starts)
  FROM public.spaces sp
  JOIN public.sites st ON st.id=sp.site_id
  WHERE sp.status='active'
    AND EXISTS(SELECT 1 FROM public.operation_sites os
      WHERE os.operation_id=p_operation AND os.site_id=sp.site_id
        AND os.valid_from<=p_starts AND (os.valid_to IS NULL OR os.valid_to>=p_ends))
  ORDER BY st.name,sp.name,sp.id
  LIMIT 200;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.organization_event_rooms(uuid,timestamptz,timestamptz,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_event_rooms(uuid,timestamptz,timestamptz,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.personal_calendar_invitee_search(
  p_operation uuid,p_query text,p_limit integer DEFAULT 10
) RETURNS TABLE(person_id uuid,display_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE
  actor_id uuid:=becomuna_auth.actor();
  pattern text;
BEGIN
  PERFORM becomuna_auth.require_workspace_operation(p_operation);
  IF actor_id IS NULL
    OR becomuna_auth.personal_calendar_operation_person(p_operation,actor_id) IS NOT TRUE
    OR p_query IS NULL OR length(btrim(p_query))<2 OR length(p_query)>100 THEN
    RETURN;
  END IF;
  pattern:='%'||replace(replace(replace(btrim(p_query),'\','\\'),'%','\%'),'_','\_')||'%';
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
REVOKE ALL ON FUNCTION becomuna_auth.personal_calendar_invitee_search(uuid,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.personal_calendar_invitee_search(uuid,text,integer) TO becomuna_app;
