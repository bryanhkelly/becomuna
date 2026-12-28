-- Program sites acceptance on the synthetic core fixture: a site where the
-- program's classes meet stays on its list. Commands run as the restricted
-- application role. Rolls back. The HTTP suite covers everything else that
-- program-sites-and-requests adds.
\set ON_ERROR_STOP on
BEGIN;
DO $guard$
BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'program sites acceptance requires a disposable test database';
  END IF;
END $guard$;

-- Prerequisites: someone who may offer programs, a second site the operation
-- runs, and a room at each.
CREATE TEMP TABLE site_fixture(person_id uuid, session_id uuid, hall uuid, annex uuid, event_id uuid);
DO $prepare$
DECLARE
  person uuid := gen_random_uuid(); acct uuid := gen_random_uuid(); self_grant uuid := gen_random_uuid();
  sess uuid := gen_random_uuid(); role_id uuid := gen_random_uuid(); perm uuid; scope uuid;
  hall uuid := '00000000-0000-4000-8000-000000000003'; annex uuid := gen_random_uuid();
  room uuid := gen_random_uuid(); event uuid := gen_random_uuid(); calendar uuid := gen_random_uuid();
  op uuid := '00000000-0000-4000-8000-000000000004'; cls uuid := '00000000-0000-4000-8000-000000000010';
BEGIN
  INSERT INTO persons(id, given_name, family_name, status) VALUES (person, 'Synthetic', 'Planner', 'active');
  INSERT INTO roles(id, code, name) VALUES (role_id, 'sites_' || role_id, 'Program sites acceptance');
  INSERT INTO permissions(id, code) VALUES (gen_random_uuid(), 'write_catalog') ON CONFLICT DO NOTHING;
  SELECT p.id INTO STRICT perm FROM permissions p WHERE p.code = 'write_catalog';
  INSERT INTO role_permissions(id, role_id, permission_id) VALUES (gen_random_uuid(), role_id, perm);
  SELECT e.id INTO scope FROM entity_refs e WHERE e.operation_id = op AND e.kind = 'operation';
  IF scope IS NULL THEN
    scope := gen_random_uuid();
    INSERT INTO entity_refs(id, operation_id, kind) VALUES (scope, op, 'operation');
  END IF;
  INSERT INTO role_assignments(id, person_id, role_id, scope_id, valid_from)
  VALUES (gen_random_uuid(), person, role_id, scope, now() - interval '1 hour');
  INSERT INTO accounts(id, status) VALUES (acct, 'active');
  INSERT INTO account_person_grants(id, account_id, person_id, grant_kind, valid_from)
  VALUES (self_grant, acct, person, 'self', now() - interval '1 hour');
  INSERT INTO auth_sessions(id, account_id, token_digest, expires_at, actor_person_id, self_grant_id,
    authenticated_at, last_activity_at, authentication_method)
  VALUES (sess, acct, 'site-planner', now() + interval '1 hour', person, self_grant,
    now() - interval '1 minute', now(), 'password');
  INSERT INTO auth_session_contexts(id, session_id, account_id, represented_person_id, representation_grant_id,
    mode, grant_kind, valid_from)
  VALUES (gen_random_uuid(), sess, acct, person, self_grant, 'self', 'self', now() - interval '1 minute');
  INSERT INTO sites(id, name, kind, timezone, status, owner_id)
  SELECT annex, 'Annex', 'physical', s.timezone, 'active', s.owner_id FROM sites s WHERE s.id = hall;
  INSERT INTO operation_sites(id, operation_id, site_id, valid_from)
  VALUES (gen_random_uuid(), op, annex, now() - interval '1 day');
  INSERT INTO spaces(id, site_id, name, kind, status) VALUES (room, hall, 'Room 1', 'classroom', 'active');
  INSERT INTO calendars(id, operation_id, name, timezone) VALUES (calendar, op, 'Site check', 'UTC');
  INSERT INTO calendar_events(id, calendar_id, title, kind, starts_at, ends_at, state)
  VALUES (event, calendar, 'Class', 'instruction', now() + interval '1 day', now() + interval '25 hours', 'scheduled');
  INSERT INTO class_sessions(id, class_id, delivery_mode, event_id, state)
  SELECT gen_random_uuid(), c.id, c.delivery_mode, event, 'scheduled' FROM classes c WHERE c.id = cls;
  INSERT INTO resource_reservations(id, event_id, space_id, starts_at, ends_at, state)
  VALUES (gen_random_uuid(), event, room, now() + interval '1 day', now() + interval '25 hours', 'confirmed');
  INSERT INTO site_fixture VALUES (person, sess, hall, annex, event);
END $prepare$;
GRANT SELECT ON site_fixture TO becomuna_app;

CREATE FUNCTION pg_temp.replace_sites(VARIADIC p_sites uuid[]) RETURNS text
LANGUAGE plpgsql AS $$
DECLARE f site_fixture%ROWTYPE;
BEGIN
  SELECT * INTO f FROM site_fixture;
  PERFORM set_config('becomuna.actor_person_id', f.person_id::text, true);
  PERFORM becomuna_auth.replace_delivery_sites(
    f.session_id, 'site-planner', '00000000-0000-4000-8000-000000000009', p_sites);
  RETURN 'saved';
EXCEPTION WHEN check_violation THEN RETURN SQLERRM;
END $$;

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.workspace_organization_id', '00000000-0000-4000-8000-000000000001', true),
       set_config('becomuna.workspace_operation_ids', '00000000-0000-4000-8000-000000000004', true),
       set_config('becomuna.workspace_organization_wide', 'false', true) \gset scope_
DO $in_use$
DECLARE f site_fixture%ROWTYPE;
BEGIN
  SELECT * INTO f FROM site_fixture;
  IF pg_temp.replace_sites(f.hall, f.annex) <> 'saved' THEN RAISE EXCEPTION 'both sites were refused'; END IF;
  IF pg_temp.replace_sites(f.annex) NOT LIKE '%site you left out%' THEN
    RAISE EXCEPTION 'a site where a class meets was left out';
  END IF;
  IF (SELECT array_agg(c.site_id) FROM becomuna_auth.deployment_site_choices('00000000-0000-4000-8000-000000000009') c
       WHERE c.in_use) <> ARRAY[f.hall] THEN
    RAISE EXCEPTION 'the site in use is not marked';
  END IF;
END $in_use$;
RESET ROLE;
UPDATE class_sessions cs SET state = 'cancelled' FROM classes c
 WHERE c.id = cs.class_id AND c.deployment_id = '00000000-0000-4000-8000-000000000009';
SET LOCAL ROLE becomuna_app;
DO $moved$
DECLARE f site_fixture%ROWTYPE;
BEGIN
  SELECT * INTO f FROM site_fixture;
  IF pg_temp.replace_sites(f.annex) <> 'saved' THEN
    RAISE EXCEPTION 'a site whose sessions are cancelled cannot be left out';
  END IF;
END $moved$;
\echo 'program sites acceptance passed'
ROLLBACK;
