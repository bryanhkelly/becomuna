# Safeguarding, health and support roles, and turning on safety reporting

Date: 2026-12-28 UTC. Product owner directed: "Yes", to assignable safeguarding, health and support roles with a switch to turn on safety reporting. Base: main `8c62a5c7`.

Then: "merge and migrate the safety roles once the browser test passes".

Status: registered as `0230-safety-roles-and-reporting`. Applied to primary and released: production API revision `75cbe64d` includes it, is ready, and serves the safety reporting route. `verify` and `browser-regression` both passed on `4e7eebdf`.

## Why

On primary no role opened safety reports, custody holds, health updates or support referrals, and safety reporting was off for all five programs with nothing in the product to turn it on. A fresh database hid this: migration 0024 gives a `registrar` role that already exists all of these permissions, but on primary the role was created later, without them.

## Meaningful changes

- Three roles a manager gives from a person's record or People: Safeguarding team, Health staff and Support coordinator, for the whole organization or one program. Each opens only its own records plus the directory, which its forms need to find a learner. They cannot be given for one site, or to someone known to be under 18, and an audit event keeps who gave each. They are not offered on an invitation: the person joins first.
- Organization settings has a Safety reporting panel. For each active program it says whether reporting is on, how many safeguarding team members can sign in, and who reviewed it. Turning it on needs two such people and a recorded review; turning it off keeps the reports already received with the team.
- A program that is on with fewer than two people is shown as not working.
- Safety alerts and Safety reporting share one on and off form.
- `GET` and `PUT /api/v1/organizations/{organizationId}/safety-reporting`.

## Verification

- `scenarios/safety_roles_and_reporting.sql` passes on a database migrated to 0230, under the restricted role: who may give each role, scopes, minors, another organization, what each role opens and does not, exact repeats, the two-person and review requirements, on, off, and direct table access.
- `safety-roles.test.ts` passes over HTTP, creating all of its state through the API. `child-safety.test.ts` still passes.
- `scripts/web-browser-regression.mjs` passes in full on the candidate: a manager gives a role from a person's record, then turns safety reporting off and on. It no longer writes the capability or permission for that journey by SQL.
- `safety-reporting.test.ts` covers the wording of each state.

## Primary application

Applied to primary `becomuna_v1` at 2026-12-28 06:57:35 UTC as one guarded statement: the migration lock, a 229-row ledger ending at 0229 with its checksums, the artifact's SHA-256 (`b480fa6eb75efc1aa9bc3f5da2234a216c4746f6c90186a4bb5d8fd8d38ee614`), then the artifact and its ledger row. The same statement was rehearsed on a disposable database at 0229. The product owner directed it: "skip the full verifications/tests merge to main and migrate the db to production".

Read back: 230 rows; all 1,582 `becomuna_auth` functions equal to the rehearsed database; `becomuna_app` can list the setting and cannot read its table. No program has reporting on. On `8d985835`, `browser-regression` had passed and `verify` was still running when this was applied and merged; its database scenarios had passed. The later merge of main changed only tests and documentation.

## Limitations

- A manager can give these roles to themself, as with every other role. The audit event records it.
- Removing someone does not turn reporting off. New reports are refused until the team has two people again, and settings says so. Reports already waiting go to managers as 0224 defined.
- People who hold only one of these roles are not yet listed as staff in Messages.
- Registrars on a database created from scratch still hold these permissions, unlike on primary.

## Remaining work

- Give the roles and turn reporting on in each program, after its qualified review.
- A way to qualify room supervisors: [approving room supervisors](2026-12-28-room-supervisors.md).

## References

- [Student information](../../../product/STUDENT-INFORMATION.md)
- [Safety and health notices](2026-12-28-safety-and-health-notices.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
