-- Unallocated Phase 04B candidate. Financial source facts, not a new ledger.
-- Provider signature verification is still the responsibility of the verified ingestion path.
CREATE FUNCTION becomuna_auth.guard_settled_financial_fact() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $guard$
BEGIN
 IF OLD.state='settled' AND NEW IS DISTINCT FROM OLD THEN
  RAISE EXCEPTION 'settled financial fact is immutable; record a separate correction' USING ERRCODE='check_violation';
 END IF;
 RETURN NEW;
END $guard$;
CREATE FUNCTION becomuna_auth.guard_provider_event_lineage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $provider$
DECLARE actual_provider text; actual_account text;
BEGIN
 IF TG_OP='UPDATE' AND OLD.state='applied' AND NEW IS DISTINCT FROM OLD THEN
  RAISE EXCEPTION 'applied provider evidence is immutable' USING ERRCODE='check_violation';
 END IF;
 IF NEW.payment_id IS NOT NULL THEN
  SELECT provider,provider_account INTO actual_provider,actual_account FROM public.payments WHERE id=NEW.payment_id;
 ELSIF NEW.refund_id IS NOT NULL THEN
  SELECT p.provider,p.provider_account INTO actual_provider,actual_account FROM public.refunds r JOIN public.payments p ON p.id=r.payment_id WHERE r.id=NEW.refund_id;
 ELSE
  RETURN NEW;
 END IF;
 IF actual_provider IS DISTINCT FROM NEW.provider OR actual_account IS DISTINCT FROM NEW.provider_account THEN
  RAISE EXCEPTION 'provider evidence account mismatch' USING ERRCODE='check_violation';
 END IF;
 RETURN NEW;
END $provider$;
REVOKE ALL ON FUNCTION becomuna_auth.guard_settled_financial_fact(),becomuna_auth.guard_provider_event_lineage() FROM PUBLIC,becomuna_app,becomuna_api_runtime;
CREATE TRIGGER payments_settled_immutable BEFORE UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_settled_financial_fact();
CREATE TRIGGER refunds_settled_immutable BEFORE UPDATE ON public.refunds FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_settled_financial_fact();
CREATE TRIGGER payment_provider_events_lineage BEFORE INSERT OR UPDATE ON public.payment_provider_events FOR EACH ROW EXECUTE FUNCTION becomuna_auth.guard_provider_event_lineage();
-- Existing append-only mechanism used by assessment and credit issuance evidence.
CREATE TRIGGER payment_line_allocations_immutable BEFORE UPDATE OR DELETE ON public.payment_line_allocations FOR EACH ROW EXECUTE FUNCTION public.preserve_issued_evidence();
