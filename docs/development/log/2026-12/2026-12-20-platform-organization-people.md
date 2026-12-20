# December 20, 2026 — The platform organization and one People page (0152)

The product owner directed that People belongs to a person, like a mail client's contacts plus the company directory, and that Becomuna runs itself as a platform organization so platform work follows the same compliance rules as any organization ("build the platform org and unified People page").

## Meaningful changes

- **Migration `0152-platform-organization`:**
  - `organizations.is_platform` marks the platform organization; a partial unique index allows at most one. It marks the organization platform administrators are assigned in, Becomuna Platform on primary.
  - Each active platform administrator is also made an organization administrator of the platform organization. Each assignment it makes is recorded as an audit event. Membership in the platform organization gives no access to any other organization.
  - `my_people_destinations()` returns the organizations whose people the signed-in person may read, whether they may invite into each, and whether they may search platform accounts.
  - `platform_find_accounts(session, digest, query, limit)` finds accounts by name or email for a person who administers accounts. It needs at least two characters, returns at most 50 people, never lists everyone, and records every search, with its text and the number found, as a `platform.accounts.searched` audit event. Each person's organizations are those they hold a role in, have a profile in or are enrolled in a class of.
  - The synthetic seed marks Becomuna Platform as the platform organization.
- **API:** `GET /api/v1/me/people/destinations` and `GET /api/v1/platform/accounts?query=`. Someone who does not administer accounts gets 404 from the search.
- **Web, `/people`:**
  - People is in everyone's side menu, whatever their workspace.
  - The rail keeps the person's own circles and adds an **Organizations** group: each organization whose people they may read, the platform organization last. Choosing one lists its people inline, as that organization allows; each name opens the person's record.
  - A **Platform** group, for account administrators, holds **Find an account**: a search by name or email, settled after typing pauses so each keystroke is not a request or an audit record. Opening a result shows the account's email, status and organizations.
  - **Add** appears only when the person may invite into at least one organization. Each item names its destination, such as "Invite to Becomuna Platform". Choosing one switches to that organization and opens its invitation form.
  - With no circles but some organizations, the empty state points to the Organizations group instead of ending there.

## Remaining work

- Deploy the API and web from `f748550a` or later. 0152 was applied to primary on 2026-12-20 ([log](2026-12-20-primary-0152.md)).
- Private contacts of one's own ("My contacts").
- Logged, reasoned access by platform staff to another organization's records ("break-glass"), and hiding the platform organization from customer-facing lists, billing and site setup.
- New platform administrators: an existing one invites them into Becomuna Platform, and the platform role is granted separately. The organization administrator role is assigned from the person's record after the invitation is accepted, because the invitation form does not offer it.

## Verification

- `db:verify`, `migrations:check` (152 migrations), `db:migration-equivalence` and `db:apply` pass.
- The learning journeys integration test covers destinations for a learner and a teacher, a refused search for a non-administrator, a too-short search, a search that finds a learner with their organization, and its audit record.
- Web unit tests cover the Add destinations, organization views and account state labels.
- The browser regression adds a platform administrator check: the Organizations group lists Becomuna Platform with its people, Add offers "Invite to Becomuna Platform", and Find an account finds and opens an account. 10 personas, 52 destinations, 158 persona-route checks.

## References

- [Migration](../../../../packages/database/schema/forward/0152-platform-organization.sql)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [People page](../../../../apps/web/src/pages/my-people-page.tsx)
