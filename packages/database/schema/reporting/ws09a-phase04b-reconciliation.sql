-- V1 source reconciliation fixture. Run on dedicated phase04b test DB after
-- prior communications, funding, payment, learning and enrollment scenarios.
-- No provider call: invoke existing database receipt commands with fixture inputs.
DO $verify$
DECLARE
  d uuid:='040b0000-0000-4000-8000-000000000632';
  claim uuid:='040b0000-0000-4000-8000-000000000851';
  attempt uuid;
  selected_delivery uuid;
  receipt_time timestamptz;
  recorded_time timestamptz;
  target_owner uuid:='00000000-0000-4000-8000-000000000001';
  campaign_owner uuid:='040b0000-0000-4000-8000-000000000001';
BEGIN
 IF EXISTS(SELECT 1 FROM becomuna_reporting.current_facts WHERE metric_code='campaign_delivery_confirmed') THEN RAISE EXCEPTION 'non-delivered projection counted'; END IF;
 SELECT c.delivery_id INTO STRICT selected_delivery FROM becomuna_auth.claim_campaign_delivery(claim,'closure_fixture') c;
 IF selected_delivery<>d THEN RAISE EXCEPTION 'unexpected queued delivery'; END IF;
 SELECT b.attempt_id INTO STRICT attempt FROM becomuna_auth.begin_campaign_delivery(d,claim,'closure_fixture') b;
 IF NOT becomuna_auth.record_campaign_delivery_outcome(d,claim,attempt,'closure_fixture','accepted','closure_reference_2',false) THEN RAISE EXCEPTION 'retry acceptance failed'; END IF;
 -- Provider acceptance alone is not delivery.
 IF EXISTS(SELECT 1 FROM becomuna_reporting.current_facts WHERE metric_code='campaign_delivery_confirmed') THEN RAISE EXCEPTION 'acceptance counted as delivery'; END IF;
 receipt_time:=clock_timestamp()-interval '1 second';
 IF NOT becomuna_auth.record_campaign_delivery_receipt(d,'closure_fixture','closure_delivery_2','closure_reference_2',receipt_time,'delivered') THEN RAISE EXCEPTION 'delivery receipt failed'; END IF;
 SELECT e.created_at INTO STRICT recorded_time FROM public.domain_events e
 WHERE e.aggregate_id=d AND e.event_kind='campaign.delivery.receipt_recorded' AND e.payload->>'eventId'='closure_delivery_2';
 IF NOT EXISTS(SELECT 1 FROM becomuna_reporting.current_facts f WHERE f.metric_code='campaign_delivery_confirmed' AND f.source_id=d AND f.owner_id=campaign_owner AND f.business_at=receipt_time AND f.recorded_at=recorded_time) THEN RAISE EXCEPTION 'receipt timestamps not pinned'; END IF;
 IF (SELECT count(*) FROM becomuna_reporting.current_facts WHERE metric_code='campaign_delivery_confirmed')<>1 THEN RAISE EXCEPTION 'delivery population mismatch'; END IF;
 IF (SELECT sum(amount) FROM becomuna_reporting.current_facts WHERE metric_code='funding_award_commitment' AND owner_id=target_owner AND currency='USD') IS DISTINCT FROM 100::numeric THEN RAISE EXCEPTION 'award amount mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_reporting.current_facts WHERE metric_code='funding_reconciled_receipts') THEN RAISE EXCEPTION 'received counted as reconciled'; END IF;
 IF (SELECT sum(amount) FROM becomuna_reporting.current_facts WHERE metric_code='settled_payment_amount' AND currency='USD') IS DISTINCT FROM 40::numeric THEN RAISE EXCEPTION 'payment mismatch'; END IF;
 IF (SELECT sum(amount) FROM becomuna_reporting.current_facts WHERE metric_code='settled_refund_amount' AND currency='USD') IS DISTINCT FROM 10::numeric THEN RAISE EXCEPTION 'refund mismatch'; END IF;
 IF (SELECT count(*) FROM becomuna_reporting.current_facts WHERE metric_code='class_enrollment_records') IS DISTINCT FROM (SELECT count(*) FROM public.class_enrollments WHERE state IN ('active','completed','transferred','withdrawn')) THEN RAISE EXCEPTION 'enrollment population mismatch'; END IF;
 IF (SELECT count(DISTINCT person_id) FROM becomuna_reporting.current_facts WHERE metric_code='unique_enrolled_learners') IS DISTINCT FROM (SELECT count(DISTINCT person_id) FROM public.class_enrollments WHERE state IN ('active','completed','transferred','withdrawn')) THEN RAISE EXCEPTION 'unique learner population mismatch'; END IF;
 IF (SELECT sum(amount) FROM becomuna_reporting.current_facts WHERE metric_code='verified_minutes') IS DISTINCT FROM (SELECT sum(minutes) FROM public.verified_learning_time WHERE is_current AND decision='verified' AND class_enrollment_id IS NOT NULL) THEN RAISE EXCEPTION 'verified minutes mismatch'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_reporting.current_facts WHERE metric_code='academic_credits_awarded') THEN RAISE EXCEPTION 'noncredit completion counted as credit'; END IF;
 IF has_schema_privilege('becomuna_app','becomuna_reporting','USAGE') OR COALESCE(has_table_privilege(to_regrole('becomuna_api_runtime')::oid,'becomuna_reporting.current_facts','SELECT'), false) THEN RAISE EXCEPTION 'raw reporting facts exposed'; END IF;
END $verify$;
