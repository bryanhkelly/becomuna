# WS-HORIZONTAL-PRODUCT-CAPABILITIES-AND-COHESION: One connected product

Status, dependencies and coordination live in [STATE.json](../STATE.json). Follow [AGENTS.md](../../../AGENTS.md). The product owner directed this work on December 30, 2026: extend what exists, work in main, and add no parallel systems.

## Outcome

Every feature leads to the others. A person can open the exact record from wherever it is named, find any record they may open, see everything that needs them in one place, and act on it there.

## Sequence

1. Record links, contextual navigation and related records.
2. Global search and command palette.
3. Action Center for every user.
4. Notification to action, and messages tied to the record they are about.
5. Documents and files across the records they belong to.
6. Consistent approvals, activity and record history.
7. Saved views, favorites, drafts and contextual AI.
8. End-to-end product journeys.

## Rules

- **One address per record.** Links are built by `apps/web/src/lib/record-routes.ts`. A list is a destination only when nothing names a record.
- **One search.** Extend `search_my_records`, `record-search.ts`, `record-matches.ts` and Brentwood's `WorkspaceSearchDialog`. A result is never a record its own page would refuse.
- **One queue.** Work items are read from their source records on the server. Finishing one is the source record's own command; nothing is marked done separately.
- Business rules stay in Becomuna. Brentwood supplies the presentation.
- Each slice covers adults, minors and their guardians, credit and noncredit learning where they apply.

## Acceptance

- Calendar entries, notifications, Home items and work items that name a record open that record.
- Search finds each kind of record its reader may open and no other, proven for tenants, revoked access and ended relationships.
- The queue pages on the server and gives a responsible person, source record, due date, urgency and exact destination for each item.
- The public website to lifelong learner journey, and the teacher to learner support journey, pass in the browser regression.
