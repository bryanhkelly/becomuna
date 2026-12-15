-- Disposable owner-only regression for installed curriculum mandate/payment predicates.
-- Unpinned legacy order fixtures deliberately isolate structural predicate behavior;
-- no curriculum entitlement is issued and no helper grants are added.
-- Run on the registered 0071 catalogs (or an isolated preallocation rehearsal).
-- Not a substitute for the restricted-role/API lifecycle; all fixture rows roll back.
BEGIN;
DO $scenario$
DECLARE
  supplier uuid:=gen_random_uuid(); distributor uuid:=gen_random_uuid();
  buyer uuid:=gen_random_uuid(); outsider uuid:=gen_random_uuid();
  prog uuid:=gen_random_uuid(); pv uuid:=gen_random_uuid(); offer uuid:=gen_random_uuid();
  ov uuid:=gen_random_uuid(); course uuid:=gen_random_uuid(); cv uuid:=gen_random_uuid();
  another_cv uuid:=gen_random_uuid(); agreement uuid:=gen_random_uuid();
  paid_price uuid:=gen_random_uuid(); free_price uuid:=gen_random_uuid();
  paid_order uuid:=gen_random_uuid(); paid_line uuid:=gen_random_uuid();
  free_order uuid:=gen_random_uuid(); free_line uuid:=gen_random_uuid();
  obligation uuid:=gen_random_uuid(); invoice uuid:=gen_random_uuid();
  invoice_line uuid:=gen_random_uuid(); payment uuid:=gen_random_uuid();
  staff uuid:=gen_random_uuid();
