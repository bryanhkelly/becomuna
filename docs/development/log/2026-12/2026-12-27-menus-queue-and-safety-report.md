# December 27 — Menus, Work queue and the learner's safety report

Date: 2026-12-27. Product-owner directed, after a review of the [placement map](../../intake/product-cohesion/PLACEMENT-MAP.md): six chosen changes, and People reachable from Messages for everyone. No migration, API or generated contract changed. The work is on a branch for review and is not merged.

## Meaningful changes

- Registrars, executives and platform staff have Messages in their menu. Messages no longer needs an organization to be selected.
- Messages has a People button beside New message, so a role without a People menu item can still reach it.
- Phones have a bar of four items chosen for each role, plus More.
- Every item in a role's menu has its own icon. A test fails if two share one.
- The Work queue is ordered Overdue, Today, then Waiting, oldest first, and can be narrowed to one type. Home's summary uses the same order and opens the queue at that type.
- An item in the Work queue opens the exact request, day or duty instead of the page that lists them all. A line above the page says where you are in the queue and offers the next item. This replaces the limitation in the [Work queue log](2026-12-27-work-queue.md) that items opened a general page.
- A learner reports a safety concern through a form written for them. It asks what happened and whether they are safe now. Everything else can be skipped, and skipped answers are recorded as not answered. It says who will read the report, and says plainly when a report was refused and not sent. The form for staff and guardians asks the same questions as before.

## Limitations

- The learner's form needs review by a safeguarding expert before learners use it. The support page around it still has Brentwood's wording for adults.
- Nobody is notified when a report arrives; the safeguarding team sees it when they open their list. ([Changed the same day](2026-12-27-safety-notices-operations-and-attendance.md), once its migration is applied.) An organization without safeguarding intake switched on, or with fewer than two people able to handle reports, refuses reports. The learner is told to speak to an adult they trust, but only after writing the report, because no read says so beforehand.
- Who may message whom is unchanged. Conversations belong to a class, so registrars, executives and platform staff often have no one to choose.
- Only work with a real date can be overdue. Excuses, submissions, applications and class changes have no deadline, so they are Waiting.
- The next item is offered only for work opened from the queue, and is forgotten when the page is reloaded.
- Long names are cut short in the phone bar, such as Assignments and Student records.
- Items folded under More can still share an icon. My Family uses a handshake, because the pinned Brentwood has no family icon.

## Verification

- The full browser suite passed on a disposable PostgreSQL 16 database: 10 personas, 74 destinations and 219 checks. It now covers the queue's order and filter, opening one absence notice and one class change, moving to the next item, People from Messages, the phone bar, and a learner's report both refused and received.
- Web tests, typecheck, lint, formatting, build, architecture, documentation and Brentwood checks passed.
- These ran on Node 22 and PostgreSQL 16. The project pins Node 24 and its CI uses PostgreSQL 18; CI has not run on this branch.

## Remaining work

- Safeguarding review of the learner's form.
- Steps 6 to 8 of the map, and class completion.

## References

- [Work queue rules](../../../../apps/web/src/lib/staff-work.ts)
- [Menus and phone bars](../../../../apps/web/src/navigation-model.ts)
- [Learner's safety report](../../../../apps/web/src/components/learner-safety-report.tsx)
- [Browser journeys](../../../../scripts/web-browser-regression.mjs)
