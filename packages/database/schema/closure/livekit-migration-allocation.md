# Migration allocation — LiveKit native realtime (0095)

**Status:** Reserved (coordination only; not registered in `manifest.json` until forward SQL lands on main).

| Field | Value |
| ----- | ----- |
| Migration id | `0095` |
| Proposed version name | `0095-realtime-livekit-persistence` (final slug follows forward artifact) |
| Owner | WS-REALTIME / native LiveKit integration ([#212](https://github.com/bryanhkelly/becomuna/issues/212)) |
| Prerequisite ledger | `0094-organization-settings` on main and primary |
| Allocator | WS-00 coordination (recorded December 17, 2026 Pacific) |

## Scope intent

Room instance and participant connection persistence, restricted join/leave commands, idempotent signed provider event receipt, and related `becomuna_auth` executables for LiveKit. Reuse calendar event, class session, instruction run and existing virtual-meeting contracts; do not invent a parallel session or attendance engine.

Application adapters (`apps/api/src/foundation/livekit.ts`, `livekit-webhook.ts`) are already on main; this migration owns durable schema and owner commands only.

## Preconditions before registering `manifest.json`

1. Logical model changes compiled; `compile_schema.py --check` and `db:verify` pass.
2. Disposable PostgreSQL 18 fresh/upgrade equivalence on the proposed forward artifact.
3. WS-00 or integration owner confirms no conflicting reservation for `0095`.
4. No primary apply until separate owner authorization (same rule as 0092–0094).

## Competing work

As of reservation time, `packages/database/schema/migrations/manifest.json` ends at `0094-organization-settings`. No `0095-*` forward file, wrapper, or manifest row exists. Other candidates (including isolated-tested native media work) must take the next id **after** `0095` is registered or coordinate with the owner named here before claiming `0095`.