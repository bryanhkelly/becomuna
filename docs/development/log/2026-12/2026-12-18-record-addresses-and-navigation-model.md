# Record addresses and the navigation model

Date: 2026-12-18. Product-owner directed, following an information-architecture review of Becomuna and Brentwood. Branch `claude/epic-einstein-lp7yg8`, merged to main at the owner's direction. It overlaps link work recorded under [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md).

## Meaningful changes

- **One address per record.** `apps/web/src/lib/record-routes.ts` builds the address of every record kind: organization, site, person, class, session, deployment, offering, event, personal event, alert, campaign, invoice and purchase. Kinds with no record page (operation, network, program) are listed once in `unroutedRecordKinds`.
  - About 70 record links that pages built by hand now use `recordPath`. Each id is URL-encoded the same way; several were not encoded before.
  - The `person-record-links.ts` helpers and `personRecordHref` build their addresses from it. Their exported names and results are unchanged.
  - A class's record address is `/classes/:classId`. The learner, teaching and family-grades views are requested explicitly.
- **Navigation model as data.** `apps/web/src/navigation-model.ts` holds the groups, destinations, visibility rules, owned routes and shell routes, following Brentwood's navigation model standard. `workspace-navigation.tsx` projects it.
  - The rendered navigation is unchanged. A one-time comparison of the old and new builders over 1,274,048 combinations of capabilities, roles, workspace, operation, context kind and path found no difference.
  - One addition: `/assessment-scoring/:scoringAssignmentId`, which no destination owned, is now owned by Gradebook, so that page highlights Gradebook.

## Verification

- `apps/web` typecheck, ESLint on changed files and Prettier passed.
- `npm test` in `apps/web` passed 268 tests, including the new ones:
  - `tests/navigation-model.test.ts`: every registered route has an owner; shell routes are not destinations; destination ids are unique.
  - `tests/workspace-routes.test.tsx`: every record kind's address opens a registered page, not a redirect or the fallback.
- Browser regression and canonical CI run on the `verify` branch before main.

## Remaining work

- The navigation keeps its capability-based destinations. Moving to persona destinations is a separate change to the model data.
- Org-scoped pages that take their organization from the session (`/classes`, `/registrar`, `/events`) are unchanged.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Development coordination](../../README.md)
