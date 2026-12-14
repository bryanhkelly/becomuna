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
    ROOT / "schema" / "scenarios" / "session_completion.sql",
    ROOT / "schema" / "scenarios" / "cross_domain.sql",
    ROOT / "schema" / "scenarios" / "session_assessment_reporting.sql",
    ROOT / "schema" / "scenarios" / "facilitated_integrity.sql",
    ROOT / "schema" / "scenarios" / "reservation_lifecycle.sql",
    ROOT / "schema" / "scenarios" / "authorization.sql",
    ROOT / "schema" / "scenarios" / "authorized_commands.sql",
    ROOT / "schema" / "scenarios" / "persona_operations.sql",
    ROOT / "schema" / "candidates" / "joint03-acceptance.sql",
    ROOT / "schema" / "scenarios" / "grade_release.sql",
    ROOT / "schema" / "scenarios" / "delivery_lifecycle.sql",
    ROOT / "schema" / "scenarios" / "assessed_delivery.sql",
    ROOT / "schema" / "scenarios" / "academic_issuance.sql",
    ROOT / "schema" / "scenarios" / "benefit_ledger.sql",
    ROOT / "schema" / "scenarios" / "commercial_lifecycle.sql",
    ROOT / "schema" / "scenarios" / "file_platform.sql",
    ROOT / "schema" / "scenarios" / "resource_meetings.sql",
    ROOT / "schema" / "scenarios" / "shared_foundation_structure.sql",
    ROOT / "schema" / "scenarios" / "resource_grants_meeting_launch.sql",
    ROOT / "schema" / "candidates" / "contextual-messaging-scenario.sql",
    ROOT / "schema" / "candidates" / "student-safeguarding-readiness-scenario.sql",
    ROOT / "schema" / "candidates" / "student-support-lifecycle-scenario.sql",
    ROOT / "schema" / "scenarios" / "friendly_site_identity.sql",
    ROOT / "schema" / "scenarios" / "managed_go_links.sql",
    ROOT / "schema" / "scenarios" / "instruction_participant_scope.sql",
    ROOT / "schema" / "scenarios" / "knowledge_generation_dispatch.sql",
    ROOT / "schema" / "scenarios" / "knowledge_production.sql",
    ROOT / "schema" / "scenarios" / "launch_foundation.sql",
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
    verify_curriculum_migration_staging()
    psql_file(SQL_PATH, database)
    run_curriculum_candidate_acceptance(database)
    for scenario in SCENARIOS:
        psql_file(scenario, database)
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
    print("class and deployment award lifecycle and private artifacts passed (rolled back)")
    psql_file(ROOT / "schema" / "scenarios" / "report_card_configuration.sql", database)
    print("report card configuration and teacher checkpoints passed (rolled back)")
    psql_file(ROOT / "schema" / "scenarios" / "learner_credential_access.sql", database)
    print("learner credential access grants passed (rolled back)")
    run_migrated_media_acceptance(maintenance)
    print(
        "scenarios passed database="
        + database
        + " files=" + ",".join(str(p.relative_to(ROOT)) for p in SCENARIOS)
        + " production_ready=false"
    )


def verify_curriculum_migration_staging() -> None:
    """Verify staged compilation, migrations and catalogs with the canonical runner."""
    import subprocess
    import tempfile

    script = ROOT / "schema" / "closure" / "stage_curriculum_marketplace.py"
    with tempfile.TemporaryDirectory(prefix="becomuna-curriculum-stage-") as directory:
        subprocess.run(
            [sys.executable, str(script), str(Path(directory) / "repository"), "--verify"],
            check=True,
        )


def run_curriculum_candidate_acceptance(database: str) -> None:
    """Prove ordered candidate assembly against a canonical disposable baseline.

    Roll back the candidate DDL, ACLs and synthetic rows together. This is not a
    registered migration, an application grant, or production acceptance.
    """
    assert_disposable(database)
    if not database.startswith("becomuna_test_"):
        raise SystemExit("curriculum candidate acceptance requires becomuna_test_*")
    closure = ROOT / "schema" / "closure"
    ordered = [
        "curriculum-license-replay-candidate.sql",
        "curriculum-purchase-preconditions-candidate.sql",
        "curriculum-license-fulfillment-candidate.sql",
        "curriculum-marketplace-order-candidate.sql",
        "curriculum-commerce-candidate.sql",
        "curriculum-licensed-adoption-candidate.sql",
        "curriculum-refund-candidate.sql",
        "curriculum-supplier-earnings-candidate.sql",
        "curriculum-distribution-rights-candidate.sql",
        "curriculum-marketplace-read-candidate.sql",
        "curriculum-offering-publication-candidate.sql",
        "curriculum-offering-pricing-candidate.sql",
        "curriculum-commercial-terms-candidate.sql",
        "curriculum-payable-review-candidate.sql",
        "curriculum-local-delivery-candidate.sql",
    ]

    def scenario_body(name: str) -> str:
        source = (closure / name).read_text()
        start = source.index("BEGIN;")
        end = source.rindex("ROLLBACK;")
        if source[end:].strip() != "ROLLBACK;":
            raise SystemExit(f"unexpected scenario transaction boundary: {name}")
        return source[start + len("BEGIN;"):end]

    # The compiled schema and migration runner need not create a login role.
    # Model the existing name with a transaction-local NOLOGIN role if absent.
    # No membership, privilege, password or persistent role change is introduced.
    role = """
DO $role$
BEGIN
    IF to_regrole('becomuna_api_runtime') IS NULL THEN
        CREATE ROLE becomuna_api_runtime NOLOGIN NOSUPERUSER NOBYPASSRLS NOINHERIT;
    END IF;
END $role$;
"""
    before = run(
        "SELECT to_regprocedure('becomuna_auth.submit_curriculum_purchase(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid)') IS NULL;",
        database,
    ).strip()
    if before != "t":
        raise SystemExit("curriculum candidate already installed; do not overlay it")
    fragments = ["BEGIN;", role]
    for index, name in enumerate(ordered):
        fragments.append((closure / name).read_text())
        if index == 1:
            fragments.extend([
                "SAVEPOINT preconditions;",
                scenario_body("curriculum-purchase-preconditions-scenario.sql"),
                "ROLLBACK TO SAVEPOINT preconditions;",
                "RELEASE SAVEPOINT preconditions;",
            ])
    fragments.extend([
        scenario_body("curriculum-license-fulfillment-scenario.sql"),
        "ROLLBACK;",
    ])
    run("\n".join(fragments), database)
    after = run(
        "SELECT to_regprocedure('becomuna_auth.submit_curriculum_purchase(uuid,text,uuid,uuid,uuid,uuid,uuid,uuid)') IS NULL;",
        database,
    ).strip()
    if after != before:
        raise SystemExit("curriculum candidate escaped rollback")
    print(f"{database}: curriculum candidate assembly and scenarios passed (rolled back)")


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
    run_curriculum_candidate_acceptance(database)
    psql_file(ROOT / "schema" / "fixtures" / "api_foundation_seed.sql", database)
    psql_file(repository / "apps" / "api" / "tests" / "integration" / "fixtures" / "instruction_delivery.sql", database)
    psql_file(ROOT / "schema" / "closure" / "classroom-rehearsal-media-scenario.sql", database)
    print("classroom rehearsal media eligibility passed on migrated chain (rolled back)")


if __name__ == "__main__":
    main()
