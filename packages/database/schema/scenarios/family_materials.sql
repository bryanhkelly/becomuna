-- An organization sells a downloadable file to learners and families. Fixtures roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('f7000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Message school','active'), (pg_temp.k(2),'Other school','active');
INSERT INTO sites(id,name,kind,timezone,status,owner_id) VALUES
  (pg_temp.k(3),'North hall','physical','UTC','active',pg_temp.k(1)), (pg_temp.k(7),'South hall','physical','UTC','active',pg_temp.k(1));
INSERT INTO operations(id,operator_id,name,kind,status) VALUES (pg_temp.k(4),pg_temp.k(1),'Message operation','school','active');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from) VALUES
  (gen_random_uuid(),pg_temp.k(4),pg_temp.k(3),now()-interval '1 day'), (gen_random_uuid(),pg_temp.k(4),pg_temp.k(7),now()-interval '1 day');
INSERT INTO entity_refs(id,organization_id,site_id,operation_id,kind) VALUES
  (pg_temp.k(101),pg_temp.k(1),NULL,NULL,'organization'), (pg_temp.k(102),pg_temp.k(2),NULL,NULL,'organization'),
  (pg_temp.k(103),NULL,pg_temp.k(3),NULL,'site'), (pg_temp.k(107),NULL,pg_temp.k(7),NULL,'site'), (pg_temp.k(104),NULL,NULL,pg_temp.k(4),'operation');
INSERT INTO persons(id,given_name,family_name,status) SELECT pg_temp.k(n), name, 'Fixture', 'active' FROM (VALUES
  (10,'Admin'),(11,'Leader'),(12,'Teacher'),(13,'Facilitator'),(14,'Registrar'),(15,'SouthLeader'),(20,'AdultA'),(21,'AdultB'),(22,'Minor'),(23,'Unknown'),
  (24,'South'),(25,'MinorHelper'),(30,'Guardian'),(31,'Former'),(40,'Outsider')) v(n,name);
INSERT INTO person_operation_profiles(id,person_id,operation_id,display_name,birth_date) SELECT gen_random_uuid(), pg_temp.k(n), pg_temp.k(4), name, born::date FROM (VALUES
  (20,'AdultA','1990-01-01'),(21,'AdultB','1991-01-01'),(22,'Minor','2015-01-01'),(23,'Unknown',NULL),(24,'South','1990-01-01'),(25,'MinorHelper','2012-01-01')) v(n,name,born);
INSERT INTO roles(id,code,name) SELECT gen_random_uuid(), code, code FROM unnest(ARRAY['organization_administrator','site_leader','registrar','teacher','room_facilitator']) code ON CONFLICT (code) DO NOTHING;
-- Other scenarios share this database, so the teacher starts with one permission.
DELETE FROM role_permissions WHERE role_id=(SELECT id FROM roles WHERE code='teacher');
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='teacher'),'read_learner');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(), pg_temp.k(n), r.id, pg_temp.k(scope), now()-interval '1 day'
  FROM (VALUES (10,'organization_administrator',101),(11,'site_leader',103),(15,'site_leader',107),(12,'teacher',104),(13,'room_facilitator',103),(14,'registrar',104),
    (25,'room_facilitator',103),(40,'organization_administrator',102)) v(n,code,scope) JOIN roles r ON r.code=v.code;
