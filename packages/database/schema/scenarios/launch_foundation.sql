-- Disposable-only acceptance of migration 0068 launch workspace commands (eleven sections since 0147).
\set ON_ERROR_STOP on
BEGIN;
-- Organizations: 01 owner, 02 other tenant. Persons: 03 owner administrator,
-- 04 other tenant's administrator, 05 administrator of the owner's second site
-- only. Sites 11 and 12 belong to the owner; 13 to the other tenant.
INSERT INTO organizations(id,name,status) VALUES
  ('f6800000-0000-4000-8000-000000000001','Launch owner','active'),
  ('f6800000-0000-4000-8000-000000000002','Other tenant','active');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  ('f6800000-0000-4000-8000-000000000003','Launch','Leader','active'),
  ('f6800000-0000-4000-8000-000000000004','Other','Leader','active'),
  ('f6800000-0000-4000-8000-000000000005','Second','Site','active');
INSERT INTO sites(id,owner_id,name,kind,timezone,status) VALUES
  ('f6800000-0000-4000-8000-000000000011','f6800000-0000-4000-8000-000000000001','First site','physical','UTC','active'),
  ('f6800000-0000-4000-8000-000000000012','f6800000-0000-4000-8000-000000000001','Second site','physical','UTC','active'),
  ('f6800000-0000-4000-8000-000000000013','f6800000-0000-4000-8000-000000000002','Other site','physical','UTC','active');
