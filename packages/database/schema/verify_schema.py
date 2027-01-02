#!/usr/bin/env python3
"""Apply schema/schema.sql to a disposable database and compare the catalog.

The database name must be becomuna_canonical or becomuna_test_*. The script drops
and recreates it only when BECOMUNA_DISPOSABLE=1 is set. It refuses postgres,
template0, and template1.

Connection uses libpq environment variables (PGHOST, PGUSER, PGPASSWORD, PGPORT).
When PGHOST is unset, psql uses the local socket.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "schema"))
from compile_schema import MODEL_PATH, SQL_PATH, compile_sql  # noqa: E402

TYPE_SQL = {
    "uuid": "uuid",
    "uuid[]": "uuid[]",
    "integer[]": "integer[]",
    "date[]": "date[]",
    "text[]": "text[]",
    "timestamptz": "timestamp with time zone",
    "text": "text",
    "jsonb": "jsonb",
    "integer": "integer",
    "numeric(18,6)": "numeric(18,6)",
    "numeric(8,2)": "numeric(8,2)",
    "numeric": "numeric",
    "boolean": "boolean",
    "date": "date",
    "bigint": "bigint",
    "smallint": "smallint",
    "time": "time without time zone",
}

FORBIDDEN = {"postgres", "template0", "template1"}
DISPOSABLE = re.compile(r"^becomuna_(canonical|test_[a-z0-9_]+)$")
PROTECTED = {
    "person_operation_profiles",
    "enrollments",
    "class_enrollments",
    "class_outcomes",
    "learner_study_sessions",
    "learner_benefits",
    "learner_benefit_entries",
    "physical_presence",
    "official_academic_grades",
    "academic_student_records",
    "auth_sessions",
    "auth_session_contexts",
    "learner_activity_events",
    "session_attendance",
    "invoices",
    "invoice_lines",
    "payment_line_allocations",
    "financial_obligations",
    "session_participants",
    "assignment_recipients",
    "submissions",
    "submission_revisions",
    "evaluations",
    "evaluation_revisions",
    "assessment_attempts",
    "assessment_attempt_items",
    "assessment_responses",
    "assessment_item_scores",
    "assessment_results",
    "assessment_result_score_pins",
    "assessment_result_reviews",
    "academic_record_issuances",
    "academic_record_grade_pins",
    "credit_awards",
    "conference_bookings",
    "conference_notes",
    "session_activity_responses",
    "verified_learning_time",
}
PRIVATE_EVIDENCE = {"learner_class_positions", "class_session_patterns", "class_session_plans", "learning_requirement_sections", "learning_requirement_placements", "learning_requirement_prerequisites", "credential_version_pathways",
    # Forward 0292 announcements and message templates: governed functions only.
    "organization_announcements", "message_templates",
    # Forward 0275 what a conversation is about: governed functions only.
    "communication_thread_records",
    "professional_profile_versions",
    "professional_profile_publication_releases",
    "asset_derivatives",
    "institution_lifecycle_events",
    "enrollment_lifecycle_events",
    "relationship_lifecycle_events",
    "tag_assignment_events",
    "instruction_location_evidence",
    "attendance_absence_notices",
    "credential_version_class_requirements",
    "credential_artifact_uploads",
    "credential_name_choices",
    "organization_logos",
    # Forward 0066 generation accounting: restricted commands only.
    "generation_budgets",
    "generation_executions",
    # Forward 0074 typed AI execution durability: restricted commands only.
    "generation_runs",
    "generation_execution_attempts",
    "generation_run_dependencies",
    "generation_provider_models",
    "provider_connections",
    # Forward 0067 knowledge production: restricted commands only.
    "knowledge_packages",
    "knowledge_package_revisions",
    "knowledge_package_revision_sources",
    "production_requirement_revisions",
    "production_candidates",
    # Forward 0068 launch workspace: restricted commands only.
    "launch_workstreams",
    "launch_inputs",
    "launch_proposals",
    "launch_brief_revisions",
    "launch_decisions",
    "launch_output_links",
    # Forward 0147 launch section conversations: restricted commands only.
    "launch_conversation_turns",
    # Forward 0227 returned work and automatic missing work: restricted commands only.
    "work_reopenings",
    "admission_level_limits", "learner_requests", "lesson_teacher_guides", "class_missing_work_rules",
    # Forward 0239 official records and graduation: restricted commands only.
    "official_record_reviews", "person_home_sites", "graduation_confirmations",
    # Forward 0267 student care records: restricted commands only.
    "health_alerts", "incident_entries",
    "attendance_letter_levels", "attendance_letters", "attendance_letter_deliveries", "exit_codes",
    # Forward 0266 school year rollover: restricted commands only.
    "school_year_rollovers",
    # Forward 0265 school office records: restricted commands only.
    "emergency_contacts",
    # Forward 0258 school office front desk: restricted commands only.
    "school_office_entries", "absence_contacts", "attendance_codes", "attendance_code_marks",
    # Forward 0262 published work: restricted commands only.
    "teacher_saved_comments",
    # Forward 0263 grade point average and academic standing: restricted commands only.
    "academic_gpa_policies", "class_credit_values", "academic_standing_decisions",
    # Forward 0264 admission questions and references: restricted commands only.
    "admission_requirements", "admission_questions", "application_question_answers", "application_references",
    # Forward 0291 an offer or enrollment put off: restricted commands only.
    "enrollment_deferrals",
    # Forward 0300 when a program takes applications: restricted commands only.
    "application_windows",
    # Forward 0301 the name a file was sent with: restricted commands only.
    "file_upload_names",
    # Forward 0302 following up with learners and lesson plans: restricted commands only.
    "class_follow_ups", "class_learning_adjustments", "lesson_plans", "class_session_lesson_plans",
    # Forward 0303 people who ask about a program and where they came from: restricted commands only.
    "prospect_inquiries", "prospect_follow_ups", "program_page_visits", "program_arrivals",
    # Forward 0305 drafts staff asked for while writing: restricted commands only.
    "writing_help_requests",
    # Forward 0306 rooms of a class session: governed functions only.
    "session_room_staff", "session_room_learners", "session_room_updates", "session_staff_substitutions",
    # Forward 0314 how people get into a program: restricted commands only.
    "registration_policies", "program_invitations",
    # Forward 0312 learning done elsewhere and a learner's plan: restricted commands only.
    "requirement_recognitions", "requirement_recognition_files", "enrollment_plan_steps",
    # Forward 0315 files of a private conversation: restricted commands only.
    "communication_message_files",
    # Forwards 0309 to 0311 the records and staff files of a course: governed functions only.
    "lesson_objectives", "course_delivery_plans", "course_plan_sessions", "course_plan_session_lessons",
    "lesson_planned_assignments", "lesson_planned_assessments", "course_grading_plans",
    "lesson_facilitator_guides", "lesson_staff_files", "course_version_details", "question_objectives",
    # Forward 0317 Ask: settings, conversations and what was sent; restricted commands only.
    "ask_settings", "ask_conversations", "ask_turns", "ask_dispatches",
    # Forward 0322 hands raised in a running class: governed functions only.
    "session_raised_hands",
    # Forward 0238 family purchase retries: restricted commands only.
    "material_purchase_retry_keys",
}
# Private evidence that also forces row-level security on its owner. It has no
# policy, so no role reads it except through a function that bypasses the rule.
FORCED_PRIVATE = {"communication_thread_records"}
EXPECTED_TRIGGERS = {
    # Forward 0313 issues an award to who earned it before it was published.
    ("credential_versions", "award_publication_issues_earned"),
    # Forward 0314: buying a place follows the registration rule of the program.
    ("purchase_order_lines", "purchase_order_lines_registration_policy"),
    # Forward 0306: people hear about a recognition, and one may finish a program.
    ("requirement_recognitions", "requirement_recognitions_notify"),
    ("requirement_recognitions", "requirement_recognition_issues_awards"),
    # Forward 0303: enrollment staff hear that someone asked.
    ("prospect_inquiries", "prospect_inquiries_notify"),
    ("website_form_submissions", "website_form_submissions_notify"),
    # Forward 0302: a learner's extra days reach assignments published, given or moved later.
    ("assignment_recipients", "assignment_recipients_extra_days"),
    ("assignment_revisions", "assignment_revisions_extra_days"),
    # Forward 0291: no offer is accepted with open conditions, and enrolling ends a deferral.
    ("admission_offers", "admission_offers_conditions_met"),
    ("enrollments", "enrollments_close_deferral"),
    # Forward 0275: what a conversation is about never changes.
    ("communication_thread_records", "communication_thread_records_immutable"),
    # Forward 0256: muted notices arrive read, and reading a message reads its notice.
    ("notifications", "notifications_apply_mute"),
    ("communication_read_states", "communication_read_states_read_notifications"),
    # Forward 0264: an application is complete only with its program's answers.
    ("application_details", "application_details_required_answers"),
    ("applications", "application_submission_answers"),
    # Forward 0262: a learner who joins receives the open assignments for everyone.
    ("class_enrollments", "class_enrollments_open_assignments"),
    # Forward 0242.
    ("study_groups", "study_groups_class_policy"),
    # Forward 0243 study group notices.
    ("study_group_policy_texts", "study_group_policy_texts_immutable"),
    ("study_groups", "notify_study_group_change"),
    ("study_group_members", "notify_study_group_membership"),
    ("study_group_sessions", "notify_study_group_session_scheduled"),
    ("consents", "notify_study_group_permission"),
    ("guardian_authorities", "notify_study_group_guardian"),
    # Forward 0225.
    ("applications", "applications_declared_birth_date"),
    # Forward 0225.
    ("enrollments", "enrollments_declared_birth_date"),
    # Forward 0226.
    ("file_upload_intents", "application_document_upload_guard"),
    # Forward 0228.
    ("class_enrollments", "class_enrollments_0_declared_birth_date"),
    # Forward 0175 provisions learning requirements and applies class outcomes.
    ("enrollments", "provision_learning_requirements_on_enrollment"),
    ("class_outcomes", "apply_learning_requirements_on_outcome"),
    # Forward 0206 tells safeguarding reviewers about a report.
    ("safeguarding_reports", "notify_safeguarding_report_received"),
    ("safeguarding_reports", "archive_safeguarding_report_notice"),
    ("custody_hold_releases", "notify_care_item_answered"),
    ("custody_hold_releases", "notify_care_item_received"),
    ("guardian_health_updates", "notify_care_item_answered"),
    ("guardian_health_updates", "notify_care_item_received"),
    ("health_visits", "notify_health_visit_recorded"),
    ("safety_alert_messages", "archive_answered_safety_alert"),
    ("support_referrals", "notify_care_item_answered"),
    ("support_referrals", "notify_care_item_received"),
    # Forward 0173 learner journey and admissions notifications.
    ("applications", "notify_admission_application_submitted"),
    ("admission_decisions", "notify_admission_decision"),
    ("admission_offers", "admission_offer_level_limit"),
    ("class_sessions", "notify_conference_clash_of_session"),
    ("calendar_events", "notify_conference_clash_of_change"),
    ("class_staff_assignments", "notify_conference_clash_of_staffing"),
    ("application_details", "application_level_choice"),
    ("applications", "application_submission_level"),
    ("admission_offers", "notify_admission_offer_change"),
    ("admission_application_review_items", "notify_admission_information_request"),
    ("learner_requirement_assignments", "notify_learner_requirement_change"),
    ("assessment_scoring_assignments", "notify_assessment_scorer_appointed"),
    ("assessment_access_grants", "notify_assessment_access_granted"),
    # Forward 0159 keeps a site compliance upload to the site and document it was reserved for.
    ("file_upload_intents", "site_compliance_upload_guard"),
    # Forward 0074 durable generation lineage guards.
    ("generation_run_dependencies", "generation_run_dependencies_immutable"),
    ("generation_execution_attempts", "generation_execution_attempts_guard"),
    # Forward 0068 launch workspace evidence.
    ("launch_inputs", "launch_input_append_only"),
    ("launch_proposals", "launch_proposal_decided_once"),
    ("launch_brief_revisions", "launch_brief_revision_immutable"),
    ("launch_decisions", "launch_decision_reconsidered_once"),
    ("launch_output_links", "launch_output_link_immutable"),
    # Forward 0147 launch section conversations.
    ("launch_conversation_turns", "launch_conversation_turn_append_only"),
    # Forward 0067 immutable knowledge production evidence.
    ("knowledge_package_revisions", "knowledge_package_revision_immutable"),
    ("knowledge_package_revision_sources", "knowledge_package_revision_source_immutable"),
    ("production_requirement_revisions", "production_requirement_revision_immutable"),
    ("production_candidates", "production_candidate_decided_once"),
    ("session_activity_releases", "classroom_poll_release"),
    ("session_activity_responses", "classroom_poll_response"),
    ("professional_profile_versions", "professional_profile_version_immutable"),
    ("professional_profile_publication_releases", "professional_profile_release_immutable"),
    ("website_revisions", "website_professional_profiles_guard"),
    ("field_trip_participants", "field_trip_participants_pin_scope"),
    ("study_group_members", "study_group_members_pin_class"),
    ("study_group_attendance", "study_group_attendance_pin_group"),
    # Forward 0056 internal communications context and lifecycle triggers.
    ("communication_threads", "communication_thread_context_guard"),
    ("communication_messages", "communication_message_block_guard"),
    ("communication_threads", "communication_session_context_guard"),
    ("session_delivery_runs", "communication_session_run_lifecycle"),
    ("study_groups", "study_group_communication_thread_create"),
    ("study_groups", "study_group_communication_thread_sync"),
    # Forward 0057 typed award and private credential artifact guards.
    ("credential_version_class_requirements", "credential_class_requirement_guard"),
    ("credential_versions", "class_award_version_guard"),
    ("credential_issuances", "class_award_issuance_guard"),
    ("credential_issuances", "credential_issuance_expiry"),
    ("class_outcomes", "class_completion_issues_awards"),
    ("credential_issuances", "credential_issuance_issuer"),
    ("file_upload_intents", "organization_logo_upload_guard"),
    ("verified_learning_time", "verified_time_issues_awards"),
    ("credential_outcome_evidence", "class_award_outcome_pin_guard"),
    ("credential_time_pins", "class_award_time_pin_guard"),
    ("credential_artifacts", "private_credential_artifact_guard"),
    ("course_versions", "curriculum_plan_scaffold_release_guard"),
    ("metric_definitions", "ws09a_freeze_metric_identity"),
    ("metric_observation_sources", "ws09a_no_pin_conversion"),
    ("metric_observation_sources", "ws09a_protect_source_pin"),
    ("metric_observation_sources", "ws09a_seal_pins"),
    ("metric_observations", "ws09a_check_predecessor"),
    # Forward 0309.
    ("lesson_objectives", "lesson_objectives_draft"),
    ("lesson_planned_assignments", "lesson_planned_assignments_draft"),
    ("lesson_planned_assessments", "lesson_planned_assessments_draft"),
    ("course_delivery_plans", "course_delivery_plans_draft"),
    ("course_grading_plans", "course_grading_plans_draft"),
    ("course_plan_sessions", "course_plan_sessions_draft"),
    ("course_plan_session_lessons", "course_plan_session_lessons_draft"),
    # Forward 0310.
    ("lesson_staff_files", "lesson_staff_files_draft"),
    ("lesson_staff_files", "lesson_staff_files_use"),
    ("activity_assets", "activity_assets_no_staff_file"),
    ("assignment_revision_assets", "assignment_revision_assets_no_staff_file"),
    ("material_listings", "material_listings_no_staff_file"),
    ("document_versions", "document_versions_no_staff_file"),
    ("website_revision_assets", "website_revision_assets_no_staff_file"),
    ("brand_assets", "brand_assets_no_staff_file"),
    ("knowledge_package_revision_sources", "knowledge_package_revision_sources_no_staff_file"),
    ("instructional_presentations", "instructional_presentations_no_staff_file"),
    ("curriculum_supplement_tasks", "curriculum_supplement_tasks_no_staff_file"),
    # Forward 0311.
    ("course_version_details", "course_version_details_draft"),
    ("question_objectives", "question_objectives_draft"),
    ("class_curriculum_adoptions", "class_curriculum_adoptions_language"),
    ("metric_observations", "ws09a_complete_capture"),
    ("metric_observations", "ws09a_no_capture_conversion"),
    ("metric_observations", "ws09a_protect_observation"),
    ("metric_versions", "ws09a_freeze_metric_version"),
    ("asset_derivatives", "asset_derivatives_guard"),
    ("institution_lifecycle_events", "institution_lifecycle_immutable"),
    ("organizations", "organizations_capture_lifecycle"),
    ("operations", "operations_capture_lifecycle"),
    ("sites", "sites_capture_lifecycle"),
    ("enrollment_lifecycle_events", "enrollment_lifecycle_immutable"),
    ("enrollments", "enrollments_capture_lifecycle"),
    ("class_enrollments", "class_enrollments_capture_lifecycle"),
    ("relationships", "relationships_capture_lifecycle"),
    ("entity_tags", "entity_tags_capture_assignment"),
    ("relationship_lifecycle_events", "relationship_lifecycle_immutable"),
    ("tag_assignment_events", "tag_assignment_events_immutable"),
    ("physical_presence", "physical_presence_capture_location"),
    ("session_device_connections", "session_device_capture_location"),
    ("session_delivery_runs", "session_run_capture_facilitator_location"),
    ("instruction_location_evidence", "instruction_location_immutable"),
    ("completion_policy_versions", "completion_policy_published_immutable"),
    ("class_outcome_evidence", "class_outcome_evidence_lineage"),
    ("credential_outcome_evidence", "credential_outcome_evidence_lineage"),
    ("credential_time_pins", "credential_time_pins_lineage"),
    ("funding_claims", "funding_claims_cap"),
    ("funding_awards", "funding_awards_cap"),
    ("funding_disbursements", "funding_disbursements_cap"),
    ("funding_allocations", "funding_allocations_claim_floor"),
    ("payments", "payments_settled_immutable"),
    ("refunds", "refunds_settled_immutable"),
    ("payment_provider_events", "payment_provider_events_lineage"),
    ("payment_line_allocations", "payment_line_allocations_immutable"),
    ("domain_events", "campaign_event_evidence_immutable"),
    ("consents", "consent_decision_lineage"),
    ("consent_scopes", "consent_scope_immutable"),
    ("consents", "consent_decision_no_delete"),
    ("audit_events", "audit_event_immutable"),
    ("guardian_authorities", "guardian_authority_history"),
    ("individual_access_grants", "individual_grant_lineage"),
    ("individual_data_disclosures", "individual_disclosure_lineage"),
    ("individual_data_disclosures", "individual_disclosure_immutable"),
    ("purchase_order_lines", "purchase_deployment_pin"),
    ("distribution_agreements", "curriculum_distribution_mandate_history"),
    ("purchase_order_lines", "purchase_line_curriculum_pin"),
    ("revenue_share_agreements", "curriculum_revenue_share_history"),
    ("activity_assets", "file_private_activity_asset"),
    ("asset_rights_grants", "file_private_rights_grant"),
    ("assets", "file_private_key_guard"),
    ("assignment_revision_assets", "file_private_assignment_asset"),
    ("brand_assets", "file_private_brand_asset"),
    ("document_versions", "file_private_document_asset"),
    ("website_revision_assets", "file_private_website_asset"),
    ("purchase_fulfillments", "purchase_fulfillments_quantity"),
    ("learner_benefit_entries", "learner_benefit_entries_balance"),
    ("learner_benefit_entries", "learner_benefit_entries_immutable"),
    ("official_academic_grades", "official_academic_grades_context"),
    ("academic_record_grade_pins", "academic_record_grade_pins_context"),
    ("credit_awards", "credit_awards_context"),
    ("credit_awards", "credit_awards_immutable"),
    ("assessment_item_scores", "assessment_item_scores_range"),
    ("assessment_results", "assessment_results_score_basis"),
    ("assessment_result_score_pins", "assessment_result_score_pins_basis"),
    ("assessment_responses", "assessment_responses_open_attempt"),
    ("assessment_responses", "assessment_responses_immutable"),
    ("session_control_events", "session_control_events_context"),
    ("session_control_events", "session_control_events_immutable"),
    ("session_presence_evidence", "session_presence_evidence_context"),
    ("session_presence_evidence", "session_presence_evidence_immutable"),
    ("session_activity_responses", "session_activity_responses_immutable"),
    ("evaluation_revisions", "evaluation_revisions_immutable"),
    ("seat_reservations", "seat_reservations_consumption"),
    ("auth_session_contexts", "auth_session_contexts_validity"),
    ("session_delivery_runs", "session_delivery_runs_lifecycle"),
    ("session_device_connections", "session_device_connections_context"),
    ("session_delivery_runs", "session_delivery_runs_close_devices"),
    ("payment_line_allocations", "payment_line_allocations_payment_total"),
    ("refunds", "refunds_payment_total"),
    # Forward 0288 program pathways.
    ("class_enrollments", "class_enrollments_prerequisites"),
    ("waitlist_entries", "waitlist_entries_prerequisites"),
    ("learner_requirement_assignments", "requirement_change_issues_awards"),
    # Forward 0114 calendar notifications.
    ("calendar_events", "notify_calendar_event_change"),
    ("class_enrollments", "class_enrollments_age_policy"),
    # Forward 0160 program audience, credentials and their integrity.
    ("class_enrollments", "class_enrollments_program_audience"),
    ("classes", "classes_program_audience"),
    ("program_version_settings", "program_version_settings_derive"),
    ("program_version_settings", "program_version_settings_outcomes"),
    ("program_version_credentials", "program_version_credentials_outcomes"),
    # Forward 0162 credential issuers limited to the organization and its relationships.
    ("program_version_credentials", "program_version_credentials_issuer"),
    # Forward 0165 eligibility conditions frozen once the version leaves draft.
    ("program_version_eligibility_rules", "program_version_eligibility_rules_frozen"),
    # Forward 0166 calendar dates frozen once the version leaves draft.
    ("program_version_calendar_dates", "program_version_calendar_dates_frozen"),
    # Forward 0167 registration windows frozen once the version leaves draft.
    ("program_version_registration_windows", "program_version_registration_windows_frozen"),
    ("program_version_page_sections", "program_version_page_sections_frozen"),
    ("program_version_page_questions", "program_version_page_questions_frozen"),
    ("program_version_settings", "program_version_settings_page_highlights"),
    ("interest_events", "notify_organization_event_publication"),
    ("interest_events", "notify_calendar_guests_of_publication"),
    ("calendar_events", "notify_calendar_guests_of_change"),
    # Forward 0115 purchase notifications.
    ("purchase_fulfillments", "notify_purchase_fulfilled"),
    ("refunds", "notify_purchase_refunded"),
    # Forward 0128 session security: activity identifier registry and
    # erasure of an anonymized person's activity.
    ("product_activity_events", "require_registered_product_activity"),
    ("persons", "erase_anonymized_person_activity"),
    # Forward 0138 account security: a removed device takes its session links.
    ("account_sign_in_devices", "remove_sign_in_device_links"),
    ("account_signups", "account_signups_birth_date"),
    ("applications", "applications_program_approval"),
    ("class_enrollments", "class_enrollments_program_approval"),
    ("declared_birth_dates", "declared_birth_dates_keep_minor"),
    ("enrollments", "enrollments_program_approval"),
    ("native_access_credentials", "native_access_credentials_child_username"),
    ("purchase_orders", "purchase_orders_minor_buyer"),
    ("role_assignments", "role_assignments_minor_staff"),
    ("funding_allocations", "funding_allocations_award_total"),
    ("session_participants", "session_participants_context"),
    ("session_activity_responses", "session_activity_responses_context"),
    ("assessment_results", "assessment_results_immutable"),
    ("assessment_item_scores", "assessment_item_scores_immutable"),
    ("assessment_result_score_pins", "assessment_result_score_pins_immutable"),
    ("academic_record_issuances", "academic_record_issuances_immutable"),
    ("academic_record_grade_pins", "academic_record_grade_pins_immutable"),
    ("submission_revisions", "submission_revisions_immutable"),
    ("conference_bookings", "ws07_materialize_conference_notification"),
    ("conference_bookings", "conference_bookings_capacity"),
    ("evaluation_revisions", "evaluation_revisions_points"),
    # Forward 0099 notification producers and notification email.
    ("official_academic_grades", "notify_official_grade_change"),
    ("credential_issuances", "notify_typed_award_change"),
    ("daily_attendance", "notify_daily_absence"),
    ("enrollment_lifecycle_events", "notify_enrollment_change"),
    ("evaluation_revisions", "notify_grade_release"),
    ("notifications", "enqueue_notification_email"),
    ("notifications", "notifications_enqueue_push"),
    ("class_enrollments", "class_enrollments_capacity"),
    ("payment_line_allocations", "payment_line_allocations_balance"),
    ("seat_reservations", "seat_reservations_capacity"),
    ("learner_study_sessions", "learner_study_sessions_auth"),
    ("learner_activity_events", "learner_activity_events_interval"),
    ("learner_activity_events", "learner_activity_events_advance"),
    ("auth_sessions", "auth_sessions_activity_order"),
    ("auth_sessions", "auth_sessions_end_activity"),
    ("session_attendance", "session_attendance_open_session"),
    ("invoices", "invoices_defer_void"),
    ("invoices", "invoices_void_lines"),
    # Forward 0210 included website addresses.
    ("operating_authorizations", "address_authorized_websites"),
    ("website_publications", "address_published_website"),
    # Forward 0219 keeps a learner's file from being sold.
    ("material_listings", "material_listings_learner_asset"),
    # Forward 0220 follows a cancelled session time and a refund.
    ("calendar_events", "follow_tutoring_event"),
    ("purchase_fulfillments", "follow_tutoring_refund"),
    # Forward 0286 keeps a retired room free of new bookings.
    ("resource_reservations", "resource_reservations_retired_room"),
}


def assert_disposable(database: str) -> None:
    if os.environ.get("BECOMUNA_DISPOSABLE") != "1":
        raise SystemExit("refusing to drop a database without BECOMUNA_DISPOSABLE=1")
    if database in FORBIDDEN or not DISPOSABLE.match(database):
        raise SystemExit(
            f"refusing database name {database}; use becomuna_canonical or becomuna_test_*"
        )


def signature(text: str) -> tuple[str, ...]:
    text = text.lower().replace('"', "").replace("public.", "")
    text = re.sub(r"::[a-z0-9_]+", "", text)
    text = re.sub(r"create(?: unique)? index \S+ on", "on", text)
    text = re.sub(r"using (btree|gist)", "", text)
    quotes: list[str] = []

    def hold(match: re.Match[str]) -> str:
        quotes.append(match.group(0))
        return f" q{len(quotes) - 1} "

    text = re.sub(r"'(?:''|[^'])*'", hold, text)
    text = re.sub(r"[(),]", " ", text)
    text = re.sub(r"\s*(<>|!=|<=|>=|->>|->|=|<|>)\s*", r" \1 ", text)
    text = re.sub(r"\s+", " ", text).strip()
    tokens = []
    for token in text.split():
        if token.startswith("q") and token[1:].isdigit():
            tokens.append(quotes[int(token[1:])])
        else:
            tokens.append(token)
    folded = []
    index = 0
    while index < len(tokens):
        # PostgreSQL stores IN / NOT IN lists as = ANY / <> ALL arrays.
        membership = {("=", "any"): ["in"], ("<>", "all"): ["not", "in"]}.get(tuple(tokens[index:index + 2]))
        if membership and tokens[index + 2:index + 3] == ["array["]:
            index += 3
            folded.extend(membership)
            while index < len(tokens) and tokens[index] != "]":
                folded.append(tokens[index])
                index += 1
            index += 1
            continue
        folded.append(tokens[index])
        index += 1
    return tuple(folded)


def compare_check_expressions(database: str, model: dict) -> None:
    chunks = ["BEGIN;"]
    for name, table in model["tables"].items():
        for constraint in table.get("structured_constraints") or []:
            if constraint["kind"] != "check":
                continue
            chunks.append(
                f"""
