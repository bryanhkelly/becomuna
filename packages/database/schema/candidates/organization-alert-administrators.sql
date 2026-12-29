-- Unregistered candidate for a later coordinated forward migration.
-- An alert to one site also reaches the administrators responsible for it.
--
-- 0140 told only people whose role is at or below the site, so an
-- administrator of the whole organization, often the sender, was left out.
-- Anyone whose current role manages the organization over that site is now
-- told too. An alert to the whole organization already reached everyone.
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
    -- Learners enrolled in the organization's classes (under the site).
    SELECT DISTINCT ce.person_id FROM public.class_enrollments ce
    JOIN public.entity_refs class_ref ON class_ref.class_id=ce.class_id AND class_ref.kind='class'
    WHERE ce.state='active' AND ce.starts_at<=now()
      AND (ce.ends_at IS NULL OR ce.ends_at>now())
      AND becomuna_auth.organization_of_ref(class_ref.id)=p_organization
      AND (p_site IS NULL OR EXISTS (
        SELECT 1 FROM public.entity_refs site_ref
        WHERE site_ref.site_id=p_site AND site_ref.kind='site'
          AND becomuna_auth.scope_covers(site_ref.id,class_ref.id)))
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
