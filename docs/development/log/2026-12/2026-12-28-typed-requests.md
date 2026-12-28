# Request types from route schemas, shared helpers and batched reads

Date: 2026-12-28 UTC. Product owner directed, after a review of main: "Do 2,3,4,8,9". This entry covers 4 (request types), 8 (shared helpers) and 9 (batched reads). Items 2 and 3 need a migration and follow separately.

## Meaningful changes

- API handlers get the types of `request.params`, `request.query` and `request.body` from the route's own JSON schema, through `SchemaTypes` in `apps/api/src/foundation/schema-types.ts`. It adds no dependency. The 868 hand-written casts and about 230 route generics are gone, and a lint rule in `apps/api/src/modules` refuses new ones.
- `recordSchemaOf` keeps its literal types and accepts a list of optional properties. Local copies of it are removed.
- `POST /api/v1/curriculum/drafts` now describes its units, lessons and activities. Before, any array was accepted and a malformed unit failed inside the service. It is now refused with 400, and so are unknown properties. The curriculum screen already sends exactly this shape. This is the only change in the OpenAPI document.
- Some service inputs now say that a value can be null or absent, as their schemas always allowed. Behavior does not change.
- Helpers that existed in several identical copies are shared, among them `messageOf`, `organizationCredential`, storage request signing and command ids.
- The safety alert places read makes one query instead of one for each place. The Launch Studio conversation read makes one query for its proposals instead of one for each proposal.

## Verification

- Regenerating the OpenAPI document changed only the curriculum units.
- `apps/api/tests/schema-types.test.ts` checks the derived types and that a handler reads what the schema accepted. `programs-enrollment.test.ts` checks that four malformed curriculum units are refused with 400.
- On disposable PostgreSQL 16 databases, all 40 API integration test files pass. Lint, type checks, the API, web and SDK unit tests, contract checks and the web build pass.
- `verify` and `browser-regression` must pass on the pushed revision before it goes to main.

## Remaining work

- Items 2 (exact retries for missing work and message reports) and 3 (conference double-booking, [#40](https://github.com/bryanhkelly/becomuna/issues/40)) wait for `0223`, which another branch has reserved.
- Web `page` query helpers in `lib/materials.ts` and `lib/tutoring.ts` are still two copies, because that branch is editing both files.

## References

- [API development standards](../../../api/foundation/DEVELOPMENT-STANDARDS.md)
