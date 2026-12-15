#!/usr/bin/env python3
"""Build and fresh-compile the unallocated AI execution durability model delta.

This utility never writes the canonical logical model, generated schema, forward
migration or manifest. --write-delta writes only the closure handoff JSON. The
default mode copies database sources to a new directory outside the repository
and runs the canonical compiler there. WS-00 still owns real migration allocation.
"""

from __future__ import annotations

import argparse
import copy
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

REPOSITORY = Path(__file__).resolve().parents[4]
CLOSURE = Path(__file__).resolve().parent
DELTA_PATH = CLOSURE / "ai-job-execution-durability-model-delta.json"

DIGEST = "^[a-f0-9]{64}$"
SAFE_CODE = "^[a-z][a-z0-9_.-]{0,79}$"
REVISION = "^[A-Za-z0-9_.-]{1,80}$"
ADAPTER_REVISION = "^[A-Za-z0-9_./-]{1,80}$"


def column(name: str, kind: str, nullable: bool = False, **extra):
    return {"name": name, "type": kind, "nullable": nullable, **extra}


def check(name: str, expression: str):
    return {"name": name, "kind": "check", "expression": expression}


def foreign_key(name: str, columns: list[str], table: str, targets: list[str]):
    return {
        "name": name,
        "kind": "foreign_key",
        "columns": columns,
        "target_table": table,
        "target_columns": targets,
    }


def partial_unique(name: str, columns: list[str], predicate: str):
    return {
        "name": name,
        "kind": "partial_unique",
        "columns": columns,
        "predicate": predicate,
    }


def new_table(name: str, meaning: str, columns: list[dict], **extra):
    return {
        "domain": "01 Foundation",
        "meaning": meaning,
        "columns": columns,
        "unique": [],
        "constraints": [],
        "index_candidates": [],
        "verbs": "Restricted organization-scoped generation commands only.",
        "history": "Durable revisions, attempts and safe domain-event lineage; no sensitive prompt or response telemetry.",
        "security": "RLS enabled; deny direct PUBLIC, application and worker table access; fixed-search-path restricted commands only.",
        "structured_constraints": [],
        **extra,
    }


