-- Transaction integrity, authorized keyset reads, and admission/lesson write guards.

-- Unallocated forward candidate: family transaction integrity.
-- Must be registered in the next coordinator-allocated migration, not run
-- directly against primary. Existing SQL signatures and grants are retained.
CREATE TABLE public.material_purchase_retry_keys (
  request_key uuid PRIMARY KEY,
  line_id uuid NOT NULL REFERENCES public.purchase_order_lines(id)
);
ALTER TABLE public.material_purchase_retry_keys ENABLE ROW LEVEL SECURITY;
CREATE INDEX material_purchase_retry_keys_line_idx ON public.material_purchase_retry_keys(line_id);
REVOKE ALL ON public.material_purchase_retry_keys FROM PUBLIC, becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.place_family_order(
  p_actor uuid, p_operation uuid, p_version uuid, p_price uuid, p_beneficiary uuid, p_once boolean, p_order uuid, p_line uuid, p_request uuid
) RETURNS TABLE(order_id uuid, line_id uuid, offering_version_id uuid, price_id uuid, currency text, unit_amount numeric, quantity integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_for uuid := coalesce(p_beneficiary, p_actor);
  v_order purchase_orders%ROWTYPE; v_line purchase_order_lines%ROWTYPE; v_price prices%ROWTYPE; v_seller uuid;
  v_resume public.material_purchase_retry_keys%ROWTYPE; v_pending_count integer;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('family-order:' || p_request::text, 0));
  -- A new command that resumed an outstanding order retains its own exact
  -- retry identity. Never allow the same key to be reused for other payloads.
  SELECT * INTO v_resume FROM material_purchase_retry_keys WHERE request_key = p_request;
  IF FOUND THEN
    SELECT * INTO v_line FROM purchase_order_lines WHERE id = v_resume.line_id;
    SELECT * INTO v_order FROM purchase_orders WHERE id = v_line.order_id;
    IF NOT p_once OR v_order.buyer_person_id IS DISTINCT FROM p_actor
       OR v_line.id IS NULL OR v_line.price_id IS DISTINCT FROM p_price
       OR v_line.beneficiary_person_id IS DISTINCT FROM v_for
       OR v_line.offering_version_id IS DISTINCT FROM p_version THEN
      RAISE EXCEPTION 'purchase payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT v_order.id, v_line.id, v_line.offering_version_id, v_line.price_id,
        v_line.currency, v_line.unit_amount, v_line.quantity, v_order.state;
    RETURN;
  END IF;
  SELECT * INTO v_order FROM purchase_orders WHERE request_key = p_request;
  IF FOUND THEN
    IF v_order.buyer_person_id IS DISTINCT FROM p_actor THEN
      RAISE EXCEPTION 'purchase not authorized' USING ERRCODE = 'insufficient_privilege';
    END IF;
    SELECT * INTO v_line FROM purchase_order_lines WHERE id = p_line AND order_id = v_order.id;
    IF v_order.id IS DISTINCT FROM p_order OR v_line.id IS NULL OR v_line.price_id IS DISTINCT FROM p_price
       OR v_line.beneficiary_person_id IS DISTINCT FROM v_for OR v_line.offering_version_id IS DISTINCT FROM p_version THEN
      RAISE EXCEPTION 'purchase payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
    RETURN QUERY SELECT v_order.id, v_line.id, v_line.offering_version_id, v_line.price_id, v_line.currency,
      v_line.unit_amount, v_line.quantity, v_order.state;
    RETURN;
  END IF;
  SELECT o.operator_id INTO v_seller FROM operations o, offering_versions ov JOIN offerings off ON off.id = ov.offering_id
  WHERE o.id = p_operation AND o.status = 'active' AND ov.id = p_version AND ov.state = 'published' AND off.status = 'available'
  FOR SHARE OF ov, off;
  IF v_seller IS NULL OR NOT becomuna_auth.sees_operation_materials(p_operation) THEN
    RAISE EXCEPTION 'purchase not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF v_for = p_actor THEN
    IF NOT becomuna_auth.buys_materials_alone(v_seller, p_actor) THEN
      RAISE EXCEPTION 'a guardian must buy this' USING ERRCODE = 'check_violation';
    END IF;
  ELSIF NOT EXISTS (SELECT 1 FROM becomuna_auth.material_dependents(p_actor, p_operation) child(id) WHERE child.id = v_for) THEN
    RAISE EXCEPTION 'guardian purchase not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF p_once THEN
    -- Paying twice for the same file is never intended.
    PERFORM pg_advisory_xact_lock(hashtextextended('family-access:' || p_version::text || v_for::text, 0));
    IF EXISTS (SELECT 1 FROM entitlements e WHERE e.offering_version_id = p_version AND e.person_id = v_for AND e.state = 'active') THEN
      RAISE EXCEPTION 'material already owned' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  IF p_once THEN
    -- The family-access lock above serializes every buyer of this material
    -- for this beneficiary, not just retries with the same request key.
    SELECT count(*) INTO v_pending_count
    FROM purchase_order_lines l JOIN purchase_orders o ON o.id = l.order_id
    WHERE l.offering_version_id = p_version AND l.beneficiary_person_id = v_for
      AND l.state = 'open' AND o.state <> 'cancelled';
    IF v_pending_count > 1 THEN
      RAISE EXCEPTION 'material purchases need reconciliation' USING ERRCODE = 'check_violation';
    ELSIF v_pending_count = 1 THEN
      SELECT l.* INTO v_line
      FROM purchase_order_lines l JOIN purchase_orders o ON o.id = l.order_id
      WHERE l.offering_version_id = p_version AND l.beneficiary_person_id = v_for
        AND l.state = 'open' AND o.state <> 'cancelled'
      FOR UPDATE OF l, o;
      IF FOUND THEN
        SELECT * INTO v_order FROM purchase_orders WHERE id = v_line.order_id;
        -- No disclosure of another guardian's order or acceptance of a
        -- changed quote. A completed/cancelled order is not a new purchase.
        IF v_order.buyer_person_id IS DISTINCT FROM p_actor
           OR v_order.seller_organization_id IS DISTINCT FROM v_seller
           OR v_line.price_id IS DISTINCT FROM p_price THEN
          RAISE EXCEPTION 'a material purchase is already pending' USING ERRCODE = 'check_violation';
        END IF;
        INSERT INTO material_purchase_retry_keys(request_key, line_id)
        VALUES (p_request, v_line.id);
        RETURN QUERY SELECT v_order.id, v_line.id, v_line.offering_version_id, v_line.price_id,
          v_line.currency, v_line.unit_amount, v_line.quantity, v_order.state;
        RETURN;
      END IF;
    END IF;
    -- Recheck after potentially waiting on a concurrent fulfillment. Its
    -- order-line lock has been released by then and entitlement is visible.
    IF EXISTS (SELECT 1 FROM entitlements e WHERE e.offering_version_id = p_version AND e.person_id = v_for AND e.state = 'active') THEN
      RAISE EXCEPTION 'material already owned' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  SELECT * INTO v_price FROM prices WHERE id = p_price AND offering_version_id = p_version
    AND valid_from <= now() AND (valid_to IS NULL OR valid_to > now()) FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'price unavailable' USING ERRCODE = 'check_violation';
  END IF;
  INSERT INTO purchase_orders(id, buyer_person_id, seller_organization_id, currency, request_key, state)
  VALUES (p_order, p_actor, v_seller, v_price.currency, p_request, 'submitted');
  INSERT INTO purchase_order_lines(id, order_id, offering_version_id, price_id, quantity, unit_amount, currency, beneficiary_person_id, state)
  VALUES (p_line, p_order, p_version, v_price.id, 1, v_price.amount, v_price.currency, v_for, 'open');
  RETURN QUERY SELECT p_order, p_line, p_version, v_price.id, v_price.currency, v_price.amount, 1, 'submitted'::text;
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.submit_material_purchase(
  p_session uuid, p_digest text, p_material uuid, p_price uuid, p_beneficiary uuid, p_order uuid, p_line uuid, p_request uuid
) RETURNS TABLE(order_id uuid, line_id uuid, offering_version_id uuid, price_id uuid, currency text, unit_amount numeric, quantity integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); m material_listings%ROWTYPE;
BEGIN
  SELECT * INTO m FROM material_listings WHERE id = p_material FOR SHARE;
  -- A withdrawn file is not sold, but original and aliased request keys still replay the first order.
  IF m.id IS NULL OR (m.withdrawn_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM purchase_orders o WHERE o.request_key = p_request)
       AND NOT EXISTS (SELECT 1 FROM material_purchase_retry_keys k WHERE k.request_key = p_request)) THEN
    RAISE EXCEPTION 'purchase not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY SELECT * FROM becomuna_auth.place_family_order(v_actor, m.operation_id, m.offering_version_id, p_price,
    p_beneficiary, true, p_order, p_line, p_request);
