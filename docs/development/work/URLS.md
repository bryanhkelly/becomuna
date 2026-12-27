# WS-URLS: Reconcile friendly URLs and managed Go Links

Status, dependencies and coordination live in [STATE.json](../STATE.json). Follow [AGENTS.md](../../../AGENTS.md) and inspect existing work before implementation.

## Outcome

Reconcile #55 before dependent #56. Preserve site identity, public path ownership, reserved routes, managed Go Link lifecycle and publication security. Coordinate migration slots with the integration owner; never replay stale numbered migrations.

## Acceptance

Prove public/preview separation, scoped administration, collision and reserved-path denial, withdrawal/revocation, persisted redirect resolution and exact generated API/SDK consistency.

## Integration status

The recovered migrations are on main and are ledger-verified on primary through 0070 as of December 14; this does not close remaining browser and operational acceptance. #55 and #56 are reconciled as migrations 0062 and 0063 with API and SDK acceptance (REF-09, REF-10); see the [2026-12-06 log](../log/2026-12/2026-12-06-consolidation-reconciliation.md). The web application now shows named record and claimed site addresses; see [record addresses](../../engineering/WEB-APPLICATION-COMPOSITION.md#record-addresses) and the [2026-12-27 log](../log/2026-12/2026-12-27-readable-addresses.md). Site names sit under `/o/`, so they cannot collide with application routes. Remaining: public/preview separation.

Record actual acceptance and remaining limitations in the development log. Do not claim completion from source presence.
