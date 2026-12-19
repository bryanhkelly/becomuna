# December 19, 2026 — People circles API (slice 3)

The product owner asked for the API routes for the People circles data in `0149-people-circles`. These routes expose its reads and commands. The web does not call them yet.

## Meaningful changes

All routes are under `/api/v1/organizations/{organizationId}`.

- **Reads:**
  - `GET /people-view` (`listOrganizationPeopleView`) is the people directory with optional `tagId`, `listId` and `favorites` filters. It takes the same `roleCode`, `name`, `siteId`, `state` and paging as `person-directory`. Each person comes with their visible `tags` and `favorite`.
  - `GET /people-facets` (`listOrganizationPeopleFacets`) returns counts for the rail's views: everyone, each state, each role and favorites.
  - `GET /tag-catalog` (`listTagCatalog`) returns the tags with their audience, archive time and person count. `includeArchived` adds archived tags.
  - `GET /person-lists` (`listPersonLists`) returns the reader's own lists with member counts.
- **Commands:**
  - `PUT /tags/{tagId}` (`updateTag`): label, audience and archived.
  - `PUT` and `DELETE /people/{personId}/tags/{tagId}` (`tagOrganizationPerson`, `untagOrganizationPerson`).
  - `PUT` and `DELETE /people/{personId}/favorite` (`favoriteOrganizationPerson`, `unfavoriteOrganizationPerson`).
  - `PUT /person-lists/{listId}` (`savePersonList`) creates or renames a list. `DELETE /person-lists/{listId}` (`archivePersonList`) archives it.
  - `PUT` and `DELETE /person-lists/{listId}/members/{personId}` (`addPersonListMember`, `removePersonListMember`).

  Every command can be repeated safely. A hidden person, tag or list reads as not found. Archived tags, tagging yourself and limits are refused as invalid (422).

- **Existing routes unchanged:** `person-directory`, `people`, `tags` and `tag-assignments` keep their behavior. Nothing calls a 0149 function until the web adopts the new routes. That keeps an API release safe even before 0149 is on primary. Apply 0149 to primary before the web switches over.
- **Contract and SDK** are regenerated.

## Remaining work

- Apply 0149 to primary (needs the product owner's authorization).
- The web: view counts on the rail, tag, favorite and list views, tags in the person drawer, managing tags, and the contact column.
- Slice 5: what learners, guardians and instructors see of their own circles, and contact sharing.

## Verification

- `npm run check` passed on Node 24.
- The organization journey integration suite passed on a disposable PostgreSQL 16 database (16 of 16), including the new circles step:
  - as an administrator: tags, audiences, favorites, lists, the view matching the directory, facets and the audit rows;
  - as a newly invited registrar: admin tags hidden and refused as a filter, another person's list refused, tagging refused;
  - archiving and clearing everything again.

## References

- [Routes](../../../../apps/api/src/modules/organization/routes.ts)
- [Integration journey](../../../../apps/api/tests/integration/organization-journeys.test.ts)
- [Migration log](2026-12-19-people-circles-migration.md)
