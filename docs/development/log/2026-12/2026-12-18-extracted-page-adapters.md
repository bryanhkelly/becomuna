# Becomuna pages rendered by extracted Brentwood page exports

Date: 2026-12-18. Product-owner directed: the 26 page files without a Brentwood page now render page exports extracted from their own presentation. Work record: `WS-PRODUCT-COHESION`.

## Meaningful changes

- **Adapters.** 23 page files now render one or more Brentwood page exports through aliased imports and `lib/page-state.ts`. They keep their queries, commands, idempotency, scope keys, navigation and authorization unchanged.
  - Shared SDK-owning components are passed through named slots: `InternalMessagesPanel`, `MeetingLinkPanel`, `InviteePicker`, `ReportingLinks`, `NotificationsPanel`, the conference `OperationForm`s, `LearnerDailyAgenda` and `SiteDeviceAdministration`.
  - The pinned Brentwood is `c794753`. It also routes every catalog page in the Brentwood reference application.
- **Inventory.** [`apps/web/page-compositions.json`](../../../../apps/web/page-compositions.json) has no `needs-brentwood-page` entries left, and `migrationCeiling` falls from 72 to 49. The two credential administration routes stay pending because they render `CredentialAdministrationPage` through the shared `components/credential-administration.tsx` adapter.
- **Fixed confirmations.** Online sales and offering prices now render their confirmation dialogs, so "Reconcile refund" and "Retire" complete.
- **Field errors.** `useAdministrationForm` places server field messages beside their fields through Brentwood `serverErrors`; messages for other fields stay in the failure notice. Award records pass `verifiedMinutes` as the server's string.
- **Draft helpers.** `usePageForm` (`lib/page-form.ts`), `usePageDraft` (`lib/page-draft.ts`) and `useAdministrationForm` (`lib/administration-form.ts`) carry the draft lifecycle that `OperationForm` provided.
- **Kept components.** Some components no longer have callers but are kept by direction: `classroom-evidence-report`, `recent-destinations-panel`, `calendar-feed-panel`, `purchase-receipt`, `seller-payouts-panel`, `credential-definition-controls`, `credential-issuance-panel`, `purchase-panel` and `admission-application-panel`.
- **Drafts follow loaded values.** `useAdministrationForm` restarts an untouched draft when its starting values change. Site settings started its profile draft before the profile loaded, and an unrevised profile kept the same draft key, so the time zone stayed empty and the save was refused. The browser regression caught it.
- **Check placement.** The page composition check moved from `brentwood:check` to `npm run brentwood:pages`. `brentwood:check` runs before `npm ci` in CI, and the composition check parses pages with TypeScript, so CI now runs it after install.

## Verification

All of these passed: typecheck, lint, format, `brentwood:check`, `brentwood:test`, `architecture:check`, `docs:check`, the web and workspace tests, and the web production build. The browser regression passed locally against PostgreSQL 16 (10 personas, 52 destinations, 175 persona-route checks); CI runs it against PostgreSQL 18.

## Remaining work

- Merge the three draft helpers into one.
- Give the credential administration routes a direct page composition.
- The Brentwood contract gaps found while routing are listed in the Brentwood log entry `2026-12-18-reference-page-coverage`. Examples are missing success messages, the organization events location and capacity, and the report center catalog slot.

## References

- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
