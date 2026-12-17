# Native realtime communications foundation

## Meaningful changes

Consolidated the LiveKit credential and signed webhook verification adapters from PRs #211 and #213 into a single proposed integration revision on current main. Tokens use short-lived, room-scoped and participation-scoped grants; webhook verification authenticates the exact received bytes. No routes are activated, no database schema is changed and no cloud credentials are introduced.

## Verification

Webhook-only PR #213 passed `verify` and `browser-regression` (run 49861251339). Credential-only PR #211 passed browser regression but failed strict TypeScript index-signature access in its test (run 49861657861); corrected the test without weakening assertions. Both canonical CI jobs must pass the combined proposal. No actual cloud or restricted command acceptance is claimed.

## Remaining work

Migration id **`0095`** is reserved for LiveKit persistence and owner commands (see [`livekit-migration-allocation.md`](../../../../packages/database/schema/closure/livekit-migration-allocation.md) and log `2026-12-17-livekit-migration-0095-allocation.md`). Register the forward artifact in `manifest.json` only after model compile and disposable PostgreSQL 18 equivalence.

Then integrate current restricted class/session eligibility and provider-account scope; register join command and durable, idempotent signed event receipt before exposing routes. Generate OpenAPI/SDK, promote approved Brentwood controls, and prove authenticated two-client media, revocation, enrollment denials, recording consent and production readback. Provider observations are evidence, not authoritative attendance. No primary migration or production activation in this slice.

## References

Base main `1ec3a168e0ce8bcb81b68bb0f9a93c3fe941b022`. [Work and acceptance tracking](https://github.com/bryanhkelly/becomuna/issues/212).