INSERT INTO operations(id,operator_id,name,kind,status) VALUES
  ('f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000001','Owner operation','adult_learning','active'),
  ('f6800000-0000-4000-8000-000000000022','f6800000-0000-4000-8000-000000000002','Other operation','adult_learning','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
  (gen_random_uuid(),'f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000011',now()-interval '1 day'),
  (gen_random_uuid(),'f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000012',now()-interval '1 day'),
  (gen_random_uuid(),'f6800000-0000-4000-8000-000000000022','f6800000-0000-4000-8000-000000000013',now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,kind) VALUES
  ('f6800000-0000-4000-8000-000000000031','f6800000-0000-4000-8000-000000000001','organization'),
  ('f6800000-0000-4000-8000-000000000032','f6800000-0000-4000-8000-000000000002','organization');
INSERT INTO entity_refs(id,site_id,kind) VALUES
  ('f6800000-0000-4000-8000-000000000033','f6800000-0000-4000-8000-000000000011','site'),
  ('f6800000-0000-4000-8000-000000000034','f6800000-0000-4000-8000-000000000012','site'),
  ('f6800000-0000-4000-8000-000000000035','f6800000-0000-4000-8000-000000000013','site');
SELECT becomuna_auth.ensure_permission('manage_organization');
INSERT INTO roles(id,code,name) VALUES
  ('f6800000-0000-4000-8000-000000000008','fixture_launch_leader','Launch leader fixture');
INSERT INTO role_permissions(id,role_id,permission_id)
  SELECT gen_random_uuid(),'f6800000-0000-4000-8000-000000000008',id FROM permissions WHERE code='manage_organization';
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  ('f6800000-0000-4000-8000-000000000041','f6800000-0000-4000-8000-000000000003','f6800000-0000-4000-8000-000000000008','f6800000-0000-4000-8000-000000000031',now()-interval '1 day'),
  ('f6800000-0000-4000-8000-000000000042','f6800000-0000-4000-8000-000000000004','f6800000-0000-4000-8000-000000000008','f6800000-0000-4000-8000-000000000032',now()-interval '1 day'),
  ('f6800000-0000-4000-8000-000000000043','f6800000-0000-4000-8000-000000000005','f6800000-0000-4000-8000-000000000008','f6800000-0000-4000-8000-000000000034',now()-interval '1 day');
DO $$
DECLARE n integer; account uuid; self uuid; session uuid;
BEGIN
  FOR n IN 3..5 LOOP
    account:=('f6800000-0000-4000-8000-00000000005'||n)::uuid;
    self:=('f6800000-0000-4000-8000-00000000006'||n)::uuid;
    session:=('f6800000-0000-4000-8000-00000000007'||n)::uuid;
    INSERT INTO accounts(id,status) VALUES(account,'active');
    INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
      VALUES(self,account,('f6800000-0000-4000-8000-00000000000'||n)::uuid,'self',now()-interval '1 hour');
    INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
      VALUES(session,account,'fixture-launch-'||n,now()+interval '1 hour',('f6800000-0000-4000-8000-00000000000'||n)::uuid,self,now()-interval '1 minute',now(),'password');
    INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
      VALUES(gen_random_uuid(),session,account,('f6800000-0000-4000-8000-00000000000'||n)::uuid,self,'self','self',now()-interval '1 minute');
  END LOOP;
END $$;
INSERT INTO launch_workflows(id,owner_id,operation_id,site_id,state) VALUES
  ('f6800000-0000-4000-8000-000000000081','f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000011','draft'),
  ('f6800000-0000-4000-8000-000000000082','f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000012','draft'),
  ('f6800000-0000-4000-8000-000000000083','f6800000-0000-4000-8000-000000000002','f6800000-0000-4000-8000-000000000022','f6800000-0000-4000-8000-000000000013','draft');
INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES
  ('f6800000-0000-4000-8000-000000000091','f6800000-0000-4000-8000-000000000001','fixture/launch/flyer.pdf','application/pdf',repeat('1',64),'owned'),
  ('f6800000-0000-4000-8000-000000000092','f6800000-0000-4000-8000-000000000002','fixture/launch/other.pdf','application/pdf',repeat('2',64),'owned');
INSERT INTO documents(id,owner_id,title,classification) VALUES
  ('f6800000-0000-4000-8000-000000000093','f6800000-0000-4000-8000-000000000001','Flyer','internal'),
  ('f6800000-0000-4000-8000-000000000094','f6800000-0000-4000-8000-000000000002','Other flyer','internal');
INSERT INTO document_versions(id,document_id,revision,asset_id,digest) VALUES
  ('f6800000-0000-4000-8000-000000000095','f6800000-0000-4000-8000-000000000093',1,'f6800000-0000-4000-8000-000000000091',repeat('1',64)),
  ('f6800000-0000-4000-8000-000000000096','f6800000-0000-4000-8000-000000000094',1,'f6800000-0000-4000-8000-000000000092',repeat('2',64));

-- Test helpers. Each command runs as becomuna_app with one actor's session.
CREATE FUNCTION pg_temp.refuses(p_sql text,p_state text,p_label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE observed text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN observed:=SQLSTATE;
  END;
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
-- Scope arguments for launch 81, 82 or 83, as actor p_actor.
CREATE FUNCTION pg_temp.command(p_name text,p_launch integer,p_args text,p_actor integer DEFAULT 3)
RETURNS text LANGUAGE sql AS $$
  SELECT format('SELECT becomuna_auth.%s(%L,%L,%L,%L,%L,%L%s)',p_name,
    'f6800000-0000-4000-8000-00000000007'||p_actor,'fixture-launch-'||p_actor,
    'f6800000-0000-4000-8000-00000000000'||CASE p_launch WHEN 83 THEN 2 ELSE 1 END,
    'f6800000-0000-4000-8000-00000000002'||CASE p_launch WHEN 83 THEN 2 ELSE 1 END,
    'f6800000-0000-4000-8000-00000000001'||(p_launch-80),
    'f6800000-0000-4000-8000-0000000000'||p_launch,CASE WHEN p_args='' THEN '' ELSE ','||p_args END)
$$;
CREATE FUNCTION pg_temp.revise(p_stream text,p_id integer,p_expected integer,p_changes text)
RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.command('launch_revise_brief',81,format('%L,%L,%s,%L',p_stream,
    'f6800000-0000-4000-8000-000000000'||p_id,p_expected,p_changes))
$$;
CREATE FUNCTION pg_temp.transition(p_stream text,p_expected integer,p_state text,p_blocker text DEFAULT NULL)
RETURNS text LANGUAGE sql AS $$
  SELECT pg_temp.command('launch_transition_workstream',81,format('%L,%s,%L,%L',p_stream,p_expected,p_state,p_blocker))
$$;
CREATE FUNCTION pg_temp.stream(p_key text) RETURNS text LANGUAGE sql AS $$
  SELECT w.state||':'||w.revision||':'||w.brief_revision FROM becomuna_auth.launch_read_workspace(
    'f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021',
    'f6800000-0000-4000-8000-000000000011','f6800000-0000-4000-8000-000000000081') w WHERE w.key=p_key
$$;

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f6800000-0000-4000-8000-000000000003',true);
DO $$
DECLARE
  text_input text:=$q$'f6800000-0000-4000-8000-000000000101','website_brand','text','Founder notes','Harbor Institute serves working adults.',NULL,NULL,NULL,'owned'$q$;
  evidence text:='"evidence":[{"inputId":"f6800000-0000-4000-8000-000000000101","start":0,"end":16}]';
  stream_key text; step integer;
BEGIN
  -- F-A01: eight stable identities; opening again resumes the same workspace.
  EXECUTE pg_temp.command('launch_open_workspace',81,'');
  EXECUTE pg_temp.command('launch_open_workspace',81,'');
  PERFORM pg_temp.expect((SELECT count(*)::text||':'||count(DISTINCT key)::text FROM becomuna_auth.launch_read_workspace(
    'f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021',
    'f6800000-0000-4000-8000-000000000011','f6800000-0000-4000-8000-000000000081')),'11:11','workstream identities');

  -- F-A02: wrong session, site and tenant are all refused identically.
  PERFORM pg_temp.refuses(replace(pg_temp.command('launch_open_workspace',81,''),'fixture-launch-3','wrong'),'42501','invalid session');
  PERFORM pg_temp.refuses(replace(pg_temp.command('launch_open_workspace',81,''),'000000000011','000000000012'),'42501','launch of another site');
  PERFORM pg_temp.refuses(pg_temp.command('launch_open_workspace',83,''),'42501','another tenant');

  -- F-A03: original input keeps its exact text; digests are computed here.
  EXECUTE pg_temp.command('launch_append_input',81,text_input);
  EXECUTE pg_temp.command('launch_append_input',81,text_input);
  PERFORM pg_temp.refuses(pg_temp.command('launch_append_input',81,replace(text_input,'working','young')),'23505','same input id, other text');
  PERFORM pg_temp.expect((SELECT content||'|'||digest FROM becomuna_auth.launch_list_inputs(
    'f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000011',
    'f6800000-0000-4000-8000-000000000081','f6800000-0000-4000-8000-000000000101',10,NULL)),
    'Harbor Institute serves working adults.|'||encode(sha256('Harbor Institute serves working adults.'),'hex'),'raw text readback');
  EXECUTE pg_temp.command('launch_append_input',81,$q$'f6800000-0000-4000-8000-000000000102',NULL,'document','Flyer',NULL,NULL,'f6800000-0000-4000-8000-000000000095',NULL,'owned'$q$);
  PERFORM pg_temp.expect((SELECT digest FROM becomuna_auth.launch_list_inputs(
    'f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000011',
    'f6800000-0000-4000-8000-000000000081','f6800000-0000-4000-8000-000000000102',10,NULL)),repeat('1',64),'file version digest');
  PERFORM pg_temp.refuses(pg_temp.command('launch_append_input',81,$q$'f6800000-0000-4000-8000-000000000103',NULL,'document','Flyer',NULL,NULL,'f6800000-0000-4000-8000-000000000096',NULL,'owned'$q$),'23514','another tenant document');
  PERFORM pg_temp.refuses(pg_temp.command('launch_append_input',81,$q$'f6800000-0000-4000-8000-000000000103',NULL,'url','Site',NULL,'javascript:alert(1)',NULL,NULL,'unknown'$q$),'23514','unsafe url');

  -- F-A04: partial brief, unknown and conflicting facts, typed patch envelope.
  PERFORM pg_temp.refuses(pg_temp.revise('website_brand',201,0,'{"set":{"institution.name":{"state":"known","value":"X","basis":"source"}},"clear":[]}'),'23514','source claim without evidence');
  PERFORM pg_temp.refuses(pg_temp.revise('website_brand',201,0,'{"set":{"institution.name":{"state":"known","value":"X","basis":"source","evidence":[{"inputId":"f6800000-0000-4000-8000-000000000101","start":0,"end":9000}]}},"clear":[]}'),'23514','evidence beyond the text');
  PERFORM pg_temp.refuses(pg_temp.revise('website_brand',201,0,'{"set":{"institution.name":{"state":"known","value":"X","basis":"user_confirmed","approved":true}},"clear":[]}'),'23514','unsupported field');
  PERFORM pg_temp.refuses(pg_temp.revise('website_brand',201,0,'{"set":{"Bad Path":{"state":"unknown"}},"clear":[]}'),'23514','invalid path');
  PERFORM pg_temp.refuses(pg_temp.revise('website_brand',201,0,'{"set":[],"clear":[]}'),'23514','malformed changes');
  EXECUTE pg_temp.revise('website_brand',201,0,'{"set":{"institution.name":{"state":"known","value":"Harbor Institute","basis":"source",'||evidence||'},"audience.primary":{"state":"unknown"}},"clear":[]}');
  EXECUTE pg_temp.revise('website_brand',201,0,'{"set":{"institution.name":{"state":"known","value":"Harbor Institute","basis":"source",'||evidence||'},"audience.primary":{"state":"unknown"}},"clear":[]}');
  PERFORM pg_temp.expect(pg_temp.stream('website_brand'),'in_progress:1:1','first revision and its replay');
  -- F-A01: the other workstreams are untouched and progress separately.
  PERFORM pg_temp.expect(pg_temp.stream('programs_curriculum'),'not_started:0:0','unrelated workstream');
  EXECUTE pg_temp.revise('programs_curriculum',202,0,'{"set":{"program.title":{"state":"conflicted","alternatives":[{"value":"Bookkeeping"},{"value":"Accounting"}]}},"clear":[]}');
  PERFORM pg_temp.expect(pg_temp.stream('programs_curriculum')||'|'||pg_temp.stream('website_brand'),'in_progress:1:1|in_progress:1:1','independent progress');

  -- F-A05: stale head, reused identifier with another payload, no-op edit.
  PERFORM pg_temp.refuses(pg_temp.revise('website_brand',203,0,'{"set":{"hero.headline":{"state":"unknown"}},"clear":[]}'),'40001','stale head');
  PERFORM pg_temp.refuses(pg_temp.revise('website_brand',201,1,'{"set":{"hero.headline":{"state":"unknown"}},"clear":[]}'),'23505','same key, other payload');
  PERFORM pg_temp.refuses(pg_temp.revise('programs_curriculum',201,1,'{"set":{"hero.headline":{"state":"unknown"}},"clear":[]}'),'23505','same key, other workstream');
  PERFORM pg_temp.refuses(pg_temp.revise('website_brand',203,1,'{"set":{"audience.primary":{"state":"unknown"}},"clear":[]}'),'23514','unchanged brief');

  -- F-A06: an approved choice survives targeted edits until reconsidered.
  PERFORM pg_temp.refuses(pg_temp.command('launch_approve_decisions',81,$q$'website_brand',1,ARRAY['f6800000-0000-4000-8000-000000000301']::uuid[],ARRAY['audience.primary']$q$),'23514','approving an unknown');
  EXECUTE pg_temp.command('launch_approve_decisions',81,$q$'website_brand',1,ARRAY['f6800000-0000-4000-8000-000000000301']::uuid[],ARRAY['institution.name']$q$);
  EXECUTE pg_temp.command('launch_approve_decisions',81,$q$'website_brand',1,ARRAY['f6800000-0000-4000-8000-000000000301']::uuid[],ARRAY['institution.name']$q$);
  PERFORM pg_temp.refuses(pg_temp.revise('website_brand',203,2,'{"set":{"institution.name":{"state":"known","value":"Other","basis":"user_confirmed"}},"clear":[]}'),'23514','overwriting an approved decision');
  PERFORM pg_temp.refuses(pg_temp.revise('website_brand',203,2,'{"set":{},"clear":["institution.name"]}'),'23514','clearing an approved decision');
  EXECUTE pg_temp.revise('website_brand',203,2,'{"set":{"audience.primary":{"state":"known","value":"Working adults","basis":"user_confirmed"}},"clear":[]}');
  PERFORM pg_temp.expect(pg_temp.stream('website_brand'),'in_progress:3:2','targeted edit');

  -- Proposals: never applied by submission, cannot confirm on a person's behalf,
  -- cannot touch approved choices, and go stale with the brief.
  PERFORM pg_temp.refuses(pg_temp.command('launch_submit_proposal',81,$q$'website_brand','f6800000-0000-4000-8000-000000000401',2,'assistant','{"set":{"hero.headline":{"state":"known","value":"H","basis":"user_confirmed"}},"clear":[]}','[]','{"provider":"fixture"}'$q$),'23514','assistant claims confirmation');
  PERFORM pg_temp.refuses(pg_temp.command('launch_submit_proposal',81,$q$'website_brand','f6800000-0000-4000-8000-000000000401',2,'assistant','{"set":{"institution.name":{"state":"known","value":"H","basis":"recommended"}},"clear":[]}','[]','{"provider":"fixture"}'$q$),'23514','proposal against approved decision');
  PERFORM pg_temp.refuses(pg_temp.command('launch_submit_proposal',81,$q$'website_brand','f6800000-0000-4000-8000-000000000401',2,'assistant','{"set":{"hero.headline":{"state":"known","value":"H","basis":"recommended"}},"clear":[]}','[]',NULL$q$),'23514','assistant without generator');
  EXECUTE pg_temp.command('launch_submit_proposal',81,$q$'website_brand','f6800000-0000-4000-8000-000000000401',2,'assistant','{"set":{"hero.headline":{"state":"known","value":"Learn after work","basis":"recommended"}},"clear":[]}','[]','{"provider":"fixture"}'$q$);
  EXECUTE pg_temp.command('launch_submit_proposal',81,$q$'website_brand','f6800000-0000-4000-8000-000000000402',2,'person','{"set":{"hero.headline":{"state":"known","value":"Second idea","basis":"recommended"}},"clear":[]}','[]',NULL$q$);
  PERFORM pg_temp.expect(pg_temp.stream('website_brand'),'in_progress:3:2','submission leaves the brief unchanged');
  EXECUTE pg_temp.command('launch_decide_proposal',81,$q$'website_brand','f6800000-0000-4000-8000-000000000401',3,'applied',NULL,'f6800000-0000-4000-8000-000000000204'$q$);
  EXECUTE pg_temp.command('launch_decide_proposal',81,$q$'website_brand','f6800000-0000-4000-8000-000000000401',3,'applied',NULL,'f6800000-0000-4000-8000-000000000204'$q$);
  PERFORM pg_temp.expect(pg_temp.stream('website_brand'),'in_progress:4:3','applied once');
  PERFORM pg_temp.refuses(pg_temp.command('launch_decide_proposal',81,$q$'website_brand','f6800000-0000-4000-8000-000000000402',4,'applied',NULL,'f6800000-0000-4000-8000-000000000205'$q$),'40001','stale proposal');
  EXECUTE pg_temp.command('launch_decide_proposal',81,$q$'website_brand','f6800000-0000-4000-8000-000000000402',4,'rejected','Superseded','f6800000-0000-4000-8000-000000000205'$q$);

  -- Reconsideration is explicit, reasoned and reopens only that path.
  PERFORM pg_temp.refuses(pg_temp.command('launch_reconsider_decision',81,$q$'website_brand','f6800000-0000-4000-8000-000000000301',4,' '$q$),'23514','reconsideration without reason');
  EXECUTE pg_temp.command('launch_reconsider_decision',81,$q$'website_brand','f6800000-0000-4000-8000-000000000301',4,'Legal name changed'$q$);
  EXECUTE pg_temp.revise('website_brand',206,5,'{"set":{"institution.name":{"state":"known","value":"Harbor College","basis":"user_confirmed"}},"clear":[]}');

  -- F-A09: redaction removes the text once, keeps lineage, and blocks reuse.
  EXECUTE pg_temp.command('launch_redact_input',81,$q$'f6800000-0000-4000-8000-000000000101','Deletion request'$q$);
  EXECUTE pg_temp.command('launch_redact_input',81,$q$'f6800000-0000-4000-8000-000000000101','Deletion request'$q$);
  PERFORM pg_temp.expect((SELECT (content IS NULL)::text||(redacted_at IS NOT NULL)::text||length(digest) FROM becomuna_auth.launch_list_inputs(
    'f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000011',
    'f6800000-0000-4000-8000-000000000081','f6800000-0000-4000-8000-000000000101',10,NULL)),'truetrue64','redacted input');
  PERFORM pg_temp.expect((SELECT label FROM becomuna_auth.launch_list_inputs(
    'f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000011',
    'f6800000-0000-4000-8000-000000000081','f6800000-0000-4000-8000-000000000101',10,NULL)),'Redacted source','removed label is not shown');
  PERFORM pg_temp.refuses(pg_temp.command('launch_redact_input',81,$q$'f6800000-0000-4000-8000-000000000101','Other reason'$q$),'23505','changed redaction replay');
  PERFORM pg_temp.refuses(pg_temp.command('launch_append_input',81,text_input),'23505','removed source cannot be appended again');
  PERFORM pg_temp.refuses(pg_temp.revise('website_brand',207,6,'{"set":{"about.summary":{"state":"known","value":"X","basis":"source",'||evidence||'}},"clear":[]}'),'23514','evidence from redacted input');

  -- Finite transitions; unresolved values cannot enter review.
  PERFORM pg_temp.refuses(pg_temp.transition('website_brand',6,'approved'),'23514','skipping review');
  PERFORM pg_temp.refuses(pg_temp.transition('website_brand',6,'blocked'),'23514','blocked without a reason');
  PERFORM pg_temp.refuses(pg_temp.transition('programs_curriculum',1,'ready_for_review'),'23514','conflicted brief in review');
  EXECUTE pg_temp.transition('website_brand',6,'blocked','Waiting for photographs');
  EXECUTE pg_temp.transition('website_brand',7,'in_progress');
  EXECUTE pg_temp.transition('website_brand',8,'ready_for_review');
  EXECUTE pg_temp.transition('website_brand',8,'ready_for_review');
  PERFORM pg_temp.refuses(pg_temp.revise('website_brand',207,9,'{"set":{"hero.headline":{"state":"unknown"}},"clear":[]}'),'23514','editing under review');
  PERFORM pg_temp.refuses(pg_temp.command('launch_link_output',81,$q$'website_brand','f6800000-0000-4000-8000-000000000501',4,'document_version','f6800000-0000-4000-8000-000000000095'$q$),'23514','linking before approval');
  EXECUTE pg_temp.transition('website_brand',9,'approved');
  PERFORM pg_temp.expect(pg_temp.stream('website_brand'),'approved:10:4','approved private brief');

  -- Output lineage: only this organization's outputs, only the current brief.
  PERFORM pg_temp.refuses(pg_temp.command('launch_link_output',81,$q$'website_brand','f6800000-0000-4000-8000-000000000501',4,'document_version','f6800000-0000-4000-8000-000000000096'$q$),'42501','another tenant output');
  PERFORM pg_temp.refuses(pg_temp.command('launch_link_output',81,$q$'website_brand','f6800000-0000-4000-8000-000000000501',3,'document_version','f6800000-0000-4000-8000-000000000095'$q$),'40001','output of an earlier brief');
  PERFORM pg_temp.refuses(pg_temp.command('launch_link_output',81,$q$'website_brand','f6800000-0000-4000-8000-000000000501',4,'database','f6800000-0000-4000-8000-000000000095'$q$),'42501','unsupported output kind');
  EXECUTE pg_temp.command('launch_link_output',81,$q$'website_brand','f6800000-0000-4000-8000-000000000501',4,'document_version','f6800000-0000-4000-8000-000000000095'$q$);
  EXECUTE pg_temp.command('launch_link_output',81,$q$'website_brand','f6800000-0000-4000-8000-000000000501',4,'document_version','f6800000-0000-4000-8000-000000000095'$q$);

  -- F-A07: opening review needs every workstream; operations also need a real
  -- operating authorization, which no launch command can create.
  step:=300;
  FOREACH stream_key IN ARRAY ARRAY['opening_readiness_review','site_identity','delivery','network_affiliation','faculty_staffing','outreach_recruitment',
    'enrollment_registration','operational_readiness','site_operations_transition'] LOOP
    step:=step+1;
    EXECUTE pg_temp.revise(stream_key,step,0,'{"set":{"review.summary":{"state":"known","value":"Ready","basis":"user_confirmed"}},"clear":[]}');
    EXECUTE pg_temp.transition(stream_key,1,'ready_for_review');
    IF stream_key NOT IN ('opening_readiness_review','site_operations_transition') THEN
      EXECUTE pg_temp.transition(stream_key,2,'approved');
    END IF;
  END LOOP;
  PERFORM pg_temp.refuses(pg_temp.transition('opening_readiness_review',2,'approved'),'23514','opening review before curriculum');
  EXECUTE pg_temp.revise('programs_curriculum',208,1,'{"set":{"program.title":{"state":"known","value":"Bookkeeping","basis":"user_confirmed"}},"clear":[]}');
  EXECUTE pg_temp.transition('programs_curriculum',2,'ready_for_review');
  EXECUTE pg_temp.transition('programs_curriculum',3,'approved');
  PERFORM pg_temp.refuses(pg_temp.transition('site_operations_transition',2,'approved'),'23514','operations before opening review');
  EXECUTE pg_temp.transition('opening_readiness_review',2,'approved');
  PERFORM pg_temp.refuses(pg_temp.transition('site_operations_transition',2,'approved'),'23514','operations without authorization');
  PERFORM pg_temp.refuses(pg_temp.transition('programs_curriculum',4,'in_progress'),'23514','reopening beneath an approved review');

  -- No direct table access, and internal helpers are not callable.
  PERFORM pg_temp.refuses('SELECT 1 FROM public.launch_inputs','42501','direct input read');
  PERFORM pg_temp.refuses('UPDATE public.launch_workstreams SET state=''approved''','42501','direct state write');
  PERFORM pg_temp.refuses('DELETE FROM public.launch_decisions','42501','direct decision delete');
  PERFORM pg_temp.refuses('SELECT becomuna_auth.launch_hold_open(NULL)','42501','internal helper');
  PERFORM pg_temp.refuses('SELECT becomuna_auth.launch_evidence_valid(NULL,NULL)','42501','internal evidence helper');
END $$;

-- An administrator of one site cannot reach the sibling site's launch.
SELECT set_config('becomuna.actor_person_id','f6800000-0000-4000-8000-000000000005',true);
DO $$
BEGIN
  EXECUTE pg_temp.command('launch_open_workspace',82,'',5);
  PERFORM pg_temp.refuses(pg_temp.command('launch_open_workspace',81,'',5),'42501','sibling site');
  PERFORM pg_temp.refuses($q$SELECT * FROM becomuna_auth.launch_read_workspace('f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000011','f6800000-0000-4000-8000-000000000081')$q$,'42501','sibling site read');
END $$;
SELECT set_config('becomuna.actor_person_id','f6800000-0000-4000-8000-000000000004',true);
DO $$
BEGIN
  PERFORM pg_temp.refuses($q$SELECT * FROM becomuna_auth.launch_list_inputs('f6800000-0000-4000-8000-000000000001','f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000011','f6800000-0000-4000-8000-000000000081',NULL,10,NULL)$q$,'42501','other tenant read');
  PERFORM pg_temp.refuses(pg_temp.command('launch_redact_input',81,$q$'f6800000-0000-4000-8000-000000000102','x'$q$,4),'42501','other tenant redaction');
END $$;

RESET ROLE;
DO $$
BEGIN
  -- Audit evidence names paths and digests, never private text.
  IF EXISTS(SELECT 1 FROM audit_events e WHERE e.actor_id='f6800000-0000-4000-8000-000000000003'
    AND e.details::text ~ '(Harbor|working adults|Learn after work|Legal name)') THEN
    RAISE EXCEPTION 'private launch text reached the audit trail';
  END IF;
  IF (SELECT count(DISTINCT e.action) FROM audit_events e WHERE e.actor_id='f6800000-0000-4000-8000-000000000003'
    AND e.action LIKE 'launch\_%')<>11 THEN
    RAISE EXCEPTION 'launch audit coverage changed: %',(SELECT string_agg(DISTINCT action,',') FROM audit_events
      WHERE actor_id='f6800000-0000-4000-8000-000000000003');
  END IF;
  -- Evidence stays immutable even for the table owner.
  PERFORM pg_temp.refuses('UPDATE launch_brief_revisions SET digest=repeat(''0'',64)','23514','brief rewrite');
  PERFORM pg_temp.refuses('DELETE FROM launch_inputs','23514','input delete');
  PERFORM pg_temp.refuses('UPDATE launch_inputs SET label=''x'' WHERE redacted_at IS NULL','23514','input rewrite');
  PERFORM pg_temp.refuses('UPDATE launch_inputs SET label=''x'' WHERE redacted_at IS NOT NULL','23514','removed label restored');
  PERFORM pg_temp.expect((SELECT label FROM launch_inputs WHERE id='f6800000-0000-4000-8000-000000000101'),'Redacted source','removed label is cleared at rest');
  PERFORM pg_temp.refuses('UPDATE launch_decisions SET path=''a.b''','23514','decision rewrite');
  PERFORM pg_temp.refuses('UPDATE launch_proposals SET state=''submitted''','23514','undeciding a proposal');
END $$;
-- The launch row itself was never advanced or activated by workspace commands.
DO $$
BEGIN
  IF (SELECT state FROM launch_workflows WHERE id='f6800000-0000-4000-8000-000000000081')<>'draft'
    OR EXISTS(SELECT 1 FROM operating_authorizations WHERE operation_id='f6800000-0000-4000-8000-000000000021')
    OR EXISTS(SELECT 1 FROM websites WHERE owner_id='f6800000-0000-4000-8000-000000000001') THEN
    RAISE EXCEPTION 'private launch work changed operational or public state';
  END IF;
END $$;

-- With a real authorization the transition review succeeds. Revoking the role
-- or closing the launch then stops every further command.
INSERT INTO operating_authorizations(id,operation_id,issuer_id,kind,valid_from,state)
  VALUES(gen_random_uuid(),'f6800000-0000-4000-8000-000000000021','f6800000-0000-4000-8000-000000000001','institutional',now()-interval '1 hour','approved');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','f6800000-0000-4000-8000-000000000003',true);
DO $$ BEGIN EXECUTE pg_temp.transition('site_operations_transition',2,'approved'); END $$;
RESET ROLE;
UPDATE launch_workflows SET state='cancelled' WHERE id='f6800000-0000-4000-8000-000000000081';
SET LOCAL ROLE becomuna_app;
DO $$ BEGIN PERFORM pg_temp.refuses(pg_temp.transition('site_operations_transition',3,'in_progress'),'23514','closed launch'); END $$;
RESET ROLE;
UPDATE role_assignments SET revoked_at=now() WHERE id='f6800000-0000-4000-8000-000000000041';
SET LOCAL ROLE becomuna_app;
DO $$ BEGIN PERFORM pg_temp.refuses(pg_temp.command('launch_open_workspace',81,''),'42501','revoked role'); END $$;
RESET ROLE;
ROLLBACK;
