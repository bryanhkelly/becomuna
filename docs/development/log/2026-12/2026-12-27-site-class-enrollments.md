# Staff see their site's enrollments

Date: 2026-12-27 UTC. Product owner directed.

The product owner asked on December 27 to show staff their site's enrollments. The Enrollment page's first table listed only the reader's own classes and those of learners they support, so it was empty for most staff.

## Meaningful changes

- Migration `0215-site-class-enrollments` adds one read, `becomuna_auth.staff_class_enrollments`. It answers the staff who already find an organization's learners in People (0208): those who manage the organization or write enrollment, at the operation or at a site it runs. Everyone else is refused.
- `GET /api/v1/organizations/{organizationId}/class-enrollments` returns the learner, class, program, status and credit type by name, current enrollments first, a page at a time. The operation or site the reader works in narrows it. A site leaves out programs offered only at other sites and keeps programs with no site.
- The Enrollment page uses that list for staff acting as themselves. Families and learners keep their own list.

## Verification

- `scenarios/site_class_enrollments.sql`: registrar, administrator and site leader read the list, in order and across pages; another site's leader, a teacher, staff of another organization and a learner are refused.
- `programs-enrollment.test.ts` reads the route as staff and as an applicant. A site leader's role names a site and no operation, which the browser regression found; the route is therefore scoped to the organization.
- The browser regression opens the page as registrar and as site leader and finds the enrolled learner by name at 390 and 1440 pixels.

## Remaining work

- 0215 is not applied to primary. It follows 0210 to 0214 and must be applied before the API that reads it is released.

## References

- [Enrollment page wording](2026-12-27-enrollment-page-wording.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
