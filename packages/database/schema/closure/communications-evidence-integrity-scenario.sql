-- Disposable synthetic fixture. No external provider calls or real email.
DO $fixture$
DECLARE org uuid:='040b0000-0000-4000-8000-000000000001';
 sender uuid:='040b0000-0000-4000-8000-000000000601';
 campaign uuid:='040b0000-0000-4000-8000-000000000602';
 scope uuid:='040b0000-0000-4000-8000-000000000603';
 p uuid; address text; i integer;
BEGIN
 INSERT INTO sender_identities(id,organization_id,channel,address,verified_at) VALUES(sender,org,'email','sender@closure.invalid',now()-interval '1 hour');
 INSERT INTO campaigns(id,owner_id,sender_id,title,state,scheduled_at) VALUES(campaign,org,sender,'Synthetic closure campaign','scheduled',now()-interval '1 minute');
 INSERT INTO campaign_message_versions(id,campaign_id,revision,author_id,subject,body_text,published_at) VALUES('040b0000-0000-4000-8000-000000000604',campaign,1,'00000000-0000-4000-8000-00000000000b','Synthetic test','No outbound communication.',now());
 INSERT INTO consent_scopes(id,controller_id,purpose,policy_version) VALUES(scope,org,'marketing','closure-v1');
 FOR i IN 1..3 LOOP
  p:=(ARRAY['00000000-0000-4000-8000-00000000000b','00000000-0000-4000-8000-00000000000c','00000000-0000-4000-8000-00000000000d']::uuid[])[i];
  address:='recipient'||i||'@closure.invalid';
  INSERT INTO person_contacts(id,person_id,kind,value,verified_at) VALUES(gen_random_uuid(),p,'email',address,now()-interval '1 hour');
  INSERT INTO communication_preferences(id,person_id,channel,purpose,state) VALUES(gen_random_uuid(),p,'email','marketing','opted_in');
  INSERT INTO consents(id,subject_id,actor_id,purpose,policy_revision,decision,recorded_at,is_current,consent_scope_id) VALUES(gen_random_uuid(),p,p,'marketing','closure-v1','granted',now()-interval '1 hour',true,scope);
  INSERT INTO prospects(id,owner_id,person_id,contact_kind,contact_value,status) VALUES(('040b0000-0000-4000-8000-00000000061'||i)::uuid,org,p,'email',address,'new');
  INSERT INTO campaign_recipients(id,campaign_id,prospect_id,address,normalized_destination) VALUES(('040b0000-0000-4000-8000-00000000062'||i)::uuid,campaign,('040b0000-0000-4000-8000-00000000061'||i)::uuid,address,address);
 END LOOP;
END $fixture$;
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
DO $prepare$
DECLARE i integer;
BEGIN
 FOR i IN 1..3 LOOP
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.prepare_campaign_delivery_intent('040b0000-0000-4000-8000-000000000001','040b0000-0000-4000-8000-000000000602',('040b0000-0000-4000-8000-00000000062'||i)::uuid,('040b0000-0000-4000-8000-00000000063'||i)::uuid) WHERE delivery_state='queued') THEN RAISE EXCEPTION 'eligible fixture not queued'; END IF;
 END LOOP;
 BEGIN PERFORM 1 FROM becomuna_auth.campaign_delivery_evidence; RAISE EXCEPTION 'raw evidence exposed'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $prepare$;
