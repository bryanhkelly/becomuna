# Phase 03 — Repository cleanup and functional baseline

Version 1.0 | Serial execution | Becomuna API | Single integration owner

## Assignment and entry gate

Execute only after [Phase 02](02-CONSOLIDATION.md) functional acceptance has been recorded, including any explicit owner-approved environmental deferral. Read [serial execution rules](README.md). Preserve all accepted product behavior and history. This phase makes the repository trustworthy and understandable; it does not add new business functionality, change the API or redesign the database.

Confirm the current main revision, passing exact-head CI, canonical manifest, generated contracts and workstream acceptance record. Record the starting revision. Protect uncommitted local changes; no force push, hard reset, blanket deletion, history rewrite, or deletion of the primary branch. If a functional defect or unincorporated retained capability is discovered, return to Phase 02 closure, then re-enter cleanup.

## 03A — Reconcile branch and pull request history

Observed at reviewed main 32b8ba0 (December 3, 2026 Pacific): no open PRs; five recent implementation PRs #9, #12, #14, #15 and #16 marked merged; 13 remote branches excluding main. Re-fetch actual refs, inspect all open/closed PRs, verify ancestry and meaningful content. Closed or merged is not by itself proof of retained behavior. Retire old refs only after confirming all agents have stopped and no active PR depends on them.

At the reviewed snapshot, the following 12 tips were ancestors of or identical to main. Verify again immediately before deletion:

- copilot/api-integration-recovery
- copilot/ws-03
- copilot/ws-04
- copilot/ws-07
- ws05-receipt-integration
- ws-06-task-slice
- ws-08-commerce-projections
- cursor/api-foundation-8430
- cursor/foundation-closure-8430
- cursor/ws01-acceptance-66f6
- cursor/ws01-identity-binding-66f6
- cursor/ws01-identity-organizations-66f6

Special case: cursor/ws-02-programs-enrollment-3b39 diverged (seven unique commits by ancestry at snapshot). Its four Programs module files and all 0006–0009 forward/wrapper migration files were byte-identical to current main; the integration test and shared/docs/generated files differed. Inspect every unique commit, patch-equivalent change and changed path, including tests, permissions, docs, registry, compiler and SDK. Determine whether the differences are intentional supersession or missing requirements. Do not merge old generated artifacts or the obsolete branch wholesale. If meaningful work is missing, preserve it and integrate the minimal correction in Phase 02. Otherwise retain the tip in an annotated recovery tag or other agreed durable reference before retirement, record the content reconciliation and retire the branch.

Use normal git ancestry and patch inspection (git merge-base --is-ancestor, git log --left-right --cherry-pick, git diff) or equivalent GitHub evidence. Review branch list and deletion candidates before mutation; only delete exact reconciled refs under the owner's cleanup authorization. Use ordinary branch deletion, not force or a wildcard. Do not delete local branches/stashes with unique work. Re-fetch/prune after retirement, confirm main and baseline refs still exist.

Reconcile each PR against accepted source/evidence; do not reopen merged PRs merely because branch names remain. Close obsolete/duplicate unmerged PRs only after preserving useful work and posting disposition. No unresolved active development PR may be hidden by closing it.

## 03B — Resolve integration issues

Inspect current issue bodies and comments, link exact accepted commit, scenario and CI evidence, and close only resolved scope.

- #13: prior combined-main formatting failure was resolved by green run 47286872609; reconfirm exact current CI before closure.
- #8: reconcile conference idempotency, replacement replay, receipt validation, privacy and lifecycle acceptance.
- #11: reconcile learning authoring, self-paced, assessments and remaining teacher guides, standards/files and final completion policy.
- #10: reconcile communications route registration, canonical SQL, notification events, CRM/campaign/survey and assurance execution. Preserve genuine provider or disclosure dependencies as separate, narrowly scoped tracked work, not as false completion.

Check issue #7 and all already closed items for any remaining material scope when useful. Do not close unrelated product issues. Keep a concise issue disposition in the existing handoffs; no separate tracking platform.

## 03C — Make documentation reflect the integrated platform

Reconcile actual source, manifest, generated contract, CI and completed scenario evidence. Do not promote a status just because an endpoint exists.

