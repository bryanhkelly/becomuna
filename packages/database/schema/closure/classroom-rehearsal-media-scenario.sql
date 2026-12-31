-- Canonical regression for migration 0058 classroom rehearsal media eligibility.
-- Prerequisites: the numbered migration chain and the API foundation seed
-- (run_scenarios.py prepares both).
-- Synthetic file metadata is not evidence of a real object-store transfer.
BEGIN;
DO $$ BEGIN
  IF current_database() NOT LIKE 'becomuna_test_%' THEN
    RAISE EXCEPTION 'rehearsal scenario requires disposable database';
  END IF;
END $$;

-- The product's teacher role, for the operation, and a room.
SELECT becomuna_auth.ensure_role_permission(becomuna_auth.ensure_role('teacher','Teacher'),'manage_delivery');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) SELECT 'f3100000-0000-4000-8000-000000000030','f1000000-0000-4000-8000-000000000021',id,'f1000000-0000-4000-8000-000000000071',now()-interval '1 day' FROM roles WHERE code='teacher';
INSERT INTO spaces(id,site_id,name,capacity,kind,status) VALUES('f3100000-0000-4000-8000-000000000031','f1000000-0000-4000-8000-000000000004','Rehearsal room',2,'classroom','active');

INSERT INTO classes(id,deployment_id,title,state,delivery_mode,starts_at,ends_at) VALUES('f3100000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000010','Rehearsal-only synthetic class','active','facilitated',now()-interval '1 day',now()+interval '2 days');

INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from) VALUES('f3100000-0000-4000-8000-000000000002','f3100000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000021','teacher',now()-interval '1 day');

INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES('f3100000-0000-4000-8000-000000000003','f1000000-0000-4000-8000-000000000040','Rehearsal-only synthetic occurrence','instruction',now()+interval '1 hour',now()+interval '2 hours','scheduled');

INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state) VALUES('f3100000-0000-4000-8000-000000000004','f3100000-0000-4000-8000-000000000001','facilitated','f3100000-0000-4000-8000-000000000003','scheduled');

INSERT INTO session_staff(id,session_id,person_id,role) VALUES('f3100000-0000-4000-8000-000000000005','f3100000-0000-4000-8000-000000000004','f1000000-0000-4000-8000-000000000021','facilitator');

INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state) SELECT 'f3100000-0000-4000-8000-000000000006',id,'f3100000-0000-4000-8000-000000000031',starts_at,ends_at,'confirmed' FROM calendar_events WHERE id='f3100000-0000-4000-8000-000000000003';

INSERT INTO courses(id,publisher_id,title) VALUES('f3100000-0000-4000-8000-000000000007','f1000000-0000-4000-8000-000000000001','Synthetic approved rehearsal course');

INSERT INTO course_versions(id,course_id,revision,title,state,published_at) VALUES('f3100000-0000-4000-8000-000000000008','f3100000-0000-4000-8000-000000000007',1,'Synthetic rehearsal course v1','published',now()-interval '1 day');

INSERT INTO course_units(id,course_version_id,title,position) VALUES('f3100000-0000-4000-8000-000000000009','f3100000-0000-4000-8000-000000000008','Unit',1);

INSERT INTO lessons(id,unit_id,title,position) VALUES('f3100000-0000-4000-8000-000000000010','f3100000-0000-4000-8000-000000000009','Lesson',1);

INSERT INTO activities(id,lesson_id,title,kind,position,configuration) VALUES('f3100000-0000-4000-8000-000000000011','f3100000-0000-4000-8000-000000000010','Approved synthetic video','video',1,'{}');

INSERT INTO assets(id,owner_id,storage_key,mime_type,digest,rights_state) VALUES('f3100000-0000-4000-8000-000000000012','f1000000-0000-4000-8000-000000000001','synthetic-rehearsal/test-video.mp4','video/mp4','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','owned');

INSERT INTO file_upload_intents(id,organization_id,operation_id,actor_id,content_type,byte_size,sha256,state,expires_at,verified_at,activated_asset_id,scan_provider,scan_reference,activated_at) VALUES('f3100000-0000-4000-8000-000000000012','f1000000-0000-4000-8000-000000000001','f1000000-0000-4000-8000-000000000006','f1000000-0000-4000-8000-000000000021','video/mp4',128,'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','verified',now()+interval '1 day',now()-interval '1 day','f3100000-0000-4000-8000-000000000012','fixture','synthetic-rehearsal-clearance',now()-interval '1 day');

