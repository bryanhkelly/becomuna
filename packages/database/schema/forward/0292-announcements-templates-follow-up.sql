-- 0292-announcements-templates-follow-up
-- 1. Whoever runs an organization or a site announces something to the people
--    they mean to reach: everyone, a site or a program, and there the learners,
--    the staff or both. Now or at a set time.
-- 2. A class announcement can also wait for a set time.
-- 3. Both show whom they reached and what became of the email and push,
--    counted from the delivery records and nothing else.
-- 4. Message templates, shared by the organization or kept by one person.
-- 5. Follow-up for three real events: a class about to start, an application
--    that still waits for the applicant's answer, and an offer about to end.
-- 6. An urgent alert to one site reaches the learners of its classes. Since
--    0140 it was meant to, but a site never covered a class, so only roles held
--    at the site were told.
-- Everything goes through the existing notifications, so preferences, quiet
-- hours, summaries, mutes and unsubscribing decide as before. Adds two tables
-- and two empty columns. Changes no existing row.

CREATE TABLE public.organization_announcements (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  site_id uuid REFERENCES public.sites(id),
  deployment_id uuid REFERENCES public.deployments(id),
  audience text NOT NULL,
  author_person_id uuid NOT NULL REFERENCES public.persons(id),
  title text NOT NULL,
  body text NOT NULL,
  scheduled_for timestamptz,
  published_at timestamptz,
  withdrawn_at timestamptz,
  CONSTRAINT organization_announcements_one_place CHECK (num_nonnulls(site_id, deployment_id) <= 1),
  CONSTRAINT organization_announcements_audience_check CHECK (audience IN ('everyone', 'learners', 'staff')),
  CONSTRAINT organization_announcements_title_check CHECK (char_length(title) BETWEEN 1 AND 160),
  CONSTRAINT organization_announcements_body_check CHECK (char_length(body) BETWEEN 1 AND 5000),
  CONSTRAINT organization_announcements_time_check CHECK (scheduled_for IS NOT NULL OR published_at IS NOT NULL)
);
COMMENT ON TABLE public.organization_announcements IS 'An announcement to an organization, one of its sites or one of its programs';
CREATE INDEX organization_announcements_organization_idx ON public.organization_announcements (organization_id, created_at);
CREATE INDEX organization_announcements_site_idx ON public.organization_announcements (site_id);
CREATE INDEX organization_announcements_deployment_idx ON public.organization_announcements (deployment_id);
CREATE INDEX organization_announcements_author_idx ON public.organization_announcements (author_person_id);
CREATE INDEX organization_announcements_scheduled_idx ON public.organization_announcements (scheduled_for);
ALTER TABLE public.organization_announcements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.organization_announcements FROM PUBLIC, becomuna_app;

