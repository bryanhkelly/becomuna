# Privileged roles need a birth date that shows an adult

Date: 2026-12-29. Issue #119. The product owner directed: "Privileged roles first". By then 0243 to 0247 belonged to other work and were being applied, so this takes 0248, the next id and the one main had allocated to it.

## Meaningful changes

- **Migration `0248-privileged-role-eligibility`.** The safeguarding, health, support and finance roles go only to someone whose birth date in one of the organization's program profiles shows an adult. No date, dates that disagree and a date held only by another organization are refused. Before, someone with no birth date on file could be given one.
- **The refusal says what to do.** A manager is told to add a birth date to the person's program profile, which is on the same Access tab.
- The candidate scenario replaces `scenarios/safety_roles_and_reporting.sql`, so the rule is part of the ordinary suite.

## Verification

- `npm run db:scenarios`, which includes migration equivalence, passed locally on PostgreSQL 18.
- `safety-roles.test.ts` is refused each of the four roles for someone with no birth date, and health staff for a child, then gives them once the profile shows an adult, through the API and SDK.
- The browser regression sees the refusal, adds the birth date on the same tab and gives the role.

## Primary

The product owner authorized it. Primary `becomuna_v1` (branch `br-quiet-surf-bedh51zp`) went from 0247 to 0248 at **2026-12-30 00:36:09 UTC**, with API release `315f48d5` live. One transaction took advisory lock 847300, refused any text whose SHA-256 was not the frozen artifact's, required the exact 0247 row as the last of 247, ran the artifact and wrote the ledger row, over the Neon SQL connection.

- 248 rows; model `32c490ff78c2c90b6dd46007f58f967ece802845c8f65a68488ae248daf2a3ef`, schema `a5312731fc46b025b6d57b90dc9223e9bec46ea0619e0b6cb26fe3092b3383e1`.
- Both function bodies equal the repository's. `becomuna_app` may run `assign_role` and not the eligibility helper.
- Nobody held any of the four roles before it was applied, so there was no earlier grant to review.
- The API reported ready afterwards.

## Remaining work

- No signed-in check was made on production, and no accounts or records were created to test with.
- The study group policy text candidate still needs an id.

## References

- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
