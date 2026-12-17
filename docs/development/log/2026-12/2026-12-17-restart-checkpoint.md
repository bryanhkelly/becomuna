# Restart checkpoint and cross-repository integration check — December 17, 2026

Coordination reset, product-owner directed. This records the state the paused implementation agents resume from. The shared record is `baseline` in [STATE.json](../../STATE.json); this entry holds the evidence.

## Meaningful changes

- **`npm run ecosystem:check`** (`scripts/check-ecosystem.mjs`) is a new read-only check across the four repositories. It compares what Becomuna pins and serves with the source repositories:
  - the vendored Brentwood archive against its provenance, approved baseline and Brentwood main;
  - the website renderer bundle bytes against Website Templates main;
  - the database install trust in 0107 against the served renderer release;
  - SHCU's drafts rendered by the served renderer in all 11 packs.
  - With `--database-url` it also reads the migration ledger in one read-only transaction.
  - Documented in [BUILD-RELEASE-DEPLOYMENT](../../../setup/BUILD-RELEASE-DEPLOYMENT.md#cross-repository-integration-check).
- **STATE.json `baseline`** is now the restart checkpoint: exact revisions per repository, migration allocation, pinned artifacts, the check command and open owner decisions. The notes for WS-TEMPLATE-INSTALL, WS-WEBSITE-RENDERER and WS-ECOSYSTEM-STABILIZATION are refreshed. Ownership fields are unchanged; each owner rereads its record before resuming.

## Verification

`npm run ecosystem:check` with sibling checkouts at fetched `origin/main` (Brentwood `c54e19c7`, Website Templates `136004ab`, SHCU `b3028c6`):

| Check                                                    | Result                                                                |
| -------------------------------------------------------- | --------------------------------------------------------------------- |
| Brentwood archive digest, provenance and approved pin    | pass (`6d042af1…`)                                                    |
| Brentwood archive version                                | pass (1.0.0-alpha.1)                                                  |
| Brentwood pinned source on main                          | pass; main is 7 commits ahead of `7e7b82f0`                           |
| Renderer bundle bytes                                    | pass (manifest `6c2c37eb…`)                                           |
| Database install trust names the served renderer release | pass                                                                  |
| Renderer source on Website Templates main                | pass (`136004ab`)                                                     |
| SHCU rehearsal targets the served renderer               | **fail**: rehearsal pins `0936c80`                                    |
| SHCU website and brand drafts                            | pass (valid contracts)                                                |
| SHCU draft renders in all 11 served packs                | **fail**: blocked by pages `search` and `getting-started` (see below) |

The SHCU draft renders in all 11 packs once those two pages are removed:

- `search` uses the `search` component, which has no operational binding; the served renderer fails closed.
- `getting-started` produces the reference demonstration copy for the FAQ and resource-index layouts.

Neither the SHCU static site nor any database changed.

The database ledger check was not run here; no primary connection string is present in this environment. The primary ledger and catalog readback are recorded in [the template install log](2026-12-17-template-install-and-primary-catalog.md).

## Remaining work

Owner decisions:

- apply 0107 to primary;
- `ALTER ROLE becomuna_api_runtime NOINHERIT` on primary;
- restore GitHub Actions billing for Website Templates (PR #7);
- direction for Brentwood page compositions and tailwind-merge, so the Whole library, Patterns, Domain and Analytics budgets pass without raising them;
- what SHCU's `search` and `getting-started` pages should become.

Coordinator:

- merge Brentwood PR #67 when its CI passes;
- promote Brentwood only when its budgets and visual gate pass;
- run `npm run ecosystem:check` again before each repin and before the agents restart.

## References

- [STATE.json](../../STATE.json)
- [Development coordination](../../README.md)
