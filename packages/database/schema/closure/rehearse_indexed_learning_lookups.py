#!/usr/bin/env python3
"""Run installed indexed learning acceptance on disposable local PG18.

Requires BECOMUNA_DISPOSABLE=1 and explicit PGHOST=localhost, 127.0.0.1,
or ::1. Uses a new uniquely named database and drops only that database.
No migration registration, production connection, or existing database reset.
"""

from __future__ import annotations

import os
import sys
from pathlib import Path
from uuid import uuid4

SCHEMA = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SCHEMA))

from run_scenarios import SCENARIOS  # noqa: E402
from verify_schema import SQL_PATH, assert_disposable, psql_file, run  # noqa: E402


def main() -> None:
    if os.environ.get("PGHOST") not in ("localhost", "127.0.0.1", "::1"):
        raise SystemExit("explicit loopback PGHOST is required")
    # Prevent libpq service definitions or hostaddr from redirecting the host.
    if any(os.environ.get(name) for name in ("PGSERVICE", "PGSERVICEFILE", "PGHOSTADDR")):
        raise SystemExit("unset PGSERVICE, PGSERVICEFILE and PGHOSTADDR")
    database = "becomuna_test_learning_lookup_" + uuid4().hex[:16]
    assert_disposable(database)
    version = int(run("SHOW server_version_num;", "postgres").strip())
    if version // 10000 != 18:
        raise SystemExit("PostgreSQL 18 is required")
    # No DROP IF EXISTS or termination of existing connections.
    run(f"CREATE DATABASE {database};", "postgres")
    try:
        psql_file(SQL_PATH, database)
        for fixture in SCENARIOS:
            psql_file(fixture, database)
            if fixture.name == "grade_release.sql":
                break
        else:
            raise SystemExit("canonical grade-release fixture not registered")
        psql_file(
            SCHEMA / "closure" / "indexed-learning-lookup-rehearsal.sql",
            database,
        )
        installed = run(
            "SELECT count(*) FROM pg_proc p JOIN pg_namespace n "
            "ON n.oid=p.pronamespace WHERE n.nspname='becomuna_auth' "
            "AND p.proname IN ('my_assignment_recipient_by_id',"
            "'teacher_submission_by_id');",
            database,
        ).strip()
        if installed != "2":
            raise SystemExit("installed lookup projections are missing")
        print("Restricted installed lookup parity verified.")
    finally:
        run(f"DROP DATABASE {database};", "postgres")


if __name__ == "__main__":
    main()
