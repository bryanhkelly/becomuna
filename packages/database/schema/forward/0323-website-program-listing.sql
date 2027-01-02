-- 0323 Website program listing. The published website and its previews list the
-- same programs, and a program stays listed while nobody can enter it.
--
-- Until now the published website kept its own older query: it left out every
-- program people apply for or ask a place in, and showed a program by invitation
-- as open to anyone. It now resolves its website and reads the one listing that
-- the editor and the previews read. That listing holds every program announced to
-- the public, except one by invitation, with those open today first; the way in,
-- or that it is closed, comes from public_program_steps.
--
-- Registration that staff opened and then closed still counts as announced, as
-- registration whose closing date has passed already did. Registration saved as
-- closed without ever opening does not. Cancelling the class, ending it, taking
-- the program page down or retiring the offering still takes the program away.
-- Changes no stored row.

-- 1. Announced ------------------------------------------------------------------

-- Closing registration sets its closing time to that moment, so a window that
-- was open before then has an earlier opening time.
CREATE FUNCTION becomuna_auth.registration_was_open(p_state text, p_opens timestamptz, p_closes timestamptz)
RETURNS boolean LANGUAGE sql STABLE SET search_path=public, pg_temp AS $$
  SELECT p_state = 'closed' AND p_opens < p_closes AND p_closes <= now()
