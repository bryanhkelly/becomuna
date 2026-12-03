# WS-01 handoff

Migration `0004-identity-organizations` applies `packages/database/schema/forward/0004-identity-organizations.sql`. Its schema digest is `3b83a95a2998efb33817dc4300d9753050d2a6ac68df4cc74fa2e2010e2b3e1e`. The logical model digest is unchanged. `0001-v047`, `0002-api-foundation`, and `0003-request-context` were not edited. Live `becomuna_v1` does not have `0004`.

Synthetic fixture ids used by the journey test live in `apps/api/tests/integration/organization-journeys.test.ts`. Harbor is `f1000000-0000-4000-8000-000000000001`. Open Fields is `f1000000-0000-4000-8000-000000000002`. Sam is the platform operator and Harbor administrator. Uma administers Open Fields. Ruth's authority for Nia is `f1000000-0000-4000-8000-000000000055`.

## What dependents can call

- Organization, operation, site, space, and network ids, plus the entity ref returned on create.
- Staff invitation, identity binding, role acceptance, revocation, and explicit assignment.
- Affiliation ids with `proposed`, `accepted`, or `revoked` state. Acceptance does not grant a role.
- Tag ids and entity-tag ids. Filtering is `listOrganizationRecords` with `tagId`. A tag does not grant access.
- Channel choice rows in `communication_preferences`. Delivery remains WS-07.
- Guardian authority ids and scope. `listDependents` is unchanged. Custody policy remains open.

## Still open

| Id            | Dependency                           | Attempted                       | Affected scope            | Work continued                                            | Remaining                                                                                 | Owner               |
| ------------- | ------------------------------------ | ------------------------------- | ------------------------- | --------------------------------------------------------- | ----------------------------------------------------------------------------------------- | ------------------- |
| ws-01-BLK-001 | PostgreSQL 18 and isolated Neon HTTP | Local PostgreSQL 16.15 only     | All WS-01 HTTP evidence   | Disposable HTTP, migration equivalence, and SQL scenarios | Repeat on PostgreSQL 18 and an isolated Neon branch without changing the runtime password | WS-01               |
| ws-01-BLK-002 | Live identity provider               | Test issuer through `jwtVerify` | Session creation          | Existing AUTH-01 test-issuer path                         | Approved issuer credentials                                                               | Foundation identity |
| ws-01-BLK-003 | No favorites table                   | None                            | Favorites                 | Channel choices only                                      | Do not invent a favorites store                                                           | WS-01               |
| ws-01-BLK-004 | PLAT-06 deferred                     | No geography route              | Geographic assignment     | Scoped record filter                                      | Keep geography unregistered                                                               | Platform            |
| ws-01-BLK-005 | No approved profile contract         | None                            | Person-operation profiles | Directory and roles                                       | Leave `person_operation_profiles` unused                                                  | WS-01               |
| ws-01-BLK-006 | Provider recovery                    | Disable and enable only         | Account recovery secrets  | No secret in the SDK                                      | Provider-bound recovery                                                                   | Identity provider   |
