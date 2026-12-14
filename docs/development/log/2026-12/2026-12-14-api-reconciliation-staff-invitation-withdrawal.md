# API reconciliation: staff invitation withdrawal

## Revision and scope

Implementation revision: `8505e2ca826268abfbe75658acc796f8c2133372`. Integration revision `b8b6b0d5b6ad136cb6eeab74917955fb3adbcfa1` merges main `92510cf53062642462af34a8abbec8f9740ffd3b`; integration-test portability correction: `b4fb1a45107a37d28d84857d9db5f4119f188ebf`. Model/migration correction: `38b75c2c162c5008c98baf3fedd290f319a8e10b`. This evidence note is updated in the following documentation commit.

Migration `0071-curriculum-marketplace` is now integrated through PR #139. Brentwood reviewed main: `46da0ea6b35946df117ebccad84c956bef4896b3`, including the invitation-withdrawal addendum in `docs/development/log/2026-12/2026-12-13-reference-staff-invitations.md` and REFERENCE-ACCEPTANCE execution brief section 8.

Migration `0072-staff-invitation-withdrawal` was allocated in [WS-00 issue #119 comment 7695271704](https://github.com/bryanhkelly/becomuna/issues/119#issuecomment-7695271704). Its wrapper now requires the frozen 0071 ledger row; no migration was renumbered, replaced or added as a placeholder.

## Meaningful changes

WS-API-RECONCILIATION extends the existing Organization module with `withdrawStaffInvitation`. `createStaffInvitation` now returns the native invitation identity it already creates, making the exact invitation addressable. Migration `0072` also persists `native_access_invitations.role_assignment_id` with a composite person/assignment foreign key, and the existing issuance command now requires and verifies that exact assignment. Invitation IDs remain independent, so existing secret reissue retains its new-ID history behavior. Legacy invitation rows remain unbound because their original assignment cannot be established safely; they cannot be paired heuristically through the withdrawal command.

The new restricted withdrawal command revokes the matching pending native invitation and role assignment atomically, preserves the first explicit `withdrawn_at` timestamp on exact replay, and rejects accepted invitations, activated assignments, different-person pairs and same-person wrong-assignment pairs. It permits completion when a prior role-only revocation left the native invitation redeemable. `revoked_at` remains the general closure field because reissuance also uses it; `withdrawn_at` distinguishes manager withdrawal from supersession.

`listStaffInvitations` adds scoped, keyset-paginated reload history through the same Organization module and generated SDK. It joins only the persisted exact association, applies directory authorization at the invitation's assignment scope, and projects `invited`, `accepted`, `withdrawn`, `superseded` and `expired` states with names, email, role, scope and lifecycle timestamps. It never returns invitation codes or token digests. Native redemption and external assignment acceptance both project `accepted`; superseded rows retain that state even when their assignment is later accepted. Unbound legacy rows stay outside this projection because their readable scope cannot be proven.

The WS01-09 generated-SDK journey covers two independent invitations, distinct invitation identities, persisted exact assignment associations, cross-tenant and same-organization non-manager history/withdrawal denial, different-person and same-person wrong-assignment denial without mutation, scoped keyset history without secrets, superseded reissue, native and external accepted projections, withdrawn projections, matching persisted withdrawal timestamps after fresh sign-in, second-record and unpaired-same-person-assignment isolation, completion after a prior role-only revocation, exact replay, rejected redemption, corrected re-invitation with a new identity and role, accepted-invitation rejection and retained history. SQL is used only for independent persisted readback and to establish the second pending-assignment precondition that the current public assignment command cannot create.

Forward artifact `0072-staff-invitation-withdrawal.sql` SHA-256 is `aaf85400b229c741928891d693fc387ae4adcd8a487cc89eee0c63e73c477adf`. The integrated compiled schema SHA-256 is `93016a2ae2e40b0240786bcd25329b8a1903cf65c001fa7171231af12a18e759`, and current logical-model SHA-256 is `5a6e50419e8c00db1fce013fef052664a999413f4912e1a7a7f7a5fd7076f82f`. The 0072 manifest pins match those current artifacts. The not-yet-integrated 0072 artifact now uses the repository's established idempotent column, constraint and index pattern; frozen 0071 was not changed. OpenAPI and SDK artifacts were regenerated through their canonical generators; no competing API, domain model, SDK, simulation adapter, reference workflow or production UI was added.

## Verification

- `npm run status:repo` and `npm run docs:inventory` pass on correction `38b75c2`: 72 migrations, latest `0072-staff-invitation-withdrawal`, next candidate `0073`, and 458 OpenAPI operations. `npm run db:verify` confirms the compiled schema matches logical model `5a6e50419e8c`.
- `npm run sdk:prepare`, API and SDK typechecking, focused ESLint and Prettier checks, `git diff --check`, `npm run architecture:check` and `npm run foundation:check` passed. Architecture reported only the existing documented web debt.
- `npm run docs:check` passed 232 Markdown files with zero errors or warnings before this evidence update; all 9 documentation tests passed. Operation-access tests passed 3/3, foundation acceptance registry validation passed, and SDK tests passed 30/30.
- On disposable PostgreSQL 18.7, canonical `npm run db:apply` passed with 438 tables, 3,498 columns, 87 partial unique indexes, 133 triggers and 38 RLS-enabled tables. `npm run db:migration-equivalence` passed: fresh installation, historical upgrade and compiled catalogs match, including ordered application of 0071 and 0072 and second-run skipping.
- Direct catalog comparison across the fresh, upgraded and compiled databases confirmed identical `native_access_invitations` column order, nullability, constraints and indexes, including the exact assignment/person foreign key, withdrawal check and assignment index.
- The complete `organization-journeys.test.ts` generated-SDK integration file passed 13/13 after the correction, including WS01-09 and permanent ecosystem acceptance. The earlier portability correction `b4fb1a4` makes four SQL assertions explicitly return stable `t`/`f` values without weakening their conditions.
- Independent post-run SQL readback found six WS01-09 invitation rows, all six bound to exact assignments and two with withdrawal timestamps. Direct withdrawal persisted matching invitation/assignment timestamps; the separate role-only revocation completion retained its valid earlier role timestamp. The same-person wrong assignment remained unrevoked.
- Canonical run `49355524317` on prior head `59357df1` passed `browser-regression` but failed `verify` during `db:apply` because the logical model omitted the columns, foreign key and withdrawal check introduced by 0072. Correction `38b75c2` fixes that defect rather than bypassing the check. Earlier canonical results are historical only; both canonical jobs must run again on the final evidence head.

## Remaining work

- Both canonical `verify` and `browser-regression` jobs must pass on the same final proposed head, followed by independent review and separate explicit merge approval. Local WS01-09 and migration-equivalence success does not replace those canonical gates.
- No merge of this PR, primary migration, deployment, environment acceptance, performance work or package-pin change is claimed.

## References

- [API reconciliation assignment](../../../development/intake/api-reconciliation/README.md) and [execution brief](../../../development/intake/api-reconciliation/EXECUTION-BRIEF.md).
- [WS-01 scenario register](../../../api/workstreams/ws-01/scenario-register.md) and [capability matrix](../../../api/workstreams/ws-01/capability-matrix.csv).
