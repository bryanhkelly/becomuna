# Enrollment page: plain wording and names

Date: 2026-12-27 UTC. Product owner directed.

## Meaningful changes

- The web app pins a local pack of Brentwood `8549c2170e70c2736f06032063b09bacde53155d`, one commit ahead of the previous Brentwood main. It rewrites the titles, descriptions, labels and buttons of `EnrollmentOperationsPage` in plain words.
- The class enrollments table names the learner, class and site program, with a readable status and credit type. It showed record ids. The names come from the person's own program enrollments and current classes, so no API or database change was needed. A class that is no longer current reads "Class in" its program.
- Enrolling from a held seat asks for the held seat only. The seat already names its learner. The admission offer and the approval to repeat are chosen by name there too; they were the last typed references on the page.
- The admissions queue and review use readable states and plainer labels.
- Record pickers and organization funding say "site program", as the rest of the app does.

## Verification

- Unit tests cover the names, the fallback for a past class, and that an id is never shown for a missing name.
- The browser regression holds a seat and enrolls from it by name as the registrar, checks that the page shows no id or technical term, and reads a child's enrollment by name as the guardian.
- Exact-revision CI is the acceptance gate; this entry does not claim its result.

## Remaining work

- Brentwood `8549c217` is on the branch `claude/enrollment-page-wording`. It must reach Brentwood main before this pin reaches Becomuna main.
- `GET /api/v1/enrollments` returns the enrollments of the signed-in person and the learners they support, so staff do not see their site's enrollments in this table.

## References

- [Brentwood dependency evidence](../../../setup/brentwood-dependency.md)
- [Product cohesion](../../work/PRODUCT-COHESION.md)
