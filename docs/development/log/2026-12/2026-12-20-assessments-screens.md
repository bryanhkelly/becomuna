# December 20, 2026 — Assessment authoring and administration screens

The product owner asked for web screens for API operations with no web consumer, without API or database changes, aligned to the Brentwood reference application and CAN OS, as one product rather than separate screens. This slice covers the fixed-assessment lifecycle on branch `claude/ui-assessments`, cut from main `9a1c44a0`.

## Meaningful changes

- The staff Class workspace (`/teaching/classes/:classId`) has an **Assessments** view (`?view=assessments`) for teachers, instructors and graders. It follows the Brentwood reference lifecycle (`assessment-workflow.tsx`): author items, publish item versions, author and publish the assessment form, create and open a Class administration, appoint scorers and grant learner access. A summary names the next step, purpose, access grant, scorers and result review.
- Item authoring uses Brentwood `QuestionnaireAuthoring` with preview, answer key, evaluation criteria and per-item maximum points. Each question is authored with its own retry key, so an ambiguous retry of an unchanged item does not create a duplicate. Editing an authored question authors it again as a new item. Authoring is shown only with the `write_catalog` capability, the same organization permission the database checks.
- The assessment form is composed from the published item versions by name and records `configuration.title`, which the gradebook uses for the adopted item's title. Publishing warns that the version becomes immutable and does not open an administration, grant access or record a grade (CAN OS wording).
- Administration, scorer and access forms use the existing `OperationForm`, `loadedRecordField` and date-time conventions. Learners are chosen from the Class roster by name. Scorers are chosen by name and responsibility from the organization role assignments. Each appointment links to its scoring assignment.
- Records link both ways. A scoring link carries `?classId=`, so the scoring page returns to the Class Assessments view. The teacher can copy a learner assessment link that opens the learner Class **Assessment** view with the administration filled in.
- The assessment scoring page shows **Result governance** below scoring, following the reference: the reviewer records an accept, return or reject decision under one of their own active role assignments (a reason is required to return or reject). After an accepted review, they can adopt the result into the gradebook, then open the Class gradebook to release it. The Class Assessments view offers the same governance for a result reference from another scorer.
- Pure rules: `lib/assessment-authoring.ts` (item bodies, kinds, readiness, lifecycle stage) and `lib/assessment-governance.ts` (review reason, responsibility options, links), tested in `apps/web/tests/assessment-authoring.test.ts`.

Operations now used by the web: `authorAssessmentItem`, `publishAssessmentItem`, `authorAssessmentForm`, `publishAssessmentForm`, `createAssessmentAdministration`, `openAssessmentAdministration`, `appointAssessmentScorer`, `grantAssessmentAccess`, `reviewAssessmentResult`, `adoptAssessmentResultIntoGradebook`. The new screens also read `getClassRoster` and `listRoleAssignments`.

## Verification

- `npx tsc -p tsconfig.json --noEmit` (apps/web), `npx eslint apps/web --max-warnings 0` and `npx prettier --check apps/web docs` pass.
- `npx tsx --test tests/assessment-authoring.test.ts tests/workspace-routes.test.tsx tests/navigation-model.test.ts tests/activity-route-policy.test.ts tests/navigation-cohesion.test.tsx tests/class-roster-panel.test.tsx`: 23 of 23 pass.
- `npm run architecture:check` (no new debt; 19 entries), `npm run brentwood:check`, `npm run brentwood:pages` and `npm run docs:check` pass.
- Browser regression and integration tests were not run: they use shared ports and a shared database.

## Remaining work

- There are no reads for item banks, items, assessments, administrations, scoring assignments or results. The workspace therefore shows only what was authored in the current visit, and continuing later needs the references from the receipts (item bank, published item version, published assessment version, result). Reads listing these records for a Class or organization would remove every typed reference.
- Learners cannot discover administrations open to them; they need the teacher's link. A learner read of open administrations and their grants is needed.
- Adoption asks for the current gradebook revision, 0 for a first adoption. The staff gradebook read does not relate rows to administrations or results.
- Scorers are not notified of an appointment, and learners are not notified of an access grant. Doing so needs server notifications.
- Role assignments come from the organization directory read. Teachers without directory access must ask an administrator.
- Item authoring could also be offered from the curriculum area once item banks are readable.
- Suggested browser scenario: as the synthetic teacher, open the teaching Class, choose **Assessments**, and confirm that the lifecycle summary, the administration form and Result governance render. With catalog authority, author one long-text item in the seeded practice bank (`00000000-0000-4000-8000-000000001210`, scenario `session_assessment_reporting`), publish it, compose and publish a form, create and open an assessed administration, grant the learner access, then copy the learner link and open it as the learner.

## References

- Brentwood reference: `/home/user/brentwood/apps/reference/assessment-workflow.tsx`, `assessment-operations.ts`, `assessment-state.ts`, `teaching.tsx`, `teaching-routes.tsx`.
- CAN OS (`e8a513c`): `src/routes/canonical.assessment-publications.tsx` (immutable publication confirmation), `src/routes/canonical.assessment-reviews.tsx` (independent review), `src/modules/learning/noncredit-assessment-access.server.ts`, `src/modules/learning/noncredit-assessment-review.server.ts`, `src/modules/classes/native-class-assessment-provision.server.ts`.
- Database rules: `packages/database/schema/forward/0011-ws04-learning.sql`.
