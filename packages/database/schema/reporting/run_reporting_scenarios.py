#!/usr/bin/env python3
"""Exercise the unallocated reporting candidate in the canonical PostgreSQL CI service.

The existing compiled 0035 baseline remains unchanged. Compile the staged model
in a temporary filesystem copy and compare with a populated 0035 upgrade.
No production migration or primary database access.
"""
from __future__ import annotations

import difflib
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

SCHEMA = Path(__file__).resolve().parents[1]
REPORTING = SCHEMA / "reporting"
sys.path.insert(0, str(SCHEMA))
from verify_schema import assert_disposable, psql_file, run  # noqa: E402

UPGRADE = "becomuna_test_reporting_upgrade"
FRESH = "becomuna_test_reporting_fresh"
CANDIDATE = REPORTING / "consolidated-forward-candidate.sql"
ORDER = (
    "capture", "capture-integrity", "dimension", "filtered-capture",
    "union", "union-capture", "quality", "quality-union",
    "governance", "actor-capture", "actor-union",
)

# Match canonical public structures as well as the separate reporting schema.
PUBLIC_CATALOG = """
WITH t AS (
 SELECT c.oid, c.relname FROM pg_class c
 WHERE c.relnamespace='public'::regnamespace
 AND c.relname IN ('metric_observations','metric_observation_sources',
                   'metric_versions','metric_definitions')
), objects AS (
 SELECT 'column' AS kind,t.relname||'.'||a.attname AS key,
        concat_ws('|',a.attnum,format_type(a.atttypid,a.atttypmod),
                  a.attnotnull,pg_get_expr(d.adbin,d.adrelid)) AS def
 FROM t JOIN pg_attribute a ON a.attrelid=t.oid
 LEFT JOIN pg_attrdef d ON d.adrelid=t.oid AND d.adnum=a.attnum
 WHERE a.attnum>0 AND NOT a.attisdropped
 UNION ALL
 SELECT 'constraint',t.relname||'.'||c.conname,pg_get_constraintdef(c.oid)
 FROM t JOIN pg_constraint c ON c.conrelid=t.oid
 UNION ALL
 SELECT 'index',t.relname||'.'||c.relname,pg_get_indexdef(i.indexrelid)
 FROM t JOIN pg_index i ON i.indrelid=t.oid JOIN pg_class c ON c.oid=i.indexrelid
 UNION ALL
 SELECT 'trigger',t.relname||'.'||g.tgname,pg_get_triggerdef(g.oid)
 FROM t JOIN pg_trigger g ON g.tgrelid=t.oid WHERE NOT g.tgisinternal
 UNION ALL
 SELECT 'acl',t.relname,concat_ws('|',c.relrowsecurity,c.relforcerowsecurity,c.relacl::text)
 FROM t JOIN pg_class c ON c.oid=t.oid
)
SELECT kind,count(*),md5(string_agg(key||'='||def,E'\\n' ORDER BY key))
FROM objects GROUP BY kind ORDER BY kind;
"""

PRIVACY = """
SELECT count(*) FROM pg_namespace n
WHERE n.nspname='becomuna_reporting'
AND NOT has_schema_privilege('becomuna_app',n.oid,'USAGE')
AND NOT has_schema_privilege('public',n.oid,'USAGE')
AND NOT EXISTS(SELECT 1 FROM pg_proc p WHERE p.pronamespace=n.oid
  AND (has_function_privilege('becomuna_app',p.oid,'EXECUTE')
       OR has_function_privilege('public',p.oid,'EXECUTE')))
AND NOT EXISTS(SELECT 1 FROM pg_class c WHERE c.relnamespace=n.oid
  AND c.relkind IN ('r','p','v','m')
  AND (has_table_privilege('becomuna_app',c.oid,'SELECT,INSERT,UPDATE,DELETE')
       OR has_table_privilege('public',c.oid,'SELECT,INSERT,UPDATE,DELETE')));
"""

