-- Unallocated candidate; retain stricter existing positive checks and extra-credit semantics.
ALTER TABLE public.item_versions ADD CONSTRAINT item_versions_max_points_nonnegative CHECK (max_points >= 0);
ALTER TABLE public.assessment_item_scores ADD CONSTRAINT assessment_item_scores_points_nonnegative CHECK (points >= 0);
ALTER TABLE public.assessment_results ADD CONSTRAINT assessment_results_max_points_nonnegative CHECK (max_points >= 0);
ALTER TABLE public.assessment_results ADD CONSTRAINT assessment_results_points_nonnegative CHECK (points >= 0);
ALTER TABLE public.rubric_criteria ADD CONSTRAINT rubric_criteria_max_points_nonnegative CHECK (max_points >= 0);
ALTER TABLE public.rubric_scores ADD CONSTRAINT rubric_scores_points_nonnegative CHECK (points >= 0);
ALTER TABLE public.credit_awards ADD CONSTRAINT credit_awards_credits_nonnegative CHECK (credits >= 0);
ALTER TABLE public.conference_slots ADD CONSTRAINT conference_slots_capacity_nonnegative CHECK (capacity >= 0);
ALTER TABLE public.partner_payables ADD CONSTRAINT partner_payables_amount_nonnegative CHECK (amount >= 0);
ALTER TABLE public.funding_allocations ADD CONSTRAINT funding_allocations_amount_nonnegative CHECK (amount >= 0);
