-- Requires migration 0292-announcements-templates-follow-up and the core.sql
-- fixtures. An announcement and an urgent alert to one site reach the people
-- of the classes that meet there and nobody at another site. A waiting
-- announcement goes out once, from the sending role only. The three follow-up
-- reminders are issued once each. Everything here rolls back; the HTTP suite
-- covers the commands, reports and templates.
\set ON_ERROR_STOP on
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('fd870000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.core(n text) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('00000000-0000-4000-8000-' || lpad(n, 12, '0'))::uuid $$;

-- A second site of the same operation, with a leader and staff of its own.
-- The class meets in a room of the first site.
INSERT INTO sites(id,name,kind,timezone,status,owner_id)
  SELECT pg_temp.k(1),'Annex','physical',s.timezone,'active',s.owner_id FROM sites s WHERE s.id=pg_temp.core('3');
INSERT INTO operation_sites(id,operation_id,site_id,valid_from)
  VALUES (pg_temp.k(2),pg_temp.core('4'),pg_temp.k(1),now()-interval '1 day');
INSERT INTO entity_refs(id,site_id,kind) SELECT pg_temp.k(3),pg_temp.k(1),'site'
  WHERE NOT EXISTS (SELECT 1 FROM entity_refs WHERE site_id=pg_temp.k(1) AND kind='site');
INSERT INTO spaces(id,site_id,name,kind,status) VALUES (pg_temp.k(4),pg_temp.core('3'),'Room 1','classroom','active');
INSERT INTO calendars(id,operation_id,name,timezone) VALUES (pg_temp.k(5),pg_temp.core('4'),'Follow-up check','UTC');
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
  VALUES (pg_temp.k(6),pg_temp.k(5),'Class','instruction',now()+interval '4 days',now()+interval '97 hours','scheduled');
UPDATE class_sessions SET state='cancelled' WHERE class_id=pg_temp.core('10');
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state)
  SELECT pg_temp.k(7),c.id,c.delivery_mode,pg_temp.k(6),'scheduled' FROM classes c WHERE c.id=pg_temp.core('10');
INSERT INTO resource_reservations(id,event_id,space_id,starts_at,ends_at,state)
  VALUES (pg_temp.k(8),pg_temp.k(6),pg_temp.k(4),now()+interval '4 days',now()+interval '97 hours','confirmed');
INSERT INTO persons(id,given_name,family_name,status) VALUES
  (pg_temp.k(10),'Annex','Leader','active'),(pg_temp.k(11),'Annex','Teacher','active'),(pg_temp.k(12),'New','Applicant','active');
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from) VALUES
  (pg_temp.k(13),pg_temp.k(10),becomuna_auth.staff_role('site_leader','site'),
    (SELECT id FROM entity_refs WHERE site_id=pg_temp.k(1) AND kind='site'),now()-interval '1 hour'),
  (pg_temp.k(14),pg_temp.k(11),becomuna_auth.staff_role('teacher','site'),
    (SELECT id FROM entity_refs WHERE site_id=pg_temp.k(1) AND kind='site'),now()-interval '1 hour');

DO $audience$
DECLARE harbor uuid:=pg_temp.core('1'); hall uuid:=pg_temp.core('3'); ada uuid:=pg_temp.core('b'); told uuid[];
BEGIN
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.organization_announcement_audience(harbor,hall,NULL,'learners')
      WHERE person_id=ada AND part='learner') THEN
    RAISE EXCEPTION 'the learner of a class at the site is not told';
  END IF;
  IF EXISTS (SELECT 1 FROM becomuna_auth.organization_announcement_audience(harbor,hall,NULL,'staff')
      WHERE person_id IN (ada,pg_temp.k(10),pg_temp.k(11))) THEN
    RAISE EXCEPTION 'staff of a site includes a learner or another site';
  END IF;
  SELECT array_agg(person_id ORDER BY person_id) INTO told
    FROM becomuna_auth.organization_announcement_audience(harbor,pg_temp.k(1),NULL,'everyone');
  IF told IS DISTINCT FROM ARRAY[pg_temp.k(10),pg_temp.k(11)] THEN
    RAISE EXCEPTION 'the other site reaches the wrong people: %',told;
  END IF;
  -- An urgent alert follows the same rule.
  IF NOT EXISTS (SELECT 1 FROM becomuna_auth.organization_alert_audience(harbor,hall) WHERE person_id=ada)
     OR EXISTS (SELECT 1 FROM becomuna_auth.organization_alert_audience(harbor,pg_temp.k(1)) WHERE person_id=ada) THEN
    RAISE EXCEPTION 'a site alert does not follow where the class meets';
  END IF;
  -- The leader of one site announces there and nowhere else.
  PERFORM set_config('becomuna.actor_person_id',pg_temp.k(10)::text,true);
  IF NOT becomuna_auth.can_announce_to_organization(harbor,pg_temp.k(1),NULL)
     OR becomuna_auth.can_announce_to_organization(harbor,hall,NULL)
     OR becomuna_auth.can_announce_to_organization(harbor,NULL,NULL)
     OR becomuna_auth.can_announce_to_organization(harbor,NULL,pg_temp.core('9')) THEN
    RAISE EXCEPTION 'a site leader announces to the wrong places';
  END IF;