DO $do$
DECLARE stored text; rebuilt text;
BEGIN
  ALTER TABLE "{name}" ADD CONSTRAINT "__cmp" CHECK ({constraint["expression"]});
  SELECT pg_get_expr(conbin, conrelid) INTO stored
    FROM pg_constraint
    WHERE conrelid = '"{name}"'::regclass AND conname = '{constraint["name"]}';
  SELECT pg_get_expr(conbin, conrelid) INTO rebuilt
    FROM pg_constraint
    WHERE conrelid = '"{name}"'::regclass AND conname = '__cmp';
  IF stored IS NULL THEN
    RAISE EXCEPTION 'missing check {name}.{constraint["name"]}';
  END IF;
  IF stored IS DISTINCT FROM rebuilt THEN
    RAISE EXCEPTION 'check drift {name}.{constraint["name"]} stored [%] rebuilt [%]', stored, rebuilt;
  END IF;
  ALTER TABLE "{name}" DROP CONSTRAINT "__cmp";
END
$do$;
"""
            )
    chunks.append("ROLLBACK;")
    run("\n".join(chunks), database)


def run(sql: str, database: str) -> str:
    env = os.environ.copy()
    result = subprocess.run(
        ["psql", "-v", "ON_ERROR_STOP=1", "-X", "-q", "-d", database, "-At", "-f", "-"],
        input=sql,
        text=True,
        capture_output=True,
        env=env,
        check=False,
    )
    if result.returncode != 0:
        sys.stderr.write(result.stderr)
        sys.stderr.write(result.stdout)
        raise SystemExit(result.returncode)
    return result.stdout


def psql_file(path: Path, database: str) -> None:
    result = subprocess.run(
        ["psql", "-v", "ON_ERROR_STOP=1", "-X", "-q", "-d", database, "-f", str(path)],
        text=True,
        capture_output=True,
        check=False,
    )
    if result.returncode != 0:
        sys.stderr.write(result.stderr)
        sys.stderr.write(result.stdout)
        raise SystemExit(result.returncode)


def main() -> None:
    model_bytes = MODEL_PATH.read_bytes()
    model = json.loads(model_bytes)
    sql = compile_sql(model, model_bytes)
    if not SQL_PATH.exists() or SQL_PATH.read_text() != sql:
        raise SystemExit("schema/schema.sql does not match the logical model; run compile_schema.py --write")

    database = os.environ.get("BECOMUNA_DATABASE", "becomuna_canonical")
    assert_disposable(database)

    maintenance = os.environ.get("PGDATABASE", "postgres")
    if maintenance == database:
        maintenance = "postgres"
    run(
        f"SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '{database}' AND pid <> pg_backend_pid();\n"
        f"DROP DATABASE IF EXISTS {database};\n"
        f"CREATE DATABASE {database};\n",
        maintenance,
    )
    psql_file(SQL_PATH, database)

    catalog = run(
        """