RESET ROLE;
UPDATE communication_preferences SET state='opted_out' WHERE person_id='00000000-0000-4000-8000-00000000000d' AND purpose='marketing' AND channel='email';
-- Worker-role login is unavailable to this disposable database owner.
-- Exercise the existing commands using the owner fixture; verify execute grants separately.
DO $worker$
DECLARE claim uuid; delivery uuid; attempt uuid; event_at timestamptz:=clock_timestamp(); i integer;
BEGIN
 FOR i IN 1..3 LOOP
  claim:=('040b0000-0000-4000-8000-00000000064'||i)::uuid;
  SELECT c.delivery_id INTO STRICT delivery FROM becomuna_auth.claim_campaign_delivery(claim,'closure_fixture') c;
  IF delivery IS DISTINCT FROM ('040b0000-0000-4000-8000-00000000063'||i)::uuid THEN RAISE EXCEPTION 'unexpected fixture claim order'; END IF;
  SELECT b.attempt_id INTO attempt FROM becomuna_auth.begin_campaign_delivery(delivery,claim,'closure_fixture') b;
  IF i=3 THEN
   IF attempt IS NOT NULL THEN RAISE EXCEPTION 'opt-out not rechecked'; END IF;
  ELSIF i=1 THEN
   IF attempt IS NULL THEN RAISE EXCEPTION 'missing attempt'; END IF;
   IF NOT becomuna_auth.record_campaign_delivery_outcome(delivery,claim,attempt,'closure_fixture','accepted','closure_reference_1',false) THEN RAISE EXCEPTION 'outcome not accepted'; END IF;
   IF NOT becomuna_auth.record_campaign_delivery_receipt(delivery,'closure_fixture','closure_delivery_1','closure_reference_1',event_at,'delivered') THEN RAISE EXCEPTION 'receipt not accepted'; END IF;
   IF NOT becomuna_auth.record_campaign_delivery_receipt(delivery,'closure_fixture','closure_delivery_1','closure_reference_1',event_at,'delivered') THEN RAISE EXCEPTION 'receipt replay failed'; END IF;
   IF becomuna_auth.record_campaign_delivery_receipt(delivery,'closure_fixture','closure_delivery_1','closure_reference_1',event_at,'sent') THEN RAISE EXCEPTION 'changed receipt accepted'; END IF;
   IF NOT becomuna_auth.record_campaign_delivery_receipt(delivery,'closure_fixture','closure_late_sent','closure_reference_1',event_at-interval '1 second','sent') THEN RAISE EXCEPTION 'late receipt not recorded'; END IF;
  ELSE
   IF attempt IS NULL THEN RAISE EXCEPTION 'second attempt missing'; END IF;
   IF becomuna_auth.record_campaign_delivery_outcome(delivery,claim,attempt,'closure_fixture','accepted','closure_reference_1',false) THEN RAISE EXCEPTION 'duplicate provider reference accepted'; END IF;
   IF becomuna_auth.record_campaign_delivery_receipt(delivery,'closure_fixture','closure_foreign_receipt','closure_reference_1',event_at,'delivered') THEN RAISE EXCEPTION 'foreign receipt accepted'; END IF;
   IF NOT becomuna_auth.record_campaign_delivery_outcome(delivery,claim,attempt,'closure_fixture','rejected',NULL,true) THEN RAISE EXCEPTION 'retryable rejection not recorded'; END IF;
  END IF;
 END LOOP;
 -- Retry cooldown excludes the rejected delivery from immediate reclaim.
 IF EXISTS(SELECT 1 FROM becomuna_auth.claim_campaign_delivery('040b0000-0000-4000-8000-000000000649','closure_fixture')) THEN RAISE EXCEPTION 'retry cooldown bypassed'; END IF;
END $worker$;
RESET ROLE;
DO $verify$
DECLARE d1 uuid:='040b0000-0000-4000-8000-000000000631'; d2 uuid:='040b0000-0000-4000-8000-000000000632'; d3 uuid:='040b0000-0000-4000-8000-000000000633';
BEGIN
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.campaign_delivery_evidence WHERE delivery_id=d1 AND current_state='delivered' AND confirmed_current_delivery AND attempt_count=1 AND first_delivered_occurred_at IS NOT NULL AND first_delivered_recorded_at IS NOT NULL) THEN RAISE EXCEPTION 'verified delivery projection missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.campaign_delivery_evidence WHERE delivery_id=d2 AND current_state='queued' AND attempt_count=1 AND NOT has_delivery_receipt) THEN RAISE EXCEPTION 'retry evidence incorrect'; END IF;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.campaign_delivery_evidence WHERE delivery_id=d3 AND current_state='suppressed' AND prepared_at IS NOT NULL AND attempt_count=0 AND first_attempt_at IS NULL AND NOT has_delivery_receipt) THEN RAISE EXCEPTION 'preparation falsely counted as attempt'; END IF;
 IF (SELECT count(*) FROM domain_events WHERE aggregate_id=d1 AND event_kind='campaign.delivery.receipt_recorded')<>2 THEN RAISE EXCEPTION 'receipt replay duplicated'; END IF;
 BEGIN UPDATE domain_events SET payload='{}' WHERE aggregate_id=d1 AND event_kind='campaign.delivery.receipt_recorded'; RAISE EXCEPTION 'receipt evidence mutable'; EXCEPTION WHEN check_violation THEN IF SQLERRM<>'campaign evidence is append only' THEN RAISE; END IF; END;
 UPDATE domain_events SET published_at=now() WHERE aggregate_id=d1 AND event_kind='campaign.delivery.receipt_recorded';
 IF has_table_privilege('becomuna_api_runtime','becomuna_auth.campaign_delivery_evidence','SELECT') OR has_table_privilege('becomuna_communications_worker','becomuna_auth.campaign_delivery_evidence','SELECT') THEN RAISE EXCEPTION 'raw evidence grant exposed'; END IF;
END $verify$;
