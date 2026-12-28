# Program sites, seats by grade, requests, lesson writing and captions

Date: 2026-12-28. Product-owner directed: "continue the work and fully complete it", then "skip the full verify, checks and tests and merge and migrate", after the list of admissions, enrollment, learning and teaching gaps against CAN OS (`e8a513c`). Capability `CAP-005`.

Status: **implemented and checked on disposable databases. `0234-program-sites-and-requests` is on primary since 2026-12-28 09:12 UTC. The product owner directed the merge to main without waiting for CI. Both CI jobs later passed on `9625322d`, which the live API has run since 2026-12-28 10:52 UTC.**

## Meaningful changes

- **Schema** (`packages/database/schema/forward/0234-program-sites-and-requests.sql`): `admission_level_limits`, `learner_requests` and `lesson_teacher_guides`, with the functions that use them. None of the tables is open to the application role.
  - Staff who offer programs change the sites where an offered program runs. A site where its classes still meet cannot be left out.
  - Enrollment staff set seats for each grade. Once a grade is full, no further offer can be made for it, whichever command makes the offer. Lowering the number does not withdraw offers already made.
  - The application checklist is computed from what the application already holds; nothing new is stored.
  - A learner or guardian asks a teacher to look at a grade again, or asks a school to correct a record. One request on the same subject can be open at a time. An answer changes nothing by itself: staff correct the grade or record with the existing commands and then answer.
  - Lesson instructions and a teacher's guide are written while a course version is a draft. The guide is for those who teach the class and never reaches the learner.
  - A file for returned work that was reopened after its deadline is accepted. Before, the upload was refused although the work could be submitted.
- **API**: `/deployments/{id}/sites`, `/deployments/{id}/admission-levels`, `/applications/{id}/checklist`, `/curriculum/versions/{id}/lessons`, `/curriculum/lessons/{id}/content`, `/learner-requests` with its answer and withdrawal, the two request commands under `/learners/{id}`, and captions for a class and for a paired presentation. OpenAPI and SDK regenerated; only additions.
- **Web**: **Sites** and **Seats by grade** on an offered program; the checklist in the family's application and the school's review; **Ask about a grade** and **Questions about grades**; **Corrections** on the family's and learner's records and **Corrections asked for** on the registrar's page; **Write lessons** on a curriculum version and **Lesson guides** on a class; captions on classroom video; **Invite families** in People, which sends each line of a pasted list through the existing invitation command.
- An assignment names its own operation, so a learner who is enrolled without a role can attach files.

## Limitations

- Nobody is notified of a request or an answer. They are read on the page.
- **Invite families** sends no email. The sender copies each message with its private code. A person who is already on record is listed and not invited.
- A class session blocks leaving out its site only through its room. A session with no room does not.
- Captions show only for videos whose file was loaded with a caption file.
- Rubrics belong to `WS-GRADEBOOK`. The native lesson lifecycle belongs to `WS-KNOWLEDGE-TO-PRODUCT`. Transcript and diploma files and graduation requirements need a separate owner assignment.

## Verification

- `program-sites-and-requests.test.ts` runs the API as `becomuna_api_runtime`: sites, seats, the checklist, a correction asked and answered with outsiders refused, and lesson content fixed once approved. `gradebook.test.ts`, `learning-journeys.test.ts` and `instruction-delivery.test.ts` cover grade review, the reopened file and captions. They passed.
- The database scenarios passed, with a new one for a site where a class meets, and a fresh and an upgraded catalog matched. Both ran while the migration was registered under a temporary number in a copy.
- The owner stopped the full integration run: at least 22 tests of one of its three groups had passed and no test had failed.
- Primary (Neon project `bitter-shadow-86164679`) received it as one guarded statement: the runner's lock, `0233` as the last ledger row with its checksums, the artifact's SHA-256, then the artifact and its ledger row together. The same statement was rehearsed on a disposable database at `0233`. A read showed 234 rows, model `107b1301ae2ca1b857295c428c73f3b323ffbd61fb61c2a8cb3c010622d87a32`, schema `a663e5baa33607611167c2bdd12c0177486e2a42a836f8248201fdfec76f6636`, and no access to the new tables for `becomuna_app`.
- On `cdf403ff`, `browser-regression` failed in the new journey: it chose an option by a name the page does not use. Running it locally found a second wrong name in the test and one fault in the page, which offered **Copy all messages** before every invitation was done. With both corrected, the full browser regression passed locally on the production build: 10 personas and 193 persona-route checks, covering corrections, sites, seats by grade and family invitations.
- `verify` failed on `cdf403ff` because the caption route for a paired display had no declared access exception. `9625322d` declares it, and `verify` and `browser-regression` passed there.
- The live API reported `9625322d`, healthy and ready, and its new routes answered.
- **Not run:** browser checks of grade review, lesson writing, lesson guides, the application checklist and captions.

## Remaining work

- Open the new pages with a signed-in production account.

## References

- [Migration](../../../../packages/database/schema/forward/0234-program-sites-and-requests.sql)
- [Scenario](../../../../packages/database/schema/scenarios/program_sites_and_requests.sql)
- [Program routes](../../../../apps/api/src/modules/programs/program-support-routes.ts)
- [Request routes](../../../../apps/api/src/modules/learning/learner-request-routes.ts)
- [Lesson routes](../../../../apps/api/src/modules/programs/lesson-content-routes.ts)
- [Integration test](../../../../apps/api/tests/integration/program-sites-and-requests.test.ts)
- [Browser journey](../../../../scripts/program-settings-browser-journey.mjs)
