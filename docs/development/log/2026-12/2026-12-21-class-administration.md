# Class administration on /classes — 2026-12-21

## Scope

Owner-directed: the People pattern (start rail, summary drawer, one primary New command) applied to classes as class administration for site leaders and registrars who manage many classes. Learners keep the class cards. Brentwood designed the contract first (`ff35d11` on Brentwood main: `ClassDirectoryPage` rail, enrollment and tag columns, `create.presentation: "drawer"`, and the new `ClassInspector`).

## Meaningful changes

- Promoted the Brentwood archive built from clean `ff35d1181662bbc3237c713c1ce2fef3d0fc3b15` (package smoke passed at 320 and 1280; `apps/web/vendor`, approved pin and lockfile integrity updated). The only other change since the previous pin `db5182d` is Brentwood `79273f2` (catalog card component boundaries).
- **`/classes`** (`classes.tsx`) is titled "Class administration":
  - A start rail of views: all classes, each authoritative Class state, and each program offering, with counts.
  - Search over the loaded classes by title and program offering.
  - Columns: enrollment, delivery, sessions, credit policy and program offering. Enrollment comes from each Class's registration projection (occupied and capacity). A Class whose registration read is denied or fails shows no enrollment rather than zero.
  - Opening a class shows a `ClassInspector` in a "Class summary" drawer: delivery, sessions, first and last scheduled session, registration window state, policy, seats, the first four roster entries (omitted when the roster read is not authorized), Message learners, Enroll learners and Open class.
  - New class is the header's primary command and opens the existing creation form in a drawer. `/classes?deployment=…&create=1` opens it directly; the deployment record's "Create class" uses that link.
- The Messages column moved into the summary drawer.

## Not shown, by design

- Tags, favorites and lists: the tag-assignment API covers organizations, operations, sites and networks, not Classes. The Brentwood contract supports class tags for when a projection exists.
- Instructor: there is no read of a Class's teaching staff (only `POST /classes/{classId}/staff-assignments`). The Brentwood `instructor` column is ready for it.
- Waitlist counts: the registration projection reports occupied, held and remaining seats, not a waitlist.

## Verification

Local, Node 24.24.0: web typecheck, full lint, format, `docs:check`, `docs:test`, `brentwood:check`, `brentwood:test`, installed `brentwood:audit` and `brentwood:pages`, web tests (337 passed) and the production web build. `architecture:check` needs full history and was not run locally. Canonical `verify` and `browser-regression` run on `verify/class-administration` before main.

## Remaining work

- Projections for Class tags, teaching staff and waitlists, if the owner wants those columns.
- Registration is read once per Class for the enrollment column; a list projection with seats would replace those reads at scale.
- Independent acceptance of the integrated revision.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Page compositions](../../../../apps/web/page-compositions.json)
