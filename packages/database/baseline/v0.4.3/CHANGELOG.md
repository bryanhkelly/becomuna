# V0.4.3 changes relative to V0.4.2

## Added tables

- `academic_course_specifications` — Institution-approved academic mapping of a published course version
- `academic_gpa_policies` — Versioned institution-specific GPA and repeated-course policy
- `assurance_case_tasks` — Shared remediation task linked to assurance finding
- `assurance_cases` — Operational quality/control finding and remediation context
- `commercial_contract_parties` — Contract participant and economic role
- `commercial_contracts` — Accepted economic/service agreement distinct from affiliation
- `content_manifest_items` — Pinned asset and rights evidence
- `content_manifests` — Frozen content/rights manifest for a released definition
- `content_withdrawals` — Effective rights or safety withdrawal independent of historical release
- `contractual_milestones` — Contract delivery or payment milestone
- `curriculum_external_refs` — External course/version/lesson/activity identifiers with typed endpoints
- `curriculum_imports` — Rights-aware curriculum interchange/import job
- `financial_receipts` — Immutable issued receipt for settled payment or refund
- `geographic_area_versions` — Historical boundary and source vintage for a stable area
- `grading_periods` — Optional reporting period within an academic term
- `health_compliance_records` — Restricted health requirement evidence and review
- `instructional_capacity_commitments` — Seats committed against provider capacity and canonical Class
- `instructional_capacity_offers` — Provider offered capacity in a dated availability window
- `jurisdiction_profiles` — Versioned reviewed jurisdiction requirements and source evidence
- `payment_provider_events` — Verified provider event for payment/refund reconciliation
- `requirement_exceptions` — Authorized and time-bound exception to requirement applicability
- `return_to_participation_clearances` — Health clearance applicable to school and non-school operations
- `schedule_template_periods` — Recurring timetable block
- `schedule_templates` — Reusable local-time timetable pattern, not another calendar
- `study_group_attendance` — Observed study group participation
- `study_group_sessions` — Study group meeting linked to common calendar event
- `submission_annotations` — Instructor feedback anchored to a submitted revision

## Changed tables (includes normalized CHECK metadata)

`academic_framework_versions`, `academic_progression_decisions`, `academic_recognition_decisions`, `academic_record_issuances`, `academic_student_records`, `account_person_grants`, `accounts`, `activities`, `admission_decisions`, `admission_offers`, `applications`, `assessment_accommodation_decisions`, `assessment_administrations`, `assessment_attempts`, `assessment_form_groups`, `assessment_items`, `assessment_version_items`, `assessment_versions`, `asset_rights_grants`, `assignments`, `attendance_excuses`, `brand_versions`, `calendar_events`, `campaign_deliveries`, `campaign_recipients`, `campaigns`, `class_curriculum_adoptions`, `class_enrollments`, `class_grading_policies`, `class_outcomes`, `class_sessions`, `class_staff_assignments`, `classes`, `communication_preferences`, `competency_determinations`, `competency_versions`, `completion_policy_versions`, `conference_bookings`, `conference_notes`, `conference_series`, `consents`, `content_licenses`, `course_adoptions`, `course_versions`, `credential_versions`, `curriculum_pack_versions`, `curriculum_supplement_revisions`, `daily_attendance`, `deployment_blueprint_versions`, `deployments`, `distribution_agreements`, `enrollments`, `entitlements`, `entity_refs`, `equipment_assets`, `equipment_events`, `evaluation_revisions`, `feedback_items`, `field_trip_attendance`, `field_trip_participants`, `field_trips`, `funding_applications`, `funding_awards`, `funding_budget_versions`, `funding_claims`, `funding_disbursements`, `funding_opportunities`, `funding_programs`, `funding_reporting_obligations`, `geographic_areas`, `geographic_relationships`, `grading_policy_versions`, `grading_scale_versions`, `grading_scales`, `graduation_decisions`, `graduation_requirements`, `incidents`, `initiatives`, `instructional_presentations`, `instructional_track_versions`, `interest_event_registrations`, `invoices`, `item_versions`, `launch_workflows`, `learner_benefit_entries`, `learner_benefits`, `learner_competency_decisions`, `learner_requirement_assignments`, `marketing_package_artifacts`, `marketing_package_releases`, `metric_versions`, `networks`, `notification_deliveries`, `notifications`, `offering_versions`, `offerings`, `official_academic_grades`, `operating_authorizations`, `operations`, `organizations`, `partner_payables`, `payments`, `person_contacts`, `person_relationships`, `persons`, `pickup_events`, `presentation_approvals`, `professional_compensation_terms`, `professional_qualifications`, `professional_service_engagements`, `professional_service_offerings`, `program_versions`, `programs`, `prospects`, `publication_review_decisions`, `qualification_applications`, `qualification_decision_conditions`, `qualification_decisions`, `qualification_evidence_requests`, `qualification_versions`, `refunds`, `registration_windows`, `relationship_types`, `relationships`, `reporting_grants`, `requirement_evaluations`, `requirement_versions`, `resource_reservations`, `rubric_versions`, `safeguarding_case_access`, `safeguarding_cases`, `safeguarding_events`, `safeguarding_external_reports`, `safeguarding_reports`, `scheduled_reminders`, `seat_reservations`, `session_attendance`, `session_control_events`, `session_delivery_runs`, `session_presence_evidence`, `site_geographic_assignments`, `sites`, `spaces`, `study_groups`, `submissions`, `subscriptions`, `supervision_duty_events`, `support_actions`, `support_plans`, `support_referrals`, `survey_campaigns`, `survey_definitions`, `survey_questions`, `survey_versions`, `technology_readiness_evaluations`, `waitlist_entries`, `website_domains`, `website_form_versions`, `website_forms`, `website_go_links`, `website_publications`, `website_revisions`, `website_template_versions`, `websites`, `work_tasks`

No tables removed.