def generation_runs():
    typed_fields = [
        "job_type",
        "job_version",
        "input_digest",
        "contract_digest",
        "authorization_digest",
        "policy_revision",
        "output_profile",
        "maximum_output_tokens",
        "minimum_context_characters",
        "organization_concurrency_limit",
        "organization_backlog_limit",
    ]
    table = new_table(
        "generation_runs",
        "Durable logical typed generation work, scheduling, lease and accepted output identity",
        [
            column("id", "uuid", pk=True),
            column("created_at", "timestamptz", default="clock_timestamp()"),
            column("organization_id", "uuid", references="organizations.id"),
            column("actor_id", "uuid", references="persons.id"),
            column("parent_run_id", "uuid", True, references="generation_runs.id"),
            column("contract_kind", "text", allowed_values=["typed", "legacy_fixture"]),
            column("job_type", "text", True),
            column("job_version", "text", True),
            column("input_digest", "text", True),
            column("contract_digest", "text", True),
            column("authorization_digest", "text", True),
            column("policy_revision", "text", True),
            column("output_profile", "text", True),
            column("maximum_output_tokens", "integer", True),
            column("minimum_context_characters", "integer", True),
            column("organization_concurrency_limit", "integer", True),
            column("organization_backlog_limit", "integer", True),
            column(
                "execution_mode",
                "text",
                allowed_values=["synchronous", "asynchronous", "streaming"],
            ),
            column(
                "lane",
                "text",
                allowed_values=[
                    "interactive",
                    "immediate",
                    "standard",
                    "background",
                    "batch",
                    "media",
                    "restricted",
                    "evaluation",
                ],
            ),
            column("priority", "integer", default="0"),
            column("ready_at", "timestamptz", default="clock_timestamp()"),
            column("deadline_at", "timestamptz", True),
            column("maximum_attempts", "integer", default="1"),
            column(
                "work_state",
                "text",
                default="'queued'::text",
                allowed_values=[
                    "queued",
                    "leased",
                    "submitted",
                    "reconciling",
                    "validating",
                    "accepted",
                    "failed",
                    "blocked",
                    "cancelled",
                ],
            ),
            column("revision", "integer", default="0"),
            column("lease_owner", "text", True),
            column("lease_generation", "bigint", default="0"),
            column("lease_expires_at", "timestamptz", True),
            column("cancellation_requested_at", "timestamptz", True),
            column("cancellation_requested_by", "uuid", True, references="persons.id"),
            column("cancellation_reason", "text", True),
            column("cancelled_at", "timestamptz", True),
            column("output_digest", "text", True),
            column("artifact_asset_id", "uuid", True, references="assets.id"),
            column("artifact_attached_at", "timestamptz", True),
            column("accepted_at", "timestamptz", True),
            column("finished_at", "timestamptz", True),
            column("disposition_code", "text", True),
        ],
        unique=[["id", "organization_id"]],
        index_candidates=[
            "organization_id",
            "work_state",
            "lease_expires_at",
            "parent_run_id",
        ],
    )
    typed = ",".join(typed_fields)
    table["structured_constraints"] = [
        check("generation_runs_contract_kind_allowed", "contract_kind IN ('typed','legacy_fixture')"),
        check(
            "generation_runs_typed_contract_complete",
            f"(contract_kind='typed' AND num_nonnulls({typed})={len(typed_fields)}) OR "
            f"(contract_kind='legacy_fixture' AND num_nonnulls({typed})=0)",
        ),
        check("generation_runs_job_type_format", "job_type IS NULL OR job_type ~ '^[a-z][a-z0-9_]*(?:\\.[a-z][a-z0-9_]*)+$'"),
        check("generation_runs_job_version_format", "job_version IS NULL OR job_version ~ '^v[1-9][0-9]*$'"),
        check("generation_runs_input_digest_format", f"input_digest IS NULL OR input_digest ~ '{DIGEST}'"),
        check("generation_runs_contract_digest_format", f"contract_digest IS NULL OR contract_digest ~ '{DIGEST}'"),
        check("generation_runs_authorization_digest_format", f"authorization_digest IS NULL OR authorization_digest ~ '{DIGEST}'"),
        check("generation_runs_policy_revision_format", f"policy_revision IS NULL OR policy_revision ~ '{REVISION}'"),
        check("generation_runs_output_profile_allowed", "output_profile IS NULL OR output_profile IN ('knowledge/v1','instruction-spec/v1')"),
        check("generation_runs_typed_limits", "(maximum_output_tokens IS NULL OR maximum_output_tokens BETWEEN 1 AND 1000000) AND (minimum_context_characters IS NULL OR minimum_context_characters BETWEEN 1 AND 100000000) AND (organization_concurrency_limit IS NULL OR organization_concurrency_limit BETWEEN 1 AND 10000) AND (organization_backlog_limit IS NULL OR organization_backlog_limit BETWEEN 1 AND 1000000)"),
        check("generation_runs_execution_mode_allowed", "execution_mode IN ('synchronous','asynchronous','streaming')"),
        check("generation_runs_lane_allowed", "lane IN ('interactive','immediate','standard','background','batch','media','restricted','evaluation')"),
        check("generation_runs_priority_check", "priority BETWEEN -1000 AND 1000"),
        check("generation_runs_deadline_order", "deadline_at IS NULL OR deadline_at > ready_at"),
        check("generation_runs_attempt_bound", "maximum_attempts BETWEEN 1 AND 100"),
        check("generation_runs_work_state_allowed", "work_state IN ('queued','leased','submitted','reconciling','validating','accepted','failed','blocked','cancelled')"),
        check("generation_runs_revision_check", "revision >= 0"),
        check("generation_runs_lease_generation_check", "lease_generation >= 0 AND lease_generation <= 9007199254740991"),
        check("generation_runs_lease_complete", "(lease_owner IS NULL) = (lease_expires_at IS NULL) AND (lease_owner IS NULL OR lease_owner ~ '^[A-Za-z0-9_.:-]{1,128}$')"),
        check("generation_runs_cancellation_request", "num_nonnulls(cancellation_requested_at,cancellation_requested_by,cancellation_reason) IN (0,3) AND (cancellation_reason IS NULL OR cancellation_reason ~ '" + SAFE_CODE + "')"),
        check("generation_runs_cancelled_complete", "(work_state='cancelled') = (cancelled_at IS NOT NULL) AND (cancelled_at IS NULL OR contract_kind='legacy_fixture' OR cancellation_requested_at IS NOT NULL)"),
        check("generation_runs_output_digest_format", f"output_digest IS NULL OR output_digest ~ '{DIGEST}'"),
        check("generation_runs_terminal_no_lease", "work_state NOT IN ('accepted','failed','cancelled') OR lease_owner IS NULL"),
        check("generation_runs_acceptance_complete", "(work_state='accepted') = (accepted_at IS NOT NULL) AND (work_state<>'accepted' OR output_digest IS NOT NULL)"),
        check("generation_runs_artifact_complete", "(artifact_asset_id IS NULL) = (artifact_attached_at IS NULL) AND (artifact_asset_id IS NULL OR output_digest IS NOT NULL)"),
        check("generation_runs_finished_state", "(finished_at IS NULL AND work_state NOT IN ('accepted','failed','cancelled')) OR (finished_at IS NOT NULL AND work_state IN ('accepted','failed','cancelled'))"),
        check("generation_runs_disposition_format", f"disposition_code IS NULL OR disposition_code ~ '{SAFE_CODE}'"),
        check("generation_runs_parent_not_self", "parent_run_id IS NULL OR parent_run_id <> id"),
        foreign_key(
            "generation_runs_parent_organization",
            ["parent_run_id", "organization_id"],
            "generation_runs",
            ["id", "organization_id"],
        ),
    ]
    return table


