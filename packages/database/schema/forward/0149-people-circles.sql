-- People circles: tags on people, favorites and personal lists.
--
-- Everyone works with a set of people. Staff find theirs through the People
-- directory's views: roles, tags the organization keeps, their favorites and
-- their own lists. This migration stores those circles.
--
-- * tags gains an audience (staff, or admin for tags only managers see) and
--   archiving. Tags have no colour. list_tags is unchanged.
-- * person_tags tags a person within an organization. People are not entity
--   references (role scopes resolve through entity_refs), so person tags are
--   kept apart from entity_tags.
-- * person_favorites and person_lists belong to the person who keeps them and
--   are never shown to anyone else.
-- * organization_people_facets counts the directory's views.
-- * organization_people_view is the directory read with tag, list and
--   favorite filters, returning each person's visible tags and whether the
--   reader marked them a favorite. organization_person_directory is unchanged.
--
-- Contact sharing between learners and families is not part of this
-- migration.

ALTER TABLE public.tags
  ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'staff',
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.tags'::regclass AND conname = 'tags_audience_allowed'
  ) THEN
    ALTER TABLE public.tags
      ADD CONSTRAINT tags_audience_allowed CHECK (audience IN ('staff', 'admin'));
  END IF;
END $$;

CREATE TABLE public.person_tags (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  tag_id uuid NOT NULL REFERENCES public.tags(id),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  tagged_by uuid NOT NULL REFERENCES public.persons(id),
  CONSTRAINT person_tags_tag_person_key UNIQUE (tag_id, person_id)
);
CREATE INDEX person_tags_person_idx ON public.person_tags (person_id);
CREATE INDEX person_tags_organization_idx ON public.person_tags (organization_id, tag_id);
REVOKE ALL ON public.person_tags FROM PUBLIC, becomuna_app;

CREATE TABLE public.person_favorites (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  owner_person_id uuid NOT NULL REFERENCES public.persons(id),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT person_favorites_owner_person_key UNIQUE (organization_id, owner_person_id, person_id),
  CONSTRAINT person_favorites_not_self CHECK (owner_person_id <> person_id)
);
REVOKE ALL ON public.person_favorites FROM PUBLIC, becomuna_app;

CREATE TABLE public.person_lists (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  owner_person_id uuid NOT NULL REFERENCES public.persons(id),
  name text NOT NULL,
  archived_at timestamptz,
  CONSTRAINT person_lists_name_check CHECK (name = btrim(name) AND char_length(name) BETWEEN 1 AND 80)
);
CREATE INDEX person_lists_owner_idx ON public.person_lists (organization_id, owner_person_id);
REVOKE ALL ON public.person_lists FROM PUBLIC, becomuna_app;

CREATE TABLE public.person_list_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  list_id uuid NOT NULL REFERENCES public.person_lists(id),
  person_id uuid NOT NULL REFERENCES public.persons(id),
  added_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CONSTRAINT person_list_members_list_person_key UNIQUE (list_id, person_id)
);
CREATE INDEX person_list_members_person_idx ON public.person_list_members (person_id);
REVOKE ALL ON public.person_list_members FROM PUBLIC, becomuna_app;

-- Internal: whether the actor reads any of the person's role assignments in
-- the organization.
CREATE FUNCTION becomuna_auth.actor_reads_person(p_organization uuid, p_person uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM role_assignments ra
    WHERE ra.person_id = p_person
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND becomuna_auth.actor_reads_scope(ra.scope_id)
  )
$$;
REVOKE ALL ON FUNCTION becomuna_auth.actor_reads_person(uuid, uuid) FROM PUBLIC;

-- Internal: the person must be in the organization and readable by the actor.
CREATE FUNCTION becomuna_auth.require_readable_person(p_organization uuid, p_person uuid)
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  IF p_person IS NULL OR NOT becomuna_auth.actor_reads_person(p_organization, p_person) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_readable_person(uuid, uuid) FROM PUBLIC;

