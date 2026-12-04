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
    ROOT / "schema" / "scenarios" / "sessions.sql",
    ROOT / "schema" / "scenarios" / "session_completion.sql",
    ROOT / "schema" / "scenarios" / "cross_domain.sql",
    ROOT / "schema" / "scenarios" / "session_assessment_reporting.sql",
    ROOT / "schema" / "scenarios" / "facilitated_integrity.sql",
    ROOT / "schema" / "scenarios" / "reservation_lifecycle.sql",
    ROOT / "schema" / "scenarios" / "authorization.sql",
    ROOT / "schema" / "scenarios" / "authorized_commands.sql",
    ROOT / "schema" / "scenarios" / "persona_operations.sql",
    ROOT / "schema" / "scenarios" / "grade_release.sql",
    ROOT / "schema" / "scenarios" / "delivery_lifecycle.sql",
    ROOT / "schema" / "scenarios" / "assessed_delivery.sql",
    ROOT / "schema" / "scenarios" / "academic_issuance.sql",
    ROOT / "schema" / "scenarios" / "benefit_ledger.sql",
    ROOT / "schema" / "scenarios" / "commercial_lifecycle.sql",
    ROOT / "schema" / "scenarios" / "file_platform.sql",
    ROOT / "schema" / "scenarios" / "resource_meetings.sql",
    ROOT / "schema" / "scenarios" / "shared_foundation_structure.sql",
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
    psql_file(SQL_PATH, database)
    for scenario in SCENARIOS:
        psql_file(scenario, database)
    run_concurrency(database)
    # Draft resource candidate acceptance on the existing disposable database.
    # Move these into the canonical forward artifact and SCENARIOS once the
    # serial migration number is allocated. Never apply candidates to primary.
    for candidate in (
        "resource-grant-lifecycle.sql",
        "class-session-meeting-launch.sql",
        "resource-grant-lifecycle-scenario.sql",
    ):
        psql_file(ROOT / "schema" / "candidates" / candidate, database)
    print(
        "scenarios passed database="
        + database
        + " files=" + ",".join(str(p.relative_to(ROOT)) for p in SCENARIOS)
        + " production_ready=false"
    )


if __name__ == "__main__":
    main()
