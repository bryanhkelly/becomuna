# December 27 — My Family starts from a child, and Conferences by name

Date: 2026-12-27. Product-owner directed: step 3 of the approved [placement map](../../intake/product-cohesion/PLACEMENT-MAP.md). No migration, API or generated contract changed. The work is on a branch and is not merged.

## Meaningful changes

- `/family` lists the guardian's children, with applications waiting on them. Each child has one page: classes, class change requests, records, program progress, conferences, health and support, and what the guardian's relationship covers. It replaces 15 page links and the box that asked for a class reference.
- Each request is made from the thing it is about: "Add a class" and "Request a change" on Classes, "Transfer records" in Records, "Update health information" under Health. Field trip permissions and class changes to approve appear at the top only while they need an answer.
- Ten older family addresses redirect to the matching part of the child's page. With several children, the guardian picks one and still arrives at that part.
- Released grades and study group permission open from the child's class for that child. Before, a guardian signed in as themselves could not use the grades page, and study groups showed "Authorized dependent" instead of the child's name.
- Conferences no longer asks for operation, calendar, slot or booking ids. A teacher names the conferences, adds one or several times on a class calendar and opens them to families. A guardian chooses a child and a time, and can move or cancel it. The teacher prepares, then records the outcome and any follow-up.
- Conferences left the menu. It opens from a child, from a booking notification, from a calendar entry, and for teachers from Create event on Calendar.
- Summer and after-school classes are a filter on Discover. `/enrichment` and `/family/enrichment` redirect to it.
- `family-page.tsx` now renders Brentwood `GuardianDashboardPage` and `conferences-page.tsx` renders `CollaborationDirectoryPage`. `family-school-page.tsx` and `enrichment-page.tsx` are removed.

## Limitations

- A guardian's own account cannot read a child's report cards, transcripts or certificates: the API returns them only when the account acts for the child, and no product command grants that. The child's page says so, and shows the copies the school released to the guardian. Widening this is the separate guardian access work.
- "Released to you" cannot be narrowed to one child, because the read does not say whose record a copy is.
- A teacher sees the name of a learner in their own classes. If a family of another learner books, the teacher sees "A learner outside your classes", because the bookings read returns only an id. Returning the name needs a database change.
- A class a child has left has no name in the reads available, so it appears under its program's name.
- Brentwood's conference list says "No matching records" when there are none at all; the sentence above it says that there are no conferences yet.

## Verification

- Passed locally (Node 22, not the pinned Node 24): 439 web tests, web typecheck, lint, formatting, web production build, architecture check, documentation checks, and `brentwood:check`, `brentwood:test`, `brentwood:pages` and `brentwood:audit`.
- `web-browser-regression.mjs` passed in full on a disposable PostgreSQL 16 database (CI uses 18), with 10 synthetic personas. New journeys: a guardian opens a child and requests a class, a health update and a records transfer; opens each record; follows the older addresses; and reads a class's released grades and gives permission for a field trip. A teacher offers conference times; the guardian books, moves, reads the shared preparation, cancels and books again; the teacher records the outcome.
- The run used the container's installed Chromium and a pause after each Program Studio step, for the fault recorded in the [previous log](2026-12-27-role-menus-and-homes.md).
- Two synthetic guardian relationships in the browser fixtures gained conference and attendance access, so these journeys could run.
- Not covered by a browser journey: approving a child's class change, ending a relationship, and viewing report cards, transcripts or certificates while acting for a child.

## Remaining work

- The owner reviews the pages. Then CI `verify` and `browser-regression` must pass on the proposed revision before main moves.
- Steps 4 to 8 of the map.
- A plan for private messaging, guardian access and Safety alerts, which need database changes and their own approval.

## References

- [Family model](../../../../apps/web/src/lib/family.ts)
- [Family tests](../../../../apps/web/tests/family.test.ts)
- [Conference tests](../../../../apps/web/tests/conferences.test.ts)
- [Browser journeys](../../../../scripts/web-browser-regression.mjs)