INSERT INTO activity_assets(id,activity_id,asset_id,position) VALUES('f3100000-0000-4000-8000-000000000013','f3100000-0000-4000-8000-000000000011','f3100000-0000-4000-8000-000000000012',1);

INSERT INTO asset_rights_grants(id,asset_id,grantee_id,purpose,valid_from) VALUES('f3100000-0000-4000-8000-000000000014','f3100000-0000-4000-8000-000000000012','f1000000-0000-4000-8000-000000000001','instruction',now()-interval '1 day');

INSERT INTO content_manifests(id,course_version_id,digest,approved_by,published_at) VALUES('f3100000-0000-4000-8000-000000000015','f3100000-0000-4000-8000-000000000008','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','f1000000-0000-4000-8000-000000000021',now()-interval '1 day');

INSERT INTO content_manifest_items(id,manifest_id,asset_id,rights_grant_id,digest,usage_kind) VALUES('f3100000-0000-4000-8000-000000000016','f3100000-0000-4000-8000-000000000015','f3100000-0000-4000-8000-000000000012','f3100000-0000-4000-8000-000000000014','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa','instruction');

INSERT INTO publication_review_decisions(id,course_version_id,reviewer_id,decision,claim_key,decided_at) VALUES('f3100000-0000-4000-8000-000000000017','f3100000-0000-4000-8000-000000000008','f1000000-0000-4000-8000-000000000021','approved','synthetic-rehearsal',now()-interval '1 day');

INSERT INTO course_adoptions(id,operation_id,course_version_id,approved_by,valid_from) VALUES('f3100000-0000-4000-8000-000000000018','f1000000-0000-4000-8000-000000000006','f3100000-0000-4000-8000-000000000008','f1000000-0000-4000-8000-000000000021',now()-interval '1 day');

INSERT INTO class_curriculum_adoptions(id,class_id,adoption_id,valid_from) VALUES('f3100000-0000-4000-8000-000000000019','f3100000-0000-4000-8000-000000000001','f3100000-0000-4000-8000-000000000018',now()-interval '1 day');

INSERT INTO session_activities(id,session_id,activity_id,position) VALUES('f3100000-0000-4000-8000-000000000020','f3100000-0000-4000-8000-000000000004','f3100000-0000-4000-8000-000000000011',1);

INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state) VALUES('f3100000-0000-4000-8000-000000000021','f1000000-0000-4000-8000-000000000040','Synthetic live media comparison','instruction',now()-interval '10 minutes',now()+interval '15 minutes','scheduled');

INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state,actual_start) VALUES('f3100000-0000-4000-8000-000000000022','f3100000-0000-4000-8000-000000000001','facilitated','f3100000-0000-4000-8000-000000000021','in_progress',now()-interval '5 minutes');

INSERT INTO session_staff(id,session_id,person_id,role) VALUES('f3100000-0000-4000-8000-000000000023','f3100000-0000-4000-8000-000000000022','f1000000-0000-4000-8000-000000000021','facilitator');

INSERT INTO session_activities(id,session_id,activity_id,position) VALUES('f3100000-0000-4000-8000-000000000024','f3100000-0000-4000-8000-000000000022','f3100000-0000-4000-8000-000000000011',1);

INSERT INTO session_delivery_runs(id,session_id,delivery_mode,facilitator_id,state,started_at) VALUES('f3100000-0000-4000-8000-000000000025','f3100000-0000-4000-8000-000000000022','facilitated','f1000000-0000-4000-8000-000000000021','running',now()-interval '5 minutes');

SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.workspace_organization_id','f1000000-0000-4000-8000-000000000001',true);
SELECT set_config('becomuna.workspace_operation_ids','f1000000-0000-4000-8000-000000000006',true);
SELECT set_config('becomuna.actor_person_id','f1000000-0000-4000-8000-000000000021',true);
DO $$ BEGIN
  IF NOT becomuna_auth.instruction_classroom_rehearsal_allowed('f3100000-0000-4000-8000-000000000004')
    OR (SELECT count(*) FROM becomuna_auth.instruction_classroom_rehearsal_media('f3100000-0000-4000-8000-000000000004',NULL))<>1
    OR (SELECT count(*) FROM becomuna_auth.instruction_classroom_rehearsal_media('f3100000-0000-4000-8000-000000000004','f3100000-0000-4000-8000-000000000012'))<>1
    OR EXISTS(SELECT 1 FROM becomuna_auth.instruction_classroom_rehearsal_media('f3100000-0000-4000-8000-000000000004','f3100000-0000-4000-8000-000000000099'))
    OR has_function_privilege(current_user,'becomuna_auth.instruction_classroom_eligible_media(uuid,uuid)','EXECUTE')
    OR (SELECT count(*) FROM becomuna_auth.instruction_classroom_media('f3100000-0000-4000-8000-000000000025',NULL))<>1
    OR becomuna_auth.instruction_classroom_rehearsal_allowed('f3100000-0000-4000-8000-000000000022')
    OR EXISTS(SELECT 1 FROM becomuna_auth.instruction_classroom_media('f3100000-0000-4000-8000-000000000004',NULL))
  THEN RAISE EXCEPTION 'staff media or lifecycle isolation failed'; END IF;
