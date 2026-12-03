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
