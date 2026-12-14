# API reconciliation: staff invitation withdrawal

## Revision and scope

Implementation revision: `8505e2ca826268abfbe75658acc796f8c2133372`; this evidence note is updated in the following documentation commit.

Becomuna baseline: `0ac1404a7b1de60deb4dc12a448c9312f25a93a0` (rebased from `64dc8e15f59270612a73d25a01f0c50006fbe2a1`). Brentwood reviewed main: `46da0ea6b35946df117ebccad84c956bef4896b3`, including the invitation-withdrawal addendum in `docs/development/log/2026-12/2026-12-13-reference-staff-invitations.md` and REFERENCE-ACCEPTANCE execution brief section 8.

Migration `0072-staff-invitation-withdrawal` was allocated in [WS-00 issue #119 comment 7695271704](https://github.com/bryanhkelly/becomuna/issues/119#issuecomment-7695271704). The curriculum-marketplace owner retains `0071`; this slice does not take, renumber or placeholder that allocation.

## Meaningful changes

WS-API-RECONCILIATION extends the existing Organization module with `withdrawStaffInvitation`. `createStaffInvitation` now returns the native invitation identity it already creates, making the exact invitation addressable. Migration `0072` also persists `native_access_invitations.role_assignment_id` with a composite person/assignment foreign key, and the existing issuance command now requires and verifies that exact assignment. Invitation IDs remain independent, so existing secret reissue retains its new-ID history behavior. Legacy invitation rows remain unbound because their original assignment cannot be established safely; they cannot be paired heuristically through the withdrawal command.

The new restricted withdrawal command revokes the matching pending native invitation and role assignment atomically, preserves the first explicit `withdrawn_at` timestamp on exact replay, and rejects accepted invitations, activated assignments, different-person pairs and same-person wrong-assignment pairs. It permits completion when a prior role-only revocation left the native invitation redeemable. `revoked_at` remains the general closure field because reissuance also uses it; `withdrawn_at` distinguishes manager withdrawal from supersession.

`listStaffInvitations` adds scoped, keyset-paginated reload history through the same Organization module and generated SDK. It joins only the persisted exact association, applies directory authorization at the invitation's assignment scope, and projects `invited`, `accepted`, `withdrawn`, `superseded` and `expired` states with names, email, role, scope and lifecycle timestamps. It never returns invitation codes or token digests. Native redemption and external assignment acceptance both project `accepted`; superseded rows retain that state even when their assignment is later accepted. Unbound legacy rows stay outside this projection because their readable scope cannot be proven.

The WS01-09 generated-SDK journey covers two independent invitations, distinct invitation identities, persisted exact assignment associations, cross-tenant and same-organization non-manager history/withdrawal denial, different-person and same-person wrong-assignment denial without mutation, scoped keyset history without secrets, superseded reissue, native and external accepted projections, withdrawn projections, matching persisted withdrawal timestamps after fresh sign-in, second-record and unpaired-same-person-assignment isolation, completion after a prior role-only revocation, exact replay, rejected redemption, corrected re-invitation with a new identity and role, accepted-invitation rejection and retained history. SQL is used only for independent persisted readback and to establish the second pending-assignment precondition that the current public assignment command cannot create.

Forward artifact `0072-staff-invitation-withdrawal.sql` SHA-256 is `0cd8ebe89cbd0e6f2bab63813dbbb8bb83573380832b68f27b983dda1ab4dd44`. Compiled schema SHA-256 is `4af9c4a0a288b10bb3ecf17ea1ef9a50cfccd942023b717c9cc020ba63b587f9`. Canonical model SHA-256 remains `c6bad3166e9169be46c7e2162a2ef6e6ad3afab6114614a6492d4c50d5205e56`. No logical-model or frozen-migration change was made. OpenAPI and SDK artifacts were regenerated through their canonical generators; no competing API, domain model, SDK, simulation adapter, reference workflow or production UI was added.

## Verification

- `python packages/database/schema/compile_schema.py --write`, `npm run build:api`, `npm run contracts:generate` and `npm run sdk:generate` completed successfully on the authored implementation. `npm run db:verify`, `npm run contracts:check` and `npm run sdk:check` subsequently passed on the rebased final source. OpenAPI contains 439 operations, including `withdrawStaffInvitation`.
- Full API/SDK/web typechecking and `npm run lint` passed on the exact-association correction. Targeted Prettier checks and `git diff --check` passed; CSV was inspected directly because the repository Prettier installation has no CSV parser.
- `npm run architecture:check` and `npm run foundation:check` passed, with only the existing documented web architecture debt reported. `npm run docs:check` passed 223 Markdown files with zero errors or warnings; all 9 documentation tests passed. The focused operation-access suite passed 3/3.
- `npm run brentwood:check`, `npm run brentwood:test` and `npm run brentwood:audit` passed with zero violations. SDK unit tests passed 30/30.
- API unit tests passed 198/199. The sole failure is the existing `FFmpeg produces a bounded digest-pinned image derivative` test because FFmpeg is unavailable on this machine. It was not bypassed and is unrelated to invitation withdrawal. The focused foundation suite passed 10/10 after correcting the new manifest row to pin the forward-artifact digest.
- `npm run status:repo` and `npm run docs:inventory` both fail with `Invalid migration sequence: 0072-staff-invitation-withdrawal` because allocated predecessor `0071` is absent. This is a recorded dependency, not a passing inventory result.
- Canonical run `49278960558` on exact-pairing evidence head `21b617d9edb7381bb358222ed120d5f605a75525` passed `browser-regression`, including disposable PostgreSQL 18 migration application, synthetic ecosystem seeding, production build and browser regression. `verify` failed at the inventory gate before database integration.
- Canonical run `49283003521` on history evidence head `af8b72f452b755cb170c02c731c17639cc0dea7a` also passed `browser-regression`; `verify` failed at the same inventory gate. The final external-acceptance correction requires its own same-revision run, and neither earlier result is attributed to it.
- At implementation revision `8505e2ca826268abfbe75658acc796f8c2133372`, Brentwood `apps/reference/sdk-reconciliation.ts --current HEAD` passed: 22 simulated commands, 15 mapped, 4 partial and 3 recorded gaps; 15 of 439 Becomuna operations are bound and 424 await binding/disposition. Organization now has 38 registered operations. All existing bindings match the pinned and current Becomuna contracts. This is drift evidence, not a reference-adapter expansion or production-readiness claim.

## Remaining work

- This machine has no local PostgreSQL, Docker or `psql`. WS01-09 has not executed against a database. Its persisted behavior, migration application and migration equivalence require canonical disposable PostgreSQL CI; no local runtime or smoke-test success is claimed.
- Migration `0071` is allocated to curriculum marketplace but is not present on this baseline. Migration-sequence-dependent checks are expected to remain blocked until that predecessor integrates or WS-00 explicitly resequences allocations. No placeholder, sequence-check weakening or competing branch stacking is permitted.
- Both canonical `verify` and `browser-regression` jobs must pass on the same final proposed head, followed by independent review and explicit integration confirmation. No merge, primary migration, deployment, environment acceptance, performance work or package-pin change is claimed.

## References

- [API reconciliation assignment](../../../development/intake/api-reconciliation/README.md) and [execution brief](../../../development/intake/api-reconciliation/EXECUTION-BRIEF.md).
- [WS-01 scenario register](../../../api/workstreams/ws-01/scenario-register.md) and [capability matrix](../../../api/workstreams/ws-01/capability-matrix.csv).
