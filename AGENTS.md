# Becomuna agent notes

The API foundation in `docs/api/foundation/` is the current backend standard. `docs/api/foundation/DEVELOPMENT-STANDARDS.md` is the permanent rule for later API changes. `docs/api/workstreams/WS-00.md` records shared ownership of the foundation contracts.

- Extend `apps/api` through a module that follows `MODULE-TEMPLATE.md`.
- Keep one generated SDK in `packages/sdk`.
- Call database commands through the transaction boundary in `apps/api/src/foundation/database.ts`.
- Activate demand-driven components through the component registry when a real business consumer exists; unactivated components remain unregistered.
- WS-00 owns migration allocation and application to primary `becomuna_v1`. Verify on an approved isolated target first and use the existing migration runner with `BECOMUNA_ALLOW_DATABASE_MIGRATION=1`.
- Disposable tests require `BECOMUNA_DISPOSABLE=1`.

- Parallel WS-03 through WS-08 development has ended. Follow `docs/api/phases/README.md`. Phase 02 and Phase 03 are accepted (`api-functional-baseline-v1.0` at `44751f9`). Phase 04 component alignment is next and must not start until explicitly assigned. One integration owner and a verified gate between phases. Serial phase instructions supersede historical parallel branch coordination; retain original business requirements and acceptance criteria. WS-00 foundation implementation is complete. Do not begin reporting or screens in these phases. Primary `becomuna_v1` is ledger-verified through `0022-versioned-site-media` following owner-authorized application on December 4, 2026. Migrations `0023-site-media-delivery`, `0024-file-maintenance-authority` and `0025-native-curriculum-manifest` are merged and isolated-verified, but primary application remains separately owner-authorized. The next unused migration id is `0026`. One serial integration owner writes to `main`; do not start new parallel workstreams or reopen the closed WS-00 foundation.
