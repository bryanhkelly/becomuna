# People lifecycle 360: unified person records

[WS-PEOPLE-LIFECYCLE-360](../../work/PEOPLE-LIFECYCLE-360.md), product-owner dispatch, December 17. Built on main `d6d1575e` and merged with main `3270d86f`.

The owner's review found four problems:

- The People page was organized around commands rather than people.
- Names were text, not links.
- Directory rows were person-role assignments.
- Profile, staffing and account forms were separate.

The review also found one backend gap: an existing program profile could not be modified. This slice delivers the owner's first three priorities and starts the fourth.

## Meaningful changes

### Database: `0124-organization-person-record`

The migration is function-only. It is registered, verified on disposable databases and applied to primary (see Primary application below). It was written as `0109` and renumbered to `0124` because main allocated `0109` to `0123` first.

- **`organization_person(org, person)`**
  - Requires directory access (`read_directory` or `manage_organization`). It is denied, and concealed as 404, unless the person holds a role in the organization within a scope the actor reads.
  - Returns:
    - roles with states pending, active, inactive or revoked
    - guardians and dependents with purpose flags and whether the actor may revoke
    - operation placements and class staffing
    - program and class enrollments
    - academic standing, at organization-level read only
    - program profiles
  - Contact email, account status and birth dates are returned only when the actor manages a scope of one of the person's roles.
- **`organization_person_directory`** returns one row per person, with every current, pending or scheduled role the actor can read. Rows are ordered by name. Pages use a person-id keyset.
- **`organization_person_by_email`** finds an existing person who holds a role the actor manages, and reports whether one of those roles is in effect.
- **`upsert_person_operation_profile`** is redefined to close the backend gap. A PUT to an existing profile for the same person and operation now corrects the display name, birth date and local identifier. It writes a `person_operation_profile_updated` audit event recording which fields changed. An identical replay stays a no-op, and a different person or operation is still a conflict.

### API (organization module, regenerated OpenAPI and SDK)

- **`GET /api/v1/organizations/{organizationId}/people/{personId}`** (`getOrganizationPerson`) returns the person record. Its activity timeline is derived from persisted record timestamps only.
- **`GET .../person-directory`** (`listOrganizationPersonDirectory`) returns the consolidated directory. The existing `/people` assignment list is unchanged because record selectors use it.
- **`GET .../person-matches?email=`** (`findOrganizationPersonMatches`) is the pre-invitation lookup.
- **Duplicate invitations are refused.** An invitation to an email held by an established member, under a different person id, returns 409 `person_exists`, so no duplicate identity is created. An invitation that was never accepted can still be corrected by a fresh invitation.

### Web

- **Person record page** at `/organizations/:organizationId/people/:personId`, on Brentwood `PersonProfilePage`. The `?section=` search parameter selects the tab, so tabs can be deep-linked.
  - **Access:** roles linked to their scope, with revoke; assign another role to the same person; program profiles with an in-place correction form and an "Add program profile" form; account enable and disable.
  - **Teaching:**
    - classes taught, linking to the class, teaching workspace and program offering
    - program placements, with "End placement"
    - "Place in a program operation"
    - a class picker that opens class staffing with the person preselected (`/classes/:id?staffPersonId=…#assign-staff`)
  - **Learning:**
    - attendance and registrar records filtered to the learner
    - "Admit or enroll" (`/enrollments?personId=`)
    - program enrollments, class placements with a support link, and academic standing
  - **Relationships:** guardians and dependents linked to their records, with revoke where the actor verified the authority, and a guardian grant preset to this person. The empty state explains that adult learners manage their own records.
  - **Activity:** the person's timeline.
- **People and access:**
  - The directory lists each person once, with every role and where it applies.
  - Names in the directory, role assignments and invitations open the person record.
  - "Add and invite a person" first checks for an existing member under the email. If it finds one, it links to that person's Access tab instead of inviting.
  - Five command panels and a raw-JSON profile list moved onto the person record: revoke, operation profile, staff placement, end placement and account access.
- **Class staffing:** the manual "Staff placement reference" id field is gone. The form accepts a preselected person from the person record and scrolls to itself.
- **Person record links:** class roster, teaching workspace, registrar and attendance link people to their record when the viewer can read the directory.

