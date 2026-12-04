# Becomuna agent notes

The API foundation in `docs/api/foundation/` is the current backend standard. `docs/api/foundation/DEVELOPMENT-STANDARDS.md` is the permanent rule for later API changes. `docs/api/workstreams/WS-00.md` records shared ownership of the foundation contracts.

- Extend `apps/api` through a module that follows `MODULE-TEMPLATE.md`.
- Keep one generated SDK in `packages/sdk`.
- Call database commands through the transaction boundary in `apps/api/src/foundation/database.ts`.
- Activate demand-driven components through the component registry when a real business consumer exists; unactivated components remain unregistered.
- WS-00 owns migration allocation and application to primary `becomuna_v1`. Verify on an approved isolated target first and use the existing migration runner with `BECOMUNA_ALLOW_DATABASE_MIGRATION=1`.
- Disposable tests require `BECOMUNA_DISPOSABLE=1`.

- Parallel WS-03 through WS-08 development has ended. Follow `docs/api/phases/README.md`. Phase 02 functional consolidation is accepted (through migration `0017`, exact-head CI green). The active phase is Phase 03 repository cleanup, then Phase 04 component alignment, with one integration owner and a verified gate between phases. Serial phase instructions supersede historical parallel branch coordination; retain original business requirements and acceptance criteria. WS-00 foundation implementation is complete. Do not begin reporting or screens in these phases. Primary `becomuna_v1` is through `0009`; apply of `0010`–`0017` remains owner-deferred, and the next unused migration id is `0018`. One serial integration owner writes to `main`; do not start new parallel workstreams or reopen the closed WS-00 foundation.
