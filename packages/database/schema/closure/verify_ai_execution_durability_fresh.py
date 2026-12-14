#!/usr/bin/env python3
"""Verify the unallocated staged AI durability schema through psql."""

from __future__ import annotations

import argparse
import json
import subprocess
from pathlib import Path


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--psql", required=True, type=Path)
    parser.add_argument("--delta", required=True, type=Path)
    parser.add_argument("--port", required=True)
    parser.add_argument("--database", required=True)
    args = parser.parse_args()

    delta = json.loads(args.delta.read_text(encoding="utf-8"))
    tables = delta["tables"]
    names = sorted(tables)
    quoted_names = ",".join("'" + name + "'" for name in names)

    def query(sql: str) -> str:
        result = subprocess.run(
            [
                str(args.psql),
                "-X",
                "-v",
                "ON_ERROR_STOP=1",
                "-At",
                "-h",
                "127.0.0.1",
                "-p",
                args.port,
                "-U",
                "postgres",
                "-d",
                args.database,
                "-c",
                sql,
            ],
            check=True,
            capture_output=True,
            text=True,
        )
        return result.stdout.strip()

    columns = json.loads(
        query(
            "SELECT json_object_agg(relname, columns) FROM ("
            "SELECT c.relname, json_agg(json_build_object("
            "'name', a.attname, 'nullable', NOT a.attnotnull) "
            "ORDER BY a.attnum) AS columns "
            "FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "
            "JOIN pg_attribute a ON a.attrelid=c.oid "
            f"WHERE n.nspname='public' AND c.relname IN ({quoted_names}) "
            "AND a.attnum>0 AND NOT a.attisdropped "
            "GROUP BY c.relname) s"
        )
    )
    assert set(columns) == set(names), (set(names) - set(columns), set(columns) - set(names))
    column_count = 0
    for name in names:
        expected = [
            {"name": column["name"], "nullable": bool(column.get("nullable", False))}
            for column in tables[name]["columns"]
        ]
        assert columns[name] == expected, f"{name} column mismatch: {columns[name]!r} != {expected!r}"
        column_count += len(expected)

    constraints = json.loads(
        query(
            "SELECT COALESCE(json_object_agg(relname, constraints), '{}'::json) FROM ("
            "SELECT c.relname, json_agg(con.conname ORDER BY con.conname) AS constraints "
            "FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace "
            "JOIN pg_constraint con ON con.conrelid=c.oid "
            f"WHERE n.nspname='public' AND c.relname IN ({quoted_names}) "
            "GROUP BY c.relname) s"
        )
    )
    indexes = json.loads(
        query(
            "SELECT COALESCE(json_object_agg(tablename, indexes), '{}'::json) FROM ("
            "SELECT tablename, json_agg(indexname ORDER BY indexname) AS indexes "
            f"FROM pg_indexes WHERE schemaname='public' AND tablename IN ({quoted_names}) "
            "GROUP BY tablename) s"
        )
    )
    constraint_count = 0
    partial_count = 0
    for name in names:
        actual_constraints = set(constraints.get(name, []))
        actual_indexes = set(indexes.get(name, []))
        for constraint in tables[name].get("structured_constraints", []):
            constraint_name = constraint["name"]
            if constraint["kind"] == "partial_unique":
                assert constraint_name in actual_indexes, f"missing index {name}.{constraint_name}"
                partial_count += 1
            else:
                assert constraint_name in actual_constraints, f"missing constraint {name}.{constraint_name}"
                constraint_count += 1

    new_tables = [name for name in names if name in {
        "generation_runs",
        "generation_execution_attempts",
        "generation_run_dependencies",
        "generation_provider_models",
    }]
    for name in new_tables:
        for role in ("becomuna_app", "becomuna_generation_worker"):
            granted = query(
                f"SELECT has_table_privilege('{role}', 'public.{name}', 'SELECT') "
                f"OR has_table_privilege('{role}', 'public.{name}', 'INSERT') "
                f"OR has_table_privilege('{role}', 'public.{name}', 'UPDATE') "
                f"OR has_table_privilege('{role}', 'public.{name}', 'DELETE')"
            )
            assert granted == "f", f"direct table privilege: {role} on {name}"

    print(json.dumps({
        "status": "passed",
        "tables": len(names),
        "columns": column_count,
        "namedConstraints": constraint_count,
        "partialUniqueIndexes": partial_count,
        "newTableDirectDmlDenied": True,
        "restrictedCommandsAndRlsAcceptance": "not_claimed",
    }, indent=2))


if __name__ == "__main__":
    main()
