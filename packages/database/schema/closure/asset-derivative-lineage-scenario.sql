-- Disposable only; requires consent and indexed directory search fixtures.
-- Synthetic upload clearance rows test database lineage, not real scanner or storage.
BEGIN;
INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES
 ('44000000-0000-4000-8000-000000000201','44000000-0000-4000-8000-000000000001','fixture/source','image/jpeg',repeat('a',64),'restricted'),
 ('44000000-0000-4000-8000-000000000202','44000000-0000-4000-8000-000000000001','fixture/thumbnail','image/png',repeat('b',64),'restricted'),
 ('44000000-0000-4000-8000-000000000203','44000000-0000-4000-8000-000000000100','fixture/foreign','image/png',repeat('c',64),'restricted'),
 ('44000000-0000-4000-8000-000000000204','44000000-0000-4000-8000-000000000001','fixture/uncleared','image/png',repeat('d',64),'restricted');
INSERT INTO file_upload_intents(id,organization_id,operation_id,actor_id,content_type,byte_size,sha256,state,expires_at,verified_at,activated_asset_id,scan_provider,scan_reference,activated_at) VALUES
 ('44000000-0000-4000-8000-000000000201','44000000-0000-4000-8000-000000000001','44000000-0000-4000-8000-000000000101','44000000-0000-4000-8000-000000000002','image/jpeg',100,repeat('a',64),'verified',now()+interval '1 hour',now(),'44000000-0000-4000-8000-000000000201','fixture','source',now()),
 ('44000000-0000-4000-8000-000000000202','44000000-0000-4000-8000-000000000001','44000000-0000-4000-8000-000000000101','44000000-0000-4000-8000-000000000002','image/png',50,repeat('b',64),'verified',now()+interval '1 hour',now(),'44000000-0000-4000-8000-000000000202','fixture','thumbnail',now()),
 ('44000000-0000-4000-8000-000000000203','44000000-0000-4000-8000-000000000100','44000000-0000-4000-8000-000000000102','44000000-0000-4000-8000-000000000003','image/png',50,repeat('c',64),'verified',now()+interval '1 hour',now(),'44000000-0000-4000-8000-000000000203','fixture','foreign',now());
INSERT INTO asset_derivatives(id,source_asset_id,derivative_asset_id,source_sha256,derivative_sha256,processor,maximum_dimension,width,height) VALUES('44000000-0000-4000-8000-000000000210','44000000-0000-4000-8000-000000000201','44000000-0000-4000-8000-000000000202',repeat('a',64),repeat('b',64),'ffmpeg-thumbnail-v1',128,128,64);
DO $test$ BEGIN
 BEGIN INSERT INTO asset_derivatives VALUES('44000000-0000-4000-8000-000000000211',now(),'44000000-0000-4000-8000-000000000201','44000000-0000-4000-8000-000000000203',repeat('a',64),repeat('c',64),'ffmpeg-thumbnail-v1',256,256,128); RAISE EXCEPTION 'cross owner accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN INSERT INTO asset_derivatives VALUES('44000000-0000-4000-8000-000000000212',now(),'44000000-0000-4000-8000-000000000201','44000000-0000-4000-8000-000000000204',repeat('a',64),repeat('d',64),'ffmpeg-thumbnail-v1',256,256,128); RAISE EXCEPTION 'uncleared derivative accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN INSERT INTO asset_derivatives VALUES('44000000-0000-4000-8000-000000000213',now(),'44000000-0000-4000-8000-000000000201','44000000-0000-4000-8000-000000000202',repeat('e',64),repeat('b',64),'ffmpeg-thumbnail-v1',256,256,128); RAISE EXCEPTION 'wrong digest accepted'; EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN UPDATE asset_derivatives SET width=32 WHERE id='44000000-0000-4000-8000-000000000210'; RAISE EXCEPTION 'lineage mutable'; EXCEPTION WHEN check_violation THEN NULL; END;
 IF (SELECT count(*) FROM asset_derivatives)<>1 THEN RAISE EXCEPTION 'unexpected derivative count'; END IF;
 IF has_table_privilege('becomuna_app','public.asset_derivatives','SELECT,INSERT,UPDATE,DELETE') OR has_table_privilege('becomuna_api_runtime','public.asset_derivatives','SELECT,INSERT,UPDATE,DELETE') THEN RAISE EXCEPTION 'raw derivative access exposed'; END IF;
END $test$;
SELECT id,source_asset_id,derivative_asset_id,processor,width,height FROM asset_derivatives;
COMMIT;
