-- Unallocated DB-01 candidate; existing violations require explicit correction.
ALTER TABLE public.credential_outcome_evidence ADD CONSTRAINT credential_outcome_evidence_issuance_outcome_key UNIQUE (issuance_id,outcome_id);
ALTER TABLE public.credential_issuances ADD CONSTRAINT credential_issuances_revocation_order CHECK (revoked_at IS NULL OR revoked_at>=issued_at);
