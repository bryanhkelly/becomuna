-- V1 purchase replay: preserve exact deployment selected at purchase, not just offering version.
-- Existing pre-pin orders remain unpinned; do not invent historical deployment.
ALTER TABLE public.purchase_order_lines ADD COLUMN requested_deployment_id uuid REFERENCES public.deployments(id);
CREATE FUNCTION becomuna_auth.guard_purchase_deployment_pin() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $guard$
BEGIN
 IF TG_OP='UPDATE' AND NEW.requested_deployment_id IS DISTINCT FROM OLD.requested_deployment_id THEN
  RAISE EXCEPTION 'purchase deployment pin is immutable' USING ERRCODE='check_violation';
 END IF;
 IF NEW.requested_deployment_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.deployments d WHERE d.id=NEW.requested_deployment_id AND d.offering_version_id=NEW.offering_version_id) THEN
  RAISE EXCEPTION 'purchase deployment offering mismatch' USING ERRCODE='check_violation';
 END IF;
 RETURN NEW;
END $guard$;
REVOKE ALL ON FUNCTION becomuna_auth.guard_purchase_deployment_pin() FROM PUBLIC,becomuna_app,becomuna_api_runtime;
CREATE TRIGGER purchase_deployment_pin BEFORE INSERT OR UPDATE OF requested_deployment_id,offering_version_id ON public.purchase_order_lines FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_purchase_deployment_pin();
CREATE OR REPLACE FUNCTION becomuna_auth.submit_guardian_purchase(p_session uuid, p_digest text, p_deployment uuid, p_price uuid, p_beneficiary uuid, p_order uuid, p_line uuid, p_request uuid)
 RETURNS TABLE(order_id uuid, line_id uuid, offering_version_id uuid, price_id uuid, currency text, unit_amount numeric, quantity integer, state text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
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
       OR line_row.beneficiary_person_id IS DISTINCT FROM p_beneficiary
       OR line_row.requested_deployment_id IS DISTINCT FROM p_deployment THEN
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
    beneficiary_person_id,state,requested_deployment_id
  ) VALUES(
    p_line,p_order,version_id,price_row.id,1,price_row.amount,
    price_row.currency,p_beneficiary,'open',p_deployment
  );
  RETURN QUERY SELECT p_order,p_line,version_id,price_row.id,price_row.currency,
    price_row.amount,1,'submitted'::text;
END $command$;

CREATE OR REPLACE FUNCTION becomuna_auth.submit_institutional_purchase(p_session uuid, p_digest text, p_organization uuid, p_deployment uuid, p_price uuid, p_quantity integer, p_order uuid, p_line uuid, p_request uuid)
 RETURNS TABLE(order_id uuid, line_id uuid, offering_version_id uuid, price_id uuid, currency text, unit_amount numeric, quantity integer, state text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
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
       OR line_row.beneficiary_organization_id IS DISTINCT FROM p_organization
       OR line_row.requested_deployment_id IS DISTINCT FROM p_deployment THEN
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
    beneficiary_organization_id,state,requested_deployment_id
  ) VALUES(
    p_line,p_order,version_id,price_row.id,p_quantity,price_row.amount,
    price_row.currency,p_organization,'open',p_deployment
  );
  RETURN QUERY SELECT p_order,p_line,version_id,price_row.id,price_row.currency,
    price_row.amount,p_quantity,'submitted'::text;
END $command$;

CREATE OR REPLACE FUNCTION becomuna_auth.submit_personal_purchase(p_session uuid, p_digest text, p_deployment uuid, p_price uuid, p_order uuid, p_line uuid, p_request uuid)
 RETURNS TABLE(order_id uuid, line_id uuid, offering_version_id uuid, price_id uuid, currency text, unit_amount numeric, quantity integer, state text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $command$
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
       OR v_line.requested_deployment_id IS DISTINCT FROM p_deployment THEN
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
    beneficiary_person_id,state,requested_deployment_id
  )
  VALUES(
    p_line,p_order,v_version,v_price.id,1,v_price.amount,v_price.currency,
    v_actor,'open',p_deployment
  );
  RETURN QUERY SELECT p_order,p_line,v_version,v_price.id,v_price.currency,v_price.amount,1,'submitted'::text;
END $command$;
