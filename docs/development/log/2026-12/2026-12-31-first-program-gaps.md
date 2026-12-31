# The first program without gaps

Date: 2026-12-31. Closes what the walk through the first program had left open, and proves that Becomuna can own the five community courses and license them to South Hayward Community University (SHCU). All people were synthetic. Nothing was done in production.

## Meaningful changes

- An organization offers its own course for free from the Publisher hub, without a second organization, and a school uses a licensed course in a class from the Marketplace. Before, no screen could put a course in an offer, a second organization was required, and a school had no screen to use what it had licensed. A database built from the migrations alone had no currency, so no price could be set; `0313` adds USD when it is missing.
- Registration, program and public pages show when and where a class meets. The street address shows only after joining.
- An award's dates are the days at its school, everywhere.
- A practice quiz with fixed answers shows its score as soon as it is handed in.
- Publishing a certificate issues it to everyone who has already finished; the draft says so before it is published. For a certificate published before `0313`, staff still issue it by hand to those who finished earlier.
- Learners can finish their work for fourteen days after a class ends. In classes with a learner under 18, messages and discussions close on the last day, as before.
- `shcu-production-setup.mjs --approve` finds the website and its revision by their content. The ids and the document of the review are optional.
- Cancelling a session asks first, on the class page, under Class dates and in a study group.
- Staff who may read or correct an attendance read why somebody was away.
- Migration `0313-first-program`: ten functions and a trigger added, eight functions replaced with the same signatures, no stored row changed. Release first.

## Verification

- `community-courses.test.ts` imports and publishes all five packages, and takes one adult through a class of one of them: public page, registration, planned sessions, practice quiz, completion, certificate, public check, and study after the last day.
- `curriculum-own-license.test.ts`, `session-attendance-roles.test.ts` `shcu-setup.test.ts`, `credential-verification.test.ts` and `program-pathways.test.ts` against PostgreSQL 16, and the scenario `after_the_last_day.sql`.
- The license route was walked in the browser on a production build, with one person as administrator of both organizations: operation, import, review, publication, free offer, order, license, use in a class, six dates from the plan. The leader's role and place on the staff were given through the API. The leader then opened a staff file, and a learner registered and was refused that file.
- Email went to a local outbox, files to a local folder, and the malware scanner was a stand-in.
- The container had a different build of Chromium than the pinned Playwright asks for, so certificates were rendered with the build it had.
- The browser regression suite was changed for the new words and the new question, and not run.

## Remaining work

- Someone who joins the staff of a class after its sessions have dates is not on those sessions. Adding them would let more people see the attendance of learners under 18, so it waits for a decision. Until then, assign the leader before setting the dates.
- One meeting link for a whole class, and a plan for a course written by hand, are not built.
- An organization cannot sell its own course for a price without a distributor.
- `/curriculum/new` in Brentwood says that authors cannot approve their own work; for an imported course the product allows it.

## References

- [The first program from start to finish](2026-12-31-first-program-from-start-to-finish.md)
- [Partnerships and marketplace](../../../product/PARTNERSHIPS-AND-MARKETPLACE.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
