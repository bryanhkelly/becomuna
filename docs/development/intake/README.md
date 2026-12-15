# Transient assignment intake

This directory holds temporary, owner-provided assignment packages, not standing instructions, permanent product knowledge, an active work register, or a parallel backlog. The repository's [AGENTS.md](../../../AGENTS.md), [development coordination](../README.md) and [STATE.json](../STATE.json) remain authoritative.

## Package convention

Use one directory per proposed assignment, named with a stable descriptive slug. Include a short `README.md` with the execution prompt, and an `EXECUTION-BRIEF.md` with scope, requirements, source evidence, dependencies, delivery gates and acceptance criteria. Add supporting inputs only when necessary and authorized. Do not commit credentials, private institutional documents, personal information, or raw agent transcripts.

Before dispatch, the owner or coordinator makes the package reachable from main, registers bounded work and its intake entry point in the existing STATE.json and flat work specification convention, verifies the integration target, and supplies the work ID and package path to the assigned agent. The same convention applies regardless of agent or editor. An explicit owner assignment authorizes bounded development; it is not an assignment lock or authorization to deploy. Update the registered work and evidence, not a second status tracker in the package. Proposed packages may be registered as queued; this is not owner dispatch. Candidate implementation evidence and actual acceptance are distinct; review existing work before redispatch. Follow the [assignment readiness rules](../README.md) and proceed with independent authorized work when a later dependency is blocked.

## Closure

After actual acceptance of the assigned outcome, transfer durable decisions and requirements into the existing product, engineering, contract, capability and scenario authorities. Record exact revision, meaningful changes, verification, remaining work and references in a uniquely named development log entry. The integration owner removes the completed active work/spec and satisfied dependencies under the normal coordination process, then removes the entire assignment package directory in the accepted integration change. Check for references before removal. Preserve history through Git; do not maintain a duplicate archive or an active completed assignment. If an assignment is blocked or only partly complete, retain the package until its remaining scope is accepted or explicitly dispositioned by the owner.

Only this reusable intake convention remains permanently; individual packages are transient.
