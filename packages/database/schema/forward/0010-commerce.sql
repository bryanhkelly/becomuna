-- WS-08 commerce commands. No settlement, enrollment, charge, refund or payout
-- is fabricated here; callers act only on persisted qualifying records.
DO $$
DECLARE finance_role uuid;
BEGIN
  PERFORM becomuna_auth.ensure_permission('write_finance');
  SELECT id INTO finance_role FROM roles WHERE code = 'finance';
  IF finance_role IS NOT NULL THEN
    PERFORM becomuna_auth.ensure_role_permission(finance_role, 'write_finance');
  END IF;
END
$$;

ALTER TABLE purchase_order_lines
  ADD COLUMN IF NOT EXISTS beneficiary_person_id uuid,
  ADD COLUMN IF NOT EXISTS beneficiary_organization_id uuid;
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'purchase_order_lines'::regclass
      AND conname = 'purchase_order_lines_beneficiary_person_id_fkey'
  ) THEN
    ALTER TABLE purchase_order_lines
      ADD CONSTRAINT purchase_order_lines_beneficiary_person_id_fkey
      FOREIGN KEY (beneficiary_person_id) REFERENCES persons(id);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'purchase_order_lines'::regclass
      AND conname = 'purchase_order_lines_beneficiary_organization_id_fkey'
  ) THEN
    ALTER TABLE purchase_order_lines
      ADD CONSTRAINT purchase_order_lines_beneficiary_organization_id_fkey
      FOREIGN KEY (beneficiary_organization_id) REFERENCES organizations(id);
  END IF;
END
$$;

CREATE FUNCTION becomuna_auth.require_finance_actor(
  p_session uuid, p_digest text, p_issuer uuid
) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE actor_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT (
    becomuna_auth.actor_has_organization_permission(p_issuer, 'write_finance')
    OR EXISTS (
      SELECT 1
      FROM operations operation
      WHERE operation.operator_id = p_issuer
        AND becomuna_auth.has_role_permission(
          operation.id, NULL, NULL, 'write_finance'
        )
    )
  ) THEN
    RAISE EXCEPTION 'finance command not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  RETURN actor_id;
END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.require_finance_actor(uuid,text,uuid) FROM PUBLIC;

