# Migration 0189 repair and the classroom browser regression

Date: 2026-12-26. Follows the preview offerings branch, which was merged with main here.

## Meaningful changes

- Migration `0189-personal-calendar-invitees-and-future-starts` could not apply to any database: a PL/pgSQL `IF` condition ended at the `THEN` of an unparenthesised `CASE`. The condition is now parenthesised and its checksum updated. No database had recorded it.
- The preview offerings migration, first drafted as 0189, is `0190-site-website-preview-offerings`. It is marked release-first so the API stays ready while it is pending.
- `scenarios/personal_calendar_invitees.sql` covers 0189: a start in the past is refused, inviting and removing are idempotent and audited, and other people and closed events are refused.
- The facilitator session page refreshes participants when a run opens. Opening adds the enrolled learners, who previously did not appear until a reload.
- The browser regression had never run past the room handoff. Its later steps now match the interface. Handoff has its own session, because it releases the teacher from duty. The unissued pairing code is well formed, so the server refuses it. Closing the activity is required, not optional.
- The classroom seed lets the main run open, gives the facilitator an operation role, and gives the teacher a facilitator assignment on the class, which rescheduling requires.

## Verification

- PostgreSQL 18.7, fresh disposable database: all 190 migrations applied, then the synthetic seed. Schema and migration equivalence passed when the branches were merged.
- `test:browser` passed: 10 personas, 117 destinations, 511 persona-route checks. The website renderer browser test passed.
- `db:apply` and `db:scenarios` passed, including the new scenario.
- API integration: 81 of 81 passed, run in parallel shards on separate clusters.
- Lint, formatting, typecheck, unit tests, script tests, `docs:check`, `docs:test`, `architecture:check`, `contracts:check`, `migrations:check` and `brentwood:check` passed.
- Not run: `test:pdf`, `smoke`, `foundation:accept` and the release commands. CI has not run on this revision.

## Remaining work

- Commit the `0190` allocation to main first, as the migration sequence requires.
- Apply the pending migrations to primary only with the owner's authorization.
- Registering a classroom device through site settings has no browser coverage; the regression registers it through the API. No synthetic persona holds both an operation workspace and access to the site.
- Roles assigned to a site or an organization resolve no operation. A site facilitator therefore cannot open their sessions or accept a handoff, and organization administrators and site leaders cannot reach Classroom devices. Changing that is an authorization decision.

## References

- [Preview site offerings](2026-12-26-preview-site-offerings.md)
- [Main CI: formatting and duty eligibility](2026-12-26-main-ci-format-and-duty.md)
- [Calendar day-plus](2026-12-26-calendar-day-plus.md)
