#!/usr/bin/env python3
"""Apply the compiled schema to a disposable database and run core scenarios."""

from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "schema"))
from verify_schema import SQL_PATH, assert_disposable, psql_file, run  # noqa: E402

from concurrency_scenarios import run_concurrency  # noqa: E402

SCENARIOS = [
    ROOT / "schema" / "scenarios" / "core.sql",
    ROOT / "schema" / "scenarios" / "db01_structural_integrity.sql",
    ROOT / "schema" / "scenarios" / "db01_field_trip_scope.sql",
    ROOT / "schema" / "scenarios" / "sessions.sql",
    ROOT / "schema" / "scenarios" / "calendar_event_child.sql",
    ROOT / "schema" / "scenarios" / "session_completion.sql",
    ROOT / "schema" / "scenarios" / "cross_domain.sql",
    ROOT / "schema" / "scenarios" / "session_assessment_reporting.sql",
    ROOT / "schema" / "scenarios" / "facilitated_integrity.sql",
    ROOT / "schema" / "scenarios" / "reservation_lifecycle.sql",
    ROOT / "schema" / "scenarios" / "room_reservation_exclusion.sql",
    ROOT / "schema" / "scenarios" / "public_organization_events.sql",
    ROOT / "schema" / "scenarios" / "calendar_lookups.sql",
    ROOT / "schema" / "scenarios" / "calendar_notifications.sql",
    ROOT / "schema" / "scenarios" / "personal_calendar_invitees.sql",
    ROOT / "schema" / "scenarios" / "calendar_guests.sql",
    ROOT / "schema" / "scenarios" / "notification_channel_policy.sql",
    ROOT / "schema" / "scenarios" / "notification_quiet_hours.sql",
    ROOT / "schema" / "scenarios" / "notification_digests.sql",
    ROOT / "schema" / "scenarios" / "notification_delivery_controls.sql",
    ROOT / "schema" / "scenarios" / "authorization.sql",
    ROOT / "schema" / "scenarios" / "gradebook_basics.sql",
    ROOT / "schema" / "scenarios" / "gradebook_categories.sql",
    ROOT / "schema" / "scenarios" / "gradebook_rubrics.sql",
    ROOT / "schema" / "scenarios" / "gradebook_published_work.sql",
    ROOT / "schema" / "scenarios" / "gpa_and_academic_standing.sql",
    ROOT / "schema" / "scenarios" / "admission_questions_and_references.sql",
    ROOT / "schema" / "scenarios" / "admission_to_class.sql",
    ROOT / "schema" / "scenarios" / "program_sites_and_requests.sql",
    ROOT / "schema" / "scenarios" / "authorized_commands.sql",
    ROOT / "schema" / "scenarios" / "persona_operations.sql",
    ROOT / "schema" / "candidates" / "joint03-acceptance.sql",
    ROOT / "schema" / "scenarios" / "grade_release.sql",
    ROOT / "schema" / "scenarios" / "class_announcements_and_alerts.sql",
    ROOT / "schema" / "scenarios" / "notification_web_push.sql",
    ROOT / "schema" / "scenarios" / "delivery_lifecycle.sql",
    ROOT / "schema" / "scenarios" / "classroom_adult_departure.sql",
    ROOT / "schema" / "scenarios" / "class_age_policy.sql",
    ROOT / "schema" / "scenarios" / "program_configuration.sql",
    ROOT / "schema" / "scenarios" / "program_configuration_cleanup.sql",
    ROOT / "schema" / "scenarios" / "program_rules.sql",
    ROOT / "schema" / "scenarios" / "program_calendar.sql",
    ROOT / "schema" / "scenarios" / "program_admission_pricing.sql",
    ROOT / "schema" / "scenarios" / "program_publication.sql",
    ROOT / "schema" / "scenarios" / "website_design_catalog.sql",
    ROOT / "schema" / "scenarios" / "site_website_preview_offerings.sql",
    ROOT / "schema" / "scenarios" / "website_program_listing.sql",
    ROOT / "schema" / "scenarios" / "website_site_brand.sql",
    ROOT / "schema" / "scenarios" / "school_operations.sql",
    ROOT / "schema" / "scenarios" / "site_story_consent.sql",
    ROOT / "schema" / "scenarios" / "site_story.sql",
    ROOT / "schema" / "scenarios" / "site_device_administration.sql",
    ROOT / "schema" / "scenarios" / "assessed_delivery.sql",
    ROOT / "schema" / "scenarios" / "academic_issuance.sql",
    ROOT / "schema" / "scenarios" / "benefit_ledger.sql",
    ROOT / "schema" / "scenarios" / "commercial_lifecycle.sql",
    ROOT / "schema" / "scenarios" / "file_platform.sql",
    ROOT / "schema" / "scenarios" / "submitted_file_names.sql",
    ROOT / "schema" / "scenarios" / "resource_meetings.sql",
    ROOT / "schema" / "scenarios" / "shared_foundation_structure.sql",
    ROOT / "schema" / "scenarios" / "resource_grants_meeting_launch.sql",
    ROOT / "schema" / "candidates" / "contextual-messaging-scenario.sql",
    ROOT / "schema" / "candidates" / "student-safeguarding-readiness-scenario.sql",
    ROOT / "schema" / "candidates" / "student-support-lifecycle-scenario.sql",
    ROOT / "schema" / "scenarios" / "friendly_site_identity.sql",
    ROOT / "schema" / "candidates" / "site-profile-settings-scenario.sql",
    ROOT / "schema" / "scenarios" / "managed_go_links.sql",
    ROOT / "schema" / "candidates" / "public-website-class-actions-scenario.sql",
    ROOT / "schema" / "scenarios" / "instruction_participant_scope.sql",
    ROOT / "schema" / "scenarios" / "knowledge_generation_dispatch.sql",
    ROOT / "schema" / "scenarios" / "knowledge_production.sql",
    ROOT / "schema" / "scenarios" / "curriculum_plan_boundaries.sql",
    ROOT / "schema" / "scenarios" / "organization_event_registration.sql",
    ROOT / "schema" / "scenarios" / "ai_job_execution_durability.sql",
    ROOT / "schema" / "scenarios" / "launch_foundation.sql",
    ROOT / "schema" / "scenarios" / "learner_journey_notifications.sql",
    ROOT / "schema" / "scenarios" / "learning_requirement_automation.sql",
    ROOT / "schema" / "scenarios" / "review_recording_attendance.sql",
    ROOT / "schema" / "scenarios" / "site_launch_approval.sql",
    ROOT / "schema" / "scenarios" / "staff_colleagues.sql",
    ROOT / "schema" / "scenarios" / "class_completion.sql",
    ROOT / "schema" / "scenarios" / "join_and_share_reads.sql",
    ROOT / "schema" / "scenarios" / "my_work_items.sql",
    ROOT / "schema" / "scenarios" / "site_leader_self_approval.sql",
    ROOT / "schema" / "scenarios" / "site_approval_covers_programs.sql",
    ROOT / "schema" / "scenarios" / "record_choices.sql",
    ROOT / "schema" / "scenarios" / "private_messages.sql",
    ROOT / "schema" / "scenarios" / "alerts_name_the_sender.sql",
    ROOT / "schema" / "scenarios" / "notifications_name_the_learner.sql",
    ROOT / "schema" / "scenarios" / "notification_follow_through.sql",
    ROOT / "schema" / "scenarios" / "child_conversations.sql",
    ROOT / "schema" / "scenarios" / "messages_about_records.sql",
    ROOT / "schema" / "scenarios" / "announcements_and_follow_up.sql",
    ROOT / "schema" / "scenarios" / "safety_alerts.sql",
    ROOT / "schema" / "scenarios" / "child_safety_workflows.sql",
    ROOT / "schema" / "scenarios" / "safety_roles_and_reporting.sql",
    ROOT / "schema" / "scenarios" / "study_group_policy_text.sql",
    ROOT / "schema" / "scenarios" / "organization_alert_administrators.sql",
    ROOT / "schema" / "scenarios" / "roles_created_when_needed.sql",
    ROOT / "schema" / "scenarios" / "safety_staff_messages.sql",
    ROOT / "schema" / "scenarios" / "room_supervisors.sql",
    ROOT / "schema" / "scenarios" / "event_people_across_scopes.sql",
    ROOT / "schema" / "scenarios" / "family_materials.sql",
    ROOT / "schema" / "scenarios" / "family_tutoring.sql",
    ROOT / "schema" / "scenarios" / "record_search.sql",
    ROOT / "schema" / "scenarios" / "saved_views_and_favorites.sql",
    ROOT / "schema" / "scenarios" / "my_learning.sql",
    ROOT / "schema" / "scenarios" / "next_things.sql",
    ROOT / "schema" / "scenarios" / "my_documents.sql",
    ROOT / "schema" / "scenarios" / "related_records.sql",
    ROOT / "schema" / "scenarios" / "administrators_highest_access.sql",
    ROOT / "schema" / "scenarios" / "enrolled_learner_affiliation.sql",
    ROOT / "schema" / "scenarios" / "enrolled_learner_guardians.sql",
    ROOT / "schema" / "scenarios" / "site_class_enrollments.sql",
    ROOT / "schema" / "scenarios" / "included_website_address.sql",
    ROOT / "schema" / "scenarios" / "site_owned_domains.sql",
    ROOT / "schema" / "scenarios" / "school_office_front_desk.sql",
    ROOT / "schema" / "scenarios" / "school_office_records.sql",
    ROOT / "schema" / "scenarios" / "school_year_rollover.sql",
    ROOT / "schema" / "scenarios" / "student_care_records.sql",
    ROOT / "schema" / "scenarios" / "attendance_letters_and_exit_codes.sql",
    ROOT / "schema" / "scenarios" / "program_pathways.sql",
    ROOT / "schema" / "scenarios" / "prior_learning.sql",
    ROOT / "schema" / "scenarios" / "registration_policies.sql",
    ROOT / "schema" / "scenarios" / "institution_time_zones.sql",
    ROOT / "schema" / "scenarios" / "class_schedule_clashes.sql",
    ROOT / "schema" / "scenarios" / "class_session_patterns.sql",
    ROOT / "schema" / "scenarios" / "class_dates.sql",
    ROOT / "schema" / "scenarios" / "institution_day_checks.sql",
    ROOT / "schema" / "scenarios" / "teaching_follow_up.sql",
    ROOT / "schema" / "scenarios" / "prospect_follow_up.sql",
    ROOT / "schema" / "scenarios" / "writing_help.sql",
    ROOT / "schema" / "scenarios" / "classroom_connect_rooms.sql",
    ROOT / "schema" / "scenarios" / "course_records.sql",
    ROOT / "schema" / "scenarios" / "after_the_last_day.sql",
    ROOT / "schema" / "scenarios" / "documents_and_course_versions.sql",
    ROOT / "schema" / "scenarios" / "ask.sql",
]