-- The existing open deployment projection is the catalog visibility boundary.
CREATE FUNCTION becomuna_auth.submit_personal_purchase(
  p_session uuid, p_digest text, p_deployment uuid, p_price uuid,
  p_order uuid, p_line uuid, p_request uuid
) RETURNS TABLE(order_id uuid, line_id uuid, offering_version_id uuid,
                price_id uuid, currency text, unit_amount numeric, quantity integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_actor uuid;
  v_price prices%ROWTYPE;
  v_order purchase_orders%ROWTYPE;
  v_line purchase_order_lines%ROWTYPE;
  v_seller uuid;
  v_version uuid;
BEGIN
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  -- Lock by request to serialize exact replay before looking at current catalog state.
  PERFORM pg_advisory_xact_lock(hashtextextended('ws08-purchase:' || p_request::text,0));
  SELECT * INTO v_order FROM purchase_orders WHERE request_key=p_request;
  IF FOUND THEN
    IF v_order.buyer_person_id IS DISTINCT FROM v_actor THEN
      RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
    SELECT * INTO v_line FROM purchase_order_lines WHERE id=p_line AND order_id=v_order.id;
    IF v_order.id IS DISTINCT FROM p_order OR v_line.id IS NULL
       OR v_line.price_id IS DISTINCT FROM p_price OR v_line.quantity<>1
       OR NOT EXISTS (SELECT 1 FROM deployments d WHERE d.id=p_deployment
                      AND d.offering_version_id=v_line.offering_version_id) THEN
      RAISE EXCEPTION 'purchase payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT v_order.id,v_line.id,v_line.offering_version_id,
      v_line.price_id,v_line.currency,v_line.unit_amount,v_line.quantity,v_order.state;
    RETURN;
  END IF;
  IF NOT becomuna_auth.can_see_deployment(p_deployment) THEN
    RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT pr.publisher_id, ov.id INTO v_seller,v_version
  FROM deployments d
  JOIN offering_versions ov ON ov.id=d.offering_version_id
  JOIN offerings o ON o.id=ov.offering_id
  JOIN programs pr ON pr.id=o.program_id
  WHERE d.id=p_deployment AND d.state='active' AND ov.state='published'
    AND o.status='available' AND pr.status='active'
  FOR SHARE OF d,ov,o,pr;
  IF v_seller IS NULL THEN
    RAISE EXCEPTION 'offering unavailable' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO v_price FROM prices WHERE id=p_price AND offering_version_id=v_version
    AND valid_from<=now() AND (valid_to IS NULL OR valid_to>now()) FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'price unavailable' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO purchase_orders(id,buyer_person_id,seller_organization_id,currency,request_key,state)
  VALUES(p_order,v_actor,v_seller,v_price.currency,p_request,'submitted');
  INSERT INTO purchase_order_lines(
    id,order_id,offering_version_id,price_id,quantity,unit_amount,currency,
    beneficiary_person_id,state
  )
  VALUES(
    p_line,p_order,v_version,v_price.id,1,v_price.amount,v_price.currency,
    v_actor,'open'
  );
  RETURN QUERY SELECT p_order,p_line,v_version,v_price.id,v_price.currency,v_price.amount,1,'submitted'::text;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.submit_personal_purchase(uuid,text,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_personal_purchase(uuid,text,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.submit_guardian_purchase(
  p_session uuid, p_digest text, p_deployment uuid, p_price uuid,
  p_beneficiary uuid, p_order uuid, p_line uuid, p_request uuid
) RETURNS TABLE(order_id uuid, line_id uuid, offering_version_id uuid,
  price_id uuid, currency text, unit_amount numeric, quantity integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  price_row prices%ROWTYPE;
  order_row purchase_orders%ROWTYPE;
  line_row purchase_order_lines%ROWTYPE;
  seller_id uuid;
  version_id uuid;
BEGIN
  actor_id := becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM pg_advisory_xact_lock(hashtextextended('ws08-guardian-purchase:' || p_request::text,0));
  SELECT * INTO order_row FROM purchase_orders WHERE request_key=p_request;
  IF FOUND THEN
    IF order_row.buyer_person_id IS DISTINCT FROM actor_id THEN
      RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
    SELECT * INTO line_row FROM purchase_order_lines
      WHERE id=p_line AND order_id=order_row.id;
    IF order_row.id IS DISTINCT FROM p_order OR line_row.id IS NULL
       OR line_row.price_id IS DISTINCT FROM p_price OR line_row.quantity<>1
       OR line_row.beneficiary_person_id IS DISTINCT FROM p_beneficiary THEN
      RAISE EXCEPTION 'purchase payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT order_row.id,line_row.id,line_row.offering_version_id,
      line_row.price_id,line_row.currency,line_row.unit_amount,line_row.quantity,order_row.state;
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM guardian_authorities authority
    WHERE authority.guardian_id=actor_id
      AND authority.dependent_id=p_beneficiary
      AND authority.revoked_at IS NULL
      AND authority.valid_from<=now()
      AND (authority.valid_to IS NULL OR authority.valid_to>now())
      AND authority.scope @> '{"purchase":true}'::jsonb
  ) THEN
    RAISE EXCEPTION 'guardian purchase not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF NOT becomuna_auth.can_see_deployment(p_deployment)
     AND NOT EXISTS (
       SELECT 1 FROM enrollments enrollment
       WHERE enrollment.deployment_id=p_deployment
         AND enrollment.person_id=p_beneficiary
         AND enrollment.state IN ('pending','active','completed')
     ) THEN
    RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT program.publisher_id,version.id INTO seller_id,version_id
  FROM deployments deployment
  JOIN offering_versions version ON version.id=deployment.offering_version_id
  JOIN offerings offering ON offering.id=version.offering_id
  JOIN programs program ON program.id=offering.program_id
  WHERE deployment.id=p_deployment AND deployment.state='active'
    AND version.state='published' AND offering.status='available'
    AND program.status='active'
  FOR SHARE OF deployment,version,offering,program;
  SELECT * INTO price_row FROM prices
  WHERE id=p_price AND offering_version_id=version_id
    AND valid_from<=now() AND (valid_to IS NULL OR valid_to>now()) FOR SHARE;
  IF seller_id IS NULL OR price_row.id IS NULL THEN
    RAISE EXCEPTION 'offering unavailable' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO purchase_orders(
    id,buyer_person_id,seller_organization_id,currency,request_key,state
  ) VALUES(p_order,actor_id,seller_id,price_row.currency,p_request,'submitted');
  INSERT INTO purchase_order_lines(
    id,order_id,offering_version_id,price_id,quantity,unit_amount,currency,
    beneficiary_person_id,state
  ) VALUES(
    p_line,p_order,version_id,price_row.id,1,price_row.amount,
    price_row.currency,p_beneficiary,'open'
  );
  RETURN QUERY SELECT p_order,p_line,version_id,price_row.id,price_row.currency,
    price_row.amount,1,'submitted'::text;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.submit_guardian_purchase(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_guardian_purchase(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.submit_institutional_purchase(
  p_session uuid, p_digest text, p_organization uuid, p_deployment uuid,
  p_price uuid, p_quantity integer, p_order uuid, p_line uuid, p_request uuid
) RETURNS TABLE(order_id uuid, line_id uuid, offering_version_id uuid,
  price_id uuid, currency text, unit_amount numeric, quantity integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  price_row prices%ROWTYPE;
  order_row purchase_orders%ROWTYPE;
  line_row purchase_order_lines%ROWTYPE;
  seller_id uuid;
  version_id uuid;
BEGIN
  actor_id := becomuna_auth.require_finance_actor(
    p_session,p_digest,p_organization
  );
  IF p_quantity IS NULL OR p_quantity<=0 THEN
    RAISE EXCEPTION 'purchase quantity invalid' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('ws08-institutional-purchase:' || p_request::text,0));
  SELECT * INTO order_row FROM purchase_orders WHERE request_key=p_request;
  IF FOUND THEN
    IF order_row.buyer_organization_id IS DISTINCT FROM p_organization THEN
      RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
    END IF;
    SELECT * INTO line_row FROM purchase_order_lines
      WHERE id=p_line AND order_id=order_row.id;
    IF order_row.id IS DISTINCT FROM p_order OR line_row.id IS NULL
       OR line_row.price_id IS DISTINCT FROM p_price
       OR line_row.quantity IS DISTINCT FROM p_quantity
       OR line_row.beneficiary_organization_id IS DISTINCT FROM p_organization THEN
      RAISE EXCEPTION 'purchase payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT order_row.id,line_row.id,line_row.offering_version_id,
      line_row.price_id,line_row.currency,line_row.unit_amount,line_row.quantity,order_row.state;
    RETURN;
  END IF;
  IF NOT becomuna_auth.can_see_deployment(p_deployment)
     AND NOT EXISTS (
       SELECT 1 FROM deployments deployment
       WHERE deployment.id=p_deployment
         AND becomuna_auth.has_role_permission(
           deployment.operation_id,deployment.id,NULL,'write_finance'
         )
     ) THEN
    RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  SELECT program.publisher_id,version.id INTO seller_id,version_id
  FROM deployments deployment
  JOIN offering_versions version ON version.id=deployment.offering_version_id
  JOIN offerings offering ON offering.id=version.offering_id
  JOIN programs program ON program.id=offering.program_id
  WHERE deployment.id=p_deployment AND deployment.state='active'
    AND version.state='published' AND offering.status='available'
    AND program.status='active'
  FOR SHARE OF deployment,version,offering,program;
  SELECT * INTO price_row FROM prices
  WHERE id=p_price AND offering_version_id=version_id
    AND valid_from<=now() AND (valid_to IS NULL OR valid_to>now()) FOR SHARE;
  IF seller_id IS NULL OR price_row.id IS NULL THEN
    RAISE EXCEPTION 'offering unavailable' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO purchase_orders(
    id,buyer_organization_id,seller_organization_id,currency,request_key,state
  ) VALUES(p_order,p_organization,seller_id,price_row.currency,p_request,'submitted');
  INSERT INTO purchase_order_lines(
    id,order_id,offering_version_id,price_id,quantity,unit_amount,currency,
    beneficiary_organization_id,state
  ) VALUES(
    p_line,p_order,version_id,price_row.id,p_quantity,price_row.amount,
    price_row.currency,p_organization,'open'
  );
  RETURN QUERY SELECT p_order,p_line,version_id,price_row.id,price_row.currency,
    price_row.amount,p_quantity,'submitted'::text;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.submit_institutional_purchase(uuid,text,uuid,uuid,uuid,integer,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_institutional_purchase(uuid,text,uuid,uuid,uuid,integer,uuid,uuid,uuid) TO becomuna_app;

-- Zero-price fulfillment only. Paid orders must use a separately authorized
-- settlement-linked command. The actor may not select beneficiary or quantity.
CREATE FUNCTION becomuna_auth.fulfill_free_personal_purchase(
  p_session uuid, p_digest text, p_order uuid, p_entitlement uuid,
  p_fulfillment uuid, p_request uuid
) RETURNS TABLE(order_id uuid, line_id uuid, entitlement_id uuid,
                fulfillment_id uuid, offering_version_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_actor uuid;
  v_order purchase_orders%ROWTYPE;
  v_line purchase_order_lines%ROWTYPE;
  v_fulfillment purchase_fulfillments%ROWTYPE;
BEGIN
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT * INTO v_order FROM purchase_orders WHERE id=p_order FOR UPDATE;
  IF NOT FOUND OR v_order.buyer_person_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF (SELECT count(*) FROM purchase_order_lines WHERE order_id=p_order) <> 1 THEN
    RAISE EXCEPTION 'single-line purchase required' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO v_line FROM purchase_order_lines WHERE order_id=p_order FOR UPDATE;
  IF v_line.quantity <> 1 OR v_line.unit_amount <> 0 THEN
    RAISE EXCEPTION 'free fulfillment requires zero price' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO v_fulfillment FROM purchase_fulfillments WHERE request_key=p_request;
  IF FOUND THEN
    IF v_fulfillment.id IS DISTINCT FROM p_fulfillment
       OR v_fulfillment.line_id IS DISTINCT FROM v_line.id
       OR v_fulfillment.entitlement_id IS DISTINCT FROM p_entitlement THEN
      RAISE EXCEPTION 'fulfillment payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT p_order,v_line.id,p_entitlement,v_fulfillment.id,
      v_line.offering_version_id,v_fulfillment.state;
    RETURN;
  END IF;
  IF v_order.state <> 'submitted' OR v_line.state <> 'open' THEN
    RAISE EXCEPTION 'purchase is not fulfillable' USING ERRCODE='check_violation';
  END IF;
  IF EXISTS (SELECT 1 FROM purchase_fulfillments WHERE line_id=v_line.id) THEN
    RAISE EXCEPTION 'purchase already fulfilled' USING ERRCODE='unique_violation';
  END IF;
  -- No invented expiry or provider receipt. This is access to the pinned
  -- free offering version, not a subscription or an enrollment.
  IF v_line.beneficiary_person_id IS NULL THEN
    RAISE EXCEPTION 'beneficiary snapshot required' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO entitlements(id,offering_version_id,person_id,valid_from,state)
  VALUES(p_entitlement,v_line.offering_version_id,v_line.beneficiary_person_id,now(),'active');
  INSERT INTO purchase_fulfillments(id,line_id,entitlement_id,quantity,request_key,state)
  VALUES(p_fulfillment,v_line.id,p_entitlement,1,p_request,'active');
  UPDATE purchase_order_lines SET state='fulfilled' WHERE id=v_line.id;
  UPDATE purchase_orders SET state='completed' WHERE id=p_order;
  RETURN QUERY SELECT p_order,v_line.id,p_entitlement,p_fulfillment,
    v_line.offering_version_id,'active'::text;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.fulfill_free_personal_purchase(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.fulfill_free_personal_purchase(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;

-- Buyer-requested checkout invoice. Seller, payer and amount are derived from
-- the accepted purchase snapshot; the buyer cannot issue arbitrary invoices.
-- The canonical obligation reference binds the invoice to one purchase line.
CREATE FUNCTION becomuna_auth.invoice_personal_purchase(
  p_session uuid, p_digest text, p_order uuid, p_invoice uuid,
  p_invoice_line uuid, p_obligation uuid
) RETURNS TABLE(order_id uuid, invoice_id uuid, invoice_line_id uuid,
                obligation_id uuid, currency text, total numeric, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_actor uuid;
  v_order purchase_orders%ROWTYPE;
  v_line purchase_order_lines%ROWTYPE;
  v_obligation financial_obligations%ROWTYPE;
  v_invoice invoices%ROWTYPE;
  v_invoice_line invoice_lines%ROWTYPE;
  v_reference text;
  v_payer text;
  v_amount numeric;
BEGIN
  v_actor := becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT * INTO v_order FROM purchase_orders WHERE id=p_order FOR UPDATE;
  IF NOT FOUND OR v_order.buyer_person_id IS DISTINCT FROM v_actor THEN
    RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
  IF (SELECT count(*) FROM purchase_order_lines WHERE order_id=p_order) <> 1 THEN
    RAISE EXCEPTION 'single-line purchase required' USING ERRCODE='check_violation';
  END IF;
  SELECT * INTO v_line FROM purchase_order_lines WHERE order_id=p_order FOR UPDATE;
  IF v_line.quantity <> 1 OR v_line.unit_amount <= 0 OR v_line.currency <> v_order.currency THEN
    RAISE EXCEPTION 'paid personal purchase required' USING ERRCODE='check_violation';
  END IF;
  v_reference := 'purchase-line:' || v_line.id::text;
  v_payer := 'person:' || v_actor::text;
  v_amount := v_line.unit_amount * v_line.quantity;
  SELECT * INTO v_obligation FROM financial_obligations
    WHERE issuer_id=v_order.seller_organization_id AND reference=v_reference FOR UPDATE;
  IF FOUND THEN
    SELECT * INTO v_invoice_line FROM invoice_lines WHERE id=p_invoice_line;
    SELECT * INTO v_invoice FROM invoices WHERE id=p_invoice;
    IF v_obligation.id IS DISTINCT FROM p_obligation
       OR v_obligation.payer_person_id IS DISTINCT FROM v_actor
       OR v_obligation.amount IS DISTINCT FROM v_amount
       OR v_obligation.currency IS DISTINCT FROM v_order.currency
       OR v_invoice_line.obligation_id IS DISTINCT FROM p_obligation
       OR v_invoice_line.invoice_id IS DISTINCT FROM p_invoice
       OR v_invoice_line.price_id IS DISTINCT FROM v_line.price_id
       OR v_invoice_line.amount IS DISTINCT FROM v_amount
       OR v_invoice.payer_person_id IS DISTINCT FROM v_actor
       OR v_invoice.issuer_id IS DISTINCT FROM v_order.seller_organization_id THEN
      RAISE EXCEPTION 'invoice payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT p_order,p_invoice,p_invoice_line,p_obligation,
      v_order.currency,v_amount,v_invoice.state;
    RETURN;
  END IF;
  IF v_order.state <> 'submitted' OR v_line.state <> 'open' THEN
    RAISE EXCEPTION 'purchase cannot be invoiced' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO financial_obligations(id,issuer_id,payer_person_id,payer_key,
    reference,description,amount,currency,state)
  VALUES(p_obligation,v_order.seller_organization_id,v_actor,v_payer,
    v_reference,'Offering purchase',v_amount,v_order.currency,'open');
  INSERT INTO invoices(id,issuer_id,payer_person_id,payer_key,currency,state,issued_at)
  VALUES(p_invoice,v_order.seller_organization_id,v_actor,v_payer,v_order.currency,'issued',now());
  INSERT INTO invoice_lines(id,invoice_id,issuer_id,payer_key,invoice_state,
    price_id,description,amount,obligation_id,currency)
  VALUES(p_invoice_line,p_invoice,v_order.seller_organization_id,v_payer,'issued',
    v_line.price_id,'Offering purchase',v_amount,p_obligation,v_order.currency);
  UPDATE purchase_orders SET state='accepted' WHERE id=p_order;
  RETURN QUERY SELECT p_order,p_invoice,p_invoice_line,p_obligation,
    v_order.currency,v_amount,'issued'::text;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.invoice_personal_purchase(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.invoice_personal_purchase(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;

-- Apply an existing settled payment to its single purchase invoice line.
-- This does not create or mark payments settled. Provider ingestion is separate.
CREATE FUNCTION becomuna_auth.allocate_personal_purchase_payment(
 p_session uuid,p_digest text,p_order uuid,p_payment uuid,p_allocation uuid,p_request uuid
) RETURNS TABLE(allocation_id uuid,invoice_line_id uuid,amount numeric,allocated numeric,outstanding numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
 a uuid; po purchase_orders%ROWTYPE; pl purchase_order_lines%ROWTYPE;
 il invoice_lines%ROWTYPE; inv invoices%ROWTYPE; pay payments%ROWTYPE;
 prior payment_line_allocations%ROWTYPE; due numeric; available numeric; applied numeric;
BEGIN
 SELECT * INTO po FROM purchase_orders WHERE id=p_order FOR UPDATE;
 IF NOT FOUND OR po.buyer_person_id IS NULL THEN
  RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 a:=becomuna_auth.require_finance_actor(p_session,p_digest,po.seller_organization_id);
 IF (SELECT count(*) FROM purchase_order_lines WHERE order_id=p_order)<>1 THEN
  RAISE EXCEPTION 'single line required' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO pl FROM purchase_order_lines WHERE order_id=p_order FOR UPDATE;
 SELECT * INTO pay FROM payments WHERE id=p_payment;
 IF NOT FOUND THEN RAISE EXCEPTION 'payment not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO inv FROM invoices WHERE id=pay.invoice_id FOR UPDATE;
 IF inv.payer_person_id IS DISTINCT FROM po.buyer_person_id
    OR inv.issuer_id IS DISTINCT FROM po.seller_organization_id
    OR inv.currency IS DISTINCT FROM po.currency THEN
  RAISE EXCEPTION 'payment not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT l.* INTO il FROM invoice_lines l JOIN financial_obligations o ON o.id=l.obligation_id
 WHERE l.invoice_id=inv.id AND o.issuer_id=po.seller_organization_id
   AND o.reference='purchase-line:'||pl.id::text AND o.payer_person_id=po.buyer_person_id
   AND l.price_id=pl.price_id AND l.amount=pl.unit_amount*pl.quantity
   AND l.currency=po.currency FOR UPDATE OF l;
 IF NOT FOUND OR (SELECT count(*) FROM invoice_lines WHERE invoice_id=inv.id)<>1 THEN
  RAISE EXCEPTION 'payment not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO pay FROM payments WHERE id=p_payment AND invoice_id=inv.id FOR UPDATE;
 SELECT * INTO prior FROM payment_line_allocations WHERE payment_id=p_payment AND request_key=p_request;
 IF FOUND THEN
  IF prior.id IS DISTINCT FROM p_allocation OR prior.invoice_line_id IS DISTINCT FROM il.id
    OR prior.refund_id IS NOT NULL OR prior.allocated_by IS DISTINCT FROM a THEN
   RAISE EXCEPTION 'allocation payload conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN QUERY SELECT prior.id,il.id,prior.amount,b.allocated,b.outstanding FROM invoice_line_balance(il.id) b;
  RETURN;
 END IF;
 IF po.state<>'accepted' OR pl.state<>'open' OR inv.state<>'issued' OR il.invoice_state<>'issued'
    OR pay.state IS DISTINCT FROM 'settled' OR pay.currency IS DISTINCT FROM po.currency
    OR NOT EXISTS(SELECT 1 FROM payment_provider_events e WHERE e.payment_id=pay.id
       AND e.provider=pay.provider AND e.provider_account=pay.provider_account AND e.state='applied') THEN
  RAISE EXCEPTION 'payment not allocatable' USING ERRCODE='check_violation';
 END IF;
 SELECT b.outstanding INTO due FROM invoice_line_balance(il.id) b;
 SELECT pay.amount-COALESCE(sum(x.amount) FILTER(WHERE x.refund_id IS NULL),0)
 INTO available FROM payment_line_allocations x WHERE x.payment_id=pay.id;
 -- Do not reallocate money subject to a pending or settled refund.
 IF EXISTS(SELECT 1 FROM refunds f WHERE f.payment_id=pay.id AND f.state IN ('pending','settled')) THEN
  RAISE EXCEPTION 'payment subject to refund' USING ERRCODE='check_violation';
 END IF;
 applied:=least(due,available);
 IF applied IS NULL OR applied<=0 THEN
  RAISE EXCEPTION 'no allocatable balance' USING ERRCODE='check_violation';
 END IF;
 INSERT INTO payment_line_allocations(id,payment_id,invoice_id,invoice_line_id,currency,amount,allocated_at,allocated_by,request_key)
 VALUES(p_allocation,p_payment,inv.id,il.id,po.currency,applied,now(),a,p_request);
 RETURN QUERY SELECT p_allocation,il.id,applied,b.allocated,b.outstanding FROM invoice_line_balance(il.id) b;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.allocate_personal_purchase_payment(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.allocate_personal_purchase_payment(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;

-- Paid fulfillment consumes only persisted, fully allocated settlement.
-- No provider receipt is synthesized, and no enrollment is created.
CREATE FUNCTION becomuna_auth.fulfill_paid_personal_purchase(
 p_session uuid,p_digest text,p_order uuid,p_entitlement uuid,p_fulfillment uuid,p_request uuid
) RETURNS TABLE(order_id uuid,line_id uuid,entitlement_id uuid,fulfillment_id uuid,offering_version_id uuid,state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
 a uuid; po purchase_orders%ROWTYPE; pl purchase_order_lines%ROWTYPE;
 inv invoices%ROWTYPE; il invoice_lines%ROWTYPE; prior purchase_fulfillments%ROWTYPE;
 due numeric; net numeric; issued_count integer;
BEGIN
 a:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO po FROM purchase_orders WHERE id=p_order FOR UPDATE;
 IF NOT FOUND OR po.buyer_person_id IS DISTINCT FROM a THEN
  RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF (SELECT count(*) FROM purchase_order_lines WHERE order_id=p_order)<>1 THEN
  RAISE EXCEPTION 'single line required' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO pl FROM purchase_order_lines WHERE order_id=p_order FOR UPDATE;
 IF pl.quantity<>1 OR pl.unit_amount<=0 OR pl.currency<>po.currency THEN
  RAISE EXCEPTION 'paid personal purchase required' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO prior FROM purchase_fulfillments WHERE request_key=p_request;
 IF FOUND THEN
  IF prior.id IS DISTINCT FROM p_fulfillment OR prior.line_id IS DISTINCT FROM pl.id
     OR prior.entitlement_id IS DISTINCT FROM p_entitlement THEN
   RAISE EXCEPTION 'fulfillment payload conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN QUERY SELECT p_order,pl.id,p_entitlement,prior.id,pl.offering_version_id,prior.state;
  RETURN;
 END IF;
 IF po.state<>'accepted' OR pl.state<>'open'
    OR EXISTS(SELECT 1 FROM purchase_fulfillments WHERE line_id=pl.id) THEN
  RAISE EXCEPTION 'purchase not fulfillable' USING ERRCODE='check_violation';
 END IF;
 SELECT count(*) INTO issued_count
 FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id
 JOIN financial_obligations o ON o.id=l.obligation_id
 WHERE o.issuer_id=po.seller_organization_id AND o.reference='purchase-line:'||pl.id::text
   AND o.payer_person_id=a AND i.state='issued';
 IF issued_count<>1 THEN
  RAISE EXCEPTION 'one issued invoice required' USING ERRCODE='check_violation';
 END IF;
 SELECT i.* INTO inv FROM invoice_lines l JOIN invoices i ON i.id=l.invoice_id
 JOIN financial_obligations o ON o.id=l.obligation_id
 WHERE o.issuer_id=po.seller_organization_id AND o.reference='purchase-line:'||pl.id::text
   AND o.payer_person_id=a AND i.state='issued' FOR UPDATE OF i;
 SELECT l.* INTO il FROM invoice_lines l JOIN financial_obligations o ON o.id=l.obligation_id
 WHERE l.invoice_id=inv.id AND o.issuer_id=po.seller_organization_id
   AND o.reference='purchase-line:'||pl.id::text AND o.payer_person_id=a
   AND o.state='open' AND o.amount=pl.unit_amount
   AND l.price_id=pl.price_id AND l.amount=pl.unit_amount
   AND l.currency=po.currency AND l.invoice_state='issued' FOR UPDATE OF l;
 IF NOT FOUND OR inv.payer_person_id IS DISTINCT FROM a
    OR inv.issuer_id IS DISTINCT FROM po.seller_organization_id OR inv.currency IS DISTINCT FROM po.currency
    OR (SELECT count(*) FROM invoice_lines WHERE invoice_id=inv.id)<>1 THEN
  RAISE EXCEPTION 'purchase invoice mismatch' USING ERRCODE='check_violation';
 END IF;
 -- Serialize against payment state/refund operations using the canonical payment row.
 PERFORM p.id FROM payments p WHERE p.invoice_id=inv.id ORDER BY p.id FOR UPDATE;
 IF EXISTS(SELECT 1 FROM payment_line_allocations x JOIN payments p ON p.id=x.payment_id
           WHERE x.invoice_line_id=il.id AND (p.state<>'settled' OR NOT EXISTS(
             SELECT 1 FROM payment_provider_events e WHERE e.payment_id=p.id
             AND e.provider=p.provider AND e.provider_account=p.provider_account AND e.state='applied')))
    OR EXISTS(SELECT 1 FROM refunds f JOIN payments p ON p.id=f.payment_id
              WHERE p.invoice_id=inv.id AND f.state IN ('pending','settled')) THEN
  RAISE EXCEPTION 'settlement under reversal' USING ERRCODE='check_violation';
 END IF;
 SELECT b.outstanding,b.allocated INTO due,net FROM invoice_line_balance(il.id) b;
 IF due IS DISTINCT FROM 0 OR net IS DISTINCT FROM il.amount THEN
  RAISE EXCEPTION 'full settlement required' USING ERRCODE='check_violation';
 END IF;
 IF pl.beneficiary_person_id IS NULL THEN
  RAISE EXCEPTION 'beneficiary snapshot required' USING ERRCODE='check_violation';
 END IF;
 INSERT INTO entitlements(id,offering_version_id,person_id,valid_from,state)
 VALUES(p_entitlement,pl.offering_version_id,pl.beneficiary_person_id,now(),'active');
 INSERT INTO purchase_fulfillments(id,line_id,entitlement_id,quantity,request_key,state)
 VALUES(p_fulfillment,pl.id,p_entitlement,1,p_request,'active');
 UPDATE purchase_order_lines SET state='fulfilled' WHERE id=pl.id;
 UPDATE purchase_orders SET state='completed' WHERE id=p_order;
 RETURN QUERY SELECT p_order,pl.id,p_entitlement,p_fulfillment,pl.offering_version_id,'active'::text;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.fulfill_paid_personal_purchase(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.fulfill_paid_personal_purchase(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;

-- Reconcile an already settled and verified refund against a personal purchase.
-- No refund is requested from a provider here. Partial reversals preserve access
-- pending the approved access policy; full reversal revokes the linked entitlement.
CREATE FUNCTION becomuna_auth.reconcile_personal_purchase_refund(
 p_session uuid,p_digest text,p_order uuid,p_refund uuid,p_allocation uuid,p_request uuid
) RETURNS TABLE(allocation_id uuid,invoice_line_id uuid,amount numeric,allocated numeric,outstanding numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
 a uuid; po purchase_orders%ROWTYPE; pl purchase_order_lines%ROWTYPE;
 inv invoices%ROWTYPE; il invoice_lines%ROWTYPE; pay payments%ROWTYPE;
 rf refunds%ROWTYPE; prior payment_line_allocations%ROWTYPE;
 applied numeric; remaining_refund numeric; original_net numeric; net numeric;
BEGIN
 SELECT * INTO po FROM purchase_orders WHERE id=p_order FOR UPDATE;
 IF NOT FOUND OR po.buyer_person_id IS NULL THEN
  RAISE EXCEPTION 'purchase not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 a:=becomuna_auth.require_finance_actor(p_session,p_digest,po.seller_organization_id);
 IF (SELECT count(*) FROM purchase_order_lines WHERE order_id=p_order)<>1 THEN
  RAISE EXCEPTION 'single line required' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO pl FROM purchase_order_lines WHERE order_id=p_order FOR UPDATE;
 SELECT * INTO rf FROM refunds WHERE id=p_refund;
 SELECT * INTO pay FROM payments WHERE id=rf.payment_id;
 SELECT * INTO inv FROM invoices WHERE id=pay.invoice_id FOR UPDATE;
 IF inv.id IS NULL OR inv.payer_person_id IS DISTINCT FROM po.buyer_person_id
    OR inv.issuer_id IS DISTINCT FROM po.seller_organization_id
    OR inv.currency IS DISTINCT FROM po.currency THEN
  RAISE EXCEPTION 'refund not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT l.* INTO il FROM invoice_lines l JOIN financial_obligations o ON o.id=l.obligation_id
 WHERE l.invoice_id=inv.id AND o.issuer_id=po.seller_organization_id
   AND o.reference='purchase-line:'||pl.id::text AND o.payer_person_id=po.buyer_person_id
   AND l.price_id=pl.price_id AND l.amount=pl.unit_amount*pl.quantity
   AND l.currency=po.currency FOR UPDATE OF l;
 IF NOT FOUND OR (SELECT count(*) FROM invoice_lines WHERE invoice_id=inv.id)<>1 THEN
  RAISE EXCEPTION 'refund not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 SELECT * INTO pay FROM payments WHERE id=rf.payment_id AND invoice_id=inv.id FOR UPDATE;
 SELECT * INTO rf FROM refunds WHERE id=p_refund AND payment_id=pay.id FOR UPDATE;
 SELECT * INTO prior FROM payment_line_allocations WHERE payment_id=pay.id AND request_key=p_request;
 IF FOUND THEN
  IF prior.id IS DISTINCT FROM p_allocation OR prior.invoice_line_id IS DISTINCT FROM il.id
     OR prior.refund_id IS DISTINCT FROM rf.id OR prior.allocated_by IS DISTINCT FROM a THEN
   RAISE EXCEPTION 'refund allocation conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN QUERY SELECT prior.id,il.id,prior.amount,b.allocated,b.outstanding FROM invoice_line_balance(il.id) b;
  RETURN;
 END IF;
 IF inv.state<>'issued' OR il.invoice_state<>'issued' OR pay.state IS DISTINCT FROM 'settled'
    OR rf.state IS DISTINCT FROM 'settled' OR pay.currency IS DISTINCT FROM po.currency
    OR NOT EXISTS(SELECT 1 FROM payment_provider_events e WHERE e.refund_id=rf.id
       AND e.provider=pay.provider AND e.provider_account=pay.provider_account AND e.state='applied') THEN
  RAISE EXCEPTION 'verified settled refund required' USING ERRCODE='check_violation';
 END IF;
 SELECT rf.amount-COALESCE(sum(x.amount),0) INTO remaining_refund
 FROM payment_line_allocations x WHERE x.refund_id=rf.id;
 SELECT COALESCE(sum(CASE WHEN x.refund_id IS NULL THEN x.amount ELSE -x.amount END),0)
 INTO original_net FROM payment_line_allocations x WHERE x.payment_id=pay.id AND x.invoice_line_id=il.id;
 applied:=least(remaining_refund,original_net);
 IF applied IS NULL OR applied<=0 THEN
  RAISE EXCEPTION 'no reversible allocation' USING ERRCODE='check_violation';
 END IF;
 INSERT INTO payment_line_allocations(id,payment_id,refund_id,invoice_id,invoice_line_id,currency,amount,allocated_at,allocated_by,request_key)
 VALUES(p_allocation,pay.id,rf.id,inv.id,il.id,po.currency,applied,now(),a,p_request);
 SELECT b.allocated INTO net FROM invoice_line_balance(il.id) b;
 IF net=0 AND pl.state='fulfilled' THEN
  UPDATE entitlements e SET state='revoked'
  FROM purchase_fulfillments f WHERE f.line_id=pl.id AND f.entitlement_id=e.id
    AND f.state='active' AND e.person_id=po.buyer_person_id
    AND e.offering_version_id=pl.offering_version_id;
  UPDATE purchase_fulfillments SET state='refunded' WHERE line_id=pl.id AND state='active' AND entitlement_id IS NOT NULL;
  UPDATE purchase_order_lines SET state='refunded' WHERE id=pl.id;
 END IF;
 RETURN QUERY SELECT p_allocation,il.id,applied,b.allocated,b.outstanding FROM invoice_line_balance(il.id) b;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reconcile_personal_purchase_refund(uuid,text,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reconcile_personal_purchase_refund(uuid,text,uuid,uuid,uuid,uuid) TO becomuna_app;

-- Learner self-service reservation/release. Consumption and reversal require a
-- separate authorized delivery/finance command.
CREATE FUNCTION becomuna_auth.reserve_or_release_learner_benefit(
 p_session uuid,p_digest text,p_benefit uuid,p_enrollment uuid,p_kind text,
 p_quantity numeric,p_predecessor uuid,p_entry uuid,p_request uuid
) RETURNS TABLE(entry_id uuid,benefit_id uuid,kind text,quantity numeric,remaining numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
 a uuid; b learner_benefits%ROWTYPE; e enrollments%ROWTYPE;
 prior learner_benefit_entries%ROWTYPE; aw funding_awards%ROWTYPE;
BEGIN
 a:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO b FROM learner_benefits WHERE id=p_benefit FOR UPDATE;
 IF NOT FOUND OR b.person_id IS DISTINCT FROM a THEN
  RAISE EXCEPTION 'benefit not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF p_kind NOT IN ('reserve','release') OR p_quantity IS NULL OR p_quantity<=0
    OR p_quantity>=1000000000000 OR p_quantity<>round(p_quantity,6)
    OR (p_kind='reserve' AND p_predecessor IS NOT NULL)
    OR (p_kind='release' AND p_predecessor IS NULL) THEN
  RAISE EXCEPTION 'invalid benefit action' USING ERRCODE='check_violation';
 END IF;
 SELECT * INTO prior FROM learner_benefit_entries WHERE benefit_id=p_benefit AND request_key=p_request;
 IF FOUND THEN
  IF prior.id IS DISTINCT FROM p_entry OR prior.enrollment_id IS DISTINCT FROM p_enrollment
     OR prior.kind IS DISTINCT FROM p_kind OR prior.quantity IS DISTINCT FROM p_quantity
     OR prior.predecessor_id IS DISTINCT FROM p_predecessor THEN
   RAISE EXCEPTION 'benefit payload conflict' USING ERRCODE='unique_violation';
  END IF;
  RETURN QUERY SELECT prior.id,b.id,prior.kind,prior.quantity,learner_benefit_remaining(b.id,'infinity'::timestamptz);
  RETURN;
 END IF;
 SELECT * INTO e FROM enrollments WHERE id=p_enrollment AND person_id=a FOR SHARE;
 IF NOT FOUND THEN
  RAISE EXCEPTION 'enrollment not authorized' USING ERRCODE='insufficient_privilege';
 END IF;
 IF p_kind='reserve' THEN
  IF e.state NOT IN ('pending','active') OR (b.entitlement_id IS NULL AND b.award_id IS NULL) THEN
   RAISE EXCEPTION 'benefit not applicable' USING ERRCODE='check_violation';
  END IF;
  IF b.entitlement_id IS NOT NULL AND NOT EXISTS(
   SELECT 1 FROM entitlements t JOIN deployments d ON d.offering_version_id=t.offering_version_id
   WHERE t.id=b.entitlement_id AND t.person_id=a AND d.id=e.deployment_id) THEN
   RAISE EXCEPTION 'benefit offering mismatch' USING ERRCODE='check_violation';
  END IF;
  IF b.award_id IS NOT NULL THEN
   SELECT * INTO aw FROM funding_awards WHERE id=b.award_id FOR SHARE;
   IF aw.id IS NULL OR (b.unit='money' AND b.currency IS DISTINCT FROM aw.currency)
      OR NOT EXISTS(SELECT 1 FROM funding_allocations f JOIN deployments d ON d.id=f.deployment_id
       JOIN operations o ON o.id=d.operation_id WHERE f.award_id=aw.id AND d.id=e.deployment_id
       AND o.operator_id=aw.recipient_id AND f.amount>0) THEN
    RAISE EXCEPTION 'benefit award scope mismatch' USING ERRCODE='check_violation';
   END IF;
  END IF;
 END IF;
 INSERT INTO learner_benefit_entries(id,benefit_id,enrollment_id,kind,quantity,request_key,occurred_at,predecessor_id)
 VALUES(p_entry,b.id,e.id,p_kind,p_quantity,p_request,now(),p_predecessor);
 RETURN QUERY SELECT p_entry,b.id,p_kind,p_quantity,learner_benefit_remaining(b.id,'infinity'::timestamptz);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.reserve_or_release_learner_benefit(uuid,text,uuid,uuid,text,numeric,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.reserve_or_release_learner_benefit(uuid,text,uuid,uuid,text,numeric,uuid,uuid,uuid) TO becomuna_app;
