# Migration-free learning work and navigation quick wins

Owner-directed slice, based on main at `c57123a35135f6e84a43cc473796aa7359fe4518`. No schema, migration, database grants, OpenAPI, SDK contract, dependency or Brentwood artifact changes.

## Meaningful changes

- Learner assignment index shows submitted, needs-submission and unknown states using the actual authorized submission history. Outstanding work sorts first and then by date. Class reads are initially bounded to ten classes.
- Active learner cards deep-link into curriculum, which selects the next incomplete authorized activity. Released-grade and class-session notifications target the corresponding class tabs; guardian-specific destinations are unchanged.
- Staff home and Gradebook show a bounded authorized review/release queue, linked to the exact returned submission ID. Class Gradebook filters by learner/assignment and release status. Existing score/release authority and explicit release confirmation are unchanged.
- Directory links preserve filter/page context on return within the same organization.
- Learner class registration/progress remain the access gate; curriculum and schedule load independently on demand. Curriculum readback also refreshes progress after activity commands.
- Submission uses the shared SDK mutation lifecycle. An unchanged retry keeps its key, including upload declaration; a verified upload is reused and successful submission is not invalidated by failed refresh. File selection and text are disabled while in flight; resource URL preparation failures display an error instead of a rejected event handler.
- Render becomuna API auto-deploy changed from On Commit to After CI Checks Pass, verified via service readback. Readiness path remains `/api/v1/health/ready`. No manual deploy or production migration requested.

## Verification

Local web typecheck and 233 web tests passed (Node 24.24.0, npm 11.21.3; CI uses repository pins). Tests used `node --import tsx --test` because direct tsx CLI IPC is denied in this sandbox. Includes notification routing regression. Exact canonical CI and browser regression must pass before integration. No production learners or teachers were used.

## Remaining work

The queues are not an exhaustive absence/regrading determination: the learner projection identifies submissions by assignment, and the staff projection can identify new ungraded heads and exact releasable revisions, not all possible later attempts/corrections. Review remaining classes in their assignment workspaces. Further pagination and server-side filter capability are separate work. Signed resource links expire and can be prepared again. No independent migration allocation.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [API development standards](../../../api/foundation/DEVELOPMENT-STANDARDS.md)