END $$;

CREATE OR REPLACE FUNCTION becomuna_auth.mark_tutoring_session_held(p_session uuid, p_digest text, p_tutoring_session uuid, p_earning uuid)
RETURNS TABLE(session_id uuid, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); x tutoring_sessions%ROWTYPE;
  g professional_service_engagements%ROWTYPE; ev calendar_events%ROWTYPE; t professional_compensation_terms%ROWTYPE;
BEGIN
  SELECT * INTO x FROM tutoring_sessions WHERE id = p_tutoring_session FOR UPDATE;
  SELECT * INTO g FROM professional_service_engagements WHERE id = x.engagement_id FOR UPDATE;
  IF g.id IS NULL OR (g.provider_person_id <> v_actor AND NOT becomuna_auth.has_role_permission(g.operation_id, NULL, NULL, 'write_enrollment')) THEN
    RAISE EXCEPTION 'tutoring not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  SELECT * INTO ev FROM calendar_events WHERE id = x.event_id FOR UPDATE;
  IF ev.id IS NULL OR ev.state = 'cancelled' OR ev.ends_at > now() THEN
    RAISE EXCEPTION 'tutoring session has not happened' USING ERRCODE = 'check_violation';
  END IF;
  IF x.held_at IS NULL THEN
    UPDATE tutoring_sessions SET held_at = clock_timestamp(), held_by = v_actor WHERE id = x.id;
    UPDATE professional_service_engagements e SET state = 'delivered' WHERE e.id = g.id;
    UPDATE calendar_events e SET state = 'completed' WHERE e.id = ev.id;
  END IF;
  IF g.provider_person_id <> v_actor AND NOT EXISTS (SELECT 1 FROM professional_service_earnings n WHERE n.engagement_id = g.id) THEN
    SELECT * INTO t FROM professional_compensation_terms WHERE service_id = g.service_id ORDER BY valid_from DESC, id LIMIT 1;
    INSERT INTO professional_service_earnings(id, engagement_id, terms_id, quantity, amount, approved_by)
    VALUES (p_earning, g.id, t.id, 1, t.rate, v_actor);
  END IF;
  RETURN QUERY SELECT x.id, CASE WHEN EXISTS (SELECT 1 FROM professional_service_earnings n WHERE n.engagement_id = g.id) THEN 'confirmed' ELSE 'held' END;
