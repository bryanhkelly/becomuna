#!/usr/bin/env python3
"""Stage the curriculum migration in a new disposable repository copy.

No writes to the canonical model, forward directory, manifest or database.
The rehearsal number is local to the copy; WS-00 still owns real allocation.
Run the existing migration-equivalence command in the staged copy, on approved
disposable PostgreSQL, before promoting any of its artifacts.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
from pathlib import Path

REPOSITORY = Path(__file__).resolve().parents[4]
CLOSURE = Path(__file__).resolve().parent
ORDER = (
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
)


def digest(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def stage_model(model: dict, delta: dict) -> str:
    """Append only the reconciled fields, preserving all unrelated model data."""
    statements = []
    added = 0
    checks = 0
    for name, desired in delta["tables"].items():
        current = model["tables"][name]
        for field in ("columns", "structured_constraints"):
            if current[field] != desired[field][:len(current[field])]:
                raise SystemExit(f"{name}.{field} changed; reconcile before allocation")
        new_columns = desired["columns"][len(current["columns"]):]
        new_checks = desired["structured_constraints"][len(current["structured_constraints"]):]
        if not new_columns or not new_checks:
            raise SystemExit(f"{name} delta is empty or partially applied")
        for column in new_columns:
            if not column["nullable"] or column["type"] not in ("uuid", "timestamptz"):
                raise SystemExit("unexpected curriculum column contract")
        names = ", ".join("'" + col["name"] + "'" for col in new_columns)
        # Fresh compile already creates the columns and constraints from the
        # logical model. Upgrade installs precisely the same definitions.
        statements.append(
            f"DO $structure$\nDECLARE present integer;\nBEGIN\n"
            f"  SELECT count(*) INTO present FROM pg_attribute\n"
            f"  WHERE attrelid='public.{name}'::regclass AND NOT attisdropped\n"
            f"    AND attname IN ({names});\n"
            f"  IF present=0 THEN"
        )
        for column in new_columns:
            ddl = f'    ALTER TABLE public.{name} ADD COLUMN "{column["name"]}" {column["type"]}'
            if "references" in column:
                table, field = column["references"].split(".")
                ddl += f' REFERENCES public."{table}"("{field}")'
            statements.append(ddl + ";")
        for check in new_checks:
            if check["kind"] != "check":
                raise SystemExit("unexpected curriculum constraint")
            statements.append(
                f'    ALTER TABLE public.{name} ADD CONSTRAINT "{check["name"]}" '
                f'CHECK ({check["expression"]});'
            )
        statements.append(
            f"  ELSIF present<>{len(new_columns)} THEN\n"
            f"    RAISE EXCEPTION 'partial curriculum model: {name}';\n"
            f"  END IF;\nEND $structure$;"
        )
        current["columns"].extend(new_columns)
        current["structured_constraints"].extend(new_checks)
        added += len(new_columns)
        checks += len(new_checks)
    if (added, checks) != (7, 4):
        raise SystemExit("unexpected curriculum model delta size")
    return "\n".join(statements)


def optional_runtime_acl(source: str) -> str:
    """Fresh databases need not have the runtime login role yet."""
    def replace(match: re.Match[str]) -> str:
        prefix = match.group(1)
        # EXECUTE uses literal signatures already declared by the SQL owner.
        return (
            prefix + " FROM PUBLIC,becomuna_app;\n"
            "DO $curriculum_acl$ BEGIN\n"
            "  IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN\n"
            + "    " + prefix + " FROM becomuna_api_runtime;\n"
            "  END IF;\nEND $curriculum_acl$;"
        )

    # Limit matches to a single REVOKE statement; do not consume unrelated SQL.
    pattern = re.compile(
        r"(REVOKE ALL ON FUNCTION\s+[^;]+?)\s+FROM PUBLIC,\s*becomuna_app,\s*becomuna_api_runtime;",
        re.IGNORECASE,
    )
    return pattern.sub(replace, source)


def stage(destination: Path) -> str:
    destination = destination.resolve()
    if destination.exists() or destination.is_relative_to(REPOSITORY):
        raise SystemExit("destination must be a new directory outside the repository")
    database = destination / "packages" / "database"
    shutil.copytree(REPOSITORY / "packages" / "database", database)
    scripts = destination / "scripts"
    scripts.mkdir()
    for name in ("db-migrate.mjs", "verify-migration-equivalence.mjs"):
        shutil.copyfile(REPOSITORY / "scripts" / name, scripts / name)
    schema = database / "schema"
    model_path = database / "model" / "logical-model.json"
    model = json.loads(model_path.read_text())
    delta = json.loads((CLOSURE / "curriculum-marketplace-model-delta.json").read_text())
    structural = stage_model(model, delta)
    model_path.write_text(json.dumps(model, indent=2, ensure_ascii=False) + "\n")
    manifest_path = schema / "migrations" / "manifest.json"
    manifest = json.loads(manifest_path.read_text())
    previous = manifest["migrations"][-1]
    version = f"{int(previous['version'].split('-')[0]) + 1:04d}-curriculum-marketplace-rehearsal"
    forward = schema / "forward" / f"{version}.sql"
    fragments = [
        "-- Disposable rehearsal, not a registered canonical migration.",
        structural,
    ]
    for name in ORDER:
        content = (CLOSURE / name).read_text()
        if name == "curriculum-license-fulfillment-candidate.sql":
            # The logical model generated the equivalent guarded structure above.
            start = content.index("ALTER TABLE distribution_agreements")
            end = content.index("CREATE FUNCTION becomuna_auth.guard_curriculum_purchase_pin")
            content = content[:start] + content[end:]
        fragments.extend([f"-- {name}", optional_runtime_acl(content)])
    forward.write_text("\n\n".join(fragments) + "\n")
    wrapper = schema / "migrations" / f"{version}.sql"
    wrapper.write_text(
        "\\set ON_ERROR_STOP on\nBEGIN;\n"
        "DO $$ BEGIN\n"
        "  IF NOT EXISTS (SELECT 1 FROM public.becomuna_migration_history "
        f"WHERE version='{previous['version']}' "
        f"AND model_sha256='{previous['modelSha256']}' "
        f"AND schema_sha256='{previous['schemaSha256']}') THEN\n"
        "    RAISE EXCEPTION 'curriculum rehearsal predecessor mismatch';\n"
        "  END IF;\nEND $$;\n"
        f"\\ir ../forward/{version}.sql\n"
        "INSERT INTO public.becomuna_migration_history(version,model_sha256,schema_sha256)\n"
        f"VALUES ('{version}',:'model_sha256',:'schema_sha256');\nCOMMIT;\n"
    )
    manifest["migrations"].append({
        "version": version,
        "sql": wrapper.name,
        "modelSha256": digest(model_path),
        "schemaSha256": digest(forward),
        "artifact": f"../forward/{forward.name}",
        "recordChecksums": True,
        "appliedMessage": f"applied {version}",
        "skippedMessage": f"skipped {version}",
    })
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n")
    subprocess.run([sys.executable, str(schema / "compile_schema.py"), "--write"], check=True)
    subprocess.run([sys.executable, str(schema / "compile_schema.py"), "--check"], check=True)
    print(f"Staged {version} at {destination}; canonical allocation unchanged.")
    return version


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    stage(parser.parse_args().destination)
