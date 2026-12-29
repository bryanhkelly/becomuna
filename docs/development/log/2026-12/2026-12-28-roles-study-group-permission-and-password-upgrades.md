# Roles that work when first given, study group permission and password upgrades

Date: 2026-12-28. Issues #70 and #93.

## Meaningful changes

- `0242-password-upgrade-group-policy-and-roles` (forward SQL and wrapper), after `0241-safety-staff-messages`.
- **Roles.** Several migrations gave permissions only to the roles that existed when they ran, and production creates a role when somebody is first given it. So on production no teacher could run a class session or a study group (`manage_delivery` did not exist there at all), and a registrar could not record attendance, conferences or academic records. `staff_role` now names every permission of a role. No class existed on production yet, so nobody had met this. The integration fixture added the missing permissions itself, which hid it; `scenarios/roles_created_when_needed.sql` starts from no permissions and fails if a role is short of one.
- **Finance.** `read_finance` and `write_finance` were checked throughout and belonged to no role anybody could be given, so billing, sales and payouts opened to nobody on production. A manager of the whole organization now gives a finance role from a person's Access tab, for the organization or one program, to an adult, with a record of who gave it. It cannot be sent in an invitation.
- **Study groups.** A child joins only with a guardian's consent under a participation policy, and nothing could create one. An organization manager now publishes one on the class page, whether or not they teach the class. Active groups without a policy take it up, and later groups start with it. A group that already has a policy keeps it, because its guardians agreed to that one.
- **Passwords.** A password stored under the earlier scrypt setting moves to the current one at the next successful sign-in. A wrong password changes nothing, two sign-ins at once both succeed, and a failed upgrade never stops a sign-in.

Safeguarding, health and support permissions stay with the separate roles 0230 made, and are not returned to registrars.

## Verification

- `scenarios/roles_created_when_needed.sql` and every other database scenario passed, and the compiled schema matches the migrated one.
- All 50 API integration files passed, among them a new study group journey: a teacher is given the role through the API, invites a child, a manager who does not teach the class publishes the policy, the guardian agrees, the child joins, attendance is taken and corrected, and withdrawing the permission closes the group to the child at once.
- The whole browser regression passed (195 page checks), with a manager publishing the policy from the class page.
- Study group operations without an accepted request: none left.

## Remaining work

- Not applied to primary yet. It is release first; the product owner authorized applying it once the release is live. It gives existing teachers and registrars permissions they lack today.
- The `reporting_*` permissions still have no role anybody can be given.
- Somebody whose only role is finance is not listed as staff in Messages yet; 0241 lists the safety roles only.
- Guardians see a policy's name, not its text.

## References

- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Operation evidence](2026-12-28-accessibility-and-operation-evidence.md)
