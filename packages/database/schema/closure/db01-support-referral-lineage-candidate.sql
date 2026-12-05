-- Unallocated DB-01 candidate; coordinate with JOINT-03 support owner.
ALTER TABLE public.support_plans ADD CONSTRAINT support_plans_id_person_operation_key UNIQUE (id,person_id,operation_id);
ALTER TABLE public.support_referrals ADD CONSTRAINT support_referrals_plan_subject_operation FOREIGN KEY (plan_id,person_id,operation_id) REFERENCES public.support_plans(id,person_id,operation_id);
