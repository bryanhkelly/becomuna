-- Requires migration 0140-class-announcements-and-alerts, the core.sql
-- fixtures and the command sessions from authorized_commands.sql and grade_release.sql. A class's
-- teacher announces to its learners and their learning guardians; a learner
-- cannot. Withdrawal archives the notifications. Only an organization
-- manager sends an alert, which is emergency class and counts its recipients.
\set ON_ERROR_STOP on
BEGIN;

INSERT INTO entity_refs(id,organization_id,kind)
  SELECT 'fe300000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000001','organization'
  WHERE NOT EXISTS (SELECT 1 FROM entity_refs
    WHERE organization_id='00000000-0000-4000-8000-000000000001' AND kind='organization');
INSERT INTO class_staff_assignments(id,class_id,person_id,role,valid_from)
  SELECT 'fe300000-0000-4000-8000-000000000002','00000000-0000-4000-8000-000000000010','00000000-0000-4000-8000-00000000000c','teacher',now()-interval '1 hour'
  WHERE NOT EXISTS (SELECT 1 FROM class_staff_assignments
    WHERE class_id='00000000-0000-4000-8000-000000000010' AND person_id='00000000-0000-4000-8000-00000000000c'
      AND role='teacher' AND valid_from<=now() AND (valid_to IS NULL OR valid_to>now()));
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from)
VALUES ('fe300000-0000-4000-8000-000000000004','00000000-0000-4000-8000-00000000000e',
  '00000000-0000-4000-8000-00000000000b','{"learning":true}','00000000-0000-4000-8000-00000000000c',
  now()-interval '1 minute');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
VALUES ('fe300000-0000-4000-8000-000000000005','00000000-0000-4000-8000-00000000000e',
  becomuna_auth.staff_role('guardian','organization'),
  becomuna_auth.organization_ref('00000000-0000-4000-8000-000000000001'),now()-interval '1 minute');

SET ROLE becomuna_app;
DO $$
DECLARE
  class_id uuid:='00000000-0000-4000-8000-000000000010';
  ada uuid:='00000000-0000-4000-8000-00000000000b';
  grace uuid:='00000000-0000-4000-8000-00000000000c';
  ruth uuid:='00000000-0000-4000-8000-00000000000e';
  bea uuid:='00000000-0000-4000-8000-000000000014';
  harbor uuid:='00000000-0000-4000-8000-000000000001';
  announcement uuid:='fe300000-0000-4000-8000-000000000101';
  alert uuid:='fe300000-0000-4000-8000-000000000201';
  n integer;