def create_database(name: str) -> None:
    assert_disposable(name)
    # CI owns these specifically named databases. Refuse non-local connections.
    if os.environ.get("PGHOST") not in ("localhost", "127.0.0.1"):
        raise SystemExit("reporting candidate acceptance requires local PostgreSQL CI")
    run(f"CREATE DATABASE {name};", "postgres")


def compile_candidate(directory: Path) -> Path:
    target = directory / "database"
    shutil.copytree(SCHEMA.parent, target)
    model = target / "model" / "logical-model.json"
    staged = model.with_name("reporting-model.json")
    subprocess.run([sys.executable, str(REPORTING / "stage_model_delta.py"),
                    str(model), str(staged)], check=True)
    staged.replace(model)
    shutil.copyfile(CANDIDATE, target / "schema" / "forward" / "0036-reporting-candidate.sql")
    subprocess.run([sys.executable, str(target / "schema" / "compile_schema.py"), "--write"],
                   check=True)
    return target / "schema" / "schema.sql"


def core(name: str) -> None:
    for filename in ("core.sql", "sessions.sql", "session_completion.sql"):
        psql_file(SCHEMA / "scenarios" / filename, name)



def main() -> None:
    create_database(UPGRADE)
    create_database(FRESH)
    psql_file(SCHEMA / "schema.sql", UPGRADE)
    core(UPGRADE)
    run("BEGIN;\n" + CANDIDATE.read_text() + "\nCOMMIT;", UPGRADE)
    with tempfile.TemporaryDirectory(prefix="becomuna-reporting-") as directory:
        psql_file(compile_candidate(Path(directory)), FRESH)
    core(FRESH)
    catalog_mismatch = False
    for query in (PUBLIC_CATALOG, (REPORTING / "catalog-fingerprints.sql").read_text()):
        fresh = run(query, FRESH)
        upgraded = run(query, UPGRADE)
        if not fresh or fresh != upgraded:
            catalog_mismatch = True
            print(f"reporting catalog mismatch:\nfresh:\n{fresh}\nupgrade:\n{upgraded}", flush=True)
            detail = """
SELECT c.relname, k.conname, k.contype, pg_get_constraintdef(k.oid),
       k.convalidated, k.condeferrable, k.condeferred
FROM pg_constraint k JOIN pg_class c ON c.oid=k.conrelid
WHERE c.relnamespace='becomuna_reporting'::regnamespace
ORDER BY c.relname,k.conname,k.contype,pg_get_constraintdef(k.oid);
"""
            print("".join(difflib.unified_diff(
                run(detail, FRESH).splitlines(keepends=True),
                run(detail, UPGRADE).splitlines(keepends=True),
                fromfile="fresh constraints", tofile="upgraded constraints",
            )), flush=True)
        else:
            print(fresh, flush=True)
    for name in (UPGRADE, FRESH):
        if run(PRIVACY, name).strip() != "1":
            raise SystemExit(f"private reporting schema exposed: {name}")
        # Roll back operational reporting captures to preserve the ecosystem
        # scenario's expected root count while keeping core business facts.
        run("BEGIN;\n" + (REPORTING / "ws09a-operational-scenario.sql").read_text()
            + "\nROLLBACK;", name)
        psql_file(SCHEMA / "seed_synthetic_ecosystem.sql", name)
        result = run((REPORTING / "ws09a-aggregate-fixture.sql").read_text(), name).strip()
        if result != "t|t|t|t|t":
            raise SystemExit(f"reporting arithmetic failed: {result}")
        for scenario in ORDER:
            psql_file(REPORTING / f"ws09a-{scenario}-scenario.sql", name)
            print(f"{name}: {scenario} passed", flush=True)
    if catalog_mismatch:
        raise SystemExit("reporting catalog mismatch: scenario execution does not waive equivalence")
    print("Reporting staged fresh and populated upgrade acceptance passed", flush=True)


if __name__ == "__main__":
    main()