$$;
REVOKE ALL ON FUNCTION becomuna_auth.registration_was_open(text,timestamptz,timestamptz) FROM PUBLIC, becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.deployment_announced(p_deployment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM deployments d
    JOIN operations op ON op.id = d.operation_id AND op.status = 'active'
    JOIN offering_versions ov ON ov.id = d.offering_version_id AND ov.state = 'published'
    JOIN offerings f ON f.id = ov.offering_id AND f.status = 'available'
    WHERE d.id = p_deployment AND d.state = 'active' AND (d.ends_at IS NULL OR d.ends_at > now())
      AND (EXISTS (SELECT 1 FROM registration_windows w JOIN classes c ON c.id = w.class_id
          WHERE w.deployment_id = d.id AND w.audience = 'open' AND (w.state = 'open' OR becomuna_auth.registration_was_open(w.state, w.opens_at, w.closes_at))
            AND c.state = 'active' AND (c.ends_at IS NULL OR c.ends_at > now()))
        OR (becomuna_auth.deployment_takes_applications(d.id)
          AND (EXISTS (SELECT 1 FROM program_version_releases r WHERE r.program_version_id = ov.program_version_id AND r.page_live AND r.registration_open)
            OR (becomuna_auth.registration_policy(d.id) IS NOT NULL
              AND NOT EXISTS (SELECT 1 FROM program_version_releases r WHERE r.program_version_id = ov.program_version_id))))
        -- Its page says that it is by invitation.
        OR (becomuna_auth.registration_policy(d.id) = 'invitation' AND EXISTS (SELECT 1 FROM program_version_releases r
          WHERE r.program_version_id = ov.program_version_id AND r.page_live AND r.registration_open))))
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.program_next_step(p_deployment uuid, p_person uuid)
RETURNS TABLE (policy text, step text, opens_at timestamptz, closes_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
#variable_conflict use_column
DECLARE
  dep deployments%ROWTYPE; win record; aw application_windows%ROWTYPE;
  v_may boolean; v_paid boolean; v_application text; v_offer boolean; v_applies boolean;
BEGIN
  SELECT d.* INTO dep FROM deployments d JOIN operations o ON o.id = d.operation_id AND o.status = 'active'
  WHERE d.id = p_deployment AND d.state = 'active' AND (d.ends_at IS NULL OR d.ends_at > now());
  policy := becomuna_auth.registration_policy(p_deployment);
  IF dep.id IS NULL THEN step := 'closed'; RETURN NEXT; RETURN; END IF;
  SELECT * INTO aw FROM application_windows w WHERE w.deployment_id = dep.id;
  -- Classes open to this rule. Without a rule, only those open to anyone.
  SELECT count(*) FILTER (WHERE w.opens_at <= now() AND (w.closes_at IS NULL OR w.closes_at > now())) > 0 AS open,
    CASE WHEN bool_or(w.closes_at IS NULL) FILTER (WHERE w.opens_at <= now()) THEN NULL
      ELSE max(w.closes_at) FILTER (WHERE w.opens_at <= now() AND w.closes_at > now()) END AS closes,
    min(w.opens_at) FILTER (WHERE w.opens_at > now()) AS next,
    max(w.closes_at) FILTER (WHERE w.closes_at <= now()) AS closed INTO win
  FROM registration_windows w JOIN classes c ON c.id = w.class_id AND c.state = 'active' AND (c.ends_at IS NULL OR c.ends_at > now())
  WHERE w.deployment_id = dep.id
    AND (w.state = 'open' OR becomuna_auth.registration_was_open(w.state, w.opens_at, w.closes_at)) AND (w.audience = 'open' OR (w.audience = 'invited' AND policy IS NOT NULL AND policy <> 'open'));
  -- Without a rule: whoever was admitted chooses a class, others apply where
  -- applications are taken, and everyone else registers.
  v_applies := becomuna_auth.deployment_applications_open(dep.id) OR (policy IS NULL
    AND NOT becomuna_auth.deployment_applications_closed(dep.id) AND EXISTS (SELECT 1 FROM offering_versions ov
      WHERE ov.id = dep.offering_version_id AND ov.configuration->>'creditEligible' = 'true'));
  v_may := CASE WHEN policy IS NULL THEN NOT v_applies OR (p_person IS NOT NULL
      AND (becomuna_auth.in_program(p_person, dep.id) OR becomuna_auth.program_entry_offer(p_person, dep.id) IS NOT NULL))
    WHEN p_person IS NULL THEN policy = 'open'
    ELSE becomuna_auth.program_entry_refusal(p_person, dep.id, NULL) IS NULL END;
  IF v_may THEN
    SELECT NOT EXISTS (SELECT 1 FROM prices pr WHERE pr.offering_version_id = dep.offering_version_id AND pr.amount > 0
        AND pr.valid_from <= now() AND (pr.valid_to IS NULL OR pr.valid_to > now()))
      OR (p_person IS NOT NULL AND EXISTS (SELECT 1 FROM entitlements e JOIN operations o ON o.id = dep.operation_id
        WHERE e.offering_version_id = dep.offering_version_id AND e.state = 'active' AND e.valid_from <= now()
          AND (e.valid_to IS NULL OR e.valid_to > now()) AND (e.person_id = p_person OR e.organization_id = o.operator_id))) INTO v_paid;
    opens_at := win.next;
    closes_at := CASE WHEN win.open THEN win.closes ELSE win.closed END;
    step := CASE WHEN win.open AND NOT v_paid THEN 'purchase'
      WHEN win.open AND NOT becomuna_auth.deployment_open_seat(dep.id) THEN 'join_waitlist'
      WHEN win.open THEN 'register'
      WHEN win.next IS NOT NULL THEN 'wait_until_open'
      WHEN win.closed IS NOT NULL THEN 'closed'
      ELSE 'wait_for_class' END;
    RETURN NEXT; RETURN;
  END IF;
  IF p_person IS NOT NULL THEN
    SELECT a.state INTO v_application FROM applications a WHERE a.deployment_id = dep.id AND a.person_id = p_person
      AND a.state IN ('draft', 'submitted', 'under_review') ORDER BY a.created_at DESC, a.id DESC LIMIT 1;
    SELECT EXISTS (SELECT 1 FROM applications a JOIN admission_decisions y ON y.application_id = a.id JOIN admission_offers f ON f.decision_id = y.id
      WHERE a.deployment_id = dep.id AND a.person_id = p_person AND a.state = 'decided' AND f.state = 'pending'
        AND (f.expires_at IS NULL OR f.expires_at > now())) INTO v_offer;
    IF v_offer THEN step := 'answer_offer'; RETURN NEXT; RETURN; END IF;
    IF v_application IN ('submitted', 'under_review') THEN step := 'wait_for_decision'; RETURN NEXT; RETURN; END IF;
  END IF;
  IF policy = 'invitation' THEN
    step := CASE WHEN p_person IS NOT NULL AND becomuna_auth.my_open_invitation(dep.id) IS NOT NULL
      THEN 'accept_invitation' ELSE 'needs_invitation' END;
    RETURN NEXT; RETURN;
  END IF;
  opens_at := CASE WHEN aw.opens_at > now() THEN aw.opens_at END;
  closes_at := aw.closes_at;
  step := CASE WHEN v_applies OR v_application = 'draft'
      THEN CASE WHEN policy = 'approval' THEN 'ask_for_place' ELSE 'apply' END
    WHEN aw.opens_at > now() THEN 'wait_until_open' ELSE 'closed' END;
  RETURN NEXT;
END $$;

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
          'registrationClosesAt', x.closes_at,
          'registrationOpen', x.open_windows > 0, 'registrationOpensAt', x.next_opens_at,
          'takesApplications', x.takes_applications, 'applicationsOpen', x.applications_open,
          'applicationsOpenAt', x.applications_open_at, 'applicationsCloseAt', x.applications_close_at,
          'timeZone', x.time_zone) ORDER BY x.starts_at NULLS LAST, x.organization_name, x.id)
        FROM (
          SELECT d.id, org.name AS organization_name, d.starts_at, d.ends_at,
                 CASE WHEN w.open_windows > 0 THEN w.closes_at ELSE dates.last_closed_at END AS closes_at,
                 COALESCE(w.open_windows, 0) AS open_windows, dates.next_opens_at,
                 v_settings.admission IS NOT DISTINCT FROM 'application' AS takes_applications,
                 becomuna_auth.deployment_applications_open(d.id) AS applications_open,
                 aw.opens_at AS applications_open_at, aw.closes_at AS applications_close_at,
                 becomuna_auth.school_office_timezone(d.operation_id) AS time_zone,
                 COALESCE((SELECT jsonb_agg(s.name ORDER BY s.name) FROM becomuna_auth.delivery_sites(d.id) ds(site_id)
                             JOIN sites s ON s.id = ds.site_id AND s.status = 'active'), '[]'::jsonb) AS site_names
            FROM offering_versions ov
            JOIN offerings f ON f.id = ov.offering_id AND f.status = 'available'
            JOIN deployments d ON d.offering_version_id = ov.id AND d.state = 'active'
             AND (d.ends_at IS NULL OR d.ends_at > now())
            JOIN operations op ON op.id = d.operation_id AND op.status = 'active'
            JOIN organizations org ON org.id = op.operator_id AND org.status = 'active'
            LEFT JOIN LATERAL (
              SELECT count(*) AS open_windows, CASE WHEN bool_or(c.closes_at IS NULL) THEN NULL ELSE max(c.closes_at) END AS closes_at
                FROM registration_windows c
               WHERE c.deployment_id = d.id AND c.state = 'open' AND c.audience = 'open'
                 AND c.opens_at <= now() AND (c.closes_at IS NULL OR c.closes_at > now())
              HAVING count(*) > 0
            ) w ON true
            LEFT JOIN LATERAL (
              SELECT min(c.opens_at) FILTER (WHERE c.opens_at > now()) AS next_opens_at,
                     max(c.closes_at) FILTER (WHERE c.closes_at <= now()) AS last_closed_at
                FROM registration_windows c
               WHERE c.deployment_id = d.id AND c.audience = 'open'
                 AND (c.state = 'open' OR becomuna_auth.registration_was_open(c.state, c.opens_at, c.closes_at))
            ) dates ON true
            LEFT JOIN application_windows aw ON aw.deployment_id = d.id
            LEFT JOIN program_version_settings v_settings ON v_settings.program_version_id = ov.program_version_id
           WHERE ov.program_version_id = v.id AND ov.state = 'published'
             AND (w.open_windows > 0 OR becomuna_auth.deployment_announced(d.id))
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

-- 2. Websites -------------------------------------------------------------------

CREATE OR REPLACE FUNCTION becomuna_auth.website_open_offerings(
  p_organization uuid, p_operation uuid, p_site uuid, p_limit integer
) RETURNS TABLE(
  deployment_id uuid, title text, description text, credit_eligible boolean,
  starts_at timestamptz, ends_at timestamptz, registration_closes_at timestamptz,
  prices jsonb
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT d.id,o.title,pv.description,COALESCE((ov.configuration->>'creditEligible')::boolean,false),
  d.starts_at,d.ends_at,
  -- Applying comes first where a program takes applications.
  CASE WHEN applying.open
    THEN (SELECT aw.closes_at FROM application_windows aw WHERE aw.deployment_id=d.id) ELSE rw.closes_at END,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('amount',pr.amount::text,'currency',pr.currency,'validTo',pr.valid_to)
     ORDER BY pr.amount,pr.id)
   FROM prices pr WHERE pr.offering_version_id=ov.id
     AND pr.valid_from<=now() AND (pr.valid_to IS NULL OR pr.valid_to>now())),'[]'::jsonb)
 FROM organizations org
 JOIN operations op ON op.operator_id=org.id AND op.status='active'
 JOIN deployments d ON d.operation_id=op.id AND d.state='active' AND (d.ends_at IS NULL OR d.ends_at>now())
 JOIN offering_versions ov ON ov.id=d.offering_version_id AND ov.state='published'
 JOIN offerings o ON o.id=ov.offering_id AND o.status='available'
 JOIN programs pg ON pg.id=o.program_id AND pg.status='active'
 JOIN program_versions pv ON pv.id=ov.program_version_id
 CROSS JOIN LATERAL (SELECT coalesce(becomuna_auth.registration_policy(d.id),'open') AS policy) rule
 CROSS JOIN LATERAL (SELECT becomuna_auth.deployment_applications_open(d.id) AS open) applying
 LEFT JOIN LATERAL (
  SELECT count(*) AS open_windows, CASE WHEN bool_or(x.closes_at IS NULL) THEN NULL ELSE max(x.closes_at) END AS closes_at
  FROM registration_windows x
  LEFT JOIN classes c ON c.id=x.class_id
  WHERE x.deployment_id=d.id AND x.state='open' AND x.audience='open'
    AND x.opens_at<=now() AND (x.closes_at IS NULL OR x.closes_at>now())
    AND (x.class_id IS NULL OR (c.state='active' AND (c.ends_at IS NULL OR c.ends_at>now())))
  HAVING count(*)>0
 ) rw ON rule.policy='open'
 WHERE org.id=p_organization AND org.status='active'
   AND rule.policy<>'invitation'
   AND (rw.open_windows>0 OR applying.open OR becomuna_auth.deployment_announced(d.id))
   AND (
     (p_operation IS NOT NULL AND op.id=p_operation)
     OR (p_operation IS NULL AND p_site IS NOT NULL AND EXISTS (
       SELECT 1 FROM operation_sites os
       WHERE os.site_id=p_site AND os.operation_id=op.id
         AND os.valid_from<=now() AND (os.valid_to IS NULL OR os.valid_to>now())
     ))
   )
 -- What a visitor can act on today comes first and is never crowded out.
 ORDER BY (coalesce(rw.open_windows,0)>0 OR applying.open) DESC,d.starts_at NULLS LAST,o.title,d.id
 LIMIT least(greatest(coalesce(p_limit,24),1),48)
