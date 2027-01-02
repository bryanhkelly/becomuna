#!/usr/bin/env python3
"""Compile model/logical-model.json into schema/schema.sql.

The logical model is the authored source. The SQL file is the executable
implementation and must match this compiler byte for byte.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
MODEL_PATH = ROOT / "model" / "logical-model.json"
SQL_PATH = ROOT / "schema" / "schema.sql"

TYPE_SQL = {
    "uuid": "uuid",
    "uuid[]": "uuid[]",
    "integer[]": "integer[]",
    "date[]": "date[]",
    "text[]": "text[]",
    "timestamptz": "timestamptz",
    "text": "text",
    "jsonb": "jsonb",
    "integer": "integer",
    "numeric(18,6)": "numeric(18,6)",
    "numeric(8,2)": "numeric(8,2)",
    "numeric": "numeric",
    "boolean": "boolean",
    "date": "date",
    "bigint": "bigint",
    "smallint": "smallint",
    "time": "time",
}


def q(name: str) -> str:
    if not name.replace("_", "").isalnum() or not name[0].isalpha():
        raise SystemExit(f"unsafe identifier: {name}")
    return f'"{name}"'


def pg_name(preferred: str, used: set[str]) -> str:
    raw = preferred
    if len(raw.encode()) > 63:
        digest = hashlib.sha256(raw.encode()).hexdigest()[:10]
        raw = raw[:52] + "_" + digest
    name = raw
    n = 2
    while name in used:
        suffix = f"_{n}"
        name = raw[: 63 - len(suffix)] + suffix
        n += 1
    used.add(name)
    return name


def sql_literal_comment(text: str) -> str:
    return text.replace("'", "''")


def expand_psql_includes(body: str, base_dir: Path) -> str:
    """Inline psql \\ir includes so schema.sql is self-contained when applied from schema/."""
    lines_out: list[str] = []
    for line in body.splitlines():
        stripped = line.strip()
        if stripped.startswith("\\ir "):
            rel = stripped[4:].strip()
            inc_path = (base_dir / rel).resolve()
            if not inc_path.is_file():
                raise SystemExit(f"missing include: {inc_path} (from {base_dir})")
            nested = inc_path.read_text(encoding="utf-8").strip()
            nested = expand_psql_includes(nested, inc_path.parent)
            lines_out.append(f"-- inlined {rel}")
            lines_out.append(nested)
            continue
        lines_out.append(line)
    return "\n".join(lines_out)


def table_order(model: dict) -> list[str]:
    tables = model["tables"]
    deps: dict[str, set[str]] = {name: set() for name in tables}
    for name, table in tables.items():
        for column in table["columns"]:
            ref = column.get("references")
            if ref:
                target = ref.split(".", 1)[0]
                if target != name:
                    deps[name].add(target)
        for constraint in table.get("structured_constraints") or []:
            if constraint["kind"] == "foreign_key" and constraint["target_table"] != name:
                deps[name].add(constraint["target_table"])
    dependents: dict[str, list[str]] = {name: [] for name in tables}
    indegree = {name: len(deps[name]) for name in tables}
    for name, targets in deps.items():
        for target in targets:
            if target not in tables:
                raise SystemExit(f"{name} references missing table {target}")
            dependents[target].append(name)
    ready = sorted(name for name, degree in indegree.items() if degree == 0)
    order: list[str] = []
    while ready:
        name = ready.pop(0)
        order.append(name)
        for dependent in sorted(dependents[name]):
            indegree[dependent] -= 1
            if indegree[dependent] == 0:
                ready.append(dependent)
                ready.sort()
    if len(order) != len(tables):
        raise SystemExit("foreign keys contain a cycle")
    return order


def compile_sql(model: dict, model_bytes: bytes) -> str:
    digest = hashlib.sha256(model_bytes).hexdigest()
    tables = model["tables"]
    order = table_order(model)
    used: set[str] = set()
    # Preserve the source baseline header byte-for-byte for migration provenance.
    lines: list[str] = [
        "-- Becomuna PostgreSQL schema V0.4.7",
        "-- Source: model-v0.4.7/logical-model.json",
        f"-- SHA256: {digest}",
        "-- Compiled by schema/compile_schema.py. Do not edit by hand.",
        "--",
        "-- Scoped row-level security is partial; see security.sql.",
        "-- This schema is not production-ready.",
        "-- Integrity includes declarative constraints and business triggers.",
        "--",
        "-- Apply to an empty database:",
        "--   psql -v ON_ERROR_STOP=1 -f schema/v0.4.7.sql",
        "",
        "BEGIN;",
        "",
        "CREATE EXTENSION IF NOT EXISTS btree_gist;",
        "",
    ]
    partials: list[str] = []
    indexes: list[str] = []

    for name in order:
        table = tables[name]
        columns = table["columns"]
        known = {column["name"] for column in columns}
        # Partial unique indexes declared for this table, so a forward-owned
        # table can leave them to its own migration.
        table_partials_start = len(partials)
        pk = [column["name"] for column in columns if column.get("pk")]
        if pk != [columns[0]["name"]] or len(pk) != 1:
            raise SystemExit(f"{name} must have one primary key")
        body: list[str] = []
        for column in columns:
            sql_type = TYPE_SQL.get(column["type"])
            if sql_type is None:
                raise SystemExit(f"{name}.{column['name']} has unknown type {column['type']}")
            piece = f"  {q(column['name'])} {sql_type}"
            if not column["nullable"]:
                piece += " NOT NULL"
            if "default" in column:
                piece += f" DEFAULT {column['default']}"
            # A column an applied migration adds without IF NOT EXISTS stays in
            # that migration's DDL; creating it here would add it twice.
            owner = column.get("introduced_by_forward")
            if owner:
                source = ROOT / "schema" / "forward" / owner
                if not re.fullmatch(r"[0-9]{4}-[a-z0-9-]+\.sql", owner) or not source.is_file() or not re.search(
                    rf"ALTER TABLE public\.{re.escape(name)} ADD COLUMN {re.escape(column['name'])} ",
                    source.read_text(),
                ):
                    raise SystemExit(f"{name}.{column['name']} is not added by {owner}")
                continue
            body.append(piece)
        pk_name = pg_name(f"{name}_pkey", used)
        body.append(f"  CONSTRAINT {q(pk_name)} PRIMARY KEY ({q(pk[0])})")
        for unique in table.get("unique") or []:
            if any(column not in known for column in unique):
                raise SystemExit(f"{name} unique key references a missing column: {unique}")
            # Preserve the names recorded by the immutable 0038 migration.
            frozen_unique_names = {
                ("credential_outcome_evidence", ("issuance_id", "outcome_id")):
                    "credential_outcome_evidence_issuance_outcome_key",
                ("support_plans", ("id", "person_id", "operation_id")):
                    "support_plans_id_person_operation_key",
            }
            unique_name = pg_name(
                frozen_unique_names.get((name, tuple(unique)), f"{name}_{'_'.join(unique)}_key"),
                used,
            )
            cols = ", ".join(q(column) for column in unique)
            body.append(f"  CONSTRAINT {q(unique_name)} UNIQUE ({cols})")
        for constraint in table.get("structured_constraints") or []:
            kind = constraint["kind"]
            cname = pg_name(constraint["name"], used)
            if kind == "check":
                body.append(
                    f"  CONSTRAINT {q(cname)} CHECK ({constraint['expression']})"
                )
            elif kind == "foreign_key":
                cols = ", ".join(q(column) for column in constraint["columns"])
                target_cols = ", ".join(q(column) for column in constraint["target_columns"])
                body.append(
                    f"  CONSTRAINT {q(cname)} FOREIGN KEY ({cols}) "
                    f"REFERENCES {q(constraint['target_table'])} ({target_cols})"
                )
            elif kind == "exclusion":
                if constraint.get("requires_extension") != "btree_gist":
                    raise SystemExit(f"{cname} requires an unexpected extension")
                elements = []
                for element in constraint["elements"]:
                    expression = element["expression"]
                    if "(" not in expression:
                        expression = q(expression)
                    elements.append(f"{expression} WITH {element['operator']}")
                clause = (
                    f"  CONSTRAINT {q(cname)} EXCLUDE USING {constraint['method']} "
                    f"({', '.join(elements)})"
                )
                if constraint.get("predicate"):
                    clause += f" WHERE ({constraint['predicate']})"
                body.append(clause)
            elif kind == "partial_unique":
                if any(column not in known for column in constraint["columns"]):
                    raise SystemExit(f"{cname} indexes a missing column")
                cols = ", ".join(q(column) for column in constraint["columns"])
                nulls = "NULLS NOT DISTINCT " if constraint.get("nulls_not_distinct") else ""
                partials.append(
                    f"CREATE UNIQUE INDEX {q(cname)} ON {q(name)} ({cols}) "
                    f"{nulls}WHERE ({constraint['predicate']});"
                )
            else:
                raise SystemExit(f"unknown constraint kind {kind}")
        for column in columns:
            ref = column.get("references")
            if not ref:
                continue
            target_table, target_column = ref.split(".", 1)
            fk_name = pg_name(f"{name}_{column['name']}_fkey", used)
            body.append(
                f"  CONSTRAINT {q(fk_name)} FOREIGN KEY ({q(column['name'])}) "
                f"REFERENCES {q(target_table)} ({q(target_column)})"
            )
        # Forward-owned tables are still part of the logical model. Preserve
        # their existing migration DDL (including catalog names and index
        # ordering) in the compiled schema rather than creating them twice.
        forward_name = table.get("introduced_by_forward")
        if forward_name:
            if not re.fullmatch(r"[0-9]{4}-[a-z0-9-]+\.sql", forward_name):
                raise SystemExit(f"{name} has invalid forward ownership: {forward_name}")
            source = ROOT / "schema" / "forward" / forward_name
            if not source.is_file() or not re.search(
                rf"CREATE TABLE public\.{re.escape(name)}\s*\(", source.read_text()
            ):
                raise SystemExit(f"{name} is not created by {forward_name}")
            for index in table.get("structured_indexes") or []:
                if not set(index["columns"]) <= known or not set(index.get("descending", [])) <= set(index["columns"]):
                    raise SystemExit(f"{name} has an invalid structured index")
            # Its partial unique indexes are created by the forward artifact
            # after the table exists; emitting them here would precede it.
            for constraint in table.get("structured_constraints") or []:
                if constraint.get("kind") == "partial_unique" and not re.search(
                    rf"CREATE UNIQUE INDEX (?:public\.)?{re.escape(constraint['name'])}\s+ON\s+public\.{re.escape(name)}\s*\(",
                    source.read_text(),
                ):
                    raise SystemExit(
                        f"{constraint['name']} is not created by {forward_name}"
                    )
            del partials[table_partials_start:]
            continue
        if table.get("structured_indexes"):
            raise SystemExit(f"{name} has structured indexes without forward ownership")
        lines.append(f"CREATE TABLE {q(name)} (")
        lines.append(",\n".join(body))
        lines.append(");")
        lines.append(f"COMMENT ON TABLE {q(name)} IS '{sql_literal_comment(table['meaning'])}';")
        lines.append("")
        pk_column = pk[0]
        for candidate in table.get("index_candidates") or []:
            if candidate not in known:
                raise SystemExit(f"{name} index candidate {candidate} is not a column")
            if candidate == pk_column:
                continue
            index_name = pg_name(f"ix_{name}_{candidate}", used)
            indexes.append(
                f"CREATE INDEX {q(index_name)} ON {q(name)} ({q(candidate)});"
            )

    lines.extend(partials)
    if partials:
        lines.append("")
    lines.extend(indexes)
    if indexes:
        lines.append("")
    for extra in (
        "decisions.sql",
        "integrity.sql",
        "security.sql",
        "api_foundation.sql",
    ):
        path = ROOT / "schema" / extra
        body = path.read_text().strip()
        lines.append(f"-- {extra}")
        lines.append(body)
        lines.append("")
    forward = ROOT / "schema" / "forward"
    for path in sorted(forward.glob("*.sql")):
        body = expand_psql_includes(path.read_text().strip(), path.parent)
        lines.append(f"-- forward/{path.name}")
        lines.append(body)
        lines.append("")
    lines.append("COMMIT;")
    lines.append("")
    return "\n".join(lines)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true", help="fail if schema/schema.sql drifted")
    parser.add_argument("--write", action="store_true", help="write schema/schema.sql")
    args = parser.parse_args()
    model_bytes = MODEL_PATH.read_bytes()
    model = json.loads(model_bytes)
    sql = compile_sql(model, model_bytes)
    if args.check:
        current = (
            SQL_PATH.read_text(encoding="utf-8").replace("\r\n", "\n")
            if SQL_PATH.exists()
            else ""
        )
        sql = sql.replace("\r\n", "\n")
        if current != sql:
            model_digest = hashlib.sha256(model_bytes).hexdigest()
            sql_digest = hashlib.sha256(current.encode("utf-8")).hexdigest()
            compiled_digest = hashlib.sha256(sql.encode("utf-8")).hexdigest()
            first_diff = next(
                (i for i, (actual, expected) in enumerate(zip(current, sql)) if actual != expected),
                min(len(current), len(sql)),
            )
            raise SystemExit(
                "schema/schema.sql does not match the logical model "
                f"(model_sha256={model_digest}, current_sha256={sql_digest}, "
                f"compiled_sha256={compiled_digest}, current_chars={len(current)}, "
                f"compiled_chars={len(sql)}, first_diff={first_diff})"
            )
        print(f"schema matches {MODEL_PATH.name} ({hashlib.sha256(model_bytes).hexdigest()[:12]})")
        return
    if args.write or not args.check:
        with SQL_PATH.open("w", encoding="utf-8", newline="\n") as output:
            output.write(sql)
        print(f"wrote {SQL_PATH.relative_to(ROOT)} ({len(sql.splitlines())} lines)")


if __name__ == "__main__":
    main()