BEGIN
  INSERT INTO organizations(id,name,status) VALUES
    (supplier,'Synthetic curriculum supplier','active'),
    (distributor,'Synthetic distributor','active'),
    (buyer,'Synthetic retail buyer','active'),
    (outsider,'Synthetic unrelated organization','active');
  INSERT INTO currencies(id,code,minor_units) VALUES(gen_random_uuid(),'USD',2)
    ON CONFLICT(code) DO NOTHING;
  INSERT INTO persons(id,given_name,family_name,status)
    VALUES(staff,'Synthetic','Finance','active');
  INSERT INTO programs(id,publisher_id,title,status) VALUES(prog,supplier,'Curriculum catalog product','active');
  INSERT INTO program_versions(id,program_id,revision,description,configuration,state,published_at)
    VALUES(pv,prog,1,'Fixture','{}','published',now());
  INSERT INTO offerings(id,program_id,title,status) VALUES(offer,prog,'Course license','available');
  INSERT INTO offering_versions(id,offering_id,program_version_id,revision,configuration,state,published_at)
    VALUES(ov,offer,pv,1,'{}','published',now());
  INSERT INTO courses(id,publisher_id,title) VALUES(course,supplier,'Synthetic course');
  INSERT INTO course_versions(id,course_id,revision,title,state,published_at) VALUES
    (cv,course,1,'Version one','published',now()),
    (another_cv,course,2,'Version two','published',now());
  INSERT INTO offering_courses(id,offering_version_id,course_version_id,required,position)
    VALUES(gen_random_uuid(),ov,cv,true,1);
  IF EXISTS(SELECT 1 FROM becomuna_auth.curriculum_distribution_mandate(agreement,ov,cv,distributor))
    THEN RAISE EXCEPTION 'Missing agreement accepted'; END IF;
  INSERT INTO distribution_agreements(id,offering_version_id,distributor_id,valid_from,valid_to,terms,state)
    VALUES(agreement,ov,distributor,now()-interval '1 day',now()+interval '30 days','{}','active');
  IF NOT EXISTS(SELECT 1 FROM becomuna_auth.curriculum_distribution_mandate(agreement,ov,cv,distributor) m
    WHERE m.supplier_id=supplier AND m.distributor_id=distributor)
    THEN RAISE EXCEPTION 'Exact structural mandate not resolved'; END IF;
  IF EXISTS(SELECT 1 FROM becomuna_auth.curriculum_distribution_mandate(agreement,ov,another_cv,distributor))
    OR EXISTS(SELECT 1 FROM becomuna_auth.curriculum_distribution_mandate(agreement,ov,cv,outsider))
    THEN RAISE EXCEPTION 'Wrong version or distributor accepted'; END IF;
  UPDATE distribution_agreements SET state='terminated' WHERE id=agreement;
  IF EXISTS(SELECT 1 FROM becomuna_auth.curriculum_distribution_mandate(agreement,ov,cv,distributor))
    THEN RAISE EXCEPTION 'Terminated mandate accepted'; END IF;
  UPDATE distribution_agreements SET state='active',valid_to=now()-interval '1 second' WHERE id=agreement;
  IF EXISTS(SELECT 1 FROM becomuna_auth.curriculum_distribution_mandate(agreement,ov,cv,distributor))
    THEN RAISE EXCEPTION 'Expired mandate accepted'; END IF;

  INSERT INTO prices(id,offering_version_id,amount,currency,valid_from) VALUES
    (paid_price,ov,100,'USD',now()),(free_price,ov,0,'USD',now());
  INSERT INTO purchase_orders(id,buyer_organization_id,seller_organization_id,currency,request_key,state) VALUES
    (paid_order,buyer,distributor,'USD',gen_random_uuid(),'accepted'),
    (free_order,buyer,distributor,'USD',gen_random_uuid(),'submitted');
  INSERT INTO purchase_order_lines(id,order_id,offering_version_id,price_id,quantity,unit_amount,currency,
    beneficiary_organization_id,state) VALUES
    (paid_line,paid_order,ov,paid_price,1,100,'USD',buyer,'open'),
    (free_line,free_order,ov,free_price,1,0,'USD',buyer,'open');
  IF becomuna_auth.curriculum_purchase_payment_ready(paid_order,paid_line)
    THEN RAISE EXCEPTION 'Unpaid order accepted'; END IF;
  IF NOT becomuna_auth.curriculum_purchase_payment_ready(free_order,free_line)
    THEN RAISE EXCEPTION 'Free order rejected'; END IF;
  IF becomuna_auth.curriculum_purchase_payment_ready(paid_order,free_line)
    THEN RAISE EXCEPTION 'Unrelated line accepted'; END IF;
  UPDATE purchase_order_lines SET beneficiary_organization_id=outsider WHERE id=free_line;
  IF becomuna_auth.curriculum_purchase_payment_ready(free_order,free_line)
    THEN RAISE EXCEPTION 'Wrong beneficiary accepted'; END IF;

  INSERT INTO financial_obligations(id,issuer_id,payer_organization_id,payer_key,reference,description,amount,currency,state)
    VALUES(obligation,distributor,buyer,'org:'||buyer::text,'purchase-line:'||paid_line::text,'Fixture',100,'USD','open');
  INSERT INTO invoices(id,issuer_id,payer_id,payer_key,currency,state,issued_at)
    VALUES(invoice,distributor,buyer,'org:'||buyer::text,'USD','issued',now());
  INSERT INTO invoice_lines(id,invoice_id,issuer_id,payer_key,invoice_state,price_id,description,amount,obligation_id,currency)
    VALUES(invoice_line,invoice,distributor,'org:'||buyer::text,'issued',paid_price,'Fixture',100,obligation,'USD');
  INSERT INTO payments(id,invoice_id,provider,external_id,amount,currency,state,settled_at,provider_account,request_key)
    VALUES(payment,invoice,'synthetic',payment::text,100,'USD','settled',now(),'fixture',gen_random_uuid());
  IF becomuna_auth.curriculum_purchase_payment_ready(paid_order,paid_line)
    THEN RAISE EXCEPTION 'Unallocated payment accepted'; END IF;
  INSERT INTO payment_line_allocations(id,payment_id,invoice_id,invoice_line_id,currency,amount,allocated_at,allocated_by,request_key)
    VALUES(gen_random_uuid(),payment,invoice,invoice_line,'USD',100,now(),staff,gen_random_uuid());
  IF becomuna_auth.curriculum_purchase_payment_ready(paid_order,paid_line)
    THEN RAISE EXCEPTION 'Unverified payment accepted'; END IF;
  INSERT INTO payment_provider_events(id,provider,provider_account,external_event_id,payment_id,verified_at,event_kind,payload_digest,state)
    VALUES(gen_random_uuid(),'synthetic','fixture',payment::text,payment,now(),'payment.settled',repeat('a',64),'applied');
  IF NOT becomuna_auth.curriculum_purchase_payment_ready(paid_order,paid_line)
    THEN RAISE EXCEPTION 'Exact verified allocation rejected'; END IF;
  INSERT INTO refunds(id,payment_id,external_id,amount,state,occurred_at)
    VALUES(gen_random_uuid(),payment,'fixture-refund',10,'pending',now());
  IF becomuna_auth.curriculum_purchase_payment_ready(paid_order,paid_line)
    THEN RAISE EXCEPTION 'Payment subject to pending refund accepted'; END IF;
END
$scenario$;
ROLLBACK;