END $audience$;

INSERT INTO organization_announcements(id,organization_id,site_id,audience,author_person_id,title,body,scheduled_for)
  VALUES (pg_temp.k(20),pg_temp.core('1'),pg_temp.core('3'),'learners',pg_temp.k(10),'Doors','Use the side door.',now()-interval '1 minute'),
    (pg_temp.k(21),pg_temp.core('1'),pg_temp.core('3'),'learners',pg_temp.k(10),'Later','Not yet.',now()+interval '1 day');
SET LOCAL ROLE becomuna_app;
DO $refused$
BEGIN
  BEGIN
    PERFORM becomuna_auth.publish_due_announcements(10);
    RAISE EXCEPTION 'application role sent waiting announcements';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM becomuna_auth.issue_follow_up_reminders(10);
    RAISE EXCEPTION 'application role issued reminders';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM 1 FROM organization_announcements;
    RAISE EXCEPTION 'application role read organization_announcements';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
  BEGIN
    PERFORM 1 FROM message_templates;
    RAISE EXCEPTION 'application role read message_templates';
  EXCEPTION WHEN insufficient_privilege THEN NULL;
  END;
END $refused$;
RESET ROLE;

-- A registrar asked an applicant for information four days ago, and the
-- program still runs.
UPDATE deployments SET ends_at=now()+interval '60 days' WHERE id=pg_temp.core('9');
INSERT INTO applications(id,person_id,deployment_id,state,submitted_at)
  VALUES (pg_temp.k(30),pg_temp.k(12),pg_temp.core('9'),'draft',now()-interval '5 days');
INSERT INTO admission_application_review_items(id,application_id,item_kind,audience,body,state,created_by,created_at)
  VALUES (pg_temp.k(31),pg_temp.k(30),'information_request','applicant','Which level?','open',pg_temp.k(10),now()-interval '4 days');

SET LOCAL ROLE becomuna_api_email;
SELECT becomuna_auth.publish_due_announcements(10) AS first \gset sent_
SELECT becomuna_auth.publish_due_announcements(10) AS again \gset sent_
SELECT becomuna_auth.issue_follow_up_reminders(1000) AS first \gset due_
SELECT becomuna_auth.issue_follow_up_reminders(1000) AS again \gset due_
RESET ROLE;
SELECT :sent_first=1 AND :sent_again=0 AND :due_first>=2 AND :due_again=0 AS once \gset
\if :once
\else
  \echo announcements or reminders were not sent exactly once
  SELECT 1/0;
\endif
DO $sent$
BEGIN
  IF (SELECT published_at IS NULL FROM organization_announcements WHERE id=pg_temp.k(20))
     OR (SELECT published_at IS NOT NULL FROM organization_announcements WHERE id=pg_temp.k(21))
     OR NOT EXISTS (SELECT 1 FROM notifications WHERE person_id=pg_temp.core('b') AND kind='announcement'
       AND payload->>'announcementId'=pg_temp.k(20)::text)
     OR EXISTS (SELECT 1 FROM notifications WHERE payload->>'announcementId'=pg_temp.k(21)::text) THEN
    RAISE EXCEPTION 'waiting announcements were not sent at their time';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM notifications WHERE person_id=pg_temp.core('b') AND kind='reminder'
       AND payload->>'source'='class_starting' AND payload->>'classId'=pg_temp.core('10')::text)
     OR NOT EXISTS (SELECT 1 FROM notifications WHERE person_id=pg_temp.k(12) AND kind='reminder'
       AND payload->>'source'='application_waiting') THEN
    RAISE EXCEPTION 'a follow-up reminder is missing';
  END IF;
END $sent$;
ROLLBACK;
\echo announcements and follow-up scenarios passed
