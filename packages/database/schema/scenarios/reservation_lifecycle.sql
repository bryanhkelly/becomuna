-- Claiming a held final seat preserves the reservation and cannot double-book.
BEGIN;
INSERT INTO deployments(id,operation_id,offering_version_id,name,state,starts_at,ends_at)
VALUES ('00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000008','Current reservation cohort','active',now()-interval '1 day',now()+interval '1 day');
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity,starts_at,ends_at)
VALUES ('00000000-0000-4000-8000-000000001501','00000000-0000-4000-8000-000000001500','Final seat','active','online_live',1,now(),now()+interval '1 day');
INSERT INTO enrollments(id,person_id,deployment_id,state,starts_at)
VALUES ('00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000001500','active',now()-interval '1 hour'),
       ('00000000-0000-4000-8000-000000001503','00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-000000001500','active',now()-interval '1 hour');
INSERT INTO registration_windows(id,deployment_id,class_id,opens_at,audience,eligibility,state)
VALUES ('00000000-0000-4000-8000-000000001504','00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000001501',now()-interval '1 hour','open','{}','open');
INSERT INTO waitlist_entries(id,window_id,person_id,state,queued_at)
VALUES ('00000000-0000-4000-8000-000000001505','00000000-0000-4000-8000-000000001504','00000000-0000-4000-8000-00000000000b','offered',now());
INSERT INTO seat_reservations(id,waitlist_id,expires_at,state)
VALUES ('00000000-0000-4000-8000-000000001506','00000000-0000-4000-8000-000000001505',now()+interval '1 hour','held');
DO $$ BEGIN
  BEGIN
    PERFORM claim_class_seat('00000000-0000-4000-8000-000000001506','00000000-0000-4000-8000-000000000014','00000000-0000-4000-8000-000000001503','00000000-0000-4000-8000-000000001507','noncredit');
    RAISE EXCEPTION 'other learner claimed reservation';
  EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%another learner%' THEN RAISE; END IF; END;
  BEGIN
    PERFORM claim_class_seat('00000000-0000-4000-8000-000000001506','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-000000001507','invalid');
    RAISE EXCEPTION 'invalid credit mode accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  IF (SELECT state FROM seat_reservations WHERE id='00000000-0000-4000-8000-000000001506')<>'held' THEN RAISE EXCEPTION 'failed claim lost hold'; END IF;
END $$;
SELECT claim_class_seat('00000000-0000-4000-8000-000000001506','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-000000001507','noncredit');
SELECT claim_class_seat('00000000-0000-4000-8000-000000001506','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-000000001507','noncredit');
DO $$ BEGIN
  BEGIN
    PERFORM claim_class_seat('00000000-0000-4000-8000-000000001506','00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-000000001502','00000000-0000-4000-8000-000000001508','noncredit');
    RAISE EXCEPTION 'hold consumed twice';
  EXCEPTION WHEN check_violation THEN IF SQLERRM NOT LIKE '%already consumed%' THEN RAISE; END IF; END;
END $$;
COMMIT;
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM seat_reservations sr JOIN waitlist_entries w ON w.id=sr.waitlist_id JOIN class_enrollments ce ON ce.id=sr.class_enrollment_id
    WHERE sr.id='00000000-0000-4000-8000-000000001506' AND sr.state='consumed' AND w.state='accepted' AND ce.person_id=w.person_id AND ce.state='active')
  OR (SELECT count(*) FROM class_enrollments WHERE class_id='00000000-0000-4000-8000-000000001501')<>1 THEN RAISE EXCEPTION 'claim readback failed'; END IF;
END $$;
-- A second managed-device session tests idle expiration and policy revocation without conflating device pairing with authentication.
BEGIN;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method,registered_device_id,site_id,device_policy_id,shared_device)
VALUES ('00000000-0000-4000-8000-000000001510','00000000-0000-4000-8000-000000001202','synthetic-idle-test','2026-06-06 15:00:00+00','00000000-0000-4000-8000-00000000000e','00000000-0000-4000-8000-000000001203','2026-06-06 12:00:00+00','2026-06-06 12:00:00+00','password','00000000-0000-4000-8000-000000001201','00000000-0000-4000-8000-000000000003','00000000-0000-4000-8000-000000001200',true);
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
VALUES ('00000000-0000-4000-8000-000000001511','00000000-0000-4000-8000-000000001510','00000000-0000-4000-8000-000000001202','00000000-0000-4000-8000-00000000000e','00000000-0000-4000-8000-000000001203','self','self','2026-06-06 12:00:00+00');
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM session_status('00000000-0000-4000-8000-000000001510','2026-06-06 12:14:00+00') WHERE allowed) THEN RAISE EXCEPTION 'valid device denied'; END IF;
  IF NOT EXISTS(SELECT 1 FROM session_status('00000000-0000-4000-8000-000000001510','2026-06-06 12:15:00+00') WHERE NOT allowed AND code='session_idle') THEN RAISE EXCEPTION 'idle timeout failed'; END IF;
END $$;
UPDATE site_device_registrations SET state='suspended' WHERE id='00000000-0000-4000-8000-000000001201';
DO $$ BEGIN
  IF NOT EXISTS(SELECT 1 FROM session_status('00000000-0000-4000-8000-000000001510','2026-06-06 12:14:00+00') WHERE NOT allowed AND code='device_not_authorized') THEN RAISE EXCEPTION 'suspended device permitted'; END IF;
END $$;
ROLLBACK;

-- A second final-seat offer is committed for two genuinely competing claim transactions.
BEGIN;
INSERT INTO classes(id,deployment_id,title,state,delivery_mode,capacity,starts_at,ends_at)
VALUES ('00000000-0000-4000-8000-000000001520','00000000-0000-4000-8000-000000001500','Concurrent final seat','active','online_live',1,now(),now()+interval '1 day');
INSERT INTO registration_windows(id,deployment_id,class_id,opens_at,audience,eligibility,state)
VALUES ('00000000-0000-4000-8000-000000001521','00000000-0000-4000-8000-000000001500','00000000-0000-4000-8000-000000001520',now()-interval '1 hour','open','{}','open');
INSERT INTO waitlist_entries(id,window_id,person_id,state,queued_at)
VALUES ('00000000-0000-4000-8000-000000001522','00000000-0000-4000-8000-000000001521','00000000-0000-4000-8000-00000000000b','offered',now());
INSERT INTO seat_reservations(id,waitlist_id,expires_at,state)
VALUES ('00000000-0000-4000-8000-000000001523','00000000-0000-4000-8000-000000001522',now()+interval '1 hour','held');
COMMIT;
