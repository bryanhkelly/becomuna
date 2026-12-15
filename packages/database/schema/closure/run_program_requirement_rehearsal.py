#!/usr/bin/env python3
"""Compile and exercise the unallocated PAP graph on a local disposable DB.
No canonical files are changed. The candidate DDL, fixture grants, synthetic
facts and command writes are inside one transaction that is always rolled back.
Requires an already prepared becomuna_test_core from canonical db:scenarios.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlparse, urlunparse

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))
from compile_schema import MODEL_PATH, compile_sql, table_order  # noqa: E402

TABLES = {"program_requirement_nodes", "program_requirement_edges"}


def candidate_ddl() -> str:
    model = json.loads(MODEL_PATH.read_text(encoding="utf-8"))
    delta = json.loads(
        (HERE / "program-requirement-adoption-model-delta.json").read_text(encoding="utf-8")
    )
    if delta["status"] != "unallocated_model_delta" or set(delta["tables"]) != TABLES:
        raise SystemExit("unexpected candidate delta")
    if TABLES & model["tables"].keys():
        raise SystemExit("candidate table already canonical: reconcile allocation first")
    model["tables"].update(delta["tables"])
    compiled = compile_sql(model, json.dumps(model).encode("utf-8"))
    statements = []
    for name in table_order(model):
        if name not in TABLES:
            continue
        matches = re.findall(
            rf'^CREATE TABLE "{name}" \(\n.*?^\);$', compiled, re.M | re.S
        )
        if len(matches) != 1:
            raise SystemExit(f"candidate DDL extraction failed: {name}")
        statements.extend(matches)
        statements.extend(
            re.findall(rf'^COMMENT ON TABLE "{name}" IS .*?;$', compiled, re.M)
        )
    indexes = [
        line for line in compiled.splitlines()
        if re.match(r'^CREATE (?:UNIQUE )?INDEX ', line)
        and any(f' ON "{name}" ' in line for name in TABLES)
    ]
    if len(statements) != 4 or len(indexes) != 6:
        raise SystemExit("candidate structural/index extraction mismatch")
    return "\n".join(statements + indexes)


def main() -> None:
    if os.environ.get("BECOMUNA_DISPOSABLE") != "1":
        raise SystemExit("BECOMUNA_DISPOSABLE=1 required")
    url = urlparse(os.environ.get("BECOMUNA_ADMIN_URL", ""))
    if url.scheme not in {"postgresql", "postgres"} or url.hostname not in {
        "localhost", "127.0.0.1", "::1"
    }:
        raise SystemExit("local disposable PostgreSQL admin URL required")
    target = urlunparse(url._replace(path="/becomuna_test_core", query="", fragment=""))
    guard = """
BEGIN;
DO $$ BEGIN
 IF current_database() <> 'becomuna_test_core' THEN
   RAISE EXCEPTION 'disposable test database required';
 END IF;
 IF to_regclass('public.program_requirement_nodes') IS NOT NULL
    OR to_regclass('public.program_requirement_edges') IS NOT NULL THEN
   RAISE EXCEPTION 'candidate tables already exist';
 END IF;
END $$;
"""
    scripts = [
        guard,
        candidate_ddl(),
        (HERE / "program-requirement-adoption-guards.sql").read_text(encoding="utf-8"),
        (HERE / "program-requirement-draft-commands.sql").read_text(encoding="utf-8"),
        (HERE / "program-requirement-draft-scenario.sql").read_text(encoding="utf-8"),
        "ROLLBACK;",
        "SELECT to_regclass('public.program_requirement_nodes') IS NULL AS rolled_back;",
    ]
    subprocess.run(
        ["psql", "-X", "-v", "ON_ERROR_STOP=1", "-d", target],
        input="\n".join(scripts), text=True, check=True,
    )
    print("PAP unallocated draft graph rehearsal passed (rolled back)")


if __name__ == "__main__":
    main()
