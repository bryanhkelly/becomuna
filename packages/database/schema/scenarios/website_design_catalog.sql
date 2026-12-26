-- 0176 Website design catalog. The pinned release's eleven design packs are
-- published templates from the first build, each from the trusted release
-- and filed under its own code, beside the original seven. The integration
-- test covers listing them and a repeated install replaying. Rolled back.
\set ON_ERROR_STOP on
BEGIN;

DO $$
DECLARE
  codes text[] := ARRAY['atlas','bright','campus','classic','commons','community',
    'focus','folio','heritage','modern','summit'];
BEGIN
  IF (SELECT array_agg(t.code ORDER BY t.code)
      FROM website_templates t JOIN website_template_versions v ON v.template_id = t.id
      WHERE v.state = 'published' AND v.contract->>'kind' = 'becomuna-website-pack/v2')
     IS DISTINCT FROM codes THEN
    RAISE EXCEPTION 'the design catalog is not the eleven pinned packs';
  END IF;
  IF EXISTS (
    SELECT 1 FROM website_template_versions v
    WHERE v.state = 'published'
      AND v.contract->>'kind' = 'becomuna-website-pack/v2'
      AND (NOT becomuna_auth.ws06_trusted_template_release(v.contract)
        OR v.contract->'release'->>'version' <> '1.20.0')
  ) THEN
    RAISE EXCEPTION 'a seeded design pack is not from the trusted 1.20.0 release';
  END IF;
  IF EXISTS (
    SELECT 1 FROM website_templates t JOIN website_template_versions v ON v.template_id = t.id
    WHERE t.code <> v.contract->'pack'->>'id' AND v.contract->>'kind' = 'becomuna-website-pack/v2'
  ) THEN
    RAISE EXCEPTION 'a design pack is filed under another code';
  END IF;
  -- The original seven templates are still there.
  IF (SELECT count(*) FROM website_templates WHERE code IN ('community-center','licensed-school',
      'learning-program','adult-learning','older-adult-learning','virtual-site','interest-event')) <> 7 THEN
    RAISE EXCEPTION 'the original templates changed';
  END IF;
END $$;

ROLLBACK;
\echo 'website design catalog passed (rolled back)'
