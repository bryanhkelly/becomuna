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
    "curriculum-offering-publication-candidate.sql",
    "curriculum-offering-pricing-candidate.sql",
    "curriculum-commercial-terms-candidate.sql",
    "curriculum-payable-review-candidate.sql",
    "curriculum-local-delivery-candidate.sql",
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
            if not column["nullable"] or column["type"] not in ("uuid", "timestamptz", "text"):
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
    if (added, checks) != (11, 5):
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
    # Rehearse the exact application ACL on the isolated migration chain.
    # Canonical source remains private until shared registration is approved.
    fragments.append((CLOSURE / "curriculum-marketplace-runtime-grants.sql").read_text())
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


def verify_staged(destination: Path, version: str) -> None:
    """Use the canonical equivalence runner, then compare the new structural seam."""
    import os
    from urllib.parse import quote

    if os.environ.get("BECOMUNA_DISPOSABLE") != "1":
        raise SystemExit("staged migration verification requires BECOMUNA_DISPOSABLE=1")
    destination = destination.resolve()
    canonical = version == "0071-curriculum-marketplace"
    if destination.is_relative_to(REPOSITORY) and not (canonical and destination == REPOSITORY):
        raise SystemExit("staged verification must be outside the repository")
    # CI provides libpq credentials. The existing equivalence runner otherwise
    # uses its standard local postgres administrative connection.
    env = dict(os.environ)
    if not env.get("BECOMUNA_ADMIN_URL") and env.get("PGHOST"):
        user = quote(env.get("PGUSER", "postgres"), safe="")
        password = env.get("PGPASSWORD")
        credentials = user + (":" + quote(password, safe="") if password else "")
        host = env["PGHOST"]
        port = env.get("PGPORT", "5432")
        env["BECOMUNA_ADMIN_URL"] = f"postgresql://{credentials}@{host}:{port}/postgres"
    subprocess.run(
        ["node", "scripts/verify-migration-equivalence.mjs"],
        cwd=destination,
        env=env,
        check=True,
    )

    # These are the disposable targets owned by the canonical equivalence
    # runner. Compare only the added structural seam; use constraint definitions
    # rather than incidental auto-generated foreign-key names.
    databases = (
        "becomuna_test_migrate_fresh",
        "becomuna_test_migrate_upgrade",
        "becomuna_test_migrate_compiled",
    )
    catalog_sql = """
SELECT 'column|' || table_name || '|' || column_name || '|' ||
       data_type || '|' || is_nullable
FROM information_schema.columns
WHERE table_schema='public'
  AND table_name IN ('distribution_agreements','purchase_order_lines','revenue_share_agreements')
  AND column_name LIKE 'curriculum_%'
UNION ALL
SELECT 'constraint|' || conrelid::regclass::text || '|' || pg_get_constraintdef(oid)
FROM pg_constraint
WHERE conrelid IN ('distribution_agreements'::regclass,'purchase_order_lines'::regclass,'revenue_share_agreements'::regclass)
  AND pg_get_constraintdef(oid) LIKE '%curriculum_%'
UNION ALL
SELECT 'trigger|' || pg_get_triggerdef(oid)
FROM pg_trigger
WHERE NOT tgisinternal
  AND tgname IN ('curriculum_distribution_mandate_history','purchase_line_curriculum_pin','curriculum_revenue_share_history')
ORDER BY 1;
"""

    def query(database: str, sql: str, scenario: Path | None = None) -> str:
        from urllib.parse import urlsplit, urlunsplit
        if database not in databases:
            raise SystemExit("unexpected equivalence database")
        prefix = ["psql", "-X", "-v", "ON_ERROR_STOP=1", "-At"]
        if env.get("BECOMUNA_ADMIN_URL"):
            parts = urlsplit(env["BECOMUNA_ADMIN_URL"])
            target = urlunsplit(parts._replace(path="/" + database))
            command = prefix + ["-d", target, "-c", sql]
        else:
            command = ["sudo", "-u", "postgres"] + prefix + ["-d", database, "-c", sql]
        if scenario is not None:
            command.extend(["-f", str(scenario)])
        return subprocess.run(command, env=env, check=True, text=True,
                              capture_output=True).stdout.strip()

    baseline = query(databases[0], catalog_sql)
    entries = baseline.splitlines()
    if (sum(x.startswith("column|") for x in entries) != 11
            or sum(x.startswith("constraint|") for x in entries) != 12
            or sum(x.startswith("trigger|") for x in entries) != 3):
        raise SystemExit("staged curriculum structural catalog incomplete")
    for database in databases[1:]:
        if query(database, catalog_sql) != baseline:
            raise SystemExit("staged curriculum structural catalogs differ")
    manifest = json.loads(
        (destination / "packages/database/schema/migrations/manifest.json").read_text()
    )
    matches = [entry for entry in manifest["migrations"] if entry["version"] == version]
    if len(matches) != 1 or not (canonical or version.endswith("-curriculum-marketplace-rehearsal")):
        raise SystemExit("unexpected curriculum manifest")
    migration = matches[0]
    for database in databases[:2]:
        recorded = query(database,
            "SELECT version || '|' || model_sha256 || '|' || schema_sha256 "
            "FROM public.becomuna_migration_history WHERE version='" + version + "';")
        expected = "|".join((version, migration["modelSha256"], migration["schemaSha256"]))
        if recorded != expected:
            raise SystemExit("rehearsal migration ledger mismatch")
    grant_source = (CLOSURE / "curriculum-marketplace-runtime-grants.sql").read_text()
    signatures = re.findall(r"becomuna_auth\.[a-z_]+\([^()]*\)", grant_source)
    if len(signatures) != 20 or len(set(signatures)) != 20:
        raise SystemExit("unexpected curriculum runtime grant set")
    private = (
        "becomuna_auth.curriculum_distribution_mandate(uuid,uuid,uuid,uuid)",
        "becomuna_auth.curriculum_purchase_payment_ready(uuid,uuid)",
        "becomuna_auth.curriculum_supplier_earnings(uuid,text,uuid,uuid)",
        "becomuna_auth.curriculum_revenue_share_rate(uuid,uuid,uuid)",
        "becomuna_auth.require_offering_price_owner(uuid,text,uuid,uuid)",
        "becomuna_auth.curriculum_offer_eligible(uuid,uuid,uuid)",
        "becomuna_auth.require_curriculum_record_workspace(uuid)",
        "becomuna_auth.curriculum_marketplace_license_valid(uuid,uuid,uuid)",
        "becomuna_auth.curriculum_licensed_asset_right(uuid,uuid,uuid,uuid,text)",
    )
    acl_values = ",\n".join(
        f"('{signature}', {'true' if signature in signatures else 'false'})"
        for signature in [*signatures, *private]
    )
    acl_sql = f"""
SELECT count(*)
FROM (VALUES {acl_values}) AS expected(signature, allowed)
LEFT JOIN pg_proc p ON p.oid=to_regprocedure(expected.signature)
WHERE p.oid IS NULL
  OR has_function_privilege('becomuna_app',p.oid,'EXECUTE') IS DISTINCT FROM expected.allowed
  OR EXISTS (SELECT 1 FROM aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a
    WHERE a.grantee=0 AND a.privilege_type='EXECUTE');
"""
    for database in databases:
        if query(database, acl_sql) != "0":
            raise SystemExit("staged curriculum function ACL mismatch")
        raw_writes = query(database, """
SELECT count(*) FROM unnest(ARRAY['distribution_agreements','purchase_order_lines',
 'revenue_share_agreements','partner_payables','prices']) AS t(name)
WHERE has_table_privilege('becomuna_app','public.'||t.name,'INSERT,UPDATE,DELETE');
""")
        if raw_writes != "0":
            raise SystemExit("staged curriculum runtime received direct table writes")
    # Execute the same lifecycle against installed migration grants, not
    # temporary grants supplied by the candidate scenario itself.
    scenario = destination / "packages/database/schema/closure/curriculum-license-fulfillment-scenario.sql"
    preconditions = destination / "packages/database/schema/closure/curriculum-purchase-preconditions-scenario.sql"
    for database in databases:
        # Owner-only legacy predicate fixtures retain the original negative cases.
        # They must not grant helper execution or substitute for the restricted lifecycle.
        query(database, "SELECT 1;", preconditions)
        query(database, "SET becomuna.curriculum_activation_rehearsal = 'on';", scenario)
        if query(database, acl_sql) != "0":
            raise SystemExit("staged curriculum scenario changed installed ACL")
    print("Curriculum private mandate and payment precondition regression passed on all three catalogs.")
    print("Staged curriculum lifecycle passed using installed grants on all three catalogs.")
    print("Staged curriculum exact command grants and private helper denials match.")
    print("Staged curriculum fresh, upgrade and compiled structural catalogs match.")
    print("Staged curriculum migration ledger checksums match.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("destination", type=Path)
    parser.add_argument("--verify", action="store_true", help="run disposable canonical migration equivalence")
    args = parser.parse_args()
    version = stage(args.destination)
    if args.verify:
        verify_staged(args.destination, version)