- README.md: current product architecture, setup, actual module inventory, generated API/SDK, canonical database, verification commands, environment limitations and active serial phases.
- AGENTS.md and .github/copilot-instructions.md: one serial integration owner, no obsolete instructions to start parallel workstreams or force a foundation phase; keep permanent engineering standards.
- docs/api/workstreams/WS-00.md and 00-EXECUTION-AND-COORDINATION.md: record foundation closure and completed coordination, preserve seam ownership and historical evidence, point to active serial directives.
- 00-COPILOT-INTEGRATION.md and WS-03–08 DIRECTIVE.md: preserve business requirements, original scenario IDs and acceptance history; mark historical parallel execution instructions superseded by serial phases. Archive execution-only material under an appropriate existing docs location if useful, with links updated. Do not discard retained requirements or evidence.
- All eight workstream capability matrices, consumer contracts, legacy dispositions, scenario registers and handoffs: current operation IDs, actual migration numbers, source commit, exact CI and verification modes. Standardize handoff naming only if all links remain valid. Preserve branch-era results as history, not current claims.
- WS-03: replace proposed 0010-instruction-delivery references with actual 0014-instruction-delivery where describing current integration. WS-05: 0010 proposal to actual 0013-ws05-conference-lifecycle. WS-06: actual 0015-ws06-launch, correct prior disconnected instruction statement and school/first-session evidence. WS-07: actual 0012-communications, reconcile stale blockers and scenario coverage. WS-08: actual 0010-commerce, update dependencies and executed funding/marketplace/subscription evidence only where proven.
- docs/capabilities/registry.csv and foundation component registry/catalog: reconcile umbrella and child capability status, actual consumers, stable operation IDs, tests and evidence; retain real deferred/external scope.
- packages/database/PROVENANCE.md and docs/API-HANDOFF.md: all actual canonical migrations and hashes, primary versus isolated/CI evidence, grants, source commands and runtime status. Do not alter immutable migration artifacts or falsify old provenance.
- Fixture manifest, reference workflows and consumption guide: actual integrated suites, disposable database names, stable synthetic ecosystem, test issuer, explicit remote verification constraints and real generated SDK usage.

## 03D — Remove redundant execution material safely

Inspect the remaining WS-07 SQL candidates and SQL integration files under docs/api/workstreams/ws-07. Compare all functions/signatures and behaviors to canonical forward artifacts and actual test fixtures. If redundant executable candidate code has been fully integrated, remove it from the active tree and retain the original commit/path/verification reference. Move or retain genuinely useful SQL fixtures in the existing canonical test/fixture location and ensure their execution and evidence are preserved. Do not delete candidate code that contains a still-required unimplemented behavior; return to functional closure.

Remove obsolete recovery scripts, agent-specific transient artifacts, logs and duplicate documentation only after verifying no build, test, provenance, migration, SDK or consumer references remain. Preserve historical CAN OS references, the retained Brentwood package, required fixture/test files, immutable migrations, generated artifacts and engineering guardrails. Do not use bulk git clean, recursive branch deletion, or a speculative repository reorganization.

Review tracked files for accidental secrets, generated temporary files, duplicate instructions and stale broken links. Never expose secrets in logs; follow repository secret remediation process if found. Do not rotate shared credentials as a routine cleanup action.

## 03E — Establish the functional baseline

Run full exact-head verification after cleanup. Since this is a behavior-preserving phase, compare canonical OpenAPI/SDK and migration hashes against Phase 02 acceptance; any intentional documentation-only changes should not alter product contracts. If behavior changed, review and prove the change or return to Phase 02. Run npm run check, db:apply, db:scenarios, db:migration-equivalence, test:integration, architecture:check, foundation:accept and exact main CI with existing disposable environment. Preserve reference and cross-domain scenarios.

Tag the exact accepted commit with annotated `api-functional-baseline-v1.0` once the full gate is green. Verify the earlier proposed `api-consolidated-v1.0` points to the verified integrated source baseline (not an unverified later commit). Do not overwrite or move existing tags. Push only intended refs and verify both remote tag targets. Record the tags, exact migration manifest, generated contract version, CI run and environment limits in current acceptance documentation.

## Exit gate

- All remote branches reconciled, retained only for an explicit active purpose or safely retired; no unique retained work lost.
- PRs and integration issues reflect real accepted status; unresolved external/policy dependencies remain tracked.
- Current docs are accurate, old parallel instructions superseded, obsolete candidate/execution artifacts removed or explicitly retained with justification, evidence and immutable migrations preserved.
- All checks pass on exact current main; product contracts and database history preserved.
- Verified functional baseline tag exists and points to the accepted revision.

Commit actual cleanup changes and report the retained/deleted refs, PR/issue dispositions, documentation changes, final commit, CI run and tags. Stop before Phase 04. Do not perform architectural alignment, reporting or screen development in this phase.