def generation_execution_attempts():
    table = new_table(
        "generation_execution_attempts",
        "Durable generation lease, dispatch and normalized provider evidence history",
        [
            column("id", "uuid", pk=True),
            column("created_at", "timestamptz", default="clock_timestamp()"),
            column("organization_id", "uuid", references="organizations.id"),
            column("run_id", "uuid", references="generation_runs.id"),
            column("execution_id", "uuid", references="generation_executions.id"),
            column("attempt_number", "integer"),
            column("lease_generation", "bigint"),
            column("worker_id", "text"),
            column("started_at", "timestamptz", default="clock_timestamp()"),
            column("lease_expires_at", "timestamptz"),
            column("ended_at", "timestamptz", True),
            column(
                "state",
                "text",
                allowed_values=[
                    "claimed",
                    "submitted",
                    "reconciling",
                    "receipted",
                    "accepted",
                    "failed",
                    "cancelled",
                    "superseded",
                ],
            ),
            column("failure_code", "text", True),
            column("provider_id", "text"),
            column("requested_model", "text"),
            column("adapter_version", "text"),
            column("configuration_revision", "text"),
            column("provider_reference", "text", True),
            column("actual_model", "text", True),
            column("price_revision", "text", True),
            column("submitted_at", "timestamptz", True),
            column("receipted_at", "timestamptz", True),
            column("usage_status", "text", default="'unknown'::text", allowed_values=["unknown", "estimated", "actual"]),
            column("input_tokens", "bigint", True),
            column("output_tokens", "bigint", True),
            column("total_tokens", "bigint", True),
            column("artifact_digest", "text", True),
        ],
        unique=[
            ["run_id", "attempt_number"],
            ["run_id", "lease_generation"],
            ["id", "organization_id"],
            ["id", "execution_id", "organization_id"],
            ["id", "run_id", "organization_id"],
            ["execution_id", "provider_reference"],
        ],
        index_candidates=["organization_id", "execution_id", "lease_expires_at"],
    )
    table["structured_constraints"] = [
        check("generation_execution_attempts_numbers", "attempt_number BETWEEN 1 AND 100 AND lease_generation BETWEEN 1 AND 9007199254740991"),
        check("generation_execution_attempts_worker_format", "worker_id ~ '^[A-Za-z0-9_.:-]{1,128}$'"),
        check("generation_execution_attempts_lease_order", "lease_expires_at > started_at AND (ended_at IS NULL OR ended_at >= started_at)"),
        check("generation_execution_attempts_state_allowed", "state IN ('claimed','submitted','reconciling','receipted','accepted','failed','cancelled','superseded')"),
        check("generation_execution_attempts_failure_format", f"failure_code IS NULL OR failure_code ~ '{SAFE_CODE}'"),
        check("generation_execution_attempts_route_format", f"provider_id ~ '^[a-z][a-z0-9_.-]{{0,79}}$' AND length(requested_model) BETWEEN 1 AND 200 AND adapter_version ~ '{ADAPTER_REVISION}' AND configuration_revision ~ '{REVISION}'"),
        check("generation_execution_attempts_provider_reference_format", "provider_reference IS NULL OR length(provider_reference) BETWEEN 1 AND 500"),
        check("generation_execution_attempts_actual_model_format", "actual_model IS NULL OR length(actual_model) BETWEEN 1 AND 200"),
        check("generation_execution_attempts_price_revision_format", f"price_revision IS NULL OR price_revision ~ '{REVISION}'"),
        check("generation_execution_attempts_submission_complete", "submitted_at IS NULL OR state IN ('submitted','reconciling','receipted','accepted','failed','cancelled','superseded')"),
        check("generation_execution_attempts_receipt_complete", "(receipted_at IS NULL) = (artifact_digest IS NULL) AND (receipted_at IS NULL OR state IN ('receipted','accepted','failed','cancelled','superseded'))"),
        check("generation_execution_attempts_accepted_receipt", "state <> 'accepted' OR receipted_at IS NOT NULL"),
        check("generation_execution_attempts_usage_status_allowed", "usage_status IN ('unknown','estimated','actual')"),
        check("generation_execution_attempts_usage_complete", "(usage_status='unknown' AND num_nonnulls(input_tokens,output_tokens,total_tokens)=0) OR (usage_status IN ('estimated','actual') AND input_tokens BETWEEN 0 AND 9007199254740991 AND output_tokens BETWEEN 0 AND 9007199254740991 AND total_tokens BETWEEN 0 AND 9007199254740991 AND total_tokens=input_tokens+output_tokens)"),
        check("generation_execution_attempts_artifact_format", f"artifact_digest IS NULL OR artifact_digest ~ '{DIGEST}'"),
        partial_unique("generation_execution_attempts_one_open", ["run_id"], "ended_at IS NULL"),
        foreign_key(
            "generation_execution_attempts_run_organization",
            ["run_id", "organization_id"],
            "generation_runs",
            ["id", "organization_id"],
        ),
        foreign_key(
            "generation_execution_attempts_execution_run",
            ["execution_id", "run_id", "organization_id"],
            "generation_executions",
            ["id", "run_id", "organization_id"],
        ),
    ]
    return table


