# Home church and participation by location

Date: 2026-12-29. Product-owner directed: a "home church" attached to a person that could allow "both" counts, no confirmation by the church because "that creates an unecessary admin burden", and "agreed" that someone who applies is waiting and someone enrolled counts. Base revision `cfd339ab`.

## Meaningful changes

- **Migration `0247-participation-by-location`** (adds only, not applied to primary): `person_home_sites` keeps one current home per person and the earlier ones. Neither the app role nor a site reads the table.
- **Home church or community** in account settings, under sites: a person finds a site by name and chooses, changes or removes it for themself or a child they enroll. Sign-up does not ask for it.
- **Participation by location** in the report catalog for organization and site leaders, by calendar year: people who joined through each location, completed, wait now, and members taking part anywhere. A program with no recorded location is its own row.
- **API**: `listMyHomeSites`, `searchHomeSites`, `setHomeSite`, `getParticipationByLocation`.

## Rules

- An enrollment counts for the site that delivers the program, from its start date. Applying or waiting is counted apart.
- The two counts overlap and are never added together.
- The report holds numbers only, never who or where else they take part.
- An enrollment belongs to the home held when it began; one from before the first choice belongs to that choice. A later change does not alter an earlier count.
- A site leader sees their own site only.

## Verification

- `account-joining.test.ts` passed as `becomuna_api_runtime`: choosing, repeating, moving and clearing a home; both counts before and after; no name in the report; a stranger's home refused; a person with no role and a leader of one site limited correctly.
- `location-browser-journey.mjs`, now part of the browser regression, passed on a production web build: a learner chooses and removes a home, and the report goes up by one. No blocking accessibility findings at 390 and 1440 px. It found that the report refused anyone working in a program or site, which is fixed.

## Limitations

- Members are what people say. Nobody confirms them.
- A very small number can hint at a person to someone who already knows who their members are.
- Totals across a network of organizations are not part of this report.

## Remaining work

- Apply the migration to primary, with owner authorization.

## References

- [Reporting and intelligence](../../../product/REPORTING-AND-INTELLIGENCE.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
