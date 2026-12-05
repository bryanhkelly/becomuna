-- DB-01 unallocated structural candidate. Integrate with canonical model/compiler.
-- Existing invalid intervals cause validation failure; no historical backfill.
ALTER TABLE public.accommodations ADD CONSTRAINT accommodations_positive_validity
 CHECK (valid_to IS NULL OR valid_to > valid_from);

-- Unallocated candidate; existing nullability and stricter constraints retained.
ALTER TABLE public.spaces ADD CONSTRAINT spaces_capacity_minimum CHECK (capacity >= 0);
ALTER TABLE public.course_units ADD CONSTRAINT course_units_position_minimum CHECK (position >= 1);
ALTER TABLE public.lessons ADD CONSTRAINT lessons_position_minimum CHECK (position >= 1);
ALTER TABLE public.activities ADD CONSTRAINT activities_position_minimum CHECK (position >= 1);
ALTER TABLE public.offering_courses ADD CONSTRAINT offering_courses_position_minimum CHECK (position >= 1);
ALTER TABLE public.activity_assets ADD CONSTRAINT activity_assets_position_minimum CHECK (position >= 1);
ALTER TABLE public.classes ADD CONSTRAINT classes_capacity_minimum CHECK (capacity >= 0);
ALTER TABLE public.session_activities ADD CONSTRAINT session_activities_position_minimum CHECK (position >= 1);
ALTER TABLE public.submissions ADD CONSTRAINT submissions_attempt_no_minimum CHECK (attempt_no >= 1);
ALTER TABLE public.assessment_version_items ADD CONSTRAINT assessment_version_items_position_minimum CHECK (position >= 1);
ALTER TABLE public.rubric_criteria ADD CONSTRAINT rubric_criteria_position_minimum CHECK (position >= 1);
ALTER TABLE public.gradebook_items ADD CONSTRAINT gradebook_items_max_points_minimum CHECK (max_points >= 0);
ALTER TABLE public.gradebook_items ADD CONSTRAINT gradebook_items_weight_minimum CHECK (weight >= 0);
ALTER TABLE public.evaluation_revisions ADD CONSTRAINT evaluation_revisions_points_minimum CHECK (points >= 0);
ALTER TABLE public.registration_windows ADD CONSTRAINT registration_windows_capacity_minimum CHECK (capacity >= 0);
ALTER TABLE public.curriculum_pack_courses ADD CONSTRAINT curriculum_pack_courses_position_minimum CHECK (position >= 1);

-- Unallocated DB-01 candidate; existing violations require explicit correction.
ALTER TABLE public.credential_outcome_evidence ADD CONSTRAINT credential_outcome_evidence_issuance_outcome_key UNIQUE (issuance_id,outcome_id);
ALTER TABLE public.credential_issuances ADD CONSTRAINT credential_issuances_revocation_order CHECK (revoked_at IS NULL OR revoked_at>=issued_at);

-- Unallocated candidate; enrollment and actual session chronology require command compatibility review.
ALTER TABLE public.deployments ADD CONSTRAINT deployments_positive_duration CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at);
ALTER TABLE public.classes ADD CONSTRAINT classes_positive_duration CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at);
ALTER TABLE public.availability_windows ADD CONSTRAINT availability_windows_positive_duration CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at);
ALTER TABLE public.resource_reservations ADD CONSTRAINT resource_reservations_positive_duration CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at);
ALTER TABLE public.physical_presence ADD CONSTRAINT physical_presence_positive_duration CHECK (departed_at IS NULL OR arrived_at IS NULL OR departed_at > arrived_at);

-- Unallocated candidate. Does not alter award caps, currency, or compensation lifecycle.
ALTER TABLE public.funding_applications ADD CONSTRAINT funding_applications_amount_nonnegative CHECK (amount >= 0);
ALTER TABLE public.funding_budget_lines ADD CONSTRAINT funding_budget_lines_limit_amount_nonnegative CHECK (limit_amount >= 0);
ALTER TABLE public.professional_compensation_terms ADD CONSTRAINT professional_compensation_terms_rate_nonnegative CHECK (rate >= 0);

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

-- Unallocated candidate implementing canonical model revision >= 1 invariants.
ALTER TABLE public.deployment_blueprint_versions ADD CONSTRAINT deployment_blueprint_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.credential_versions ADD CONSTRAINT credential_versions_positive_revision CHECK (revision >= 1);

-- Unallocated DB-01 candidate; coordinate with JOINT-03 support owner.
ALTER TABLE public.support_plans ADD CONSTRAINT support_plans_id_person_operation_key UNIQUE (id,person_id,operation_id);
ALTER TABLE public.support_referrals ADD CONSTRAINT support_referrals_plan_subject_operation FOREIGN KEY (plan_id,person_id,operation_id) REFERENCES public.support_plans(id,person_id,operation_id);

