# WS-SCOPE: Correct workspace selection and authorization

Status, dependencies and coordination live in [STATE.json](../STATE.json). Follow [AGENTS.md](../../../AGENTS.md) and inspect existing work before implementation.

## Outcome

Separate authenticated actor, represented person, explicit workspace selection, resolved metadata and resource grants through the session provider and canonical API. Centralize scope guards; never broaden restricted database authorization.

## Acceptance

Exercise inferred versus explicitly selected sites, online sessions, operation-wide and site-specific staff, personal/guardian access, mixed roles, cross-tenant denial and workspace expansion completeness. Include authorization tests and persisted readback. Inspect the 100-operation bound before claiming network-scale acceptance.

Record actual acceptance and remaining limitations in the development log. Do not claim completion from source presence.
