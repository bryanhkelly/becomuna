-- Safeguarding, health and support staff are staff in Messages (product-owner
-- directed, December 28). Registered after 0240-message-inbox; changes the
-- existing staff contact projection, so release first.
--
-- They write to other staff and receive messages from them. Someone who also
-- holds another staff role stays listed under that one, so a family never
-- learns from Messages that a teacher is on the safeguarding team.
CREATE OR REPLACE FUNCTION becomuna_auth.private_message_staff(p_organization uuid, p_person uuid)
RETURNS TABLE(person_id uuid, code text, scope_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT ra.person_id, r.code, ra.scope_id
  FROM role_assignments ra
  JOIN roles r ON r.id = ra.role_id
  JOIN persons p ON p.id = ra.person_id AND p.status = 'active'
  WHERE (p_person IS NULL OR ra.person_id = p_person)
    AND (r.code IN ('organization_administrator', 'site_leader', 'registrar', 'teacher',
        'room_facilitator', 'partner_administrator')
      OR (r.code IN ('safeguarding_team', 'health_staff', 'support_coordinator')
        AND NOT EXISTS (SELECT 1 FROM role_assignments other JOIN roles o ON o.id = other.role_id
          WHERE other.person_id = ra.person_id
            AND o.code IN ('organization_administrator', 'site_leader', 'registrar', 'teacher',
              'room_facilitator', 'partner_administrator')
            AND other.revoked_at IS NULL AND other.valid_from <= now() AND (other.valid_to IS NULL OR other.valid_to > now())
            AND becomuna_auth.organization_of_ref(other.scope_id) = p_organization)))
    AND ra.revoked_at IS NULL AND ra.valid_from <= now() AND (ra.valid_to IS NULL OR ra.valid_to > now())
    AND becomuna_auth.organization_of_ref(ra.scope_id) = p_organization
    AND (becomuna_auth.private_message_adult(p_organization, ra.person_id)
      OR NOT EXISTS (SELECT 1 FROM becomuna_auth.private_message_learning(p_organization, ra.person_id)))
$$;
