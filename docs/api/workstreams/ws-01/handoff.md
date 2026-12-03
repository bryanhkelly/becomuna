# WS-01 handoff

WS-01 is accepted for continued development at main `559c0917da6f4d11f5f1c7c973b44dbadf4c13bd`. The `verify` check on that revision passed in [run 47173231171](https://github.com/bryanhkelly/becomuna/actions/runs/47173231171). This is not production acceptance.

Migration `0004-identity-organizations` remains immutable. Its schema digest is `0763d8497f9c1c70cabb5b621d63879491fcb77fd48fe56e57f68287d4913653`. Migration `0005-identity-binding` is deployed and immutable. Its schema digest is `418b6c3efdc3036f94ad715c13f3adf8c0ce6e4a58d4a241f7a1d292a86445d1`. On December 3, 2026 at 10:24 AM Pacific Time, the existing migration runner applied it to primary `becomuna_v1` and left `0001` through `0004` unchanged. The compiled catalog SHA-256 is `b9e5e66666daaa909630d9f79d932a87bc3679d4fdcaf3bdf940bcf20b09a935`. The logical model digest is unchanged. At WS-01 acceptance the next migration was `0006`; for current numbering use the [WS-00 integration record](../WS-00.md) and migration manifest.

Synthetic fixture ids used by the journey test live in `apps/api/tests/integration/organization-journeys.test.ts`. Harbor is `f1000000-0000-4000-8000-000000000001`. Open Fields is `f1000000-0000-4000-8000-000000000002`. Sam is the platform operator and Harbor administrator. Uma administers Open Fields. Ruth's authority for Nia is `f1000000-0000-4000-8000-000000000055`.

## What dependents can call

- Organization, operation, site, space, and network ids, plus the entity ref returned on create.
- Staff invitation, identity binding, role acceptance, revocation, and explicit assignment for teacher, registrar, room facilitator, site leader, learner, guardian, partner administrator, and organization administrator. Authority follows the assignment scope. `bindStaffIdentity` takes a verified `idToken` and provisions only a pending account that has a covered pending invitation. It does not attach a new identity to an active account. Repeating the same identity id and the same verified issuer and subject returns the existing binding. Linking an identity to an active account, and account recovery, stay in a separate verified identity-management process. Role acceptance does not set `person_contacts.verified_at`. That timestamp is set only when the token's verified email matches the invitation address.
- Organization suspension and global account administration. Suspension does not change `accounts.status`. Global status requires `administer_accounts`.
- Guardian authority establishment and person-operation profiles, including local identifier.
- Affiliation ids with `proposed`, `accepted`, or `revoked` state. Acceptance does not grant a role.
- Tag ids and entity-tag ids. Filtering is `listOrganizationRecords` with `tagId`. A tag does not grant access.
- Channel choice rows in `communication_preferences`. Delivery remains WS-07.
- Guardian authority ids and scope. `listDependents` is unchanged. Custody policy remains open.

## Still open

| Id            | Dependency                      | Attempted                                             | Affected scope                       | Work continued                                                    | Remaining                                                 | Owner               |
| ------------- | ------------------------------- | ----------------------------------------------------- | ------------------------------------ | ----------------------------------------------------------------- | --------------------------------------------------------- | ------------------- |
| ws-01-BLK-001 | Primary becomuna_v1             | Neon branch ws01-scope-correction, then primary       | Historical ledger and HTTP           | 0001-0003 unchanged; 0004 recorded as 0763d8497f9c                | None for migration 0004                                   | WS-01               |
| ws-01-BLK-007 | Primary becomuna_v1             | Neon branch ws01-identity-binding-exact, then primary | 0005 identity binding                | Primary ledger adds 0005 as 418b6c3efdc3 at 10:24 AM Pacific Time | None for migration 0005                                   | WS-01               |
| ws-01-BLK-008 | Verified invitation fulfillment | Test-issuer provisioning through `jwtVerify`          | Production invitation fulfillment    | Pending invitation plus verified token binding                    | A delivered, verified invitation is not a production path | Identity provider   |
| ws-01-BLK-002 | Live identity provider          | Test issuer through `jwtVerify`                       | Session creation and initial binding | Existing AUTH-01 test-issuer path                                 | Live identity-provider integration                        | Foundation identity |
| ws-01-BLK-003 | No favorites table              | None                                                  | Favorites                            | Channel choices only                                              | Do not invent a favorites store                           | WS-01               |
| ws-01-BLK-004 | PLAT-06 deferred                | No geography route                                    | Geographic assignment                | Scoped record filter                                              | Keep geography unregistered                               | Platform            |
| ws-01-BLK-005 | Profile birth-date policy       | Manager sees birth date; directory reader does not    | Person-operation profiles            | Upsert and list are implemented                                   | WS-02 uses local identifier; no extra profile fields      | WS-02               |
| ws-01-BLK-006 | Provider recovery               | No recovery route                                     | Active-account identity linking      | Existing bindings remain usable                                   | Separate verified identity-management process             | Identity provider   |