def generation_run_dependencies():
    table = new_table(
        "generation_run_dependencies",
        "Immutable organization-scoped generation dependency pinned to accepted output digest",
        [
            column("id", "uuid", pk=True),
            column("created_at", "timestamptz", default="clock_timestamp()"),
            column("organization_id", "uuid", references="organizations.id"),
            column("run_id", "uuid", references="generation_runs.id"),
            column("depends_on_run_id", "uuid", references="generation_runs.id"),
            column("required_output_digest", "text"),
        ],
        unique=[
            ["run_id", "depends_on_run_id"],
            ["id", "organization_id"],
        ],
        index_candidates=["organization_id", "depends_on_run_id"],
        history="Immutable edges supplied in full at admission; no later graph mutation or cross-tenant relationship.",
    )
    table["structured_constraints"] = [
        check("generation_run_dependencies_not_self", "run_id <> depends_on_run_id"),
        check("generation_run_dependencies_digest_format", f"required_output_digest ~ '{DIGEST}'"),
        foreign_key(
            "generation_run_dependencies_run_organization",
            ["run_id", "organization_id"],
            "generation_runs",
            ["id", "organization_id"],
        ),
        foreign_key(
            "generation_run_dependencies_target_organization",
            ["depends_on_run_id", "organization_id"],
            "generation_runs",
            ["id", "organization_id"],
        ),
    ]
    return table


