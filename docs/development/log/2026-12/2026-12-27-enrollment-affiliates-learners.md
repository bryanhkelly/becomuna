# December 27 — Enrollment affiliates learners

Date: 2026-12-27. Product-owner directed ("Yes, build it with enrollment making learners affiliated"). Enrolling someone never gave them a role, and only a role put a person in the organization's People or gave them a record to open. So a learner could be on a class roster and be missing from both. One migration is allocated on the branch and is not applied to primary. The work is on a branch for review and is not merged.

## Meaningful changes

- Enrollment itself is the affiliation. No role is granted and nothing is copied, so learners who are already enrolled are covered and nothing can fall out of step. (`0208-enrolled-learner-affiliation`)
- Registrars, organization administrators and the leaders of a site that runs the learner's program find enrolled learners in People, its counts and search, and open their records. Partner administrators, teachers, leaders of other sites and other organizations gain nothing.
- A learner whose enrollments have all ended is former: left out of the usual list and search, listed under Former learners, and their record still opens. Applicants are not affiliated.
- Each organization sees only its own enrollments for a learner who belongs to several.
- The record says Enrolled or Former learner, and a People row says Learner, when no role says so already.
- Names on attendance, requests, rosters, prospects and relationships open that record. The name lookup and the person picker now read the person directory; the list they used holds role assignments only.

## Limitations

- Enrollment opens reading only. Contact details, the account, signing someone out, roles, offboarding and granting a guardian still need a role in the organization that the actor manages, because a learner may also belong elsewhere.
- A program belongs to an operation, not to one site. Where one operation runs several sites, the leader of each sees all of that operation's learners.
- Names are looked up from the first 990 current and 990 former people. Beyond that a name on a list stays text; the record still opens from People.

## Verification

On Node 22 and PostgreSQL 16. The project pins Node 24 and CI uses PostgreSQL 18; CI has not run on this branch.

- `scenarios/enrolled_learner_affiliation.sql` proves who finds and opens a learner (registrar, administrator, leader of the site) and who does not (leader of another site, partner, teacher, another organization), that applicants stay out, that former learners are listed only when asked for, that counts match the lists, and that enrollment never opens the account or contact details. All database scenarios and the reporting scenarios pass.
- Web 481, API 406 and SDK 75 tests pass, with typecheck, lint, formatting, contracts, SDK, architecture, Brentwood, migration and documentation checks.
- API integration: `organization-journeys` (16), `reference-workflows` (25), `programs-enrollment`, `communications-journeys` and `phase02-closure` pass. The other integration files were not run.
- The full browser regression passes: 10 personas, 74 destinations, 230 checks. A registrar now opens the record of a learner who holds no role from an absence notice and finds them in People. The Former learners view is covered by the scenario and unit tests, not in the browser. One run before it missed the message after a teacher released a grade. That was a defect in the page, fixed the same day.

## Remaining work

- 0206 to 0209 are applied to primary ([log](2026-12-27-primary-0206-0209.md)). Confirm the API release that reads their columns.
- Guardians for these learners were allowed next; see [Guardians for enrolled learners](2026-12-27-guardians-for-enrolled-learners.md).

## References

- [Enrolled learner affiliation](../../../../packages/database/schema/forward/0208-enrolled-learner-affiliation.sql)
- [Who may see a learner](../../../../packages/database/schema/scenarios/enrolled_learner_affiliation.sql)
- [Migration register](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Placement map](../../intake/product-cohesion/PLACEMENT-MAP.md)
