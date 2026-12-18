# Canonical Brentwood page compositions

Date: 2026-12-18. Product-owner directed: pages are designed and composed in Brentwood, exported as presentation components, and made operational in Becomuna. Work record: `WS-PRODUCT-COHESION`.

## Meaningful changes

- **Account shell.** The account slot was a column of ghost buttons and the context switchers were stacked in a grid, so the header was several rows tall and the account menu was always open. The shell now uses Brentwood `ProductAccountMenu` and an `Inline` row of context switchers. The `context-controls` and `account-summary` layout rules are removed.
- **Personal settings.** `/me/settings` renders Brentwood `AccountSettingsPage` instead of reassembling its header, navigation and directory. The statement that personal preferences do not change institutional policy is in the overview subtitle, because the page export has no notice slot.
- **Page composition rule.** [AGENTS.md](../../../../AGENTS.md) and [web composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md#canonical-page-compositions) require each authenticated route page to render one Brentwood page export, with missing or narrow exports extended in Brentwood first.
- **Inventory and enforcement.** [`apps/web/page-compositions.json`](../../../../apps/web/page-compositions.json) maps all 83 page files. `scripts/page-compositions.mjs`, run by `brentwood:check`, reads page exports from the pinned archive catalog, requires canonical pages to import and render their export, refuses unlisted pages, and holds `migrationCeiling` to the exact non-canonical count.
- **Browser regression.** The account menu is opened before choosing My profile, Settings, Accept role invitation or Sign out.

## Verification

At the start, 5 of 83 page files rendered a Brentwood page export, although the pinned archive (`7e7b82f0`) exports 70 pages. The inventory records 5 canonical, 47 pending (an export exists), 26 needing a Brentwood page and 5 exempt public surfaces; `migrationCeiling` is 73.

`npm run brentwood:check`, `npm run brentwood:test` (8 tests, including the new module), `npm test -w @becomuna/web` (264 tests), lint, typecheck, format, `architecture:check` and the web production build passed. The shell and settings page were rendered in a local harness with the pinned package and compared with the reported screenshot; the authenticated route itself and the browser regression were not run.

## Remaining work

- Pending pages often need their Brentwood contract extended first. Classroom Connect is an example: Brentwood `ClassroomConnectPage` takes one pairing panel and one response, while the route also has device type, learning location, multiple activities with poll results, shared playback and the session conversation.
- Promoting a newer Brentwood archive waits for green Brentwood main CI, budgets and visual approval.
- Visual parity between Brentwood stories and Becomuna routes with equivalent data is not yet automated.

## References

- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
