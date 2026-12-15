
-- Commercial terms belong to the existing revenue-share revision. Affiliation
-- establishes eligible counterparties; it never constitutes acceptance of money terms.
CREATE FUNCTION becomuna_auth.guard_curriculum_revenue_share() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
  IF TG_OP='DELETE' THEN
    IF OLD.curriculum_proposed_by IS NOT NULL THEN
      RAISE EXCEPTION 'commercial agreement history is immutable' USING ERRCODE='check_violation';
    END IF;
    RETURN OLD;
  END IF;
  IF NEW.curriculum_proposed_by IS DISTINCT FROM OLD.curriculum_proposed_by
    OR (OLD.curriculum_proposed_by IS NOT NULL AND
      (ROW(NEW.id,NEW.created_at,NEW.relationship_id,NEW.revision,NEW.terms,NEW.valid_from,NEW.valid_to)
      IS DISTINCT FROM ROW(OLD.id,OLD.created_at,OLD.relationship_id,OLD.revision,OLD.terms,OLD.valid_from,OLD.valid_to)
      OR (OLD.curriculum_decision IS NOT NULL AND ROW(NEW.curriculum_decision,NEW.curriculum_decided_by,NEW.curriculum_decided_at)
      IS DISTINCT FROM ROW(OLD.curriculum_decision,OLD.curriculum_decided_by,OLD.curriculum_decided_at)))) THEN
    RAISE EXCEPTION 'commercial agreement revision is immutable' USING ERRCODE='check_violation';
  END IF;
  RETURN NEW;
END $fn$;
CREATE TRIGGER curriculum_revenue_share_history BEFORE UPDATE OR DELETE ON revenue_share_agreements
 FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_curriculum_revenue_share();

CREATE FUNCTION becomuna_auth.propose_curriculum_revenue_share(
 p_session uuid,p_digest text,p_supplier uuid,p_relationship uuid,p_agreement uuid,
 p_share_bps integer,p_valid_to timestamptz
) RETURNS TABLE(agreement_id uuid,relationship_id uuid,revision integer,supplier_share_bps integer,
 decision text,valid_from timestamptz,valid_to timestamptz,decided_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE actor_id uuid; rel relationships%ROWTYPE; prior revenue_share_agreements%ROWTYPE; next_revision integer;
 desired jsonb; opened timestamptz;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_supplier);
 PERFORM becomuna_auth.require_manager(p_supplier);
 IF NOT becomuna_auth.actor_has_organization_permission(p_supplier,'write_finance') THEN
  RAISE EXCEPTION 'commercial terms not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_agreement IS NULL OR p_share_bps IS NULL OR p_share_bps NOT BETWEEN 0 AND 10000 THEN
  RAISE EXCEPTION 'invalid commercial terms' USING ERRCODE='check_violation'; END IF;
 SELECT r.* INTO rel FROM relationships r JOIN entity_refs src ON src.id=r.source_id
 JOIN entity_refs dst ON dst.id=r.target_id AND dst.kind='organization'
 JOIN organizations target ON target.id=dst.organization_id AND target.status='active'
 JOIN organizations source ON source.id=src.organization_id AND source.status='active'
 WHERE r.id=p_relationship AND src.kind='organization' AND src.organization_id=p_supplier
 FOR UPDATE OF r;
 IF NOT FOUND THEN RAISE EXCEPTION 'relationship not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 desired:=jsonb_build_object('kind','curriculum_revenue_share_v1','basis','net_allocated_payment','supplierShareBps',p_share_bps);
 PERFORM pg_advisory_xact_lock(hashtextextended('commercial-agreement/'||p_agreement::text,0));
 SELECT * INTO prior FROM revenue_share_agreements r WHERE r.id=p_agreement FOR UPDATE;
 IF FOUND THEN
  IF prior.relationship_id IS DISTINCT FROM p_relationship OR prior.terms IS DISTINCT FROM desired
    OR prior.curriculum_proposed_by IS DISTINCT FROM actor_id OR prior.valid_to IS DISTINCT FROM p_valid_to THEN
    RAISE EXCEPTION 'commercial agreement payload conflict' USING ERRCODE='unique_violation'; END IF;
 ELSE
  opened:=clock_timestamp();
  IF rel.state<>'accepted' OR rel.valid_from>opened OR (rel.valid_to IS NOT NULL AND rel.valid_to<=opened)
    OR (p_valid_to IS NOT NULL AND p_valid_to<=opened)
    OR (rel.valid_to IS NOT NULL AND (p_valid_to IS NULL OR p_valid_to>rel.valid_to)) THEN
    RAISE EXCEPTION 'commercial relationship or term unavailable' USING ERRCODE='check_violation'; END IF;
  SELECT coalesce(max(r.revision),0)+1 INTO next_revision FROM revenue_share_agreements r WHERE r.relationship_id=p_relationship;
  INSERT INTO revenue_share_agreements(id,relationship_id,revision,terms,valid_from,valid_to,curriculum_proposed_by)
    VALUES(p_agreement,p_relationship,next_revision,desired,opened,p_valid_to,actor_id) RETURNING * INTO prior;
 END IF;
 RETURN QUERY SELECT prior.id,prior.relationship_id,prior.revision,p_share_bps,coalesce(prior.curriculum_decision,'proposed'),prior.valid_from,prior.valid_to,prior.curriculum_decided_at;
END $fn$;

