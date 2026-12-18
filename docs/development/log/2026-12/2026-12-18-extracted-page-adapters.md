# Becomuna pages rendered by extracted Brentwood page exports

Date: 2026-12-18. Product-owner directed: the 26 page files that had no Brentwood page now render page exports extracted from their own presentation (Brentwood `9308bca`). Branch `claude/sharp-mendel-z3v1ke`.

- **Adapters:** 22 page files keep their queries, commands, idempotency, scope keys, navigation and authorization, and render one or more Brentwood page exports through aliased imports and `lib/page-state.ts`. Shared SDK-owning components (`InternalMessagesPanel`, `MeetingLinkPanel`, `InviteePicker`, `ReportingLinks`, `NotificationsPanel`, conference `OperationForm`s, `LearnerDailyAgenda`, `SiteDeviceAdministration`) are passed through named slots.
- **Inventory:** `apps/web/page-compositions.json` has no `needs-brentwood-page` entries left, and the migration ceiling falls from 72 to 50. Three files are still pending:
  - `award-records-page.tsx` is waiting on a `verifiedMinutes` contract fix in the next pin.
  - The two credential administration routes render `CredentialAdministrationPage` through the shared `components/credential-administration.tsx` adapter.
- **Fix:** online sales and offering prices now render their confirmation dialogs, so "Reconcile refund" and "Retire" complete again.
- **New helpers:** `usePageForm` (`lib/page-form.ts`), `usePageDraft` (`lib/page-draft.ts`) and `useAdministrationForm` (`lib/administration-form.ts`) carry the draft lifecycle `OperationForm` provided. They overlap and are candidates to merge.
- **Not deleted:** components that no longer have callers are kept by direction. These are `classroom-evidence-report`, `recent-destinations-panel`, `calendar-feed-panel`, `purchase-receipt`, `seller-payouts-panel`, `credential-definition-controls`, `credential-issuance-panel`, `purchase-panel` and `admission-application-panel`.

Evidence: typecheck, lint, format, `brentwood:check`, `brentwood:test`, `architecture:check`, `docs:check`, the web and workspace tests, and the build pass. The browser regression runs in the `verify` workflow.
