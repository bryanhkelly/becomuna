# API reconciliation: evidence-derived operational scorecard

## Revision and scope

Implementation revision: `bb033315342393706d4eae3fc9b2f5c78188d6ad`; this evidence log is added in the following documentation commit.

Becomuna baseline: `c0e9ddeb36074b951a5a39c9844b52b495e326e8`. Brentwood reviewed main: `38f0259420ae5bc1f2b834f78dc4d95470733c44`, including REFERENCE-ACCEPTANCE execution brief section 8. Migration `0070-operational-scorecard` was coordinated in [WS-00 issue #118](https://github.com/bryanhkelly/becomuna/issues/118#issuecomment-7688147455).

## Meaningful changes

WS-API-RECONCILIATION extends the existing `getExecutiveScorecard` projection from six to nine metrics by admitting the existing `class_enrollment_records`, `attested_attendance` and `attendance_present_or_late_rate` metric versions. It preserves the canonical capture, source lineage, coverage attestation, independent review, correction/supersession, restricted-role authorization and missing-versus-zero behavior. No live unreviewed aggregation, endpoint, domain model, SDK, simulation adapter or production UI wiring was added. The dormant `ws09f-enrollment-reach-candidate.sql` projection was not promoted; its unrun scenario was replaced by coverage of the canonical executive scorecard.

The rollback-safe WS09F scenario captures four metrics through the restricted actor runtime and independently reviews their coverage and observations. On canonical operational facts it verifies two enrollment records for one distinct learner, one current `late` attendance decision superseding the earlier `present` decision, and a 100 percent present-or-late rate. It also verifies nine catalog rows, null values before approval and after revocation, source correction lineage, wrong-period missingness, foreign-organization and restricted-role denial, and invalid-period rejection. WS09E and the existing communications API journey now require all nine metrics.

Migration `0070-operational-scorecard` changes only the existing scorecard function. Its forward artifact SHA-256 is `7a5c41dc85aa55fa747604b7377969f3dcc86aea3f5111feac56744afa638bce`; compiled schema SHA-256 is `031a9df9a1052195edcc766833dd9c5be65e513a7cdb6c9ade099cbd56294c52`. Canonical model SHA-256 remains `c6bad3166e9169be46c7e2162a2ef6e6ad3afab6114614a6492d4c50d5205e56`. No logical-model change or frozen-migration edit was made.

## Verification

At implementation revision `bb033315342393706d4eae3fc9b2f5c78188d6ad`:

- `python packages/database/schema/compile_schema.py --check` passed. OpenAPI and SDK generation/checks passed without generated-contract changes; 437 operations remain registered.
- `npm run status:repo` passed with 70 migrations through `0070-operational-scorecard`; `npm run docs:inventory` completed against the dirty pre-commit source and reported the same migration and operation inventory.
- Brentwood `apps/reference/sdk-reconciliation.ts --current HEAD` passed: 22 simulated commands, 15 mapped, 4 partial and 3 recorded gaps; 15 of 437 Becomuna operations are bound and 422 await binding/disposition, including 11 Reporting operations. All existing bindings match the pinned and current Becomuna contracts. These are drift checks, not coverage or production-readiness claims.
- `npm run lint`, full API/SDK/web typechecking and focused Prettier checks passed. `git diff --check` passed before the implementation commit.
- Focused reporting HTTP tests passed 3/3. Architecture, foundation registry, Brentwood artifact/test/audit and scenario-runner/migration-script syntax checks passed. Existing documented web architecture debt remains unchanged.
- API unit tests passed 198/199. The sole failure is the existing `FFmpeg produces a bounded digest-pinned image derivative` test because FFmpeg is unavailable on this machine. It was not bypassed and is unrelated to reporting.
- Baseline main run [49215596436](https://github.com/bryanhkelly/becomuna/actions/runs/49215596436) passed both `verify` and `browser-regression` on `c0e9ddeb`, including disposable fresh/upgrade reporting and migration-equivalence acceptance. This is baseline evidence only, not acceptance of the reporting branch.

## Remaining work

- This machine has no local PostgreSQL or Docker runtime. The new WS09F scenario, fresh/populated-upgrade reporting acceptance, migration equivalence and the updated communications integration journey require canonical disposable PostgreSQL CI. They are not claimed as locally executed.
- Both canonical jobs must pass on the final proposed head, followed by independent review and explicit integration confirmation. No merge, primary migration, deployment or environment acceptance is claimed here.
- The scorecard exposes reviewed captured evidence; it does not automatically aggregate live operational rows or certify source completeness beyond the existing attestation contract.
- No noncredit-credential total is claimed. The canonical catalog has academic credit awards but no noncredit-credential metric, so completion or academic credit must not be relabeled to fill that gap.
- Performance work, package-pin changes, reference workflow edits and production UI integration remain outside this slice.

## References

- [WS09F operational scorecard acceptance scenario](../../../../packages/database/schema/reporting/ws09f-operational-scorecard-scenario.sql).
- [API reconciliation assignment](../../../development/intake/api-reconciliation/README.md) and [execution brief](../../../development/intake/api-reconciliation/EXECUTION-BRIEF.md).
- [PR #136](https://github.com/bryanhkelly/becomuna/pull/136) and [initial proposed-head run](https://github.com/bryanhkelly/becomuna/actions/runs/49221561895).
