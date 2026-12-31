# Next things

A learner always gets the right next thing, and staff see everything that waits for them in one list.

## Meaningful changes

- **Exact quiz.** My Learning, notices, teachers' links and the work list open one quiz by its own address. A started quiz opens with its saved answers. A quiz is never started by opening a link, because that can use up the only attempt. A closed quiz says so and links to grades.
- **Where you stopped.** My Learning goes on with a started quiz when that was the last thing the learner did.
- **What cannot wait.** Work that is overdue, sent back or due today is named with a link above the other sections of My Learning.
- **True totals.** Work, sessions and awards are counted over everything, not over the first 100 classes and awards. The page says when it shows only the latest certificates and badges.
- **Eighteen new kinds of waiting work.** Quizzes to take, seats held, quizzes to score, results to review or release, study group requests, learners to look at again, earlier learning, free seats to offer, people coming back, inquiries, attendance letters, age exceptions, reported messages, student services requests, staff qualifications, site documents, payment disputes and supplier earnings. Each is read from its own source, for the people who can finish it, and goes when it is done.
- **Private work stays private.** Health, support and custody requests are only counted, only for the people who already get their notices.
- **A returned result can be made final again.** The scoring page sends the revision it read, before it always sent 0. It names the returned attempt and the reason. When someone else changed the result meanwhile, nothing is saved, the page loads the newest scores and says so. The page now reads every answer, not only the first 99, in the order of the questions.
- **An accepted result can be added later.** The Assessments and Gradebook tabs of a class list what each result still needs: a review, a place in the gradebook, or a release. A result is added once, also after a retry or from another visit. An assessment grade had no release button anywhere; it has one now.
- **On the work list from the same source.** Accepted and not yet in the gradebook, and returned to be corrected.
- **No one sees more.** Class teachers could already choose a result to review by learner and title. Its points, the reason of a decision and finished results are shown only to someone who scores that assessment or may read that learner's grades.

Migration `0313-next-things` adds functions and replaces three with the same signatures. It adds no table and changes no row. It goes after the API and web release.

## Verification

- `scenarios/next_things.sql`: every new kind shows to the right person, not to others, and goes when done; totals with 121 classes and 130 awards; nobody can call the new functions directly. The complete scenario runner passes.
- `curriculum-planned-work.test.ts`: one quiz from the learner's list to the scorer, the reviewer and the release, and off each list, under the restricted role. `my-learning`, `family-tutoring`, `session-attendance` and `session-attendance-roles` pass.
- Web unit tests: the address and words of every kind, the quiz link, and the notice.
- Results: the scenario and `curriculum-planned-work.test.ts` go through release, return, correction, final again and release, with the learner reading 7 and then 8 points. Adding is repeated three times and makes one grade. A stale revision and an older result are refused with 409, a learner and a stranger get 404, and an anonymous request 401.
- The gradebook, curriculum plan, workspace, journey, prior learning and `reference-workflows` integration files pass. `reference-workflows` makes PDF files and needs a browser: it passed after the installed one was offered under the version Playwright expects.
- Production build in a browser at 390 and 1440 pixels, on its own database: My Learning, the quiz, the work list, scoring, and the Assessments and Gradebook tabs, through the same round, including two people on one result. No page scrolls sideways.
- The new API on a database at 0312: My Learning and the work list answer 200 for a learner, teacher, organizer and stranger before, during and after a quiz, and a quiz is scored, reviewed, added and released. The new kinds are missing there. The class results list answers 503.
- Not run: the full integration suite and the browser suite.

## Remaining work

- Between the release and 0313, results cannot be reviewed or added from the screens, which say to try again in a few minutes. Apply 0313 soon after the release.
- A teacher without access to a learner's grades reads "No learners to grade" in the Gradebook tab, although the class has learners. It should say that access is missing.
- On My Learning the to do list stays below the count cards. Moving it up needs a place in the Brentwood page.

## References

- [Learning and instruction](../../../product/LEARNING-AND-INSTRUCTION.md)
- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
