# Agent development coordination

Read [AGENTS.md](../../AGENTS.md) first. Use [STATE.json](STATE.json) to discover active initiative, integration target, dependencies and work specifications. Run `npm run docs:status` for the current local projection. Source state is a coordination register, not a live GitHub lock or acceptance certificate.

## Assignment intake

Use [transient assignment intake](intake/) for detailed owner-provided briefs and copy-ready execution prompts. One package per assignment; these are not standing instructions or active work records. Register bounded active work through STATE.json and the existing flat specification convention. After actual acceptance, transfer durable knowledge into the existing authorities, record evidence, and remove the completed package with the coordinator.

## Ownership and lifecycle

The integration owner controls changes to shared state and migration allocation. An agent checks current main, integration head, PRs, existing work and current ownership before starting. Queued means proposed work, not an available exclusive lock; confirm scope and ownership with the assigned coordinator. Mark in-progress only when assigned and record the assigned owner; blocked records need an explicit reason. Do not overwrite another agent's branch or uncommitted work. Independent agents own separate work files and log entries.

Active specs define outcomes and acceptance, not an alternate capability inventory. Keep permanent rules in product or engineering documents. Use existing capability and scenario registries for coverage. When closing an assignment, record actual evidence in a uniquely named log entry, update the relevant permanent knowledge and remove the completed work record/spec through the integration owner. Remove satisfied dependencies from remaining work only after recording acceptance. Completed assignments do not belong in STATE.json.

## History

Use [log](log) for immutable completed-work entries, named `YYYY-MM-DD-slug.md` within a monthly directory. Each has Meaningful changes, Verification, Remaining work and References sections. Record exact source and evidence; distinguish completed implementation from pending acceptance. Do not record credentials, raw agent transcripts or fabricated results. Corrections use a subsequent entry. Run `npm run docs:log` for the chronological index, or `npm run docs:log -- --full` to read entries; do not maintain a competing manual changelog.

The [reviewed consolidation checkpoint](../engineering/CONSOLIDATION-CHECKPOINT.md) is dated evidence for this initial state, not live status. The canonical PR and Git history remain authoritative for current changes. Use the existing [capability register](../capabilities/README.md), [scenario gap register](../scenarios/CAPABILITY-GAP-REGISTER.md) and database coverage gaps for backlog detail; do not maintain another parallel backlog. Use `npm run docs:inventory` after dependency installation to derive source facts without hand-maintained counts.