SELECT 'table|' || relname || '|' || relrowsecurity || '|' || relforcerowsecurity
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY 1;

SELECT 'column|' || c.relname || '|' || a.attnum || '|' || a.attname || '|' ||
       format_type(a.atttypid, a.atttypmod) || '|' || a.attnotnull || '|' ||
       COALESCE(pg_get_expr(ad.adbin, ad.adrelid), '')
FROM pg_class c
JOIN pg_namespace n ON n.oid = c.relnamespace
JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
LEFT JOIN pg_attrdef ad ON ad.adrelid = c.oid AND ad.adnum = a.attnum
WHERE n.nspname = 'public' AND c.relkind = 'r'
ORDER BY c.relname, a.attnum;

SELECT 'constraint|' || conrelid::regclass::text || '|' || contype::text || '|' || pg_get_constraintdef(oid)
FROM pg_constraint
WHERE connamespace = 'public'::regnamespace
ORDER BY 1;

SELECT 'index|' || pg_get_indexdef(indexrelid)
FROM pg_index i
JOIN pg_class ic ON ic.oid = i.indexrelid
JOIN pg_namespace n ON n.oid = ic.relnamespace
WHERE n.nspname = 'public' AND i.indisunique AND i.indpred IS NOT NULL
ORDER BY 1;

