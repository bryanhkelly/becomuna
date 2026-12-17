-- Public website time zone (WS-COMMERCE). Offering dates on a published
-- website are shown in its owner organization's configured time zone
-- (organizations.settings_timezone, 0094), or UTC when unset. Only the
-- time zone name is disclosed, and only for an active website on an active
-- domain, the same audience that can already read the public offerings.
CREATE FUNCTION becomuna_auth.public_website_time_zone(p_hostname text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT coalesce(org.settings_timezone,'UTC')
 FROM website_domains wd
 JOIN websites w ON w.id=wd.website_id AND w.status='active'
 JOIN organizations org ON org.id=w.owner_id AND org.status='active'
 WHERE wd.hostname=lower(p_hostname) AND wd.state='active'
 LIMIT 1
$$;
REVOKE ALL ON FUNCTION becomuna_auth.public_website_time_zone(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.public_website_time_zone(text) TO becomuna_app;
