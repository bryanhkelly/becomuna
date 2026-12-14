#!/usr/bin/env python3
"""Static contract tests for the allocated 0074 AI execution model delta."""

from __future__ import annotations

import json
import subprocess
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[4]
CLOSURE = Path(__file__).resolve().parent
MODEL = json.loads(
    (ROOT / "packages/database/model/logical-model.json").read_text(encoding="utf-8")
)
BASELINE = json.loads(
    subprocess.check_output(
        ["git", "show", "origin/main:packages/database/model/logical-model.json"],
        cwd=ROOT,
        text=True,
    )
)
DELTA = json.loads(
    (CLOSURE / "ai-job-execution-durability-model-delta.json").read_text(
        encoding="utf-8"
    )
)

NEW_TABLES = {
    "generation_runs",
    "generation_execution_attempts",
    "generation_run_dependencies",
    "generation_provider_models",
}
EXISTING_TABLES = {
    "provider_connections",
    "generation_executions",
    "production_candidates",
}


class AiExecutionDurabilityDeltaTest(unittest.TestCase):
    def test_scope_and_allocated_status(self):
        self.assertEqual(DELTA["status"], "allocated_model_delta")
        self.assertEqual(DELTA["migration"], "0074-ai-job-execution-durability")
        self.assertEqual(set(DELTA["tables"]), NEW_TABLES | EXISTING_TABLES)
        self.assertNotIn("version", DELTA)

    def test_existing_model_prefixes_are_preserved(self):
        for name in EXISTING_TABLES:
            current = BASELINE["tables"][name]
            wanted = DELTA["tables"][name]
            for field in ("columns", "unique", "index_candidates"):
                self.assertEqual(
                    current[field], wanted[field][: len(current[field])], name
                )
            for index, constraint in enumerate(current["structured_constraints"]):
                candidate = wanted["structured_constraints"][index]
                if constraint["name"] == "provider_connections_provider_check":
                    for provider in (
                        "zoom",
                        "teams",
                        "google_meet",
                        "youtube",
                        "vimeo",
                        "loom",
                        "google_drive",
                        "microsoft_files",
                        "native",
                        "gloo",
                        "openai",
                    ):
                        self.assertIn(f"'{provider}'", candidate["expression"])
                else:
                    self.assertEqual(constraint, candidate, name)
        added = sum(
            len(DELTA["tables"][name]["columns"])
            - len(BASELINE["tables"][name]["columns"])
            for name in EXISTING_TABLES
        )
        self.assertEqual(added, 14)

    def test_new_tables_have_tenant_identity_and_restricted_security(self):
        for name in NEW_TABLES:
            table = DELTA["tables"][name]
            self.assertNotIn(name, BASELINE["tables"])
            self.assertEqual(table["columns"][0], {"name": "id", "type": "uuid", "nullable": False, "pk": True})
            self.assertIn("organization_id", {c["name"] for c in table["columns"]})
            self.assertIn(["id", "organization_id"], table["unique"])
            self.assertIn("deny direct", table["security"].lower())
            self.assertFalse(
                {"prompt", "response_text", "credential", "access_envelope"}
                & {c["name"] for c in table["columns"]}
            )

    def test_canonical_model_matches_allocated_delta(self):
        for name in NEW_TABLES | EXISTING_TABLES:
            self.assertEqual(MODEL["tables"][name], DELTA["tables"][name], name)

    def test_new_checks_do_not_use_postgres_forbidden_subqueries(self):
        for name, table in DELTA["tables"].items():
            original = {
                constraint["name"]
                for constraint in BASELINE["tables"].get(name, {}).get(
                    "structured_constraints", []
                )
            }
            for constraint in table["structured_constraints"]:
                if constraint["name"] in original or constraint["kind"] != "check":
                    continue
                self.assertNotIn("SELECT", constraint["expression"].upper(), constraint["name"])

    def test_composite_foreign_keys_target_declared_unique_keys(self):
        for name, table in DELTA["tables"].items():
            original = {
                constraint["name"]
                for constraint in BASELINE["tables"].get(name, {}).get(
                    "structured_constraints", []
                )
            }
            for constraint in table["structured_constraints"]:
                if constraint["name"] in original or constraint["kind"] != "foreign_key":
                    continue
                target = (
                    DELTA["tables"][constraint["target_table"]]
                    if constraint["target_table"] in DELTA["tables"]
                    else MODEL["tables"][constraint["target_table"]]
                )
                self.assertIn(
                    constraint["target_columns"], target["unique"], constraint["name"]
                )

    def test_fencing_and_native_artifact_invariants(self):
        executions = DELTA["tables"]["generation_executions"]
        run_id = next(c for c in executions["columns"] if c["name"] == "run_id")
        self.assertFalse(run_id["nullable"])
        self.assertIn(["id", "run_id", "organization_id"], executions["unique"])
        attempts = DELTA["tables"]["generation_execution_attempts"]
        self.assertTrue(
            any(
                c["kind"] == "partial_unique"
                and c["columns"] == ["run_id"]
                and c["predicate"] == "ended_at IS NULL"
                for c in attempts["structured_constraints"]
            )
        )
        candidates = DELTA["tables"]["production_candidates"]
        self.assertTrue(
            any(
                c["kind"] == "partial_unique"
                and c["columns"] == ["attempt_id", "artifact_asset_id"]
                for c in candidates["structured_constraints"]
            )
        )


if __name__ == "__main__":
    unittest.main()
