# Families start on their own

Date: 2026-12-28. Product-owner directed: close the new-family gaps against CAN OS (`e8a513c`). Capabilities `CAP-002`, `CAP-014`.

Status: **implemented and verified on a disposable database, on `claude/tender-wozniak-reks8e`. Not merged, not on primary. The migration number `0225` is provisional and is neither allocated nor registered.**

## Meaningful changes

- **Schema** (`packages/database/schema/forward/0225-family-self-service.sql`): `account_signups` and `guardian_declarations`, and the functions that use them. Neither table is open to the application role.
  - An account is created by redeeming an emailed code, with no organization and no invitation. The rules are those of site sign-up: 10 minutes, 5 wrong codes, 5 requests an hour, one use.
  - A guardian adds a child under 18 who has no account. The child is always a new person, never matched to an existing record. The guardian receives authority for enrollment only.
  - The school where the child applies or is enrolled confirms the guardian and chooses what else they may do. Learning support, health and custody need someone who leads there. Nobody confirms their own relationship.
  - The declared birth date reaches the school's record of the child with the application or enrollment, when that record has none.
- **API**: `requestAccountSignup`, `completeAccountSignup` (public), `addMyChild`, `listGuardianDeclarations`, `confirmGuardianDeclaration`. OpenAPI and SDK regenerated; only additions. The session presents the family pages to a person who created a family account, and the learner pages to one who enrolled themself.
- **Web**: `/start/family`, signed out and signed in; **Create a family account** on the sign-in page; **Add a child** in My Family; "Waiting for the school" in a child's access list; a **Guardians** queue in Enrollment.

## Verification

- `family-self-service.test.ts` runs the API as `becomuna_api_runtime`: sign-up, wrong and reused codes, an existing email, adding a child, replay and conflict, another family and another organization, confirmation limits, and refused direct table access.
- Web tests, typecheck and lint pass, with `db:verify`, `migrations:check`, `contracts:check`, `foundation:check`, `brentwood:audit` and `brentwood:pages`.
- A production web build against a local API: sign up from the sign-in page, add a child, open the child, return Home. The confirmation queue is covered by the integration test and was not walked in a browser.

## Remaining work

- Allocate and register the migration. It must reach primary **before** the API release, because every session read calls `actor_participation()`. Until it is registered, integration suites that build their database from the manifest fail on this branch.
- A child a school already has on record still needs the school to add the guardian. There is no merge of two records of one child.

## References

- [Schema](../../../../packages/database/schema/forward/0225-family-self-service.sql)
- [Integration test](../../../../apps/api/tests/integration/family-self-service.test.ts)
- [Family start page](../../../../apps/web/src/pages/account-start-page.tsx)
- [Guardian confirmations](../../../../apps/web/src/components/guardian-confirmations.tsx)