END $$;


-- Unallocated forward candidate: stable keyset pages for finance and launch.
-- This file is deliberately excluded from the executable schema/manifest until
-- WS-00 allocates a migration. Existing two-argument functions remain intact.
-- The HTTP layer must validate and encode the complete cursor tuple, preserving
-- PostgreSQL timestamp precision; fetch limit+1, expose only limit rows.
-- All reads retain the original owning permission condition and tenant scope.


CREATE FUNCTION becomuna_auth.organization_material_sales_page(p_organization uuid, p_limit integer, p_after_at timestamptz, p_after_id uuid, p_after_line uuid)
RETURNS TABLE(order_id uuid, title text, first_downloaded_at timestamptz, order_created_at timestamptz, cursor_line_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT po.id, off.title, (SELECT min(x.created_at) FROM purchase_fulfillments f
    JOIN material_downloads x ON x.entitlement_id = f.entitlement_id WHERE f.line_id = pl.id), po.created_at, pl.id
  FROM purchase_orders po JOIN purchase_order_lines pl ON pl.order_id = po.id
  JOIN material_listings m ON m.offering_version_id = pl.offering_version_id
  JOIN offering_versions ov ON ov.id = m.offering_version_id JOIN offerings off ON off.id = ov.offering_id
  WHERE po.seller_organization_id = p_organization AND pl.state IN ('fulfilled', 'refunded')
    AND (becomuna_auth.actor_has_organization_permission(p_organization, 'read_finance')
      OR becomuna_auth.actor_has_organization_permission(p_organization, 'write_finance'))
  AND (p_after_id IS NULL OR
    coalesce(po.created_at, 'infinity'::timestamptz) < coalesce(p_after_at, 'infinity'::timestamptz)
    OR (coalesce(po.created_at, 'infinity'::timestamptz) = coalesce(p_after_at, 'infinity'::timestamptz)
      AND (po.id, pl.id) > (p_after_id, p_after_line)))
  ORDER BY po.created_at DESC, po.id, pl.id LIMIT greatest(1, least(coalesce(p_limit, 50), 201))
$$;

CREATE FUNCTION becomuna_auth.organization_tutoring_sales_page(p_organization uuid, p_limit integer, p_after_at timestamptz, p_after_id uuid, p_after_line uuid)
RETURNS TABLE(order_id uuid, title text, session_count integer, held integer, order_created_at timestamptz, cursor_line_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT po.id, off.title, t.session_count, (SELECT count(*)::integer FROM purchase_fulfillments f
    CROSS JOIN LATERAL becomuna_auth.tutoring_sessions_of(f.entitlement_id) s WHERE f.line_id = pl.id AND s.state IN ('held', 'confirmed')), po.created_at, pl.id
  FROM purchase_orders po JOIN purchase_order_lines pl ON pl.order_id = po.id
  JOIN tutoring_packages t ON t.offering_version_id = pl.offering_version_id
  JOIN offering_versions ov ON ov.id = t.offering_version_id JOIN offerings off ON off.id = ov.offering_id
  WHERE po.seller_organization_id = p_organization AND pl.state IN ('fulfilled', 'refunded')
    AND (becomuna_auth.actor_has_organization_permission(p_organization, 'read_finance')
      OR becomuna_auth.actor_has_organization_permission(p_organization, 'write_finance'))
  AND (p_after_id IS NULL OR
    coalesce(po.created_at, 'infinity'::timestamptz) < coalesce(p_after_at, 'infinity'::timestamptz)
    OR (coalesce(po.created_at, 'infinity'::timestamptz) = coalesce(p_after_at, 'infinity'::timestamptz)
      AND (po.id, pl.id) > (p_after_id, p_after_line)))
  ORDER BY po.created_at DESC, po.id, pl.id LIMIT greatest(1, least(coalesce(p_limit, 50), 201))
$$;

CREATE FUNCTION becomuna_auth.organization_purchase_payments_page(p_organization uuid, p_limit integer, p_after_at timestamptz, p_after_id uuid, p_after_line uuid)
RETURNS TABLE(order_id uuid,invoice_id uuid,buyer_person_id uuid,line_state text,
 payment_id uuid,payment_reference text,paid numeric,currency text,settled_at timestamptz,
 refundable numeric,refunds jsonb, cursor_line_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT po.id,p.invoice_id,po.buyer_person_id,pl.state,p.id,p.external_id,p.amount,p.currency,p.settled_at,
  p.amount-COALESCE((SELECT sum(r.amount) FROM refunds r WHERE r.payment_id=p.id AND r.state IN ('pending','settled')),0),
  COALESCE((SELECT jsonb_agg(jsonb_build_object(
     'refundId',r.id,'amount',r.amount::text,'state',r.state,'occurredAt',r.occurred_at,
     'reconciled',COALESCE((SELECT sum(x.amount) FROM payment_line_allocations x WHERE x.refund_id=r.id),0)::text)
     ORDER BY r.occurred_at,r.id) FROM refunds r WHERE r.payment_id=p.id),'[]'::jsonb), pl.id
 FROM purchase_orders po
 JOIN purchase_order_lines pl ON pl.order_id=po.id
 JOIN financial_obligations o ON o.issuer_id=po.seller_organization_id
   AND o.reference='purchase-line:'||pl.id::text AND o.payer_person_id=po.buyer_person_id
 JOIN invoice_lines l ON l.obligation_id=o.id
 JOIN payments p ON p.invoice_id=l.invoice_id AND p.state='settled'
 WHERE po.seller_organization_id=p_organization AND po.buyer_person_id IS NOT NULL
   AND (becomuna_auth.actor_has_organization_permission(p_organization,'read_finance')
     OR becomuna_auth.actor_has_organization_permission(p_organization,'write_finance'))
   AND EXISTS(SELECT 1 FROM payment_provider_events e WHERE e.payment_id=p.id
     AND e.state='applied' AND e.event_kind='payment.settled')
 AND (p_after_id IS NULL OR
    coalesce(p.settled_at, 'infinity'::timestamptz) < coalesce(p_after_at, 'infinity'::timestamptz)
    OR (coalesce(p.settled_at, 'infinity'::timestamptz) = coalesce(p_after_at, 'infinity'::timestamptz)
      AND (p.id, pl.id) > (p_after_id, p_after_line)))
  ORDER BY p.settled_at DESC, p.id, pl.id LIMIT least(greatest(coalesce(p_limit,50),1),201)
$$;

CREATE FUNCTION becomuna_auth.organization_seller_transfers_page(p_organization uuid, p_limit integer, p_after_at timestamptz, p_after_id uuid)
RETURNS TABLE(transfer_id uuid, order_id uuid, payment_reference text, transfer_reference text,
 gross numeric, fee numeric, net numeric, reversed numeric, currency text, created_at timestamptz,
 supplier_share numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT t.id, po.id, p.external_id, t.external_id, t.gross, t.fee, t.net, t.reversed,
   t.currency, t.created_at, t.supplier_share
 FROM seller_transfers t
 JOIN seller_payout_accounts a ON a.id=t.payout_account_id
 JOIN payments p ON p.id=t.payment_id
 JOIN LATERAL (
   SELECT po.id FROM invoice_lines l
   JOIN financial_obligations o ON o.id=l.obligation_id
   JOIN purchase_order_lines pl ON o.reference='purchase-line:'||pl.id::text
   JOIN purchase_orders po ON po.id=pl.order_id AND o.issuer_id=po.seller_organization_id
   WHERE l.invoice_id=p.invoice_id ORDER BY po.id LIMIT 1
 ) po ON true
 WHERE a.organization_id=p_organization
   AND (becomuna_auth.actor_has_seller_finance(p_organization,'read_finance')
     OR becomuna_auth.actor_has_seller_finance(p_organization,'write_finance'))
 AND (p_after_id IS NULL OR
    coalesce(t.created_at, 'infinity'::timestamptz) < coalesce(p_after_at, 'infinity'::timestamptz)
    OR (coalesce(t.created_at, 'infinity'::timestamptz) = coalesce(p_after_at, 'infinity'::timestamptz)
      AND t.id > p_after_id))
  ORDER BY t.created_at DESC, t.id LIMIT least(greatest(coalesce(p_limit,50),1),201)
$$;

CREATE FUNCTION becomuna_auth.organization_supplier_transfers_page(p_organization uuid, p_limit integer, p_after_at timestamptz, p_after_id uuid, p_after_line uuid)
RETURNS TABLE(transfer_id uuid, order_id uuid, payable_id uuid, distributor_id uuid,
 course_version_id uuid, title text, transfer_reference text, amount numeric,
 reversed numeric, currency text, created_at timestamptz, cursor_line_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT st.id, po.id, st.payable_id, po.seller_organization_id, cv.id, cv.title,
   st.external_id, st.amount, st.reversed, st.currency, st.created_at, pl.id
 FROM supplier_transfers st
 JOIN seller_payout_accounts a ON a.id=st.payout_account_id
 JOIN payments p ON p.id=st.payment_id
 JOIN invoice_lines l ON l.invoice_id=p.invoice_id
 JOIN financial_obligations o ON o.id=l.obligation_id
 JOIN purchase_order_lines pl ON o.reference='purchase-line:'||pl.id::text
 JOIN purchase_orders po ON po.id=pl.order_id AND o.issuer_id=po.seller_organization_id
 JOIN course_versions cv ON cv.id=pl.curriculum_course_version_id
 WHERE a.organization_id=p_organization
   AND (becomuna_auth.actor_has_seller_finance(p_organization,'read_finance')
     OR becomuna_auth.actor_has_seller_finance(p_organization,'write_finance'))
 AND (p_after_id IS NULL OR
    coalesce(st.created_at, 'infinity'::timestamptz) < coalesce(p_after_at, 'infinity'::timestamptz)
    OR (coalesce(st.created_at, 'infinity'::timestamptz) = coalesce(p_after_at, 'infinity'::timestamptz)
      AND (st.id, pl.id) > (p_after_id, p_after_line)))
  ORDER BY st.created_at DESC, st.id, pl.id LIMIT least(greatest(coalesce(p_limit,50),1),201)
$$;

CREATE FUNCTION becomuna_auth.organization_purchase_disputes_page(p_organization uuid,p_limit integer,p_after_closed boolean,p_after_due timestamptz,p_after_opened timestamptz,p_after_id uuid,p_after_line uuid)
RETURNS TABLE(dispute_id uuid,order_id uuid,payment_id uuid,payment_reference text,
 amount numeric,currency text,reason text,state text,evidence_due_by timestamptz,
 opened_at timestamptz,closed_at timestamptz,updated_at timestamptz, cursor_line_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT d.id,po.id,p.id,p.external_id,d.amount,d.currency,d.reason,d.state,d.evidence_due_by,
  d.opened_at,d.closed_at,d.updated_at,pl.id
 FROM purchase_orders po
 JOIN purchase_order_lines pl ON pl.order_id=po.id
 JOIN financial_obligations o ON o.issuer_id=po.seller_organization_id
   AND o.reference='purchase-line:'||pl.id::text AND o.payer_person_id=po.buyer_person_id
 JOIN invoice_lines l ON l.obligation_id=o.id
 JOIN payments p ON p.invoice_id=l.invoice_id
 JOIN payment_disputes d ON d.payment_id=p.id
 WHERE po.seller_organization_id=p_organization AND po.buyer_person_id IS NOT NULL
   AND (becomuna_auth.actor_has_organization_permission(p_organization,'read_finance')
     OR becomuna_auth.actor_has_organization_permission(p_organization,'write_finance'))
 AND (p_after_id IS NULL OR
  ((d.closed_at IS NOT NULL)::integer, coalesce(d.evidence_due_by,'infinity'::timestamptz),
   -extract(epoch FROM d.opened_at), d.id, pl.id)
  > (p_after_closed::integer, coalesce(p_after_due,'infinity'::timestamptz),
     -extract(epoch FROM p_after_opened), p_after_id, p_after_line))
 ORDER BY (d.closed_at IS NULL) DESC, d.evidence_due_by NULLS LAST, d.opened_at DESC, d.id, pl.id
 LIMIT least(greatest(coalesce(p_limit,50),1),201)
$$;

CREATE FUNCTION becomuna_auth.list_site_launch_approvals_page(
  p_state text, p_limit integer, p_after_requested timestamptz, p_after_site uuid
) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
DECLARE wanted text := coalesce(p_state, 'pending'); capped integer := least(greatest(coalesce(p_limit, 50), 1), 201);
BEGIN
  IF NOT becomuna_auth.actor_has_permission('approve_site_launch') THEN
    RAISE EXCEPTION 'launch approval access denied' USING ERRCODE = 'insufficient_privilege';
  END IF;
  IF wanted NOT IN ('pending', 'approved', 'declined', 'all') THEN
    RAISE EXCEPTION 'invalid launch approval state' USING ERRCODE = '22023';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(item ORDER BY (item->>'requestedAt')::timestamptz ASC NULLS LAST, (item->>'siteId')::uuid)
    FROM (
      SELECT queued.item
      FROM (
        SELECT becomuna_auth.site_launch_approval_json(s.id) AS item
        FROM sites s
        WHERE EXISTS (
          SELECT 1 FROM qualification_applications a
          JOIN qualification_versions v ON v.id = a.version_id
          JOIN qualification_definitions d ON d.id = v.definition_id
          JOIN entity_refs r ON r.id = a.subject_id AND r.kind = 'site'
          WHERE r.site_id = s.id AND d.code = 'site-launch' AND d.owner_id = s.owner_id
            AND a.applicant_id = s.owner_id
            AND a.state IN ('submitted', 'in_review', 'decided')
        )
      ) queued
      WHERE (wanted = 'all' OR queued.item->>'state' = wanted
        OR (wanted = 'declined' AND queued.item->>'state' IN ('expired', 'withdrawn')))
        AND (p_after_site IS NULL OR
          (coalesce((queued.item->>'requestedAt')::timestamptz,'infinity'::timestamptz),
           (queued.item->>'siteId')::uuid)
          > (coalesce(p_after_requested,'infinity'::timestamptz), p_after_site))
      ORDER BY (queued.item->>'requestedAt')::timestamptz ASC NULLS LAST, (queued.item->>'siteId')::uuid
      LIMIT capped
    ) ordered
  ), '[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION
  becomuna_auth.organization_material_sales_page(uuid,integer,timestamptz,uuid,uuid),
  becomuna_auth.organization_tutoring_sales_page(uuid,integer,timestamptz,uuid,uuid),
  becomuna_auth.organization_purchase_payments_page(uuid,integer,timestamptz,uuid,uuid),
  becomuna_auth.organization_seller_transfers_page(uuid,integer,timestamptz,uuid),
  becomuna_auth.organization_supplier_transfers_page(uuid,integer,timestamptz,uuid,uuid),
  becomuna_auth.organization_purchase_disputes_page(uuid,integer,boolean,timestamptz,timestamptz,uuid,uuid),
  becomuna_auth.list_site_launch_approvals_page(text,integer,timestamptz,uuid)
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.organization_material_sales_page(uuid,integer,timestamptz,uuid,uuid),
  becomuna_auth.organization_tutoring_sales_page(uuid,integer,timestamptz,uuid,uuid),
  becomuna_auth.organization_purchase_payments_page(uuid,integer,timestamptz,uuid,uuid),
  becomuna_auth.organization_seller_transfers_page(uuid,integer,timestamptz,uuid),
  becomuna_auth.organization_supplier_transfers_page(uuid,integer,timestamptz,uuid,uuid),
  becomuna_auth.organization_purchase_disputes_page(uuid,integer,boolean,timestamptz,timestamptz,uuid,uuid),
  becomuna_auth.list_site_launch_approvals_page(text,integer,timestamptz,uuid)
TO becomuna_app;


-- Forward candidate. Enforce the capacity invariant on every transition that
-- consumes a seat; limits and admissions use the same deployment lock.
CREATE FUNCTION becomuna_auth.require_configured_admission_level(p_deployment uuid, p_level text, p_required boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('admission-levels:' || p_deployment::text, 0));
  IF EXISTS (SELECT 1 FROM admission_level_limits WHERE deployment_id = p_deployment)
     AND (p_required OR NULLIF(btrim(p_level),'') IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM admission_level_limits l
       WHERE l.deployment_id = p_deployment AND lower(l.level) = lower(btrim(p_level))) THEN
    RAISE EXCEPTION 'choose a configured grade or level' USING ERRCODE='check_violation';
  END IF;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.require_configured_admission_level(uuid,text,boolean) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.validate_application_level() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_deployment uuid;
BEGIN
  SELECT a.deployment_id INTO v_deployment FROM applications a WHERE a.id=NEW.application_id;
  PERFORM becomuna_auth.require_configured_admission_level(v_deployment, NEW.year_level, NEW.signed_at IS NOT NULL);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.validate_application_level() FROM PUBLIC,becomuna_app;
CREATE TRIGGER application_level_choice BEFORE INSERT OR UPDATE OF year_level,signed_at
ON public.application_details FOR EACH ROW EXECUTE FUNCTION becomuna_auth.validate_application_level();

-- Submitting a draft (including one entered by staff) requires a valid
-- configured level even if a client never called the details endpoint.
CREATE FUNCTION becomuna_auth.validate_application_submission_level() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_level text;
BEGIN
  IF NEW.state='submitted' AND (TG_OP='INSERT' OR OLD.state IS DISTINCT FROM NEW.state) THEN
    SELECT x.year_level INTO v_level FROM application_details x WHERE x.application_id=NEW.id;
    PERFORM becomuna_auth.require_configured_admission_level(NEW.deployment_id,v_level,true);
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.validate_application_submission_level() FROM PUBLIC,becomuna_app;
CREATE TRIGGER application_submission_level BEFORE INSERT OR UPDATE OF state
ON public.applications FOR EACH ROW EXECUTE FUNCTION becomuna_auth.validate_application_submission_level();

CREATE OR REPLACE FUNCTION becomuna_auth.enforce_admission_level_limit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_deployment uuid; v_person uuid; v_level text; v_seats integer; v_taken integer;
BEGIN
  -- Only transitions that consume a seat need to pass the capacity check.
  IF NOT (NEW.state='accepted' OR (NEW.state='pending' AND
      (NEW.expires_at IS NULL OR NEW.expires_at > now()))) THEN RETURN NEW; END IF;
  IF TG_OP='UPDATE' AND OLD.decision_id=NEW.decision_id AND
    (OLD.state='accepted' OR (OLD.state='pending' AND
      (OLD.expires_at IS NULL OR OLD.expires_at > now()))) THEN RETURN NEW; END IF;
  SELECT a.deployment_id,a.person_id,x.year_level INTO v_deployment,v_person,v_level
    FROM admission_decisions ad JOIN applications a ON a.id=ad.application_id
    LEFT JOIN application_details x ON x.application_id=a.id
    WHERE ad.id=NEW.decision_id;
  IF v_deployment IS NULL THEN RETURN NEW; END IF;
  -- Lock even when there currently are no configured levels, so a concurrent
  -- initial configuration cannot race offer creation.
  PERFORM pg_advisory_xact_lock(hashtextextended('admission-levels:' || v_deployment::text, 0));
  IF TG_OP='INSERT' AND EXISTS (SELECT 1 FROM admission_offers WHERE id=NEW.id) THEN RETURN NEW; END IF;
  PERFORM becomuna_auth.require_configured_admission_level(v_deployment,v_level,true);
  SELECT l.seats INTO v_seats FROM admission_level_limits l
    WHERE l.deployment_id=v_deployment AND lower(l.level)=lower(btrim(v_level));
  IF v_seats IS NULL THEN RETURN NEW; END IF;
  -- A learner already occupying this grade does not consume a second seat;
  -- exclude the current offer when reactivating an expired one.
  SELECT count(DISTINCT a.person_id)::integer INTO v_taken
    FROM applications a JOIN application_details x ON x.application_id=a.id
    JOIN admission_decisions ad ON ad.application_id=a.id AND ad.decision='admit'
    JOIN admission_offers o ON o.decision_id=ad.id
    WHERE a.deployment_id=v_deployment AND lower(btrim(x.year_level))=lower(btrim(v_level))
      AND a.person_id<>v_person AND o.id<>NEW.id
      AND (o.state='accepted' OR (o.state='pending' AND (o.expires_at IS NULL OR o.expires_at>now())))
      AND NOT EXISTS (SELECT 1 FROM enrollments e WHERE e.admission_offer_id=o.id AND e.state IN ('withdrawn','transferred','cancelled'));
  IF v_taken>=v_seats THEN
    RAISE EXCEPTION 'no seats are left for this grade or level' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER admission_offer_level_limit ON public.admission_offers;
CREATE TRIGGER admission_offer_level_limit BEFORE INSERT OR UPDATE OF state,expires_at,decision_id
ON public.admission_offers FOR EACH ROW EXECUTE FUNCTION becomuna_auth.enforce_admission_level_limit();

-- Keyset page, same authorization and order as the existing read.
CREATE FUNCTION becomuna_auth.learner_requests_page(
  p_class uuid, p_operation uuid, p_learner uuid, p_limit integer, p_after_open boolean, p_after_at timestamptz, p_after_id uuid
) RETURNS TABLE (
  request_id uuid, kind text, class_id uuid, class_title text, item_id uuid, item_title text, record_field text,
  learner_id uuid, learner_name text, requested_by_name text, message text, state text, reply text,
  created_at timestamptz, answered_at timestamptz, may_answer boolean, may_withdraw boolean
)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT r.id, r.kind, r.class_id, c.title, r.gradebook_item_id, gi.title, r.record_field,
         r.learner_id, l.given_name || ' ' || l.family_name, q.given_name || ' ' || q.family_name,
         r.message, r.state, r.reply, r.created_at, r.answered_at,
         r.state = 'open' AND a.answers AND NOT a.asks AND r.requested_by <> becomuna_auth.actor(),
         r.state = 'open' AND r.requested_by = becomuna_auth.actor()
    FROM learner_requests r
    JOIN persons l ON l.id = r.learner_id
    JOIN persons q ON q.id = r.requested_by
    LEFT JOIN classes c ON c.id = r.class_id
    LEFT JOIN gradebook_items gi ON gi.id = r.gradebook_item_id
    CROSS JOIN LATERAL (SELECT
      becomuna_auth.may_answer_learner_request(r.kind, r.operation_id, r.class_id) AS answers,
      becomuna_auth.may_request_for_learner(r.kind, r.learner_id, r.operation_id) AS asks) a
   WHERE num_nonnulls(p_class, p_operation, p_learner) >= 1
     AND (p_class IS NULL OR r.class_id = p_class)
     AND (p_operation IS NULL OR (r.operation_id = p_operation AND r.kind = 'record_correction'))
     AND (p_learner IS NULL OR r.learner_id = p_learner)
     AND (a.answers OR a.asks)
      AND (p_after_id IS NULL OR
        (r.state = 'open') < p_after_open OR
        ((r.state = 'open') = p_after_open AND (r.created_at < p_after_at OR
          (r.created_at = p_after_at AND r.id > p_after_id))))
   ORDER BY (r.state = 'open') DESC, r.created_at DESC, r.id
   LIMIT LEAST(GREATEST(COALESCE(p_limit, 100), 1), 201)
$$;

REVOKE ALL ON FUNCTION becomuna_auth.learner_requests_page(uuid,uuid,uuid,integer,boolean,timestamptz,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.learner_requests_page(uuid,uuid,uuid,integer,boolean,timestamptz,uuid) TO becomuna_app;

-- Version token for all editable fields in this lesson. A writer must compare
-- under the same course-version lock the existing write command takes.
CREATE FUNCTION becomuna_auth.lesson_content_revision(p_lesson uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT md5(jsonb_build_array(g.body,COALESCE((
    SELECT jsonb_agg(jsonb_build_array(a.id,a.configuration->>'instructions') ORDER BY a.id)
    FROM activities a WHERE a.lesson_id=l.id
  ),'[]'::jsonb))::text)
  FROM lessons l LEFT JOIN lesson_teacher_guides g ON g.lesson_id=l.id WHERE l.id=p_lesson
$$;
REVOKE ALL ON FUNCTION becomuna_auth.lesson_content_revision(uuid) FROM PUBLIC,becomuna_app;

CREATE FUNCTION becomuna_auth.course_lesson_content_with_revision(p_course_version uuid)
RETURNS TABLE (unit_title text,lesson_id uuid,lesson_title text,teacher_guide text,
  activity_id uuid,activity_title text,activity_kind text,instructions text,editable boolean,revision text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT c.*,becomuna_auth.lesson_content_revision(c.lesson_id)
 FROM becomuna_auth.course_lesson_content(p_course_version) c
$$;
REVOKE ALL ON FUNCTION becomuna_auth.course_lesson_content_with_revision(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.course_lesson_content_with_revision(uuid) TO becomuna_app;

CREATE FUNCTION becomuna_auth.write_lesson_content_checked(
  p_session uuid,p_digest text,p_lesson uuid,p_guide text,p_activities uuid[],p_instructions text[],p_revision text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE v_version uuid;
BEGIN
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  SELECT u.course_version_id INTO v_version FROM lessons l JOIN course_units u ON u.id=l.unit_id WHERE l.id=p_lesson;
  IF v_version IS NULL OR NOT becomuna_auth.may_write_course(v_version) THEN
    RAISE EXCEPTION 'course access denied' USING ERRCODE='insufficient_privilege';
  END IF;
  PERFORM 1 FROM course_versions WHERE id=v_version FOR UPDATE;
  IF NOT becomuna_auth.course_version_editable(v_version) THEN
    RAISE EXCEPTION 'an approved or published course cannot change' USING ERRCODE='check_violation';
  END IF;
  IF p_revision IS NULL OR p_revision IS DISTINCT FROM becomuna_auth.lesson_content_revision(p_lesson) THEN
    RAISE EXCEPTION 'lesson content revision conflict' USING ERRCODE='unique_violation';
  END IF;
  IF cardinality(p_activities) IS DISTINCT FROM (SELECT count(DISTINCT x)::integer FROM unnest(p_activities) x) THEN
    RAISE EXCEPTION 'each activity must be named once' USING ERRCODE='check_violation';
  END IF;
  RETURN becomuna_auth.write_lesson_content(p_session,p_digest,p_lesson,p_guide,p_activities,p_instructions);
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.write_lesson_content_checked(uuid,text,uuid,text,uuid[],text[],text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.write_lesson_content_checked(uuid,text,uuid,text,uuid[],text[],text) TO becomuna_app;
-- The protected checked entry point is now the only application write.
REVOKE EXECUTE ON FUNCTION becomuna_auth.write_lesson_content(uuid,text,uuid,text,uuid[],text[]) FROM becomuna_app;