def main() -> None:
    database = os.environ.get("BECOMUNA_DATABASE", "becomuna_test_core")
    assert_disposable(database)
    maintenance = os.environ.get("PGDATABASE", "postgres")
    if maintenance == database:
        maintenance = "postgres"
    run(
        "SELECT pg_terminate_backend(pid) FROM pg_stat_activity "
        f"WHERE datname = '{database}' AND pid <> pg_backend_pid();\n"
        f"DROP DATABASE IF EXISTS {database};\n"
        f"CREATE DATABASE {database};\n",
        maintenance,
    )
    verify_curriculum_migration()
    psql_file(SQL_PATH, database)
    run_curriculum_acceptance(database)
    for scenario in SCENARIOS:
        psql_file(scenario, database)
        if scenario.name == "grade_release.sql":
            # Installed lookup projections; synthetic fixtures roll back.
            assert_disposable(database)
            if not database.startswith("becomuna_test_"):
                raise SystemExit("lookup rehearsal requires becomuna_test_*")
            psql_file(
                ROOT / "schema" / "closure" / "indexed-learning-lookup-rehearsal.sql",
                database,
            )
            print("restricted indexed learning lookup rehearsal passed (rolled back)")
    run_recent_message_history_acceptance(database)
    run_concurrency(database)
    psql_file(ROOT / "schema" / "candidates" / "professional-profile-publication-scenario.sql", database)
    print("professional profile publication scenarios passed")
    psql_file(ROOT / "schema" / "scenarios" / "study_groups.sql", database)
    print("study group canonical collaboration scenarios passed")
    psql_file(ROOT / "schema" / "candidates" / "attendance-restoration-scenario.sql", database)
    print("attendance candidate authorization and lineage scenarios passed (rolled back)")
    psql_file(ROOT / "schema" / "candidates" / "attendance-operations-scenario.sql", database)
    print("attendance schedule and batch scenarios passed (rolled back)")
    psql_file(ROOT / "schema" / "candidates" / "attendance-site-verification-scenario.sql", database)
    print("attendance exact-site and facilitated verification scenarios passed (rolled back)")
    psql_file(ROOT / "schema" / "candidates" / "attendance-advance-notices-scenario.sql", database)
    print("advance absence notices passed (rolled back)")
    psql_file(ROOT / "schema" / "candidates" / "admission-application-readback-scenario.sql", database)
    print("admission application readback passed (rolled back)")
    psql_file(ROOT / "schema" / "candidates" / "registrar-admission-queue-scenario.sql", database)
    print("registrar admission queue passed (rolled back)")
    psql_file(ROOT / "schema" / "candidates" / "report-cards-credential-read-projections-scenario.sql", database)
    print("report card and credential read projections passed (rolled back)")
    psql_file(ROOT / "schema" / "candidates" / "class-completion-award-lifecycle-scenario.sql", database)
    psql_file(ROOT / "schema" / "scenarios" / "credential_verification.sql", database)
    print("class and deployment award lifecycle and private artifacts passed (rolled back)")
    psql_file(ROOT / "schema" / "scenarios" / "report_card_configuration.sql", database)
    print("report card configuration and teacher checkpoints passed (rolled back)")
    psql_file(ROOT / "schema" / "scenarios" / "learner_credential_access.sql", database)
    print("learner credential access grants passed (rolled back)")
    run_self_role_invitation_acceptance(maintenance)
    run_migrated_media_acceptance(maintenance)
    print(
        "scenarios passed database="
        + database
        + " files=" + ",".join(str(p.relative_to(ROOT)) for p in SCENARIOS)
        + " production_ready=false"
    )