CREATE TABLE public.message_templates (
  id uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  owner_person_id uuid REFERENCES public.persons(id),
  name text NOT NULL,
  title text NOT NULL,
  body text NOT NULL,
  updated_by uuid NOT NULL REFERENCES public.persons(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  removed_at timestamptz,
  CONSTRAINT message_templates_name_check CHECK (char_length(name) BETWEEN 1 AND 80),
  CONSTRAINT message_templates_title_check CHECK (char_length(title) BETWEEN 1 AND 120),
  CONSTRAINT message_templates_body_check CHECK (char_length(body) BETWEEN 1 AND 4000)
);
COMMENT ON TABLE public.message_templates IS 'Reusable message text; shared by the organization, or one person''s own when an owner is named';
CREATE INDEX message_templates_organization_idx ON public.message_templates (organization_id, owner_person_id);
CREATE INDEX message_templates_owner_idx ON public.message_templates (owner_person_id);
CREATE INDEX message_templates_updated_by_idx ON public.message_templates (updated_by);
ALTER TABLE public.message_templates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.message_templates FROM PUBLIC, becomuna_app;

-- Both stay empty for an announcement posted at once, as every one so far was.
ALTER TABLE public.class_announcements ADD COLUMN scheduled_for timestamptz;
ALTER TABLE public.class_announcements ADD COLUMN announced_at timestamptz;
CREATE INDEX class_announcements_scheduled_idx ON public.class_announcements (scheduled_for);

-- The notices of one announcement, for its delivery report.
CREATE INDEX notifications_announcement_idx ON public.notifications ((payload->>'announcementId')) WHERE (kind = 'announcement');

-- ---------------------------------------------------------------------------
-- 1. Who an announcement reaches
-- ---------------------------------------------------------------------------

-- Where a class takes place: the sites of the rooms its sessions use or, when
-- no room is booked, the sites that deliver its program.
CREATE FUNCTION becomuna_auth.class_sites(p_class uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH rooms AS (
    SELECT DISTINCT sp.site_id FROM class_sessions cs
    JOIN resource_reservations rr ON rr.event_id = cs.event_id AND rr.state = 'confirmed'
    JOIN spaces sp ON sp.id = rr.space_id
    WHERE cs.class_id = p_class AND cs.state <> 'cancelled' AND sp.site_id IS NOT NULL
  )
  SELECT site_id FROM rooms
  UNION
  SELECT found FROM classes c CROSS JOIN LATERAL becomuna_auth.delivery_sites(c.deployment_id) found
  WHERE c.id = p_class AND NOT EXISTS (SELECT 1 FROM rooms) AND found IS NOT NULL
$$;
REVOKE ALL ON FUNCTION becomuna_auth.class_sites(uuid) FROM PUBLIC;

-- As 0245. The learners told about one site are now the ones whose class takes
-- place there, with whoever teaches it. The whole organization is unchanged.
CREATE OR REPLACE FUNCTION becomuna_auth.organization_alert_audience(p_organization uuid,p_site uuid)
RETURNS TABLE(person_id uuid) LANGUAGE sql STABLE SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
  WITH members AS (
    SELECT DISTINCT ra.person_id FROM public.role_assignments ra
    WHERE ra.revoked_at IS NULL AND ra.valid_from<=now()
      AND (ra.valid_to IS NULL OR ra.valid_to>now())
      AND becomuna_auth.organization_of_ref(ra.scope_id)=p_organization
      AND (p_site IS NULL OR EXISTS (
        SELECT 1 FROM public.entity_refs site_ref
        WHERE site_ref.site_id=p_site AND site_ref.kind='site'
          AND becomuna_auth.scope_covers(site_ref.id,ra.scope_id)))
    UNION
    -- Learners enrolled in the organization's classes (at the site).
    SELECT DISTINCT ce.person_id FROM public.class_enrollments ce
    JOIN public.entity_refs class_ref ON class_ref.class_id=ce.class_id AND class_ref.kind='class'
    WHERE ce.state='active' AND ce.starts_at<=now()
      AND (ce.ends_at IS NULL OR ce.ends_at>now())
      AND becomuna_auth.organization_of_ref(class_ref.id)=p_organization
      AND (p_site IS NULL OR p_site IN (SELECT becomuna_auth.class_sites(ce.class_id)))
    UNION
    -- Whoever teaches or helps in a class at the site.
    SELECT ca.person_id FROM public.class_staff_assignments ca
    JOIN public.classes c ON c.id=ca.class_id AND c.state='active'
    JOIN public.deployments d ON d.id=c.deployment_id
    JOIN public.operations op ON op.id=d.operation_id AND op.operator_id=p_organization
    WHERE p_site IS NOT NULL AND p_site IN (SELECT becomuna_auth.class_sites(c.id))
      AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now())
  )
  SELECT m.person_id FROM members m
  UNION
  SELECT ga.guardian_id FROM public.guardian_authorities ga
  JOIN members m ON m.person_id=ga.dependent_id
  WHERE ga.revoked_at IS NULL AND ga.valid_from<=now()
    AND (ga.valid_to IS NULL OR ga.valid_to>now())
  UNION
  -- The site's administrators, from a role above the site. Kept out of
  -- members, so this does not add their guardians.
  SELECT ra.person_id FROM public.role_assignments ra
  JOIN public.role_permissions rp ON rp.role_id=ra.role_id
  JOIN public.permissions perm ON perm.id=rp.permission_id AND perm.code='manage_organization'
  JOIN public.entity_refs site_ref ON site_ref.site_id=p_site AND site_ref.kind='site'
  WHERE ra.revoked_at IS NULL AND ra.valid_from<=now()
    AND (ra.valid_to IS NULL OR ra.valid_to>now())
    AND becomuna_auth.organization_of_ref(ra.scope_id)=p_organization
    AND becomuna_auth.scope_covers(ra.scope_id,site_ref.id)
$$;

-- Whoever manages the organization announces anywhere in it. Whoever manages
-- one site announces to that site only.
CREATE FUNCTION becomuna_auth.can_announce_to_organization(p_organization uuid, p_site uuid, p_deployment uuid)
RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT becomuna_auth.actor() IS NOT NULL
    AND (p_site IS NULL OR EXISTS (SELECT 1 FROM sites s WHERE s.id = p_site AND s.owner_id = p_organization))
    AND (p_deployment IS NULL OR EXISTS (SELECT 1 FROM deployments d JOIN operations o ON o.id = d.operation_id
      WHERE d.id = p_deployment AND o.operator_id = p_organization))
    AND (coalesce(becomuna_auth.actor_covers(becomuna_auth.organization_ref(p_organization), 'manage_organization'), false)
      OR (p_site IS NOT NULL AND EXISTS (SELECT 1 FROM entity_refs ref WHERE ref.kind = 'site' AND ref.site_id = p_site
        AND becomuna_auth.actor_covers(ref.id, 'manage_organization'))))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.can_announce_to_organization(uuid, uuid, uuid) FROM PUBLIC;

-- Each person once, as a learner first, then staff, then family.
-- Learners: enrolled in the organization, in the program, or in a class at the
-- site; someone without a class yet counts at the site that delivers their
-- program. Family: their guardians with authority over learning, as for class
-- announcements. Staff: people whose role is for the place itself or for
-- something in it, and whoever works in its classes. A role for the whole
-- organization is not a role at one site or in one program.
CREATE FUNCTION becomuna_auth.organization_announcement_audience(
  p_organization uuid, p_site uuid, p_deployment uuid, p_audience text
) RETURNS TABLE(person_id uuid, part text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH programs AS MATERIALIZED (
    SELECT d.id, d.operation_id FROM deployments d JOIN operations o ON o.id = d.operation_id
    WHERE o.operator_id = p_organization AND o.status = 'active' AND d.state IN ('planned', 'active')
      AND (p_deployment IS NULL OR d.id = p_deployment)
  ), places AS MATERIALIZED (
    SELECT c.id FROM classes c JOIN programs ON programs.id = c.deployment_id
    WHERE c.state IN ('planned', 'active')
      AND (p_site IS NULL OR p_site IN (SELECT becomuna_auth.class_sites(c.id)))
  ), learners AS MATERIALIZED (
    SELECT DISTINCT e.person_id, programs.operation_id
    FROM enrollments e JOIN programs ON programs.id = e.deployment_id
    WHERE p_audience IN ('everyone', 'learners')
      AND e.state = 'active' AND (e.ends_at IS NULL OR e.ends_at > now())
      AND (p_site IS NULL
        OR EXISTS (SELECT 1 FROM class_enrollments ce JOIN places ON places.id = ce.class_id
          WHERE ce.enrollment_id = e.id AND ce.state = 'active' AND (ce.ends_at IS NULL OR ce.ends_at > now()))
        OR (p_site IN (SELECT becomuna_auth.delivery_sites(programs.id))
          AND NOT EXISTS (SELECT 1 FROM class_enrollments ce
            WHERE ce.enrollment_id = e.id AND ce.state = 'active' AND (ce.ends_at IS NULL OR ce.ends_at > now()))))
  ), staff AS (
    SELECT ra.person_id FROM role_assignments ra
    JOIN roles r ON r.id = ra.role_id AND r.code IN ('organization_administrator', 'site_leader', 'registrar', 'teacher',
      'room_facilitator', 'finance', 'safeguarding_team', 'health_staff', 'support_coordinator')
    JOIN entity_refs scope ON scope.id = ra.scope_id
    WHERE p_audience IN ('everyone', 'staff')
      AND ra.revoked_at IS NULL AND ra.valid_from <= now() AND (ra.valid_to IS NULL OR ra.valid_to > now())
      AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
      AND (p_site IS NULL OR scope.site_id = p_site
        OR (scope.kind = 'operation' AND becomuna_auth.site_runs_operation_alone(p_site, scope.operation_id)))
      AND (p_deployment IS NULL OR scope.deployment_id = p_deployment)
    UNION
    SELECT ca.person_id FROM class_staff_assignments ca JOIN places ON places.id = ca.class_id
    WHERE p_audience IN ('everyone', 'staff')
      AND ca.valid_from <= now() AND (ca.valid_to IS NULL OR ca.valid_to > now())
  ), found AS (
    SELECT l.person_id, 'learner' AS part, 1 AS place FROM learners l
    UNION ALL
    SELECT s.person_id, 'staff', 2 FROM staff s
    UNION ALL
    SELECT g, 'family', 3 FROM learners l
      CROSS JOIN LATERAL becomuna_auth.notification_guardians(l.person_id, l.operation_id, 'learning') g
  )
  SELECT DISTINCT ON (f.person_id) f.person_id, f.part
  FROM found f JOIN persons p ON p.id = f.person_id AND p.status = 'active'
  ORDER BY f.person_id, f.place
$$;
REVOKE ALL ON FUNCTION becomuna_auth.organization_announcement_audience(uuid, uuid, uuid, text) FROM PUBLIC;

-- How many people would be told now, before anything is sent. The writer is
-- never told of their own announcement.
CREATE FUNCTION becomuna_auth.announcement_reach(
  p_organization uuid, p_site uuid, p_deployment uuid, p_class uuid, p_audience text
) RETURNS TABLE(learners integer, family integer, staff integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.actor();
BEGIN
  IF p_class IS NOT NULL THEN
    IF becomuna_auth.organization_of_ref(becomuna_auth.class_ref(p_class)) IS DISTINCT FROM p_organization
      OR NOT becomuna_auth.can_announce_to_class(p_class, v_actor) THEN
      RAISE EXCEPTION 'announcement not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
    RETURN QUERY SELECT count(*) FILTER (WHERE NOT a.family)::integer, count(*) FILTER (WHERE a.family)::integer, 0
      FROM becomuna_auth.class_announcement_audience(p_class) a WHERE a.person_id <> v_actor;
    RETURN;
  END IF;
  IF NOT becomuna_auth.can_announce_to_organization(p_organization, p_site, p_deployment) THEN
    RAISE EXCEPTION 'announcement not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY SELECT count(*) FILTER (WHERE a.part = 'learner')::integer,
      count(*) FILTER (WHERE a.part = 'family')::integer, count(*) FILTER (WHERE a.part = 'staff')::integer
    FROM becomuna_auth.organization_announcement_audience(p_organization, p_site, p_deployment, p_audience) a
    WHERE a.person_id <> v_actor;
END $$;

-- Where the signed-in person may announce. Names only.
CREATE FUNCTION becomuna_auth.announcement_places(p_organization uuid, p_limit integer)
RETURNS TABLE(kind text, id uuid, name text, detail text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_all boolean := becomuna_auth.can_announce_to_organization(p_organization, NULL, NULL);
BEGIN
  IF NOT v_all AND NOT EXISTS (SELECT 1 FROM sites s WHERE s.owner_id = p_organization
      AND becomuna_auth.can_announce_to_organization(p_organization, s.id, NULL)) THEN
    RAISE EXCEPTION 'announcement not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT found.kind, found.id, found.name, found.detail FROM (
    SELECT 1 AS place, 'organization'::text AS kind, o.id, o.name, NULL::text AS detail FROM organizations o
      WHERE o.id = p_organization AND v_all
    UNION ALL
    SELECT 2, 'site', s.id, s.name, NULL FROM sites s
      WHERE s.owner_id = p_organization AND s.status = 'active'
        AND (v_all OR becomuna_auth.can_announce_to_organization(p_organization, s.id, NULL))
    UNION ALL
    SELECT 3, 'program', d.id, d.name, NULL FROM deployments d JOIN operations o ON o.id = d.operation_id
      WHERE v_all AND o.operator_id = p_organization AND o.status = 'active' AND d.state IN ('planned', 'active')
        AND (d.ends_at IS NULL OR d.ends_at > now())
    UNION ALL
    SELECT 4, 'class', c.id, c.title, d.name FROM classes c JOIN deployments d ON d.id = c.deployment_id
      JOIN operations o ON o.id = d.operation_id
      WHERE o.operator_id = p_organization AND o.status = 'active' AND c.state = 'active'
        AND (c.ends_at IS NULL OR c.ends_at > now())
        AND (v_all OR becomuna_auth.can_announce_to_class(c.id, becomuna_auth.actor()))
  ) found ORDER BY found.place, lower(found.name), found.id
  LIMIT greatest(1, least(coalesce(p_limit, 500), 501));
END $$;

-- ---------------------------------------------------------------------------
-- 2. Announcing, now or later, and taking it back
-- ---------------------------------------------------------------------------

-- Tells the audience as it is at this moment, each person once.
CREATE FUNCTION becomuna_auth.deliver_organization_announcement(p_announcement uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE a organization_announcements%ROWTYPE; v_count integer;
BEGIN
  SELECT * INTO a FROM organization_announcements WHERE id = p_announcement;
  INSERT INTO notifications(id, person_id, kind, payload, state)
  SELECT md5('organization-announcement:' || a.id::text || ':' || told.person_id::text)::uuid, told.person_id, 'announcement',
    jsonb_build_object('source', 'organization_announcement', 'organizationId', a.organization_id,
      'announcementId', a.id, 'part', told.part), 'unread'
  FROM becomuna_auth.organization_announcement_audience(a.organization_id, a.site_id, a.deployment_id, a.audience) told
  WHERE told.person_id <> a.author_person_id
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.deliver_organization_announcement(uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.deliver_class_announcement(p_announcement uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE a class_announcements%ROWTYPE; v_count integer;
BEGIN
  SELECT * INTO a FROM class_announcements WHERE id = p_announcement;
  INSERT INTO notifications(id, person_id, kind, payload, state)
  SELECT md5('class-announcement:' || a.id::text || ':' || told.person_id::text)::uuid, told.person_id, 'announcement',
    jsonb_build_object('source', 'class_announcement', 'classId', a.class_id,
      'announcementId', a.id, 'family', told.family), 'unread'
  FROM becomuna_auth.class_announcement_audience(a.class_id) told
  WHERE told.person_id <> a.author_person_id
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.deliver_class_announcement(uuid) FROM PUBLIC;

-- A set time is ahead, and at most a year away.
CREATE FUNCTION becomuna_auth.check_announcement_time(p_at timestamptz) RETURNS void
LANGUAGE plpgsql STABLE SET search_path=public, pg_temp AS $$
BEGIN
  IF p_at <= now() OR p_at > now() + interval '1 year' THEN
    RAISE EXCEPTION 'announcement time is not ahead' USING ERRCODE='check_violation';
  END IF;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.check_announcement_time(timestamptz) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.post_organization_announcement(
  p_session uuid, p_digest text, p_organization uuid, p_site uuid, p_deployment uuid, p_audience text,
  p_announcement uuid, p_title text, p_body text, p_at timestamptz
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); v_prior organization_announcements%ROWTYPE;
BEGIN
  IF NOT becomuna_auth.can_announce_to_organization(p_organization, p_site, p_deployment) THEN
    RAISE EXCEPTION 'announcement not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_announcement IS NULL OR char_length(btrim(coalesce(p_title, ''))) NOT BETWEEN 1 AND 160
    OR char_length(btrim(coalesce(p_body, ''))) NOT BETWEEN 1 AND 5000 THEN
    RAISE EXCEPTION 'invalid announcement' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_announcement::text, 0));
  SELECT * INTO v_prior FROM organization_announcements WHERE id = p_announcement;
  IF FOUND THEN
    IF v_prior.organization_id = p_organization AND v_prior.author_person_id = v_actor
      AND v_prior.site_id IS NOT DISTINCT FROM p_site AND v_prior.deployment_id IS NOT DISTINCT FROM p_deployment
      AND v_prior.audience = p_audience AND v_prior.title = btrim(p_title) AND v_prior.body = btrim(p_body)
      AND v_prior.scheduled_for IS NOT DISTINCT FROM p_at THEN
      RETURN p_announcement;
    END IF;
    RAISE EXCEPTION 'announcement replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  IF p_at IS NOT NULL THEN PERFORM becomuna_auth.check_announcement_time(p_at); END IF;
  INSERT INTO organization_announcements(id, organization_id, site_id, deployment_id, audience, author_person_id,
    title, body, scheduled_for, published_at)
  VALUES (p_announcement, p_organization, p_site, p_deployment, p_audience, v_actor, btrim(p_title), btrim(p_body),
    p_at, CASE WHEN p_at IS NULL THEN now() END);
  IF p_at IS NULL AND becomuna_auth.deliver_organization_announcement(p_announcement) = 0 THEN
    RAISE EXCEPTION 'announcement reaches nobody' USING ERRCODE='check_violation';
  END IF;
  RETURN p_announcement;
END $$;

-- As post_class_announcement, for a set time. Its published_at is that time
-- until it is announced, when it becomes the moment it was.
CREATE FUNCTION becomuna_auth.schedule_class_announcement(
  p_session uuid, p_digest text, p_class uuid, p_announcement uuid, p_title text, p_body text, p_at timestamptz
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); v_prior class_announcements%ROWTYPE;
BEGIN
  IF NOT becomuna_auth.can_announce_to_class(p_class, v_actor) THEN
    RAISE EXCEPTION 'announcement not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_announcement IS NULL OR p_at IS NULL OR char_length(btrim(coalesce(p_title, ''))) NOT BETWEEN 1 AND 160
    OR char_length(btrim(coalesce(p_body, ''))) NOT BETWEEN 1 AND 5000 THEN
    RAISE EXCEPTION 'invalid announcement' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_announcement::text, 0));
  SELECT * INTO v_prior FROM class_announcements WHERE id = p_announcement;
  IF FOUND THEN
    IF v_prior.class_id = p_class AND v_prior.author_person_id = v_actor AND v_prior.title = btrim(p_title)
      AND v_prior.body = btrim(p_body) AND v_prior.scheduled_for = p_at THEN
      RETURN p_announcement;
    END IF;
    RAISE EXCEPTION 'announcement replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  PERFORM becomuna_auth.check_announcement_time(p_at);
  INSERT INTO class_announcements(id, class_id, author_person_id, title, body, published_at, scheduled_for)
  VALUES (p_announcement, p_class, v_actor, btrim(p_title), btrim(p_body), p_at, p_at);
  RETURN p_announcement;
END $$;

-- Announces what is due. Something for an organization or class that has since
-- closed stays unannounced.
CREATE FUNCTION becomuna_auth.publish_due_announcements(p_limit integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_id uuid; v_count integer := 0;
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'Invalid announcement batch' USING ERRCODE='22023';
  END IF;
  FOR v_id IN
    SELECT a.id FROM organization_announcements a JOIN organizations o ON o.id = a.organization_id AND o.status = 'active'
    WHERE a.scheduled_for <= now() AND a.published_at IS NULL AND a.withdrawn_at IS NULL
    ORDER BY a.scheduled_for, a.id LIMIT p_limit FOR UPDATE OF a SKIP LOCKED
  LOOP
    UPDATE organization_announcements SET published_at = now() WHERE id = v_id;
    PERFORM becomuna_auth.deliver_organization_announcement(v_id);
    v_count := v_count + 1;
  END LOOP;
  FOR v_id IN
    SELECT a.id FROM class_announcements a JOIN classes c ON c.id = a.class_id AND c.state IN ('planned', 'active')
    WHERE a.scheduled_for <= now() AND a.announced_at IS NULL AND a.withdrawn_at IS NULL
    ORDER BY a.scheduled_for, a.id LIMIT p_limit - v_count FOR UPDATE OF a SKIP LOCKED
  LOOP
    UPDATE class_announcements SET announced_at = now(), published_at = now() WHERE id = v_id;
    PERFORM becomuna_auth.deliver_class_announcement(v_id);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END $$;

-- Takes it back: the notices are archived, and one still waiting never goes.
CREATE FUNCTION becomuna_auth.withdraw_organization_announcement(p_session uuid, p_digest text, p_announcement uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE a organization_announcements%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  SELECT * INTO a FROM organization_announcements WHERE id = p_announcement FOR UPDATE;
  IF a.id IS NULL OR NOT becomuna_auth.can_announce_to_organization(a.organization_id, a.site_id, a.deployment_id) THEN
    RAISE EXCEPTION 'announcement not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF a.withdrawn_at IS NULL THEN
    UPDATE organization_announcements SET withdrawn_at = now() WHERE id = a.id;
    UPDATE notifications n SET state = 'archived' WHERE n.kind = 'announcement'
      AND n.payload->>'announcementId' = a.id::text AND n.payload->>'source' = 'organization_announcement'
      AND n.state IN ('unread', 'read');
  END IF;
  RETURN a.id;
END $$;

-- ---------------------------------------------------------------------------
-- 3. Reading: the list, the report and one's own announcements
-- ---------------------------------------------------------------------------

-- The announcements someone may manage in the organization, those still waiting
-- first and then the newest. Class announcements are here too.
CREATE FUNCTION becomuna_auth.list_organization_announcements(p_organization uuid, p_limit integer, p_after uuid)
RETURNS TABLE(announcement_id uuid, kind text, place_id uuid, place_name text, audience text, title text, body text,
  author_name text, scheduled_for timestamptz, published_at timestamptz, withdrawn_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_all boolean := becomuna_auth.can_announce_to_organization(p_organization, NULL, NULL);
BEGIN
  IF NOT v_all AND NOT EXISTS (SELECT 1 FROM sites s WHERE s.owner_id = p_organization
      AND becomuna_auth.can_announce_to_organization(p_organization, s.id, NULL)) THEN
    RAISE EXCEPTION 'announcement not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN QUERY
  WITH listed AS (
    SELECT a.id, CASE WHEN a.site_id IS NOT NULL THEN 'site' WHEN a.deployment_id IS NOT NULL THEN 'program' ELSE 'organization' END AS kind,
      coalesce(a.site_id, a.deployment_id, a.organization_id) AS place_id, coalesce(s.name, d.name, o.name) AS place_name,
      a.audience, a.title, a.body, a.author_person_id, a.scheduled_for, a.published_at, a.withdrawn_at,
      coalesce(a.published_at, a.scheduled_for) AS moment
    FROM organization_announcements a JOIN organizations o ON o.id = a.organization_id
    LEFT JOIN sites s ON s.id = a.site_id LEFT JOIN deployments d ON d.id = a.deployment_id
    WHERE a.organization_id = p_organization
      AND (v_all OR becomuna_auth.can_announce_to_organization(a.organization_id, a.site_id, a.deployment_id))
    UNION ALL
    SELECT a.id, 'class', a.class_id, c.title, 'learners', a.title, a.body, a.author_person_id, a.scheduled_for,
      CASE WHEN a.scheduled_for IS NULL OR a.announced_at IS NOT NULL THEN a.published_at END, a.withdrawn_at, a.published_at
    FROM class_announcements a JOIN classes c ON c.id = a.class_id
    JOIN deployments d ON d.id = c.deployment_id JOIN operations o ON o.id = d.operation_id
    WHERE o.operator_id = p_organization AND (v_all OR becomuna_auth.can_announce_to_class(a.class_id, becomuna_auth.actor()))
  )
  SELECT l.id, l.kind, l.place_id, l.place_name, l.audience, l.title, l.body,
    concat_ws(' ', p.given_name, p.family_name), l.scheduled_for, l.published_at, l.withdrawn_at
  FROM listed l JOIN persons p ON p.id = l.author_person_id
  WHERE p_after IS NULL OR (l.moment, l.id) < (SELECT prior.moment, prior.id FROM listed prior WHERE prior.id = p_after)
  ORDER BY l.moment DESC, l.id DESC LIMIT greatest(1, least(coalesce(p_limit, 50), 101));
END $$;

-- Who may see how an announcement was received: whoever may announce there.
CREATE FUNCTION becomuna_auth.require_announcement_manager(p_announcement uuid) RETURNS timestamptz
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_withdrawn timestamptz;
BEGIN
  SELECT coalesce(a.withdrawn_at, 'infinity') INTO v_withdrawn FROM organization_announcements a
    WHERE a.id = p_announcement AND becomuna_auth.can_announce_to_organization(a.organization_id, a.site_id, a.deployment_id);
  IF NOT FOUND THEN
    SELECT coalesce(a.withdrawn_at, 'infinity') INTO v_withdrawn FROM class_announcements a
      WHERE a.id = p_announcement AND becomuna_auth.can_announce_to_class(a.class_id, becomuna_auth.actor());
  END IF;
  IF v_withdrawn IS NULL THEN
    RAISE EXCEPTION 'announcement not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN nullif(v_withdrawn, 'infinity');
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_announcement_manager(uuid) FROM PUBLIC;

-- What became of one delivery, from its record. No record: the person's own
-- choices, or no device for push, meant there was nothing to send.
CREATE FUNCTION becomuna_auth.announcement_delivery_outcome(p_delivery uuid, p_state text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT CASE
    WHEN p_delivery IS NULL THEN 'off'
    WHEN p_state = 'queued' THEN 'waiting'
    WHEN p_state = 'digested' THEN 'summary'
    WHEN p_state IN ('sent', 'accepted') THEN 'sent'
    WHEN p_state IN ('delivered', 'complained') THEN 'delivered'
    WHEN p_state = 'unconfirmed' THEN 'unknown'
    WHEN p_state IN ('failed', 'bounced') THEN 'failed'
    ELSE CASE coalesce((SELECT e.payload->>'reason' FROM domain_events e
        WHERE e.aggregate_type = 'notification_delivery' AND e.aggregate_id = p_delivery
          AND e.event_kind IN ('notification.delivery.invalidated', 'notification.push.closed')
        ORDER BY e.occurred_at DESC LIMIT 1), 'no_destination')
      WHEN 'read_in_app' THEN 'read_first' WHEN 'no_destination' THEN 'no_address' ELSE 'not_sent' END
  END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.announcement_delivery_outcome(uuid, text) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.announcement_notices(p_announcement uuid)
RETURNS TABLE(person_id uuid, part text, state text, muted boolean, email text, push text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT n.person_id, coalesce(n.payload->>'part', CASE WHEN n.payload->>'family' = 'true' THEN 'family' ELSE 'learner' END),
    n.state, becomuna_auth.notification_muted(n.person_id, n.kind, n.payload),
    becomuna_auth.announcement_delivery_outcome(mail.id, mail.state), becomuna_auth.announcement_delivery_outcome(push.id, push.state)
  FROM notifications n
  LEFT JOIN notification_deliveries mail ON mail.id = md5('notification-email:' || n.id::text)::uuid
  LEFT JOIN notification_deliveries push ON push.id = md5('notification-push:' || n.id::text)::uuid
  WHERE n.kind = 'announcement' AND n.payload->>'announcementId' = p_announcement::text
$$;
REVOKE ALL ON FUNCTION becomuna_auth.announcement_notices(uuid) FROM PUBLIC;

-- Counts only. Someone who muted the class gets the notice already read, so
-- they are never counted as having opened it. Withdrawing archives the
-- notices, so what was opened is no longer known.
CREATE FUNCTION becomuna_auth.announcement_report(p_announcement uuid)
RETURNS TABLE(told integer, learners integer, family integer, staff integer, opened integer, muted integer, email jsonb, push jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_withdrawn timestamptz := becomuna_auth.require_announcement_manager(p_announcement);
BEGIN
  RETURN QUERY
  WITH notices AS MATERIALIZED (SELECT * FROM becomuna_auth.announcement_notices(p_announcement))
  SELECT count(*)::integer, count(*) FILTER (WHERE n.part = 'learner')::integer,
    count(*) FILTER (WHERE n.part = 'family')::integer, count(*) FILTER (WHERE n.part = 'staff')::integer,
    CASE WHEN v_withdrawn IS NULL THEN count(*) FILTER (WHERE n.state <> 'unread' AND NOT n.muted)::integer END,
    count(*) FILTER (WHERE n.muted)::integer,
    (SELECT coalesce(jsonb_object_agg(x.email, x.n), '{}') FROM (SELECT m.email, count(*) AS n FROM notices m GROUP BY m.email) x),
    (SELECT coalesce(jsonb_object_agg(x.push, x.n), '{}') FROM (SELECT m.push, count(*) AS n FROM notices m GROUP BY m.push) x)
  FROM notices n;
END $$;

-- The people who were told, and what became of their email and push. Whether
-- one person opened it is not said.
CREATE FUNCTION becomuna_auth.announcement_people(p_announcement uuid, p_limit integer, p_after uuid)
RETURNS TABLE(person_id uuid, name text, part text, email text, push text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
BEGIN
  PERFORM becomuna_auth.require_announcement_manager(p_announcement);
  RETURN QUERY
  WITH listed AS MATERIALIZED (
    SELECT n.*, coalesce(p.preferred_name, p.given_name) || ' ' || p.family_name AS name,
      ROW(lower(p.family_name), lower(p.given_name), p.id) AS position
    FROM becomuna_auth.announcement_notices(p_announcement) n JOIN persons p ON p.id = n.person_id
  )
  SELECT l.person_id, l.name, l.part, l.email, l.push FROM listed l
  WHERE p_after IS NULL OR l.position > (SELECT last.position FROM listed last WHERE last.person_id = p_after)
  ORDER BY l.position LIMIT greatest(1, least(coalesce(p_limit, 50), 101));
END $$;

-- The organization announcements someone was told of, or wrote.
CREATE FUNCTION becomuna_auth.list_my_organization_announcements(p_session uuid, p_digest text, p_limit integer, p_after uuid)
RETURNS TABLE(announcement_id uuid, organization_id uuid, organization_name text, place_name text, author_person_id uuid,
  author_name text, title text, body text, published_at timestamptz, is_own boolean, notification_id uuid, unread boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_selected text := nullif(current_setting('becomuna.workspace_organization_id', true), '');
BEGIN
  RETURN QUERY
  SELECT a.id, a.organization_id, o.name, coalesce(s.name, d.name, o.name), a.author_person_id,
    concat_ws(' ', p.given_name, p.family_name), a.title, a.body, a.published_at, a.author_person_id = v_actor,
    notice.id, coalesce(notice.state = 'unread', false)
  FROM organization_announcements a JOIN organizations o ON o.id = a.organization_id
  JOIN persons p ON p.id = a.author_person_id
  LEFT JOIN sites s ON s.id = a.site_id LEFT JOIN deployments d ON d.id = a.deployment_id
  LEFT JOIN notifications notice ON notice.person_id = v_actor AND notice.kind = 'announcement'
    AND notice.id = md5('organization-announcement:' || a.id::text || ':' || v_actor::text)::uuid
  WHERE a.withdrawn_at IS NULL AND a.published_at IS NOT NULL AND (notice.id IS NOT NULL OR a.author_person_id = v_actor)
    AND (v_selected IS NULL OR a.organization_id::text = v_selected)
    AND (p_after IS NULL OR (a.published_at, a.id) <
      (SELECT prior.published_at, prior.id FROM organization_announcements prior WHERE prior.id = p_after))
  ORDER BY a.published_at DESC, a.id DESC LIMIT greatest(1, least(coalesce(p_limit, 50), 101));
END $$;

-- As 0240, without announcements that are still waiting.
CREATE OR REPLACE FUNCTION becomuna_auth.list_my_class_announcements(p_session uuid, p_digest text, p_limit integer, p_after uuid)
RETURNS TABLE(announcement_id uuid, class_id uuid, class_title text, author_person_id uuid, author_name text, title text, body text,
  published_at timestamptz, is_own boolean, notification_id uuid, unread boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY
  SELECT a.id, a.class_id, c.title, a.author_person_id, concat_ws(' ', p.given_name, p.family_name), a.title, a.body, a.published_at,
    a.author_person_id = v_actor, notice.id, coalesce(notice.state = 'unread', false)
  FROM class_announcements a JOIN classes c ON c.id = a.class_id JOIN deployments d ON d.id = c.deployment_id
  JOIN persons p ON p.id = a.author_person_id
  LEFT JOIN notifications notice ON notice.person_id = v_actor AND notice.kind = 'announcement'
    AND notice.id = md5('class-announcement:' || a.id::text || ':' || v_actor::text)::uuid
  WHERE a.withdrawn_at IS NULL AND (a.scheduled_for IS NULL OR a.announced_at IS NOT NULL)
    AND (notice.id IS NOT NULL OR a.author_person_id = v_actor)
    AND becomuna_auth.in_selected_workspace(d.operation_id)
    AND (p_after IS NULL OR (a.published_at, a.id) < (SELECT prior.published_at, prior.id FROM class_announcements prior WHERE prior.id = p_after))
  ORDER BY a.published_at DESC, a.id DESC LIMIT greatest(1, least(coalesce(p_limit, 50), 101));
END $$;

-- The announcements of a class that still wait for their time.
CREATE FUNCTION becomuna_auth.waiting_class_announcements(p_class uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT a.id FROM class_announcements a
  WHERE a.class_id = p_class AND a.scheduled_for IS NOT NULL AND a.announced_at IS NULL AND a.withdrawn_at IS NULL
    AND becomuna_auth.can_announce_to_class(p_class, becomuna_auth.actor())
$$;

-- ---------------------------------------------------------------------------
-- 4. Message templates
-- ---------------------------------------------------------------------------

-- 'manage' for whoever manages the organization, 'use' for its other staff.
CREATE FUNCTION becomuna_auth.message_template_access(p_organization uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT CASE
    WHEN becomuna_auth.actor() IS NULL THEN NULL
    WHEN becomuna_auth.can_announce_to_organization(p_organization, NULL, NULL) THEN 'manage'
    WHEN EXISTS (SELECT 1 FROM becomuna_auth.private_message_staff(p_organization, becomuna_auth.actor())) THEN 'use'
  END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.message_template_access(uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.list_message_templates(p_organization uuid, p_limit integer)
RETURNS TABLE(template_id uuid, name text, title text, body text, shared boolean, can_change boolean, updated_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_access text := becomuna_auth.message_template_access(p_organization); v_actor uuid := becomuna_auth.actor();
BEGIN
  IF v_access IS NULL THEN RAISE EXCEPTION 'templates unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  RETURN QUERY
  SELECT t.id, t.name, t.title, t.body, t.owner_person_id IS NULL,
    t.owner_person_id IS NOT NULL OR v_access = 'manage', t.updated_at
  FROM message_templates t
  WHERE t.organization_id = p_organization AND t.removed_at IS NULL
    AND (t.owner_person_id IS NULL OR t.owner_person_id = v_actor)
  ORDER BY lower(t.name), t.id LIMIT greatest(1, least(coalesce(p_limit, 200), 201));
END $$;

-- Adds a template, or replaces the text of an existing one. A shared template
-- belongs to whoever manages the organization; anyone on staff keeps their own.
CREATE FUNCTION becomuna_auth.save_message_template(
  p_session uuid, p_digest text, p_organization uuid, p_template uuid, p_new boolean, p_shared boolean, p_name text, p_title text, p_body text
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_access text := becomuna_auth.message_template_access(p_organization); v_owner uuid; v_prior message_templates%ROWTYPE;
BEGIN
  IF v_access IS NULL OR (p_shared AND v_access <> 'manage') THEN
    RAISE EXCEPTION 'templates unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_template IS NULL OR p_shared IS NULL OR char_length(btrim(coalesce(p_name, ''))) NOT BETWEEN 1 AND 80
    OR char_length(btrim(coalesce(p_title, ''))) NOT BETWEEN 1 AND 120
    OR char_length(btrim(coalesce(p_body, ''))) NOT BETWEEN 1 AND 4000 THEN
    RAISE EXCEPTION 'invalid template' USING ERRCODE='check_violation';
  END IF;
  v_owner := CASE WHEN p_shared THEN NULL ELSE v_actor END;
  PERFORM pg_advisory_xact_lock(hashtextextended('message-templates:' || p_organization::text, 0));
  SELECT * INTO v_prior FROM message_templates WHERE id = p_template;
  IF NOT FOUND THEN
    IF NOT p_new THEN RAISE EXCEPTION 'templates unavailable' USING ERRCODE='insufficient_privilege'; END IF;
    IF (SELECT count(*) FROM message_templates t WHERE t.organization_id = p_organization AND t.removed_at IS NULL
        AND t.owner_person_id IS NOT DISTINCT FROM v_owner) >= 100 THEN
      RAISE EXCEPTION 'too many templates' USING ERRCODE='check_violation';
    END IF;
    INSERT INTO message_templates(id, organization_id, owner_person_id, name, title, body, updated_by)
    VALUES (p_template, p_organization, v_owner, btrim(p_name), btrim(p_title), btrim(p_body), v_actor);
    RETURN p_template;
  END IF;
  IF v_prior.organization_id <> p_organization OR v_prior.owner_person_id IS DISTINCT FROM v_owner OR v_prior.removed_at IS NOT NULL THEN
    RAISE EXCEPTION 'templates unavailable' USING ERRCODE='insufficient_privilege';
  END IF;
  IF p_new THEN
    IF v_prior.name = btrim(p_name) AND v_prior.title = btrim(p_title) AND v_prior.body = btrim(p_body) THEN RETURN p_template; END IF;
    RAISE EXCEPTION 'template replay mismatch' USING ERRCODE='unique_violation';
  END IF;
  UPDATE message_templates SET name = btrim(p_name), title = btrim(p_title), body = btrim(p_body),
    updated_by = v_actor, updated_at = now() WHERE id = p_template;
  RETURN p_template;
END $$;

CREATE FUNCTION becomuna_auth.remove_message_template(p_session uuid, p_digest text, p_organization uuid, p_template uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
  v_access text := becomuna_auth.message_template_access(p_organization);
BEGIN
  UPDATE message_templates t SET removed_at = coalesce(t.removed_at, now()), updated_by = v_actor
  WHERE t.id = p_template AND t.organization_id = p_organization AND v_access IS NOT NULL
    AND (t.owner_person_id = v_actor OR (t.owner_person_id IS NULL AND v_access = 'manage'));
  IF NOT FOUND THEN RAISE EXCEPTION 'templates unavailable' USING ERRCODE='insufficient_privilege'; END IF;
  RETURN p_template;
END $$;

-- ---------------------------------------------------------------------------
-- 5. Follow-up reminders
-- ---------------------------------------------------------------------------

-- Each person hears once about each event.
CREATE FUNCTION becomuna_auth.issue_follow_up_reminders(p_limit integer) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public, pg_temp AS $$
DECLARE v_count integer;
BEGIN
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 1000 THEN
    RAISE EXCEPTION 'Invalid reminder batch' USING ERRCODE='22023';
  END IF;
  INSERT INTO notifications(id, person_id, kind, payload, state)
  WITH starting AS MATERIALIZED (
    -- The first session, or the start on the class when none is scheduled.
    SELECT c.id AS class_id, coalesce(first.starts_at, c.starts_at) AS starts_at
    FROM classes c JOIN deployments d ON d.id = c.deployment_id AND d.state IN ('planned', 'active')
    LEFT JOIN LATERAL (SELECT min(ev.starts_at) AS starts_at FROM class_sessions cs
      JOIN calendar_events ev ON ev.id = cs.event_id AND ev.state <> 'cancelled'
      WHERE cs.class_id = c.id AND cs.state <> 'cancelled') first ON true
    WHERE c.state IN ('planned', 'active')
  ), due AS (
    SELECT 'class-starting:' || s.class_id::text || ':' || extract(epoch FROM s.starts_at)::text AS key,
      ce.person_id, ce.operation_id, jsonb_build_object('source', 'class_starting', 'classId', s.class_id,
        'startsAt', to_char(s.starts_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')) AS payload
    FROM starting s JOIN class_enrollments ce ON ce.class_id = s.class_id AND ce.state = 'active'
      AND (ce.ends_at IS NULL OR ce.ends_at > now())
    WHERE s.starts_at > now() + interval '2 days' AND s.starts_at <= now() + interval '7 days'
    UNION ALL
    -- The registrar asked for more information three days ago, and the
    -- application still waits for the answer.
    SELECT 'application-waiting:' || item.id::text, a.person_id, d.operation_id,
      jsonb_build_object('source', 'application_waiting', 'applicationId', a.id, 'deploymentId', d.id, 'requestId', item.id)
    FROM admission_application_review_items item
    JOIN applications a ON a.id = item.application_id AND a.state = 'draft'
    JOIN deployments d ON d.id = a.deployment_id AND d.state = 'active' AND (d.ends_at IS NULL OR d.ends_at > now())
    WHERE item.item_kind = 'information_request' AND item.state = 'open'
      AND item.created_at <= now() - interval '3 days' AND item.created_at > now() - interval '30 days'
    UNION ALL
    SELECT 'offer-ending:' || offer.id::text || ':' || extract(epoch FROM offer.expires_at)::text, a.person_id, d.operation_id,
      jsonb_build_object('source', 'offer_ending', 'applicationId', a.id, 'deploymentId', d.id, 'offerId', offer.id,
        'endsAt', to_char(offer.expires_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"'))
    FROM admission_offers offer JOIN admission_decisions decision ON decision.id = offer.decision_id
    JOIN applications a ON a.id = decision.application_id JOIN deployments d ON d.id = a.deployment_id
    WHERE offer.state = 'pending' AND offer.expires_at > now() AND offer.expires_at <= now() + interval '3 days'
      -- An offer made with little time left was only just announced.
      AND offer.created_at <= now() - interval '1 day'
  )
  SELECT told.id, told.recipient, 'reminder', told.payload || jsonb_build_object('family', told.recipient <> told.person_id), 'unread'
  FROM (SELECT md5(due.key || ':' || recipient::text)::uuid AS id, recipient, due.person_id, due.payload
    FROM due CROSS JOIN LATERAL becomuna_auth.notification_learner_and_guardians(due.person_id, due.operation_id) recipient) told
  JOIN persons p ON p.id = told.recipient AND p.status = 'active'
  WHERE NOT EXISTS (SELECT 1 FROM notifications n WHERE n.id = told.id)
  ORDER BY told.id LIMIT p_limit
  ON CONFLICT (id) DO NOTHING;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;

-- ---------------------------------------------------------------------------
-- 6. Notification vocabulary (the SDK must agree)
-- ---------------------------------------------------------------------------

-- As 0268 with the new notices.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event'='account.sign_in.new_device' THEN 'New sign-in to your account'
    WHEN p_kind='other' AND p_payload->>'event'='account.sessions.revoked_by_administrator' THEN 'Signed out by an administrator'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN CASE p_payload->>'context'
      WHEN 'appointment' THEN 'Upcoming appointment'
      WHEN 'class_session' THEN 'Upcoming class session'
      WHEN 'study_group' THEN 'Upcoming study group session'
      WHEN 'organization_event' THEN 'Upcoming event' END
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'Assignment due tomorrow'
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'Your teacher reopened an assignment'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN CASE p_payload->>'stage'
      WHEN 'ending' THEN 'Launch approval ending soon'
      WHEN 'ended' THEN 'Launch approval ended'
      WHEN 'withdrawn' THEN 'Launch approval withdrawn' END
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN CASE p_payload->>'stage'
      WHEN 'expiring' THEN 'Site document expiring soon'
      WHEN 'expired' THEN 'Site document expired' END
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'New message'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'Message reported'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'New class announcement'
    WHEN p_kind='announcement' AND p_payload->>'source'='organization_announcement' THEN 'New announcement'
    WHEN p_kind='reminder' AND p_payload->>'source'='class_starting' THEN 'Your class starts soon'
    WHEN p_kind='reminder' AND p_payload->>'source'='application_waiting' THEN 'Your application still needs information'
    WHEN p_kind='reminder' AND p_payload->>'source'='offer_ending' THEN 'Your offer ends soon'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' AND p_payload->>'stage'='overdue' THEN 'Safety alert still waiting'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' AND p_payload->>'stage'='unattended' THEN 'Safety alert not answered'
    WHEN p_kind='safety' AND p_payload->>'source'='safety_alert' THEN 'Safety alert needs attention'
    WHEN p_kind='safety' AND p_payload->>'source'='organization_alert' THEN 'Urgent notice'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' AND p_payload->>'stage'='overdue' THEN 'Safety report still waiting'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' AND p_payload->>'stage'='unattended' THEN 'Safety report not taken up'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' THEN 'New safety report to review'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.fulfilled' THEN 'Purchase complete'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.refunded' THEN 'Refund issued'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN CASE p_payload->>'context'||'.'||(p_payload->>'change')
        WHEN 'appointment.rescheduled' THEN 'Appointment rescheduled'
        WHEN 'appointment.cancelled' THEN 'Appointment cancelled'
        WHEN 'class_session.rescheduled' THEN 'Class session rescheduled'
        WHEN 'class_session.cancelled' THEN 'Class session cancelled'
        WHEN 'study_group.scheduled' THEN 'Study group session scheduled'
        WHEN 'study_group.rescheduled' THEN 'Study group session rescheduled'
        WHEN 'study_group.cancelled' THEN 'Study group session cancelled'
        WHEN 'organization_event.rescheduled' THEN 'Event rescheduled'
        WHEN 'organization_event.cancelled' THEN 'Event cancelled'
        WHEN 'organization_event.invited' THEN 'Event invitation' END
      WHEN 'conference.class.clash' THEN 'Class clashes with your conference'
      WHEN 'study_group.invited' THEN 'Study group invitation'
      WHEN 'study_group.permission.requested' THEN 'Your permission is needed for a study group'
      WHEN 'study_group.permission.granted' THEN 'You can take part in a study group'
      WHEN 'attendance.excuse.reviewed' THEN CASE p_payload->>'decision'
        WHEN 'approved' THEN 'Absence excuse approved'
        WHEN 'denied' THEN 'Absence excuse declined' END
      WHEN 'attendance.notice.acknowledged' THEN 'Absence notice acknowledged'
      WHEN 'attendance.absence.recorded' THEN 'Absence recorded'
      WHEN 'attendance.letter.sent' THEN 'Attendance letter'
      WHEN 'enrollment.changed' THEN CASE p_payload->>'state'
        WHEN 'active' THEN 'Enrollment confirmed'
        WHEN 'withdrawn' THEN 'Enrollment withdrawn'
        WHEN 'transferred' THEN 'Enrollment transferred'
        WHEN 'completed' THEN 'Enrollment completed'
        WHEN 'cancelled' THEN 'Enrollment cancelled' END
      WHEN 'class.seat.offered' THEN 'A class seat is being held'
      WHEN 'admission.application.submitted' THEN 'New application to review'
      WHEN 'admission.decided' THEN 'Admission decision'
      WHEN 'admission.offer.responded' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Admission offer accepted'
        WHEN 'declined' THEN 'Admission offer declined' END
      WHEN 'admission.offer.changed' THEN CASE p_payload->>'state'
        WHEN 'expired' THEN 'Admission offer expired'
        WHEN 'withdrawn' THEN 'Admission offer withdrawn' END
      WHEN 'admission.information.requested' THEN 'More information needed for an application'
      WHEN 'requirement.changed' THEN CASE p_payload->>'state'
        WHEN 'satisfied' THEN 'Program requirement met'
        WHEN 'waived' THEN 'Program requirement waived'
        WHEN 'cancelled' THEN 'Program requirement removed'
        WHEN 'expired' THEN 'Program requirement expired' END
      WHEN 'assessment.scorer.appointed' THEN 'You were asked to score an assessment'
      WHEN 'assessment.access.granted' THEN 'An assessment is open to you'
      WHEN 'health.update.submitted' THEN CASE p_payload->>'stage'
        WHEN 'overdue' THEN 'Health update still waiting'
        WHEN 'unattended' THEN 'Health update not reviewed'
        ELSE 'Health update to review' END
      WHEN 'health.update.reviewed' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Health update accepted'
        WHEN 'returned' THEN 'Health update returned' END
      WHEN 'health.visit.recorded' THEN 'Health visit recorded'
      WHEN 'support.referral.submitted' THEN CASE p_payload->>'stage'
        WHEN 'overdue' THEN 'Support referral still waiting'
        WHEN 'unattended' THEN 'Support referral not taken up'
        ELSE 'New support referral' END
      WHEN 'support.referral.answered' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Support referral accepted'
        WHEN 'declined' THEN 'Support referral declined'
        WHEN 'completed' THEN 'Support referral completed' END
      WHEN 'custody.release.requested' THEN CASE p_payload->>'stage'
        WHEN 'overdue' THEN 'Custody hold request still waiting'
        WHEN 'unattended' THEN 'Custody hold request not reviewed'
        ELSE 'Custody hold request to review' END
      WHEN 'custody.release.decided' THEN CASE p_payload->>'state'
        WHEN 'approved' THEN 'Custody hold lifted'
        WHEN 'declined' THEN 'Custody hold kept' END
      END
    WHEN p_kind='academic' THEN CASE p_payload->>'source'
      WHEN 'report_card' THEN CASE p_payload->>'event'
        WHEN 'published' THEN 'Report card published'
        WHEN 'corrected' THEN 'Report card corrected' END
      WHEN 'learning_credential' THEN CASE p_payload->>'event'
        WHEN 'issued' THEN 'Credential issued'
        WHEN 'reissued' THEN 'Credential replaced'
        WHEN 'revoked' THEN 'Credential revoked' END
      WHEN 'grade' THEN CASE p_payload->>'event'
        WHEN 'feedback' THEN 'New feedback'
        WHEN 'missing' THEN 'Missing work'
        WHEN 'corrected' THEN 'Grade updated'
        WHEN 'released' THEN CASE WHEN p_payload->>'hasFeedback'='true'
          THEN 'Grade and feedback released' ELSE 'Grade released' END
        END
      END
  END
$function$;

-- As 0268 with the new notices.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_class(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event' IN (
      'account.sign_in.new_device','account.sessions.revoked_by_administrator')
      THEN 'security'
    WHEN p_kind='academic' AND p_payload->>'source'='grade' THEN
      CASE WHEN p_payload->>'event'='missing' THEN 'action_required' ELSE 'activity' END
    WHEN p_kind='academic' AND p_payload->>'source' IN ('report_card','learning_credential')
      THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'action_required'
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'action_required'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'activity'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'action_required'
    WHEN p_kind='announcement' AND p_payload->>'source' IN ('class_announcement','organization_announcement') THEN 'activity'
    WHEN p_kind='reminder' AND p_payload->>'source' IN ('class_starting','application_waiting','offer_ending') THEN 'action_required'
    WHEN p_kind='safety' AND p_payload->>'source' IN ('organization_alert','safety_alert','safeguarding_report') THEN 'emergency'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN 'action_required'
      WHEN 'conference.class.clash' THEN 'action_required'
      WHEN 'study_group.invited' THEN 'action_required'
      WHEN 'study_group.permission.requested' THEN 'action_required'
      WHEN 'study_group.permission.granted' THEN 'action_required'
      WHEN 'attendance.absence.recorded' THEN 'action_required'
      WHEN 'attendance.letter.sent' THEN 'transactional'
      WHEN 'attendance.excuse.reviewed' THEN 'transactional'
      WHEN 'attendance.notice.acknowledged' THEN 'transactional'
      WHEN 'enrollment.changed' THEN 'transactional'
      WHEN 'purchase.fulfilled' THEN 'transactional'
      WHEN 'purchase.refunded' THEN 'transactional'
      WHEN 'class.seat.offered' THEN 'action_required'
      WHEN 'admission.application.submitted' THEN 'action_required'
      WHEN 'admission.decided' THEN 'transactional'
      WHEN 'admission.offer.responded' THEN 'action_required'
      WHEN 'admission.offer.changed' THEN 'transactional'
      WHEN 'admission.information.requested' THEN 'action_required'
      WHEN 'requirement.changed' THEN 'transactional'
      WHEN 'assessment.scorer.appointed' THEN 'action_required'
      WHEN 'assessment.access.granted' THEN 'action_required'
      WHEN 'health.update.submitted' THEN 'action_required'
      WHEN 'health.visit.recorded' THEN 'action_required'
      WHEN 'support.referral.submitted' THEN 'action_required'
      WHEN 'custody.release.requested' THEN 'action_required'
      WHEN 'health.update.reviewed' THEN 'transactional'
      WHEN 'support.referral.answered' THEN 'transactional'
      WHEN 'custody.release.decided' THEN 'transactional'
      END
  END
$function$;

-- As 0268 with the new notices.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_purpose(p_kind text, p_payload jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO 'pg_catalog', 'pg_temp'
AS $function$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source'='work_reopened' THEN 'learning'
    WHEN p_kind='reminder' AND p_payload->>'source'='launch_approval' THEN 'schedule'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'schedule'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('calendar.event.changed','conference.class.clash') THEN 'schedule'
    WHEN p_kind='message' AND p_payload->>'source' IN ('private_class_message','private_message','safety_alert_reply') THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event'='message.reported' THEN 'communications'
    WHEN p_kind='announcement' AND p_payload->>'source' IN ('class_announcement','organization_announcement') THEN 'communications'
    WHEN p_kind='reminder' AND p_payload->>'source' IN ('class_starting','application_waiting','offer_ending') THEN 'learning'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('purchase.fulfilled','purchase.refunded') THEN 'purchases'
    WHEN p_kind='workflow' AND p_payload->>'event' IN (
      'attendance.excuse.reviewed','attendance.notice.acknowledged',
      'attendance.absence.recorded','attendance.letter.sent','enrollment.changed',
      'class.seat.offered','admission.application.submitted','admission.decided','admission.offer.responded',
      'admission.offer.changed','admission.information.requested','requirement.changed',
      'assessment.scorer.appointed','assessment.access.granted',
      'health.update.submitted','health.update.reviewed','health.visit.recorded',
      'support.referral.submitted','support.referral.answered',
      'custody.release.requested','custody.release.decided',
      'study_group.invited','study_group.permission.requested','study_group.permission.granted') THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source' IN (
      'report_card','learning_credential','grade') THEN 'learning'
  END
$function$;

-- As 0249, and an organization's announcement names the organization.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_alert_text(p_notification uuid,p_channel text)
RETURNS TABLE(title text,preview text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT becomuna_auth.notification_email_title(n.kind,n.payload)
      ||COALESCE(' from '||becomuna_auth.alert_line(NULLIF(source.person_name,'Participant'),80),''),
    CASE WHEN EXISTS (SELECT 1 FROM public.communication_preferences cp
      WHERE cp.person_id=n.person_id AND cp.channel=p_channel
        AND cp.purpose='previews' AND cp.state='opted_in')
    THEN becomuna_auth.alert_line(source.body,140) END
  FROM public.notifications n
  LEFT JOIN LATERAL (
    SELECT becomuna_auth.thread_person_name(t.id,m.sender_id) AS person_name,m.body
    FROM public.communication_messages m
    JOIN public.communication_threads t ON t.id=m.thread_id AND t.thread_kind='private'
    JOIN public.entity_refs scope ON scope.id=t.scope_id
    JOIN public.communication_participants own ON own.thread_id=t.id AND own.person_id=n.person_id
      AND own.valid_from<=now() AND own.revoked_at IS NULL
    WHERE n.kind='message' AND n.payload->>'source' IN ('private_message','private_class_message')
      AND m.id::text=n.payload->>'messageId' AND t.id::text=n.payload->>'threadId'
      AND m.hidden_at IS NULL AND m.sender_id<>n.person_id
      AND NOT becomuna_auth.private_thread_blocked(t.id,n.person_id)
      -- A class conversation opens only while both people are in the class.
      AND (scope.class_id IS NULL OR (t.state='open'
        AND becomuna_auth.class_message_active(scope.class_id)
        AND becomuna_auth.class_message_relationship(
          scope.class_id,n.person_id,m.sender_id,t.guardian_authority_id)))
    UNION ALL
    SELECT concat_ws(' ',author.given_name,author.family_name),a.title
    FROM public.class_announcements a JOIN public.persons author ON author.id=a.author_person_id
    WHERE n.kind='announcement' AND n.payload->>'source'='class_announcement'
      AND a.id::text=n.payload->>'announcementId' AND a.withdrawn_at IS NULL
    UNION ALL
    SELECT o.name,a.title
    FROM public.organization_announcements a JOIN public.organizations o ON o.id=a.organization_id
    WHERE n.kind='announcement' AND n.payload->>'source'='organization_announcement'
      AND a.id::text=n.payload->>'announcementId' AND a.withdrawn_at IS NULL
  ) source ON true
  WHERE n.id=p_notification
$$;

REVOKE ALL ON FUNCTION becomuna_auth.announcement_reach(uuid, uuid, uuid, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.announcement_places(uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.post_organization_announcement(uuid, text, uuid, uuid, uuid, text, uuid, text, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.schedule_class_announcement(uuid, text, uuid, uuid, text, text, timestamptz) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.withdraw_organization_announcement(uuid, text, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_organization_announcements(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.announcement_report(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.announcement_people(uuid, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_my_organization_announcements(uuid, text, integer, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.waiting_class_announcements(uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.list_message_templates(uuid, integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.save_message_template(uuid, text, uuid, uuid, boolean, boolean, text, text, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.remove_message_template(uuid, text, uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.publish_due_announcements(integer) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.issue_follow_up_reminders(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.announcement_reach(uuid, uuid, uuid, uuid, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.announcement_places(uuid, integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.post_organization_announcement(uuid, text, uuid, uuid, uuid, text, uuid, text, text, timestamptz) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.schedule_class_announcement(uuid, text, uuid, uuid, text, text, timestamptz) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.withdraw_organization_announcement(uuid, text, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_organization_announcements(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.announcement_report(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.announcement_people(uuid, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_my_organization_announcements(uuid, text, integer, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.waiting_class_announcements(uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.list_message_templates(uuid, integer) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.save_message_template(uuid, text, uuid, uuid, boolean, boolean, text, text, text) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.remove_message_template(uuid, text, uuid, uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.publish_due_announcements(integer) TO becomuna_communications_worker, becomuna_api_email;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_follow_up_reminders(integer) TO becomuna_communications_worker, becomuna_api_email;
