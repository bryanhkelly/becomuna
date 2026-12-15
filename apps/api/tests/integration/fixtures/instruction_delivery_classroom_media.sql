BEGIN;

-- Approved instructional video linked to the WS-03 facilitated lab class.
INSERT INTO courses(id,publisher_id,title) VALUES
('f3b00000-0000-4000-8000-000000000001',
 'f1000000-0000-4000-8000-000000000001',
 'WS-03 classroom media course');

INSERT INTO course_versions(id,course_id,revision,title,state,published_at) VALUES
('f3b00000-0000-4000-8000-000000000002',
 'f3b00000-0000-4000-8000-000000000001',
 1,'WS-03 classroom media v1','published',now() - interval '1 day');

INSERT INTO course_units(id,course_version_id,title,position) VALUES
('f3b00000-0000-4000-8000-000000000003',
 'f3b00000-0000-4000-8000-000000000002','Unit',1);

INSERT INTO lessons(id,unit_id,title,position) VALUES
('f3b00000-0000-4000-8000-000000000004',
 'f3b00000-0000-4000-8000-000000000003','Lesson',1);

INSERT INTO activities(id,lesson_id,title,kind,position,configuration) VALUES
('f3b00000-0000-4000-8000-000000000005',
 'f3b00000-0000-4000-8000-000000000004',
 'WS-03 instructional video','video',1,'{}');

INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES
('f3b00000-0000-4000-8000-000000000006',
 'f1000000-0000-4000-8000-000000000001',
 'ws03/classroom/test-video.mp4','video/mp4',
 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb','owned');

INSERT INTO file_upload_intents(
 id,organization_id,operation_id,actor_id,content_type,byte_size,sha256,state,
 expires_at,verified_at,activated_asset_id,scan_provider,scan_reference,activated_at
) VALUES
('f3b00000-0000-4000-8000-000000000007',
 'f1000000-0000-4000-8000-000000000001',
 'f1000000-0000-4000-8000-000000000006',
 'f1000000-0000-4000-8000-000000000021',
 'video/mp4',128,
 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
 'verified',now() + interval '1 day',now() - interval '1 day',
 'f3b00000-0000-4000-8000-000000000006',
 'fixture','ws03-classroom-video',now() - interval '1 day');

INSERT INTO activity_assets(id,activity_id,asset_id,position) VALUES
('f3b00000-0000-4000-8000-000000000008',
 'f3b00000-0000-4000-8000-000000000005',
 'f3b00000-0000-4000-8000-000000000006',1);

INSERT INTO asset_rights_grants(id,asset_id,grantee_id,purpose,valid_from) VALUES
('f3b00000-0000-4000-8000-000000000009',
 'f3b00000-0000-4000-8000-000000000006',
 'f1000000-0000-4000-8000-000000000001','instruction',now() - interval '1 day');

INSERT INTO content_manifests(id,course_version_id,digest,approved_by,published_at) VALUES
('f3b00000-0000-4000-8000-00000000000a',
 'f3b00000-0000-4000-8000-000000000002',
 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
 'f1000000-0000-4000-8000-000000000021',now() - interval '1 day');

INSERT INTO content_manifest_items(id,manifest_id,asset_id,rights_grant_id,digest,usage_kind) VALUES
('f3b00000-0000-4000-8000-00000000000b',
 'f3b00000-0000-4000-8000-00000000000a',
 'f3b00000-0000-4000-8000-000000000006',
 'f3b00000-0000-4000-8000-000000000009',
 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
 'instruction');

INSERT INTO publication_review_decisions(id,course_version_id,reviewer_id,decision,claim_key,decided_at) VALUES
('f3b00000-0000-4000-8000-00000000000c',
 'f3b00000-0000-4000-8000-000000000002',
 'f1000000-0000-4000-8000-000000000021',
 'approved','ws03-classroom-video',now() - interval '1 day');

INSERT INTO course_adoptions(id,operation_id,course_version_id,approved_by,valid_from) VALUES
('f3b00000-0000-4000-8000-00000000000d',
 'f1000000-0000-4000-8000-000000000006',
 'f3b00000-0000-4000-8000-000000000002',
 'f1000000-0000-4000-8000-000000000021',now() - interval '1 day');

INSERT INTO class_curriculum_adoptions(id,class_id,adoption_id,valid_from) VALUES
('f3b00000-0000-4000-8000-00000000000e',
 'f2000000-0000-4000-8000-000000000001',
 'f3b00000-0000-4000-8000-00000000000d',now() - interval '1 day');

COMMIT;