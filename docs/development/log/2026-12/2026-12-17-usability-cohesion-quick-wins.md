# Usability cohesion quick wins

Owner-directed slice: make existing capabilities easier to find, use and connect rather than adding new ones. No migration; it consumes the owner-applied `0106-notification-feed`.

## Meaningful changes

- **Notifications finished end to end.** `listMyNotifications` now reads `my_notification_feed` (newest first) and accepts `state=unread`; new `getMyNotificationSummary` (`GET /api/v1/me/notifications/summary`) returns `my_unread_notification_count()`. Both are on PLAT-01; OpenAPI and the SDK were regenerated. The shell notification link shows the authoritative unread count, the notifications page filters unread on the server, and the within-page sort is gone. Marking read refreshes the summary and mounted first pages.
- **No manual ID entry where a directory exists.** New `components/record-selectors.tsx` field factories render Brentwood `Combobox` controls: people searched by name on the server, and organization, program operation, site, deployment and class choices from scoped reads. Applied to People and access (invite staff, assign role, revoke, operation profiles, staff placement, account access), Admissions and capacity, Create class, Restricted services, Registrar, Class staffing and Family results. The API still receives ids. `OperationField` gained `resetOn` and sibling `values` so a scope follows its kind.
- **Context-aware forms.** Class detail has Enroll learner (`/enrollments?classId=`); the enrollment page also accepts `personId` and `deploymentId`. Create class keeps the deployment it was opened from and offers Open the new class and Enroll learners after success. The people directory has an Assign role action that preselects the person; the organization page has Invite staff.
- **Actionable Home.** Every workspace projection kind (teaching and learning classes, conferences, dependents, admissions, academic records, facilitation) links to its record with a direct action; a role-aware Next steps panel includes unread notifications. Mapping lives in `lib/workspace-actions.ts`.
- **Plain language.** Removed APP/A02 codes and ownership notes from Programs, family and deployment pages; Native Class became Class, Place Class became Create class, Authorized work became Your work, Scope ID became Assigned organization, site or class. `OperationForm` says Changes saved / Changes were not saved; receipts label ids as references.
- **Navigation.** Exactly one destination is current (most specific path, then the registered detail-path hint), fixing class detail pages and double highlighting under organizations. Find a page (Ctrl/⌘ K) searches the role-filtered navigation registry through Brentwood `WorkspaceSearchDialog`. The People breadcrumb names the organization.

No Brentwood change: `Combobox`, `WorkspaceSearchDialog` and `ProductNotificationLink.unread` are existing public exports of the pinned artifact.

## Verification

On the working tree of this slice (Node 22 locally; CI pins Node 24):

- `npm run lint`, `format`, `typecheck`, `architecture:check` (full history), `brentwood:check`, `brentwood:test`, `brentwood:audit`, `foundation:check`, `contracts:check`, `sdk:check`, `docs:check`, `docs:test`, `status:repo`: passed.
- `npm test`: 578 tests passed, including new navigation, Home action and dependent-field tests.
- Production web build and `release:bundle`: passed.
- `reference-workflows.test.ts` on a disposable PostgreSQL 16 cluster: 17 passed. API-E2E-06 now compares the summary with the persisted unread count, reads the unread feed before and after marking read, and confirms two other actors' unread feeds exclude the notification.
- `npm run test:browser` against migrations through 0106 and the synthetic ecosystem: 10 personas, 50 destinations, 160 persona-route checks passed. The staff invitation step now chooses the program operation by name in the scope selector and asserts the request carries its id.

## Remaining work

- Only the staff invitation selector is exercised in the browser suite. Assign role, enrollment, student services, registrar, class staffing and family selectors are typechecked and share the same factory but have no dedicated browser mutation evidence.
- Networks, admission offers, repeat authorizations, staff placements, reservations and enrollment references remain text fields: no directory read exists for them yet.
- `useScopeRecords` reads at most three pages per kind and one deployment detail per deployment; very large organizations will need server-side search for classes.
- CI (PostgreSQL 18, Node 24) has not run on this revision. Independent acceptance is outstanding.
- Further candidates from the same review: cross-entity global search, record links in place of remaining raw ids in tables, and consistent breadcrumbs on every detail page.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Notification feed allocation](../../../../packages/database/schema/closure/notification-feed-migration-allocation.md)
- [WS-07 consumer contract](../../../api/workstreams/ws-07/consumer-contract.md)
