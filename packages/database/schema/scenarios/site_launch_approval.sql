-- 0183/0184 Site launch approval. A manager of the site's organization asks for
-- approval; only a holder of approve_site_launch (platform_operator) decides,
-- and approval grants the operation an institutional operating authorization
-- issued by the approver's platform organization. The site's organization can
-- no longer decide its own qualification or grant its own authorization, and
-- another tenant reads nothing. A site-scoped manager may read the site they
-- administer. The pending queue returns the oldest request first. Rolled back.
\set ON_ERROR_STOP on
BEGIN;
-- Organizations: 01 site owner, 02 platform, 03 other tenant.
-- Persons: 11 owner manager, 12 platform approver, 13 other tenant manager,
-- 14 site-scoped manager of the first site.
INSERT INTO organizations(id,name,status) VALUES
  ('f7500000-0000-4000-8000-000000000001','Approval owner','active'),
  ('f7500000-0000-4000-8000-000000000002','Approval platform','active'),
  ('f7500000-0000-4000-8000-000000000003','Approval outsider','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f7500000-0000-4000-8000-000000000011','Owner','Manager','active'),
  ('f7500000-0000-4000-8000-000000000012','Platform','Approver','active'),
  ('f7500000-0000-4000-8000-000000000013','Outside','Manager','active'),
  ('f7500000-0000-4000-8000-000000000014','Site','Leader','active');
