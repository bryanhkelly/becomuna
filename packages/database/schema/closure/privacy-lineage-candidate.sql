-- Unallocated Phase 04B candidate. Existing authority and disclosure records retained.
ALTER TABLE public.guardian_authorities ADD CONSTRAINT guardian_authority_distinct_parties CHECK(guardian_id<>dependent_id);
ALTER TABLE public.guardian_authorities ADD CONSTRAINT guardian_authority_valid_interval CHECK(valid_to IS NULL OR valid_to>valid_from);
CREATE FUNCTION becomuna_auth.guard_guardian_authority_history() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $guardian$
BEGIN
 IF (to_jsonb(NEW)-'revoked_at') IS DISTINCT FROM (to_jsonb(OLD)-'revoked_at')
   OR (OLD.revoked_at IS NOT NULL AND NEW.revoked_at IS DISTINCT FROM OLD.revoked_at) THEN
  RAISE EXCEPTION 'guardian authority cannot be rewritten or restored; issue a new authority' USING ERRCODE='check_violation';
 END IF;
 RETURN NEW;
END $guardian$;
CREATE FUNCTION becomuna_auth.guard_individual_grant_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $grant$
BEGIN
 IF NEW.basis='consent' AND NOT EXISTS (
  SELECT 1 FROM public.consents c JOIN public.consent_scopes s ON s.id=c.consent_scope_id
  WHERE c.id=NEW.consent_id AND c.subject_id=NEW.subject_id AND c.purpose=NEW.purpose AND s.purpose=NEW.purpose
 ) THEN RAISE EXCEPTION 'access grant consent lineage mismatch' USING ERRCODE='check_violation'; END IF;
 IF NEW.basis='guardian_authority' AND NOT EXISTS (
  SELECT 1 FROM public.guardian_authorities g WHERE g.id=NEW.guardian_authority_id AND g.guardian_id=NEW.grantee_id AND g.dependent_id=NEW.subject_id
 ) THEN RAISE EXCEPTION 'access grant guardian lineage mismatch' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $grant$;
CREATE FUNCTION becomuna_auth.guard_individual_disclosure_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $disclosure$
BEGIN
 IF NEW.access_grant_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM public.individual_access_grants g WHERE g.id=NEW.access_grant_id AND g.subject_id=NEW.subject_id AND g.purpose=NEW.purpose
 ) THEN RAISE EXCEPTION 'disclosure access grant lineage mismatch' USING ERRCODE='check_violation'; END IF;
 IF NEW.consent_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM public.consents c JOIN public.consent_scopes s ON s.id=c.consent_scope_id
  WHERE c.id=NEW.consent_id AND c.subject_id=NEW.subject_id AND c.purpose=NEW.purpose AND s.purpose=NEW.purpose
    AND (s.recipient_id IS NULL OR s.recipient_id=NEW.recipient_organization_id)
 ) THEN RAISE EXCEPTION 'disclosure consent lineage mismatch' USING ERRCODE='check_violation'; END IF;
 RETURN NEW;
END $disclosure$;
REVOKE ALL ON FUNCTION becomuna_auth.guard_guardian_authority_history(),becomuna_auth.guard_individual_grant_lineage(),becomuna_auth.guard_individual_disclosure_lineage() FROM PUBLIC,becomuna_app,becomuna_api_runtime;
CREATE TRIGGER guardian_authority_history BEFORE UPDATE ON public.guardian_authorities FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_guardian_authority_history();
CREATE TRIGGER individual_grant_lineage BEFORE INSERT OR UPDATE OF subject_id,grantee_id,basis,consent_id,guardian_authority_id,purpose ON public.individual_access_grants FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_individual_grant_lineage();
CREATE TRIGGER individual_disclosure_lineage BEFORE INSERT OR UPDATE ON public.individual_data_disclosures FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_individual_disclosure_lineage();
CREATE TRIGGER individual_disclosure_immutable BEFORE UPDATE OR DELETE ON public.individual_data_disclosures FOR EACH ROW EXECUTE FUNCTION public.preserve_issued_evidence();
