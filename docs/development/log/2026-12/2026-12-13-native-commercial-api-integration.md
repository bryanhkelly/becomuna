# Native commercial API integration preparation

## Meaningful changes

Issue #134 / AR-13. Connected the native price publication, retirement, inventory, revenue-share proposal, decision and inventory commands to the existing Commerce candidate repository, service and route registration. Uses the existing authenticated organization transaction, typed SQL bindings, decimal-string money, page cursors, explicit workspace validation and deterministic request identity. Six new operations bring this Commerce registration to sixteen. Existing Programs publication service and repository support the ordered curriculum-version array without advertising it in the active HTTP schema before migration activation. Unified the two SQL publication signatures around one implementation; omission or retrofitting of curriculum pins on an existing publication is a conflict. Corrected the three marketplace collection lookahead bounds from 100 to 101.

## Verification

Prepared the exact sixteen Commerce repository SQL statements and both Programs publication queries against the disposable PostgreSQL candidate catalog. All prepared successfully. Executed the full restricted-role combined scenario with the consolidated publication implementation, including exact legacy retry, omission conflict, and prevention of retrofitting pins. Independent rollback readback zero orders, prices, offering-course associations and compensation agreements; new pricing signature absent. Extended route unit tests for organization mismatch and idempotency-header mismatch; TypeScript, formatting, lint and HTTP execution of this increment remain to be verified by CI. The existing database regression is not a substitute for operational application acceptance.

## Remaining work

WS-00 migration allocation remains outstanding; no new production registration, permissions, generated SDK or schema changes were activated. Coordinate the model, numbered forward migration, API registry and existing Programs HTTP schema, then regenerate the canonical SDK and run native workflows through the composed application. The sixteen Commerce operations and additive Programs SQL signature remain unactivated. No primary writes.

## References

- [Issue #134](https://github.com/bryanhkelly/becomuna/issues/134)
- [Prior main](https://github.com/bryanhkelly/becomuna/commit/b8bb521520ee59af74ed8528fa39a2431e0af248)
- [Prior CI](https://github.com/bryanhkelly/becomuna/actions/runs/49224739359)
