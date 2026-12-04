-- Disposable only after the prior indexed directory fixture and this candidate.
BEGIN;
INSERT INTO persons(id,given_name,family_name,status) VALUES('44000000-0000-4000-8000-000000000301','Harbor','Literacy','active'),('44000000-0000-4000-8000-000000000302','Harbor','Literacy Hidden','active');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES('44000000-0000-4000-8000-000000000303','44000000-0000-4000-8000-000000000301','44000000-0000-4000-8000-000000000131','44000000-0000-4000-8000-000000000111',now()-interval '1 hour'),('44000000-0000-4000-8000-000000000304','44000000-0000-4000-8000-000000000302','44000000-0000-4000-8000-000000000131','44000000-0000-4000-8000-000000000115',now()-interval '1 hour');
INSERT INTO permissions(id,code) VALUES('44000000-0000-4000-8000-000000000305','read_catalog') ON CONFLICT(code) DO NOTHING;
INSERT INTO role_permissions(id,role_id,permission_id) SELECT '44000000-0000-4000-8000-000000000306','44000000-0000-4000-8000-000000000131',id FROM permissions WHERE code='read_catalog';
INSERT INTO programs(id,publisher_id,title,status) VALUES('44000000-0000-4000-8000-000000000310','44000000-0000-4000-8000-000000000001','Harbor Literacy Program','active'),('44000000-0000-4000-8000-000000000311','44000000-0000-4000-8000-000000000100','Harbor Literacy Hidden Program','active');
INSERT INTO program_versions(id,program_id,revision,description,configuration,state,published_at) VALUES('44000000-0000-4000-8000-000000000312','44000000-0000-4000-8000-000000000310',1,'fixture','{}','published',now());
INSERT INTO offerings(id,program_id,title,status) VALUES('44000000-0000-4000-8000-000000000313','44000000-0000-4000-8000-000000000310','Fixture Offering','available');
INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state,published_at) VALUES('44000000-0000-4000-8000-000000000314','44000000-0000-4000-8000-000000000313','44000000-0000-4000-8000-000000000312',1,'{}','published',now());
INSERT INTO deployments(id,operation_id,offering_version_id,name,state) VALUES('44000000-0000-4000-8000-000000000315','44000000-0000-4000-8000-000000000101','44000000-0000-4000-8000-000000000314','Fixture Deployment','active');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode) VALUES('44000000-0000-4000-8000-000000000316','44000000-0000-4000-8000-000000000315','Harbor Literacy Class','active','online_live'),('44000000-0000-4000-8000-000000000317','44000000-0000-4000-8000-000000000315','Harbor Literacy Hidden Class','active','online_live');
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES('44000000-0000-4000-8000-000000000318','44000000-0000-4000-8000-000000000316','44000000-0000-4000-8000-000000000002','teacher',now()-interval '1 hour');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','44000000-0000-4000-8000-000000000002',true);
DO $test$ DECLARE p record; total integer; paged uuid[]; full_ids uuid[]; BEGIN
 SELECT array_agg(id ORDER BY relevance DESC,kind,id) INTO full_ids FROM becomuna_auth.search_directory_page('44000000-0000-4000-8000-000000000012',repeat('a',64),'44000000-0000-4000-8000-000000000001','harbor literacy',100);
 IF cardinality(full_ids)<>6 OR full_ids && ARRAY['44000000-0000-4000-8000-000000000302','44000000-0000-4000-8000-000000000311','44000000-0000-4000-8000-000000000317','44000000-0000-4000-8000-000000000105']::uuid[] THEN RAISE EXCEPTION 'incorrect visible search set: %',full_ids; END IF;
 SELECT * INTO p FROM becomuna_auth.search_directory_page('44000000-0000-4000-8000-000000000012',repeat('a',64),'44000000-0000-4000-8000-000000000001','harbor literacy',1);
 SELECT array_agg(id ORDER BY relevance DESC,kind,id) INTO paged FROM becomuna_auth.search_directory_page('44000000-0000-4000-8000-000000000012',repeat('a',64),'44000000-0000-4000-8000-000000000001','harbor literacy',100,p.relevance,p.kind,p.id);
 IF ARRAY[p.id]||paged IS DISTINCT FROM full_ids THEN RAISE EXCEPTION 'pagination mismatch'; END IF;
 BEGIN PERFORM becomuna_auth.search_directory_page('44000000-0000-4000-8000-000000000012',repeat('a',64),'44000000-0000-4000-8000-000000000001','harbor literacy',10,0,NULL,NULL); RAISE EXCEPTION 'incomplete cursor accepted'; EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
END $test$;
SELECT * FROM becomuna_auth.search_directory_page('44000000-0000-4000-8000-000000000012',repeat('a',64),'44000000-0000-4000-8000-000000000001','harbor literacy',100);
RESET ROLE;
COMMIT;
