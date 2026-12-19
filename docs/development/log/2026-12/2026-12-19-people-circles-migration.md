# December 19, 2026 — People circles data (migration 0149)

The product owner chose 0149 for the People circles data ("use 0149"). This is the data half of slice 3 of the People redesign. It stores the circles that the directory's rail of views shows: tags the organization keeps, each person's favorites and their own lists. The API routes and the web wiring come next.

## Meaningful changes

- **Tags without colours:** `tags` gains `audience` (`staff`, or `admin` for tags only organization managers see) and `archived_at`. `list_tags` and `establish_tag` are unchanged; a new tag is a staff tag.
- **Person tags:** the forward-owned `person_tags` table tags a person within an organization. Only organization managers tag or untag, only people they can read, and never with an archived tag. Each change is an audit event.
  - The proposal put people on `entity_tags`. People are not entity references, and role scopes resolve through `entity_refs`, so adding a person kind there would widen what a role can be scoped to. Person tags are kept apart instead.
- **Favorites and lists:** `person_favorites`, `person_lists` and `person_list_members` belong to the person who keeps them. Nobody else reads or changes them. Lists are archived, not deleted. There are at most 500 favorites and 100 open lists per person and organization, and 1000 people per list.
- **Reads:**
  - `list_tag_catalog` returns the tags with how many people the reader can see carry each.
  - `list_person_lists` returns the reader's own lists with member counts.
  - `organization_people_facets` returns the counts for the views: everyone, active, invited, each role and favorites.
  - `organization_people_view` is the directory read with tag, list and favorite filters. Each person comes with their visible tags and whether the reader marked them a favorite. Without those filters it returns exactly what `organization_person_directory` returns, which is unchanged.
- **Commands:** `update_tag` (rename, audience, archive or restore), `set_person_tag`, `set_person_favorite`, `save_person_list`, `archive_person_list` and `set_person_list_member`. Repeating any of them is harmless.
- **Access:** none of the new tables is readable or writable by the app role. Everything goes through these functions, which check the command session and that the reader can see the person.

It only adds columns with defaults, tables and functions, so it may be applied before the API release. Its wrapper guards the `0148-launch-studio-site-setup` ledger row. It is not applied to primary; that needs the product owner's authorization.

## Remaining work

- API routes, contracts and SDK for the reads and commands, with integration tests.
- The web: view counts, tag, favorite and list views in the rail, tags in the drawer, and the contact column.
- Slice 5: what learners, guardians and instructors see of their own circles, and contact sharing.

## Verification

- `npm run migrations:check` and `npm run db:verify` pass.
- `npm run db:migration-equivalence` passes: fresh installation, historical upgrade and compiled catalog match, on PostgreSQL 16.
- The runner applied 0149 to a disposable database already at 0148.
- A rolled-back SQL run on the compiled schema with the synthetic seed covered each function as an administrator and as a registrar:
  - admin tags are hidden from the registrar and refused as a filter;
  - another person's list is refused;
  - the registrar cannot tag;
  - archived tags are refused and hidden;
  - the view without circles equals the directory;
  - audit rows are written once per change;
  - the app role cannot read the tables.

  The run replaced the session check with the actor and dropped the audit session keys inside the transaction, because the seed has no signed-in sessions. The API integration tests will cover the real session path.

## References

- [Forward migration](../../../../packages/database/schema/forward/0149-people-circles.sql)
- [Wrapper](../../../../packages/database/schema/migrations/0149-people-circles.sql)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Slice 2 log](2026-12-19-people-rail-and-drawer.md)