-- Unallocated candidate; reporting_grants reserved for WS-09A reconciliation.
-- Preserve null bounds and reject invalid existing intervals without rewriting history.
ALTER TABLE public.household_memberships ADD CONSTRAINT household_memberships_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.person_relationships ADD CONSTRAINT person_relationships_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.site_organizations ADD CONSTRAINT site_organizations_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.operation_sites ADD CONSTRAINT operation_sites_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.operation_authorities ADD CONSTRAINT operation_authorities_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.relationships ADD CONSTRAINT relationships_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.role_assignments ADD CONSTRAINT role_assignments_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.authority_grants ADD CONSTRAINT authority_grants_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.content_licenses ADD CONSTRAINT content_licenses_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.course_adoptions ADD CONSTRAINT course_adoptions_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.presentation_approvals ADD CONSTRAINT presentation_approvals_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.distribution_agreements ADD CONSTRAINT distribution_agreements_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.class_curriculum_adoptions ADD CONSTRAINT class_curriculum_adoptions_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.class_staff_assignments ADD CONSTRAINT class_staff_assignments_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.class_grading_policies ADD CONSTRAINT class_grading_policies_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.academic_placements ADD CONSTRAINT academic_placements_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.professional_qualifications ADD CONSTRAINT professional_qualifications_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.staff_assignments ADD CONSTRAINT staff_assignments_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.pickup_authorizations ADD CONSTRAINT pickup_authorizations_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.custody_holds ADD CONSTRAINT custody_holds_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.medication_authorizations ADD CONSTRAINT medication_authorizations_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.media_releases ADD CONSTRAINT media_releases_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.operating_authorizations ADD CONSTRAINT operating_authorizations_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.revenue_share_agreements ADD CONSTRAINT revenue_share_agreements_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.funding_awards ADD CONSTRAINT funding_awards_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.geographic_relationships ADD CONSTRAINT geographic_relationships_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);
ALTER TABLE public.attribution_rules ADD CONSTRAINT attribution_rules_positive_validity CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to > valid_from);

-- Unallocated candidate. Existing model explicitly requires revision >= 1 for each listed table.
-- Reporting metric_versions excluded pending WS-09A owner reconciliation.
ALTER TABLE public.relationship_agreements ADD CONSTRAINT relationship_agreements_positive_revision CHECK (revision >= 1);
ALTER TABLE public.program_versions ADD CONSTRAINT program_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.offering_versions ADD CONSTRAINT offering_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.course_versions ADD CONSTRAINT course_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.competency_versions ADD CONSTRAINT competency_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.assignment_revisions ADD CONSTRAINT assignment_revisions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.submission_revisions ADD CONSTRAINT submission_revisions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.item_versions ADD CONSTRAINT item_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.assessment_versions ADD CONSTRAINT assessment_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.assessment_responses ADD CONSTRAINT assessment_responses_positive_revision CHECK (revision >= 1);
ALTER TABLE public.assessment_item_scores ADD CONSTRAINT assessment_item_scores_positive_revision CHECK (revision >= 1);
ALTER TABLE public.assessment_results ADD CONSTRAINT assessment_results_positive_revision CHECK (revision >= 1);
ALTER TABLE public.grading_scale_versions ADD CONSTRAINT grading_scale_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.grading_policy_versions ADD CONSTRAINT grading_policy_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.rubric_versions ADD CONSTRAINT rubric_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.evaluation_revisions ADD CONSTRAINT evaluation_revisions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.graduation_requirements ADD CONSTRAINT graduation_requirements_positive_revision CHECK (revision >= 1);
ALTER TABLE public.brand_versions ADD CONSTRAINT brand_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.website_template_versions ADD CONSTRAINT website_template_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.website_revisions ADD CONSTRAINT website_revisions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.requirement_versions ADD CONSTRAINT requirement_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.revenue_share_agreements ADD CONSTRAINT revenue_share_agreements_positive_revision CHECK (revision >= 1);
ALTER TABLE public.attribution_rules ADD CONSTRAINT attribution_rules_positive_revision CHECK (revision >= 1);
ALTER TABLE public.document_versions ADD CONSTRAINT document_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.instructional_track_versions ADD CONSTRAINT instructional_track_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.curriculum_pack_versions ADD CONSTRAINT curriculum_pack_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.curriculum_supplement_revisions ADD CONSTRAINT curriculum_supplement_revisions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.academic_framework_versions ADD CONSTRAINT academic_framework_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.survey_versions ADD CONSTRAINT survey_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.qualification_versions ADD CONSTRAINT qualification_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.marketing_package_releases ADD CONSTRAINT marketing_package_releases_positive_revision CHECK (revision >= 1);
ALTER TABLE public.funding_budget_versions ADD CONSTRAINT funding_budget_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.website_form_versions ADD CONSTRAINT website_form_versions_positive_revision CHECK (revision >= 1);
ALTER TABLE public.completion_policy_versions ADD CONSTRAINT completion_policy_versions_positive_revision CHECK (revision >= 1);