def generation_provider_models():
    table = new_table(
        "generation_provider_models",
        "Canonical organization connection model routing, capability and capacity configuration",
        [
            column("id", "uuid", pk=True),
            column("created_at", "timestamptz", default="clock_timestamp()"),
            column("organization_id", "uuid", references="organizations.id"),
            column("connection_id", "uuid", references="provider_connections.id"),
            column("requested_model", "text"),
            column("accepted_actual_models", "text[]"),
            column("adapter_version", "text"),
            column("configuration_revision", "text"),
            column("capability", "text", default="'text.generate'::text", allowed_values=["text.generate"]),
            column("output_profiles", "text[]"),
            column("execution_modes", "text[]"),
            column("destination", "text"),
            column("regions", "text[]"),
            column("platform_approved", "boolean", default="false"),
            column("active", "boolean", default="false"),
            column("health_state", "text", default="'unknown'::text", allowed_values=["unknown", "healthy", "unavailable"]),
            column("health_checked_at", "timestamptz", True),
            column("maximum_output_tokens", "integer"),
            column("maximum_context_characters", "integer"),
            column("model_concurrency_limit", "integer"),
            column("preference", "integer", default="0"),
            column("price_revision", "text"),
        ],
        unique=[["connection_id", "requested_model"], ["id", "organization_id"]],
        index_candidates=["organization_id", "connection_id"],
        verbs="Trusted owner configuration only; runtime registry is a projection and activation alone does not authorize egress.",
    )
    table["structured_constraints"] = [
        check("generation_provider_models_model_length", "length(btrim(requested_model)) BETWEEN 1 AND 200 AND requested_model=ANY(accepted_actual_models)"),
        check("generation_provider_models_actual_models_shape", "cardinality(accepted_actual_models) BETWEEN 1 AND 20 AND requested_model=ANY(accepted_actual_models)"),
        check("generation_provider_models_revision_format", f"adapter_version ~ '{ADAPTER_REVISION}' AND configuration_revision ~ '{REVISION}' AND price_revision ~ '{REVISION}'"),
        check("generation_provider_models_capability_allowed", "capability='text.generate'"),
        check("generation_provider_models_output_profiles", "cardinality(output_profiles) BETWEEN 1 AND 20 AND output_profiles <@ ARRAY['knowledge/v1','instruction-spec/v1']::text[]"),
        check("generation_provider_models_execution_modes", "cardinality(execution_modes) BETWEEN 1 AND 3 AND execution_modes <@ ARRAY['synchronous','asynchronous','streaming']::text[]"),
        check("generation_provider_models_destination", "destination ~ '^https://[A-Za-z0-9.-]+(:[0-9]{1,5})?$'"),
        check("generation_provider_models_regions", "cardinality(regions) BETWEEN 1 AND 50"),
        check("generation_provider_models_health_allowed", "health_state IN ('unknown','healthy','unavailable') AND (health_state='healthy') = (health_checked_at IS NOT NULL)"),
        check("generation_provider_models_active_eligible", "NOT active OR (platform_approved AND health_state='healthy' AND health_checked_at IS NOT NULL)"),
        check("generation_provider_models_limits", "maximum_output_tokens BETWEEN 1 AND 1000000 AND maximum_context_characters BETWEEN 1 AND 100000000 AND model_concurrency_limit BETWEEN 1 AND 10000 AND preference BETWEEN -1000000 AND 1000000"),
        foreign_key(
            "generation_provider_models_connection_organization",
            ["connection_id", "organization_id"],
            "provider_connections",
            ["id", "owner_id"],
        ),
    ]
    return table


