# Becomuna agent notes

The API foundation in `docs/api/foundation/` is the current backend standard. `docs/api/foundation/DEVELOPMENT-STANDARDS.md` is the permanent rule for later API changes. `docs/api/workstreams/WS-00.md` records shared ownership of the foundation contracts.

- Extend `apps/api` through a module that follows `MODULE-TEMPLATE.md`.
- Keep one generated SDK in `packages/sdk`.
- Call database commands through the transaction boundary in `apps/api/src/foundation/database.ts`.
- Activate demand-driven components through the component registry when a real business consumer exists; unactivated components remain unregistered.
- WS-00 owns migration allocation and application to primary `becomuna_v1`. Verify on an approved isolated target first and use the existing migration runner with `BECOMUNA_ALLOW_DATABASE_MIGRATION=1`.
- Disposable tests require `BECOMUNA_DISPOSABLE=1`.

- Parallel WS-03 through WS-08 development has ended. Follow `docs/api/phases/README.md`. Phase 02 and Phase 03 are accepted (`api-functional-baseline-v1.0` at `44751f9`). Phase 04 component alignment is next and must not start until explicitly assigned. One integration owner and a verified gate between phases. Serial phase instructions supersede historical parallel branch coordination; retain original business requirements and acceptance criteria. WS-00 foundation implementation is complete. Do not begin reporting or screens in these phases. Primary `becomuna_v1` is ledger-verified through `0022-versioned-site-media` following owner-authorized application on December 4, 2026. Migrations `0023-site-media-delivery`, `0024-file-maintenance-authority` and `0025-native-curriculum-manifest` are merged and isolated-verified, but primary application remains separately owner-authorized. The next unused migration id is `0026`. One serial integration owner writes to `main`; do not start new parallel workstreams or reopen the closed WS-00 foundation.

## Brentwood: mandatory application contract

Brentwood is the only visual design authority for the authenticated product. Import public exports from `@becomuna/brentwood` and its stylesheet once at the root. Never override its selectors, define design tokens, hardcode colors, typography, borders, shadows or component appearance, or introduce competing primitives. Application styles are layout-only. If a pattern is missing, extend and verify Brentwood first, then promote its exact approved artifact. Public partner-site content is a separate branding surface, not a product-wide exception. Run `npm run brentwood:check` and `npm run brentwood:test` before integrating every web change. Do not weaken either gate or change the approved package pin to bypass a failure. Use the native skip-navigation behavior provided by `ProductShell`; do not add a competing shell control. The canonical CI workflow requires both the `verify` and `browser-regression` jobs to pass on the same revision. Browser acceptance uses the production build, existing migrations, synthetic personas and canonical HTTP API, never a separate implementation or a shared database.

## Capability restoration: mandatory implementation standard

For missing or incomplete CAN OS capabilities, follow [CAPABILITY-RESTORATION-STANDARD.md](docs/engineering/CAPABILITY-RESTORATION-STANDARD.md). Restore business outcomes using current Becomuna architecture, canonical APIs and generated SDK, and Brentwood. Build missing canonical dependencies within assigned ownership, verify complete authenticated workflows, and integrate through existing gates. This standard does not supersede phase boundaries, integration ownership or separate primary migration authorization.

## Scenario-driven integration: mandatory for assigned business scenarios

Follow [SCENARIO-DRIVEN-INTEGRATION-STANDARD.md](docs/engineering/SCENARIO-DRIVEN-INTEGRATION-STANDARD.md) and [scenario index](docs/scenarios/README.md). Distinguish Gate E experience completeness from Gate F functional completeness. Use registered, authorized Brentwood stubs only for the assigned experience gate, never as production transaction success. Preserve existing phase gates, serial integration ownership, canonical CI requirements and separate primary migration authorization.
