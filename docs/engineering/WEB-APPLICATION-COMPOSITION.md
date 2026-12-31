# Web application composition

## Ownership

Route pages resolve the authenticated workspace, route parameters and navigation, and render a [canonical Brentwood page export](#canonical-page-compositions). Extract cohesive feature panels, forms, read projections and controls into components. A component may own a canonical SDK interaction; pure presentation components receive explicit state and callbacks. Avoid page-to-page component imports and duplicate visual primitives. All authenticated UI uses the approved Brentwood public exports and layout-only application styles.

## Canonical page compositions

Brentwood exports complete, visually reviewed product pages, such as `AccountSettingsPage`, `ClassroomConnectPage` and `StaffClassWorkspacePage`. Pattern-layer page exports and their types are imported from `@becomuna/brentwood/pages`. Domain and analytics page exports remain available from the package root. Its Storybook supplies fictional data and callbacks; Becomuna supplies real data, permissions and command callbacks. Both render the same component, so the reference experience and the operational product cannot drift.

| Layer                   | Owner     | Examples                                          |
| ----------------------- | --------- | ------------------------------------------------- |
| Components              | Brentwood | Button, Field, Avatar, Panel                      |
| Patterns                | Brentwood | Directory, record, dashboard, settings directory  |
| Product pages           | Brentwood | My Learning, Classroom Connect, Registrar         |
| Application integration | Becomuna  | Routes, SDK, state, authorization and persistence |

- A route page renders one Brentwood page export. Route adapters resolve the session and route parameters, run queries and commands, and pass projections, capability flags, interaction states and callbacks. They do not add their own headers, frames, layouts or sections around or beside the export.
- Feature components (for example a notification preference form) render inside the slots the page export documents. If a needed region, state or action is missing, extend the Brentwood page contract and its stories first; do not compose around it.
- A new authenticated route starts in Brentwood: design the page, export it with a typed presentation contract, review it, promote the archive, then add the Becomuna route. Agents creating or substantially changing an authenticated page work across both repositories.
- [`apps/web/page-compositions.json`](../../apps/web/page-compositions.json) maps every file in `apps/web/src/pages` to its Brentwood export: `canonical` (imports and renders it), `pending` (an export exists but is not yet adopted, or needs its contract extended), `needs-brentwood-page` (no export yet) or `exempt` (an unauthenticated or partner-branded surface, with a reason). `npm run brentwood:pages` (run after install, because it parses pages with TypeScript) verifies canonical entries against the installed, pin-verified archive, refuses unlisted pages, and holds `migrationCeiling` to the exact number of non-canonical pages, so it can only go down. Raising it needs the product owner's approval.
- Visual parity is checked by rendering the Brentwood story and the Becomuna route with equivalent data and states.

## Reads

Use `useSdkQuery` from `apps/web/src/lib/query.ts`. Query keys include the effective actor/represented subject and workspace scope, plus resource identity and relevant filters. Pass the supplied AbortSignal to SDK reads and collection iteration. Distinguish unavailable, failed, loading, empty, incomplete and successful projections. A request completion from a prior scope must not be published into the current workspace.

## Writes

Use `useSdkMutation` or the shared `OperationForm` for a single logical command. The shared lifecycle owns the in-flight lock, command error, accepted receipt, retry key and readback callback. Keep the same key on an ambiguous retry of an unchanged command; reset it when the user changes the draft or pass an explicit intent representing the exact payload. New resource IDs and multi-command lifecycle receipts are not interchangeable with idempotency keys. For a multi-command workflow preserve each stable identifier, accepted receipt and dependent operation; do not mechanically replace its retry logic. Do not report a successful write as rejected merely because readback failed. Scope changes hide old results and prevent stale callbacks, not necessarily server execution already in flight. Use the application `MutationNotice` adapter (composing Brentwood `Notice`) for command and readback errors. It is not a separate Brentwood component.

## Dates

[Time zones](../product/SCHEDULING-AND-CALENDAR.md#time-zones) says whose clock decides what. On a screen:

- Show dates with `formatDate`, `formatDateTime` and `viewerTimeZone` from `lib/format.ts`. Date-only values are civil dates and never shift. An invalid zone shows an explicit ISO time, not an invented zone.
- Work out days, ranges and typed times with `lib/calendar-time.ts`: `today`, `dayOf`, `addDays`, `startOfDay`, `dayRange`, `momentAt` and `momentOfInput`. Each takes a zone and uses the reader's when none is given. Pass `workspaceTimeZone(workspace)` for the institution's day and the record's own `timezone` for an event.
- Show an event that may be elsewhere with `scheduledTimes` or `timeThere` from `lib/calendar-span.ts`. They add the time there only when its clock differs from the reader's.
- A form that takes a time in a zone other than the reader's says so in the field's description.

Do not use `getDate`, `setHours`, `getDay` or `toISOString().slice(0, 10)` to find a day, nor add 24 hours to reach the next one: a day has 23 or 25 hours when clocks change.

## Verification

Component tests run with React Testing Library and jsdom under the existing web test command. Use controlled fake command callbacks only in isolated component tests; actual authorization and persisted effects remain covered by canonical API and browser workflows. Exercise permission-dependent controls, busy/disabled behavior, errors, empty states, retries, scope changes and readback. Run the full canonical lint, format, typecheck, build, Brentwood, unit, database/API and browser gates before integration into main.

The consolidation refactor prioritizes learner Class, staff Class and facilitator workflows. Remaining large pages and specialized multi-step mutations require incremental extraction and complete regression evidence, not mechanical rewrites.

## Shared infrastructure contracts

Use `useScopedSdk` for authenticated feature access. The API context provider owns one SDK client per context; the session supplies the effective scope and headers. Do not construct another client in ordinary feature code. Authentication and public routes may still use unscoped access explicitly.

Queries with the same complete scope/resource/filter key share one active resource and one initial request. Refreshing or invalidating that exact key updates mounted consumers. A failed explicit refresh rejects its completion promise, while the query also exposes its error; fire-and-forget retry buttons may ignore it. Mutation readback callbacks must return the refresh promise, not discard it with `void`. Cache epoch changes abort reads and suppress stale publication. A typed resource exposes its own scoped `invalidate(scope, args)` method. Read-only consumers with explicit retained-state presentation may opt into `retainOnTransientError`: only a successful read in the same resource/epoch can survive a recognized temporary server response. Unknown, authorization and not-found errors discard data; optimistic `setData` is not a confirmed read. `queryView` supplies refreshing/stale feedback and the last successful update.

Operation forms infer field names and accepted result types. Use `draftKey` for an external command identity change, and `renderResult` for domain-specific receipts (including codes or links that the operator must retain). Do not dump arbitrary response JSON into the UI.

Credential administration composes shared definition, lifecycle and issuance controls for Class and deployment scopes. The model separates pure projections from SDK transport, and deployment evidence remains a scope-specific input. Prefer the form's `refresh` callbacks for readback and `onSuccess` only for accepted-result side effects. Use field validators for user-correctable input and map API field errors to Brentwood fields; server validation and authorization remain authoritative.

## Frontend architectural guardrails

The architecture check scans web source imports and command boundaries. The fixed pre-alignment commit is the initial debt ceiling: new violations fail CI, including new dependency cycles and additional direct SDK construction. The baseline is immutable; do not advance it to hide debt. A full Git checkout is required to compare the initial snapshot. Review page and component complexity reports rather than splitting files solely to meet a line count. Existing Brentwood checks remain mandatory.

## Resource and workflow reuse

Own SDK resource definitions in shared resource hooks. A typed definition serializes the scope and argument tuple rather than concatenating ambiguous filters. Keep page size and bounded completeness in the key when they change the projection. Register shared query resources only after a consumer subscribes. The calendar agenda shares presentation, not authorization or the underlying personal/institutional query. Use the operation draft, field control and receipt modules through OperationForm. Study-session retries retain event identity, timestamp and accepted intermediate steps; use the shared mutation lifecycle for final receipt/readback. Credential artifacts verify the server checksum and current query scope before browser download.

## Choosing records, context and next steps

People never type identifiers. Use the field factories in `components/record-selectors.tsx` (`personField`, `scopeField`, `recordField`, `loadedRecordField`) inside `OperationForm`; they render Brentwood `Combobox` controls over authorized, scoped reads and submit the same canonical id the API expects. People are searched by name on the server through the organization directory; organizations, program operations, sites, deployments and classes come from `useScopeRecords`. A field whose choices depend on a sibling (a scope after its kind) sets `resetOn` and reads `values` in `renderControl`. Only references with no published directory (a network, an admission offer, a staff placement) remain text, labeled as references with a description of where to find them.

Forms inherit the record being viewed. A page that starts an action on a class, deployment or person links with that record in the URL (`/enrollments?classId=`, `/classes?deployment=`) or passes it as the field's `initialValue`, so the form opens with it selected. After a change succeeds, `OperationForm` says "Changes saved." unless a more specific `successLabel` applies, and `nextActions` offers the usual following destinations. User-facing text names the product's concepts (Class, Programs, Your work), never internal phase, workstream or package codes.

Navigation follows Brentwood's [navigation model standard](https://github.com/bryanhkelly/brentwood/blob/main/docs/engineering/NAVIGATION-MODEL.md). `navigation-model.ts` is the model as data: destinations with their visibility rules, the routes each owns outside its own address, one approved menu for each role (`roleMenus`), and shell routes reached from the bell, redirects or other pages. A person with several roles gets one menu in one order, without repeats. Roles come from the workspace's role names first, because a capability alone can mislead: teachers may read learners without being learners. `workspace-navigation.tsx` projects the model for a session and marks exactly one destination current: the most specific address match, falling back to the destination that owns the route.

A destination outside the person's menu is either in the folded "More" group, which holds pages waiting for their place in the [placement map](../development/intake/product-cohesion/PLACEMENT-MAP.md), or marked `elsewhere`, meaning another page, Home or the account menu already opens it. Mark a destination `elsewhere` only when that entry works. Page search covers all three. `tests/navigation-model.test.ts` fails when a role's menu differs from the approved list, when a registered route has no owner or when a shell route is also a destination, so a new route is placed when it is added.

`/` is Home for everyone. `workspaceRoles` lists the person's roles, most administrative first, and the first one chooses the Brentwood dashboard that renders. Every Home shows what needs the person, then today, then their work. `lib/home-tasks.ts` turns authorized reads into tasks: a failed read is reported rather than shown as nothing to do, and a count from a bounded list says "At least".

My Family is addressed by child. `/family` lists the children, `/family?learnerId=…` is one child's page, and `section` opens one part of it; `lib/family.ts` holds the sections, the choice of child and what a guardian relationship covers, and `lib/family-queries.ts` holds the shared reads. An address with a section but no child opens the only child, or asks which one. A child is never named in an address. What a relationship covers only decides what the page offers: the API decides every read and request. Report cards, transcripts and credentials are read through the child's own context, so the page offers them only while the account acts for that child.

Every link that opens a record builds its address with `lib/record-routes.ts` (`recordPath`, `recordLink`, `scopedRecordPath`), so a record has one URL wherever it is named. A class's record address is `/classes/:classId`, which shows the view the workspace may use; the learner, teaching and family-grades views are requested explicitly with `view`. Kinds with no record page (operation, network, program) are listed once in `unroutedRecordKinds` and stay text. `tests/workspace-routes.test.tsx` checks that every record address opens a registered page rather than a redirect or the fallback. Do not hand-build record paths in pages.

## Selection and projection boundaries

Preserve explicit workspace selection separately from the server's resolved operation and site display metadata. Session and SDK request infrastructure own that distinction; feature components must not silently turn a displayed site into a request header. See the [API development standards](../api/foundation/DEVELOPMENT-STANDARDS.md) and [consolidation checkpoint](CONSOLIDATION-CHECKPOINT.md).

For bounded collections, use `CollectionState` where its completeness contract applies. It adapts data to canonical Brentwood feedback and must not claim an incomplete result is empty. See the [Brentwood integration audit](BRENTWOOD-INTEGRATION-AUDIT.md) for presentation-pattern evidence.

## Platform-neutral client lifecycle

The SDK owns pure session-scope identity, query-state isolation and refresh
completion primitives. Web adapters retain their existing import paths and own
React subscriptions, browser storage and presentation. Other clients may reuse
the pure SDK primitives without importing web components. Lazy page loaders
live in the web route-page catalog. Authenticated route definitions are owned by
`workspace-routes.tsx`, including existing workspace presentation guards and
legacy redirects. `workspace-navigation.tsx` composes Brentwood navigation
from the current session and pathname. Public and authentication routes remain
in the root application shell. Source inventory reads both route sources.

The SDK command-attempt primitives retain a stable retry key for an unchanged
intent and rotate it on acceptance or explicit reset. Clients supply key
generation and own scope cancellation, in-flight state and feedback. Shared
workspace-experience predicates are presentation eligibility only, never
substitutes for server authorization.

## Learning links

Discovery and registration may carry an organizationId and an optional operationId in the query string. Use learningDestination for these links. LearningWorkspace resolves hints against the signed-in account and asks before switching. The URL never assigns membership, a represented person or a grant. Participants without institutional workspace choices continue through the ordinary API authorization checks. Public publishers must use the canonical deployment or class ID for their destination.

Resolve /go/:code through resolveGoLinkDestination without workspace credentials. Class links open the canonical registration page after explicit navigation. Website destinations retain the existing allowlist. A class ID alone cannot establish a staff workspace or authorize enrollment. The public site document stays sandboxed.

## Universal activity coverage

Every canonical route must declare an explicit activity policy in the route contract, including redirects, public pages, restricted experiences and system pages. The workspace route path type and route inventory test reject new unclassified routes. An identifier is a stable capability name, never a concrete URL or route parameter. All meaningful actions must eventually be governed through the shared semantic action contract and every API operation must have an outcome classification. Restricted business and learning evidence remains in its authorized domain; classification does not authorize collection. No tracking bypass, unrestricted per-element text capture, or default collection of sensitive records. Production acceptance requires a persisted round trip and coverage across every applicable policy, not only source metadata. The current collection candidate is still personal-only pending canonical persistence, generated SDK, consent, scope and independent release acceptance.

## Session and activity instrumentation (foundation candidate)

Personal product activity is collected only in the person's own self context, from governed `me.*` page and action identifiers, kept for 90 days and erasable by the person (migrations `0104` and `0111`). Public website metadata is deferred until a consent and scope contract is accepted. A semantic action ID is a stable, non-sensitive, dotted capability name (for example `enrollment.approve`), independent of label, locale, design and destination URL. The shared DOM attribute is `data-activity-action`; public page identity uses `data-activity-page`, with `data-activity-target` for a declarative destination ID where appropriate. These identifiers are untrusted observations, not authorization, business success or educational evidence. Do not include user-entered text, credentials, tokens, URL query strings or personal data. Design packages emit metadata only; Becomuna owns event capture, privacy, authorization and persistence. Existing learning evidence and transactional audit records remain authoritative. The eventual coverage gate must classify every meaningful action and route, with explicit exclusions, and reconcile database-to-screen readback.

## Everyday continuity

These conveniences change presentation only. They never create, widen or substitute for authorization.

- **Sharing.** Copy and share existing links with `ShareLinkActions` (Brentwood `CopyLinkButton` plus the system share sheet where the browser offers one). Copy a non-link value, such as a private invitation code, with `CopyTextButton`. Build absolute links with `applicationUrl`. Offer only destinations that already work: active or scheduled registration links, published public events and the invitation the administrator just created. A shared link still passes through its window, `/go/:code` resolution and the destination's own checks. An invitation code still requires the invited email address.
- **Unsaved changes.** `OperationForm` registers its dirty state, meaning the draft differs from its initial values and has not been accepted. A dirty form shows Brentwood `UnsavedChangesNotice`, which also asks before reload or close. `UnsavedChangesGuard`, mounted once in the authenticated shell, asks with `UnsavedChangesDialog` before a plain in-application link replaces the page. Draft values are not copied, stored or transmitted, except by the forms under Recovered drafts, so discarding loses them on purpose. The guard does not intercept the browser Back button or programmatic navigation, because the application uses `BrowserRouter` rather than a data router.
- **Recovered drafts.** A few long forms come back after a closed tab or a lost connection. `OperationForm` takes `recover`, `useAdministrationForm` takes `recoverKey`, and a form with its own state uses `useKeepDeviceDraft`. `lib/device-draft-storage.ts` lists the forms and holds the rule. A draft stays in this device's local storage, keyed by account, represented person, organization, form and record. It goes when it is saved or given up, when the session ends, when another account signs in, and after 24 hours. It is not put back over saved values that have changed since. Prefer a draft on the server where one exists. Never keep a password, or anything about health, safety, custody, support, contact details, signatures or payment.
- **Saved views.** `SavedViews` keeps a list's address filters under a name (`becomuna_auth.save_my_view`). They belong to one person in one organization and are never shared. Each list has allowed parameters, in `shortcut-filters.ts` in the API and `saved-view-filters.ts` in the web app: closed choices and record ids, never typed words, results or the record open beside the list. Opening a view only changes the address, and the list decides again what to show. To add a list, put its filters in the address first, then add it to the check on `saved_views`, both allow lists and the page.
- **Favorites and recently opened.** `FavoriteButton` marks a record page, and `useRecordRecentDestination` remembers one once its authorized read succeeds. Both keep only a kind and an id: favorites on the server, recent records in this device's local storage, at most eight for each account and workspace, cleared when the session ends. Names come from `becomuna_auth.openable_record_name` each time, which uses the read or rule of the record's own page, so a record that can no longer be opened is left out. To add a kind, add it there and in `lib/record-shortcut.ts`. People stay in `person_favorites`, shared with the People page.
- **Remembered position.** Keep a selected tab, filter or report search in the address with `useUrlChoice` or `useUrlText` so refresh, a shared link and Back restore it. Only closed, non-sensitive choices belong there, never record contents or draft input. Defaults are omitted and changes replace the current history entry.
- **Empty states.** When a successful, complete read is empty and the viewer is already permitted to act, pass one next step through Brentwood `EmptyState` `actions` (or `CollectionState` `emptyAction`). Never offer an action the page would not otherwise show.
- **Refusals.** Use `requestErrorMessage` for request and command errors. Forbidden, unauthenticated and missing-context refusals explain what the person can do next and keep the server's reference ID. Record pages that support it present `isAccessRefusal` as Brentwood's `restricted` state. Server authorization remains the authority.

### Documents

`/documents` lists the files a person may already open, from one read, `GET /api/v1/me/documents`. A person record and the staff class page have a Documents section: the same list component (`components/document-list.tsx`) and the same read with `personId` or `classId`, so a record never shows a file, a count or a name its reader could not find in Documents. It is an index, not a file store: `becomuna_auth.find_documents` repeats the rule of each file's own download, and `openDocument` (`lib/my-documents.ts`) calls that download, which checks again. To add a source, add it in the database function with the rule of its download, in the response contract, and in `lib/my-documents.ts` for its words, record address and download. Never list guardianship or custody papers, or anything from health, safeguarding, student support or accommodations. An uploaded document that is evidence about a person is in no list. New uploads send the file's own name (`fileName`); show it with `fileName` from `lib/file-label.ts`, which says what the file is when an older one has no name.

Record pages show what a record is connected to with `RelatedRecords` in the page's rail, and what happened to it with `historyTab`. Both read `/api/v1/me/records/{kind}/{recordId}` (`related` and `history`), whose database functions start from the rule of the record's own page (`becomuna_auth.record_audience`) and list only records the person may open. Add a relation or a step there and its words in `lib/record-connections.ts`; do not add a second log. History names the step, the person and the time, never a reason, a note or a changed value, and nothing from health, safeguarding, support or custody.

Requests and approvals share `lib/request-status.ts`: `requestStatus` for a state or decision, `decisionLabels` for the buttons (Approve, Ask for changes, Decline), and `RequestSummary` for who asked, when, the decision and what happens next. Server codes such as `denied` or `rejected` are never shown as they are.

### Learner and teacher work queues

Waiting work comes from one read, `GET /api/v1/me/work-items`, through `useWorkItems` (`lib/work-item-queries.ts`). The database decides what is waiting and who may act on it (`becomuna_auth.my_work_items`); `lib/work-items.ts` only gives each kind its words and its address. The Work queue (`/work`, for staff, learners and guardians), every Home and Site settings use this read, so they cannot disagree. Add a new kind in four places, never on a page: a database function that reads its one source and returns the columns the others do (or one more query in an existing function), one `UNION` line in `my_work_items`, the kind in `workItemKinds` (`workspaces/contracts.ts`), and its words and address in `lib/work-items.ts`. A kind is listed only for the person who can finish it on the page it opens. Health, support, custody, reported messages, age exceptions and inquiries are only counted, without names. Release the web application and API before the migration, because a screen cannot show a kind it does not know. Items are grouped as overdue, today, upcoming, and waiting for work without a date. Counts cover every page, and the queue says how many of them it shows. Each item opens the page where the work is done; the queue itself has no commands. An accepted `useSdkMutation` command refreshes every mounted list.

The learner assignment index combines authorized published assignments with the learner's own bounded submission history. Only a complete history can establish that no submission is recorded; a partial history or failed request is not proof of missing work. Scoring and release remain separate authorized commands. Gradebook filters operate on the returned collection and preserve its completeness warning.

Learner Class routing loads the authorized registration and learning progression before mounting the workspace. Curriculum and schedule are independently loaded only on the corresponding views (curriculum also supplies Overview's resume action, and schedule its Online class panel). A learner's Join class, in the class and on a calendar entry, shows only while `useOnlineRun` names a live class this person can join, or `useSessionMeeting` reads that they can join its room; schedule times decide only when to read and what to explain. Active My Learning cards open Curriculum directly. Submission retries retain their logical command key across an unchanged draft, including attachment upload declaration, and treat an accepted command separately from a failed readback. Signed resource downloads are prepared and opened through an explicit link, with errors visible to the learner.

## Record addresses

The address bar shows readable addresses while routes, links and API calls use canonical UUIDs. `AddressRouter` translates both ways with [`address.ts`](../../apps/web/src/lib/address.ts); nothing else encodes or decodes an address.

- A record is its name and a 22-character short id: `/classes/algebra-1-<short id>`. Only the id at the end identifies it, so duplicate names, renames and earlier links all work. Without a loaded name the short id stands alone. UUID addresses keep opening.
- A site whose names are claimed is `/o/<organization>/<site>/…`. The resolver opens it within the person's own access, in any of their organizations; a site outside the current workspace asks before switching. An administrator can change the names, and old names keep opening the site.
- Write links with UUIDs (`recordPath`). A route parameter that holds a record id ends in `Id`; other parameters, tokens and codes are never rewritten.
- A page that loads a nameable record calls `useAddressName(id, name)`. Never name a person, a personal appointment or a support or safeguarding record: addresses stay in browser history and are shared.
- An address is never authority. The API checks every read.

### Administration draft identity

The draft key scopes the mutation activation as well as the form fields. Switching targets removes the previous feedback immediately, suppresses detached callbacks, and retains the original same-payload retry key for an unresolved command while the form and authenticated epoch live. An explicit edit starts a new logical command. Accepted receipts come from that same mutation instead of a second independent receipt state. A detached outcome is reconciled with the original key, never automatically resubmitted.

### Candidate package consumer check

Before requesting Brentwood package promotion, build the exact candidate in its own checkout, prepare Becomuna's SDK declarations with `npm run sdk:prepare`, then run `npm run brentwood:consumer:candidate -- ../brentwood`. The consumer check evaluates the actual page composition inventory against the candidate catalog and typechecks Becomuna against the candidate's exported declarations. An absent candidate export does not fall back to the installed package. The test does not alter the approved archive, provenance or lockfile, and it does not replace package smoke, runtime browser acceptance or the approved-pin checks.
