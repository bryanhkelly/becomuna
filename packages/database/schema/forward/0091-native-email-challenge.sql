-- APP-00. Both modes share one live recovery slot. The MAC binds the intended action.
CREATE FUNCTION becomuna_auth.native_email_target(p_email text)
RETURNS TABLE (account_id uuid, person_id uuid, grant_id uuid, contact_id uuid)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT a.id,p.id,g.id,c.id
  FROM native_access_credentials n
  JOIN accounts a ON a.id=n.account_id
  JOIN auth_identities i ON i.account_id=a.id AND i.issuer='urn:becomuna:native' AND i.subject=n.email
  JOIN account_person_grants g ON g.account_id=a.id AND g.grant_kind='self'
  JOIN persons p ON p.id=g.person_id
  JOIN person_contacts c ON c.person_id=p.id AND c.kind='email' AND lower(btrim(c.value))=n.email
  WHERE n.email=p_email AND n.disabled_at IS NULL AND a.status='active' AND a.disabled_at IS NULL
    AND p.status='active' AND c.verified_at IS NOT NULL AND g.revoked_at IS NULL
    AND g.valid_from<=clock_timestamp() AND (g.valid_to IS NULL OR g.valid_to>clock_timestamp())
  ORDER BY c.id LIMIT 1 FOR UPDATE OF n,a,g,p,c,i
$$;
REVOKE ALL ON FUNCTION becomuna_auth.native_email_target(text) FROM PUBLIC;

CREATE FUNCTION becomuna_auth.issue_email_challenge(p_email text,p_id uuid,p_mac text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE target record;
BEGIN
  SELECT * INTO target FROM becomuna_auth.native_email_target(p_email);
  IF NOT FOUND THEN RETURN false; END IF;
  UPDATE auth_challenges SET revoked_at=clock_timestamp()
    WHERE account_id=target.account_id AND purpose='recovery' AND consumed_at IS NULL AND revoked_at IS NULL;
  INSERT INTO auth_challenges(id,account_id,person_id,self_grant_id,grant_kind,contact_id,purpose,token_digest,expires_at,max_attempts)
  VALUES(p_id,target.account_id,target.person_id,target.grant_id,'self',target.contact_id,'recovery',p_mac,clock_timestamp()+interval '10 minutes',5);
  RETURN true;
END $$;

CREATE FUNCTION becomuna_auth.consume_email_challenge(p_email text,p_id uuid,p_mac text,p_new_hash text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE target record; challenge auth_challenges%ROWTYPE; checked_at timestamptz;
BEGIN
  SELECT * INTO target FROM becomuna_auth.native_email_target(p_email);
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT * INTO challenge FROM auth_challenges
    WHERE id=p_id AND account_id=target.account_id AND contact_id=target.contact_id
    AND self_grant_id=target.grant_id AND purpose='recovery'
    AND consumed_at IS NULL AND revoked_at IS NULL FOR UPDATE;
  checked_at:=clock_timestamp();
  IF NOT FOUND OR challenge.expires_at<=checked_at OR challenge.failed_attempts>=challenge.max_attempts THEN RETURN false; END IF;
  IF challenge.token_digest IS DISTINCT FROM p_mac THEN
    UPDATE auth_challenges SET failed_attempts=failed_attempts+1 WHERE id=p_id;
    RETURN false;
  END IF;
  UPDATE auth_challenges SET consumed_at=checked_at WHERE id=p_id;
  IF p_new_hash IS NOT NULL THEN
    UPDATE native_access_credentials SET credential_hash=p_new_hash,updated_at=checked_at,
      expires_at=checked_at+interval '365 days' WHERE account_id=target.account_id;
    UPDATE auth_sessions SET revoked_at=checked_at WHERE account_id=target.account_id AND revoked_at IS NULL;
  END IF;
  RETURN true;
END $$;

-- Serialize session creation against resets, including passwords verified before a concurrent reset.
CREATE FUNCTION becomuna_auth.open_checked_native_session(
  p_issuer text,p_subject text,p_digest text,p_expires timestamptz,p_session uuid,p_context uuid,p_verified_hash text
) RETURNS TABLE(session_id uuid,account_id uuid,person_id uuid,given_name text,family_name text,grant_id uuid,expires_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  IF p_verified_hash IS NOT NULL THEN
    PERFORM 1 FROM native_access_credentials n WHERE n.email=p_subject AND n.disabled_at IS NULL
      AND n.credential_hash=p_verified_hash AND (n.expires_at IS NULL OR n.expires_at>clock_timestamp()) FOR UPDATE;
    IF NOT FOUND THEN RETURN; END IF;
  END IF;
  RETURN QUERY SELECT * FROM becomuna_auth.open_native_session(p_issuer,p_subject,p_digest,p_expires,p_session,p_context);
  IF p_verified_hash IS NULL THEN
    UPDATE auth_sessions SET authentication_method='email_otp' WHERE id=p_session;
  END IF;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.issue_email_challenge(text,uuid,text),
  becomuna_auth.consume_email_challenge(text,uuid,text,text),
  becomuna_auth.open_checked_native_session(text,text,text,timestamptz,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.issue_email_challenge(text,uuid,text),
  becomuna_auth.consume_email_challenge(text,uuid,text,text),
  becomuna_auth.open_checked_native_session(text,text,text,timestamptz,uuid,uuid,text) TO becomuna_app;