-- Internal: the person tags the actor may see. Admin tags are for managers.
CREATE FUNCTION becomuna_auth.actor_sees_tag_audience(p_organization uuid, p_audience text)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT p_audience = 'staff'
    OR becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization')
$$;
REVOKE ALL ON FUNCTION becomuna_auth.actor_sees_tag_audience(uuid, text) FROM PUBLIC;

-- The organization's tags with how many people the reader can see carry
-- each. Archived tags are included only when asked for.
CREATE FUNCTION becomuna_auth.list_tag_catalog(
  p_organization uuid,
  p_include_archived boolean DEFAULT false
) RETURNS TABLE (
  id uuid,
  label text,
  audience text,
  archived_at timestamptz,
  person_count bigint
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT tag.id, tag.label, tag.audience, tag.archived_at,
         (SELECT count(*) FROM person_tags pt
          WHERE pt.tag_id = tag.id
            AND becomuna_auth.actor_reads_person(p_organization, pt.person_id))
  FROM tags tag
  WHERE tag.owner_id = p_organization
    AND (coalesce(p_include_archived, false) OR tag.archived_at IS NULL)
    AND becomuna_auth.actor_sees_tag_audience(p_organization, tag.audience)
  ORDER BY lower(tag.label), tag.id
  LIMIT 500;
END $$;

-- Renames a tag, changes who sees it, or archives or restores it.
CREATE FUNCTION becomuna_auth.update_tag(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_tag uuid,
  p_label text,
  p_audience text,
  p_archived boolean
) RETURNS TABLE (
  id uuid,
  label text,
  audience text,
  archived_at timestamptz
)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing tags%ROWTYPE;
  cleaned text := btrim(p_label);
  next_archived timestamptz;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  IF cleaned IS NULL OR cleaned = '' OR char_length(cleaned) > 80
     OR p_audience IS NULL OR p_audience NOT IN ('staff', 'admin') OR p_archived IS NULL THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM tags t WHERE t.id = p_tag FOR UPDATE;
  IF NOT FOUND OR existing.owner_id IS DISTINCT FROM p_organization THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  next_archived := CASE WHEN NOT p_archived THEN NULL
                        ELSE coalesce(existing.archived_at, clock_timestamp()) END;
  IF existing.label IS DISTINCT FROM cleaned OR existing.audience IS DISTINCT FROM p_audience
     OR existing.archived_at IS DISTINCT FROM next_archived THEN
    UPDATE tags t SET label = cleaned, audience = p_audience, archived_at = next_archived
    WHERE t.id = p_tag;
    INSERT INTO audit_events (id, actor_id, scope_id, action, object_type, object_id, occurred_at, details, auth_session_id)
    VALUES (gen_random_uuid(), actor_id, becomuna_auth.organization_scope_ref(p_organization),
      'tag.updated', 'tag', p_tag, clock_timestamp(),
      jsonb_build_object('organizationId', p_organization,
        'priorLabel', existing.label, 'priorAudience', existing.audience,
        'priorArchivedAt', existing.archived_at,
        'label', cleaned, 'audience', p_audience, 'archivedAt', next_archived),
      p_session);
  END IF;
  id := p_tag;
  label := cleaned;
  audience := p_audience;
  archived_at := next_archived;
  RETURN NEXT;
END $$;

-- Tags or untags a person. Tagging with an archived tag is refused;
-- untagging always works. Repeating either is harmless.
CREATE FUNCTION becomuna_auth.set_person_tag(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_person uuid,
  p_tag uuid,
  p_tagged boolean
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  tag_row tags%ROWTYPE;
  changed integer;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_manager(p_organization);
  PERFORM becomuna_auth.require_readable_person(p_organization, p_person);
  IF p_tagged IS NULL THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO tag_row FROM tags t WHERE t.id = p_tag;
  IF NOT FOUND OR tag_row.owner_id IS DISTINCT FROM p_organization THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_tagged THEN
    IF tag_row.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'tag is archived' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO person_tags (id, organization_id, tag_id, person_id, tagged_by)
    VALUES (gen_random_uuid(), p_organization, p_tag, p_person, actor_id)
    ON CONFLICT (tag_id, person_id) DO NOTHING;
  ELSE
    DELETE FROM person_tags pt WHERE pt.tag_id = p_tag AND pt.person_id = p_person;
  END IF;
  GET DIAGNOSTICS changed = ROW_COUNT;
  IF changed > 0 THEN
    INSERT INTO audit_events (id, actor_id, scope_id, action, object_type, object_id, occurred_at, details, auth_session_id)
    VALUES (gen_random_uuid(), actor_id, becomuna_auth.organization_scope_ref(p_organization),
      CASE WHEN p_tagged THEN 'person.tag.added' ELSE 'person.tag.removed' END,
      'person', p_person, clock_timestamp(),
      jsonb_build_object('organizationId', p_organization, 'tagId', p_tag, 'label', tag_row.label),
      p_session);
  END IF;
  RETURN p_tagged;
END $$;

-- Marks or unmarks a person as one of the actor's favorites.
CREATE FUNCTION becomuna_auth.set_person_favorite(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_person uuid,
  p_favorite boolean
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_readable_person(p_organization, p_person);
  IF p_favorite IS NULL OR p_person = actor_id THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF p_favorite THEN
    IF (SELECT count(*) FROM person_favorites f
        WHERE f.organization_id = p_organization AND f.owner_person_id = actor_id) >= 500 THEN
      RAISE EXCEPTION 'favorite limit reached' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO person_favorites (organization_id, owner_person_id, person_id)
    VALUES (p_organization, actor_id, p_person)
    ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM person_favorites f
    WHERE f.organization_id = p_organization AND f.owner_person_id = actor_id
      AND f.person_id = p_person;
  END IF;
  RETURN p_favorite;
END $$;

-- The actor's own lists in the organization, with how many people in each
-- they can still see.
CREATE FUNCTION becomuna_auth.list_person_lists(p_organization uuid)
RETURNS TABLE (
  id uuid,
  name text,
  created_at timestamptz,
  member_count bigint
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  SELECT list.id, list.name, list.created_at,
         (SELECT count(*) FROM person_list_members m
          WHERE m.list_id = list.id
            AND becomuna_auth.actor_reads_person(p_organization, m.person_id))
  FROM person_lists list
  WHERE list.organization_id = p_organization
    AND list.owner_person_id = becomuna_auth.actor()
    AND list.archived_at IS NULL
  ORDER BY lower(list.name), list.id;
END $$;

-- Creates or renames one of the actor's lists. The caller names the list's
-- id, so repeating a create is harmless.
CREATE FUNCTION becomuna_auth.save_person_list(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_list uuid,
  p_name text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing person_lists%ROWTYPE;
  cleaned text := btrim(p_name);
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_directory(p_organization);
  IF p_list IS NULL OR cleaned IS NULL OR cleaned = '' OR char_length(cleaned) > 80 THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM person_lists l WHERE l.id = p_list FOR UPDATE;
  IF FOUND THEN
    IF existing.owner_person_id IS DISTINCT FROM actor_id
       OR existing.organization_id IS DISTINCT FROM p_organization
       OR existing.archived_at IS NOT NULL THEN
      RAISE EXCEPTION 'list unavailable' USING ERRCODE = 'insufficient_privilege';
    END IF;
    UPDATE person_lists l SET name = cleaned WHERE l.id = p_list;
    RETURN p_list;
  END IF;
  IF (SELECT count(*) FROM person_lists l
      WHERE l.organization_id = p_organization AND l.owner_person_id = actor_id
        AND l.archived_at IS NULL) >= 100 THEN
    RAISE EXCEPTION 'list limit reached' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO person_lists (id, organization_id, owner_person_id, name)
  VALUES (p_list, p_organization, actor_id, cleaned);
  RETURN p_list;
END $$;

-- Archives one of the actor's lists. Repeating it is harmless.
CREATE FUNCTION becomuna_auth.archive_person_list(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_list uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing person_lists%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_directory(p_organization);
  SELECT * INTO existing FROM person_lists l WHERE l.id = p_list FOR UPDATE;
  IF NOT FOUND OR existing.owner_person_id IS DISTINCT FROM actor_id
     OR existing.organization_id IS DISTINCT FROM p_organization THEN
    RAISE EXCEPTION 'list unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF existing.archived_at IS NULL THEN
    UPDATE person_lists l SET archived_at = clock_timestamp() WHERE l.id = p_list;
  END IF;
  RETURN p_list;
END $$;

-- Adds a person to, or removes them from, one of the actor's lists.
CREATE FUNCTION becomuna_auth.set_person_list_member(
  p_session uuid,
  p_digest text,
  p_organization uuid,
  p_list uuid,
  p_person uuid,
  p_member boolean
) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  actor_id uuid;
  existing person_lists%ROWTYPE;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  PERFORM becomuna_auth.require_readable_person(p_organization, p_person);
  IF p_member IS NULL THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  SELECT * INTO existing FROM person_lists l WHERE l.id = p_list FOR UPDATE;
  IF NOT FOUND OR existing.owner_person_id IS DISTINCT FROM actor_id
     OR existing.organization_id IS DISTINCT FROM p_organization
     OR existing.archived_at IS NOT NULL THEN
    RAISE EXCEPTION 'list unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_member THEN
    IF (SELECT count(*) FROM person_list_members m WHERE m.list_id = p_list) >= 1000 THEN
      RAISE EXCEPTION 'list member limit reached' USING ERRCODE = 'check_violation';
    END IF;
    INSERT INTO person_list_members (list_id, person_id) VALUES (p_list, p_person)
    ON CONFLICT DO NOTHING;
  ELSE
    DELETE FROM person_list_members m WHERE m.list_id = p_list AND m.person_id = p_person;
  END IF;
  RETURN p_member;
END $$;

-- Internal: a person's tags that the reader may see, by label.
CREATE FUNCTION becomuna_auth.person_visible_tags(p_organization uuid, p_person uuid)
RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object(
           'id', tag.id, 'label', tag.label, 'audience', tag.audience
         ) ORDER BY lower(tag.label), tag.id), '[]'::jsonb)
  FROM person_tags pt
  JOIN tags tag ON tag.id = pt.tag_id
  WHERE pt.person_id = p_person AND pt.organization_id = p_organization
    AND tag.owner_id = p_organization AND tag.archived_at IS NULL
    AND becomuna_auth.actor_sees_tag_audience(p_organization, tag.audience)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.person_visible_tags(uuid, uuid) FROM PUBLIC;

-- The people directory with circles: the same people, order, paging, search
-- and filters as organization_person_directory, narrowed by a tag, one of
-- the reader's lists or the reader's favorites, and with each person's
-- visible tags and whether the reader marked them a favorite.
CREATE FUNCTION becomuna_auth.organization_people_view(
  p_organization uuid,
  p_limit integer,
  p_after uuid,
  p_role text DEFAULT NULL,
  p_name text DEFAULT NULL,
  p_site uuid DEFAULT NULL,
  p_state text DEFAULT NULL,
  p_tag uuid DEFAULT NULL,
  p_list uuid DEFAULT NULL,
  p_favorites boolean DEFAULT false
) RETURNS TABLE (
  person_id uuid,
  given_name text,
  family_name text,
  preferred_name text,
  roles jsonb,
  tags jsonb,
  favorite boolean
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  reader uuid := becomuna_auth.actor();
  after_family text;
  after_given text;
  search text := NULLIF(btrim(p_name), '');
  only_favorites boolean := coalesce(p_favorites, false);
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  IF p_state IS NOT NULL AND p_state NOT IN ('active', 'pending') THEN
    RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
  END IF;
  IF p_tag IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM tags t WHERE t.id = p_tag AND t.owner_id = p_organization
      AND becomuna_auth.actor_sees_tag_audience(p_organization, t.audience)
  ) THEN
    RAISE EXCEPTION 'organization access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_list IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM person_lists l WHERE l.id = p_list AND l.organization_id = p_organization
      AND l.owner_person_id = reader AND l.archived_at IS NULL
  ) THEN
    RAISE EXCEPTION 'list unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_after IS NOT NULL THEN
    SELECT lower(person.family_name), lower(person.given_name)
      INTO after_family, after_given
    FROM persons person WHERE person.id = p_after;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'operation is not valid' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN QUERY
  WITH visible AS (
    SELECT ra.person_id, ra.id AS assignment_id, role_row.code AS role_code,
           scope.kind AS scope_kind,
           COALESCE(scope.organization_id, scope.operation_id, scope.site_id,
                    scope.network_id, scope.class_id) AS scope_id,
           CASE WHEN ra.valid_from = 'infinity'::timestamptz THEN 'pending'
                WHEN ra.valid_from <= now() THEN 'active'
                ELSE 'scheduled' END AS state,
           becomuna_auth.actor_covers(ra.scope_id, 'manage_organization') AS managed
    FROM role_assignments ra
    JOIN roles role_row ON role_row.id = ra.role_id
    JOIN entity_refs scope ON scope.id = ra.scope_id
    WHERE becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.actor_reads_scope(ra.scope_id)
  ), matched AS (
    SELECT person.id, person.given_name, person.family_name, person.preferred_name
    FROM persons person
    WHERE EXISTS (
        SELECT 1 FROM visible v
        WHERE v.person_id = person.id
          AND (p_role IS NULL OR v.role_code = p_role)
          AND (p_state IS NULL OR v.state = p_state)
          AND (
            p_site IS NULL
            OR (v.scope_kind = 'site' AND v.scope_id = p_site)
            OR (v.scope_kind = 'operation' AND EXISTS (
              SELECT 1 FROM operation_sites link
              WHERE link.operation_id = v.scope_id AND link.site_id = p_site
                AND link.valid_to IS NULL
            ))
          )
      )
      AND (p_tag IS NULL OR EXISTS (
        SELECT 1 FROM person_tags pt WHERE pt.tag_id = p_tag AND pt.person_id = person.id))
      AND (p_list IS NULL OR EXISTS (
        SELECT 1 FROM person_list_members m WHERE m.list_id = p_list AND m.person_id = person.id))
      AND (NOT only_favorites OR EXISTS (
        SELECT 1 FROM person_favorites f
        WHERE f.organization_id = p_organization AND f.owner_person_id = reader
          AND f.person_id = person.id))
      AND (
        search IS NULL
        OR person.given_name ILIKE search || '%'
        OR person.family_name ILIKE search || '%'
        OR COALESCE(person.preferred_name, '') ILIKE search || '%'
        OR EXISTS (
          SELECT 1 FROM person_operation_profiles pop
          JOIN operations op ON op.id = pop.operation_id
          WHERE pop.person_id = person.id AND op.operator_id = p_organization
            AND lower(pop.local_identifier) = lower(search)
            AND becomuna_auth.person_record_reads(pop.operation_id, NULL)
        )
        OR (position('@' IN search) > 0 AND EXISTS (
          SELECT 1 FROM person_contacts contact
          WHERE contact.person_id = person.id AND contact.kind = 'email'
            AND lower(contact.value) = lower(search)
            AND EXISTS (SELECT 1 FROM visible v WHERE v.person_id = person.id AND v.managed)
        ))
      )
      AND (
        p_after IS NULL
        OR (lower(person.family_name), lower(person.given_name), person.id)
           > (after_family, after_given, p_after)
      )
    ORDER BY lower(person.family_name), lower(person.given_name), person.id
    LIMIT greatest(1, least(coalesce(p_limit, 50), 100))
  )
  SELECT matched.id, matched.given_name, matched.family_name, matched.preferred_name,
         COALESCE((
           SELECT jsonb_agg(jsonb_build_object(
             'assignmentId', v.assignment_id,
             'roleCode', v.role_code,
             'scopeKind', v.scope_kind,
             'scopeId', v.scope_id,
             'state', v.state
           ) ORDER BY v.state, v.role_code, v.assignment_id)
           FROM visible v WHERE v.person_id = matched.id
         ), '[]'::jsonb),
         becomuna_auth.person_visible_tags(p_organization, matched.id),
         EXISTS (
           SELECT 1 FROM person_favorites f
           WHERE f.organization_id = p_organization AND f.owner_person_id = reader
             AND f.person_id = matched.id
         )
  FROM matched
  ORDER BY lower(matched.family_name), lower(matched.given_name), matched.id;
END $$;

-- Counts for the people directory's views: everyone the reader can see,
-- by state, by role and the reader's favorites. A person with several roles
-- counts once in each.
CREATE FUNCTION becomuna_auth.organization_people_facets(p_organization uuid)
RETURNS TABLE (
  facet text,
  key text,
  person_count bigint
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE
  reader uuid := becomuna_auth.actor();
BEGIN
  PERFORM becomuna_auth.require_directory(p_organization);
  RETURN QUERY
  WITH visible AS (
    SELECT ra.person_id, role_row.code AS role_code,
           CASE WHEN ra.valid_from = 'infinity'::timestamptz THEN 'pending'
                WHEN ra.valid_from <= now() THEN 'active'
                ELSE 'scheduled' END AS state
    FROM role_assignments ra
    JOIN roles role_row ON role_row.id = ra.role_id
    WHERE becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND ra.revoked_at IS NULL
      AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.actor_reads_scope(ra.scope_id)
  )
  SELECT 'all'::text, 'all'::text, count(DISTINCT v.person_id) FROM visible v
  UNION ALL
  SELECT 'state', s.state, count(DISTINCT v.person_id)
  FROM (VALUES ('active'), ('pending')) s(state)
  LEFT JOIN visible v ON v.state = s.state
  GROUP BY s.state
  UNION ALL
  SELECT 'role', v.role_code, count(DISTINCT v.person_id) FROM visible v GROUP BY v.role_code
  UNION ALL
  SELECT 'favorites', 'favorites', count(*) FROM person_favorites f
  WHERE f.organization_id = p_organization AND f.owner_person_id = reader
    AND EXISTS (SELECT 1 FROM visible v WHERE v.person_id = f.person_id);
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.list_tag_catalog(uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.update_tag(uuid, text, uuid, uuid, text, text, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_person_tag(uuid, text, uuid, uuid, uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_person_favorite(uuid, text, uuid, uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_person_lists(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.save_person_list(uuid, text, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.archive_person_list(uuid, text, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.set_person_list_member(uuid, text, uuid, uuid, uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_people_view(uuid, integer, uuid, text, text, uuid, text, uuid, uuid, boolean) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.organization_people_facets(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_tag_catalog(uuid, boolean) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.update_tag(uuid, text, uuid, uuid, text, text, boolean) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_person_tag(uuid, text, uuid, uuid, uuid, boolean) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_person_favorite(uuid, text, uuid, uuid, boolean) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_person_lists(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.save_person_list(uuid, text, uuid, uuid, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.archive_person_list(uuid, text, uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.set_person_list_member(uuid, text, uuid, uuid, uuid, boolean) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_people_view(uuid, integer, uuid, text, text, uuid, text, uuid, uuid, boolean) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.organization_people_facets(uuid) TO becomuna_app;
