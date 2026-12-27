-- An organization sells a downloadable file to learners and families. The file
-- is an offering, so its price, order, checkout, invoice, refund and payout are
-- the ones that exist. It is never deployed and never listed as a program.
CREATE TABLE public.material_listings (
  id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  offering_version_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  asset_id uuid NOT NULL,
  file_name text NOT NULL,
  created_by uuid NOT NULL,
  withdrawn_at timestamptz,
  CONSTRAINT material_listings_pkey PRIMARY KEY (id),
  CONSTRAINT material_listings_offering_version_id_key UNIQUE (offering_version_id),
  CONSTRAINT material_listings_offering_version_id_fkey FOREIGN KEY (offering_version_id) REFERENCES public.offering_versions(id),
  CONSTRAINT material_listings_operation_id_fkey FOREIGN KEY (operation_id) REFERENCES public.operations(id),
  CONSTRAINT material_listings_asset_id_fkey FOREIGN KEY (asset_id) REFERENCES public.assets(id),
  CONSTRAINT material_listings_created_by_fkey FOREIGN KEY (created_by) REFERENCES public.persons(id),
  CONSTRAINT material_listings_file_name CHECK (length(btrim(file_name)) BETWEEN 1 AND 200)
);
CREATE INDEX material_listings_operation ON public.material_listings (operation_id, id);
REVOKE ALL ON public.material_listings FROM PUBLIC, becomuna_app;
CREATE TRIGGER material_listings_learner_asset BEFORE INSERT ON public.material_listings
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.reject_learner_asset_reuse();

CREATE TABLE public.material_downloads (
  id uuid NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  entitlement_id uuid NOT NULL,
  person_id uuid NOT NULL,
  CONSTRAINT material_downloads_pkey PRIMARY KEY (id),
  CONSTRAINT material_downloads_entitlement_id_fkey FOREIGN KEY (entitlement_id) REFERENCES public.entitlements(id),
  CONSTRAINT material_downloads_person_id_fkey FOREIGN KEY (person_id) REFERENCES public.persons(id)
);
CREATE INDEX material_downloads_entitlement ON public.material_downloads (entitlement_id);
REVOKE ALL ON public.material_downloads FROM PUBLIC, becomuna_app;

-- An offering sold on its own is not a program place, so program lists leave it out.
CREATE FUNCTION becomuna_auth.sold_alone(p_version uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM material_listings m WHERE m.offering_version_id = p_version)
$$;
REVOKE ALL ON FUNCTION becomuna_auth.sold_alone(uuid) FROM PUBLIC;

-- Listing sets a price, so it needs the catalog and finance permissions.
CREATE FUNCTION becomuna_auth.publish_material(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid, p_material uuid, p_program uuid,
  p_program_version uuid, p_offering uuid, p_offering_version uuid, p_price uuid, p_asset uuid,
  p_title text, p_description text, p_file_name text, p_amount numeric, p_currency text
) RETURNS TABLE(material_id uuid, price_id uuid)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid; prior material_listings%ROWTYPE;
BEGIN
  v_actor := becomuna_auth.require_operation_actor(p_session, p_digest, p_operation, NULL, NULL, 'write_catalog');
  IF NOT EXISTS (SELECT 1 FROM operations o WHERE o.id = p_operation AND o.operator_id = p_organization)
     OR NOT EXISTS (
       SELECT 1 FROM assets a JOIN file_upload_intents f ON f.activated_asset_id = a.id
       WHERE a.id = p_asset AND a.owner_id = p_organization AND f.organization_id = a.owner_id
         AND f.operation_id = p_operation AND f.state = 'verified' AND f.activated_at IS NOT NULL
         AND f.sha256 = a.digest AND f.recipient_id IS NULL AND f.assignment_revision_id IS NULL) THEN
    RAISE EXCEPTION 'material file unavailable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  PERFORM becomuna_auth.publish_offering(p_session, p_digest, p_operation, p_program, p_program_version, p_offering,
    p_offering_version, btrim(p_title), btrim(p_title), btrim(p_description), 1, false);
  PERFORM becomuna_auth.publish_offering_price(p_session, p_digest, p_organization, p_offering_version, p_price,
    p_amount, p_currency, NULL);
  SELECT * INTO prior FROM material_listings m WHERE m.id = p_material;
  IF FOUND THEN
    IF prior.offering_version_id IS DISTINCT FROM p_offering_version OR prior.asset_id IS DISTINCT FROM p_asset
       OR prior.file_name IS DISTINCT FROM btrim(p_file_name) THEN
      RAISE EXCEPTION 'payload conflict' USING ERRCODE = 'unique_violation';
    END IF;
  ELSE
    INSERT INTO material_listings(id, offering_version_id, operation_id, asset_id, file_name, created_by)
    VALUES (p_material, p_offering_version, p_operation, p_asset, btrim(p_file_name), v_actor);
  END IF;
  RETURN QUERY SELECT p_material, p_price;
