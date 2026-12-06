# WS-ACCEPTANCE: Complete consolidation verification and integration

Status, dependencies and coordination live in [STATE.json](../STATE.json). Follow [AGENTS.md](../../../AGENTS.md) and inspect existing work before implementation.

## Outcome

The integration owner reconciles held branches, diagnostic and saved refs, validates dependency equivalence, and establishes a single verified main baseline. Recover existing work first; no competing product, API, SDK or design-system implementations.

## Acceptance

Complete all listed dependencies, independent fixture isolation, clean OpenAPI/SDK build order, database migration equivalence, authenticated API and browser mutation acceptance, and both exact-revision CI jobs. Record evidence in the development log. Confirm post-merge main separately. Primary migration and deployment require independent authorization and verification. Retire only refs whose unique work is reconciled or intentionally rejected.

Record actual acceptance and remaining limitations in the development log. Do not claim completion from source presence.