INSERT INTO programs(id,publisher_id,title,status) VALUES (pg_temp.k(50),pg_temp.k(1),'Message program','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state) VALUES (pg_temp.k(51),pg_temp.k(50),1,'Fixture','{}','published');
INSERT INTO offerings(id,program_id,title,status) VALUES (pg_temp.k(52),pg_temp.k(50),'Message offering','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state) VALUES (pg_temp.k(53),pg_temp.k(52),pg_temp.k(51),1,'{}','published');
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES (pg_temp.k(54),pg_temp.k(4),pg_temp.k(53),'North','active'), (pg_temp.k(55),pg_temp.k(4),pg_temp.k(53),'South','active');
INSERT INTO deployment_sites(id,deployment_id,site_id) VALUES (gen_random_uuid(),pg_temp.k(54),pg_temp.k(3)), (gen_random_uuid(),pg_temp.k(55),pg_temp.k(7));
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity) VALUES (pg_temp.k(56),pg_temp.k(54),'North class','active','onsite',20), (pg_temp.k(57),pg_temp.k(55),'South class','active','onsite',20);
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES (gen_random_uuid(),pg_temp.k(56),pg_temp.k(12),'teacher',now()-interval '1 day');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at) SELECT pg_temp.k(200+n), pg_temp.k(n), pg_temp.k(CASE n WHEN 24 THEN 55 ELSE 54 END), 'active', now()-interval '1 day' FROM generate_series(20,25) n;
INSERT INTO class_enrollments(id,class_id,enrollment_id,person_id,state,credit_mode,starts_at,deployment_id,operation_id)
  SELECT pg_temp.k(300+n), pg_temp.k(CASE n WHEN 24 THEN 57 ELSE 56 END), pg_temp.k(200+n), pg_temp.k(n), 'active','noncredit',now()-interval '1 day', pg_temp.k(CASE n WHEN 24 THEN 55 ELSE 54 END), pg_temp.k(4) FROM generate_series(20,25) n;
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from,revoked_at) VALUES
  (pg_temp.k(60),pg_temp.k(30),pg_temp.k(22),'{"purchase":true}',pg_temp.k(10),now()-interval '1 day',NULL),
  (pg_temp.k(61),pg_temp.k(31),pg_temp.k(22),'{"purchase":true}',pg_temp.k(10),now()-interval '1 day',now()-interval '1 hour');
INSERT INTO spaces(id,site_id,name,kind,status) VALUES (pg_temp.k(70),pg_temp.k(3),'Room','classroom','active');
INSERT INTO calendars(id,operation_id,name,timezone) VALUES (pg_temp.k(71),pg_temp.k(4),'Fixture','UTC');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES (pg_temp.k(72),pg_temp.k(71),'Session','instruction',now()+interval '1 day',now()+interval '25 hours','scheduled');
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES (pg_temp.k(73),pg_temp.k(56),'onsite',pg_temp.k(72),'scheduled');
INSERT INTO supervision_blocks(id,operation_id,event_id,space_id) VALUES (pg_temp.k(74),pg_temp.k(4),pg_temp.k(72),pg_temp.k(70));
INSERT INTO staff_assignments(id,operation_id,person_id,role,valid_from) VALUES (pg_temp.k(75),pg_temp.k(4),pg_temp.k(13),'facilitator',now()-interval '1 day');
INSERT INTO supervision_staff(id,block_id,person_id,role,staff_assignment_id,operation_id,assigned_by,assigned_at) VALUES (pg_temp.k(76),pg_temp.k(74),pg_temp.k(13),'primary',pg_temp.k(75),pg_temp.k(4),pg_temp.k(10),now());
INSERT INTO accounts(id,status) SELECT pg_temp.k(400+n),'active' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) SELECT pg_temp.k(500+n),pg_temp.k(400+n),pg_temp.k(n),'self',now()-interval '1 hour' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(600+n),pg_temp.k(400+n),'fixture-message-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(500+n),now()-interval '1 minute',now(),'password' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(600+n),pg_temp.k(400+n),pg_temp.k(n),pg_temp.k(500+n),'self','self',now()-interval '1 minute' FROM generate_series(10,40) n WHERE EXISTS (SELECT 1 FROM persons WHERE id=pg_temp.k(n));

