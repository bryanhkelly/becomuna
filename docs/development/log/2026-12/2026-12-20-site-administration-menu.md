# December 20, 2026 — Site administration menu

The product owner directed, with a screenshot of the Brentwood reference site leader: "use this for site admin / add another menu item for curriculum / add another menu item "unassigned links"". Web only. It follows [every screen in the left navigation](2026-12-20-all-screens-navigation.md).

## Meaningful changes

- **Who sees it:** whoever manages the selected organization (`manage_organization`), such as an organization administrator or a site leader.
- **The menu** follows Brentwood `apps/reference/primary-navigation.ts` for `siteHome`, using the same icons:
  - Home (`/`);
  - People (`/people`);
  - Programs (`/programs`);
  - Operations (`/site/settings`);
  - Calendar;
  - Messages (`/messages`), in place of the reference's Communications, at the product owner's direction ("communications should be messages"); campaigns are under Unassigned links;
  - Curriculum (`/curriculum`), added by the product owner.
- **Unassigned links:** every other destination the person can see, in one Brentwood group that starts folded. It opens when chosen and stays open while it holds the current page.
- Everyone else's navigation is unchanged.

## Verification

- `apps/web` typecheck, ESLint, Prettier and unit tests (323) passed. A test checks the menu's order and labels and that search still finds unassigned destinations.
- The development build was checked in Chromium as an organization administrator, with a stubbed API:
  - the seven items are shown and Unassigned links is folded;
  - opened, it lists the 75 destinations, including the seven above;
  - My activity opens from it, stays highlighted and keeps the group open;
  - Operations opens Site settings.

## Remaining work

- The browser regression and canonical CI have not run on this change.
- The reference's People is the organization directory; Becomuna's People is the person's unified People page, which includes their organizations' people.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Navigation model](../../../../apps/web/src/navigation-model.ts)