def run_recent_message_history_acceptance(database: str) -> None:
    """Rehearse recent paging on this catalog and prove the candidate rolls back."""
    assert_disposable(database)
    if not database.startswith("becomuna_test_"):
        raise SystemExit("recent history acceptance requires becomuna_test_*")
    catalog = (
        "SELECT pg_get_functiondef("
        "'becomuna_auth.list_internal_thread_messages(uuid,text,uuid,integer,uuid)'::regprocedure), "
        "to_regprocedure('becomuna_auth.list_recent_message_history(uuid,text,uuid,integer,timestamptz,uuid)') "
        "IS NULL, "
        "to_regprocedure('becomuna_auth.list_internal_thread_message_page(uuid,text,uuid,integer,uuid,timestamptz,boolean)') "
        "IS NULL;\n"
    )
    before = run(catalog, database)
    if not before.rstrip().endswith("|t|t"):
        raise SystemExit("recent history candidate is already installed")
    psql_file(ROOT / "schema" / "candidates" / "recent-message-history-scenario.sql", database)
    if run(catalog, database) != before:
        raise SystemExit("recent history candidate changed the installed catalog")
    print(f"{database}: chronological message history candidate passed (rolled back)")


def run_self_role_invitation_acceptance(maintenance: str) -> None:
    """Prove pending-to-active permission across commits in a dedicated catalog."""
    database = "becomuna_test_self_role_invitations"
    assert_disposable(database)
    if maintenance == database:
        maintenance = "postgres"
    run(
        f"DROP DATABASE IF EXISTS {database} WITH (FORCE);\n"
        f"CREATE DATABASE {database};\n",
        maintenance,
    )
    try:
        psql_file(SQL_PATH, database)
        psql_file(ROOT / "schema" / "candidates" / "self-role-invitations-scenario.sql", database)
    finally:
        run(f"DROP DATABASE IF EXISTS {database} WITH (FORCE);", maintenance)
    print("self-role invitation discovery and committed workspace readback passed")