CREATE FUNCTION pg_temp.refused(p_sql text, p_state text, p_why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    IF SQLSTATE <> p_state THEN RAISE EXCEPTION '%: expected %, got % %', p_why, p_state, SQLSTATE, SQLERRM; END IF;
    RETURN;
  END;
  RAISE EXCEPTION 'allowed: %', p_why;
END $$;
SELECT becomuna_auth.ensure_role_permission((SELECT id FROM roles WHERE code='organization_administrator'),p)
  FROM unnest(ARRAY['write_catalog','read_catalog','manage_organization','write_finance','read_finance']) p;
SELECT becomuna_auth.ensure_role_permission(becomuna_auth.ensure_role('catalog_only','Catalog'),'write_catalog');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT gen_random_uuid(),pg_temp.k(14),r.id,pg_temp.k(101),now()-interval '1 day' FROM roles r WHERE r.code='catalog_only';
INSERT INTO currencies(id,code,minor_units) VALUES (gen_random_uuid(),'USD',2) ON CONFLICT DO NOTHING;
-- 30 may buy for Minor; 31's authority ended.
INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state) SELECT pg_temp.k(700+n),pg_temp.k(1),'fixture-materials/'||n,'application/pdf',repeat(n::text,64),'restricted' FROM generate_series(1,3) n;
INSERT INTO file_upload_intents(id,organization_id,operation_id,actor_id,content_type,byte_size,sha256,state,expires_at,verified_at,activated_asset_id,scan_provider,scan_reference,activated_at)
  SELECT pg_temp.k(700+n),pg_temp.k(1),pg_temp.k(4),pg_temp.k(10),'application/pdf',10,repeat(n::text,64),'verified',now()+interval '1 hour',now(),pg_temp.k(700+n),'fixture','ok',now() FROM generate_series(1,2) n;

CREATE FUNCTION pg_temp.act(n integer) RETURNS text LANGUAGE sql AS
  $$ SELECT set_config('becomuna.actor_person_id', pg_temp.k(n)::text, true); SELECT 'fixture-message-'||n $$;
CREATE FUNCTION pg_temp.publish(n integer, m integer, file integer, amount numeric) RETURNS uuid LANGUAGE sql AS $$
  SELECT material_id FROM becomuna_auth.publish_material(pg_temp.k(600+n),pg_temp.act(n),pg_temp.k(1),pg_temp.k(4),pg_temp.k(m),
    pg_temp.k(m+1),pg_temp.k(m+2),pg_temp.k(m+3),pg_temp.k(m+4),pg_temp.k(m+5),pg_temp.k(file),'Reading pack '||m,'Practice pages.','pack.pdf',amount,'USD') $$;
CREATE FUNCTION pg_temp.shelf(n integer) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(title||':'||can_buy_for_self||':'||owned,',' ORDER BY title),'') FROM becomuna_auth.list_materials(pg_temp.k(600+n),pg_temp.act(n),50,NULL) $$;
CREATE FUNCTION pg_temp.buy(n integer, m integer, child integer, o integer) RETURNS text LANGUAGE sql AS $$
  SELECT state FROM becomuna_auth.submit_material_purchase(pg_temp.k(600+n),pg_temp.act(n),pg_temp.k(m),pg_temp.k(m+5),
    CASE WHEN child IS NOT NULL THEN pg_temp.k(child) END,pg_temp.k(o),pg_temp.k(o+1),pg_temp.k(o+2)) $$;
CREATE FUNCTION pg_temp.mine(n integer) RETURNS text LANGUAGE sql AS $$
  SELECT coalesce(string_agg(title||':'||coalesce(for_name,'self'),',' ORDER BY title),'') FROM becomuna_auth.list_my_materials(pg_temp.k(600+n),pg_temp.act(n),50,NULL) $$;
CREATE FUNCTION pg_temp.download(n integer, e integer) RETURNS uuid LANGUAGE sql AS $$
  SELECT asset_id FROM becomuna_auth.download_material(pg_temp.k(600+n),pg_temp.act(n),pg_temp.k(e)) $$;

SELECT set_config('becomuna.workspace_organization_id',pg_temp.k(1)::text,true), set_config('becomuna.workspace_organization_wide','true',true),
  set_config('becomuna.workspace_operation_ids',pg_temp.k(4)::text,true);
