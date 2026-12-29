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

## Remaining work

- Apply 0248 to primary once its API release is live, as the product owner authorized on December 29.
- Roles given before the migration are not reviewed by it.
- The study group policy text candidate still needs an id.

## References

- [Migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
