#!/usr/bin/env python3
"""Unallocated WS-09A model delta; writes only to explicitly supplied disposable model copy.
Run canonical compile_schema.py after WS-00 allocates an immutable forward migration.
Do not execute against the canonical working model until integration is approved.
"""
import argparse
import json
from pathlib import Path

REFERENCES = {
    "organization_id": "organizations",
    "site_id": "sites",
    "operation_id": "operations",
    "class_enrollment_id": "class_enrollments",
    "verified_learning_time_id": "verified_learning_time",
    "assessment_result_id": "assessment_results",
    "credit_award_id": "credit_awards",
    "official_grade_id": "official_academic_grades",
    "class_session_id": "class_sessions",
    "launch_workflow_id": "launch_workflows",
    "relationship_id": "relationships",
    "funding_award_id": "funding_awards",
    "payment_id": "payments",
    "refund_id": "refunds",
    "campaign_recipient_id": "campaign_recipients",
    "campaign_delivery_id": "campaign_deliveries"
}
# Keep physical column order identical to the ordered candidate ALTERs.
OBS_COLUMNS = [
    {"name": "capture_contract", "type": "text", "nullable": True},
    {"name": "capture_state", "type": "text", "nullable": True},
    {"name": "capture_fact_count", "type": "bigint", "nullable": True},
    {"name": "capture_owner_id", "type": "uuid", "nullable": True, "references": "organizations.id"},
    {"name": "capture_currency", "type": "text", "nullable": True},
    {"name": "capture_key", "type": "text", "nullable": True},
    {"name": "supersedes_id", "type": "uuid", "nullable": True, "references": "metric_observations.id"},
    {"name": "capture_filters", "type": "jsonb", "nullable": False, "default": "'{}'::jsonb"},
    {"name": "capture_grant_ids", "type": "uuid[]", "nullable": False, "default": "'{}'::uuid[]"},
    {"name": "capture_grant_evidence", "type": "jsonb", "nullable": True},
    {"name": "capture_disclosure_floor", "type": "integer", "nullable": True},
]
parser = argparse.ArgumentParser()
parser.add_argument("source", type=Path)
parser.add_argument("destination", type=Path)
args = parser.parse_args()
if args.source.resolve() == args.destination.resolve() or args.destination.exists():
    raise SystemExit("destination must be a new model copy")
model = json.loads(args.source.read_text())
observations = model["tables"]["metric_observations"]
pins = model["tables"]["metric_observation_sources"]
next(c for c in observations["columns"] if c["name"] == "value")["nullable"] = True
for col in OBS_COLUMNS:
    assert col["name"] not in {c["name"] for c in observations["columns"]}
    observations["columns"].append(col)
observations["unique"].extend([["capture_key"], ["supersedes_id"]])
observations["structured_constraints"].append({
    "name": "metric_observations_capture_context", "kind": "check",
    "expression": "(capture_contract IS NULL AND capture_owner_id IS NULL AND capture_currency IS NULL AND capture_key IS NULL AND supersedes_id IS NULL AND capture_state IS NULL AND capture_fact_count IS NULL AND value IS NOT NULL) OR (capture_contract IS NOT NULL AND capture_contract = 'ws09a-v1' AND capture_owner_id IS NOT NULL AND capture_key IS NOT NULL AND capture_state IS NOT NULL AND capture_fact_count IS NOT NULL AND capture_fact_count >= 0 AND (supersedes_id IS NULL OR supersedes_id <> id) AND ((capture_state = 'available' AND value IS NOT NULL AND capture_fact_count > 0) OR (capture_state = 'unavailable' AND value IS NULL AND capture_fact_count = 0 AND population_count = 0)))"
})
# NULL currency represents the single non-monetary root, not distinct roots.
# Filter/grant validation checks use reporting functions created by the forward
# artifact and must be installed there, after those functions exist.
observations["structured_constraints"].append({
    "name": "ws09a_one_union_aware_capture_root",
    "kind": "partial_unique",
    "columns": [
        "capture_owner_id", "scope_id", "metric_version_id", "period_start",
        "period_end", "capture_currency", "capture_filters", "capture_grant_ids",
    ],
    "nulls_not_distinct": True,
    "predicate": "capture_contract='ws09a-v1' AND supersedes_id IS NULL",
})
for col, table in REFERENCES.items():
    assert col not in {c["name"] for c in pins["columns"]}
    pins["columns"].append({"name": col, "type": "uuid", "nullable": True, "references": table + ".id"})
    pins["unique"].append(["observation_id", col])
    pins["index_candidates"].append(col)
constraint = next(c for c in pins["structured_constraints"] if c["name"] == "metric_observation_sources_exactly_one")
anchor = "funding_disbursement_id)"
if constraint["expression"].count(anchor) != 1:
    raise SystemExit("unexpected existing typed-source constraint")
constraint["expression"] = constraint["expression"].replace(
    anchor, "funding_disbursement_id," + ",".join(REFERENCES) + ")"
)
args.destination.write_text(json.dumps(model, indent=2, ensure_ascii=False) + "\n")