There is no Brentwood change. `PersonProfilePage`, `RecordList`, `RecordRow`, `StatusBadge`, `Stack` and `Notice` are public exports of the pinned artifact. Application CSS is unchanged.

## Verification

All on a local disposable PostgreSQL 16 cluster with Node 22, on the tree merged with main `3270d86f` (migrations through 0124). CI pins PostgreSQL 18 and Node 24.

**Repository gates**

- `npm run check` passed. It covers:
  - `sdk:prepare`, `docs:check`, `docs:test`, `lint`, `format`, `typecheck`
  - `architecture:check` (full history)
  - `brentwood:check`, `brentwood:test`
  - `foundation:check`, `db:verify`, `status:repo`, `build`
  - `npm test`, including the contract-alignment flexible-JSON inventory and 6 new person-record unit tests
  - `smoke`

**Database gates**

- `db:apply` and `db:scenarios` passed.
- The canonical runner applied migrations `0001` through `0124` to a fresh database, and the synthetic ecosystem seed applied on top.
- `db:migration-equivalence`: fresh install, historical upgrade and compiled catalog match.

**`organization-journeys` integration (16/16)**

New assertions on persisted readback cover:

- the learner record (pending role, guardian authority and purpose, pending account, activity) and the guardian's dependents
- a second role on the same person, with no duplicate identity
- the consolidated directory:
  - one row with both roles
  - role filter
  - two-per-page traversal with unique people in database name order
- email match normalization
- a duplicate invitation refused with 409, with no person row and one contact row afterwards
- revoking the second role
- not-found and cross-tenant denial (404) for the record, matches and directory
- teacher class staffing and placement on the record
- learner program and class enrollments
- profile correction persisted, with exactly one audit event; a person mismatch refused with 409; the original restored

**Full API integration suite**

- `npm run test:integration`: 62 tests in 26 files passed, including `organization-journeys` (16/16) and the learning, programs-enrollment and reference workflows changed on main.

**Browser regression**

- `npm run test:browser` against migrations through 0124 and the synthetic ecosystem: 10 personas, 50 destinations, 164 persona-route checks passed.
- The new `person-directory-record-roles-reload` check:
  1. Searches the directory for the accepted registrar and confirms exactly one link.
  2. Opens the person record.
  3. Confirms the Access tab lists Registrar as Active.
  4. Reloads.

## Primary application

`0124-organization-person-record` was applied to primary `becomuna_v1` at 04:12:41 UTC on December 18. That application is outside this log.

A read-only check followed:

- The ledger row carries schema digest `f264fcb4f3d9…`, which matches the manifest, and follows `0123-learning-workspace-reads`, as the wrapper guard requires.
- All five functions are definition-identical (`pg_get_functiondef` MD5) to a runner-built reference database: `organization_person`, `organization_person_directory`, `organization_person_by_email`, `person_record_reads` and `upsert_person_operation_profile`.
- `becomuna_app` can execute the four public functions. PUBLIC can execute none of the five. `person_record_reads` has no app grant.

This is migration and privilege evidence, not live HTTP acceptance.

## Remaining work

These gaps are owned by this workstream.

- **Teacher 360:**
  - Qualifications, a professional profile, workload and performance have no canonical records, so they are not shown.
  - Class staffing still requires the registrar's operation-scoped `write_catalog`, through the class page.
- **Student 360:**
  - Admission applications per deployment, the financial account, credentials and per-person communications and files are not in the organization record.
  - Their reads are person-scoped to the learner, guardian or finance role, not to directory readers.
  - The Learning tab links to those workspaces instead.
- **Duplicates:** an invitee who never accepted can still be invited again under a new person id; this is the intended correction flow. Merging existing duplicate persons is not supported.
- **Activity:** the timeline is derived from record timestamps and does not include the audit log. Who made each change is not shown.
- **Remaining text and missing links:**
  - Registrar placements and daily attendance still show some person ids as text.
  - Operation and network scopes stay text, because they have no record route.
- **Browser coverage:** only directory search, opening a record and the Access tab are exercised. Profile correction, role assignment from the record, guardian grant and the class-staffing handoff are covered by API integration, typecheck and unit tests only.
- CI and independent acceptance on the merged revision are recorded separately.

## References

- [Work specification](../../work/PEOPLE-LIFECYCLE-360.md)
- [Identity and organizations](../../../product/IDENTITY-AND-ORGANIZATIONS.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
