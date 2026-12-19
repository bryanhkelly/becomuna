# Settings holds personal history, purchases and invitations

## Meaningful changes

Product owner directed, December 18. Personal pages move into Settings, as in the Brentwood reference account settings.

- **My activity** is the Settings section `/me/settings/activity` under Privacy & data. **Purchases & receipts** is `/me/settings/purchases` under Billing. `/me/activity` and `/me/purchases` redirect there. Receipts stay at `/me/purchases/{invoiceId}` and return to the new section.
- Brentwood adds `MyPurchasesContent`, `PersonalActivityContent` and `CalendarSubscriptionPanel`, so purchases, the activity history and the calendar subscription address can sit inside `AccountSettingsPage` without their own page header. The promoted build is Brentwood `b3ef3f8` (branch `claude/cool-pasteur-ojz4se`): Brentwood main `bf7a69d`, which main pins, merged with these exports and the accessibility attributes. Its provenance records this; `ciRunId` is null.
- The account menu is My profile, Settings and Sign out. My profile opens Settings > My profile. **Role invitations** are listed in Settings > My organizations, which links to `/me/role-invitation` to accept them.
- **Calendar & scheduling** is a Settings section with the existing private subscription address controls (`/api/v1/me/calendar/feed`).
- Notifications no longer shows the raw "Saved choices" table; it repeated the channel choices the preference grid already reads and changes.
- Settings search also matches keywords for the settings inside each section, such as quiet hours, digest, password or invoices.
- Activity policy: `/me/settings/activity` keeps the `me.activity` page identity and `/me/settings/purchases` stays restricted, ahead of the generic `/me/settings/:section`. The redirecting `/me/activity` is restricted. `personal-activity-page.tsx` became the feature component `components/personal-activity.tsx`, which renders `PersonalActivityContent`; its page-composition entry is removed.

No migration and no API change.

## Verification

`npm test -w @becomuna/web` passed (264). Web typecheck, lint, Prettier, `npm run brentwood:check`, `npm run brentwood:pages`, `npm run brentwood:audit` and `npm run docs:check` passed. In Brentwood, typecheck, unit tests, docs and page-contract checks, the package smoke test and the My purchases and account settings stories passed. The browser regression now reaches role invitations and the professional profile through Settings; it runs in CI.

## Remaining work

Both canonical CI jobs must pass on this revision. Role invitations still raise no notification.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Development coordination](../../README.md)