INSERT INTO sites(id,owner_id,name,kind,timezone,status) VALUES
  ('f7500000-0000-4000-8000-000000000021','f7500000-0000-4000-8000-000000000001','Approval site','virtual','UTC','active'),
  ('f7500000-0000-4000-8000-000000000023','f7500000-0000-4000-8000-000000000001','Approval site two','virtual','UTC','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES
  ('f7500000-0000-4000-8000-000000000022','f7500000-0000-4000-8000-000000000001','Approval operation','other','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
  (gen_random_uuid(),'f7500000-0000-4000-8000-000000000022','f7500000-0000-4000-8000-000000000021',now()-interval '1 day'),
  (gen_random_uuid(),'f7500000-0000-4000-8000-000000000022','f7500000-0000-4000-8000-000000000023',now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,kind) VALUES
  ('f7500000-0000-4000-8000-000000000031','f7500000-0000-4000-8000-000000000001','organization'),
  ('f7500000-0000-4000-8000-000000000032','f7500000-0000-4000-8000-000000000002','organization'),
  ('f7500000-0000-4000-8000-000000000033','f7500000-0000-4000-8000-000000000003','organization');
INSERT INTO entity_refs(id,site_id,kind) VALUES
  ('f7500000-0000-4000-8000-000000000034','f7500000-0000-4000-8000-000000000021','site'),
  ('f7500000-0000-4000-8000-000000000035','f7500000-0000-4000-8000-000000000023','site');
SELECT becomuna_auth.ensure_permission('manage_organization');
INSERT INTO roles(id,code,name) VALUES
  ('f7500000-0000-4000-8000-000000000041','fixture_approval_manager','Approval manager fixture');
INSERT INTO role_permissions(id,role_id,permission_id)
  SELECT gen_random_uuid(),'f7500000-0000-4000-8000-000000000041',id FROM permissions WHERE code='manage_organization';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  ('f7500000-0000-4000-8000-000000000051','f7500000-0000-4000-8000-000000000011','f7500000-0000-4000-8000-000000000041','f7500000-0000-4000-8000-000000000031',now()-interval '1 day'),
  ('f7500000-0000-4000-8000-000000000052','f7500000-0000-4000-8000-000000000012',(SELECT id FROM roles WHERE code='platform_operator'),'f7500000-0000-4000-8000-000000000032',now()-interval '1 day'),
  ('f7500000-0000-4000-8000-000000000053','f7500000-0000-4000-8000-000000000013','f7500000-0000-4000-8000-000000000041','f7500000-0000-4000-8000-000000000033',now()-interval '1 day'),
  ('f7500000-0000-4000-8000-000000000054','f7500000-0000-4000-8000-000000000014','f7500000-0000-4000-8000-000000000041','f7500000-0000-4000-8000-000000000034',now()-interval '1 day');
DO $$
DECLARE n integer; account uuid; self uuid; session uuid;
BEGIN
  FOR n IN 1..4 LOOP
    account:=('f7500000-0000-4000-8000-00000000006'||n)::uuid;
    self:=('f7500000-0000-4000-8000-00000000007'||n)::uuid;
    session:=('f7500000-0000-4000-8000-00000000008'||n)::uuid;
    INSERT INTO accounts(id,status) VALUES(account,'active');
    INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
      VALUES(self,account,('f7500000-0000-4000-8000-00000000001'||n)::uuid,'self',now()-interval '1 hour');
    INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
      VALUES(session,account,'fixture-approval-'||n,now()+interval '1 hour',('f7500000-0000-4000-8000-00000000001'||n)::uuid,self,now()-interval '1 minute',now(),'password');
    INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
      VALUES(gen_random_uuid(),session,account,('f7500000-0000-4000-8000-00000000001'||n)::uuid,self,'self','self',now()-interval '1 minute');
  END LOOP;
END $$;

CREATE FUNCTION pg_temp.refuses(p_sql text,p_state text,p_label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE observed text;
BEGIN
  BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN observed:=SQLSTATE; END;
  IF observed IS DISTINCT FROM p_state THEN
    RAISE EXCEPTION '% expected % observed %',p_label,p_state,COALESCE(observed,'success');
  END IF;
END $$;
CREATE FUNCTION pg_temp.expect(p_actual text,p_expected text,p_label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION '% expected % observed %',p_label,p_expected,p_actual;
  END IF;
END $$;
CREATE FUNCTION pg_temp.act(p_person integer) RETURNS text LANGUAGE sql AS $$
  SELECT set_config('becomuna.actor_person_id','f7500000-0000-4000-8000-00000000001'||p_person,true);
$$;
CREATE FUNCTION pg_temp.request(p_person integer,p_command text) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT becomuna_auth.request_site_launch_approval(%L,%L,%L,%L,%L,%L)',
    'f7500000-0000-4000-8000-00000000008'||p_person,'fixture-approval-'||p_person,
    'f7500000-0000-4000-8000-000000000001','f7500000-0000-4000-8000-000000000022',
    'f7500000-0000-4000-8000-000000000021',p_command)
$$;
CREATE FUNCTION pg_temp.request_site(p_person integer,p_site text,p_command text) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT becomuna_auth.request_site_launch_approval(%L,%L,%L,%L,%L,%L)',
    'f7500000-0000-4000-8000-00000000008'||p_person,'fixture-approval-'||p_person,
    'f7500000-0000-4000-8000-000000000001','f7500000-0000-4000-8000-000000000022',
    p_site,p_command)
$$;
CREATE FUNCTION pg_temp.decide(p_person integer,p_application text,p_decision text,p_note text,p_command text) RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT becomuna_auth.decide_site_launch_approval(%L,%L,%L,%L,%L,%L)',
    'f7500000-0000-4000-8000-00000000008'||p_person,'fixture-approval-'||p_person,
    p_application,p_decision,p_note,p_command)
$$;
CREATE FUNCTION pg_temp.state() RETURNS text LANGUAGE sql AS $$
  SELECT becomuna_auth.get_site_launch_approval(
    'f7500000-0000-4000-8000-000000000001','f7500000-0000-4000-8000-000000000021')->>'state'
$$;

-- The platform role carries the new permission.
SELECT pg_temp.expect((SELECT count(*)::text FROM role_permissions rp
  JOIN roles r ON r.id=rp.role_id JOIN permissions p ON p.id=rp.permission_id
  WHERE r.code='platform_operator' AND p.code='approve_site_launch'),'1','platform permission');

SET LOCAL ROLE becomuna_app;

-- Before any request.
SELECT pg_temp.act(1);
SELECT pg_temp.expect(pg_temp.state(),'not_requested','initial state');
SELECT pg_temp.act(4);
SELECT pg_temp.expect(pg_temp.state(),'not_requested','site leader reads the site they administer');
SELECT pg_temp.refuses($$SELECT becomuna_auth.get_site_launch_approval('f7500000-0000-4000-8000-000000000001','f7500000-0000-4000-8000-000000000023')$$,'42501','site leader other site');
SELECT pg_temp.refuses(pg_temp.request(4,'f7500000-0000-4000-8000-000000000100'),'42501','site leader cannot ask');
SELECT pg_temp.act(1);

-- Another tenant can neither read nor ask; the approver cannot ask for the site.
SELECT pg_temp.act(3);
SELECT pg_temp.refuses($$SELECT becomuna_auth.get_site_launch_approval('f7500000-0000-4000-8000-000000000001','f7500000-0000-4000-8000-000000000021')$$,'42501','outsider read');
SELECT pg_temp.refuses(pg_temp.request(3,'f7500000-0000-4000-8000-000000000101'),'42501','outsider request');
SELECT pg_temp.refuses($$SELECT becomuna_auth.list_site_launch_approvals('all',50)$$,'42501','outsider queue');
SELECT pg_temp.act(2);
SELECT pg_temp.refuses(pg_temp.request(2,'f7500000-0000-4000-8000-000000000102'),'42501','approver request for a site it does not manage');

-- The owner asks; asking again returns the open request.
SELECT pg_temp.act(1);
DO $$ BEGIN EXECUTE pg_temp.request(1,'f7500000-0000-4000-8000-000000000103'); END $$;
SELECT pg_temp.expect(pg_temp.state(),'pending','after request');
DO $$ BEGIN EXECUTE pg_temp.request(1,'f7500000-0000-4000-8000-000000000104'); END $$;
RESET ROLE;
SELECT pg_temp.expect((SELECT count(*)::text FROM qualification_applications WHERE applicant_id='f7500000-0000-4000-8000-000000000001'),'1','one open request');
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.expect(becomuna_auth.get_site_launch_approval('f7500000-0000-4000-8000-000000000001','f7500000-0000-4000-8000-000000000021')->>'requestedBy','Owner Manager','requester');

-- The owner cannot decide or list.
SELECT pg_temp.refuses(pg_temp.decide(1,'f7500000-0000-4000-8000-000000000103','approved',NULL,'f7500000-0000-4000-8000-000000000105'),'42501','owner self-approval');
SELECT pg_temp.refuses($$SELECT becomuna_auth.list_site_launch_approvals('pending',50)$$,'42501','owner queue');

-- A second site asks later; a one-row pending page is the older request.
SELECT pg_temp.act(1);
DO $$ BEGIN EXECUTE pg_temp.request_site(1,'f7500000-0000-4000-8000-000000000023','f7500000-0000-4000-8000-00000000010e'); END $$;

-- The approver sees it, must explain a decline, and declines.
SELECT pg_temp.act(2);
SELECT pg_temp.expect((SELECT becomuna_auth.list_site_launch_approvals('pending',50)->0->>'siteId'),'f7500000-0000-4000-8000-000000000021','queued');
SELECT pg_temp.expect((SELECT becomuna_auth.list_site_launch_approvals('pending',1)->0->>'siteId'),'f7500000-0000-4000-8000-000000000021','oldest pending first');
SELECT pg_temp.expect((SELECT jsonb_array_length(becomuna_auth.list_site_launch_approvals('pending',1))::text),'1','pending page size');
SELECT pg_temp.refuses(pg_temp.decide(2,'f7500000-0000-4000-8000-000000000103','denied',' ','f7500000-0000-4000-8000-000000000106'),'23514','decline without note');
SELECT pg_temp.refuses(pg_temp.decide(2,'f7500000-0000-4000-8000-000000000103','conditional','x','f7500000-0000-4000-8000-000000000106'),'23514','unsupported decision');
DO $$ BEGIN EXECUTE pg_temp.decide(2,'f7500000-0000-4000-8000-000000000103','denied','Add a mailing address first.','f7500000-0000-4000-8000-000000000107'); END $$;
-- Replay returns the same decision; a different payload under the same command conflicts.
DO $$ BEGIN EXECUTE pg_temp.decide(2,'f7500000-0000-4000-8000-000000000103','denied','Add a mailing address first.','f7500000-0000-4000-8000-000000000107'); END $$;
SELECT pg_temp.refuses(pg_temp.decide(2,'f7500000-0000-4000-8000-000000000103','approved',NULL,'f7500000-0000-4000-8000-000000000107'),'23505','replay conflict');
SELECT pg_temp.refuses(pg_temp.decide(2,'f7500000-0000-4000-8000-000000000103','approved',NULL,'f7500000-0000-4000-8000-000000000108'),'23514','decided twice');
RESET ROLE;
SELECT pg_temp.expect((SELECT count(*)::text FROM operating_authorizations WHERE operation_id='f7500000-0000-4000-8000-000000000022'),'0','no authorization after decline');
SET LOCAL ROLE becomuna_app;

-- The owner reads the note and asks again; the approver approves.
SELECT pg_temp.act(1);
SELECT pg_temp.expect(pg_temp.state(),'declined','after decline');
SELECT pg_temp.expect(becomuna_auth.get_site_launch_approval('f7500000-0000-4000-8000-000000000001','f7500000-0000-4000-8000-000000000021')->>'note','Add a mailing address first.','note');
DO $$ BEGIN EXECUTE pg_temp.request(1,'f7500000-0000-4000-8000-000000000109'); END $$;
SELECT pg_temp.expect(pg_temp.state(),'pending','asked again');
RESET ROLE;
SELECT pg_temp.expect((SELECT previous_application_id::text FROM qualification_applications WHERE id='f7500000-0000-4000-8000-000000000109'),'f7500000-0000-4000-8000-000000000103','previous request linked');
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.act(2);
DO $$ BEGIN EXECUTE pg_temp.decide(2,'f7500000-0000-4000-8000-000000000109','approved',NULL,'f7500000-0000-4000-8000-00000000010a'); END $$;
SELECT pg_temp.expect(pg_temp.state(),'approved','approved');
RESET ROLE;
SELECT pg_temp.expect((SELECT kind||':'||state||':'||issuer_id FROM operating_authorizations WHERE operation_id='f7500000-0000-4000-8000-000000000022'),
  'institutional:approved:f7500000-0000-4000-8000-000000000002','authorization issued by the platform organization');
SET LOCAL ROLE becomuna_app;
RESET ROLE;
SELECT pg_temp.expect((SELECT count(*)::text FROM audit_events WHERE action LIKE 'site_launch.%' AND scope_id='f7500000-0000-4000-8000-000000000034'),'4','audit trail');
SET LOCAL ROLE becomuna_app;
SELECT pg_temp.expect((SELECT jsonb_array_length(becomuna_auth.list_site_launch_approvals('pending',50))::text),'1','second site still pending');
SELECT pg_temp.expect((SELECT becomuna_auth.list_site_launch_approvals('approved',50)->0->'authorization'->>'issuer'),'Approval platform','approved list');

-- An approved site asking again gets its approval back, not a new request.
SELECT pg_temp.act(1);
DO $$ BEGIN EXECUTE pg_temp.request(1,'f7500000-0000-4000-8000-00000000010b'); END $$;
RESET ROLE;
SELECT pg_temp.expect((SELECT count(*)::text FROM qualification_applications WHERE applicant_id='f7500000-0000-4000-8000-000000000001'),'3','no request after approval');
SET LOCAL ROLE becomuna_app;

-- Self-approval through the older launch commands is refused to the owner.
SELECT pg_temp.refuses(format('SELECT * FROM becomuna_auth.ws06_decide_qualification(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L)',
  'f7500000-0000-4000-8000-000000000081','fixture-approval-1','f7500000-0000-4000-8000-000000000001',
  'f7500000-0000-4000-8000-000000000022','f7500000-0000-4000-8000-000000000021',
  'f7500000-0000-4000-8000-000000000109','f7500000-0000-4000-8000-00000000010c','approved','{}','{}',NULL,'{}',NULL),'42501','legacy self-decision');
SELECT pg_temp.refuses(format('SELECT * FROM becomuna_auth.ws06_grant_operating_authorization(%L,%L,%L,%L,%L,%L,%L,%L,%L,%L,%L)',
  'f7500000-0000-4000-8000-000000000081','fixture-approval-1','f7500000-0000-4000-8000-000000000001',
  'f7500000-0000-4000-8000-000000000022','f7500000-0000-4000-8000-000000000021',
  'f7500000-0000-4000-8000-00000000010d',NULL,'institutional',NULL,'f7500000-0000-4000-8000-00000000010a',NULL),'42501','legacy self-grant');

-- Only the commands write: the application role cannot write the tables.
SELECT pg_temp.refuses($$UPDATE qualification_decisions SET note='x'$$,'42501','direct decision write');
SELECT pg_temp.refuses($$INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state) VALUES (gen_random_uuid(),'f7500000-0000-4000-8000-000000000022','f7500000-0000-4000-8000-000000000001','institutional',now(),'approved')$$,'42501','direct authorization write');

ROLLBACK;