SELECT 'partial_index|' || pg_get_indexdef(indexrelid)
FROM pg_index i
JOIN pg_class ic ON ic.oid = i.indexrelid
JOIN pg_namespace n ON n.oid = ic.relnamespace
WHERE n.nspname = 'public' AND NOT i.indisunique AND i.indpred IS NOT NULL
ORDER BY 1;

SELECT 'plain_index|' || pg_get_indexdef(i.indexrelid)
FROM pg_index i
JOIN pg_class ic ON ic.oid = i.indexrelid
JOIN pg_namespace n ON n.oid = ic.relnamespace
WHERE n.nspname = 'public' AND NOT i.indisunique AND NOT i.indisprimary AND i.indpred IS NULL
  AND NOT EXISTS (SELECT 1 FROM pg_constraint con WHERE con.conindid = i.indexrelid)
ORDER BY 1;

SELECT 'trigger|' || c.relname || '|' || t.tgname
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public' AND NOT t.tgisinternal
ORDER BY 1;

SELECT 'policy|' || c.relname || '|' || p.polname
FROM pg_policy p
JOIN pg_class c ON c.oid = p.polrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
ORDER BY 1;

SELECT 'function|' || n.nspname || '.' || p.proname
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname IN ('public', 'becomuna_auth')
  AND p.proname IN (
    'participation_decision', 'enforce_class_capacity', 'enforce_allocation_balance',
    'enforce_reservation_capacity', 'held_seats',
    'registration_availability', 'invoice_line_balance', 'session_status',
    'enforce_study_session_auth', 'enforce_activity_event', 'advance_activity_clocks',
    'enforce_session_activity_order', 'end_session_activity', 'enforce_attendance_session',
    'defer_invoice_void', 'void_invoice_lines',
    'can_read_learner', 'can_read_subject', 'can_read_invoice',
    'can_read_obligation'
  )