SET LOCAL ROLE becomuna_app;
DO $$ BEGIN
  PERFORM pg_temp.refused('SELECT pg_temp.publish(14,800,701,5)','42501','catalog without finance sets no price');
  PERFORM pg_temp.refused('SELECT pg_temp.publish(12,800,701,5)','42501','a teacher does not sell');
  PERFORM pg_temp.refused('SELECT pg_temp.publish(40,800,701,5)','42501','another organization');
  PERFORM pg_temp.refused('SELECT pg_temp.publish(10,800,703,5)','42501','a file that was not checked');
  IF pg_temp.publish(10,800,701,0) <> pg_temp.k(800) OR pg_temp.publish(10,800,701,0) <> pg_temp.k(800) THEN RAISE EXCEPTION 'publish or repeat'; END IF;
  PERFORM pg_temp.publish(10,810,702,9.50);
  IF EXISTS (SELECT 1 FROM becomuna_auth.visible_programs(100,NULL) WHERE title LIKE 'Reading pack%')
     OR EXISTS (SELECT 1 FROM becomuna_auth.visible_offerings(100,NULL) WHERE title LIKE 'Reading pack%') THEN RAISE EXCEPTION 'listed as a program'; END IF;
END $$;
SELECT set_config('becomuna.workspace_organization_id','',true), set_config('becomuna.workspace_organization_wide','false',true), set_config('becomuna.workspace_operation_ids','',true);
DO $$ BEGIN
  IF pg_temp.shelf(20) <> 'Reading pack 800:true:false,Reading pack 810:true:false' THEN RAISE EXCEPTION 'adult sees %', pg_temp.shelf(20); END IF;
  IF pg_temp.shelf(22) <> 'Reading pack 800:false:false,Reading pack 810:false:false' THEN RAISE EXCEPTION 'minor sees %', pg_temp.shelf(22); END IF;
  PERFORM pg_temp.act(30);
  IF (SELECT string_agg(children->0->>'name', ',') FROM becomuna_auth.list_materials(pg_temp.k(630),'fixture-message-30',50,NULL)) IS DISTINCT FROM 'Minor Fixture,Minor Fixture' THEN
    RAISE EXCEPTION 'guardian buys for the wrong children'; END IF;
  IF pg_temp.shelf(30) = '' OR pg_temp.shelf(31) <> '' OR pg_temp.shelf(40) <> '' THEN RAISE EXCEPTION 'guardian or outsider shelf'; END IF;
  PERFORM pg_temp.refused('SELECT pg_temp.buy(22,800,NULL,1000)','23514','a learner under 18 buys alone');
  PERFORM pg_temp.refused('SELECT pg_temp.buy(23,800,NULL,1000)','23514','a learner of unknown age buys alone');
  PERFORM pg_temp.refused('SELECT pg_temp.buy(40,800,NULL,1000)','42501','an outsider buys');
  PERFORM pg_temp.refused('SELECT pg_temp.buy(31,800,22,1000)','42501','a former guardian buys');
  PERFORM pg_temp.refused('SELECT pg_temp.buy(30,800,20,1000)','42501','a guardian buys for someone else');
  IF pg_temp.buy(30,800,22,1000) <> 'submitted' OR pg_temp.buy(30,800,22,1000) <> 'submitted' THEN RAISE EXCEPTION 'guardian purchase'; END IF;
  IF pg_temp.mine(22) <> '' THEN RAISE EXCEPTION 'given before it was paid'; END IF;
  PERFORM * FROM becomuna_auth.fulfill_free_personal_purchase(pg_temp.k(630),pg_temp.act(30),pg_temp.k(1000),pg_temp.k(1005),pg_temp.k(1006),pg_temp.k(1007));
  IF pg_temp.mine(22) <> 'Reading pack 800:self' OR pg_temp.mine(30) <> 'Reading pack 800:Minor Fixture' OR pg_temp.mine(20) <> '' THEN
    RAISE EXCEPTION 'who has it: % / % / %', pg_temp.mine(22), pg_temp.mine(30), pg_temp.mine(20); END IF;
  PERFORM pg_temp.act(22);
  IF EXISTS (SELECT 1 FROM becomuna_auth.my_entitlements(50,NULL)) THEN RAISE EXCEPTION 'listed twice in purchases'; END IF;
  IF pg_temp.download(22,1005) <> pg_temp.k(701) OR pg_temp.download(30,1005) <> pg_temp.k(701) THEN RAISE EXCEPTION 'download'; END IF;
  PERFORM pg_temp.refused('SELECT pg_temp.download(20,1005)','42501','someone else downloads');
  PERFORM pg_temp.refused('SELECT pg_temp.buy(30,800,22,1010)','23514','buying the same file twice');
  IF pg_temp.buy(20,810,NULL,1020) <> 'submitted' THEN RAISE EXCEPTION 'paid order'; END IF;
  IF NOT becomuna_auth.purchase_order_has_open_seat(pg_temp.k(1020)) THEN RAISE EXCEPTION 'a file has no seats to run out'; END IF;
  PERFORM pg_temp.refused($q$SELECT * FROM becomuna_auth.fulfill_free_personal_purchase(pg_temp.k(620),pg_temp.act(20),pg_temp.k(1020),pg_temp.k(1025),pg_temp.k(1026),pg_temp.k(1027))$q$,'23514','a paid file for free');
  PERFORM pg_temp.act(20);
  PERFORM pg_temp.refused('SELECT * FROM material_listings','42501','reading the table');
  PERFORM pg_temp.refused('SELECT * FROM material_downloads','42501','reading downloads');
