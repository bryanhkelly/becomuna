# Candidate notification producers for absences, enrollment and academic records

## Meaningful changes

WS-COMMUNICATIONS milestone 4, on `claude/friendly-galileo-xkw9wn` (PR [#245](https://github.com/bryanhkelly/becomuna/pull/245)). The producers are candidate SQL in reserved migration `0098-notification-feed`, which waits for LiveKit `0097`.

- `packages/database/schema/candidates/notification-producers.sql`:
  - `notification_guardians(subject, operation, purpose)` returns guardians with current authority for the purpose and a current guardian role in scope for the operation. This is the same rule the family reads use.
  - The `daily_attendance` trigger notifies those guardians (purpose `attendance`) of a current unexcused absence. The payload has event `attendance.absence.recorded`, attendance id, enrollment id, date and `family`. A later current record for the same enrollment and day that is not an absence archives those notifications.
  - The `enrollment_lifecycle_events` trigger notifies the learner and guardians (purpose `enrollment`) of a `created` or `changed` row whose state is `active`, `withdrawn`, `transferred`, `completed` or `cancelled`. The payload has event `enrollment.changed`, lifecycle event, enrollment, class, state and `family`.
  - Notification ids are digests of the source row and the recipient, so a replay writes nothing new. Payloads hold no reasons, grades or names.
- Existing candidate `achievement-notifications.sql` (report cards and credentials) is checked against the current logical model and joins the 0098 scope. Every table and column it uses exists.
- SDK vocabulary: adds `attendance_absence_recorded` (Learning, action required) and `enrollment_changed`. The producer test now also scans `candidates/notification-producers.sql`.
- Web presentation:
  - An absence links to family attendance.
  - An enrollment links to the learner's Class when active, otherwise to learning or family.
- The 0098 allocation record and the specification are updated.

## Verification

- SDK notification tests: 5 pass. They cover producer registration and classification of the new payloads, including rejecting a `pending` enrollment state.
- Web typecheck, ESLint and Prettier pass.
- The candidate SQL was not executed. This session had a PostgreSQL client but no server or Docker daemon.

## Remaining work

- Execute all three candidates on a disposable PostgreSQL 18 database through the canonical scenario runner, then register 0098 once 0097 is on main. Cases to cover: recipients, non-recipient denial, guardian revocation, replay, and absence correction.
- Correction to an earlier statement in this session: `establish_guardian_authority` does accept `academic_records` and `credentials`. Migration `0057-report-cards-credentials` added them, and the API scope schema and contract include them. The earlier reading came from the superseded `0040` definition. A later slice added the web grant screen:
  - `apps/web/src/components/guardian-authority-grant.tsx` is a "Grant guardian authority" panel on `/organizations/:organizationId/people`, shown to organization administrators with `manage_organization`.
  - It picks the guardian from the organization directory and the learner from people with a learner role, and offers all twelve scopes with plain labels, including report cards and academic records, and credentials.
  - It calls `establishGuardianAuthority`. The operation draft's idempotency key is the authority id and the `Idempotency-Key` header, so retrying an unchanged draft replays the same command.
  - Web typecheck, ESLint and Prettier pass. It has not been run against a database or in a browser.
- Not yet built:
  - Grade and assignment feedback producers, which need the learner-facing grade release point identified.
  - Class announcements and school-family alerts, which wait on the product decision in the specification.

## References

- [0098 allocation](../../../../packages/database/schema/closure/notification-feed-migration-allocation.md)
- [Notification experience log](2026-12-17-notification-experience.md)
- [WS-COMMUNICATIONS specification](../../work/COMMUNICATIONS.md)
