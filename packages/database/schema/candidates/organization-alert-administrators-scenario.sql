-- An alert to one site reaches that site and the administrators above it.
-- Rehearses the unregistered candidate; everything here rolls back.
\set ON_ERROR_STOP on
BEGIN;
\ir organization-alert-administrators.sql
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('fc000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Alert school','active'),(pg_temp.k(2),'Other school','active');
INSERT INTO sites(id,owner_id,name,kind,timezone,status)
  VALUES (pg_temp.k(3),pg_temp.k(1),'Alert school','physical','UTC','active'),(pg_temp.k(4),pg_temp.k(1),'Second site','physical','UTC','active');
INSERT INTO entity_refs(id,organization_id,kind) SELECT pg_temp.k(100+n),pg_temp.k(n),'organization' FROM generate_series(1,2) n
  WHERE NOT EXISTS (SELECT 1 FROM entity_refs e WHERE e.organization_id=pg_temp.k(n) AND e.kind='organization');
INSERT INTO entity_refs(id,site_id,kind) SELECT pg_temp.k(100+n),pg_temp.k(n),'site' FROM generate_series(3,4) n
  WHERE NOT EXISTS (SELECT 1 FROM entity_refs e WHERE e.site_id=pg_temp.k(n) AND e.kind='site');
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(n),name,'Fixture','active'
  FROM (VALUES (10,'Administrator'),(11,'Site staff'),(12,'Other site staff'),(13,'Organization teacher'),
    (14,'Former administrator'),(15,'Outside administrator'),(16,'Administrator guardian')) v(n,name);
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
  VALUES (pg_temp.k(20),pg_temp.k(16),pg_temp.k(10),'{"learning":true}',pg_temp.k(10),now()-interval '1 hour');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from,revoked_at)
  SELECT gen_random_uuid(),pg_temp.k(person),
    CASE role WHEN 'admin' THEN becomuna_auth.staff_role('organization_administrator','organization')
      ELSE becomuna_auth.staff_role('teacher','site') END,
    (SELECT e.id FROM entity_refs e WHERE (e.kind='organization' AND e.organization_id=pg_temp.k(scope))
      OR (e.kind='site' AND e.site_id=pg_temp.k(scope))),
    now()-interval '1 hour', CASE WHEN revoked THEN now()-interval '1 minute' END
  FROM (VALUES (10,'admin',1,false),(11,'staff',3,false),(12,'staff',4,false),(13,'staff',1,false),
    (14,'admin',1,true),(15,'admin',2,false)) v(person,role,scope,revoked);
INSERT INTO accounts(id,status) VALUES (pg_temp.k(30),'active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
  VALUES (pg_temp.k(31),pg_temp.k(30),pg_temp.k(10),'self',now()-interval '1 hour');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  VALUES (pg_temp.k(32),pg_temp.k(30),'fixture-alert-administrator',now()+interval '1 hour',pg_temp.k(10),pg_temp.k(31),now()-interval '1 minute',now(),'password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  VALUES (pg_temp.k(33),pg_temp.k(32),pg_temp.k(30),pg_temp.k(10),pg_temp.k(31),'self','self',now()-interval '1 minute');

DO $$
DECLARE told uuid[];
BEGIN
  PERFORM set_config('becomuna.actor_person_id',pg_temp.k(10)::text,true);
  SET LOCAL ROLE becomuna_app;
  BEGIN
    PERFORM 1 FROM becomuna_auth.organization_alert_audience(NULL,NULL);
    RAISE EXCEPTION 'application role read the alert audience';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
  -- One site: its staff and the current administrator above it, once each.
  PERFORM becomuna_auth.send_organization_alert(pg_temp.k(32),'fixture-alert-administrator',
    pg_temp.k(1),pg_temp.k(3),pg_temp.k(40),'Closed','The site is closed.');
  SELECT array_agg(person_id ORDER BY person_id) INTO told FROM notifications
    WHERE kind='safety' AND payload->>'alertId'=pg_temp.k(40)::text;
  IF told IS DISTINCT FROM ARRAY[pg_temp.k(10),pg_temp.k(11)]
     OR (SELECT recipient_count FROM organization_alerts WHERE id=pg_temp.k(40))<>2 THEN
    RAISE EXCEPTION 'site alert audience is wrong: %',told;
  END IF;
  -- The whole organization is unchanged: every current role and guardian.
  SELECT array_agg(a.person_id ORDER BY a.person_id) INTO told
    FROM becomuna_auth.organization_alert_audience(pg_temp.k(1),NULL) a;
  IF told IS DISTINCT FROM ARRAY[pg_temp.k(10),pg_temp.k(11),pg_temp.k(12),pg_temp.k(13),pg_temp.k(16)] THEN
    RAISE EXCEPTION 'organization alert audience is wrong: %',told;
  END IF;
END $$;
ROLLBACK;
\echo organization alert administrators scenarios passed
