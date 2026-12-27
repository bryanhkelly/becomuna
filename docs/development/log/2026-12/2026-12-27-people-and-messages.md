# December 27 — One People page, and New message

Date: 2026-12-27. Product-owner directed: step 5 of the approved [placement map](../../intake/product-cohesion/PLACEMENT-MAP.md). No migration, API or generated contract changed. The owner directed the merge to main and asked to skip the full local verification ("Yes merge and migrate. Skip the full verification and tests"). There was no migration to apply: primary already holds all 200.

## Meaningful changes

- An organization's "People and access" is now a part of People. Choosing the organization shows its directory, tags, lists, role assignments and, for those who manage it, invitations and access tools. `/organizations/:organizationId/people` redirects there and keeps its filters and the form a link names.
- Facilitators see the learners in their own sessions, one group for each class, beside the colleagues they already saw. People joins their menu.
- Messages has a New message button. It opens People with only those the person may message; choosing someone returns to Messages with them selected. Message on a person's summary does the same. It replaces the notice that sent people to find a class first.
- A person's record keeps People highlighted in the menu. In general, a page a destination names as its own now outranks a broader address.

## Limitations

- Who may message whom is unchanged. Conversations still belong to a class, so site leaders, registrars and facilitators often have no one to choose. Changing that needs a database change and its own approval.
- Session people cover the 10 sessions nearest today, within 14 days either side. People says when some may be missing.
- Session staff are not listed by session, because no read returns them. Colleagues appear under the organization.
- An organization the reader may not read opens Everyone.

## Verification

- Skipped at the owner's request: the full local browser suite. The two required checks on GitHub still gate main.
- Passed locally (Node 22, not the pinned Node 24): 458 web tests, web typecheck, lint, architecture check and `brentwood:pages`.
- A focused part of the browser journeys passed on a disposable PostgreSQL 16 database: a learner starts a message from Messages, chooses the teacher in People and sends it; a facilitator opens a session's learners; a registrar follows the old directory address into People. After it, one subtitle and one repeated list entry changed.

## Remaining work

- Confirm the deployed release separately from the merge.
- Steps 6 to 8 of the map, and class completion.
- A plan for private messaging, guardian access and Safety alerts.

## References

- [People page](../../../../apps/web/src/pages/my-people-page.tsx)
- [Session people](../../../../apps/web/src/lib/session-people.ts)
- [Unit tests](../../../../apps/web/tests/session-people.test.ts)
- [Browser journeys](../../../../scripts/web-browser-regression.mjs)
