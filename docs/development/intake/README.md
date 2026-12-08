# Transient assignment intake

This directory holds temporary, owner-provided assignment packages, not standing instructions, permanent product knowledge, an active work register, or a parallel backlog. The repository's [AGENTS.md](../../../AGENTS.md), [development coordination](../README.md) and [STATE.json](../STATE.json) remain authoritative.

## Package convention

Use one directory per proposed assignment, named with a stable descriptive slug. Include a short `README.md` with the execution prompt, and an `EXECUTION-BRIEF.md` with scope, requirements, source evidence, dependencies, delivery gates and acceptance criteria. Add supporting inputs only when necessary and authorized. Do not commit credentials, private institutional documents, personal information, or raw agent transcripts.

The owner or coordinator supplies the package path to the agent. The agent reads current repository instructions, discovers existing work, confirms scope and ownership, and asks the coordinator to register bounded active work in the existing STATE.json and flat work specification convention. Intake is not an assignment lock or authorization to deploy. Update the registered work and evidence, not a second status tracker in the package.

## Closure

After actual acceptance of the assigned outcome, transfer durable decisions and requirements into the existing product, engineering, contract, capability and scenario authorities. Record exact revision, meaningful changes, verification, remaining work and references in a uniquely named development log entry. The integration owner removes the completed active work/spec and satisfied dependencies under the normal coordination process, then removes the entire assignment package directory in the accepted integration change. Check for references before removal. Preserve history through Git; do not maintain a duplicate archive or an active completed assignment. If an assignment is blocked or only partly complete, retain the package until its remaining scope is accepted or explicitly dispositioned by the owner.

Only this reusable intake convention remains permanently; individual packages are transient.