BEGIN
  -- A learner cannot announce.
  PERFORM set_config('becomuna.actor_person_id',ada::text,true);
  BEGIN
    PERFORM becomuna_auth.post_class_announcement('00000000-0000-4000-8000-000000001702','synthetic-command-0',
      class_id,'fe300000-0000-4000-8000-000000000100','Learner post','Not allowed');
    RAISE EXCEPTION 'learner posted an announcement';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;

  -- The teacher announces once; a replay returns it and a changed replay is refused.
  PERFORM set_config('becomuna.actor_person_id',grace::text,true);
  IF becomuna_auth.class_announcement_access(class_id)<>'manage' THEN
    RAISE EXCEPTION 'teacher cannot manage announcements';
  END IF;
  PERFORM becomuna_auth.post_class_announcement('00000000-0000-4000-8000-000000001900','synthetic-grading',
    class_id,announcement,' Field trip ','Bring a packed lunch.');
  PERFORM becomuna_auth.post_class_announcement('00000000-0000-4000-8000-000000001900','synthetic-grading',
    class_id,announcement,'Field trip','Bring a packed lunch.');
  BEGIN
    PERFORM becomuna_auth.post_class_announcement('00000000-0000-4000-8000-000000001900','synthetic-grading',
      class_id,announcement,'Field trip','Changed.');
    RAISE EXCEPTION 'changed replay accepted';
  EXCEPTION WHEN unique_violation THEN NULL;
  END;
  RESET ROLE;
  SELECT count(*) INTO n FROM notifications
    WHERE kind='announcement' AND payload->>'announcementId'=announcement::text;
  IF n<>2
     OR NOT EXISTS (SELECT 1 FROM notifications WHERE person_id=ada AND kind='announcement'
       AND payload->>'announcementId'=announcement::text AND payload->>'family'='false')
     OR NOT EXISTS (SELECT 1 FROM notifications WHERE person_id=ruth AND kind='announcement'
       AND payload->>'announcementId'=announcement::text AND payload->>'family'='true') THEN
    RAISE EXCEPTION 'announcement audience is wrong (% notifications)',n;
  END IF;
  IF becomuna_auth.notification_class('announcement',
       jsonb_build_object('source','class_announcement'))<>'activity'
     OR becomuna_auth.notification_email_purpose('announcement',
       jsonb_build_object('source','class_announcement'))<>'communications'
     OR becomuna_auth.notification_class('safety',
       jsonb_build_object('source','organization_alert'))<>'emergency' THEN
    RAISE EXCEPTION 'announcement or alert notification class is wrong';
  END IF;
  SET LOCAL ROLE becomuna_app;

  -- The audience reads it; an unrelated person has no access.
  PERFORM set_config('becomuna.actor_person_id',ada::text,true);
  IF becomuna_auth.class_announcement_access(class_id)<>'read'
     OR NOT EXISTS (SELECT 1 FROM becomuna_auth.class_announcements_for(class_id,50,NULL)
       WHERE announcement_id=announcement AND NOT can_manage) THEN
    RAISE EXCEPTION 'learner cannot read the announcement';
  END IF;
  PERFORM set_config('becomuna.actor_person_id',bea::text,true);
  IF becomuna_auth.class_announcement_access(class_id) IS NOT NULL
     OR EXISTS (SELECT 1 FROM becomuna_auth.class_announcements_for(class_id,50,NULL)) THEN
    RAISE EXCEPTION 'unrelated person read announcements';
  END IF;

  -- Withdrawal archives the notifications and hides it from the audience.
  PERFORM set_config('becomuna.actor_person_id',grace::text,true);
  PERFORM becomuna_auth.withdraw_class_announcement('00000000-0000-4000-8000-000000001900','synthetic-grading',announcement);
  PERFORM becomuna_auth.withdraw_class_announcement('00000000-0000-4000-8000-000000001900','synthetic-grading',announcement);
  PERFORM set_config('becomuna.actor_person_id',ada::text,true);
  IF EXISTS (SELECT 1 FROM becomuna_auth.class_announcements_for(class_id,50,NULL)
       WHERE announcement_id=announcement) THEN
    RAISE EXCEPTION 'withdrawn announcement still visible to the learner';
  END IF;
  RESET ROLE;
  IF EXISTS (SELECT 1 FROM notifications WHERE kind='announcement'
       AND payload->>'announcementId'=announcement::text AND state<>'archived') THEN
    RAISE EXCEPTION 'withdrawal left notifications active';
  END IF;

  -- Only an organization manager sends an alert.
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',grace::text,true);
  BEGIN
    PERFORM becomuna_auth.send_organization_alert('00000000-0000-4000-8000-000000001900','synthetic-grading',
      harbor,NULL,alert,'Early dismissal','School closes at noon.');
    RAISE EXCEPTION 'non-manager sent an alert';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
  INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
  VALUES ('fe300000-0000-4000-8000-000000000003',grace,
    becomuna_auth.staff_role('organization_administrator','organization'),
    becomuna_auth.organization_ref(harbor),now()-interval '1 minute');
  SET LOCAL ROLE becomuna_app;
  PERFORM set_config('becomuna.actor_person_id',grace::text,true);
  BEGIN
    PERFORM becomuna_auth.send_organization_alert('00000000-0000-4000-8000-000000001900','synthetic-grading',
      harbor,'00000000-0000-4000-8000-000000000005',alert,'Early dismissal','School closes at noon.');
    RAISE EXCEPTION 'alert accepted a site outside the organization';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  PERFORM becomuna_auth.send_organization_alert('00000000-0000-4000-8000-000000001900','synthetic-grading',
    harbor,NULL,alert,'Early dismissal','School closes at noon.');
  PERFORM becomuna_auth.send_organization_alert('00000000-0000-4000-8000-000000001900','synthetic-grading',
    harbor,NULL,alert,'Early dismissal','School closes at noon.');
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.organization_alerts_for(harbor,50) WHERE alert_id=alert)
     OR NOT EXISTS (SELECT 1 FROM becomuna_auth.organization_alert(alert)) THEN
    RAISE EXCEPTION 'manager cannot read the alert';
  END IF;
  PERFORM set_config('becomuna.actor_person_id',bea::text,true);
  IF EXISTS (SELECT 1 FROM becomuna_auth.organization_alert(alert)) THEN
    RAISE EXCEPTION 'unrelated person read the alert';
  END IF;
  BEGIN
    PERFORM 1 FROM becomuna_auth.organization_alerts_for(harbor,50);
    RAISE EXCEPTION 'unrelated person listed alerts';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  RESET ROLE;
  SELECT count(*) INTO n FROM notifications
    WHERE kind='safety' AND payload->>'alertId'=alert::text;
  IF n=0 OR n<>(SELECT recipient_count FROM organization_alerts WHERE id=alert)
     OR NOT EXISTS (SELECT 1 FROM notifications WHERE person_id=grace AND kind='safety'
       AND payload->>'alertId'=alert::text) THEN
    RAISE EXCEPTION 'alert recipients are wrong (%)',n;
  END IF;
END $$;

-- The application role reaches the tables only through the functions.
SET ROLE becomuna_app;
DO $$
BEGIN
  BEGIN
    PERFORM 1 FROM class_announcements;
    RAISE EXCEPTION 'application role read class_announcements';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM 1 FROM organization_alerts;
    RAISE EXCEPTION 'application role read organization_alerts';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $$;
RESET ROLE;

ROLLBACK;
