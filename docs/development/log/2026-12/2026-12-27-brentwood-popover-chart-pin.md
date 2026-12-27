# Pin Brentwood 75f1c3df: popover placement and chart labels

Date: 2026-12-27. Product-owner directed.

## Meaningful changes

- The web app pins a local pack of Brentwood main `75f1c3df69e4d4d6167e8b39133538aa59a4d9dd`, two commits after the previous pin `08d334e7`. SHA-256 `ebb69dac32f1ceaeb0b32598129cf907fa0bb8d0176b0f7bbb6aa40cc38c6ae5`. `ciRunId` is null: the session that packed it could not download CI artifacts.
- Popovers, help panels and menus stay hidden until they are placed. They could flash in the corner of the page first.
- Chart axis labels are measured at the size they are drawn, so they no longer wrap or drop out differently between page loads.
- The dependency evidence, source lock and STATE.json name the current pin. They still named `8a90d9de`.

## Verification

- Passed locally on Node 24: `lint`, `format`, `typecheck`, `architecture:check`, `brentwood:check`, `brentwood:test`, `brentwood:pages`, `brentwood:audit`, `migrations:check`, `docs:check`, `docs:test`, the web production build and all 406 web tests.
- `verify` and `browser-regression` run on the `verify/brentwood-75f1c3df` branch and must pass before this reaches main.

## Remaining work

- Four Brentwood chart views changed visibly and need the owner's visual approval in Brentwood.

## References

- [Brentwood dependency evidence](../../../setup/brentwood-dependency.md)
