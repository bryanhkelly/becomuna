#!/usr/bin/env python3
"""Stage the read-only purchase-recovery command outside the repository.

A temporary successor is NOT an allocation. Do not copy the temporary
manifest or compiled schema to main. Register the real number via WS-00.
Verification resets only the canonical disposable equivalence databases.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

REPOSITORY = Path(__file__).resolve().parents[4]
SIGNATURE = "becomuna_auth.read_curriculum_purchases(uuid,text,uuid,uuid,integer,uuid)"
TARGETS = (
    "becomuna_test_migrate_fresh",
    "becomuna_test_migrate_upgrade",
    "becomuna_test_migrate_compiled",
)


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def stage(destination: Path) -> dict:
    destination = destination.resolve()
    if destination.exists() or destination.is_relative_to(REPOSITORY):
        raise SystemExit("destination must be new and outside the repository")
    database = destination / "packages" / "database"
    shutil.copytree(REPOSITORY / "packages" / "database", database)
    scripts = destination / "scripts"
    scripts.mkdir()
    for name in ("db-migrate.mjs", "verify-migration-equivalence.mjs"):
        shutil.copyfile(REPOSITORY / "scripts" / name, scripts / name)
    schema = database / "schema"
    model = database / "model" / "logical-model.json"
    manifest_path = schema / "migrations" / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    predecessor = manifest["migrations"][-1]
    if not re.fullmatch(r"[0-9]{4}-[a-z0-9-]+", predecessor["version"]):
        raise SystemExit("unexpected predecessor version")
    if digest(schema / "migrations" / predecessor["artifact"]) != predecessor["schemaSha256"]:
        raise SystemExit("frozen predecessor artifact checksum mismatch")
    version = f"{int(predecessor['version'].split('-')[0]) + 1:04d}-curriculum-purchase-readback-rehearsal"
    forward = schema / "forward" / f"{version}.sql"
    wrapper = schema / "migrations" / f"{version}.sql"
    if forward.exists() or wrapper.exists():
        raise SystemExit("temporary successor collision")
    shutil.copyfile(schema / "closure" / "curriculum-purchase-readback-candidate.sql", forward)
    wrapper.write_text(
        "\\set ON_ERROR_STOP on\nBEGIN;\n"
        "DO $$ BEGIN\n"
        "  IF NOT EXISTS (SELECT 1 FROM public.becomuna_migration_history "
        f"WHERE version='{predecessor['version']}' "
        f"AND model_sha256='{predecessor['modelSha256']}' "
        f"AND schema_sha256='{predecessor['schemaSha256']}') THEN\n"
        "    RAISE EXCEPTION 'purchase readback rehearsal predecessor mismatch';\n"
        "  END IF;\n"
        "  IF EXISTS (SELECT 1 FROM public.becomuna_migration_history "
        f"WHERE version='{version}') THEN\n"
        "    RAISE EXCEPTION 'purchase readback rehearsal already recorded';\n"
        "  END IF;\nEND $$;\n"
        f"\\ir ../forward/{version}.sql\n"
        "INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)\n"
        f"VALUES ('{version}',:'model_sha256',:'schema_sha256');\nCOMMIT;\n"
    )
    entry = {
        "version": version,
        "sql": wrapper.name,
        "modelSha256": digest(model),
        "schemaSha256": digest(forward),
        "artifact": f"../forward/{forward.name}",
        "recordChecksums": True,
        "appliedMessage": f"applied {version}",
        "skippedMessage": f"skipped {version}",
    }
    manifest["migrations"].append(entry)
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
    for flag in ("--write", "--check"):
        subprocess.run(
            [sys.executable, str(schema / "compile_schema.py"), flag], check=True
        )
    if digest(model) != entry["modelSha256"]:
        raise SystemExit("function-only rehearsal changed logical model")
    return entry


def verify(destination: Path, entry: dict) -> None:
    if os.environ.get("BECOMUNA_DISPOSABLE") != "1":
        raise SystemExit("verification requires BECOMUNA_DISPOSABLE=1")
    admin = os.environ.get("BECOMUNA_ADMIN_URL", "")
    parts = urlsplit(admin)
    if parts.scheme not in ("postgres", "postgresql") or parts.hostname not in (
        "localhost", "127.0.0.1", "::1"
    ):
        raise SystemExit("explicit loopback disposable PostgreSQL admin URL required")
    subprocess.run(
        ["node", "scripts/verify-migration-equivalence.mjs"],
        cwd=destination, check=True,
    )
    scenario = (
        destination / "packages" / "database" / "schema" / "closure"
        / "curriculum-license-fulfillment-scenario.sql"
    )

    def query(database: str, sql: str, fixture: bool = False) -> str:
        if database not in TARGETS:
            raise SystemExit("unexpected verification target")
        command = [
            "psql", "-X", "-v", "ON_ERROR_STOP=1", "-At",
            "-d", urlunsplit(parts._replace(path="/" + database)), "-c", sql,
        ]
        if fixture:
            command.extend(["-f", str(scenario)])
        result = subprocess.run(command, text=True, capture_output=True)
        if result.returncode:
            raise SystemExit(
                f"purchase readback verification failed on {database}:\n"
                f"{result.stdout}\n{result.stderr}"
            )
        return result.stdout.strip()

    acl = f"""
SELECT count(*) FROM pg_proc p
WHERE p.oid=to_regprocedure('{SIGNATURE}') AND p.prosecdef
  AND p.provolatile='s'
  AND has_function_privilege('becomuna_app',p.oid,'EXECUTE')
  AND NOT EXISTS (
    SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    WHERE a.privilege_type='EXECUTE'
      AND a.grantee IN (0,coalesce(to_regrole('becomuna_api_runtime')::oid,0))
  );
"""
    no_raw_grants = """
SELECT count(*) FROM unnest(ARRAY['purchase_orders','purchase_order_lines',
 'purchase_fulfillments','content_licenses','payment_line_allocations']) AS t(name)
WHERE has_table_privilege('becomuna_app','public.'||t.name,'INSERT,UPDATE,DELETE');
"""
    for database in TARGETS:
        if query(database, acl) != "1" or query(database, no_raw_grants) != "0":
            raise SystemExit(f"unexpected purchase readback authorization: {database}")
        # Installed function, not a transaction-local substitute. The scenario
        # variable is intentionally absent so the candidate is not reinstalled.
        query(
            database,
            "SET becomuna.curriculum_activation_rehearsal='on'; "
            "SET becomuna.curriculum_purchase_readback_rehearsal='on';",
            fixture=True,
        )
        if query(database, acl) != "1":
            raise SystemExit("fixture changed installed grant")
    expected = "|".join(
        (entry["version"], entry["modelSha256"], entry["schemaSha256"])
    )
    for database in TARGETS[:2]:
        recorded = query(
            database,
            "SELECT version||'|'||model_sha256||'|'||schema_sha256 "
            "FROM public.becomuna_migration_history WHERE version='"
            + entry["version"] + "';",
        )
        if recorded != expected:
            raise SystemExit("temporary successor ledger mismatch")
    print("Installed readback lifecycle, exact grant and temporary ledger verified.", flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    staged = stage(args.destination)
    print(f"Staged {staged['version']} outside the repository; no allocation.")
    if args.verify:
        verify(args.destination.resolve(), staged)