END $$;

-- Stops new sales. People who have it keep it.
CREATE FUNCTION becomuna_auth.withdraw_material(p_session uuid, p_digest text, p_organization uuid, p_material uuid)
RETURNS TABLE(material_id uuid, withdrawn_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v material_listings%ROWTYPE;
BEGIN
  SELECT m.* INTO v FROM material_listings m JOIN operations o ON o.id = m.operation_id
  WHERE m.id = p_material AND o.operator_id = p_organization FOR UPDATE OF m;
  PERFORM becomuna_auth.require_operation_actor(p_session, p_digest, v.operation_id, NULL, NULL, 'write_catalog');
  IF v.withdrawn_at IS NULL THEN
    UPDATE material_listings m SET withdrawn_at = clock_timestamp() WHERE m.id = p_material RETURNING m.* INTO v;
    UPDATE offerings o SET status = 'withdrawn' FROM offering_versions ov
    WHERE ov.id = v.offering_version_id AND o.id = ov.offering_id;
  END IF;
  RETURN QUERY SELECT v.id, v.withdrawn_at;
END $$;

CREATE FUNCTION becomuna_auth.list_organization_materials(
  p_session uuid, p_digest text, p_organization uuid, p_limit integer, p_after uuid
) RETURNS TABLE(material_id uuid, offering_version_id uuid, title text, file_name text, amount numeric, currency text,
  sold bigint, created_at timestamptz, withdrawn_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
BEGIN
  PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
  PERFORM becomuna_auth.require_command_actor(p_session, p_digest);
  IF NOT (becomuna_auth.actor_has_organization_permission(p_organization, 'write_catalog')
    OR becomuna_auth.actor_has_organization_permission(p_organization, 'manage_organization')
    OR becomuna_auth.actor_has_organization_permission(p_organization, 'read_finance')) THEN
    RAISE EXCEPTION 'materials not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY
  SELECT m.id, m.offering_version_id, off.title, m.file_name, price.amount, price.currency,
    (SELECT count(*) FROM purchase_order_lines pl WHERE pl.offering_version_id = m.offering_version_id AND pl.state = 'fulfilled'),
    m.created_at, m.withdrawn_at
  FROM material_listings m
  JOIN operations o ON o.id = m.operation_id AND o.operator_id = p_organization
  JOIN offering_versions ov ON ov.id = m.offering_version_id
  JOIN offerings off ON off.id = ov.offering_id
  LEFT JOIN LATERAL (SELECT p.amount, p.currency FROM prices p WHERE p.offering_version_id = ov.id
    AND p.valid_from <= now() AND (p.valid_to IS NULL OR p.valid_to > now()) ORDER BY p.valid_from DESC, p.id LIMIT 1) price ON true
  WHERE p_after IS NULL OR m.id > p_after
  ORDER BY m.id LIMIT greatest(1, least(coalesce(p_limit, 50), 101));
END $$;

-- The children this guardian may buy one operation's materials for.
CREATE FUNCTION becomuna_auth.material_dependents(p_guardian uuid, p_operation uuid)
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT DISTINCT g.dependent_id FROM guardian_authorities g JOIN enrollments e ON e.person_id = g.dependent_id
  JOIN deployments d ON d.id = e.deployment_id AND d.operation_id = p_operation
  WHERE g.guardian_id = p_guardian AND g.revoked_at IS NULL AND g.valid_from <= now()
    AND (g.valid_to IS NULL OR g.valid_to > now()) AND g.scope @> '{"purchase":true}'::jsonb
    AND e.state IN ('pending', 'active', 'completed')
$$;
REVOKE ALL ON FUNCTION becomuna_auth.material_dependents(uuid, uuid) FROM PUBLIC;

-- Who can see an organization's materials: whoever can see one of its programs,
-- and a guardian who may buy for a learner there.
CREATE FUNCTION becomuna_auth.sees_operation_materials(p_operation uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM deployments d WHERE d.operation_id = p_operation AND becomuna_auth.can_see_deployment(d.id))
    OR EXISTS (SELECT 1 FROM becomuna_auth.material_dependents(becomuna_auth.actor(), p_operation))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.sees_operation_materials(uuid) FROM PUBLIC;

-- A learner buys alone only when known to be 18. Staff, and people who do not learn there, may buy.
CREATE FUNCTION becomuna_auth.buys_materials_alone(p_organization uuid, p_person uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT becomuna_auth.private_message_adult(p_organization, p_person)
    OR NOT EXISTS (
      SELECT 1 FROM enrollments e JOIN deployments d ON d.id = e.deployment_id
      JOIN operations o ON o.id = d.operation_id WHERE e.person_id = p_person AND o.operator_id = p_organization)
       AND NOT EXISTS (
      SELECT 1 FROM person_operation_profiles x WHERE x.person_id = p_person
        AND x.birth_date > current_date - interval '18 years')
$$;
REVOKE ALL ON FUNCTION becomuna_auth.buys_materials_alone(uuid, uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.list_materials(p_session uuid, p_digest text, p_limit integer, p_after uuid)
RETURNS TABLE(material_id uuid, title text, description text, seller_name text, price_id uuid, amount numeric,
  currency text, can_buy_for_self boolean, owned boolean, children jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY
  SELECT m.id, off.title, pv.description, org.name, price.id, price.amount, price.currency,
    becomuna_auth.buys_materials_alone(org.id, v_actor),
    EXISTS (SELECT 1 FROM entitlements e WHERE e.offering_version_id = ov.id AND e.person_id = v_actor AND e.state = 'active'),
    coalesce((SELECT jsonb_agg(jsonb_build_object('personId', p.id, 'name', concat_ws(' ', p.given_name, p.family_name)) ORDER BY p.given_name, p.id)
      FROM becomuna_auth.material_dependents(v_actor, m.operation_id) child(id) JOIN persons p ON p.id = child.id
      WHERE NOT EXISTS (SELECT 1 FROM entitlements e WHERE e.offering_version_id = ov.id AND e.person_id = p.id AND e.state = 'active')), '[]'::jsonb)
  FROM material_listings m
  JOIN operations o ON o.id = m.operation_id AND o.status = 'active'
  JOIN organizations org ON org.id = o.operator_id AND org.status = 'active'
  JOIN offering_versions ov ON ov.id = m.offering_version_id AND ov.state = 'published'
  JOIN offerings off ON off.id = ov.offering_id AND off.status = 'available'
  JOIN program_versions pv ON pv.id = ov.program_version_id
  JOIN LATERAL (SELECT p.id, p.amount, p.currency FROM prices p WHERE p.offering_version_id = ov.id
    AND p.valid_from <= now() AND (p.valid_to IS NULL OR p.valid_to > now()) ORDER BY p.valid_from DESC, p.id LIMIT 1) price ON true
  WHERE m.withdrawn_at IS NULL AND (p_after IS NULL OR m.id > p_after)
    AND becomuna_auth.sees_operation_materials(m.operation_id)
  ORDER BY m.id LIMIT greatest(1, least(coalesce(p_limit, 50), 101));
END $$;

-- Orders one thing sold on its own, for the buyer or a child they may buy for. A repeat returns the first order.
CREATE FUNCTION becomuna_auth.place_family_order(
  p_actor uuid, p_operation uuid, p_version uuid, p_price uuid, p_beneficiary uuid, p_once boolean, p_order uuid, p_line uuid, p_request uuid
) RETURNS TABLE(order_id uuid, line_id uuid, offering_version_id uuid, price_id uuid, currency text, unit_amount numeric, quantity integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE
  v_for uuid := coalesce(p_beneficiary, p_actor);
  v_order purchase_orders%ROWTYPE; v_line purchase_order_lines%ROWTYPE; v_price prices%ROWTYPE; v_seller uuid;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('family-order:' || p_request::text, 0));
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
REVOKE ALL ON FUNCTION becomuna_auth.place_family_order(uuid, uuid, uuid, uuid, uuid, boolean, uuid, uuid, uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.submit_material_purchase(
  p_session uuid, p_digest text, p_material uuid, p_price uuid, p_beneficiary uuid, p_order uuid, p_line uuid, p_request uuid
) RETURNS TABLE(order_id uuid, line_id uuid, offering_version_id uuid, price_id uuid, currency text, unit_amount numeric, quantity integer, state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); m material_listings%ROWTYPE;
BEGIN
  SELECT * INTO m FROM material_listings WHERE id = p_material FOR SHARE;
  -- A withdrawn file is not sold, but a repeated order for it still returns the first one.
  IF m.id IS NULL OR (m.withdrawn_at IS NOT NULL AND NOT EXISTS (SELECT 1 FROM purchase_orders o WHERE o.request_key = p_request)) THEN
    RAISE EXCEPTION 'purchase not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN QUERY SELECT * FROM becomuna_auth.place_family_order(v_actor, m.operation_id, m.offering_version_id, p_price,
    p_beneficiary, true, p_order, p_line, p_request);
END $$;

-- What the person has, or bought for someone and still has authority over. Refunding ends it.
CREATE FUNCTION becomuna_auth.accessible_materials(p_person uuid)
RETURNS TABLE(material_id uuid, entitlement_id uuid, beneficiary_id uuid, asset_id uuid, file_name text, title text, received_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT m.id, e.id, e.person_id, m.asset_id, m.file_name, off.title, e.valid_from
  FROM entitlements e
  JOIN material_listings m ON m.offering_version_id = e.offering_version_id
  JOIN offering_versions ov ON ov.id = m.offering_version_id
  JOIN offerings off ON off.id = ov.offering_id
  JOIN purchase_fulfillments f ON f.entitlement_id = e.id AND f.state = 'active'
  JOIN purchase_order_lines pl ON pl.id = f.line_id
  JOIN purchase_orders po ON po.id = pl.order_id
  WHERE e.state = 'active' AND e.valid_from <= now() AND (e.valid_to IS NULL OR e.valid_to > now())
    AND (e.person_id = p_person OR (po.buyer_person_id = p_person AND EXISTS (
      SELECT 1 FROM guardian_authorities g WHERE g.guardian_id = p_person AND g.dependent_id = e.person_id
        AND g.revoked_at IS NULL AND g.valid_from <= now() AND (g.valid_to IS NULL OR g.valid_to > now()))))
$$;
REVOKE ALL ON FUNCTION becomuna_auth.accessible_materials(uuid) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.list_my_materials(p_session uuid, p_digest text, p_limit integer, p_after uuid)
RETURNS TABLE(entitlement_id uuid, material_id uuid, title text, file_name text, for_name text, received_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest);
BEGIN
  RETURN QUERY
  SELECT a.entitlement_id, a.material_id, a.title, a.file_name,
    CASE WHEN a.beneficiary_id <> v_actor THEN btrim(p.given_name || ' ' || p.family_name) END, a.received_at
  FROM becomuna_auth.accessible_materials(v_actor) a JOIN persons p ON p.id = a.beneficiary_id
  WHERE p_after IS NULL OR a.entitlement_id > p_after
  ORDER BY a.entitlement_id LIMIT greatest(1, least(coalesce(p_limit, 50), 101));
END $$;

CREATE FUNCTION becomuna_auth.download_material(p_session uuid, p_digest text, p_entitlement uuid)
RETURNS TABLE(asset_id uuid, organization_id uuid, content_type text, byte_size integer, sha256 text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column
DECLARE v_actor uuid := becomuna_auth.require_command_actor(p_session, p_digest); v_asset uuid;
BEGIN
  SELECT a.asset_id INTO v_asset FROM becomuna_auth.accessible_materials(v_actor) a WHERE a.entitlement_id = p_entitlement;
  IF v_asset IS NULL THEN
    RAISE EXCEPTION 'material not authorized' USING ERRCODE = 'insufficient_privilege';
  END IF;
  INSERT INTO material_downloads(id, entitlement_id, person_id) VALUES (gen_random_uuid(), p_entitlement, v_actor);
  RETURN QUERY SELECT f.id, f.organization_id, f.content_type, f.byte_size, f.sha256
  FROM file_upload_intents f JOIN assets s ON s.id = f.activated_asset_id AND s.digest = f.sha256 AND s.owner_id = f.organization_id
  WHERE f.activated_asset_id = v_asset AND f.state = 'verified';
END $$;

-- For the seller: what an online sale was, and when its file was first downloaded.
CREATE FUNCTION becomuna_auth.organization_material_sales(p_organization uuid, p_limit integer)
RETURNS TABLE(order_id uuid, title text, first_downloaded_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
  SELECT po.id, off.title, (SELECT min(x.created_at) FROM purchase_fulfillments f
    JOIN material_downloads x ON x.entitlement_id = f.entitlement_id WHERE f.line_id = pl.id)
  FROM purchase_orders po JOIN purchase_order_lines pl ON pl.order_id = po.id
  JOIN material_listings m ON m.offering_version_id = pl.offering_version_id
  JOIN offering_versions ov ON ov.id = m.offering_version_id JOIN offerings off ON off.id = ov.offering_id
  WHERE po.seller_organization_id = p_organization AND pl.state IN ('fulfilled', 'refunded')
    AND (becomuna_auth.actor_has_organization_permission(p_organization, 'read_finance')
      OR becomuna_auth.actor_has_organization_permission(p_organization, 'write_finance'))
  ORDER BY po.created_at DESC, po.id LIMIT greatest(1, least(coalesce(p_limit, 50), 200))
$$;

DO $$ DECLARE f regprocedure; BEGIN
  FOR f IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'becomuna_auth' AND p.proname IN ('publish_material', 'withdraw_material', 'list_organization_materials',
      'list_materials', 'submit_material_purchase', 'list_my_materials', 'download_material', 'organization_material_sales')
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO becomuna_app', f);
  END LOOP;
END $$;

-- The reads that list programs and offerings leave materials out.
CREATE OR REPLACE FUNCTION becomuna_auth.visible_programs(p_limit integer, p_after uuid)
 RETURNS TABLE(id uuid, title text, status text, publisher_id uuid)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT p.id, p.title, p.status, p.publisher_id
  FROM programs p
  WHERE (p_after IS NULL OR p.id > p_after)
    AND NOT EXISTS (SELECT 1 FROM public.offerings mo JOIN public.offering_versions mv ON mv.offering_id = mo.id
      WHERE mo.program_id = p.id AND becomuna_auth.sold_alone(mv.id))
    AND (
      EXISTS (
        SELECT 1 FROM operations o
        WHERE o.operator_id = p.publisher_id AND (
          becomuna_auth.has_role_permission(o.id, NULL, NULL, 'read_catalog')
          OR becomuna_auth.has_role_permission(o.id, NULL, NULL, 'write_catalog')
        )
      )
      OR EXISTS (
        SELECT 1 FROM offerings off
        JOIN offering_versions ov ON ov.offering_id = off.id
        JOIN deployments d ON d.offering_version_id = ov.id
        JOIN enrollments e ON e.deployment_id = d.id
        WHERE off.program_id = p.id AND e.person_id = becomuna_auth.actor()
          AND e.state IN ('pending', 'active', 'completed', 'withdrawn')
      )
    )
  ORDER BY p.id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 100));
$function$;

CREATE OR REPLACE FUNCTION becomuna_auth.visible_offerings(p_limit integer, p_after uuid)
 RETURNS TABLE(offering_id uuid, offering_version_id uuid, program_id uuid, title text, status text, version_state text, revision integer, credit_eligible boolean)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
  SELECT off.id, ov.id, off.program_id, off.title, off.status, ov.state, ov.revision,
         COALESCE((ov.configuration->>'creditEligible')::boolean, false)
  FROM offerings off
  JOIN offering_versions ov ON ov.offering_id = off.id
  JOIN programs p ON p.id = off.program_id
  WHERE ov.state = 'published' AND off.status = 'available'
    AND (p_after IS NULL OR ov.id > p_after)
    AND NOT becomuna_auth.sold_alone(ov.id)
    AND (
      EXISTS (
        SELECT 1 FROM operations o
        WHERE o.operator_id = p.publisher_id AND (
          becomuna_auth.has_role_permission(o.id, NULL, NULL, 'read_catalog')
          OR becomuna_auth.has_role_permission(o.id, NULL, NULL, 'write_catalog')
        )
      )
      OR EXISTS (
        SELECT 1 FROM deployments d
        JOIN enrollments e ON e.deployment_id = d.id
        WHERE d.offering_version_id = ov.id AND e.person_id = becomuna_auth.actor()
      )
    )
  ORDER BY ov.id
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 50), 100));
$function$;

CREATE OR REPLACE FUNCTION becomuna_auth.search_directory_page(p_session uuid, p_digest text, p_organization uuid, p_query text, p_limit integer DEFAULT 50, p_after_rank integer DEFAULT NULL::integer, p_after_kind text DEFAULT NULL::text, p_after_id uuid DEFAULT NULL::uuid)
 RETURNS TABLE(kind text, id uuid, title text, relevance integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE q tsquery; v_query text; v_actor uuid;
BEGIN
 v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_directory(p_organization);
 v_query:=btrim(p_query);
 IF v_query IS NULL OR length(v_query) NOT BETWEEN 2 AND 80
    OR v_query ~ '[[:cntrl:]]' OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 101
    OR num_nonnulls(p_after_rank,p_after_kind,p_after_id) NOT IN (0,3)
    OR p_after_rank<0 OR p_after_kind NOT IN ('operation','site','tag','person','program','class') THEN
   RAISE EXCEPTION 'invalid directory search page' USING ERRCODE='22023';
 END IF;
 q:=plainto_tsquery('simple'::regconfig,v_query);
 IF numnode(q)=0 THEN RETURN; END IF;
 RETURN QUERY
 WITH visible AS (
   SELECT 'operation'::text AS resource_kind,o.id AS resource_id,o.name AS resource_title,
     ts_rank(to_tsvector('simple'::regconfig,o.name),q) AS rank
   FROM public.operations o
   JOIN public.entity_refs r ON r.operation_id=o.id AND r.kind='operation'
   WHERE o.operator_id=p_organization AND to_tsvector('simple'::regconfig,o.name) @@ q
     AND becomuna_auth.actor_reads_scope(r.id)
   UNION ALL
   SELECT 'site',s.id,s.name,ts_rank(to_tsvector('simple'::regconfig,s.name),q)
   FROM public.sites s
   JOIN public.entity_refs r ON r.site_id=s.id AND r.kind='site'
   WHERE s.owner_id=p_organization AND to_tsvector('simple'::regconfig,s.name) @@ q
     AND becomuna_auth.actor_reads_scope(r.id)
   UNION ALL
   SELECT 'tag',t.id,t.label,ts_rank(to_tsvector('simple'::regconfig,t.label),q)
   FROM public.tags t
   WHERE t.owner_id=p_organization AND to_tsvector('simple'::regconfig,t.label) @@ q
   UNION ALL
   SELECT 'person',p.id,p.given_name || ' ' || p.family_name,
     ts_rank(to_tsvector('simple'::regconfig,p.given_name || ' ' || p.family_name || ' ' || coalesce(p.preferred_name,'')),q)
   FROM public.persons p
   WHERE to_tsvector('simple'::regconfig,p.given_name || ' ' || p.family_name || ' ' || coalesce(p.preferred_name,'')) @@ q
     AND (EXISTS (SELECT 1 FROM public.role_assignments ra WHERE ra.person_id=p.id
       AND becomuna_auth.organization_of_ref(ra.scope_id)=p_organization
       AND becomuna_auth.actor_reads_scope(ra.scope_id) AND ra.revoked_at IS NULL
       AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now()))
       OR p.id IN (SELECT e.person_id FROM becomuna_auth.enrolled_learners(p_organization) e
         WHERE e.state='enrolled'))
   UNION ALL
   SELECT 'program',p.id,p.title,ts_rank(to_tsvector('simple'::regconfig,p.title),q)
   FROM public.programs p
   WHERE p.publisher_id=p_organization AND to_tsvector('simple'::regconfig,p.title) @@ q
     AND NOT EXISTS (SELECT 1 FROM public.offerings mo JOIN public.offering_versions mv ON mv.offering_id = mo.id
      WHERE mo.program_id = p.id AND becomuna_auth.sold_alone(mv.id))
     AND (EXISTS(SELECT 1 FROM public.operations o WHERE o.operator_id=p.publisher_id
       AND (becomuna_auth.has_role_permission(o.id,NULL,NULL,'read_catalog')
         OR becomuna_auth.has_role_permission(o.id,NULL,NULL,'write_catalog')))
       OR EXISTS(SELECT 1 FROM public.offerings off JOIN public.offering_versions ov ON ov.offering_id=off.id
         JOIN public.deployments d ON d.offering_version_id=ov.id JOIN public.enrollments e ON e.deployment_id=d.id
         WHERE off.program_id=p.id AND e.person_id=v_actor AND e.state IN ('pending','active','completed','withdrawn')))
   UNION ALL
   SELECT 'class',c.id,c.title,ts_rank(to_tsvector('simple'::regconfig,c.title),q)
   FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id
   JOIN public.operations o ON o.id=d.operation_id
   WHERE o.operator_id=p_organization AND to_tsvector('simple'::regconfig,c.title) @@ q
     AND (EXISTS(SELECT 1 FROM public.class_enrollments ce WHERE ce.class_id=c.id AND ce.person_id=v_actor)
       OR EXISTS(SELECT 1 FROM public.class_staff_assignments ca WHERE ca.class_id=c.id AND ca.person_id=v_actor
         AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now()))
       OR EXISTS(SELECT 1 FROM public.class_sessions cs JOIN public.session_staff ss ON ss.session_id=cs.id
         WHERE cs.class_id=c.id AND ss.person_id=v_actor))
 ), ranked AS (
   SELECT DISTINCT v.resource_kind,v.resource_id,v.resource_title,
     round(v.rank::numeric*1000000)::integer
       + CASE WHEN lower(v.resource_title)=lower(v_query) THEN 1000000 ELSE 0 END AS score
   FROM visible v
 )
 SELECT r.resource_kind,r.resource_id,r.resource_title,r.score
 FROM ranked r
 WHERE p_after_rank IS NULL OR r.score<p_after_rank
    OR (r.score=p_after_rank AND (r.resource_kind,r.resource_id)>(p_after_kind,p_after_id))
 ORDER BY r.score DESC,r.resource_kind,r.resource_id LIMIT p_limit;
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.launch_setup_progress(p_organization uuid, p_operation uuid, p_site uuid, p_launch uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
BEGIN
  PERFORM becomuna_auth.launch_workspace_scope(p_organization,p_operation,p_site,p_launch);
  RETURN jsonb_build_object(
    'websites',(
      SELECT count(DISTINCT w.id)::integer FROM websites w
      JOIN website_bindings b ON b.website_id=w.id
      JOIN entity_refs er ON er.id=b.entity_id AND er.site_id=p_site),
    'publishedWebsites',(
      SELECT count(DISTINCT w.id)::integer FROM websites w
      JOIN website_bindings b ON b.website_id=w.id
      JOIN entity_refs er ON er.id=b.entity_id AND er.site_id=p_site
      WHERE EXISTS (SELECT 1 FROM website_publications p
        WHERE p.website_id=w.id AND p.withdrawn_at IS NULL)),
    'invitationsSent',(
      SELECT count(*)::integer FROM native_access_invitations i
      WHERE i.organization_id=p_organization AND i.revoked_at IS NULL AND i.withdrawn_at IS NULL),
    'invitationsAccepted',(
      SELECT count(*)::integer FROM native_access_invitations i
      WHERE i.organization_id=p_organization AND i.accepted_at IS NOT NULL),
    'programs',(
      SELECT count(*)::integer FROM programs p
      WHERE p.publisher_id=p_organization AND p.status<>'retired'
        AND NOT EXISTS (SELECT 1 FROM public.offerings mo JOIN public.offering_versions mv ON mv.offering_id = mo.id
      WHERE mo.program_id = p.id AND becomuna_auth.sold_alone(mv.id))),
    'classes',(
      SELECT count(*)::integer FROM classes c JOIN deployments d ON d.id=c.deployment_id
      WHERE d.operation_id=p_operation AND c.state<>'cancelled')
  );
END $function$;

CREATE OR REPLACE FUNCTION becomuna_auth.purchase_order_has_open_seat(p_order uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM purchase_orders po
     WHERE po.id=p_order AND po.buyer_person_id=becomuna_auth.actor()) THEN NULL
   ELSE NOT EXISTS(SELECT 1 FROM purchase_order_lines pl
     WHERE pl.order_id=p_order AND pl.state='open'
       AND NOT becomuna_auth.sold_alone(pl.offering_version_id)
       AND NOT EXISTS(SELECT 1 FROM deployments d
         WHERE d.offering_version_id=pl.offering_version_id AND d.state='active'
           AND becomuna_auth.deployment_open_seat(d.id))) END
$function$;

CREATE OR REPLACE FUNCTION becomuna_auth.my_entitlements(p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(entitlement_id uuid, offering_version_id uuid, title text, state text, valid_from timestamp with time zone, valid_to timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$ SELECT e.id,e.offering_version_id,o.title,e.state,e.valid_from,e.valid_to FROM entitlements e JOIN offering_versions v ON v.id=e.offering_version_id JOIN offerings o ON o.id=v.offering_id WHERE e.person_id=becomuna_auth.actor() AND NOT becomuna_auth.sold_alone(e.offering_version_id) AND (p_after IS NULL OR e.id>p_after) ORDER BY e.id LIMIT greatest(1,least(coalesce(p_limit,50),100)) $function$

;
