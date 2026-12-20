# December 20, 2026 — Every screen in the left navigation

The product owner directed: "for now put all screen on the left nav if they havent been properly assigned (thinking about personal settings, activity, etc). i need to see all of the available screens an options". Branch `work/all-screens-nav` from main `9f0fd324`. Web only: no API, database or permission change.

## Meaningful changes

- **Personal settings** group: the settings overview, every settings section (including My activity and Purchases & receipts), the professional profile and role invitations.
- **Not yet placed** group (temporary): organization administration screens, learner and family records, the support caseload, safeguarding, help, privacy and terms. Each appears for the people whose roles open it.
- **Needs another role** group (temporary): an organization administrator acting for themselves also sees the screens their own roles do not open. The pages and the API still decide access.
- Platform accounts, professional services, purchasing, billing and online sales now show the shared "Workspace unavailable" page, with a page heading, to someone without the permission.
- Notifications stay on the bell, as decided on 2026-12-18.

## Verification

- `apps/web` typecheck, ESLint, Prettier and unit tests passed. A new test checks that an organization administrator sees every destination exactly once and that a learner sees only their own.
- The development build was opened in Chromium as an organization administrator with a stubbed API. All 75 links opened the intended address, each with a page heading and itself highlighted. This does not prove real data or commands.

## Remaining work

- The browser regression and canonical CI have not run on this change.
- Give each temporary item a settled place, then remove both temporary groups.
- Launch Studio and Website and brand need a chosen site, so they are still reached from Site settings.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Navigation model](../../../../apps/web/src/navigation-model.ts)