CREATE FUNCTION becomuna_auth.decide_curriculum_revenue_share(
 p_session uuid,p_digest text,p_organization uuid,p_agreement uuid,p_decision text
) RETURNS TABLE(agreement_id uuid,relationship_id uuid,revision integer,supplier_share_bps integer,
 decision text,valid_from timestamptz,valid_to timestamptz,decided_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
#variable_conflict use_column
DECLARE actor_id uuid; prior revenue_share_agreements%ROWTYPE; rel relationships%ROWTYPE;
 source_org uuid; target_org uuid; decided timestamptz;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
 PERFORM becomuna_auth.require_manager(p_organization);
 IF NOT becomuna_auth.actor_has_organization_permission(p_organization,'write_finance') THEN
  RAISE EXCEPTION 'commercial decision not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_decision IS NULL OR p_decision NOT IN ('accepted','rejected','withdrawn') THEN
  RAISE EXCEPTION 'invalid commercial decision' USING ERRCODE='check_violation'; END IF;
 SELECT r.* INTO prior FROM revenue_share_agreements r WHERE r.id=p_agreement AND r.curriculum_proposed_by IS NOT NULL;
 IF NOT FOUND THEN RAISE EXCEPTION 'commercial agreement not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO rel FROM relationships WHERE id=prior.relationship_id FOR UPDATE;
 SELECT organization_id INTO source_org FROM entity_refs WHERE id=rel.source_id AND kind='organization';
 SELECT organization_id INTO target_org FROM entity_refs WHERE id=rel.target_id AND kind='organization';
 IF p_organization IS DISTINCT FROM (CASE WHEN p_decision='withdrawn' THEN source_org ELSE target_org END)
   OR (p_decision<>'withdrawn' AND actor_id=prior.curriculum_proposed_by) THEN
  RAISE EXCEPTION 'commercial decision not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT * INTO prior FROM revenue_share_agreements WHERE id=p_agreement FOR UPDATE;
 IF prior.curriculum_decision IS NOT NULL THEN
  IF prior.curriculum_decision IS DISTINCT FROM p_decision OR prior.curriculum_decided_by IS DISTINCT FROM actor_id THEN
   RAISE EXCEPTION 'commercial decision conflict' USING ERRCODE='unique_violation'; END IF;
 ELSE
  decided:=clock_timestamp();
  IF p_decision='accepted' AND (rel.state<>'accepted' OR rel.valid_from>decided
    OR (rel.valid_to IS NOT NULL AND rel.valid_to<=decided)
    OR (prior.valid_to IS NOT NULL AND prior.valid_to<=decided)
    OR (SELECT count(*) FROM organizations WHERE id IN(source_org,target_org) AND status='active')<>2) THEN
   RAISE EXCEPTION 'commercial agreement unavailable' USING ERRCODE='check_violation'; END IF;
  UPDATE revenue_share_agreements SET curriculum_decision=p_decision,curriculum_decided_by=actor_id,curriculum_decided_at=decided
   WHERE id=p_agreement RETURNING * INTO prior;
 END IF;
 RETURN QUERY SELECT prior.id,prior.relationship_id,prior.revision,(prior.terms->>'supplierShareBps')::integer,prior.curriculum_decision,prior.valid_from,prior.valid_to,prior.curriculum_decided_at;
END $fn$;

CREATE FUNCTION becomuna_auth.list_curriculum_revenue_shares(
 p_session uuid,p_digest text,p_organization uuid,p_limit integer,p_after uuid
) RETURNS TABLE(agreement_id uuid,relationship_id uuid,revision integer,supplier_id uuid,distributor_id uuid,
 supplier_share_bps integer,decision text,valid_from timestamptz,valid_to timestamptz,decided_at timestamptz,
 effective boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $fn$
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_curriculum_record_workspace(p_organization);
 IF NOT (becomuna_auth.actor_has_organization_permission(p_organization,'write_finance')
   OR becomuna_auth.actor_has_organization_permission(p_organization,'read_finance')
   OR becomuna_auth.actor_has_organization_permission(p_organization,'manage_organization')) THEN
  RAISE EXCEPTION 'commercial agreements not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 101 THEN RAISE EXCEPTION 'invalid page size' USING ERRCODE='check_violation'; END IF;
 RETURN QUERY SELECT a.id,a.relationship_id,a.revision,src.organization_id,dst.organization_id,
  (a.terms->>'supplierShareBps')::integer,coalesce(a.curriculum_decision,'proposed'),a.valid_from,a.valid_to,a.curriculum_decided_at,
  becomuna_auth.curriculum_revenue_share_rate(a.id,src.organization_id,dst.organization_id) IS NOT NULL
 FROM revenue_share_agreements a JOIN relationships r ON r.id=a.relationship_id
 JOIN entity_refs src ON src.id=r.source_id AND src.kind='organization'
 JOIN entity_refs dst ON dst.id=r.target_id AND dst.kind='organization'
 WHERE a.curriculum_proposed_by IS NOT NULL AND p_organization IN(src.organization_id,dst.organization_id)
  AND (p_after IS NULL OR a.id>p_after) ORDER BY a.id LIMIT p_limit;
END $fn$;

REVOKE ALL ON FUNCTION becomuna_auth.guard_curriculum_revenue_share(),
 becomuna_auth.propose_curriculum_revenue_share(uuid,text,uuid,uuid,uuid,integer,timestamptz),
 becomuna_auth.decide_curriculum_revenue_share(uuid,text,uuid,uuid,text),
 becomuna_auth.list_curriculum_revenue_shares(uuid,text,uuid,integer,uuid)
 FROM PUBLIC,becomuna_app,becomuna_api_runtime;
