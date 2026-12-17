# Candidate grade release notifications

## Meaningful changes

WS-COMMUNICATIONS milestone 4, on `claude/friendly-galileo-xkw9wn` (PR [#245](https://github.com/bryanhkelly/becomuna/pull/245)). Like the other producers, this is candidate SQL in reserved migration `0098-notification-feed`, which waits for LiveKit `0097`.

- `packages/database/schema/candidates/notification-producers.sql`:
  - `notify_grade_release` is an `AFTER INSERT OR UPDATE OF released_at` trigger on `evaluation_revisions`. It fires once, when a finalized revision first gets `released_at`. This is the moment the learner and family gradebook reads (`my_gradebook`, `authorized_class_gradebook`) first show it, so drafts and unreleased finalized revisions notify nobody.
  - The event is `corrected` when an earlier revision of the same evaluation was released, and the correction archives the recipient's still-open grade notices for that evaluation. A `feedback_only` revision is `feedback`. Anything else is `released`.
  - The payload is `source: grade`, `event`, `evaluationId`, `revisionId`, `classId`, `hasFeedback` and `family`. It holds no points, level, item title or feedback text. The notification id is derived from the revision and recipient, so a replay writes nothing new.
  - Recipients are the learner, plus `notification_gradebook_guardians(subject, operation, deployment, class)`. This repeats the guardian-authority branch of `effective_grant(read_gradebook)` for each grantee: a current `read_gradebook` individual access grant with basis `guardian_authority` and purpose `learning`, its role assignment, current guardian authority with `gradebook`, and grant and role scope matching the class.
- `packages/sdk/src/notifications.ts`: a `grade` type (`academic`, source `grade`) with titles "Grade released", "Grade and feedback released", "New feedback" and "Grade updated".
- `apps/web/src/lib/notification-presentation.ts`: a learner grade notice opens `/learning/grades`, a family notice opens `/family/classes/{classId}/grades`, with a body and action label for each event.

## Verification

- SDK notification tests: 7 pass. They now check that the trigger's events are exactly the registered ones and that the payload carries no grade content.
- SDK build, `sdk:check`, web typecheck, ESLint and Prettier pass.
- The SQL has not been executed. No PostgreSQL server is available in this session.

## Remaining work

- Product gap found while matching recipients: the family grade read requires a `read_gradebook` individual access grant with basis `guardian_authority`. Migration `0035` validates such grants, but no command or API route creates them. Until one does, guardians receive no grade notifications and cannot open family grades, even with `gradebook` guardian authority. Whether guardian authority with `gradebook` should be enough on its own is a product decision for the owner of the learning access model.
- Revisions a correction voids, and grade releases to learners whose enrollment has ended, use the same rule as the reads and have no special handling.
- Execute on a disposable PostgreSQL 18 database with the other candidates before registering 0098. Cases to cover: first release, correction archive, feedback only, replay, and a guardian without a grant.

## References

- [WS-COMMUNICATIONS](../../work/COMMUNICATIONS.md)
- [0098 allocation](../../../../packages/database/schema/closure/notification-feed-migration-allocation.md)
- [Notification producers](2026-12-17-notification-producers.md)
