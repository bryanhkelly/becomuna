-- Candidate only. Migration allocation, approved renderer contract and
-- pre-publication validation are required before enabling this projection.
-- A public request cannot supply a class, code, owner or item selection.
CREATE FUNCTION becomuna_auth.resolve_public_website_class_actions(
  p_hostname text, p_publication uuid, p_revision uuid
) RETURNS TABLE(item_id text, code text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  WITH publication AS (
    SELECT p.website_id, wr.content, w.owner_id
    FROM becomuna_auth.ws06_resolve_public_website(p_hostname) p
    JOIN websites w ON w.id=p.website_id
    JOIN website_revisions wr ON wr.id=p.revision_id AND wr.website_id=w.id
    WHERE p.publication_id=p_publication AND p.revision_id=p_revision
  ), entries AS (
    SELECT p.website_id,p.owner_id,e.value AS entry
    FROM publication p
    CROSS JOIN LATERAL jsonb_array_elements(
      CASE WHEN jsonb_typeof(p.content->'registrationActions')='array'
        THEN CASE WHEN jsonb_array_length(p.content->'registrationActions')<=200
          THEN p.content->'registrationActions' ELSE '[]'::jsonb END
        ELSE '[]'::jsonb END
    ) e
  ), refs AS (
    SELECT e.website_id,e.owner_id,e.entry->>'itemId' AS item_id,
      e.entry->>'classId' AS class_id,e.entry->>'code' AS code
    FROM entries e
    WHERE jsonb_typeof(e.entry)='object'
      AND jsonb_typeof(e.entry->'itemId')='string'
      AND jsonb_typeof(e.entry->'classId')='string'
      AND jsonb_typeof(e.entry->'code')='string'
      AND (e.entry->>'itemId') COLLATE "C" ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
      AND length(e.entry->>'itemId')<=128
      AND (e.entry->>'code') COLLATE "C" ~ '^[A-Za-z0-9_-]{6,80}$'
  ), unique_refs AS (
    SELECT r.*,count(*) OVER (PARTITION BY r.item_id) AS item_count,
      count(*) OVER (PARTITION BY r.code) AS code_count
    FROM refs r
  )
  SELECT r.item_id,l.code
  FROM unique_refs r
  JOIN website_go_links l ON l.owner_id=r.owner_id AND l.code=r.code
  JOIN classes c ON c.id=l.class_id AND c.id::text=r.class_id
  JOIN deployments d ON d.id=c.deployment_id
  JOIN operations op ON op.id=d.operation_id AND op.operator_id=r.owner_id
  JOIN offering_versions ov ON ov.id=d.offering_version_id AND ov.state='published'
  JOIN offerings o ON o.id=ov.offering_id AND o.status='available'
  JOIN program_versions pv ON pv.id=ov.program_version_id AND pv.state='published'
  JOIN programs pr ON pr.id=pv.program_id AND pr.status='active'
  WHERE r.item_count=1 AND r.code_count=1
    AND l.state='active' AND l.starts_at<=now()
    AND (l.expires_at IS NULL OR l.expires_at>now())
    AND becomuna_auth.managed_go_target_available(l.owner_id,l.site_id,l.class_id)
    AND EXISTS (
      SELECT 1 FROM website_bindings wb
      JOIN entity_refs er ON er.id=wb.entity_id AND er.kind='site'
      JOIN sites s ON s.id=er.site_id AND s.owner_id=r.owner_id AND s.status='active'
      JOIN deployment_sites ds ON ds.site_id=s.id AND ds.deployment_id=d.id
      JOIN operation_sites os ON os.site_id=s.id AND os.operation_id=op.id
      WHERE wb.website_id=r.website_id
        AND os.valid_from<=now() AND (os.valid_to IS NULL OR os.valid_to>now())
    )
    AND EXISTS (
      SELECT 1 FROM registration_windows rw
      WHERE rw.deployment_id=d.id AND rw.class_id=c.id
        AND rw.state='open' AND rw.audience='open' AND rw.opens_at<=now()
        AND (rw.closes_at IS NULL OR rw.closes_at>now())
    )
  ORDER BY r.item_id
$$;
REVOKE ALL ON FUNCTION becomuna_auth.resolve_public_website_class_actions(text,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.resolve_public_website_class_actions(text,uuid,uuid) TO becomuna_app;
