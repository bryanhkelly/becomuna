# Candidate grade release notifications and guardian grade access

## Meaningful changes

WS-COMMUNICATIONS milestone 4, on `claude/friendly-galileo-xkw9wn` (PR [#245](https://github.com/bryanhkelly/becomuna/pull/245)). Like the other producers, this is candidate SQL in reserved migration `0099-notification-feed`, which waits for LiveKit `0098`. The reservation was `0098` until main registered `0097-session-plan-facilitators` the same day and moved LiveKit to `0098`; this branch merged that main and renumbered the notification reservation and every forward-looking reference to `0099`. Earlier log entries keep the number they were written with.

- `packages/database/schema/candidates/notification-producers.sql`:
  - `notify_grade_release` is an `AFTER INSERT OR UPDATE OF released_at` trigger on `evaluation_revisions`. It fires once, when a finalized revision first gets `released_at`. This is the moment the learner and family gradebook reads (`my_gradebook`, `authorized_class_gradebook`) first show it, so drafts and unreleased finalized revisions notify nobody.
  - The event is `corrected` when an earlier revision of the same evaluation was released, and the correction archives the recipient's still-open grade notices for that evaluation. A `feedback_only` revision is `feedback`. Anything else is `released`.
  - The payload is `source: grade`, `event`, `evaluationId`, `revisionId`, `classId`, `hasFeedback` and `family`. It holds no points, level, item title or feedback text. The notification id is derived from the revision and recipient, so a replay writes nothing new.
  - Recipients are the learner, plus `notification_gradebook_guardians(subject, operation, deployment, class)`. This repeats the guardian-authority branch of `effective_grant(read_gradebook)` for each grantee: a current `read_gradebook` individual access grant with basis `guardian_authority` and purpose `learning`, its role assignment, current guardian authority with `gradebook`, and grant and role scope matching the class.
- `packages/sdk/src/notifications.ts`: a `grade` type (`academic`, source `grade`) with titles "Grade released", "Grade and feedback released", "New feedback" and "Grade updated".
- `apps/web/src/lib/notification-presentation.ts`: a learner grade notice opens `/learning/grades`, a family notice opens `/family/classes/{classId}/grades`, with a body and action label for each event.

- Owner decision, same day: `gradebook` guardian authority is enough for a guardian to read grades.
  - Before this, the family grade read (`authorized_class_gradebook`) required a `read_gradebook` individual access grant with basis `guardian_authority`. Migration `0035` validates such grants, but no command or API route creates them, so guardians could not read grades.
  - `packages/database/schema/candidates/guardian-gradebook-access.sql` adds `can_guardian_read_gradebook(subject, operation)`. It is true when the actor has current guardian authority over the learner including `gradebook`, and a current guardian role in scope for the operation. This is the rule the report card and credential family reads use. `authorized_class_gradebook` is replaced with only that branch added to its access check. The shared `effective_grant` rule, staff access and existing grants are unchanged.
  - The grade trigger's recipients are now `notification_guardians(learner, operation, 'gradebook')`, plus the grant-based `notification_gradebook_guardians`, so they match the widened read.
  - The family page already links each class to `/family/classes/{classId}/grades`, so no web or API change was needed.

## Verification

- SDK notification tests: 8 pass. A new test checks that the replacement gradebook read equals the `0011` definition apart from the added guardian branch. They now check that the trigger's events are exactly the registered ones and that the payload carries no grade content.
- SDK build, `sdk:check`, web typecheck, ESLint and Prettier pass.
- The SQL has not been executed. No PostgreSQL server is available in this session.

## Remaining work

- Revisions a correction voids, and grade releases to learners whose enrollment has ended, use the same rule as the reads and have no special handling.
- Execute on a disposable PostgreSQL 18 database with the other candidates before registering 0099. Cases to cover: first release, correction archive, feedback only and replay; a guardian with `gradebook` authority reads and is notified; a guardian without it, a revoked authority, or a guardian role outside the operation is denied and not notified.

## References

- [WS-COMMUNICATIONS](../../work/COMMUNICATIONS.md)
- [0099 allocation](../../../../packages/database/schema/closure/notification-feed-migration-allocation.md)
- [Notification producers](2026-12-17-notification-producers.md)
