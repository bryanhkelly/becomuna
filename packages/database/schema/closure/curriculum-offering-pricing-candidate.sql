-- Native Commerce price lifecycle on the existing prices table.
-- No implicit currency, default amount, provider event, or mutation of an accepted amount.
-- Exact retries return the original price with its current effective interval.
CREATE FUNCTION becomuna_auth.require_offering_price_owner(
  p_session uuid,p_digest text,p_organization uuid,p_offering_version uuid
) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
  PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
  PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
  IF NOT becomuna_auth.actor_has_organization_permission(p_organization,'write_finance')
    OR NOT EXISTS (
      SELECT 1 FROM offering_versions ov JOIN offerings o ON o.id=ov.offering_id
      JOIN programs p ON p.id=o.program_id JOIN organizations org ON org.id=p.publisher_id
      WHERE ov.id=p_offering_version AND p.publisher_id=p_organization AND org.status='active'
    ) THEN
    RAISE EXCEPTION 'offering price not authorized' USING ERRCODE='insufficient_privilege';
  END IF;
END $fn$;

CREATE FUNCTION becomuna_auth.publish_offering_price(
  p_session uuid,p_digest text,p_organization uuid,p_offering_version uuid,
  p_price uuid,p_amount numeric,p_currency text,p_valid_from timestamptz
) RETURNS TABLE(price_id uuid,offering_version_id uuid,amount numeric,currency text,
  valid_from timestamptz,valid_to timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE prior prices%ROWTYPE; minor integer;
BEGIN
  PERFORM becomuna_auth.require_offering_price_owner(p_session,p_digest,p_organization,p_offering_version);
  IF p_price IS NULL OR p_amount IS NULL OR p_currency IS NULL
    OR p_amount<0 OR p_amount>=1000000000000::numeric
    OR p_amount::text IN ('NaN','Infinity','-Infinity') THEN
    RAISE EXCEPTION 'invalid price' USING ERRCODE='check_violation';
  END IF;
  SELECT c.minor_units INTO minor FROM currencies c WHERE c.code=p_currency;
  IF minor IS NULL OR minor NOT BETWEEN 0 AND 6 OR p_amount<>round(p_amount,minor) THEN
    RAISE EXCEPTION 'invalid currency or price precision' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('offering-price/'||p_price::text,0));
  SELECT * INTO prior FROM prices p WHERE p.id=p_price FOR UPDATE;
  IF FOUND THEN
    IF prior.offering_version_id IS DISTINCT FROM p_offering_version
      OR prior.amount IS DISTINCT FROM p_amount OR prior.currency IS DISTINCT FROM p_currency
      OR prior.valid_from IS DISTINCT FROM coalesce(p_valid_from,prior.created_at) THEN
      RAISE EXCEPTION 'price payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT prior.id,prior.offering_version_id,prior.amount,prior.currency,prior.valid_from,prior.valid_to;
    RETURN;
  END IF;
  PERFORM ov.id FROM offering_versions ov WHERE ov.id=p_offering_version FOR SHARE;
  IF p_valid_from<now() OR NOT EXISTS (
    SELECT 1 FROM offering_versions ov JOIN offerings o ON o.id=ov.offering_id
    JOIN programs p ON p.id=o.program_id JOIN program_versions pv ON pv.id=ov.program_version_id
    WHERE ov.id=p_offering_version AND ov.state='published' AND o.status='available'
      AND p.status='active' AND pv.state='published' AND pv.program_id=p.id
  ) THEN
    RAISE EXCEPTION 'price requires an available published offering and nonpast start' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO prices(id,offering_version_id,amount,currency,valid_from)
    VALUES(p_price,p_offering_version,p_amount,p_currency,coalesce(p_valid_from,now()))
    RETURNING * INTO prior;
  RETURN QUERY SELECT prior.id,prior.offering_version_id,prior.amount,prior.currency,prior.valid_from,prior.valid_to;
END $fn$;

CREATE FUNCTION becomuna_auth.retire_offering_price(
  p_session uuid,p_digest text,p_organization uuid,p_offering_version uuid,p_price uuid,
  p_valid_to timestamptz
) RETURNS TABLE(price_id uuid,offering_version_id uuid,amount numeric,currency text,
  valid_from timestamptz,valid_to timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE prior prices%ROWTYPE;
BEGIN
  PERFORM becomuna_auth.require_offering_price_owner(p_session,p_digest,p_organization,p_offering_version);
  PERFORM pg_advisory_xact_lock(hashtextextended('offering-price/'||p_price::text,0));
  SELECT * INTO prior FROM prices p WHERE p.id=p_price AND p.offering_version_id=p_offering_version FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'price not authorized' USING ERRCODE='insufficient_privilege'; END IF;
  IF prior.valid_to IS NOT NULL THEN
    IF p_valid_to IS NOT NULL AND p_valid_to IS DISTINCT FROM prior.valid_to THEN
      RAISE EXCEPTION 'price retirement conflict' USING ERRCODE='unique_violation';
    END IF;
  ELSE
    IF coalesce(p_valid_to,now())<now() OR coalesce(p_valid_to,now())<=prior.valid_from THEN
      RAISE EXCEPTION 'invalid price retirement interval' USING ERRCODE='check_violation';
    END IF;
    UPDATE prices SET valid_to=coalesce(p_valid_to,now()) WHERE id=p_price RETURNING * INTO prior;
  END IF;
  RETURN QUERY SELECT prior.id,prior.offering_version_id,prior.amount,prior.currency,prior.valid_from,prior.valid_to;
END $fn$;

CREATE FUNCTION becomuna_auth.list_offering_prices(
  p_session uuid,p_digest text,p_organization uuid,p_offering_version uuid,p_limit integer,p_after uuid
) RETURNS TABLE(price_id uuid,offering_version_id uuid,amount numeric,currency text,
  valid_from timestamptz,valid_to timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
  PERFORM becomuna_auth.require_offering_price_owner(p_session,p_digest,p_organization,p_offering_version);
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 101 THEN
    RAISE EXCEPTION 'invalid price page size' USING ERRCODE='check_violation';
  END IF;
  RETURN QUERY SELECT p.id,p.offering_version_id,p.amount,p.currency,p.valid_from,p.valid_to
    FROM prices p WHERE p.offering_version_id=p_offering_version
    AND (p_after IS NULL OR p.id>p_after) ORDER BY p.id LIMIT p_limit;
END $fn$;

REVOKE ALL ON FUNCTION becomuna_auth.require_offering_price_owner(uuid,text,uuid,uuid),
  becomuna_auth.publish_offering_price(uuid,text,uuid,uuid,uuid,numeric,text,timestamptz),
  becomuna_auth.retire_offering_price(uuid,text,uuid,uuid,uuid,timestamptz),
  becomuna_auth.list_offering_prices(uuid,text,uuid,uuid,integer,uuid)
  FROM PUBLIC,becomuna_app,becomuna_api_runtime;
