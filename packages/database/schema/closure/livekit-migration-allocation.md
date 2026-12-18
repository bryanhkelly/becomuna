# Migration allocation — LiveKit native realtime (registered as 0132)

**Status:** Registered on December 18, 2026 as `0132-native-livekit-media` (product-owner directed, "fully implement livekit"). The native media candidates (room instances and connections, server-authorized join, signed provider observations, the restricted worker role) were promoted into the forward artifact together with organization activation, Class Session provisioning, detach and status commands. Not applied to primary. The history below is retained as evidence.

| Field | Value |
| ----- | ----- |
| Migration id | Next eligible `0108` (confirm before registration; `0107` went to the template install repair) |
| Proposed version name | `0108-realtime-livekit-persistence` (final slug follows forward artifact) |
| Owner | WS-REALTIME / native LiveKit integration ([#212](https://github.com/bryanhkelly/becomuna/issues/212)) |
| Prerequisite ledger | Latest registered manifest entry, currently `0107-website-template-trusted-install` |
| Allocator | WS-00 coordination (recorded December 17, 2026 Pacific) |

## Scope intent

Room instance and participant connection persistence, restricted join/leave commands, idempotent signed provider event receipt, and related `becomuna_auth` executables for LiveKit. Reuse calendar event, class session, instruction run and existing virtual-meeting contracts; do not invent a parallel session or attendance engine.

Application adapters (`apps/api/src/foundation/livekit.ts`, `livekit-webhook.ts`) are already on main; this migration owns durable schema and owner commands only.

## Preconditions before registering `manifest.json`

1. Logical model changes compiled; `compile_schema.py --check` and `db:verify` pass.
2. Disposable PostgreSQL 18 fresh/upgrade equivalence on the proposed forward artifact.
3. WS-00 or integration owner confirms the next contiguous manifest id.
4. No primary apply until separate owner authorization (same rule as 0092–0094).

## Competing work

The reservation originally named `0095`. On December 17 the integration owner gave `0095` to `0095-calendar-event-child` and `0096` to `0096-institutional-administration`, and moved this reservation to `0097`. Other candidates (including isolated-tested native media work) must take the next id after `0098` or coordinate with the owner named here.

Later on December 17 the owner directed `0097-session-plan-facilitators` (assigned session staff plan their sessions), and this reservation moved to `0098`.

Baseline reconciliation supersedes all earlier reservations; no LiveKit SQL or provider activation is implied.
