# December 20, 2026 — Student support referral and support plan screens

Branch `claude/ui-support`, cut from main `9a1c44a0`. Web only: no API, database or generated-artifact changes.

## Meaningful changes

- **One learner support view, shown in two places.** `components/student-support/learner-support.tsx` shows one learner's support referrals, support plans and plan actions. It appears in:
  - a new **Support** tab on the person record, shown for learners when the workspace has an operation and student support authority;
  - Restricted services at `/student-services/support?person=` (optionally `&plan=`).

  Referrals and plans link to each other in both directions: a referral names its plan, and a plan names the referral it answers.

- **Referral lifecycle.** Coordinators accept or decline open referrals. They start support on an accepted referral by linking an active plan they own, or by creating a plan and linking it in one form. The link's retry key follows the plan draft, so a retry does not create a second plan. Coordinators then mark the referral completed once its plan is complete, and close it. Each state shows the next step, worded as CAN OS words it.
- **Support plan lifecycle.** The plan owner adds actions (with an optional due date) and starts, completes or cancels them. They complete the plan once at least one action is complete and none is open. Completion is offered only when the full action list has loaded. After that, the owner closes the plan.
- **Support caseload.** `/student-services/support` lists the referrals the coordinator may work, through the `DirectoryPage` page export. Views (needs action, waiting for triage, accepted, in progress, finished, all) are kept in the address. The list can be searched by learner name or reason. Each learner's name opens their support. A referral form for any enrolled learner sits below the list. The route sits under the Restricted services navigation destination; no new navigation item was added, because the Brentwood reference has none.
- **Teachers refer from student care.** The staff student care page for a class participant now offers **Refer for support** with the class as context, so the server checks the teacher's class relationship. Coordinators get the same form from a session participant, with no class.
- **Safety report receipts.** Reporters can check a report receipt from personal student care (learner and family) and from staff student care. The check reads `GET /safeguarding-reports/{reportId}/receipt`.
- **Support plans link to the learner's support.**
  - Support plan records in student care and in the Restricted services record lookup now open the learner's support at that plan. `lib/student-care.ts` `careRecordHref` makes that decision for both pages.
  - `student-care-page.tsx` grew by one line, and all new work lives in new components.
- Operations now used by the web app:
  - `submitStudentSupportReferral`
  - `listStudentSupportReferrals`
  - `advanceStudentSupportReferral`
  - `advanceStudentSupportPlan`
  - `listStudentSupportActions`
  - `createStudentSupportAction`
  - `advanceStudentSupportAction`
  - `readSafeguardingReceipt`

## Verification

- `npx tsc -p apps/web/tsconfig.json --noEmit` passed.
- `npx eslint apps/web --max-warnings 0` passed.
- `npx prettier --check apps/web docs` passed.
- `npx tsx --test` passed for:
  - `tests/student-support.test.ts` (new);
  - `tests/person-record.test.ts` (new case);
  - `tests/student-care.test.ts`;
  - `tests/navigation-model.test.ts`;
  - `tests/navigation-cohesion.test.tsx`;
  - `tests/workspace-routes.test.tsx`;
  - `tests/activity-route-policy.test.ts`.
- `npm run architecture:check` passed: 19 debt entries, unchanged.
- `npm run brentwood:check` passed.
- `npm run brentwood:pages` passed.
- `npm run docs:check` passed.
- The browser regression was not run, because it uses shared ports and a shared database. No seeded persona holds `write_student_support`.

## Remaining work

- Browser scenario to add once a seeded persona has student support authority:
  1. A teacher refers a learner from class student care.
  2. The coordinator accepts the referral in the caseload.
  3. The coordinator creates a plan and starts support from the learner's support.
  4. The coordinator adds an action, then starts and completes it.
  5. The coordinator completes and closes the plan.
  6. The coordinator marks the referral completed and closes it.
  7. The learner sees the plan state in Student care.
- API gaps, unchanged here:
  - Plans can only be read one learner at a time, through `restricted-student-records`. There is no operation-wide plan list, and the read does not return a plan's owner or creation time. A non-owner therefore learns that they cannot manage a plan's actions only when the server refuses.
  - Referrals carry no class, referrer or creation time, so the caseload cannot sort by age or show who referred.
  - The referral list requires `write_student_support`, and teachers cannot read back the referrals they made.
  - Referral and plan changes send no notifications, so coordinators learn of new referrals only from the caseload.
  - Learners and guardians do not see referrals.
- Brentwood:
  - `StudentServicesPage` has no slot for a link to the support caseload. It is reached from the person record Support tab, plan record links and the Restricted services navigation destination's route ownership.
  - A dedicated support workspace page export would replace the `DirectoryPage` composition.

## References

- CAN OS (`e8a513c`):
  - `src/routes/student.support.tsx`: caseload, next-step wording, teacher referral form, plan creation on an accepted referral;
  - `src/routes/support.tsx`;
  - `src/modules/support/support-referrals.functions.ts`: role scoping, stages;
  - `src/components/safeguarding/safeguarding-reporter.tsx`.
- Brentwood reference:
  - `apps/reference/student-care.tsx`;
  - `apps/reference/learner-support-routes.tsx`;
  - `apps/reference/workspace-navigation.ts` (Student services and Safeguarding destinations only);
  - `apps/reference/guidance.tsx`;
  - `apps/reference/record-access.ts`.
- Server rules: `packages/database/schema/forward/0050-student-care-operations.sql`.
