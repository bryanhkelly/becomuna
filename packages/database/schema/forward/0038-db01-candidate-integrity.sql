-- DB-01 unallocated structural candidate. Integrate with canonical model/compiler.
-- Existing invalid intervals cause validation failure; no historical backfill.
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.accommodations'::regclass AND conname='accommodations_positive_validity') THEN
    ALTER TABLE public.accommodations ADD CONSTRAINT accommodations_positive_validity
 CHECK (valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;

-- Unallocated candidate; existing nullability and stricter constraints retained.
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.spaces'::regclass AND conname='spaces_capacity_minimum') THEN
    ALTER TABLE public.spaces ADD CONSTRAINT spaces_capacity_minimum CHECK (capacity >= 0);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.course_units'::regclass AND conname='course_units_position_minimum') THEN
    ALTER TABLE public.course_units ADD CONSTRAINT course_units_position_minimum CHECK (position >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.lessons'::regclass AND conname='lessons_position_minimum') THEN
    ALTER TABLE public.lessons ADD CONSTRAINT lessons_position_minimum CHECK (position >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.activities'::regclass AND conname='activities_position_minimum') THEN
    ALTER TABLE public.activities ADD CONSTRAINT activities_position_minimum CHECK (position >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.offering_courses'::regclass AND conname='offering_courses_position_minimum') THEN
    ALTER TABLE public.offering_courses ADD CONSTRAINT offering_courses_position_minimum CHECK (position >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.activity_assets'::regclass AND conname='activity_assets_position_minimum') THEN
    ALTER TABLE public.activity_assets ADD CONSTRAINT activity_assets_position_minimum CHECK (position >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.classes'::regclass AND conname='classes_capacity_minimum') THEN
    ALTER TABLE public.classes ADD CONSTRAINT classes_capacity_minimum CHECK (capacity >= 0);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.session_activities'::regclass AND conname='session_activities_position_minimum') THEN
    ALTER TABLE public.session_activities ADD CONSTRAINT session_activities_position_minimum CHECK (position >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.submissions'::regclass AND conname='submissions_attempt_no_minimum') THEN
    ALTER TABLE public.submissions ADD CONSTRAINT submissions_attempt_no_minimum CHECK (attempt_no >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.assessment_version_items'::regclass AND conname='assessment_version_items_position_minimum') THEN
    ALTER TABLE public.assessment_version_items ADD CONSTRAINT assessment_version_items_position_minimum CHECK (position >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.rubric_criteria'::regclass AND conname='rubric_criteria_position_minimum') THEN
    ALTER TABLE public.rubric_criteria ADD CONSTRAINT rubric_criteria_position_minimum CHECK (position >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.gradebook_items'::regclass AND conname='gradebook_items_max_points_minimum') THEN
    ALTER TABLE public.gradebook_items ADD CONSTRAINT gradebook_items_max_points_minimum CHECK (max_points >= 0);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.gradebook_items'::regclass AND conname='gradebook_items_weight_minimum') THEN
    ALTER TABLE public.gradebook_items ADD CONSTRAINT gradebook_items_weight_minimum CHECK (weight >= 0);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.evaluation_revisions'::regclass AND conname='evaluation_revisions_points_minimum') THEN
    ALTER TABLE public.evaluation_revisions ADD CONSTRAINT evaluation_revisions_points_minimum CHECK (points >= 0);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.registration_windows'::regclass AND conname='registration_windows_capacity_minimum') THEN
    ALTER TABLE public.registration_windows ADD CONSTRAINT registration_windows_capacity_minimum CHECK (capacity >= 0);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.curriculum_pack_courses'::regclass AND conname='curriculum_pack_courses_position_minimum') THEN
    ALTER TABLE public.curriculum_pack_courses ADD CONSTRAINT curriculum_pack_courses_position_minimum CHECK (position >= 1);
  END IF;
END $constraint$;

-- Unallocated DB-01 candidate; existing violations require explicit correction.
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.credential_outcome_evidence'::regclass AND conname='credential_outcome_evidence_issuance_outcome_key') THEN
    ALTER TABLE public.credential_outcome_evidence ADD CONSTRAINT credential_outcome_evidence_issuance_outcome_key UNIQUE (issuance_id,outcome_id);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.credential_issuances'::regclass AND conname='credential_issuances_revocation_order') THEN
    ALTER TABLE public.credential_issuances ADD CONSTRAINT credential_issuances_revocation_order CHECK (revoked_at IS NULL OR revoked_at>=issued_at);
  END IF;
END $constraint$;

-- Unallocated candidate; enrollment and actual session chronology require command compatibility review.
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.deployments'::regclass AND conname='deployments_positive_duration') THEN
    ALTER TABLE public.deployments ADD CONSTRAINT deployments_positive_duration CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.classes'::regclass AND conname='classes_positive_duration') THEN
    ALTER TABLE public.classes ADD CONSTRAINT classes_positive_duration CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.availability_windows'::regclass AND conname='availability_windows_positive_duration') THEN
    ALTER TABLE public.availability_windows ADD CONSTRAINT availability_windows_positive_duration CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.resource_reservations'::regclass AND conname='resource_reservations_positive_duration') THEN
    ALTER TABLE public.resource_reservations ADD CONSTRAINT resource_reservations_positive_duration CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.physical_presence'::regclass AND conname='physical_presence_positive_duration') THEN
    ALTER TABLE public.physical_presence ADD CONSTRAINT physical_presence_positive_duration CHECK (departed_at IS NULL OR arrived_at IS NULL OR departed_at > arrived_at);
  END IF;
END $constraint$;

-- Unallocated candidate. Does not alter award caps, currency, or compensation lifecycle.
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.funding_applications'::regclass AND conname='funding_applications_amount_nonnegative') THEN
    ALTER TABLE public.funding_applications ADD CONSTRAINT funding_applications_amount_nonnegative CHECK (amount >= 0);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.funding_budget_lines'::regclass AND conname='funding_budget_lines_limit_amount_nonnegative') THEN
    ALTER TABLE public.funding_budget_lines ADD CONSTRAINT funding_budget_lines_limit_amount_nonnegative CHECK (limit_amount >= 0);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.professional_compensation_terms'::regclass AND conname='professional_compensation_terms_rate_nonnegative') THEN
    ALTER TABLE public.professional_compensation_terms ADD CONSTRAINT professional_compensation_terms_rate_nonnegative CHECK (rate >= 0);
  END IF;
END $constraint$;

-- Unallocated candidate; retain stricter existing positive checks and extra-credit semantics.
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.item_versions'::regclass AND conname='item_versions_max_points_nonnegative') THEN
    ALTER TABLE public.item_versions ADD CONSTRAINT item_versions_max_points_nonnegative CHECK (max_points >= 0);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.assessment_item_scores'::regclass AND conname='assessment_item_scores_points_nonnegative') THEN
    ALTER TABLE public.assessment_item_scores ADD CONSTRAINT assessment_item_scores_points_nonnegative CHECK (points >= 0);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.assessment_results'::regclass AND conname='assessment_results_max_points_nonnegative') THEN
    ALTER TABLE public.assessment_results ADD CONSTRAINT assessment_results_max_points_nonnegative CHECK (max_points >= 0);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.assessment_results'::regclass AND conname='assessment_results_points_nonnegative') THEN
    ALTER TABLE public.assessment_results ADD CONSTRAINT assessment_results_points_nonnegative CHECK (points >= 0);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.rubric_criteria'::regclass AND conname='rubric_criteria_max_points_nonnegative') THEN
    ALTER TABLE public.rubric_criteria ADD CONSTRAINT rubric_criteria_max_points_nonnegative CHECK (max_points >= 0);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.rubric_scores'::regclass AND conname='rubric_scores_points_nonnegative') THEN
    ALTER TABLE public.rubric_scores ADD CONSTRAINT rubric_scores_points_nonnegative CHECK (points >= 0);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.credit_awards'::regclass AND conname='credit_awards_credits_nonnegative') THEN
    ALTER TABLE public.credit_awards ADD CONSTRAINT credit_awards_credits_nonnegative CHECK (credits >= 0);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.conference_slots'::regclass AND conname='conference_slots_capacity_nonnegative') THEN
    ALTER TABLE public.conference_slots ADD CONSTRAINT conference_slots_capacity_nonnegative CHECK (capacity >= 0);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.partner_payables'::regclass AND conname='partner_payables_amount_nonnegative') THEN
    ALTER TABLE public.partner_payables ADD CONSTRAINT partner_payables_amount_nonnegative CHECK (amount >= 0);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.funding_allocations'::regclass AND conname='funding_allocations_amount_nonnegative') THEN
    ALTER TABLE public.funding_allocations ADD CONSTRAINT funding_allocations_amount_nonnegative CHECK (amount >= 0);
  END IF;
END $constraint$;

-- Unallocated candidate implementing canonical model revision >= 1 invariants.
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.deployment_blueprint_versions'::regclass AND conname='deployment_blueprint_versions_positive_revision') THEN
    ALTER TABLE public.deployment_blueprint_versions ADD CONSTRAINT deployment_blueprint_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.credential_versions'::regclass AND conname='credential_versions_positive_revision') THEN
    ALTER TABLE public.credential_versions ADD CONSTRAINT credential_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;

-- Unallocated DB-01 candidate; coordinate with JOINT-03 support owner.
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.support_plans'::regclass AND conname='support_plans_id_person_operation_key') THEN
    ALTER TABLE public.support_plans ADD CONSTRAINT support_plans_id_person_operation_key UNIQUE (id,person_id,operation_id);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.support_referrals'::regclass AND conname='support_referrals_plan_subject_operation') THEN
    ALTER TABLE public.support_referrals ADD CONSTRAINT support_referrals_plan_subject_operation FOREIGN KEY (plan_id,person_id,operation_id) REFERENCES public.support_plans(id,person_id,operation_id);
  END IF;
END $constraint$;

-- Unallocated candidate; reporting_grants reserved for WS-09A reconciliation.
-- Preserve null bounds and reject invalid existing intervals without rewriting history.
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.household_memberships'::regclass AND conname='household_memberships_positive_validity') THEN
    ALTER TABLE public.household_memberships ADD CONSTRAINT household_memberships_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.person_relationships'::regclass AND conname='person_relationships_positive_validity') THEN
    ALTER TABLE public.person_relationships ADD CONSTRAINT person_relationships_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.site_organizations'::regclass AND conname='site_organizations_positive_validity') THEN
    ALTER TABLE public.site_organizations ADD CONSTRAINT site_organizations_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.operation_sites'::regclass AND conname='operation_sites_positive_validity') THEN
    ALTER TABLE public.operation_sites ADD CONSTRAINT operation_sites_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.operation_authorities'::regclass AND conname='operation_authorities_positive_validity') THEN
    ALTER TABLE public.operation_authorities ADD CONSTRAINT operation_authorities_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.relationships'::regclass AND conname='relationships_positive_validity') THEN
    ALTER TABLE public.relationships ADD CONSTRAINT relationships_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.role_assignments'::regclass AND conname='role_assignments_positive_validity') THEN
    ALTER TABLE public.role_assignments ADD CONSTRAINT role_assignments_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.authority_grants'::regclass AND conname='authority_grants_positive_validity') THEN
    ALTER TABLE public.authority_grants ADD CONSTRAINT authority_grants_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.content_licenses'::regclass AND conname='content_licenses_positive_validity') THEN
    ALTER TABLE public.content_licenses ADD CONSTRAINT content_licenses_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.course_adoptions'::regclass AND conname='course_adoptions_positive_validity') THEN
    ALTER TABLE public.course_adoptions ADD CONSTRAINT course_adoptions_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.presentation_approvals'::regclass AND conname='presentation_approvals_positive_validity') THEN
    ALTER TABLE public.presentation_approvals ADD CONSTRAINT presentation_approvals_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.distribution_agreements'::regclass AND conname='distribution_agreements_positive_validity') THEN
    ALTER TABLE public.distribution_agreements ADD CONSTRAINT distribution_agreements_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.class_curriculum_adoptions'::regclass AND conname='class_curriculum_adoptions_positive_validity') THEN
    ALTER TABLE public.class_curriculum_adoptions ADD CONSTRAINT class_curriculum_adoptions_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.class_staff_assignments'::regclass AND conname='class_staff_assignments_positive_validity') THEN
    ALTER TABLE public.class_staff_assignments ADD CONSTRAINT class_staff_assignments_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.class_grading_policies'::regclass AND conname='class_grading_policies_positive_validity') THEN
    ALTER TABLE public.class_grading_policies ADD CONSTRAINT class_grading_policies_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.academic_placements'::regclass AND conname='academic_placements_positive_validity') THEN
    ALTER TABLE public.academic_placements ADD CONSTRAINT academic_placements_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.professional_qualifications'::regclass AND conname='professional_qualifications_positive_validity') THEN
    ALTER TABLE public.professional_qualifications ADD CONSTRAINT professional_qualifications_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.staff_assignments'::regclass AND conname='staff_assignments_positive_validity') THEN
    ALTER TABLE public.staff_assignments ADD CONSTRAINT staff_assignments_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.pickup_authorizations'::regclass AND conname='pickup_authorizations_positive_validity') THEN
    ALTER TABLE public.pickup_authorizations ADD CONSTRAINT pickup_authorizations_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.custody_holds'::regclass AND conname='custody_holds_positive_validity') THEN
    ALTER TABLE public.custody_holds ADD CONSTRAINT custody_holds_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.medication_authorizations'::regclass AND conname='medication_authorizations_positive_validity') THEN
    ALTER TABLE public.medication_authorizations ADD CONSTRAINT medication_authorizations_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.media_releases'::regclass AND conname='media_releases_positive_validity') THEN
    ALTER TABLE public.media_releases ADD CONSTRAINT media_releases_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.operating_authorizations'::regclass AND conname='operating_authorizations_positive_validity') THEN
    ALTER TABLE public.operating_authorizations ADD CONSTRAINT operating_authorizations_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.revenue_share_agreements'::regclass AND conname='revenue_share_agreements_positive_validity') THEN
    ALTER TABLE public.revenue_share_agreements ADD CONSTRAINT revenue_share_agreements_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.funding_awards'::regclass AND conname='funding_awards_positive_validity') THEN
    ALTER TABLE public.funding_awards ADD CONSTRAINT funding_awards_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.geographic_relationships'::regclass AND conname='geographic_relationships_positive_validity') THEN
    ALTER TABLE public.geographic_relationships ADD CONSTRAINT geographic_relationships_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.attribution_rules'::regclass AND conname='attribution_rules_positive_validity') THEN
    ALTER TABLE public.attribution_rules ADD CONSTRAINT attribution_rules_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
  END IF;
END $constraint$;

-- Unallocated candidate. Existing model explicitly requires revision >= 1 for each listed table.
-- Reporting metric_versions excluded pending WS-09A owner reconciliation.
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.relationship_agreements'::regclass AND conname='relationship_agreements_positive_revision') THEN
    ALTER TABLE public.relationship_agreements ADD CONSTRAINT relationship_agreements_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.program_versions'::regclass AND conname='program_versions_positive_revision') THEN
    ALTER TABLE public.program_versions ADD CONSTRAINT program_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.offering_versions'::regclass AND conname='offering_versions_positive_revision') THEN
    ALTER TABLE public.offering_versions ADD CONSTRAINT offering_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.course_versions'::regclass AND conname='course_versions_positive_revision') THEN
    ALTER TABLE public.course_versions ADD CONSTRAINT course_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.competency_versions'::regclass AND conname='competency_versions_positive_revision') THEN
    ALTER TABLE public.competency_versions ADD CONSTRAINT competency_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.assignment_revisions'::regclass AND conname='assignment_revisions_positive_revision') THEN
    ALTER TABLE public.assignment_revisions ADD CONSTRAINT assignment_revisions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.submission_revisions'::regclass AND conname='submission_revisions_positive_revision') THEN
    ALTER TABLE public.submission_revisions ADD CONSTRAINT submission_revisions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.item_versions'::regclass AND conname='item_versions_positive_revision') THEN
    ALTER TABLE public.item_versions ADD CONSTRAINT item_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.assessment_versions'::regclass AND conname='assessment_versions_positive_revision') THEN
    ALTER TABLE public.assessment_versions ADD CONSTRAINT assessment_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.assessment_responses'::regclass AND conname='assessment_responses_positive_revision') THEN
    ALTER TABLE public.assessment_responses ADD CONSTRAINT assessment_responses_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.assessment_item_scores'::regclass AND conname='assessment_item_scores_positive_revision') THEN
    ALTER TABLE public.assessment_item_scores ADD CONSTRAINT assessment_item_scores_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.assessment_results'::regclass AND conname='assessment_results_positive_revision') THEN
    ALTER TABLE public.assessment_results ADD CONSTRAINT assessment_results_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.grading_scale_versions'::regclass AND conname='grading_scale_versions_positive_revision') THEN
    ALTER TABLE public.grading_scale_versions ADD CONSTRAINT grading_scale_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.grading_policy_versions'::regclass AND conname='grading_policy_versions_positive_revision') THEN
    ALTER TABLE public.grading_policy_versions ADD CONSTRAINT grading_policy_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.rubric_versions'::regclass AND conname='rubric_versions_positive_revision') THEN
    ALTER TABLE public.rubric_versions ADD CONSTRAINT rubric_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.evaluation_revisions'::regclass AND conname='evaluation_revisions_positive_revision') THEN
    ALTER TABLE public.evaluation_revisions ADD CONSTRAINT evaluation_revisions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.graduation_requirements'::regclass AND conname='graduation_requirements_positive_revision') THEN
    ALTER TABLE public.graduation_requirements ADD CONSTRAINT graduation_requirements_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.brand_versions'::regclass AND conname='brand_versions_positive_revision') THEN
    ALTER TABLE public.brand_versions ADD CONSTRAINT brand_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.website_template_versions'::regclass AND conname='website_template_versions_positive_revision') THEN
    ALTER TABLE public.website_template_versions ADD CONSTRAINT website_template_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.website_revisions'::regclass AND conname='website_revisions_positive_revision') THEN
    ALTER TABLE public.website_revisions ADD CONSTRAINT website_revisions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.requirement_versions'::regclass AND conname='requirement_versions_positive_revision') THEN
    ALTER TABLE public.requirement_versions ADD CONSTRAINT requirement_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.revenue_share_agreements'::regclass AND conname='revenue_share_agreements_positive_revision') THEN
    ALTER TABLE public.revenue_share_agreements ADD CONSTRAINT revenue_share_agreements_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.attribution_rules'::regclass AND conname='attribution_rules_positive_revision') THEN
    ALTER TABLE public.attribution_rules ADD CONSTRAINT attribution_rules_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.document_versions'::regclass AND conname='document_versions_positive_revision') THEN
    ALTER TABLE public.document_versions ADD CONSTRAINT document_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.instructional_track_versions'::regclass AND conname='instructional_track_versions_positive_revision') THEN
    ALTER TABLE public.instructional_track_versions ADD CONSTRAINT instructional_track_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.curriculum_pack_versions'::regclass AND conname='curriculum_pack_versions_positive_revision') THEN
    ALTER TABLE public.curriculum_pack_versions ADD CONSTRAINT curriculum_pack_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.curriculum_supplement_revisions'::regclass AND conname='curriculum_supplement_revisions_positive_revision') THEN
    ALTER TABLE public.curriculum_supplement_revisions ADD CONSTRAINT curriculum_supplement_revisions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.academic_framework_versions'::regclass AND conname='academic_framework_versions_positive_revision') THEN
    ALTER TABLE public.academic_framework_versions ADD CONSTRAINT academic_framework_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.survey_versions'::regclass AND conname='survey_versions_positive_revision') THEN
    ALTER TABLE public.survey_versions ADD CONSTRAINT survey_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.qualification_versions'::regclass AND conname='qualification_versions_positive_revision') THEN
    ALTER TABLE public.qualification_versions ADD CONSTRAINT qualification_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.marketing_package_releases'::regclass AND conname='marketing_package_releases_positive_revision') THEN
    ALTER TABLE public.marketing_package_releases ADD CONSTRAINT marketing_package_releases_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.funding_budget_versions'::regclass AND conname='funding_budget_versions_positive_revision') THEN
    ALTER TABLE public.funding_budget_versions ADD CONSTRAINT funding_budget_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.website_form_versions'::regclass AND conname='website_form_versions_positive_revision') THEN
    ALTER TABLE public.website_form_versions ADD CONSTRAINT website_form_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
DO $constraint$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.completion_policy_versions'::regclass AND conname='completion_policy_versions_positive_revision') THEN
    ALTER TABLE public.completion_policy_versions ADD CONSTRAINT completion_policy_versions_positive_revision CHECK (revision >= 1);
  END IF;
END $constraint$;