def build_delta(model: dict, base: str):
    desired = {
        "generation_runs": generation_runs(),
        "generation_execution_attempts": generation_execution_attempts(),
        "generation_run_dependencies": generation_run_dependencies(),
        "generation_provider_models": generation_provider_models(),
    }
    for name in (
        "provider_connections",
        "generation_executions",
        "production_candidates",
    ):
        desired[name] = copy.deepcopy(model["tables"][name])

    connections = desired["provider_connections"]
    connections["columns"].extend(
        [
            column("generation_policy_revision", "text", True),
            column("generation_concurrency_limit", "integer", True),
            column("generation_interactive_reserved", "integer", True),
            column("generation_backlog_limit", "integer", True),
        ]
    )
    connections["unique"].append(["id", "owner_id"])
    provider_check = next(
        item
        for item in connections["structured_constraints"]
        if item["name"] == "provider_connections_provider_check"
    )
    provider_check["expression"] = provider_check["expression"].replace(
        "'native'", "'native','gloo','openai'"
    )
    connections["structured_constraints"].extend(
        [
            check("provider_connections_generation_policy_format", f"generation_policy_revision IS NULL OR generation_policy_revision ~ '{REVISION}'"),
            check("provider_connections_generation_limits", "num_nonnulls(generation_policy_revision,generation_concurrency_limit,generation_interactive_reserved,generation_backlog_limit) IN (0,4) AND (generation_concurrency_limit IS NULL OR (generation_concurrency_limit BETWEEN 1 AND 10000 AND generation_interactive_reserved BETWEEN 0 AND generation_concurrency_limit AND generation_backlog_limit BETWEEN 1 AND 1000000))"),
        ]
    )

    executions = desired["generation_executions"]
    executions["columns"].extend(
        [
            column("run_id", "uuid", references="generation_runs.id"),
            column("route_sequence", "integer", default="0"),
            column("reroute_of_execution_id", "uuid", True, references="generation_executions.id"),
            column("reroute_reason", "text", True),
            column("provider_id", "text", True),
            column("requested_model", "text", True),
            column("adapter_version", "text", True),
            column("route_policy_revision", "text", True),
            column("route_evidence", "jsonb", True),
        ]
    )
    executions["unique"].extend(
        [
            ["id", "organization_id"],
            ["id", "run_id", "organization_id"],
            ["run_id", "route_sequence"],
        ]
    )
    executions["index_candidates"].extend(["run_id", "reroute_of_execution_id"])
    executions["structured_constraints"].extend(
        [
            check("generation_executions_route_sequence", "route_sequence >= 0 AND route_sequence <= 100"),
            check("generation_executions_reroute_complete", "(route_sequence=0 AND reroute_of_execution_id IS NULL AND reroute_reason IS NULL) OR (route_sequence>0 AND reroute_of_execution_id IS NOT NULL AND reroute_of_execution_id<>id AND reroute_reason ~ '" + SAFE_CODE + "')"),
            check("generation_executions_provider_format", "provider_id IS NULL OR provider_id ~ '^[a-z][a-z0-9_.-]{0,79}$'"),
            check("generation_executions_requested_model_format", "requested_model IS NULL OR length(requested_model) BETWEEN 1 AND 200"),
            check("generation_executions_adapter_revision_format", f"adapter_version IS NULL OR adapter_version ~ '{ADAPTER_REVISION}'"),
            check("generation_executions_route_policy_format", f"route_policy_revision IS NULL OR route_policy_revision ~ '{REVISION}'"),
            check("generation_executions_route_evidence_object", "route_evidence IS NULL OR jsonb_typeof(route_evidence)='object'"),
            foreign_key(
                "generation_executions_run_organization",
                ["run_id", "organization_id"],
                "generation_runs",
                ["id", "organization_id"],
            ),
            foreign_key(
                "generation_executions_reroute_same_run",
                ["reroute_of_execution_id", "run_id", "organization_id"],
                "generation_executions",
                ["id", "run_id", "organization_id"],
            ),
        ]
    )

    candidates = desired["production_candidates"]
    candidates["columns"].append(
        column("attempt_id", "uuid", True, references="generation_execution_attempts.id")
    )
    candidates["index_candidates"].append("attempt_id")
    candidates["structured_constraints"].extend(
        [
            check("production_candidates_attempt_execution", "attempt_id IS NULL OR execution_id IS NOT NULL"),
            partial_unique(
                "production_candidates_attempt_artifact_unique",
                ["attempt_id", "artifact_asset_id"],
                "attempt_id IS NOT NULL",
            ),
            foreign_key(
                "production_candidates_attempt_execution_organization",
                ["attempt_id", "execution_id", "organization_id"],
                "generation_execution_attempts",
                ["id", "execution_id", "organization_id"],
            ),
        ]
    )
    return {
        "base": base,
        "status": "allocated_model_delta",
        "migration": "0074-ai-job-execution-durability",
        "tables": {name: desired[name] for name in sorted(desired)},
    }