$$;

-- The website represents its bound operation, or every operation currently
-- serving its bound site, exactly as its previews do.
CREATE OR REPLACE FUNCTION becomuna_auth.public_website_offerings(p_hostname text, p_limit integer)
RETURNS TABLE(
  deployment_id uuid, title text, description text, credit_eligible boolean,
  starts_at timestamptz, ends_at timestamptz, registration_closes_at timestamptz,
  prices jsonb
)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_owner uuid; v_operation uuid; v_site uuid;
BEGIN
  SELECT w.owner_id, er.operation_id, er.site_id INTO v_owner, v_operation, v_site
  FROM website_domains wd
  JOIN websites w ON w.id=wd.website_id AND w.status='active'
  JOIN website_bindings b ON b.website_id=w.id
  JOIN entity_refs er ON er.id=b.entity_id
  WHERE wd.hostname=lower(p_hostname) AND wd.state='active'
    AND EXISTS(SELECT 1 FROM website_publications p JOIN website_revisions r ON r.id=p.website_revision_id
      WHERE p.website_id=w.id AND p.withdrawn_at IS NULL AND r.state='published')
  ORDER BY er.operation_id NULLS LAST, er.site_id NULLS LAST LIMIT 1;
  IF v_owner IS NULL THEN RETURN; END IF;
  RETURN QUERY SELECT * FROM becomuna_auth.website_open_offerings(v_owner, v_operation, v_site, p_limit);
END $$;

-- The button on a website leads to the program's page. It still does after
-- registration closes, when the page says so, instead of asking to sign in.
CREATE OR REPLACE FUNCTION becomuna_auth.public_deployment_program(p_deployment uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT f.program_id FROM deployments d JOIN offering_versions ov ON ov.id = d.offering_version_id JOIN offerings f ON f.id = ov.offering_id
  WHERE d.id = p_deployment AND (
    EXISTS (SELECT 1 FROM becomuna_auth.program_public_deployments(f.program_id) x WHERE x.deployment_id = d.id)
    OR (becomuna_auth.deployment_announced(d.id) AND becomuna_auth.public_program_page(f.program_id) IS NOT NULL))
$$;
