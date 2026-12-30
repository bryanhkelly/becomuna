# The bell names the learner in every notice that can

Assignment: product owner, December 30: finish the notices that were still general, merge and apply.

## Meaningful changes

- Notices about report cards, credentials, answered support referrals, decided requests to lift a custody hold and guardians' class sessions name the learner, and the class or credential.
- Migration `0251-notifications-name-the-learner` adds one read, `my_notification_learners`. It answers only for the reader's own notices and only while they may still read the record. Nothing is stored, and notices sent before it are named too.
- Email and push are unchanged: none of these names leaves the app.
- Before the migration is applied the API leaves these notices general.
- Brentwood `781600dc`: a collapsed conversation shows the sender's initials and an unread dot.

## Verification

Passed locally: the new database scenario on a disposable database, notification presentation tests, typecheck, lint, format, documentation, migration and contract checks. At the owner's direction the full local suites were not run; `verify` and `browser-regression` run in CI. Not looked at on screen.

## Remaining work

Applied to primary at 2026-12-30 05:15:40 UTC with API release `8875974a` live, as the product owner authorized (251 rows, schema `53ddff3330406edf4c9e2ae0e499afc137cc020441578917847621fe99ef2de2`). Still to do: look at a named notice and a grouped conversation on screen.

## References

- [Read function](../../../../packages/database/schema/forward/0251-notifications-name-the-learner.sql)
- [Scenario](../../../../packages/database/schema/scenarios/notifications_name_the_learner.sql)