def verify_curriculum_migration() -> None:
    """Verify the registered migration and installed grants on canonical disposable catalogs."""
    from closure.stage_curriculum_marketplace import verify_staged

    verify_staged(ROOT.parents[1], "0071-curriculum-marketplace")


def run_curriculum_acceptance(database: str) -> None:
    """Exercise installed commands, without overlaying candidate DDL or temporary grants."""
    assert_disposable(database)
    if not database.startswith("becomuna_test_"):
        raise SystemExit("curriculum acceptance requires becomuna_test_*")
    scenario = ROOT / "schema" / "closure" / "curriculum-license-fulfillment-scenario.sql"
    run("SET becomuna.curriculum_activation_rehearsal = 'on';\n" + scenario.read_text(), database)
    print(f"{database}: registered curriculum lifecycle passed (rolled back)")


def run_migrated_media_acceptance(maintenance: str) -> None:
    """Classroom rehearsal media (0058) on the numbered migration chain with the
    API foundation seed and instruction delivery fixture it was written against."""
    import subprocess
    from urllib.parse import quote

    database = "becomuna_test_classroom_media"
    assert_disposable(database)
    run(
        f"DROP DATABASE IF EXISTS {database} WITH (FORCE);\n"
        f"CREATE DATABASE {database};\n",
        maintenance,
    )
    user = quote(os.environ.get("PGUSER", "postgres"), safe="")
    password = os.environ.get("PGPASSWORD")
    credentials = user + (":" + quote(password, safe="") if password else "")
    host = os.environ.get("PGHOST", "localhost")
    port = os.environ.get("PGPORT", "5432")
    repository = ROOT.parents[1]
    subprocess.run(
        ["node", "scripts/db-migrate.mjs"],
        cwd=repository,
        env={
            **os.environ,
            "MIGRATION_DATABASE_URL": f"postgresql://{credentials}@{host}:{port}/{database}",
            "BECOMUNA_ALLOW_DATABASE_MIGRATION": "1",
        },
        check=True,
        capture_output=True,
    )
    run_curriculum_acceptance(database)
    # Rehearse the unregistered policy text only inside its rollback
    # transaction, on the fully migrated catalog as well as the fresh schema.
    run_recent_message_history_acceptance(database)
    psql_file(ROOT / "schema" / "fixtures" / "api_foundation_seed.sql", database)
    psql_file(ROOT / "schema" / "closure" / "classroom-rehearsal-media-scenario.sql", database)
    print("classroom rehearsal media eligibility passed on migrated chain (rolled back)")


if __name__ == "__main__":
    main()
