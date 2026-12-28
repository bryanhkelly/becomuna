-- Joining from a public program page, and an accurate list of a person's sites.

-- The sites that deliver an offering: the ones recorded for it or, when none
-- are, the only site of whoever runs it. An organization with several sites
-- says which when it offers the program.
CREATE FUNCTION becomuna_auth.delivery_sites(p_deployment uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT ds.site_id FROM deployment_sites ds WHERE ds.deployment_id = p_deployment
  UNION ALL
  SELECT min(os.site_id::text)::uuid FROM deployments d
    JOIN operation_sites os ON os.operation_id = d.operation_id
     AND os.valid_from <= now() AND (os.valid_to IS NULL OR os.valid_to > now())
    JOIN sites s ON s.id = os.site_id AND s.status = 'active'
   WHERE d.id = p_deployment
     AND NOT EXISTS (SELECT 1 FROM deployment_sites ds WHERE ds.deployment_id = p_deployment)
  HAVING count(DISTINCT os.site_id) = 1
$$;
REVOKE ALL ON FUNCTION becomuna_auth.delivery_sites(uuid) FROM PUBLIC;

-- Records where an offering takes place, once, by whoever may offer it.
CREATE FUNCTION becomuna_auth.record_delivery_sites(
  p_session uuid, p_digest text, p_operation uuid, p_deployment uuid, p_sites uuid[]
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_sites uuid[]; v_recorded uuid[];
BEGIN
  PERFORM becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  PERFORM 1 FROM deployments WHERE id = p_deployment AND operation_id = p_operation FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'offering is not available' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT array_agg(DISTINCT x ORDER BY x) INTO v_sites FROM unnest(p_sites) x;
  IF v_sites IS NULL OR EXISTS (
    SELECT 1 FROM unnest(v_sites) x WHERE NOT EXISTS (
      SELECT 1 FROM operation_sites os JOIN sites s ON s.id = os.site_id AND s.status = 'active'
       WHERE os.operation_id = p_operation AND os.site_id = x
         AND os.valid_from <= now() AND (os.valid_to IS NULL OR os.valid_to > now()))
  ) THEN
    RAISE EXCEPTION 'choose sites this operation runs' USING ERRCODE = 'check_violation';
  END IF;
  SELECT array_agg(site_id ORDER BY site_id) INTO v_recorded FROM deployment_sites WHERE deployment_id = p_deployment;
  IF v_recorded = v_sites THEN RETURN; END IF;
  IF v_recorded IS NOT NULL THEN
    RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO deployment_sites (id, deployment_id, site_id)
  SELECT gen_random_uuid(), p_deployment, x FROM unnest(v_sites) x;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.record_delivery_sites(uuid, text, uuid, uuid, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.record_delivery_sites(uuid, text, uuid, uuid, uuid[]) TO becomuna_app;

-- As before, and where the program can be joined now: each running offering of
-- the published version whose registration is open to anyone, with whoever
-- offers it and the sites that deliver it. Empty while the author keeps
-- registration closed.
CREATE OR REPLACE FUNCTION becomuna_auth.public_program_page(p_program uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT jsonb_build_object(
    'programId', p.id, 'title', p.title,
    'organizationName', o.name,
    'registrationOpen', r.registration_open,
    'offerings', CASE WHEN r.registration_open THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
          'deploymentId', x.id, 'organizationName', x.organization_name,
          'siteNames', x.site_names, 'startsAt', x.starts_at, 'endsAt', x.ends_at,
          'registrationClosesAt', x.closes_at) ORDER BY x.starts_at NULLS LAST, x.organization_name, x.id)
        FROM (
          SELECT d.id, org.name AS organization_name, d.starts_at, d.ends_at, w.closes_at,
                 COALESCE((SELECT jsonb_agg(s.name ORDER BY s.name) FROM becomuna_auth.delivery_sites(d.id) ds(site_id)
                             JOIN sites s ON s.id = ds.site_id AND s.status = 'active'), '[]'::jsonb) AS site_names
            FROM offering_versions ov
            JOIN offerings f ON f.id = ov.offering_id AND f.status = 'available'
            JOIN deployments d ON d.offering_version_id = ov.id AND d.state = 'active'
             AND (d.ends_at IS NULL OR d.ends_at > now())
            JOIN operations op ON op.id = d.operation_id AND op.status = 'active'
            JOIN organizations org ON org.id = op.operator_id AND org.status = 'active'
            JOIN LATERAL (
              SELECT CASE WHEN bool_or(c.closes_at IS NULL) THEN NULL ELSE max(c.closes_at) END AS closes_at
                FROM registration_windows c
               WHERE c.deployment_id = d.id AND c.state = 'open' AND c.audience = 'open'
                 AND c.opens_at <= now() AND (c.closes_at IS NULL OR c.closes_at > now())
              HAVING count(*) > 0
            ) w ON true
           WHERE ov.program_version_id = v.id AND ov.state = 'published'
           ORDER BY d.starts_at NULLS LAST, org.name, d.id LIMIT 50
        ) x), '[]'::jsonb) ELSE '[]'::jsonb END,
    'settings', becomuna_auth.program_settings_json(v.id) - 'review' - 'blueprintVersionId' - 'revision')
  FROM programs p
  JOIN program_versions v ON v.program_id = p.id AND v.state = 'published'
  JOIN program_version_releases r ON r.program_version_id = v.id AND r.page_live
  JOIN organizations o ON o.id = p.publisher_id
  WHERE p.id = p_program AND p.status = 'active'
  ORDER BY v.revision DESC LIMIT 1
