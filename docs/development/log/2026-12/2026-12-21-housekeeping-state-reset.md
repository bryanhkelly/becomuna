# Housekeeping: STATE baseline reset, dependency bumps and 0163 allocation

Date: 2026-12-21. Product owner directed: "do the housekeeping pass and clean up STATE.json", on main.

## Meaningful changes

- `STATE.json` `baseline` rewritten to current facts only: main `1f29846a` (verify and browser-regression passed, run 50793099016), primary ledger 161 rows through `0161-program-record-measures`, manifest through `0162-program-configuration-cleanup` (not applied to primary), next manifest id `0163`, the actual Brentwood pin (`1.0.0-alpha.1` from Brentwood `d0deafa6`), and the open owner decisions. The per-migration application narrative (about 8 KB, contradictory in places: "111 entries", "0107 through 0155 registered") was removed; it already lives in [the primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md) and the dated primary logs. A `deployedApi` field records that the deployed API revision is not tracked yet.
- The coordinator's migration control no longer repeats the per-migration list.
- `WS-COMMUNICATIONS` said digests were "0134 … not applied to primary"; they landed as `0138-notification-digests` (0134 is curriculum supplier payouts), applied on 2026-12-18. Corrected.
- Long history in `WS-LAUNCH-STUDIO`, `WS-PRODUCT-COHESION`, `WS-COMMUNICATIONS`, `WS-SESSION-SECURITY` and `WS-ECOSYSTEM-STABILIZATION` notes reduced to current state and remaining work; the history is in Git and the logs those records cite. `WS-ECOSYSTEM-STABILIZATION` no longer says primary is consistent "through 0130".
- Dependabot bumps applied directly: fastify 5.12.10 (#258), @fastify/swagger 9.10.0 (#260), playwright 1.66.0 (#261), @types/react 19.3.4, vite 8.4.4 and typescript-eslint 8.76.0 (#257). `@types/jsdom` 30 (#259) is a major version and stays with deferred WS-TOOLCHAIN.
- `0163-website-renderer-1-17` allocated for renderer 1.17.0 adoption (WS-WEBSITE-RENDERER).

## Verification

- `npm run sdk:prepare` (OpenAPI unchanged under @fastify/swagger 9.10.0, generated SDK current) and `npm run docs:check` (0 errors) pass locally; canonical CI on the pushed revision is the merge gate.
- Remote branches: the ten non-Dependabot branches (`claude/*` and `verify/*`) have no commits outside main; their deletion is left to the owner.
- No work specification was removed: none of the registered work records has recorded independent acceptance, which removal requires.

## Remaining work

- Delete the ten merged remote branches (owner).
- Renderer 1.17.0 adoption under 0163.

## References

- [STATE.json](../../STATE.json)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Development coordination](../../README.md)