ORDER BY 1;

SELECT 'extension|btree_gist|' || count(*)
FROM pg_extension
WHERE extname = 'btree_gist';
""",
        database,
    )

    rows = [line for line in catalog.splitlines() if line]
    tables = {}
    columns: dict[str, list[tuple]] = {}
    constraints: dict[str, list[tuple[str, str]]] = {}
    partials = []
    scheduling_indexes = []
    plain_indexes = []
    triggers = set()
    policies = []
    functions = set()
    extension = None
    for line in rows:
        kind, rest = line.split("|", 1)
        if kind == "table":
            name, rls, force = rest.split("|")
            tables[name] = (rls, force)
        elif kind == "column":
            table, _num, name, typ, notnull, default = rest.split("|", 5)
            columns.setdefault(table, []).append((name, typ, notnull in {"t", "true"}, default))
        elif kind == "constraint":
            table, contype, definition = rest.split("|", 2)
            table = table.strip('"')
            constraints.setdefault(table, []).append((contype, definition))
        elif kind == "index":
            partials.append(rest)
        elif kind == "partial_index":
            scheduling_indexes.append(rest)
        elif kind == "plain_index":
            plain_indexes.append(rest)
        elif kind == "trigger":
            table, trigger = rest.split("|", 1)
            triggers.add((table, trigger))
        elif kind == "policy":
            policies.append(tuple(rest.split("|", 1)))
        elif kind == "function":
            functions.add(rest)
        elif kind == "extension":
            extension = rest

    expected_tables = model["tables"]
    if set(tables) != set(expected_tables):
        missing = sorted(set(expected_tables) - set(tables))
        extra = sorted(set(tables) - set(expected_tables))
        raise SystemExit(f"table mismatch missing={missing} extra={extra}")
    rls_on = {name for name, (rls, force) in tables.items() if rls in {"t", "true"} and force in {"t", "true"}}
    if rls_on != PROTECTED | FORCED_PRIVATE:
        raise SystemExit(f"row-level security mismatch enabled={sorted(rls_on)} expected={sorted(PROTECTED | FORCED_PRIVATE)}")
    forced_off = sorted(
        name for name, (rls, force) in tables.items()
        if name in PROTECTED and force not in {"t", "true"}
    )
    if forced_off:
        raise SystemExit(f"learner tables without forced row-level security: {forced_off}")

    enabled = {name for name, (rls, _force) in tables.items() if rls in {"t", "true"}}
    if enabled != PROTECTED | PRIVATE_EVIDENCE:
        raise SystemExit(f"unexpected row-level security coverage: {sorted(enabled)}")
    private_names = ", ".join("'" + name + "'" for name in sorted(PRIVATE_EVIDENCE | {"product_activity_events", "native_access_credentials", "native_access_invitations", "native_login_attempts", "account_signups", "guardian_declarations", "application_details", "application_documents", "enrollment_exits", "declared_birth_dates", "guardian_requests", "program_approvals", "saved_views", "record_favorites"}))
    exposed = run(
        "SELECT relname FROM pg_class WHERE relnamespace='public'::regnamespace "
        f"AND relname IN ({private_names}) AND "
        "(has_table_privilege('becomuna_app',oid,'SELECT,INSERT,UPDATE,DELETE') "
        "OR EXISTS (SELECT 1 FROM pg_roles r WHERE r.rolname='becomuna_api_runtime' AND has_table_privilege(r.oid,pg_class.oid,'SELECT,INSERT,UPDATE,DELETE')) "
        "OR EXISTS (SELECT 1 FROM aclexplode(coalesce(relacl,acldefault('r',relowner))) a WHERE a.grantee=0 AND a.privilege_type IN ('SELECT','INSERT','UPDATE','DELETE')))", database
    )
    if exposed:
        raise SystemExit(f"private operational evidence exposed: {exposed}")

    for name, table in expected_tables.items():
        got = columns[name]
        if [item[0] for item in got] != [column["name"] for column in table["columns"]]:
            raise SystemExit(f"column order mismatch on {name}")
        for column, actual in zip(table["columns"], got):
            _col, typ, notnull, default = actual
            if typ != TYPE_SQL[column["type"]]:
                raise SystemExit(f"type mismatch {name}.{column['name']}: {typ} != {TYPE_SQL[column['type']]}")
            if notnull != (not column["nullable"]):
                raise SystemExit(f"nullability mismatch {name}.{column['name']}")
            expected_default = column.get("default", "")
            # PostgreSQL deparses a bare text literal with an explicit ::text
            # cast. Compare its canonical representation without accepting
            # different literal values, expressions, types or nullability.
            if column["type"] == "text" and re.fullmatch(r"'(?:[^']|'')*'", expected_default):
                expected_default += "::text"
            if default != expected_default:
                raise SystemExit(f"default mismatch {name}.{column['name']}: {default!r} != {expected_default!r}")

        def normalize(definition: str) -> str:
            return definition.replace('"', "")

        defs = [(contype, normalize(definition)) for contype, definition in constraints.get(name, [])]
        pk = [definition for contype, definition in defs if contype == "p"]
        if pk != [f"PRIMARY KEY ({table['columns'][0]['name']})"]:
            raise SystemExit(f"primary key mismatch on {name}: {pk}")
        uniques = sorted(definition for contype, definition in defs if contype == "u")
        expected_uniques = sorted(
            "UNIQUE (" + ", ".join(columns_) + ")" for columns_ in table.get("unique") or []
        )
        if uniques != expected_uniques:
            raise SystemExit(f"unique mismatch on {name}: {uniques} != {expected_uniques}")
        fks = sorted(
            definition.replace(" DEFERRABLE", "")
            for contype, definition in defs
            if contype == "f"
        )
        expected_fks = []
        for constraint in table.get("structured_constraints") or []:
            if constraint["kind"] == "foreign_key":
                cols = ", ".join(constraint["columns"])
                target_cols = ", ".join(constraint["target_columns"])
                expected_fks.append(
                    f"FOREIGN KEY ({cols}) REFERENCES {constraint['target_table']}({target_cols})"
                )
        for column in table["columns"]:
            if column.get("references"):
                target_table, target_column = column["references"].split(".", 1)
                expected_fks.append(
                    f"FOREIGN KEY ({column['name']}) REFERENCES {target_table}({target_column})"
                )
        # Forward 0266 adds this link to an earlier table, because the table it
        # points to is created there. Require it exactly.
        if name == "academic_progression_decisions":
            expected_fks.append("FOREIGN KEY (rollover_id) REFERENCES school_year_rollovers(id)")
        expected_fks = sorted(expected_fks)
        if fks != expected_fks:
            raise SystemExit(f"foreign key mismatch on {name}:\n got {fks}\n want {expected_fks}")
        exclusions = [definition for contype, definition in defs if contype == "x"]
        expected_exclusion_sigs = []
        for constraint in table.get("structured_constraints") or []:
            if constraint["kind"] != "exclusion":
                continue
            body = "exclude " + " ".join(
                f"{element['expression']} with {element['operator']}"
                for element in constraint["elements"]
            )
            if constraint.get("predicate"):
                body += " where " + constraint["predicate"]
            expected_exclusion_sigs.append(signature(name + " " + body))
        got_exclusion_sigs = [signature(name + " " + definition) for definition in exclusions]
        if Counter(got_exclusion_sigs) != Counter(expected_exclusion_sigs):
            raise SystemExit(f"exclusion mismatch on {name}: {exclusions}")

    expected_partials = []
    for name, table in expected_tables.items():
        for constraint in table.get("structured_constraints") or []:
            if constraint["kind"] == "partial_unique":
                cols = " ".join(constraint["columns"])
                nulls = " nulls not distinct" if constraint.get("nulls_not_distinct") else ""
                expected_partials.append(signature(f"on {name} {cols}{nulls} where {constraint['predicate']}"))
    # Forward 0031 owns an expression-based unique index, rather than a
    # model column-list constraint. Require its full key and predicate;
    # do not exempt arbitrary partial indexes from catalog verification.
    expected_partials.append(signature(
        "on domain_events (payload ->> 'provider', payload ->> 'eventId') "
        "where aggregate_type = 'campaign_delivery' "
        "and event_kind = 'campaign.delivery.receipt_recorded'"
    ))
    got_partials = [signature(definition) for definition in partials]
    if Counter(got_partials) != Counter(expected_partials):
        raise SystemExit(f"partial unique mismatch: missing={Counter(expected_partials)-Counter(got_partials)} extra={Counter(got_partials)-Counter(expected_partials)}")

    expected_scheduling = {
        signature("on assessment_access_grants administration_id class_enrollment_id tstzrange(valid_from, valid_to, '[)') where revoked_at is null"),
        signature("on domain_events aggregate_id event_kind occurred_at where aggregate_type = 'campaign_delivery'"),
        # Forward 0106 looks up notification delivery leases and attempts the
        # same way 0030 does for campaigns.
        signature("on domain_events aggregate_id event_kind occurred_at where aggregate_type = 'notification_delivery'"),
        # Forward 0129 looks up notification digest leases and attempts the same way.
        signature("on domain_events aggregate_id event_kind occurred_at where aggregate_type = 'notification_digest'"),
        # Forward 0197 looks up calendar guest email leases and attempts the same
        # way, and claims the oldest waiting email.
        signature("on domain_events aggregate_id event_kind occurred_at where aggregate_type = 'calendar_guest_delivery'"),
        signature("on calendar_guest_deliveries created_at id where state = 'queued'"),
        # Forward 0320 finds the open invitations of an email address.
        signature("on calendar_guests email where removed_at is null"),
        signature("on instructional_track_policies course_adoption_id tstzrange(valid_from, valid_to, '[)') where state = 'published'"),
        signature("on resource_reservations space_id tstzrange(starts_at, ends_at, '[)') where state = any (array['held', 'confirmed'])"),
        signature("on generation_runs lane priority desc deadline_at created_at id where work_state = 'queued'"),
        signature("on generation_runs lease_expires_at id where lease_owner is not null"),
        # Forward 0159 finds a site's current compliance documents and the ones
        # about to expire without reading archived revisions.
        signature("on site_compliance_documents site_id where archived_at is null"),
        signature("on site_compliance_documents expires_on where archived_at is null and expires_on is not null"),
        # Forward 0265 lists a student's current emergency contacts in call order.
        signature("on emergency_contacts learner_id operation_id call_order where ended_at is null"),
        # Forward 0292 counts the notices of one announcement.
        signature("on notifications (payload ->> 'announcementId') where kind = 'announcement'"),
        # Forward 0278 finds the audit entries of a class and of a program version.
        signature("on audit_events ((details -> 'request') ->> 'classId') where action = any (array['set_registration', 'set_class_age_policy'])"),
        signature("on audit_events ((details -> 'request') ->> 'programVersionId') where object_type = 'program_command' and ((details -> 'request') ->> 'programVersionId') is not null"),
        # Forward 0294 finds attendance that was corrected since, and the hours
        # decided about a mark.
        signature("on session_attendance participant_id where not is_current"),
        signature("on verified_learning_time attendance_id where is_current"),
        # Forward 0303 finds a person by the address they verified.
        signature("on person_contacts lower(btrim(value)) where kind = 'email' and verified_at is not null"),
        # Forward 0312 lists the requests that wait for a decision.
        signature("on requirement_recognitions operation_id created_at where state = 'requested'"),
    }
    got_scheduling = {signature(definition) for definition in scheduling_indexes}
    if got_scheduling != expected_scheduling:
        raise SystemExit(f"generation scheduling index mismatch: {scheduling_indexes}")

    expected_plain = []
    for name, table in expected_tables.items():
        pk = next(column["name"] for column in table["columns"] if column.get("pk"))
        for candidate in table.get("index_candidates") or []:
            # A candidate with a condition is a partial index; its exact
            # predicate is checked with the other partial indexes above.
            if " where " in candidate:
                continue
            if candidate != pk:
                expected_plain.append(signature(f"on {name} {candidate}"))
        for index in table.get("structured_indexes") or []:
            descending = set(index.get("descending", []))
            keys = " ".join(column + (" desc" if column in descending else "")
                            for column in index["columns"])
            expected_plain.append(signature(f"on {name} {keys}"))
    # DB-01 measured composite calendar range and pagination index.
    expected_plain.append(signature("on calendar_events calendar_id starts_at id"))
    # Forward 0039 owns the composite participant scope index.
    expected_plain.append(signature("on field_trip_participants deployment_id operation_id"))
    # Forward 0055 owns the composite absence-notice day lookup index.
    expected_plain.append(signature("on attendance_absence_notices enrollment_id attendance_date"))
    # Forward 0056 owns the composite thread message ordering index.
    expected_plain.append(signature("on communication_messages thread_id sent_at id"))
    # Forward 0057 owns the pending credential artifact issuance lookup.
    expected_plain.append(signature("on credential_artifact_uploads issuance_id"))
    # Forward 0063 owns the composite managed Go Link owner listing index.
    expected_plain.append(signature("on website_go_links owner_id id"))
    # Forward 0074 owns the organization execution-state readback index.
    expected_plain.append(signature("on generation_executions organization_id state"))
    # Forward 0080 owns the composite admission review item listing index.
    expected_plain.append(signature("on admission_application_review_items application_id created_at id"))
    # Forward 0083 owns the composite offer condition listing index.
    expected_plain.append(signature("on admission_offer_conditions offer_id created_at id"))
    # Forward 0149 owns the people-circle tag and list lookup indexes.
    expected_plain.append(signature("on person_tags person_id"))
    expected_plain.append(signature("on person_tags organization_id tag_id"))
    expected_plain.append(signature("on person_lists organization_id owner_person_id"))
    expected_plain.append(signature("on person_list_members person_id"))
    # Forward 0153 owns the personal contacts owner lookup index.
    expected_plain.append(signature("on personal_contacts owner_person_id"))
    # Forward 0261 finds whether an organization has issued any award. The index
    # is on an expression, which the shared pattern reads up to its first ")".
    expected_plain.append(signature("on credential_issuances ((COALESCE((snapshot ->> 'issuerOrganizationId'::text"))
    # Forward 0287 finds a person's classes and a class's evaluations.
    expected_plain.append(signature("on class_enrollments person_id"))
    expected_plain.append(signature("on evaluations class_id"))
    # Forward 0034 owns six exact derived GIN search indexes; validate them separately.
    expected_search_indexes = {
        "CREATE INDEX shared_search_class_title_idx ON public.classes USING gin (to_tsvector('simple'::regconfig, title))",
        "CREATE INDEX shared_search_operation_name_idx ON public.operations USING gin (to_tsvector('simple'::regconfig, name))",
        "CREATE INDEX shared_search_person_name_idx ON public.persons USING gin (to_tsvector('simple'::regconfig, ((((given_name || ' '::text) || family_name) || ' '::text) || COALESCE(preferred_name, ''::text))))",
        "CREATE INDEX shared_search_program_title_idx ON public.programs USING gin (to_tsvector('simple'::regconfig, title))",
        "CREATE INDEX shared_search_site_name_idx ON public.sites USING gin (to_tsvector('simple'::regconfig, name))",
        "CREATE INDEX shared_search_tag_label_idx ON public.tags USING gin (to_tsvector('simple'::regconfig, label))",
    }
    got_search_indexes = {definition for definition in plain_indexes if " USING gin " in definition}
    if got_search_indexes != expected_search_indexes:
        raise SystemExit(f"search index mismatch: {got_search_indexes}")
    got_plain = []
    for definition in plain_indexes:
        if definition in expected_search_indexes:
            continue
        match = re.search(r"on\s+(?:public\.)?\"?([a-z0-9_]+)\"?\s+using btree\s+\(([^)]+)\)", definition, re.I)
        if not match:
            raise SystemExit(f"unparsed index: {definition}")
        got_plain.append(signature(f"on {match.group(1)} {match.group(2)}"))
    if Counter(got_plain) != Counter(expected_plain):
        raise SystemExit(f"ordinary index mismatch: missing={Counter(expected_plain)-Counter(got_plain)} extra={Counter(got_plain)-Counter(expected_plain)}")

    compare_check_expressions(database, model)

    if triggers != EXPECTED_TRIGGERS:
        raise SystemExit(f"trigger mismatch: {sorted(triggers)}")
    if policies != sorted((name, "learner_record") for name in PROTECTED):
        raise SystemExit(f"policy mismatch: {policies}")
    expected_functions = {
        "public.participation_decision",
        "public.enforce_class_capacity",
        "public.enforce_allocation_balance",
        "public.enforce_reservation_capacity",
        "public.held_seats",
        "public.registration_availability",
        "public.invoice_line_balance",
        "public.session_status",
        "public.enforce_study_session_auth",
        "public.enforce_activity_event",
        "public.advance_activity_clocks",
        "public.enforce_session_activity_order",
        "public.end_session_activity",
        "public.enforce_attendance_session",
        "public.defer_invoice_void",
        "public.void_invoice_lines",
        "becomuna_auth.can_read_learner",
        "becomuna_auth.can_read_subject",
        "becomuna_auth.can_read_invoice",
        "becomuna_auth.can_read_obligation",
    }
    if functions != expected_functions:
        raise SystemExit(f"function mismatch: {sorted(functions)}")
    if extension != "btree_gist|1":
        raise SystemExit(f"btree_gist missing: {extension}")

    column_count = sum(len(table["columns"]) for table in expected_tables.values())
    print(
        "applied schema/schema.sql "
        f"tables={len(tables)} columns={column_count} "
        f"partial_uniques={len(partials)} triggers={len(triggers)} "
        f"row_level_security={len(PROTECTED)} production_ready=false"
    )


if __name__ == "__main__":
    main()
