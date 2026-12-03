# Becomuna agent notes

The API foundation in `docs/api/foundation/` is the current backend standard. `docs/api/foundation/DEVELOPMENT-STANDARDS.md` is the permanent rule for later API changes. `docs/api/workstreams/WS-00.md` records shared ownership of the foundation contracts.

- Extend `apps/api` through a module that follows `MODULE-TEMPLATE.md`.
- Keep one generated SDK in `packages/sdk`.
- Call database commands through the transaction boundary in `apps/api/src/foundation/database.ts`.
- Activate demand-driven components through the component registry when a real business consumer exists; unactivated components remain unregistered.
- WS-00 owns migration allocation and application to primary `becomuna_v1`. Verify on an approved isolated target first and use the existing migration runner with `BECOMUNA_ALLOW_DATABASE_MIGRATION=1`.
- Disposable tests require `BECOMUNA_DISPOSABLE=1`.

- For WS-03 through WS-08, read `docs/api/workstreams/00-COPILOT-INTEGRATION.md`, `00-EXECUTION-AND-COORDINATION.md` in the same directory, and the relevant version 1.2 `ws-XX/DIRECTIVE.md`. Work through one short-lived domain PR; no direct feature commits to main. The coordinator serializes shared integration, not independent development. WS-00 foundation implementation is complete.
