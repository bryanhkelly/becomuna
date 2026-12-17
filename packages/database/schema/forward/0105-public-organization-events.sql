-- WS-CALENDAR slice 5: public reads of organization events for a published
-- website. Only published, public, scheduled or cancelled events of an
-- operation the website represents are disclosed, with no organizer, room,
-- reservation or attendee detail. Drafts and member or invited events never
-- leave the organization.

CREATE FUNCTION becomuna_auth.public_website_event_rows(p_hostname text)
RETURNS TABLE(event_id uuid,title text,description text,purpose text,
  event_state text,starts_at timestamptz,ends_at timestamptz,timezone text,site_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT i.id,i.title,i.description,i.purpose,e.state,e.starts_at,e.ends_at,c.timezone,s.name
 FROM website_domains wd
 JOIN websites w ON w.id=wd.website_id AND w.status='active'
 JOIN organizations org ON org.id=w.owner_id AND org.status='active'
 JOIN operations op ON op.operator_id=w.owner_id AND op.status='active'
 JOIN calendars c ON c.operation_id=op.id AND c.owner_person_id IS NULL
 JOIN calendar_events e ON e.calendar_id=c.id AND e.kind='community_event'
 JOIN interest_events i ON i.event_id=e.id
 LEFT JOIN sites s ON s.id=i.site_id
 WHERE wd.hostname=lower(p_hostname) AND wd.state='active'
   AND i.publication_state='published' AND i.visibility='public'
   AND e.state IN ('scheduled','cancelled')
   AND EXISTS(SELECT 1 FROM website_bindings b JOIN entity_refs er ON er.id=b.entity_id
     WHERE b.website_id=w.id AND (er.operation_id=op.id
       OR (er.operation_id IS NULL AND er.site_id IS NOT NULL AND EXISTS(
         SELECT 1 FROM operation_sites os WHERE os.site_id=er.site_id AND os.operation_id=op.id
           AND os.valid_from<=now() AND (os.valid_to IS NULL OR os.valid_to>now())))))
   AND EXISTS(SELECT 1 FROM website_publications p JOIN website_revisions r ON r.id=p.website_revision_id
     WHERE p.website_id=w.id AND p.withdrawn_at IS NULL AND r.state='published')
$$;
REVOKE ALL ON FUNCTION becomuna_auth.public_website_event_rows(text) FROM PUBLIC;

-- Upcoming scheduled events, soonest first.
CREATE FUNCTION becomuna_auth.public_website_events(p_hostname text,p_limit integer)
RETURNS TABLE(event_id uuid,title text,description text,purpose text,
  event_state text,starts_at timestamptz,ends_at timestamptz,timezone text,site_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT r.* FROM becomuna_auth.public_website_event_rows(p_hostname) r
 WHERE r.event_state='scheduled' AND r.ends_at>now()
 ORDER BY r.starts_at,r.event_id
 LIMIT least(greatest(coalesce(p_limit,24),1),48)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.public_website_events(text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.public_website_events(text,integer) TO becomuna_app;

-- One event, including a cancelled one, so shared links say what happened.
CREATE FUNCTION becomuna_auth.public_website_event(p_hostname text,p_event uuid)
RETURNS TABLE(event_id uuid,title text,description text,purpose text,
  event_state text,starts_at timestamptz,ends_at timestamptz,timezone text,site_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT r.* FROM becomuna_auth.public_website_event_rows(p_hostname) r
 WHERE r.event_id=p_event
$$;
REVOKE ALL ON FUNCTION becomuna_auth.public_website_event(text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.public_website_event(text,uuid) TO becomuna_app;
