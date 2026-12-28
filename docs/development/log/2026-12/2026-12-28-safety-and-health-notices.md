# Safety, health and support notices

Date: 2026-12-28 UTC. Product owner directed, December 28: "You should also review and update the safety escalation and notification work as well as the health notifications?" CAN OS was the functional reference. It follows [the child safety workflows](2026-12-28-child-safety-workflows.md) and extends the same unregistered candidate, so one migration id covers both.

Status: implemented and verified on disposable databases. Nothing here is live.

## What the review found

- A learner's safety alert waited an hour before it was raised again, under the wording and link of an ordinary report.
- After an alert was taken up, a learner's next message reached only the person who took it up, and nobody if that person had left. The rest of the team kept notices that opened nothing.
- Nothing in student health or support told anyone: not a family's health update, its answer, a health visit, a support referral or its answer. CAN OS did at each step.
- A request to lift a custody hold told nobody.

## Meaningful changes

- **Safety.** An alert is raised after fifteen minutes, one hour, four hours and each day; managers hear after four hours. An unanswered message in an alert that was taken up is raised in the same way from one hour. Taking up an alert, or answering it, archives its notices.
- **Requests.** `guardian_health_updates`, `support_referrals` and `custody_hold_releases` tell the people who hold the permission, by trigger; a record is kept even when its notice fails. `issue_care_overdue_notices` raises what waits after one day, three days and each week, beside the safety check in the email pass and in `calendar-reminders`.
- **Answers** go to the person who asked, unless they answered it.
- **Health visits** go to guardians with health authority, who could already read them.
- No notice carries a name, a reason or a health detail. The health visit form tells staff what the family hears.

## Choices for the owner

- CAN OS told guardians only when a child was sent home ill. Here every visit is told, because Becomuna records no such outcome.
- Visits are not told while a safeguarding report or case about the child is open.
- The times above, and telling managers.

## Verification

- `candidates/child-safety-workflows-scenario.sql` covers each time, recipient and exclusion, including a reviewer who is the child's guardian, a guardian with several authorities, an adult learner, an open safeguarding case, and a team with nobody left.
- `child-safety.test.ts` follows a custody request, a health update and a health visit through the API to the notices of both people.
- SDK and web tests cover the type, title and destination of every new notice.
- The candidate was registered in a scratch copy, not committed, to compile and install it and to run these with the existing scenarios and the browser regression.

On this branch, before registration, two SDK tests fail because they read the registered migrations: `email titles and purposes in SQL match the SDK vocabulary` and `the SQL message class agrees with the SDK for every type`. Both pass in the scratch copy.

## Remaining work

- Everything listed in the first log: the migration id, who holds the safeguarding permissions, and a running email pass.
- On primary, no role carries `write_student_health` or `write_student_support` either (read-only count, December 28). Until one does, health updates, referrals and lift requests go straight to managers.
- Support action due dates remind nobody.

## References

- [Child pickup, lifting custody holds and overdue safeguarding reports](2026-12-28-child-safety-workflows.md)
- [Notification channel standard](../../../engineering/NOTIFICATION-CHANNEL-STANDARD.md)
