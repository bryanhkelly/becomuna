# Product cohesion settings directory

## Meaningful changes

WS-PRODUCT-COHESION at `12c94300e504e6b3cdcd60f6168170849336d18f`. Personal, organization and site settings now share one catalog of destinations the product already implements. Personal settings add hash targets for account, current session, appearance and communication choices. Organization settings list people, communications, commerce, programs, records and website templates only when the selected workspace has the same capability gates as primary navigation. A different organization in the address does not inherit those links. Site settings keep the website and Launch Studio link names and still withhold organization-only commands from a delegated site leader. Workspace navigation adds Personal settings, Organization settings and Site settings when the session can use them. Learner, teaching and administrative class pages link to the related existing routes, and My Learning links Classroom Connect, assignments, grades, curriculum and messages.

No migration, settings table or new API.

## Verification

`apps/web` typecheck passed. ESLint passed on the changed web files. `tsx --test` passed `tests/settings-catalog.test.ts`, `tests/institutional-administration.test.ts`, `tests/authentication-foundation.test.ts` and `tests/workspace-routes.test.tsx`. Browser regression was not run in this session; the disposable application stack was not started. The website and Launch Studio link names used by that regression are covered by the catalog test.

## Remaining work

Canonical CI, including browser regression, is still required on the proposed revision. Organization and site profile editing remain blocked on an activated canonical write. There is no API for other active sessions, help, or AI provider settings, so those surfaces were not added.

## References

- [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md)
- [Development coordination](../../README.md)
