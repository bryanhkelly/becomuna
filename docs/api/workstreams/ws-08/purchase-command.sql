-- WS-08 proposed forward SQL for WS-00 integration. Not an allocated migration.
-- One individual, self-funded order and one line. No settlement or enrollment.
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
  INSERT INTO purchase_order_lines(id,order_id,offering_version_id,price_id,quantity,unit_amount,currency,state)
  VALUES(p_line,p_order,v_version,v_price.id,1,v_price.amount,v_price.currency,'open');
  RETURN QUERY SELECT p_order,p_line,v_version,v_price.id,v_price.currency,v_price.amount,1,'submitted'::text;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.submit_personal_purchase(uuid,text,uuid,uuid,uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.submit_personal_purchase(uuid,text,uuid,uuid,uuid,uuid,uuid) TO becomuna_app;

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
  INSERT INTO entitlements(id,offering_version_id,person_id,valid_from,state)
  VALUES(p_entitlement,v_line.offering_version_id,v_actor,now(),'active');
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
