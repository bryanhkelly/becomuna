#!/usr/bin/env python3
"""Exercise canonical reporting on fresh and populated upgrade databases.

Use the existing migration runner through 0035, populate operational facts,
then execute the full canonical migration runner. Compare against compiled schema.
No production migration or primary database access.
"""
from __future__ import annotations

import difflib
import json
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
ROOT = SCHEMA.parents[2]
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


def migrate(name: str, through_0035: bool = False) -> None:
    env = dict(os.environ, MIGRATION_DATABASE_URL=f"postgresql://postgres:postgres@localhost:5432/{name}",
               BECOMUNA_ALLOW_DATABASE_MIGRATION="1")
    runner = ROOT / "scripts" / "db-migrate.mjs"
    if not through_0035:
        subprocess.run(["node", str(runner)], check=True, env=env)
        return
    # The canonical runner is unchanged; a disposable manifest copy stops at
    # the actual frozen predecessor, not an invented migration history.
    with tempfile.TemporaryDirectory(prefix="becomuna-reporting-upgrade-") as directory:
        target = Path(directory)
        scripts = target / "scripts"
        scripts.mkdir()
        shutil.copyfile(runner, scripts / runner.name)
        copied_schema = target / "packages" / "database" / "schema"
        shutil.copytree(SCHEMA, copied_schema)
        manifest_path = copied_schema / "migrations" / "manifest.json"
        manifest = json.loads(manifest_path.read_text())
        versions = [migration["version"] for migration in manifest["migrations"]]
        predecessor = versions.index("0035-operational-closure")
        assert versions[predecessor + 1] == "0036-reporting-foundation"
        manifest["migrations"] = manifest["migrations"][:predecessor + 1]
        manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
        subprocess.run(["node", str(scripts / runner.name)], check=True, env=env)


def core(name: str) -> None:
    for filename in ("core.sql", "sessions.sql", "session_completion.sql"):
        psql_file(SCHEMA / "scenarios" / filename, name)



def main() -> None:
    create_database(UPGRADE)
    create_database(FRESH)
    migrate(UPGRADE, through_0035=True)
    core(UPGRADE)
    migrate(UPGRADE)
    psql_file(SCHEMA / "schema.sql", FRESH)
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
        for scenario in (
            "ws09b-runtime-boundary", "ws09b-actor-capture", "ws09b-actor-union",
            "ws09b-governance", "ws09b-discovery", "ws09b-observation-readback",
            "ws09e-executive-scorecard", "ws09f-operational-scorecard",
        ):
            psql_file(REPORTING / f"{scenario}-scenario.sql", name)
            print(f"{name}: {scenario} passed", flush=True)
    if catalog_mismatch:
        raise SystemExit("reporting catalog mismatch: scenario execution does not waive equivalence")
    print("Reporting canonical fresh and populated upgrade acceptance passed", flush=True)


if __name__ == "__main__":
    main()
