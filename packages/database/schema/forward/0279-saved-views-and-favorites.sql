-- What a person keeps to find their way back: saved views of lists, and the
-- records they mark as favorites.
--
-- 1. Both are private to the person who keeps them, in the organization they
--    keep them in, or in their own space when they work in none. No function
--    shows them to anyone else.
-- 2. Neither gives access. A saved view holds a list and its filters, never
--    what the list showed. A favorite holds a kind and an id, never a name.
-- 3. A favorite's name is read each time from the read that opens its page,
--    for the person asking. A record they can no longer open is left out.
-- 4. People were already favorites, in person_favorites. They stay there.

CREATE TABLE public.saved_views (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  owner_person_id uuid NOT NULL REFERENCES public.persons(id),
  organization_id uuid REFERENCES public.organizations(id),
  list_code text NOT NULL,
  name text NOT NULL,
  filters jsonb NOT NULL,
  CONSTRAINT saved_views_list_check
    CHECK (list_code IN ('people', 'classes', 'enrollments', 'documents', 'work', 'attendance')),
  CONSTRAINT saved_views_name_check CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 60),
  CONSTRAINT saved_views_filters_check CHECK (jsonb_typeof(filters) = 'object')
);
COMMENT ON TABLE public.saved_views IS 'A list and its filters that a person saved under a name';
CREATE INDEX saved_views_owner_idx ON public.saved_views (owner_person_id, organization_id);
CREATE INDEX saved_views_organization_idx ON public.saved_views (organization_id);
REVOKE ALL ON public.saved_views FROM PUBLIC, becomuna_app;

CREATE TABLE public.record_favorites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  owner_person_id uuid NOT NULL REFERENCES public.persons(id),
  organization_id uuid REFERENCES public.organizations(id),
  record_kind text NOT NULL,
  record_id uuid NOT NULL,
  CONSTRAINT record_favorites_kind_check
    CHECK (record_kind IN ('organization', 'class', 'deployment', 'program', 'event'))
);
COMMENT ON TABLE public.record_favorites IS 'A record a person marked as a favorite, by kind and id only';
CREATE INDEX record_favorites_owner_idx ON public.record_favorites (owner_person_id, organization_id);
CREATE INDEX record_favorites_organization_idx ON public.record_favorites (organization_id);
REVOKE ALL ON public.record_favorites FROM PUBLIC, becomuna_app;

