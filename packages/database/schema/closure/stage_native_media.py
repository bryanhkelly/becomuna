#!/usr/bin/env python3
"""Create a temporary native-media migration on a disposable copy, never allocate it.

The WS-00 owner must reconcile the real version and registry before activation.
Only an explicit loopback disposable target may be verified.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
from urllib.parse import urlsplit

REPOSITORY = Path(__file__).resolve().parents[4]
CLOSURE = Path(__file__).resolve().parent
DELTA = CLOSURE / "native-media-model-delta.json"


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def stage(destination: Path) -> dict:
    destination = destination.resolve()
    if destination.exists() or destination.is_relative_to(REPOSITORY):
        raise SystemExit("rehearsal destination must be new and outside repository")
    database = destination / "packages" / "database"
    shutil.copytree(REPOSITORY / "packages" / "database", database)
    scripts = destination / "scripts"
    scripts.mkdir()
    for name in ("db-migrate.mjs", "verify-migration-equivalence.mjs"):
        shutil.copyfile(REPOSITORY / "scripts" / name, scripts / name)

    schema = database / "schema"
    model_path = database / "model" / "logical-model.json"
    model = json.loads(model_path.read_text())
    delta = json.loads(DELTA.read_text())["tables"]
    if set(delta).intersection(model["tables"]):
        raise SystemExit("native media table already registered; reconcile instead")
    model["tables"].update(delta)
    model_path.write_text(json.dumps(model, indent=2, ensure_ascii=False) + "\n")

    manifest_path = schema / "migrations" / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    previous = manifest["migrations"][-1]
    if not re.fullmatch(r"[0-9]{4}-[a-z0-9-]+", previous["version"]):
        raise SystemExit("unexpected migration predecessor")
    if digest(schema / "migrations" / previous["artifact"]) != previous["schemaSha256"]:
        raise SystemExit("frozen predecessor checksum mismatch")
    version = f"{int(previous['version'].split('-')[0]) + 1:04d}-native-media-rehearsal"
    forward = schema / "forward" / f"{version}.sql"
    wrapper = schema / "migrations" / f"{version}.sql"
    if forward.exists() or wrapper.exists():
        raise SystemExit("temporary migration collision")

    compiler = [sys.executable, str(schema / "compile_schema.py")]
    subprocess.run([*compiler, "--write"], check=True)
    compiled = (schema / "schema.sql").read_text()
    ddl = []
    for name in delta:
        match = re.search(
            rf'CREATE TABLE "{name}" \(\n.*?\n\);\nCOMMENT ON TABLE "{name}" IS [^\n]*;',
            compiled,
            re.DOTALL,
        )
        if not match:
            raise SystemExit(f"missing compiler output for {name}")
        ddl.append(match.group().replace("CREATE TABLE ", "CREATE TABLE IF NOT EXISTS ", 1))
        for index in re.findall(rf'CREATE INDEX "[^"]+" ON "{name}" \([^)]+\);', compiled):
            ddl.append(index.replace("CREATE INDEX ", "CREATE INDEX IF NOT EXISTS ", 1))
    # Composite indexes are authored in the candidate; the model compiler emits
    # single-column index candidates only.
    join = (schema / "candidates" / "native-meeting-room-join.sql").read_text()
    observations = (schema / "candidates" / "native-media-observations.sql").read_text()
    ddl.extend(
        line.replace("CREATE INDEX ", "CREATE INDEX IF NOT EXISTS ", 1)
        for line in observations.splitlines() if line.startswith("CREATE INDEX ")
    )
    ddl.append("REVOKE ALL ON TABLE " + ",".join("public." + name for name in delta) + " FROM PUBLIC,becomuna_app;")
    ddl.append(join[join.index("-- Exactly match the established adapter"):])
    ddl.append(observations[observations.index("CREATE FUNCTION becomuna_auth.record_native_media_observation"):])
    ddl.append((schema / "candidates" / "native-media-worker-authority.sql").read_text())
    forward.write_text("\n\n".join(ddl).rstrip() + "\n")
    wrapper.write_text(
        "\\set ON_ERROR_STOP on\nBEGIN;\n"
        "DO $$ BEGIN\n"
        "  IF NOT EXISTS (SELECT 1 FROM public.becomuna_migration_history "
        f"WHERE version='{previous['version']}' "
        f"AND model_sha256='{previous['modelSha256']}' "
        f"AND schema_sha256='{previous['schemaSha256']}') THEN\n"
        "    RAISE EXCEPTION 'native media rehearsal predecessor mismatch';\n"
        "  END IF;\n"
        "  IF EXISTS (SELECT 1 FROM public.becomuna_migration_history "
        f"WHERE version='{version}') THEN\n"
        "    RAISE EXCEPTION 'native media rehearsal already recorded';\n"
        "  END IF;\nEND $$;\n"
        f"\\ir ../forward/{version}.sql\n"
        "INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)\n"
        f"VALUES ('{version}',:'model_sha256',:'schema_sha256');\nCOMMIT;\n"
    )
    entry = {
        "version": version, "sql": wrapper.name,
        "modelSha256": digest(model_path), "schemaSha256": digest(forward),
        "artifact": f"../forward/{forward.name}", "recordChecksums": True,
        "appliedMessage": f"applied {version}", "skippedMessage": f"skipped {version}",
    }
    manifest["migrations"].append(entry)
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
    for flag in ("--write", "--check"):
        subprocess.run([*compiler, flag], check=True)
    # Only the temporary copy exercises the installed functions, rather than
    # redefining installed tables and commands from a rollback candidate.
    for filename, include in (
        ("native-meeting-join-scenario.sql", "native-meeting-room-join.sql"),
        ("native-media-observations-scenario.sql", "native-media-observations.sql"),
    ):
        path = schema / "candidates" / filename
        path.write_text(path.read_text().replace(f"\\ir {include}\n", "").replace("\\ir native-media-worker-authority.sql\n", ""))
    return entry


def verify(destination: Path, entry: dict) -> None:
    if os.environ.get("BECOMUNA_DISPOSABLE") != "1":
        raise SystemExit("verification requires BECOMUNA_DISPOSABLE=1")
    admin = os.environ.get("BECOMUNA_ADMIN_URL", "")
    parts = urlsplit(admin)
    if parts.scheme not in ("postgres", "postgresql") or parts.hostname not in ("127.0.0.1", "localhost", "::1"):
        raise SystemExit("explicit loopback disposable PostgreSQL admin required")
    subprocess.run(
        ["node", "scripts/verify-migration-equivalence.mjs"],
        cwd=destination, check=True,
    )
    scenario = destination / "packages/database/schema/scenarios/resource_grants_meeting_launch.sql"
    for name in ("becomuna_test_migrate_upgrade", "becomuna_test_migrate_compiled"):
        url = parts._replace(path="/" + name).geturl()
        subprocess.run(["psql", "-X", "-v", "ON_ERROR_STOP=1", "-d", url, "-f", str(scenario)], check=True)
    print("Native media temporary migration, installed command rehearsal and canonical equivalence passed:", entry["version"])


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    entry = stage(args.destination)
    if args.verify:
        verify(args.destination, entry)
    print(json.dumps(entry, indent=2))
    print("REHEARSAL ONLY — no canonical allocation or primary activation")


if __name__ == "__main__":
    main()
