# WS-PERFORMANCE: Integrate route isolation

Status, dependencies and coordination live in [STATE.json](../STATE.json). Follow [AGENTS.md](../../../AGENTS.md) and inspect existing work before implementation.

## Outcome

Reconcile #105 with current application routing. Defer route modules without changing Brentwood identity, public resolution, access policy or navigation semantics.

## Acceptance

Measure initial and deferred bundles with canonical release tooling. Verify production build, public/anonymous/authenticated routes and browser regression. Do not treat a bundle-size improvement as functional acceptance.

Record actual acceptance and remaining limitations in the development log. Do not claim completion from source presence.
