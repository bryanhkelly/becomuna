-- The partial unique index added in 0018 is not in the logical model.
-- verify_schema compares partial uniques to the model, so the index cannot stay
-- in the compiled catalog. Settlement uniqueness remains inside
-- becomuna_auth.reconcile_funding_disbursement.

DROP INDEX IF EXISTS funding_disbursements_one_active_claim;