-- The name of a record as its own page would give it to the signed-in person
-- now, or no row. Each kind asks the read or the rule its page uses.
CREATE FUNCTION becomuna_auth.openable_record_name(
  p_session uuid, p_digest text, p_organization uuid, p_kind text, p_record uuid
) RETURNS TABLE (organization_id uuid, title text, detail text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  IF p_kind = 'class' THEN
    RETURN QUERY
    SELECT o.operator_id, r.title, d.name
    FROM becomuna_auth.class_registration(p_record) r
    JOIN classes c ON c.id = r.class_id
    JOIN deployments d ON d.id = c.deployment_id
    JOIN operations o ON o.id = d.operation_id;
  ELSIF p_kind = 'deployment' THEN
    RETURN QUERY
    SELECT o.operator_id, d.name, o.name
    FROM becomuna_auth.deployment_detail(p_record) d JOIN operations o ON o.id = d.operation_id;
  ELSIF p_kind = 'organization' THEN
    IF p_record = p_organization THEN
      RETURN QUERY SELECT o.id, o.name, NULL::text FROM becomuna_auth.get_organization(p_record) o;
    END IF;
  ELSIF p_kind = 'program' THEN
    IF p_organization IS NOT NULL THEN
      PERFORM becomuna_auth.require_program_record_actor(p_session, p_digest, p_organization);
      RETURN QUERY
      SELECT p.publisher_id, p.title, NULL::text FROM programs p
      WHERE p.id = p_record AND p.publisher_id = p_organization;
    END IF;
  ELSIF p_kind = 'event' THEN
    RETURN QUERY
    SELECT e.organization_id, e.title, to_char(e.starts_at AT TIME ZONE e.timezone, 'FMMonth FMDD, YYYY')
    FROM becomuna_auth.get_organization_event(p_record) e;
  ELSIF p_kind = 'person' THEN
    IF becomuna_auth.actor_has_any_directory(p_organization)
      AND becomuna_auth.actor_reads_person(p_organization, p_record) THEN
      RETURN QUERY
      SELECT p_organization, coalesce(p.preferred_name, p.given_name) || ' ' || p.family_name, NULL::text
      FROM persons p WHERE p.id = p_record;
    END IF;
  END IF;
EXCEPTION WHEN insufficient_privilege OR no_data_found THEN
  RETURN;
END $$;

-- Whether the signed-in person marked a record as a favorite here.
CREATE FUNCTION becomuna_auth.is_record_favorite(p_actor uuid, p_organization uuid, p_kind text, p_record uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT CASE WHEN p_kind = 'person' THEN EXISTS (
      SELECT 1 FROM person_favorites f
      WHERE f.owner_person_id = p_actor AND f.organization_id = p_organization AND f.person_id = p_record)
    ELSE EXISTS (
      SELECT 1 FROM record_favorites f
      WHERE f.owner_person_id = p_actor AND f.organization_id IS NOT DISTINCT FROM p_organization
        AND f.record_kind = p_kind AND f.record_id = p_record) END
$$;

-- The names of records the person already has the kind and id of, such as the
-- ones they opened recently, in the order asked. Others are left out.
CREATE FUNCTION becomuna_auth.my_record_names(
  p_session uuid, p_digest text, p_organization uuid, p_kinds text[], p_ids uuid[]
) RETURNS TABLE (kind text, id uuid, organization_id uuid, title text, detail text, favorite boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  IF cardinality(p_ids) > 20 OR cardinality(p_ids) IS DISTINCT FROM cardinality(p_kinds) THEN
    RAISE EXCEPTION 'records are not valid' USING ERRCODE = 'check_violation';
  END IF;
  RETURN QUERY
  WITH asked AS MATERIALIZED (
    SELECT a.kind, a.id, a.place FROM unnest(p_kinds, p_ids) WITH ORDINALITY a(kind, id, place)
  )
  SELECT a.kind, a.id, n.organization_id, n.title, n.detail,
    becomuna_auth.is_record_favorite(v_actor, p_organization, a.kind, a.id)
  FROM asked a
  CROSS JOIN LATERAL becomuna_auth.openable_record_name(p_session, p_digest, p_organization, a.kind, a.id) n
  ORDER BY a.place;
END $$;

-- The person's favorites here, newest first, at most fifty.
CREATE FUNCTION becomuna_auth.my_record_favorites(p_session uuid, p_digest text, p_organization uuid)
RETURNS TABLE (kind text, id uuid, organization_id uuid, title text, detail text, favorite boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY
  WITH kept AS MATERIALIZED (
    SELECT m.kind, m.record, m.created_at FROM (
      SELECT f.record_kind AS kind, f.record_id AS record, f.created_at FROM record_favorites f
      WHERE f.owner_person_id = v_actor AND f.organization_id IS NOT DISTINCT FROM p_organization
      UNION ALL
      SELECT 'person', f.person_id, f.created_at FROM person_favorites f
      WHERE f.owner_person_id = v_actor AND f.organization_id = p_organization
    ) m ORDER BY m.created_at DESC, m.record LIMIT 50
  )
  SELECT k.kind, k.record, n.organization_id, n.title, n.detail, true
  FROM kept k
  CROSS JOIN LATERAL becomuna_auth.openable_record_name(p_session, p_digest, p_organization, k.kind, k.record) n
  ORDER BY k.created_at DESC, k.record;
END $$;

-- Marks or unmarks a favorite. Marking needs a record the person can open now;
-- unmarking does not, so a favorite can always be given up.
CREATE FUNCTION becomuna_auth.set_record_favorite(
  p_session uuid, p_digest text, p_organization uuid, p_kind text, p_record uuid, p_favorite boolean
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  IF p_favorite IS NULL OR p_record IS NULL THEN
    RAISE EXCEPTION 'favorite is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF p_kind = 'person' AND p_favorite THEN
    RETURN becomuna_auth.set_person_favorite(p_session, p_digest, p_organization, p_record, true);
  END IF;
  IF NOT p_favorite THEN
    IF p_kind = 'person' THEN
      DELETE FROM person_favorites f
      WHERE f.owner_person_id = v_actor AND f.organization_id = p_organization AND f.person_id = p_record;
    END IF;
    DELETE FROM record_favorites f
    WHERE f.owner_person_id = v_actor AND f.organization_id IS NOT DISTINCT FROM p_organization
      AND f.record_kind = p_kind AND f.record_id = p_record;
    RETURN false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.openable_record_name(p_session, p_digest, p_organization, p_kind, p_record)) THEN
    RAISE EXCEPTION 'record unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('record_favorites'), hashtext(v_actor::text));
  IF becomuna_auth.is_record_favorite(v_actor, p_organization, p_kind, p_record) THEN RETURN true; END IF;
  IF (SELECT count(*) FROM record_favorites f
      WHERE f.owner_person_id = v_actor AND f.organization_id IS NOT DISTINCT FROM p_organization) >= 200 THEN
    RAISE EXCEPTION 'favorite limit reached' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO record_favorites (owner_person_id, organization_id, record_kind, record_id)
  VALUES (v_actor, p_organization, p_kind, p_record);
  RETURN true;
END $$;

-- The person's saved views here, by name.
CREATE FUNCTION becomuna_auth.my_saved_views(p_session uuid, p_digest text, p_organization uuid)
RETURNS TABLE (id uuid, list_code text, name text, filters jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY
  SELECT v.id, v.list_code, v.name, v.filters FROM saved_views v
  WHERE v.owner_person_id = v_actor AND v.organization_id IS NOT DISTINCT FROM p_organization
  ORDER BY lower(v.name), v.id;
END $$;

-- Saves a view with a new id the caller chooses, or renames or changes one the
-- person already keeps here. A view never moves to another list. Filters are
-- closed choices and ids, never words someone typed.
CREATE FUNCTION becomuna_auth.save_my_view(
  p_session uuid, p_digest text, p_organization uuid, p_view uuid, p_list text, p_name text, p_filters jsonb
) RETURNS TABLE (id uuid, list_code text, name text, filters jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_name text := btrim(coalesce(p_name, ''));
  v_found saved_views%ROWTYPE;
BEGIN
  IF p_view IS NULL OR p_filters IS NULL OR jsonb_typeof(p_filters) <> 'object' THEN
    RAISE EXCEPTION 'saved view is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF (SELECT count(*) NOT BETWEEN 1 AND 8
        OR bool_or(jsonb_typeof(f.value) <> 'string' OR (f.value #>> '{}') !~ '^[A-Za-z0-9:_-]{1,64}$')
      FROM jsonb_each(p_filters) f) THEN
    RAISE EXCEPTION 'saved view is not valid' USING ERRCODE = 'check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('saved_views'), hashtext(v_actor::text));
  SELECT * INTO v_found FROM saved_views v WHERE v.id = p_view;
  IF FOUND AND (v_found.owner_person_id <> v_actor OR v_found.organization_id IS DISTINCT FROM p_organization
      OR v_found.list_code <> p_list) THEN
    RAISE EXCEPTION 'saved view unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF EXISTS (SELECT 1 FROM saved_views v WHERE v.owner_person_id = v_actor
      AND v.organization_id IS NOT DISTINCT FROM p_organization AND v.list_code = p_list
      AND lower(v.name) = lower(v_name) AND v.id <> p_view) THEN
    RAISE EXCEPTION 'a saved view has this name' USING ERRCODE = 'unique_violation';
  END IF;
  IF v_found.id IS NULL AND (SELECT count(*) FROM saved_views v WHERE v.owner_person_id = v_actor
      AND v.organization_id IS NOT DISTINCT FROM p_organization) >= 100 THEN
    RAISE EXCEPTION 'saved view limit reached' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO saved_views AS v (id, owner_person_id, organization_id, list_code, name, filters)
  VALUES (p_view, v_actor, p_organization, p_list, v_name, p_filters)
  ON CONFLICT ON CONSTRAINT saved_views_pkey
    DO UPDATE SET name = excluded.name, filters = excluded.filters, updated_at = clock_timestamp()
    WHERE v.owner_person_id = v_actor;
  RETURN QUERY SELECT v.id, v.list_code, v.name, v.filters FROM saved_views v
    WHERE v.id = p_view AND v.owner_person_id = v_actor;
END $$;

-- Removes a view the person keeps. One that is gone, or is not theirs, changes
-- nothing and returns false.
CREATE FUNCTION becomuna_auth.delete_my_view(p_session uuid, p_digest text, p_view uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  DELETE FROM saved_views v WHERE v.id = p_view AND v.owner_person_id = v_actor;
  RETURN FOUND;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.openable_record_name(uuid,text,uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.is_record_favorite(uuid,uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_record_names(uuid,text,uuid,text[],uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_record_favorites(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_record_favorite(uuid,text,uuid,text,uuid,boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.my_saved_views(uuid,text,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.save_my_view(uuid,text,uuid,uuid,text,text,jsonb) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.delete_my_view(uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_record_names(uuid,text,uuid,text[],uuid[]) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_record_favorites(uuid,text,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_record_favorite(uuid,text,uuid,text,uuid,boolean) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.my_saved_views(uuid,text,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.save_my_view(uuid,text,uuid,uuid,text,text,jsonb) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.delete_my_view(uuid,text,uuid) TO becomuna_app;
