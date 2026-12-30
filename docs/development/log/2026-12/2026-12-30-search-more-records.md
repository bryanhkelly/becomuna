# Search finds more records, and starts things

Date: 2026-12-30. Base revision `08a424568`. Slice 2 of the [horizontal work](../../work/HORIZONTAL-PRODUCT-CAPABILITIES.md). It widens the existing search with migration `0273-record-search-more-kinds`, which changes no table or data. Not applied to primary.

## Meaningful changes

- **More records.** Search also finds:
  - assignments given to the person, and those of classes they teach;
  - their own and their children's applications, and those they review;
  - their appointments, and their organization's events;
  - their conversations, by subject or by who is in them, never by what was written;
  - their own and their children's certificates and badges;
  - what they bought, and the organization's invoices for staff who read finance.
- Each result opens its own page. The search repeats that page's rule, so it does not offer a record the page would refuse. The web app also leaves out a result whose page is not part of the workspace in use.
- **Exact links.** An assignment on the teacher's class page, and a certificate in the learner's or guardian's list, can now be opened by link. The page shows that one, with a button to show all.
- **Quick actions** in the same box: Send a message, Add an appointment, Create a program, Create curriculum. Each appears only for someone who may do it.
- `GET /me/record-search` returns the class, opportunity or person a result's address needs. A second read, `my_search_match_places`, supplies them and is used only when such a result is found.
- Release the API before the migration. The API before it would refuse the new kinds. The new API works with the old function.

## Verification

- `scenarios/record_search.sql` passed on a disposable PostgreSQL 16 database. For each kind it covers who finds it, another organization, someone not involved, and the end of the role, guardianship, enrollment, teaching or conversation that allowed it. It also covers drafts, message text and another program's workspace.
- All 113 scenario files run one by one on that schema passed. The scenario runner's own steps, including concurrency, were not run.
- `gradebook-published-work.test.ts` now searches for an assignment as its teacher, a learner it was not given to, and the same learner once it was. It passed on its own, with a temporary login so the shared test login was not touched. In an earlier run of `family-tutoring.test.ts`, whose check is unchanged, the new API was also tried against the old search function and worked.
- With 20,000 applications, 20,000 invoices and 30,000 calendar entries in one organization, a search took about 0.4 seconds or less in the database.
- Web unit tests cover the groups, the links, the pages a workspace lacks and the quick actions.

## Limitations

- The rest of the API integration tests and the browser regression were not run. Nobody has looked at the new results or the show-all buttons in a browser.
- No test covers leaving out a result from a program other than the one selected in the API.
- Documents are not found: they have a list but no page of their own.
- A child's assignments are not found for a guardian, for the same reason. Study group and live class chats have no subject of their own and are not found.
- An invoice to a person is found by what it is for, not by their name, because its page does not show the name.
- The organization event form has no address, so there is no quick action for it.
- At most 100 certificates per person are searched.

## Remaining work

- Run both required checks, release the API, then apply `0273-record-search-more-kinds` to primary with the owner's authorization.

## References

- [First version of record search](2026-12-27-record-search.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
