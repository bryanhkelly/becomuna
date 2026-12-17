-- Commerce seat check (WS-COMMERCE). Before a buyer is sent to payment,
-- Commerce checks that the deployment still has room in at least one of its
-- open Classes, counting pending and active enrollments and current seat
-- holds as class_enrollments_capacity does. A deployment with no scheduled
-- Class, or with any Class without a capacity, is open. This is a check, not a
-- hold: enrollment still enforces capacity, and a paid learner who finds no
-- seat is refunded by finance.
CREATE FUNCTION becomuna_auth.deployment_open_seat(p_deployment uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT NOT EXISTS(SELECT 1 FROM classes c
     WHERE c.deployment_id=p_deployment AND c.state IN ('planned','active'))
   OR EXISTS(SELECT 1 FROM classes c
     WHERE c.deployment_id=p_deployment AND c.state IN ('planned','active')
       AND (c.capacity IS NULL
         OR (SELECT count(*) FROM class_enrollments e
             WHERE e.class_id=c.id AND e.state IN ('pending','active'))
            + held_seats(c.id, now()) < c.capacity))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.deployment_open_seat(uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.deployment_has_open_seat(p_deployment uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT becomuna_auth.can_see_deployment(p_deployment)
   AND becomuna_auth.deployment_open_seat(p_deployment)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.deployment_has_open_seat(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.deployment_has_open_seat(uuid) TO becomuna_app;

-- Checkout asks the same question for an order: every open line's offering
-- version must have an active deployment with an open seat. Owning the order
-- is enough to ask; catalog visibility was checked when it was submitted. Only the buyer
-- may ask about their own order; anyone else gets NULL and the purchase
-- commands give their usual answer.
CREATE FUNCTION becomuna_auth.purchase_order_has_open_seat(p_order uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM purchase_orders po
     WHERE po.id=p_order AND po.buyer_person_id=becomuna_auth.actor()) THEN NULL
   ELSE NOT EXISTS(SELECT 1 FROM purchase_order_lines pl
     WHERE pl.order_id=p_order AND pl.state='open'
       AND NOT EXISTS(SELECT 1 FROM deployments d
         WHERE d.offering_version_id=pl.offering_version_id AND d.state='active'
           AND becomuna_auth.deployment_open_seat(d.id))) END
$$;
REVOKE ALL ON FUNCTION becomuna_auth.purchase_order_has_open_seat(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.purchase_order_has_open_seat(uuid) TO becomuna_app;
