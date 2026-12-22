# Review fixes: requirements loop, Discover, public program page, failure reporting

Date: 2026-12-22. Product owner asked for review items 1-4, 10 and 11, worked on main.

## Meaningful changes

- **Learning requirements follow enrollments and outcomes (0175, candidate).** A December 15 checksum correction reduced forward 0087 and 0090 to a comment, so `provision_learning_requirements_for_enrollment` never reached a database. The registrar's provision command (`POST /api/v1/enrollments/{enrollmentId}/learning-requirement-provisions`) fails on primary, enrolling assigns nothing, and class completions and finalized grades meet no requirement. `packages/database/schema/candidates/learning-requirement-automation-0175.sql` restores the helper, adds an `AFTER INSERT` trigger on `enrollments` (pending or active) and one on `class_outcomes` (current), and backfills existing rows. Triggers are used instead of replacing `ensure_program_enrollment`, `record_class_completion` and `finalize_teacher_period_grade`, so every enrollment and outcome path is covered. `scenarios/learning_requirement_automation.sql` proves provisioning, idempotence, withdrawn enrollments, matching and non-current outcomes, and execute privileges.
- **Discover lists programs again.** It filtered on status `published`, which programs never have; it now lists `active` programs.
- **Public program page.** `/public/programs/{programId}` renders the live page from `getPublicProgramPage`, without signing in: headline, summary, highlights, dates, schedule, delivery, ages, price, sections, questions, refund terms and a share link. It follows the partner-branded public event page (exempt in `page-compositions.json`; Brentwood has no public program page export). Program Studio's "Put the page live" step shows the address once the page is live.
- **"Stay signed in" failures are reported.** A failed extension shows a Brentwood danger toast telling the person to save their work, instead of being swallowed while the countdown runs on.
- **Readback promises returned.** Nine mutation callbacks discarded their refresh with `void`; they now return it, so a failed reread reaches the mutation's `refreshError` (attendance, curriculum purchases, recruitment, three report card forms, learner presence, classroom media controls and assisted response). The two classroom controls say when the command was confirmed but the session could not be reloaded.
- **Swallowed reads reported.** Outcome choices on a learner's program enrollment name the classes whose outcomes could not be read; My Learning marks itself partial when class placements could not be read. Aborted reads still throw.

## Verification

- Candidate 0175 applied in one transaction on Neon branch `br-small-silence-beqfulxk`, a copy of primary at LSN `0/1B556578`: functions, both triggers and backfill created without error; `becomuna_app` and `public` cannot execute the new functions. Primary was not changed.
- `migrations:check` (173), `compile_schema.py --check` (`ac1827284e5b`), `brentwood:pages`, web typecheck, `eslint apps/web/src --max-warnings 0`, web tests 371/371, Prettier on changed files.

## Remaining work

- Register 0175 once `0174-native-meeting-recording` is registered on main: write `forward/0175-learning-requirement-automation.sql` including the candidate, the wrapper guarding 0174, the manifest entry, the two triggers in `verify_schema.py` and the scenario in `run_scenarios.py`. The scenario has not run yet.
- Applying 0175 to primary needs separate owner authorization. It only adds, so it may precede an API release.
- Item 11, decisions for the owner rather than code: `curriculum-command-service.ts` is a staged, unactivated component with closure SQL (`closure/curriculum-plan-scaffold-*.sql`), not dead code, and is kept. Study group posts (`listStudyGroupPosts`, `createStudyGroupPost`, `hideStudyGroupPost`) duplicate the study group conversation the web already runs on internal messages; one of the two should be retired. Benefit balances, subscriptions, workspace calendar, external resources and launch qualification operations have no web consumer and no Brentwood page; each needs a Brentwood page before it can be wired.
- Returning readback promises through `onChanged` in reporting governance is not done.

## References

- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Primary application of 0165-0171](2026-12-22-primary-0165-0171.md)
