-- A person's home church or community, and participation counted by location.

-- Chosen by the person, or by a guardian for a child. Nobody confirms it. It
-- gives the site nothing but a number in its report. Ended rows are kept so a
-- change never alters an earlier report.
CREATE TABLE public.person_home_sites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  site_id uuid NOT NULL REFERENCES public.sites(id),
  chosen_by uuid NOT NULL REFERENCES public.persons(id),
  starts_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  ended_at timestamptz,
  CONSTRAINT person_home_sites_validity CHECK (ended_at IS NULL OR ended_at >= starts_at)
);
CREATE UNIQUE INDEX person_home_sites_current ON public.person_home_sites(person_id) WHERE ended_at IS NULL;
CREATE INDEX person_home_sites_site ON public.person_home_sites(site_id);
ALTER TABLE public.person_home_sites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.person_home_sites FROM PUBLIC, becomuna_app;

-- The signed-in person and the children they enroll, with each one's choice.
CREATE FUNCTION becomuna_auth.list_my_home_sites()
RETURNS TABLE(person_id uuid, given_name text, family_name text, is_self boolean,
  site_id uuid, site_name text, organization_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE viewer uuid := becomuna_auth.actor();
BEGIN
  IF viewer IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT p.id, p.given_name, p.family_name, p.id = viewer, s.id, s.name, o.name
    FROM (SELECT viewer AS id
          UNION SELECT g.dependent_id FROM guardian_authorities g
           WHERE g.guardian_id = viewer AND becomuna_auth.school_ops_guardian(g.dependent_id)) people
    JOIN persons p ON p.id = people.id
    LEFT JOIN person_home_sites h ON h.person_id = p.id AND h.ended_at IS NULL
    LEFT JOIN sites s ON s.id = h.site_id
    LEFT JOIN organizations o ON o.id = s.owner_id
   ORDER BY p.id <> viewer, p.given_name, p.id;
END $$;

-- Finds a site to choose by its name or its organization's. Three letters at
-- least, so the list cannot be read through from the start.
CREATE FUNCTION becomuna_auth.search_home_sites(p_query text)
RETURNS TABLE(site_id uuid, site_name text, organization_name text, locality text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE q text := lower(btrim(coalesce(p_query, '')));
BEGIN
  IF becomuna_auth.actor() IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE='insufficient_privilege';
  END IF;
  IF length(q) < 3 THEN RETURN; END IF;
  RETURN QUERY
  SELECT s.id, s.name, o.name,
         nullif(concat_ws(', ', nullif(btrim(s.address->>'city'), ''), nullif(btrim(s.address->>'region'), '')), '')
    FROM sites s JOIN organizations o ON o.id = s.owner_id
   WHERE s.status = 'active'
     AND (strpos(lower(s.name), q) > 0 OR strpos(lower(o.name), q) > 0)
   ORDER BY strpos(lower(s.name), q) <> 1, s.name, o.name, s.id
   LIMIT 20;
END $$;

-- Sets, changes or, with no site, clears it. Repeating a choice changes nothing.
CREATE FUNCTION becomuna_auth.set_home_site(p_session uuid, p_digest text, p_person uuid, p_site uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  held uuid; at timestamptz;
BEGIN
  IF p_person IS NULL OR NOT (p_person = actor_id OR becomuna_auth.school_ops_guardian(p_person)) THEN
    RAISE EXCEPTION 'home site not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM 1 FROM persons WHERE id = p_person FOR UPDATE;
  SELECT site_id INTO held FROM person_home_sites WHERE person_id = p_person AND ended_at IS NULL;
  IF held IS NOT DISTINCT FROM p_site THEN RETURN p_site; END IF;
  IF p_site IS NOT NULL AND NOT EXISTS (SELECT 1 FROM sites WHERE id = p_site AND status = 'active') THEN
    RAISE EXCEPTION 'home site not found' USING ERRCODE='no_data_found';
  END IF;
  at := clock_timestamp();
  UPDATE person_home_sites SET ended_at = at WHERE person_id = p_person AND ended_at IS NULL;
  IF p_site IS NOT NULL THEN
    INSERT INTO person_home_sites(person_id, site_id, chosen_by, starts_at) VALUES (p_person, p_site, actor_id, at);
  END IF;
  RETURN p_site;
END $$;

-- People, not enrollments, for each location of an organization.
--   joined, completed: enrolled from the period in a program the location runs.
--   waiting: applied or waiting for a place there now.
--   home: call it their home and enrolled from the period anywhere.
-- Joined and home overlap and are never added together. A location shows only
-- numbers, never who or where else they take part. A program run at several
-- locations counts at each. An enrollment belongs to the home held when it
-- began; one from before the first choice belongs to that first choice.
CREATE FUNCTION becomuna_auth.participation_by_location(p_organization uuid, p_from timestamptz, p_to timestamptz)
RETURNS TABLE(site_id uuid, site_name text, joined bigint, completed bigint, waiting bigint, home bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE whole boolean;
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_to <= p_from THEN
    RAISE EXCEPTION 'report period is invalid' USING ERRCODE='check_violation';
  END IF;
  whole := becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization');
  IF whole IS NOT TRUE AND NOT EXISTS (
    SELECT 1 FROM sites s JOIN entity_refs r ON r.site_id = s.id AND r.kind = 'site'
     WHERE s.owner_id = p_organization AND becomuna_auth.actor_covers(r.id, 'manage_organization')) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  WITH places AS (
    SELECT s.id, s.name FROM sites s
     WHERE s.owner_id = p_organization AND s.status <> 'draft'
       AND (whole OR EXISTS (SELECT 1 FROM entity_refs r WHERE r.site_id = s.id AND r.kind = 'site'
                              AND becomuna_auth.actor_covers(r.id, 'manage_organization')))
  ), offered AS (
    SELECT d.id AS deployment_id, ds.site_id
      FROM deployments d JOIN operations o ON o.id = d.operation_id
      LEFT JOIN LATERAL becomuna_auth.delivery_sites(d.id) ds(site_id) ON true
     WHERE o.operator_id = p_organization OR ds.site_id IN (SELECT id FROM places)
  ), here AS (
    SELECT f.site_id, e.person_id, e.state, false AS is_waiting
      FROM offered f JOIN enrollments e ON e.deployment_id = f.deployment_id
     WHERE e.state IN ('active', 'completed', 'withdrawn', 'transferred')
       AND e.starts_at >= p_from AND e.starts_at < p_to
    UNION ALL
    SELECT f.site_id, e.person_id, e.state, true
      FROM offered f JOIN enrollments e ON e.deployment_id = f.deployment_id WHERE e.state = 'pending'
    UNION ALL
    SELECT f.site_id, a.person_id, a.state, true
      FROM offered f JOIN applications a ON a.deployment_id = f.deployment_id
     WHERE a.state IN ('submitted', 'under_review')
  ), counted AS (
    SELECT h.site_id,
      count(DISTINCT h.person_id) FILTER (WHERE NOT h.is_waiting) AS joined,
      count(DISTINCT h.person_id) FILTER (WHERE NOT h.is_waiting AND h.state = 'completed') AS completed,
      count(DISTINCT h.person_id) FILTER (WHERE h.is_waiting) AS waiting
    FROM here h GROUP BY h.site_id
  ), homes AS (
    SELECT x.site_id, x.person_id, x.ended_at,
      CASE WHEN row_number() OVER (PARTITION BY x.person_id ORDER BY x.starts_at, x.id) = 1
           THEN '-infinity'::timestamptz ELSE x.starts_at END AS starts_at
    FROM person_home_sites x
    WHERE x.person_id IN (SELECT y.person_id FROM person_home_sites y WHERE y.site_id IN (SELECT id FROM places))
  ), at_home AS (
    SELECT x.site_id, count(DISTINCT x.person_id) AS home
      FROM homes x JOIN enrollments e ON e.person_id = x.person_id
       AND e.starts_at >= x.starts_at AND (x.ended_at IS NULL OR e.starts_at < x.ended_at)
     WHERE e.state IN ('active', 'completed', 'withdrawn', 'transferred')
       AND e.starts_at >= p_from AND e.starts_at < p_to
     GROUP BY x.site_id
  )
  SELECT p.id, p.name, coalesce(c.joined, 0), coalesce(c.completed, 0), coalesce(c.waiting, 0), coalesce(m.home, 0)
    FROM places p LEFT JOIN counted c ON c.site_id = p.id LEFT JOIN at_home m ON m.site_id = p.id
  UNION ALL
  SELECT NULL, NULL, c.joined, c.completed, c.waiting, 0
    FROM counted c WHERE whole AND c.site_id IS NULL
  ORDER BY 2 NULLS LAST, 1;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.list_my_home_sites() FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.search_home_sites(text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_home_site(uuid, text, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.participation_by_location(uuid, timestamptz, timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_my_home_sites() TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.search_home_sites(text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_home_site(uuid, text, uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.participation_by_location(uuid, timestamptz, timestamptz) TO becomuna_app;
