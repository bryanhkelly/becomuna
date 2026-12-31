# Next things

A learner always gets the right next thing, and staff see everything that waits for them in one list.

## Meaningful changes

- **Exact quiz.** My Learning, notices, teachers' links and the work list open one quiz by its own address. A started quiz opens with its saved answers. A quiz is never started by opening a link, because that can use up the only attempt. A closed quiz says so and links to grades.
- **Where you stopped.** My Learning goes on with a started quiz when that was the last thing the learner did.
- **What cannot wait.** Work that is overdue, sent back or due today is named with a link above the other sections of My Learning.
- **True totals.** Work, sessions and awards are counted over everything, not over the first 100 classes and awards. The page says when it shows only the latest certificates and badges.
- **Eighteen new kinds of waiting work.** Quizzes to take, seats held, quizzes to score, results to review or release, study group requests, learners to look at again, earlier learning, free seats to offer, people coming back, inquiries, attendance letters, age exceptions, reported messages, student services requests, staff qualifications, site documents, payment disputes and supplier earnings. Each is read from its own source, for the people who can finish it, and goes when it is done.
- **Private work stays private.** Health, support and custody requests are only counted, only for the people who already get their notices.

Migration `0313-next-things` adds functions and replaces two with the same signatures. It adds no table and changes no row. It goes after the API and web release.

## Verification

- `scenarios/next_things.sql`: every new kind shows to the right person, not to others, and goes when done; totals with 121 classes and 130 awards; nobody can call the new functions directly. The complete scenario runner passes.
- `curriculum-planned-work.test.ts`: one quiz from the learner's list to the scorer, the reviewer and the release, and off each list, under the restricted role. `my-learning`, `family-tutoring`, `session-attendance` and `session-attendance-roles` pass.
- Web unit tests: the address and words of every kind, the quiz link, and the notice.
- Not run: the full integration suite, the browser suite, and a look at the screens in a browser.

## Remaining work

- A result sent back in review cannot be made final again from the scoring page, so it is not on the list.
- An accepted result that was not added to the gradebook in the same visit cannot be picked again there, so it is not on the list.
- On My Learning the to do list stays below the count cards. Moving it up needs a place in the Brentwood page.

## References

- [Learning and instruction](../../../product/LEARNING-AND-INSTRUCTION.md)
- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