def reconcile_prefixes(model: dict, delta: dict):
    for name, wanted in delta["tables"].items():
        if name not in model["tables"]:
            continue
        current = model["tables"][name]
        for field in ("columns", "unique", "index_candidates"):
            if current[field] != wanted[field][: len(current[field])]:
                raise SystemExit(f"{name}.{field} changed; reconcile before allocation")
        existing = current["structured_constraints"]
        for index, constraint in enumerate(existing):
            candidate = wanted["structured_constraints"][index]
            if candidate != constraint and not (
                name == "provider_connections"
                and constraint["name"] == "provider_connections_provider_check"
            ):
                raise SystemExit(
                    f"{name}.structured_constraints changed at {constraint['name']}"
                )


def stage(destination: Path, delta: dict):
    destination = destination.resolve()
    if destination.exists() or destination.is_relative_to(REPOSITORY):
        raise SystemExit("destination must be a new directory outside the repository")
    database = destination / "packages" / "database"
    shutil.copytree(REPOSITORY / "packages" / "database", database)
    scripts = destination / "scripts"
    scripts.mkdir()
    for name in ("db-migrate.mjs", "verify-migration-equivalence.mjs"):
        shutil.copyfile(REPOSITORY / "scripts" / name, scripts / name)
    model_path = database / "model" / "logical-model.json"
    model = json.loads(model_path.read_text(encoding="utf-8"))
    reconcile_prefixes(model, delta)
    for name, table in delta["tables"].items():
        model["tables"][name] = copy.deepcopy(table)
    model_path.write_text(json.dumps(model, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    schema = database / "schema"
    subprocess.run([sys.executable, str(schema / "compile_schema.py"), "--write"], check=True)
    subprocess.run([sys.executable, str(schema / "compile_schema.py"), "--check"], check=True)
    report = {
        "status": "fresh_compile_only_allocated",
        "base": delta["base"],
        "migration": delta["migration"],
        "tables": sorted(delta["tables"]),
        "newTables": sorted(name for name in delta["tables"] if name not in json.loads((REPOSITORY / "packages/database/model/logical-model.json").read_text(encoding="utf-8"))["tables"]),
        "generatedSchema": str(schema / "schema.sql"),
        "modelSha256": hashlib.sha256(model_path.read_bytes()).hexdigest(),
        "schemaSha256": hashlib.sha256((schema / "schema.sql").read_bytes()).hexdigest(),
        "canonicalModelModified": False,
        "migrationAllocated": True,
    }
    (destination / "rehearsal-report.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(report, indent=2))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("destination", nargs="?", type=Path)
    parser.add_argument("--write-delta", action="store_true")
    args = parser.parse_args()
    model_path = REPOSITORY / "packages/database/model/logical-model.json"
    model = json.loads(model_path.read_text(encoding="utf-8"))
    base = subprocess.check_output(
        ["git", "rev-parse", "origin/main"], cwd=REPOSITORY, text=True
    ).strip()
    baseline = json.loads(
        subprocess.check_output(
            ["git", "show", "origin/main:packages/database/model/logical-model.json"],
            cwd=REPOSITORY,
            text=True,
        )
    )
    delta = build_delta(baseline, base)
    reconcile_prefixes(baseline, delta)
    if args.write_delta:
        DELTA_PATH.write_text(json.dumps(delta, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"Wrote unallocated delta {DELTA_PATH}")
        return
    if args.destination is None:
        raise SystemExit("a new staging destination is required")
    stage(args.destination, delta)


if __name__ == "__main__":
    main()
