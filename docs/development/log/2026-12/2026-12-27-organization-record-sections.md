# December 27 — Organization record sections

Date: 2026-12-27. Product-owner directed: step 8, the last step of the approved [placement map](../../intake/product-cohesion/PLACEMENT-MAP.md) ("merge step 7 to main, then start step 8"). No migration and no API change. Merging to main waits for the owner's direction.

## Meaningful changes

- The organization record replaces its flat list of 12 links with four sections beside Overview, Operations and Sites: People and partners, Communications (campaigns, surveys, urgent alerts), Finance (invoices, funding) and Settings (general, classification, Go Links).
- Nine old addresses open the section that has them: `/relationships`, `/campaigns`, `/surveys`, `/alerts`, `/billing`, `/funding`, `/settings`, `/classification` and `/go-links`. One campaign, one invoice and Professional services stay pages opened from the record.
- Overview says what needs attention, relationships to accept and invoices to pay, with a link to each.
- A section appears only to people who can use it. An address for a closed section shows the Overview with an explanation.
- A survey is made in one place. Each step carries the record the last one made, so nobody types an ID while making one, and its code comes from its title.
- Funding uses pickers for the program offering and the learner. Classification tags a record chosen from the list.
- Finance people open Finance from the menu. Operations is the owner of every organization page, so it stays highlighted. An organization administrator's "More" holds only Discover.

## Limitations

- No read lists networks, surveys, funding records or sender identities. Returning to one after leaving the page needs its reference. Tags were first recorded here as unlisted too; that was wrong, and Classification now offers the organization's tag catalog. A tag can be removed only during the visit that added it, because no read lists the assignments. The pages say so.
- Partners are proposed with the reference on their organization record, because no read finds other organizations.
- Website templates keeps its page; Brentwood's Website and Launch pages always link to it.
- Site qualification and authorization, subscriptions and benefit balances wait for the owner's answers. Service matching waits for a database fix.

## Verification

- The full local browser suite and API integration suite were not run. The two required checks on GitHub still gate main.
- Passed locally (Node 22, not the pinned Node 24): web unit tests, typecheck, lint, Brentwood checks and the web production build.
- The organization browser journeys passed on a disposable PostgreSQL 16 database: accepting a relationship from the Overview, all nine old addresses, sending an alert, a survey from its first question to publication, and a teacher refused. Screens were reviewed at 1440 and 390 pixels.
- Not exercised in a browser: collecting survey answers and invitations, funding, creating a campaign, tags, networks and invoices with data.

## Remaining work

- Merge, then confirm the deployed release separately.
- A database proposal for the reads listed above.
- The plan for private messaging, guardian access to staff messages and Safety alerts.

## References

- [Organization page](../../../../apps/web/src/pages/organization-page.tsx)
- [Sections and access](../../../../apps/web/src/lib/organization-sections.ts)
- [Unit tests](../../../../apps/web/tests/organization-sections.test.ts)
- [Browser journeys](../../../../scripts/web-browser-regression.mjs)
