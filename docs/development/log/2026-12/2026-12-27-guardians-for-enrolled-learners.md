# December 27 — Guardians for enrolled learners

Date: 2026-12-27. Product-owner directed ("Yes to both, bring main in and allow adding guardians"). Main is merged into the branch `claude/cohesion-ux-fixes`, and a guardian can be added for a learner who is enrolled without a role. One migration is allocated on the branch and is not applied to primary. The branch is not merged to main.

## Meaningful changes

- Administrators, and the leaders of a site that runs the learner's program, may add a guardian for a currently enrolled learner. Registrars, teachers, partners, leaders of other sites and other organizations may not. A learner with a role works as before. (`0209-enrolled-learner-guardians`)
- `GET /api/v1/organizations/{organizationId}/guardian-choices` lists who may be named: the people the reader already sees in People, and guardians of the operations they lead or of their current learners. A guardian's role is never held at a site, so a site leader could otherwise name nobody. For a learner without a role the command refuses anyone else.
- The learner's record offers the form only where the command would accept it, from the same check (`canAddGuardian`). The form is in plain words and shows no IDs.
- Main's combined pages are kept. Work queue items open the exact class change in Enrollment and the exact transfer on the student's record. The names, icons, dates and wording of this branch were moved onto them.
- Operations lists school administration, now with School year, so a site's own settings no longer repeat it. Purchasing is under Marketplace.
- The branch's migrations are renumbered 0206 to 0209, after `0205-marketplace-for-sites`.

## Fixes found on the way

- Saving or releasing a grade, and adding an offering, showed a message that disappeared as soon as the page refreshed. Both now stay. The grade message names the learner, not an ID.

## Limitations

- A guardian's authority belongs to the learner, not to one organization, so it also applies where the learner is enrolled elsewhere. That was already so for learners with roles.
- Only the person who added a guardian can revoke it. That is unchanged.
- A site leader cannot invite a new guardian into People, because the guardian role is given for an organization or operation. An administrator adds the person first.

## Verification

On Node 22 and PostgreSQL 16. The project pins Node 24 and CI uses PostgreSQL 18; CI has not run on this branch.

- `scenarios/enrolled_learner_guardians.sql` proves who may add a guardian and who may not, that former learners and applicants are refused, that a stranger cannot be named, who each reader is offered, and that the record's offer matches the command. All database scenarios and the reporting scenarios pass.
- Web 490, API 406 and SDK 75 tests pass, with typecheck, lint, contracts, SDK, architecture, Brentwood, migration and documentation checks.
- API integration: `organization-journeys` (16), `reference-workflows` (25), `programs-enrollment`, `communications-journeys`, `launch-workflows` and `phase02-closure` pass. The other integration files were not run.
- The full browser regression passes on the merged code: 10 personas, 67 destinations, 224 checks. A site leader adds and revokes a guardian for a learner without a role, and a registrar is not offered it.

## Remaining work

- 0206 to 0209 are applied to primary ([log](2026-12-27-primary-0206-0209.md)). Confirm the API release that reads their columns.
- The Enrollment page still asks for typed IDs and has technical wording in several forms ([log](2026-12-27-programs-enrollment-records.md)).

## References

- [Guardian rules](../../../../packages/database/schema/forward/0209-enrolled-learner-guardians.sql)
- [Who may add one](../../../../packages/database/schema/scenarios/enrolled_learner_guardians.sql)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Placement map](../../intake/product-cohesion/PLACEMENT-MAP.md)