END $$;
RESET ROLE;
-- A refund ends the fulfillment, and the file with it, for the child and the buyer.
UPDATE purchase_fulfillments SET state='refunded' WHERE id=pg_temp.k(1006);
SET LOCAL ROLE becomuna_app;
DO $$ BEGIN
  IF pg_temp.mine(22) <> '' OR pg_temp.mine(30) <> '' THEN RAISE EXCEPTION 'kept after a refund'; END IF;
  PERFORM pg_temp.refused('SELECT pg_temp.download(22,1005)','42501','download after a refund');
END $$;
RESET ROLE;
UPDATE purchase_fulfillments SET state='active' WHERE id=pg_temp.k(1006);
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.workspace_organization_id',pg_temp.k(1)::text,true), set_config('becomuna.workspace_organization_wide','true',true),
  set_config('becomuna.workspace_operation_ids',pg_temp.k(4)::text,true);
DO $$ DECLARE v text; BEGIN
  SELECT string_agg(title||':'||amount::numeric(9,2)||':'||sold,',' ORDER BY title) INTO v FROM becomuna_auth.list_organization_materials(pg_temp.k(610),pg_temp.act(10),pg_temp.k(1),50,NULL);
  IF v <> 'Reading pack 800:0.00:1,Reading pack 810:9.50:0' THEN RAISE EXCEPTION 'seller list %', v; END IF;
  IF (SELECT first_downloaded_at FROM becomuna_auth.organization_material_sales(pg_temp.k(1),50) WHERE order_id=pg_temp.k(1000)) IS NULL THEN RAISE EXCEPTION 'download not shown to the seller'; END IF;
  PERFORM pg_temp.refused('SELECT * FROM becomuna_auth.list_organization_materials(pg_temp.k(612),pg_temp.act(12),pg_temp.k(1),50,NULL)','42501','a teacher reads sales');
  PERFORM pg_temp.refused('SELECT * FROM becomuna_auth.withdraw_material(pg_temp.k(612),pg_temp.act(12),pg_temp.k(1),pg_temp.k(800))','42501','a teacher withdraws');
  PERFORM * FROM becomuna_auth.withdraw_material(pg_temp.k(610),pg_temp.act(10),pg_temp.k(1),pg_temp.k(800));
  PERFORM * FROM becomuna_auth.withdraw_material(pg_temp.k(610),pg_temp.act(10),pg_temp.k(1),pg_temp.k(800));
END $$;
SELECT set_config('becomuna.workspace_organization_id','',true), set_config('becomuna.workspace_organization_wide','false',true), set_config('becomuna.workspace_operation_ids','',true);
DO $$ BEGIN
  IF pg_temp.shelf(20) <> 'Reading pack 810:true:false' THEN RAISE EXCEPTION 'still sold after withdrawal'; END IF;
  IF pg_temp.download(22,1005) IS NULL THEN RAISE EXCEPTION 'withdrawal took it back'; END IF;
END $$;
ROLLBACK;
