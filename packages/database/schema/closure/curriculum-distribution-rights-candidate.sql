-- Unallocated AR-13 candidate: owner-managed distribution grants over existing assets.
-- No new rights table, no buyer grant, no storage access from this command.
-- Organization management authority is required: operation-only catalog rights do
-- not authorize distribution of the organization's intellectual property.
CREATE OR REPLACE FUNCTION becomuna_auth.grant_curriculum_distribution_right(
 p_session uuid,p_digest text,p_supplier uuid,p_distributor uuid,
 p_asset uuid,p_grant uuid,p_valid_to timestamptz
) RETURNS TABLE(grant_id uuid,asset_id uuid,grantee_id uuid,valid_to timestamptz,revoked_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE a assets%ROWTYPE; g asset_rights_grants%ROWTYPE;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_supplier);
 PERFORM becomuna_auth.require_manager(p_supplier);
 IF p_supplier IS NULL OR p_distributor IS NULL OR p_supplier=p_distributor OR p_grant IS NULL
    OR NOT EXISTS(SELECT 1 FROM organizations o WHERE o.id=p_supplier AND o.status='active') THEN
  RAISE EXCEPTION 'distribution grant not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO a FROM assets WHERE id=p_asset AND owner_id=p_supplier FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'distribution grant not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('curriculum-distribution-grant/'||p_grant::text,0));
 SELECT * INTO g FROM asset_rights_grants WHERE id=p_grant FOR UPDATE;
 IF FOUND THEN
  IF g.asset_id IS DISTINCT FROM p_asset OR g.grantee_id IS DISTINCT FROM p_distributor
    OR g.purpose IS DISTINCT FROM 'distribution' OR g.valid_to IS DISTINCT FROM p_valid_to THEN
   RAISE EXCEPTION 'distribution grant payload conflict' USING ERRCODE='unique_violation'; END IF;
  RETURN QUERY SELECT g.id,g.asset_id,g.grantee_id,g.valid_to,g.revoked_at; RETURN;
 END IF;
 IF (p_valid_to IS NOT NULL AND p_valid_to<=now())
  OR NOT EXISTS(SELECT 1 FROM organizations o WHERE o.id=p_distributor AND o.status='active')
  OR NOT EXISTS(SELECT 1 FROM asset_rights_grants r WHERE r.asset_id=a.id AND r.grantee_id=p_supplier
    AND r.purpose='instruction' AND r.revoked_at IS NULL AND r.valid_from<=now()
    AND (r.valid_to IS NULL OR r.valid_to>now()))
  OR EXISTS(SELECT 1 FROM credential_artifact_uploads x WHERE x.upload_id=a.id)
  OR EXISTS(SELECT 1 FROM file_upload_intents f WHERE f.activated_asset_id=a.id
    AND (f.recipient_id IS NOT NULL OR f.assignment_revision_id IS NOT NULL)) THEN
   RAISE EXCEPTION 'asset distribution rights unavailable' USING ERRCODE='check_violation'; END IF;
 -- Do not create overlapping live distribution grants; a revoked or expired
 -- grant remains historical and a replacement requires an explicit new identity.
 IF EXISTS(SELECT 1 FROM asset_rights_grants r WHERE r.asset_id=a.id AND r.grantee_id=p_distributor
    AND r.purpose='distribution' AND r.revoked_at IS NULL AND (r.valid_to IS NULL OR r.valid_to>now())) THEN
  RAISE EXCEPTION 'active distribution grant already exists' USING ERRCODE='unique_violation'; END IF;
 INSERT INTO asset_rights_grants(id,asset_id,grantee_id,purpose,valid_from,valid_to)
 VALUES(p_grant,a.id,p_distributor,'distribution',now(),p_valid_to) RETURNING * INTO g;
 RETURN QUERY SELECT g.id,g.asset_id,g.grantee_id,g.valid_to,g.revoked_at;
END $fn$;

CREATE OR REPLACE FUNCTION becomuna_auth.revoke_curriculum_distribution_right(
 p_session uuid,p_digest text,p_supplier uuid,p_grant uuid
) RETURNS TABLE(grant_id uuid,asset_id uuid,grantee_id uuid,valid_to timestamptz,revoked_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE actor_id uuid; g asset_rights_grants%ROWTYPE;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_supplier);
 PERFORM becomuna_auth.require_manager(p_supplier);
 -- Match the asset owner, not the grantee or any purchasing institution.
 PERFORM a.id FROM assets a JOIN asset_rights_grants r ON r.asset_id=a.id
 WHERE r.id=p_grant AND a.owner_id=p_supplier AND r.purpose='distribution' FOR UPDATE OF a;
 IF NOT FOUND THEN RAISE EXCEPTION 'distribution grant not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO STRICT g FROM asset_rights_grants WHERE id=p_grant FOR UPDATE;
 IF g.revoked_at IS NULL THEN
  UPDATE asset_rights_grants SET revoked_at=now(),revoked_by=actor_id WHERE id=g.id RETURNING * INTO g;
 END IF;
 RETURN QUERY SELECT g.id,g.asset_id,g.grantee_id,g.valid_to,g.revoked_at;
END $fn$;
REVOKE ALL ON FUNCTION becomuna_auth.grant_curriculum_distribution_right(uuid,text,uuid,uuid,uuid,uuid,timestamptz),
 becomuna_auth.revoke_curriculum_distribution_right(uuid,text,uuid,uuid) FROM PUBLIC,becomuna_app,becomuna_api_runtime;
