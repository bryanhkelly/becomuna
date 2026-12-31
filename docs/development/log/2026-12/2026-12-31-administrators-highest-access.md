# Administrators and site leaders have the highest access

Date: 2026-12-31. Base revision `bc02243fd`. The product owner decided: "Org admins and site admin should generally have the highest privs". Migration `0278-administrators-highest-access` is written and not applied to primary.

## Meaningful changes

- An **organization administrator** can now do what a registrar, a teacher's class tools and the finance role allow, in the whole organization. A **site leader** can do the same at their own site, without money. Nothing was taken from anyone.
- New organizations and sites get the same roles. Someone who signs up and creates a site is an administrator, so they get all of this. The rules on who may be given a private role are unchanged.
- Administrators and site leaders can **upload a document where a form asks for one**.
- A site leader's menu, Home and Work list stay a leader's. Pages they open from search or a link now let them act.
- Administrators hear about new applications only where nobody else handles them.

### Who gets which permission

To change a line, tell us the permission and the role.

| Permission                                                                                                                                        | Administrator | Site leader    | Why, if held back                                                                                   |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------- | -------------- | --------------------------------------------------------------------------------------------------- |
| manage_organization, manage_devices                                                                                                               | Already       | Already        |                                                                                                     |
| read_directory                                                                                                                                    | Already       | Yes            |                                                                                                     |
| manage_completion, manage_supervision                                                                                                             | Already       | No             | A leader records class completion through enrollment. Room staffing stays as it was                 |
| write_enrollment                                                                                                                                  | Yes           | Yes            |                                                                                                     |
| read_attendance, write_attendance                                                                                                                 | Yes           | Yes            |                                                                                                     |
| write_conference, write_event                                                                                                                     | Yes           | Yes            |                                                                                                     |
| read_gradebook, write_gradebook, read_submission, record_completion, manage_delivery                                                              | Yes           | Yes            | Most of this also needs a place on the class's staff                                                |
| read_catalog, write_catalog, read_academic_record, issue_academic_record                                                                          | Yes           | Yes, see below |                                                                                                     |
| read_finance, write_finance                                                                                                                       | Yes           | No             | The money checks take one program for the whole organization. They need a check that knows the site |
| read_learner                                                                                                                                      | No            | No             | The app takes it as the mark of a learner. Alone it opens no learner                                |
| read_safeguarding, write_safeguarding, read_custody_status                                                                                        | No            | No             | Private; given to named people                                                                      |
| read_student_health, write_student_health, read_student_support, write_student_support                                                            | No            | No             | Private; given to named people                                                                      |
| guardian_relationship                                                                                                                             | No            | No             | It is a family relationship                                                                         |
| facilitate_room, write_presence                                                                                                                   | No            | No             | Supervising children in a room; given to cleared, named people                                      |
| Writing, approving, issuing and revoking awards                                                                                                   | No            | No             | Two different people are expected to write and approve                                              |
| coordinate_partner                                                                                                                                | No            | No             | For outside partners                                                                                |
| Writing and reading knowledge packages                                                                                                            | No            | No             | Platform content work                                                                               |
| read_assessment, read_enrollment, read_presence, write_academic_record                                                                            | No            | No             | No role has them today                                                                              |
| administer_accounts, approve_site_launch, establish_organization, install_website_templates, evaluate_production_candidate, reporting permissions | No            | No             | Platform work                                                                                       |

### How a site leader is kept to the site

The role checks never read a role for a site, so giving a site leader a permission did nothing. The two main checks now ask one function, `site_leader_reaches`:

- A class or an offering: only when it runs at this site and no other.
- A whole program: only when it runs at this site and no other.
- The catalog, academic records and website questions outside a class: only when the organization has no other site, because they are shared.
- Never a program of another organization, even one that meets at this site.
- An offering cannot be sent to another site, and a room cannot be booked there.

Someone who leads two sites cannot yet work on a program that runs at both.

### Classes

An administrator or leader can schedule classes, enroll, take daily attendance, record completion and place staff. They cannot open a gradebook, grade work, release grades or take a session's attendance unless they are on the class's staff. Nobody can grade as someone else.

A place on a class's staff used to need the teacher role as well, so the gradebook permissions opened nothing. An administrator can now be placed without that role, and so can the leader of a program's only site. Seeing one learner's grades still needs an access grant for that learner, and only someone with the teacher role can be given one.

## Verification

- `scenarios/administrators_highest_access.sql` passed on a disposable PostgreSQL 16 database. It covers each permission for an administrator, a site leader at their site, at another site and in another organization, former leaders, and the permissions held back.
- All 125 other scenario files in the runner's list passed one by one, in order, on one database. Only `roles_created_when_needed.sql` expected something else: it lists each role's permissions, and now lists the new ones. Two files accept only the shared test database, so copies with the database name changed were run.
- The migration was applied once over roles that already existed, and refused a second time.
- Web and API unit tests and type checks passed.
- The integration tests were read for an administrator or a site leader who is refused. None of those refusals depends on a permission given here, so none was changed.
- The API integration suite passed on a separate disposable PostgreSQL server: 137 tests, none failed or skipped. The full scenario runner, with its concurrency checks, passed there too.
- `organization-structure.test.ts` now sends real requests as a new administrator and a new site leader, who hold no other role. It covers the catalog, admissions, attendance, diplomas, conferences, events, uploads, prices and gradebook items. The leader is refused prices, a second site and another organization, and sees no invoices. Both are refused health records.
- **The browser suite has not been run.**
- `docs:check` reports the next migration number in `STATE.json`, which the coordinator updates.

## Remaining work

- Run the browser suite, and look at the pages as a site leader.
- Decide whether an administrator or a leader may be given access to one learner's grades without the teacher role.
- A person who asks for an age exception can also approve it, if they lead. This was already so for administrators.
- Money for site leaders needs checks that know the site.
- Release the API and web before applying `0278`.

## References

- [Identity and organizations](../../../product/IDENTITY-AND-ORGANIZATIONS.md)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Screens for missing features](2026-12-30-screens-for-missing-features.md)
