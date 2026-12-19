# December 19, 2026 — People for learners, guardians and instructors: web (slice 5)

This change completes slice 5 of People on the web. It builds on the `0150-my-people` data and the `/me/people` API from the [data and API log](2026-12-19-my-people-data-api.md).

## Meaningful changes

- **A People destination** in the Workspace navigation for learners, families and instructional staff, at `/people`. Its activity policy is `restricted`, like Family, so no product page identifier was added. Staff keep the organization People page.
- **The page** renders Brentwood's `PeopleDirectoryPage`, registered as canonical in `page-compositions.json`:
  - **Rail:** Everyone, then the reader's circles under "My children", "Classes I teach", "My classes" and "Study groups", each with a count.
  - **Table:** each person once, with every connection as a role and where it applies, such as "Guardian · Browser facilitated connect, for Theo Minor".
  - **Contact column:** shared details where a classmate shared them, or "Message in Becomuna" where class correspondence allows it.
  - **Person drawer:** the person's connections and any shared details, and a Message link to the class's conversations.
  - **Search:** filters by name within the current view.
- **Contact sharing:** the rail's "Contact sharing" group sums up what is shared, and "Choose what to share" opens a drawer.
  - It lists each class the reader, or each of their children, learns in.
  - An adult shares their own email and phone. A guardian shares their own details for a learner under 18.
  - Stopping is always offered to the learner.
  - A learner under 18 is told their guardian decides.
- `src/lib/my-people-presentation.ts` holds the pure helpers, with unit tests in `tests/my-people.test.ts`.
- **Browser regression:**
  - the navigation crawl now reaches `/people` for every learner, family and instructional persona;
  - for the adult learner, it opens her class circle and her classmate's summary, then shares her details and stops;
  - for the guardian, it opens the child's circle and the teacher's summary with its Message link, then shares for the child and stops.

## Remaining work

- Apply `0150-my-people` to primary and deploy the API. Both are needed before the page has data.
- A Contact sharing section in account settings and on each study group page. Choices are made on the People page for now.
- Sharing with a single study group rather than the whole class.

## Verification

- `npm run check` passed on Node 24, including 271 web tests.
- The browser regression passed against a freshly migrated and seeded disposable database: 10 personas, 49 distinct destinations, 149 persona-route checks. It ran with the local Chromium, because the browser version the pinned Playwright expects is not installed in this container.

## References

- [People page](../../../../apps/web/src/pages/my-people-page.tsx)
- [Navigation model](../../../../apps/web/src/navigation-model.ts)
- [Browser regression](../../../../scripts/web-browser-regression.mjs)
