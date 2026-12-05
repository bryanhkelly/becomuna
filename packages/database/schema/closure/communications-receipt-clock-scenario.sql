-- Follow initial communications evidence scenario; no network calls.
DO $verify$
DECLARE d uuid:='040b0000-0000-4000-8000-000000000631'; at_time timestamptz:=clock_timestamp(); before_insert timestamptz;
BEGIN
 before_insert:=clock_timestamp();
 IF NOT becomuna_auth.record_campaign_delivery_receipt(d,'closure_fixture','closure_complaint_1','closure_reference_1',at_time,'complained') THEN RAISE EXCEPTION 'complaint not recorded'; END IF;
 IF NOT EXISTS(SELECT 1 FROM domain_events WHERE aggregate_id=d AND event_kind='campaign.delivery.receipt_recorded' AND payload->>'eventId'='closure_complaint_1' AND occurred_at=at_time AND created_at>=before_insert) THEN RAISE EXCEPTION 'actual receipt recording time missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM becomuna_auth.campaign_delivery_evidence WHERE delivery_id=d AND current_state='complained' AND NOT confirmed_current_delivery AND has_delivery_receipt) THEN RAISE EXCEPTION 'complaint failed to override current projection or lost history'; END IF;
 IF NOT EXISTS(SELECT 1 FROM contact_suppressions WHERE organization_id='040b0000-0000-4000-8000-000000000001' AND channel='email' AND address='recipient1@closure.invalid' AND reason='provider_complained') THEN RAISE EXCEPTION 'complaint suppression missing'; END IF;
 IF NOT becomuna_auth.record_campaign_delivery_receipt(d,'closure_fixture','closure_complaint_1','closure_reference_1',at_time,'complained') THEN RAISE EXCEPTION 'complaint replay failed'; END IF;
 IF (SELECT count(*) FROM contact_suppressions WHERE organization_id='040b0000-0000-4000-8000-000000000001' AND channel='email' AND address='recipient1@closure.invalid')<>1 THEN RAISE EXCEPTION 'duplicate suppression'; END IF;
END $verify$;
