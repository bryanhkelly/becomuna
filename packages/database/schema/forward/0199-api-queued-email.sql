-- 0199-api-queued-email (WS-COMMUNICATIONS, product-owner directed,
-- December 27: "Send from the API").
--
-- The API sends queued email itself, so no separately scheduled worker is
-- needed. Its login takes the role becomuna_api_email for a sending
-- transaction, the way it takes becomuna_app for a request. The role holds
-- only what a sending pass calls: no table access and no provider receipts.
--
-- 0030 forbids the API login the communications worker role, and that rule
-- stands. This is a separate role, not inherited by the login, and
-- becomuna_app cannot take it, so request handling gains nothing.

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'becomuna_api_email') THEN
    CREATE ROLE becomuna_api_email NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT NOCREATEDB NOCREATEROLE NOREPLICATION;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'becomuna_api_email'
      AND (rolcanlogin OR rolsuper OR rolbypassrls OR rolcreatedb OR rolcreaterole OR rolreplication OR rolinherit))
    OR pg_has_role('becomuna_app', 'becomuna_api_email', 'MEMBER')
    OR pg_has_role('becomuna_api_email', 'becomuna_app', 'MEMBER')
    OR pg_has_role('becomuna_api_email', 'becomuna_communications_worker', 'MEMBER') THEN
    RAISE EXCEPTION 'unsafe API email role';
  END IF;
  -- An installation that creates the login later grants this with
  -- becomuna_app; without it queued email waits.
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'becomuna_api_runtime')
    AND NOT EXISTS (
      SELECT 1 FROM pg_auth_members m
      JOIN pg_roles held ON held.oid = m.roleid AND held.rolname = 'becomuna_api_email'
      JOIN pg_roles login ON login.oid = m.member AND login.rolname = 'becomuna_api_runtime'
      WHERE m.set_option) THEN
    GRANT becomuna_api_email TO becomuna_api_runtime WITH INHERIT FALSE, SET TRUE;
  END IF;
END $$;

GRANT USAGE ON SCHEMA becomuna_auth TO becomuna_api_email;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_calendar_reminders(integer),
  becomuna_auth.issue_assignment_due_reminders(integer),
  becomuna_auth.issue_site_compliance_reminders(integer),
  becomuna_auth.claim_campaign_delivery(uuid, text),
  becomuna_auth.begin_campaign_delivery(uuid, uuid, text),
  becomuna_auth.record_campaign_delivery_outcome(uuid, uuid, uuid, text, text, text, boolean),
  becomuna_auth.campaign_unsubscribe_token(uuid, uuid),
  becomuna_auth.claim_notification_delivery(uuid, text),
  becomuna_auth.begin_notification_delivery(uuid, uuid, text),
  becomuna_auth.record_notification_delivery_outcome(uuid, uuid, uuid, text, text, text, boolean),
  becomuna_auth.notification_unsubscribe_token(text, uuid, uuid),
  becomuna_auth.assemble_notification_digests(integer),
  becomuna_auth.claim_notification_digest(uuid, text),
  becomuna_auth.begin_notification_digest(uuid, uuid, text),
  becomuna_auth.record_notification_digest_outcome(uuid, uuid, uuid, text, text, text, boolean),
  becomuna_auth.claim_calendar_guest_delivery(uuid, text),
  becomuna_auth.begin_calendar_guest_delivery(uuid, uuid, text),
  becomuna_auth.record_calendar_guest_delivery_outcome(uuid, uuid, uuid, text, text, text, boolean),
  becomuna_auth.claim_notification_push(uuid),
  becomuna_auth.notification_push_message(uuid, uuid),
  becomuna_auth.record_notification_push_outcome(uuid, uuid, jsonb)
TO becomuna_api_email;

-- Nothing has sent notification email before this migration. What is waiting
-- is out of date, such as a sign-in alert from days ago, and would mislead if
-- it arrived now. The notifications themselves stay in the product.
UPDATE public.notification_deliveries SET state = 'suppressed'
WHERE channel = 'email' AND state = 'queued';