$$;

-- The sites a person, or a child they guard, takes part in. A program counts
-- for the sites that deliver it, not every site of whoever runs it. Someone a
-- school has on record without a site known from a program keeps that school's
-- sites, so they can still share contact details with it.
DROP FUNCTION becomuna_auth.list_my_related_sites();
CREATE FUNCTION becomuna_auth.list_my_related_sites()
RETURNS TABLE(site_id uuid, site_name text, organization_name text, relationship text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE viewer uuid := becomuna_auth.actor();
BEGIN
  IF viewer IS NULL THEN
    RAISE EXCEPTION 'authentication required' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  WITH people AS (
    SELECT viewer AS person_id
    UNION SELECT g.dependent_id FROM guardian_authorities g
      WHERE g.guardian_id = viewer AND becomuna_auth.school_ops_guardian(g.dependent_id)
  ), taking_part AS (
    SELECT e.deployment_id, e.person_id,
           CASE WHEN e.state = 'active' THEN 1 WHEN e.state = 'pending' THEN 2 ELSE 4 END AS rank
      FROM enrollments e JOIN people USING (person_id)
     WHERE e.state IN ('pending', 'active', 'completed', 'withdrawn', 'transferred')
    UNION ALL
    SELECT a.deployment_id, a.person_id, 2
      FROM applications a JOIN people USING (person_id)
     WHERE a.state IN ('submitted', 'under_review')
  ), delivered AS (
    SELECT ds.site_id, d.operation_id, t.person_id, t.rank
      FROM taking_part t JOIN deployments d ON d.id = t.deployment_id
      CROSS JOIN LATERAL becomuna_auth.delivery_sites(d.id) ds(site_id)
  ), on_record AS (
    SELECT known.operation_id, known.person_id FROM (
      SELECT pop.operation_id, pop.person_id FROM person_operation_profiles pop JOIN people USING (person_id)
      UNION SELECT d.operation_id, t.person_id FROM taking_part t JOIN deployments d ON d.id = t.deployment_id
    ) known
     WHERE NOT EXISTS (SELECT 1 FROM delivered x
                        WHERE x.operation_id = known.operation_id AND x.person_id = known.person_id)
  ), related AS (
    SELECT x.site_id, x.rank FROM delivered x
    UNION ALL
    SELECT os.site_id, 3 FROM on_record r
      JOIN operation_sites os ON os.operation_id = r.operation_id
       AND os.valid_from <= now() AND (os.valid_to IS NULL OR os.valid_to > now())
  )
  SELECT s.id, s.name, o.name,
         (ARRAY['current', 'pending', 'on_record', 'past'])[min(r.rank)]
    FROM related r
    JOIN sites s ON s.id = r.site_id AND s.status = 'active'
    JOIN organizations o ON o.id = s.owner_id
   GROUP BY s.id, s.name, o.name
   ORDER BY s.name, o.name, s.id;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.list_my_related_sites() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_my_related_sites() TO becomuna_app;

-- An adult gives their own birth date once a program needs it to check ages.
-- It is theirs, not a school's: a school receives it only when they apply or
-- register there, and never replaces what it recorded itself.
CREATE TABLE public.declared_birth_dates (
  person_id uuid PRIMARY KEY REFERENCES public.persons(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  birth_date date NOT NULL,
  CONSTRAINT declared_birth_dates_range_check CHECK (birth_date > DATE '1900-01-01')
);
REVOKE ALL ON public.declared_birth_dates FROM PUBLIC, becomuna_app;

-- Whether joining the class needs the signed-in person's birth date and
-- neither they nor the school have given it.
CREATE FUNCTION becomuna_auth.my_birth_date_required(p_class uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM classes c JOIN deployments d ON d.id = c.deployment_id
     WHERE c.id = p_class AND becomuna_auth.actor() IS NOT NULL
       AND (c.age_classification = 'adult_only'
            OR (becomuna_auth.class_program_settings(c.id)).audience IN ('adults', 'both'))
       AND NOT EXISTS (SELECT 1 FROM declared_birth_dates b WHERE b.person_id = becomuna_auth.actor())
       AND NOT EXISTS (SELECT 1 FROM person_operation_profiles p
                        WHERE p.person_id = becomuna_auth.actor() AND p.operation_id = d.operation_id
                          AND p.birth_date IS NOT NULL)
  )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.my_birth_date_required(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_birth_date_required(uuid) TO becomuna_app;

-- An adult may correct the date until a school holds it; then the school
-- corrects its own record. Someone under 18 is entered by a guardian or their
-- school.
CREATE FUNCTION becomuna_auth.set_my_birth_date(p_session uuid, p_digest text, p_birth_date date)
RETURNS date
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE actor_id uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  IF p_birth_date IS NULL OR p_birth_date <= DATE '1900-01-01'
     OR p_birth_date > (CURRENT_DATE - interval '18 years')::date THEN
    RAISE EXCEPTION 'birth date must be an adult''s' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM 1 FROM persons WHERE id = actor_id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM person_operation_profiles p
              WHERE p.person_id = actor_id AND p.birth_date IS NOT NULL AND p.birth_date <> p_birth_date) THEN
    RAISE EXCEPTION 'a different birth date is already on record' USING ERRCODE = 'unique_violation';
  END IF;
  INSERT INTO declared_birth_dates AS b (person_id, birth_date) VALUES (actor_id, p_birth_date)
  ON CONFLICT (person_id) DO UPDATE SET birth_date = EXCLUDED.birth_date, updated_at = clock_timestamp()
   WHERE b.birth_date <> EXCLUDED.birth_date;
  RETURN p_birth_date;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.set_my_birth_date(uuid, text, date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_my_birth_date(uuid, text, date) TO becomuna_app;

-- As before, and the date an adult gave for themself.
CREATE OR REPLACE FUNCTION becomuna_auth.record_declared_birth_date() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  IF TG_TABLE_NAME = 'applications' AND NEW.state <> 'submitted' THEN
    RETURN NEW;
  END IF;
  INSERT INTO person_operation_profiles (id, person_id, operation_id, display_name, birth_date)
  SELECT gen_random_uuid(), p.id, dep.operation_id, p.given_name || ' ' || p.family_name, d.birth_date
    FROM (SELECT birth_date FROM guardian_declarations WHERE dependent_id = NEW.person_id
          UNION ALL
          SELECT birth_date FROM declared_birth_dates WHERE person_id = NEW.person_id
          LIMIT 1) d
    JOIN persons p ON p.id = NEW.person_id
    JOIN deployments dep ON dep.id = NEW.deployment_id
  ON CONFLICT (person_id, operation_id) DO UPDATE SET birth_date = EXCLUDED.birth_date
   WHERE person_operation_profiles.birth_date IS NULL;
  RETURN NEW;
END $$;
-- Someone already enrolled in the program joins another of its classes. Runs
-- before the age checks, which fire in name order.
CREATE TRIGGER class_enrollments_0_declared_birth_date
  BEFORE INSERT ON public.class_enrollments
  FOR EACH ROW EXECUTE FUNCTION becomuna_auth.record_declared_birth_date();