END $$;
SELECT set_config('becomuna.actor_person_id','f1000000-0000-4000-8000-000000000020',true);
DO $$ BEGIN
  IF becomuna_auth.instruction_classroom_rehearsal_allowed('f3100000-0000-4000-8000-000000000004')
    OR EXISTS(SELECT 1 FROM becomuna_auth.instruction_classroom_rehearsal_media('f3100000-0000-4000-8000-000000000004',NULL))
    OR EXISTS(SELECT 1 FROM becomuna_auth.instruction_classroom_media('f3100000-0000-4000-8000-000000000025',NULL))
  THEN RAISE EXCEPTION 'learner accessed staff or unpaired live media'; END IF;
END $$;
SELECT set_config('becomuna.actor_person_id','f1000000-0000-4000-8000-000000000027',true);
DO $$ BEGIN
  IF becomuna_auth.instruction_classroom_rehearsal_allowed('f3100000-0000-4000-8000-000000000004')
    OR EXISTS(SELECT 1 FROM becomuna_auth.instruction_classroom_rehearsal_media('f3100000-0000-4000-8000-000000000004',NULL))
  THEN RAISE EXCEPTION 'outsider accessed rehearsal'; END IF;
END $$;
SELECT set_config('becomuna.actor_person_id','f1000000-0000-4000-8000-000000000021',true);
SELECT set_config('becomuna.workspace_organization_id','f1000000-0000-4000-8000-000000000002',true);
SELECT set_config('becomuna.workspace_operation_ids','',true);
DO $$ BEGIN
  BEGIN
    PERFORM becomuna_auth.instruction_classroom_rehearsal_allowed('f3100000-0000-4000-8000-000000000004');
    RAISE EXCEPTION 'wrong workspace allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM class_sessions WHERE id='f3100000-0000-4000-8000-000000000004'
    AND state='scheduled' AND actual_start IS NULL AND actual_end IS NULL)
    OR EXISTS(SELECT 1 FROM class_enrollments WHERE class_id='f3100000-0000-4000-8000-000000000001')
    OR EXISTS(SELECT 1 FROM session_participants WHERE session_id='f3100000-0000-4000-8000-000000000004')
    OR EXISTS(SELECT 1 FROM session_delivery_runs WHERE session_id='f3100000-0000-4000-8000-000000000004')
    OR EXISTS(SELECT 1 FROM session_attendance a JOIN session_participants p ON p.id=a.participant_id WHERE p.session_id='f3100000-0000-4000-8000-000000000004')
    OR EXISTS(SELECT 1 FROM session_activity_releases rel JOIN session_delivery_runs r ON r.id=rel.run_id WHERE r.session_id='f3100000-0000-4000-8000-000000000004')
  THEN RAISE EXCEPTION 'rehearsal created operational records'; END IF;
END $$;
UPDATE asset_rights_grants SET revoked_at=now(),revoked_by='f1000000-0000-4000-8000-000000000021' WHERE id='f3100000-0000-4000-8000-000000000014' AND revoked_at IS NULL;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.workspace_organization_id','f1000000-0000-4000-8000-000000000001',true);
SELECT set_config('becomuna.workspace_operation_ids','f1000000-0000-4000-8000-000000000006',true);
DO $$ BEGIN
  IF NOT becomuna_auth.instruction_classroom_rehearsal_allowed('f3100000-0000-4000-8000-000000000004')
    OR EXISTS(SELECT 1 FROM becomuna_auth.instruction_classroom_rehearsal_media('f3100000-0000-4000-8000-000000000004',NULL))
    OR EXISTS(SELECT 1 FROM becomuna_auth.instruction_classroom_media('f3100000-0000-4000-8000-000000000025',NULL))
  THEN RAISE EXCEPTION 'revoked media still available or authorized empty rehearsal denied'; END IF;
END $$;
RESET ROLE;
ROLLBACK;
SELECT 'classroom rehearsal isolation and rights regression passed' AS evidence;
