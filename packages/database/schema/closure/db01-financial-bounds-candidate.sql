-- Unallocated candidate. Does not alter award caps, currency, or compensation lifecycle.
ALTER TABLE public.funding_applications ADD CONSTRAINT funding_applications_amount_nonnegative CHECK (amount >= 0);
ALTER TABLE public.funding_budget_lines ADD CONSTRAINT funding_budget_lines_limit_amount_nonnegative CHECK (limit_amount >= 0);
ALTER TABLE public.professional_compensation_terms ADD CONSTRAINT professional_compensation_terms_rate_nonnegative CHECK (rate >= 0);
