-- Requires migration 0105-public-organization-events.
-- A published website discloses only published, public, scheduled or cancelled
-- organization events of an operation it represents. Drafts, member and invited
-- events, completed events, personal calendars, other organizations and
-- unpublished websites never appear.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO organizations(id,name,status) VALUES
  ('f9800000-0000-4000-8000-000000000001','Public events fixture','active'),
  ('f9800000-0000-4000-8000-000000000002','Foreign events fixture','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f9800000-0000-4000-8000-000000000003','Fixture','Publisher','active');
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
  ('f9800000-0000-4000-8000-000000000004','Public events hall','physical','UTC','active','f9800000-0000-4000-8000-000000000001'),
  ('f9800000-0000-4000-8000-000000000005','Foreign hall','physical','UTC','active','f9800000-0000-4000-8000-000000000002');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES
  ('f9800000-0000-4000-8000-000000000006','f9800000-0000-4000-8000-000000000001','Public events operation','community_learning','active'),
  ('f9800000-0000-4000-8000-000000000007','f9800000-0000-4000-8000-000000000002','Foreign operation','community_learning','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
  ('f9800000-0000-4000-8000-000000000008','f9800000-0000-4000-8000-000000000006','f9800000-0000-4000-8000-000000000004',now()-interval '1 day'),
  ('f9800000-0000-4000-8000-000000000009','f9800000-0000-4000-8000-000000000007','f9800000-0000-4000-8000-000000000005',now()-interval '1 day');
INSERT INTO entity_refs(id,site_id,kind) VALUES
  ('f9800000-0000-4000-8000-000000000010','f9800000-0000-4000-8000-000000000004','site'),
  ('f9800000-0000-4000-8000-000000000011','f9800000-0000-4000-8000-000000000005','site');

-- Website template and brand shared by the fixture websites.
INSERT INTO website_templates(id,code,name) VALUES ('f9800000-0000-4000-8000-000000000012','fixture-public-events','Fixture template');
INSERT INTO website_template_versions(id,template_id,revision,contract,state) VALUES ('f9800000-0000-4000-8000-000000000013','f9800000-0000-4000-8000-000000000012',1,'{}','published');
INSERT INTO brands(id,owner_id,name) VALUES ('f9800000-0000-4000-8000-000000000014','f9800000-0000-4000-8000-000000000001','Fixture brand');
INSERT INTO brand_versions(id,brand_id,revision,tokens,state) VALUES ('f9800000-0000-4000-8000-000000000015','f9800000-0000-4000-8000-000000000014',1,'{}','published');

-- Websites: the organization's published site, its unpublished draft site,
-- and the foreign organization's published site.
INSERT INTO websites(id,owner_id,name,status) VALUES
  ('f9800000-0000-4000-8000-000000000020','f9800000-0000-4000-8000-000000000001','Published site','active'),
  ('f9800000-0000-4000-8000-000000000021','f9800000-0000-4000-8000-000000000001','Unpublished site','active'),
  ('f9800000-0000-4000-8000-000000000022','f9800000-0000-4000-8000-000000000002','Foreign site','active');
INSERT INTO website_bindings(id,website_id,entity_id) VALUES
  ('f9800000-0000-4000-8000-000000000023','f9800000-0000-4000-8000-000000000020','f9800000-0000-4000-8000-000000000010'),
  ('f9800000-0000-4000-8000-000000000024','f9800000-0000-4000-8000-000000000021','f9800000-0000-4000-8000-000000000010'),
  ('f9800000-0000-4000-8000-000000000025','f9800000-0000-4000-8000-000000000022','f9800000-0000-4000-8000-000000000011');
INSERT INTO website_domains(id,website_id,hostname,state,verified_at) VALUES
  ('f9800000-0000-4000-8000-000000000026','f9800000-0000-4000-8000-000000000020','public-events.invalid','active',now()),
  ('f9800000-0000-4000-8000-000000000027','f9800000-0000-4000-8000-000000000021','draft-events.invalid','active',now()),
  ('f9800000-0000-4000-8000-000000000028','f9800000-0000-4000-8000-000000000022','foreign-events.invalid','active',now());
INSERT INTO website_revisions(id,website_id,revision,template_version_id,brand_version_id,content,state) VALUES
  ('f9800000-0000-4000-8000-000000000029','f9800000-0000-4000-8000-000000000020',1,'f9800000-0000-4000-8000-000000000013','f9800000-0000-4000-8000-000000000015','{}','published'),
  ('f9800000-0000-4000-8000-000000000030','f9800000-0000-4000-8000-000000000021',1,'f9800000-0000-4000-8000-000000000013','f9800000-0000-4000-8000-000000000015','{}','draft'),
  ('f9800000-0000-4000-8000-000000000031','f9800000-0000-4000-8000-000000000022',1,'f9800000-0000-4000-8000-000000000013','f9800000-0000-4000-8000-000000000015','{}','published');
INSERT INTO website_publications(id,website_revision_id,published_by,published_at,website_id) VALUES
  ('f9800000-0000-4000-8000-000000000032','f9800000-0000-4000-8000-000000000029','f9800000-0000-4000-8000-000000000003',now(),'f9800000-0000-4000-8000-000000000020'),
  ('f9800000-0000-4000-8000-000000000033','f9800000-0000-4000-8000-000000000031','f9800000-0000-4000-8000-000000000003',now(),'f9800000-0000-4000-8000-000000000022');
-- This site has no launch approval, so publishing closed its connected domain.
UPDATE website_domains SET state='active' WHERE id IN ('f9800000-0000-4000-8000-000000000026','f9800000-0000-4000-8000-000000000027','f9800000-0000-4000-8000-000000000028');

INSERT INTO calendars(id,operation_id,name,timezone,owner_person_id) VALUES
  ('f9800000-0000-4000-8000-000000000040','f9800000-0000-4000-8000-000000000006','Operation calendar','UTC',NULL),
  ('f9800000-0000-4000-8000-000000000041','f9800000-0000-4000-8000-000000000006','Personal calendar','UTC','f9800000-0000-4000-8000-000000000003'),
  ('f9800000-0000-4000-8000-000000000042','f9800000-0000-4000-8000-000000000007','Foreign calendar','UTC',NULL);

-- Events, by the suffix of their id (interest events add 100; the public
-- reads return the interest event id):
--   51 public upcoming (listed)    52 public cancelled (read only)
--   53 public past (read only)     54 draft    55 members    56 invited
--   57 completed    58 personal calendar    59 foreign organization
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
SELECT ('f9800000-0000-4000-8000-0000000000' || n)::uuid,
  CASE n WHEN 58 THEN 'f9800000-0000-4000-8000-000000000041'::uuid
         WHEN 59 THEN 'f9800000-0000-4000-8000-000000000042'::uuid
         ELSE 'f9800000-0000-4000-8000-000000000040'::uuid END,
  'Event ' || n, 'community_event',
  CASE WHEN n IN (53,57) THEN now()-interval '2 days' ELSE now()+interval '2 days' END,
  CASE WHEN n IN (53,57) THEN now()-interval '2 days'+interval '1 hour' ELSE now()+interval '2 days'+interval '1 hour' END,
  CASE n WHEN 52 THEN 'cancelled' WHEN 57 THEN 'completed' ELSE 'scheduled' END
FROM generate_series(51,59) n;
INSERT INTO interest_events(id,event_id,title,purpose,visibility,publication_state,site_id)
SELECT ('f9800000-0000-4000-8000-0000000001' || n)::uuid, ('f9800000-0000-4000-8000-0000000000' || n)::uuid,
  'Event ' || n, 'community',
  CASE n WHEN 55 THEN 'members' WHEN 56 THEN 'invited' ELSE 'public' END,
  CASE n WHEN 54 THEN 'draft' ELSE 'published' END,
  CASE n WHEN 59 THEN 'f9800000-0000-4000-8000-000000000005'::uuid ELSE 'f9800000-0000-4000-8000-000000000004'::uuid END
FROM generate_series(51,59) n;

SET LOCAL ROLE becomuna_app;
DO $$
DECLARE listed uuid[]; readable integer[]; n integer;
BEGIN
  SELECT coalesce(array_agg(event_id ORDER BY event_id), '{}') INTO listed
  FROM becomuna_auth.public_website_events('PUBLIC-EVENTS.invalid', 48);
  IF listed <> ARRAY['f9800000-0000-4000-8000-000000000151'::uuid] THEN
    RAISE EXCEPTION 'public event list disclosed %', listed;
  END IF;

  SELECT coalesce(array_agg(g.i ORDER BY g.i), '{}') INTO readable
  FROM generate_series(51,59) AS g(i)
  WHERE EXISTS (SELECT 1 FROM becomuna_auth.public_website_event('public-events.invalid',
    ('f9800000-0000-4000-8000-0000000001' || g.i)::uuid));
  IF readable::text <> '{51,52,53}' THEN
    RAISE EXCEPTION 'public event reads disclosed events %', readable;
  END IF;

  SELECT count(*) INTO n FROM becomuna_auth.public_website_events('draft-events.invalid', 48);
  IF n <> 0 THEN RAISE EXCEPTION 'an unpublished website listed % events', n; END IF;
  SELECT count(*) INTO n FROM becomuna_auth.public_website_event('draft-events.invalid', 'f9800000-0000-4000-8000-000000000151');
  IF n <> 0 THEN RAISE EXCEPTION 'an unpublished website disclosed an event'; END IF;

  SELECT count(*) INTO n FROM becomuna_auth.public_website_event('foreign-events.invalid', 'f9800000-0000-4000-8000-000000000151');
  IF n <> 0 THEN RAISE EXCEPTION 'a foreign website disclosed another organization''s event'; END IF;
  SELECT count(*) INTO n FROM becomuna_auth.public_website_events('foreign-events.invalid', 48)
  WHERE event_id <> 'f9800000-0000-4000-8000-000000000159';
  IF n <> 0 THEN RAISE EXCEPTION 'a foreign website listed another organization''s events'; END IF;
  SELECT count(*) INTO n FROM becomuna_auth.public_website_events('foreign-events.invalid', 48);
  IF n <> 1 THEN RAISE EXCEPTION 'a foreign website did not list its own public event'; END IF;

  SELECT count(*) INTO n FROM becomuna_auth.public_website_events('unknown-host.invalid', 48);
  IF n <> 0 THEN RAISE EXCEPTION 'an unknown hostname listed events'; END IF;
END $$;
RESET ROLE;

DO $$ BEGIN
  IF has_function_privilege('public', 'becomuna_auth.public_website_event_rows(text)', 'EXECUTE') THEN
    RAISE EXCEPTION 'the unfiltered public event rows are executable by PUBLIC';
  END IF;
END $$;

ROLLBACK;
