# December 20, 2026 — My contacts (0153)

The product owner directed building private contacts on the People page ("Build My contacts"), the next step of People belonging to a person.

## Meaningful changes

- **Migration `0153-my-contacts`:**
  - The forward-owned `personal_contacts` table: a name and, optionally, an email, a phone, an organization in the owner's own words and a note. The database checks the same rules the form shows. No role can read the table directly.
  - `my_contacts()` lists the signed-in person's contacts by name. `save_my_contact` adds a contact with an id the caller chooses, or changes one of theirs; blank values are saved as absent, and a person keeps at most 1000. `delete_my_contact` removes one of theirs and returns false for one that is gone or not theirs.
  - A contact is private to its owner. It is not a person on the platform and appears in no organization's directory. Saves and deletions are audited (`personal_contact.saved`, `personal_contact.deleted`) without the contact's details.
  - `verify_schema.py` expects the forward-owned owner index.
- **API:** `GET /api/v1/me/contacts`, `PUT /api/v1/me/contacts/{contactId}` and `DELETE /api/v1/me/contacts/{contactId}`. Changing someone else's contact answers 404.
- **Web, `/people`:**
  - **My contacts** sits under Everyone in the rail, with its count. It lists contacts with their email and phone, searchable by name, email or organization.
  - **Add** is now on every People page. Its first item is **Add to My contacts**; organization invitations follow, each naming its organization.
  - Adding or opening a contact uses a drawer with Name, Email, Phone, Organization and Notes, which names mistakes before saving. An existing contact can be deleted after a confirmation.
  - Changing views clears the search, which belongs to the view it was typed in.

## Remaining work

- Deploy the API and web. 0153 is applied to primary ([log](2026-12-20-primary-0153.md)).
- Saving a person from a circle or an organization to My contacts, and linking a contact to a platform account with that person's consent.

## Verification

- `db:verify`, `migrations:check` (153 migrations), `db:migration-equivalence` and `db:apply` pass.
- The learning journeys integration test adds, lists, validates and deletes a contact. It checks that another person sees none of it, cannot change it and cannot delete it, and that the audit record holds no contact details.
- Web unit tests cover the contact form rules and search.
- The browser regression adds a contact through Add, checks the missing-name message, opens it from My contacts, checks the drawer at 390 pixels and deletes it. 10 personas, 52 destinations, 159 persona-route checks.

## References

- [Migration](../../../../packages/database/schema/forward/0153-my-contacts.sql)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [People page](../../../../apps/web/src/pages/my-people-page.tsx)
