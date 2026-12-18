# Agent development coordination

Read [AGENTS.md](../../AGENTS.md) first. Use [STATE.json](STATE.json) to discover active initiative, integration target, dependencies and work specifications. Run `npm run docs:status` for the current local projection. Source state is a coordination register, not a live GitHub lock or acceptance certificate. `npm run docs:check` fails when STATE.json's migration prose disagrees with the authorities: a "next id" other than the manifest's next, a migration called not applied to primary that the [primary migration sequence](../api/phases/PRIMARY-MIGRATION-SEQUENCE.md) records as applied, or the reverse.

## Assignment intake

Use [transient assignment intake](intake/) for detailed owner-provided briefs and copy-ready execution prompts. One package per assignment; these are not standing instructions or active work records. Register bounded active work through STATE.json and the existing flat specification convention. After actual acceptance, transfer durable knowledge into the existing authorities, record evidence, and remove the completed package with the coordinator.

## Assignment readiness and agent independence

The same intake format and canonical instructions apply to Copilot, Cursor, Kimi, Codex and other agents. The assignment owner should ensure the package is reachable from main, the active work has a registered specification, the integration target exists, and scope and ownership are explicit before dispatch. If an owner directly assigns a registered work ID, that is authorization to begin bounded implementation, not to claim another agent's work or deploy. Record the actual assigned owner when moving to in-progress under the existing coordination process. Register the intake entry point in STATE for package-based assignments. Main is the sole durable integration baseline; short-lived verification refs may be used for mandatory pre-merge checks, not as competing development baselines. Refresh main and preserve protections.

A missing future migration number, shared integration approval or deployment approval must not stop independent contract, fixture, test or implementation work that does not depend on that authorization. Use current main as the local development base if a retired integration ref is absent; do not recreate obsolete branches or merge around the coordinator. Report the precise blocked action and the evidence already produced.

## Ownership and lifecycle

The integration owner (the `integrationCoordinator` record in STATE.json) controls changes to shared state and migration allocation. An agent checks current main, integration head, PRs, existing work and current ownership before starting. Queued means proposed work, not an available exclusive lock; confirm scope and ownership with the assigned coordinator. Mark in-progress only when assigned and record the assigned owner; blocked records need an explicit reason. Record implementation evidence and remaining acceptance in the existing active record even when ownership is unconfirmed. Do not redispatch an implemented candidate merely because its status is queued. Retain proposed intake as queued with no owner until dispatch. Do not overwrite another agent's branch or uncommitted work. Independent agents own separate work files and log entries.

Active specs define outcomes and acceptance, not an alternate capability inventory. Keep permanent rules in product or engineering documents. Use existing capability and scenario registries for coverage. When closing an assignment, record actual evidence in a uniquely named log entry, update the relevant permanent knowledge and remove the completed work record/spec through the integration owner. Remove satisfied dependencies from remaining work only after recording acceptance. Completed assignments do not belong in STATE.json.

## History

Use [log](log) for immutable completed-work entries, named `YYYY-MM-DD-slug.md` within a monthly directory. Each has Meaningful changes, Verification, Remaining work and References sections. Record exact source and evidence; distinguish completed implementation from pending acceptance. Do not record credentials, raw agent transcripts or fabricated results. Corrections use a subsequent entry. Run `npm run docs:log` for the chronological index, or `npm run docs:log -- --full` to read entries; do not maintain a competing manual changelog.

The [reviewed consolidation checkpoint](../engineering/CONSOLIDATION-CHECKPOINT.md) is dated evidence for this initial state, not live status. The canonical PR and Git history remain authoritative for current changes. Use the existing [capability register](../capabilities/README.md), [scenario gap register](../scenarios/CAPABILITY-GAP-REGISTER.md) and database coverage gaps for backlog detail; do not maintain another parallel backlog. Use `npm run docs:inventory` after dependency installation to derive source facts without hand-maintained counts.
