# Pin Brentwood 6b5a95b1: popover placement and chart labels

Date: 2026-12-27. Product-owner directed.

## Meaningful changes

- The web app pins a local pack of Brentwood main `6b5a95b1a4280e798a9c397f08ce6056122b600d`, replacing `53eca048`. SHA-256 `36c72e7428aa3f431ee5fc4738c875d528e99cf07da1ddfec4ca1dbbb316609e`. `ciRunId` is null: the session that packed it could not download CI artifacts.
- It keeps the site address settings of `53eca048` and adds two fixes that revision lacked.
- Popovers, help panels and menus stay hidden until they are placed. They could flash in the corner of the page first.
- Chart axis labels are measured at the size they are drawn, so they no longer wrap or drop out differently between page loads.
- The dependency evidence, source lock and STATE.json name the current pin.

## Verification

- Passed locally on Node 24: `lint`, `format`, `typecheck`, `architecture:check`, `brentwood:check`, `brentwood:test`, `brentwood:pages`, `brentwood:audit`, `migrations:check`, `docs:check`, `docs:test`, the web production build and the web tests.
- `verify` and `browser-regression` must pass on this revision before it reaches main.

## Remaining work

- The Brentwood size budgets for the whole library, domain and analytics remain open.

## References

- [Brentwood dependency evidence](../../../setup/brentwood-dependency.md)
