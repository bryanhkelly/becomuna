# December 14, 2026 — WS-00 durable AI execution allocation request

## Meaningful changes

Prepared the WS-00 allocation request and crash/budget verification matrix for WS-AI-EXECUTION-FOUNDATION at branch base `68b39a1c6e35686156dce9cafd98d743d32086b7`. At the original request, main remained `89ad139aa6838851008db037e7d91dbaacf631ae`; its manifest is through 0070 and the active coordination record reserves 0071/0072 for other assignments. **No migration number is allocated by this entry.** No migration artifact, logical-model change, manifest change, primary application, deployment or live-provider activation was made.

The follow-up [durable AI execution schema and command plan](2026-12-14-ai-execution-durability-plan.md) records the owner’s approval for necessary tables/columns and refreshes the reserved ledger through 0073. It specifies the normalized run/execution/attempt, dependency, provider/model capacity and native artifact boundaries while retaining the WS-00 allocation gate.

Added independent concurrent budget reservation and settlement assertions to `apps/api/tests/integration/knowledge-generation-dispatch.test.ts`. Two owner-authorized requests for 60 micros contend for a separate 100-micros cap; exactly one may reserve and one execution row may exist. Two settlement requests using the same expected execution revision must produce exactly one success and `committed:reserved = 10:0`. These assertions use the existing frozen 0066 functions and synthetic native fixture only. Local execution compiled but skipped without a disposable PostgreSQL target; same-head CI is required before claiming the new assertions passed.

### Request to WS-00

Request **one migration allocation**, proposed slug `ai-job-execution-durability`, for WS-AI-EXECUTION-FOUNDATION. The final identifier must be assigned by the migration serial owner after refreshing main and the reserved ledgers; do not infer 0073 from this request.

Requested coordinator decisions:

1. Allocate the migration identifier and authorize scoped edits to the canonical logical model, generated schema and migration manifest from then-current main.
2. Confirm the recommendation to extend the existing 0066 generation execution/accounting model rather than create another job registry, queue service, workflow engine or accounting ledger.
3. Confirm ownership boundaries for generation provenance versus KTP native artifact/readback records. Domain recipe graphs, prompts, rubrics, approval and release remain in their owning modules.
4. Approve fresh and historical-upgrade verification on disposable/isolated PostgreSQL only. Primary `becomuna_v1`, production roles, worker activation and external egress remain separately authorized actions.
5. Review the compatibility/backfill rules below, especially the prohibition on inferring job types or retrying ambiguous historical executions.

### Existing 0066 behavior to preserve

- `generation_budgets` row locking makes reservation and budget update atomic with execution insertion.
- `generation_executions` pins operation key, organization, budget, actor, source asset/digest, rights grant, provider connection, request digest, configuration revision, authorization expiry and reserved amount.
- `claim_generation_execution` locks and commits a one-use claim before provider invocation. Competing workers cannot both claim the same reserved operation.
- Receipt recording compares operation, request, configuration and revision; stale or replayed receipts fail.
- Submitted/uncertain operations retain reservations and cannot be blindly repeated. Settlement records actual charges above the cap and prevents new overspend.
- Tables remain inaccessible to ordinary application and worker roles. Only restricted functions execute; the current fixture admission intentionally permits only the synthetic native connection.
- Frozen migration 0066 and its accepted fixtures/scenarios must remain byte-for-byte historical artifacts. Changes belong only in the newly allocated migration.

### Gaps requiring the allocated migration

The current `state` combines accounting and execution progress. `revision` is an optimistic mutation token, not a worker lease fence. `expires_at` is authorization expiry, not a queue deadline. There is no durable run/group identity, job/contract/policy snapshot, scheduling lane/priority, lease owner/generation/expiry, dependency link, cancellation workflow, linked reroute identity, provider reference/actual model/usage/price basis, or durable composite recovery. The pure TypeScript capacity and composite contracts do not persist any of these facts.

Recommended minimal canonical extension:

| Area                     | Requested contract and invariants                                                                                                                                                                                                                                   |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Work versus accounting   | Preserve the existing accounting `state` semantics for compatibility and add a distinct work/execution state. Do not encode the cross-product of queue, validation and settlement into one ambiguous state.                                                         |
| Run and attempt identity | Add durable run identity, attempt number/bound and a link to the prior execution for explicit reroute. Initial execution can use `run_id = id`; every reroute requires a new operation key, rights/budget admission and reason code.                                |
| Job and policy snapshot  | Persist registered job type/version, contract/configuration/policy/adapter revisions and safe route evidence. Do not store prompts, credentials or arbitrary tool grants.                                                                                           |
| Scheduling               | Persist lane, bounded priority, execution deadline, queue timestamps and safe denial/disposition codes. Derive capacity from canonical records under restricted commands; do not add a second in-memory or database ledger.                                         |
| Lease and fencing        | Add lease owner, monotonically increasing lease generation and expiry. Claim, renew, receipt, completion and cancellation compare owner/generation/revision. Late workers cannot attach output or publish.                                                          |
| Dependencies             | Add a narrowly scoped generation dependency relation with organization, run/execution identities and required accepted output digest. Restricted admission rejects self/missing/cyclic/cross-tenant dependencies. Domain recipe orchestration remains domain-owned. |
| Cancellation             | Add cancellation request/completion timestamps and safe reason codes. Unsubmitted cancellation releases the exact reservation atomically; submitted/uncertain cancellation requires provider reconciliation and cannot promise charge reversal.                     |
| Provider evidence        | Persist requested/actual model, provider reference, token usage with actual/estimated/unknown status and price revision. Unknown usage/cost remains unknown; no fabricated estimate or duplicate settlement.                                                        |
| Artifact boundary        | Retain `artifact_digest` and bind durable output references to canonical Files/KTP artifacts. Machine acceptance remains distinct from native import, human approval and release.                                                                                   |

Recommended restricted-command behavior:

- Admission locks the applicable budget/capacity records, validates actor/rights/destination/dependencies and writes intent plus reservation atomically.
- Ready-job claim rechecks deadline, grants, dependencies and tenant/provider/model capacity, increments lease generation and commits before any network call. No network call occurs inside a database transaction.
- Renewal and every completion/callback compare the full fence. Duplicate delivery is idempotent only for the same immutable result; conflicting replay fails without mutation.
- Explicit reroute is possible only from a definitive failed disposition. Submitted, reconciling or uncertain prior work blocks reroute and automatic retry.
- Settlement/cancellation lock budget and execution in a consistent order, preserve unknown/actual charges and emit the existing canonical domain-event lineage.
- No direct table privileges are granted to `becomuna_app`, `becomuna_generation_worker` or PUBLIC. New functions use fixed search paths, least privilege and organization-scoped checks.

Historical upgrade rules must be conservative:

- Backfill initial run identity and zero lease/attempt values transactionally where structurally valid.
- Do not infer a job type from operation keys, source assets or prompt content. Legacy fixture-only rows may require an explicit legacy contract marker while all new admissions require complete typed metadata.
- Historical submitted/uncertain rows without authoritative provider evidence must enter a blocked/reconciliation disposition, never an automatically retryable queue.
- Existing accepted/receipted artifacts must retain their original digests and accounting; migration must not approve, publish or settle them without authoritative evidence.
- Fresh install, upgrade from the immediate accepted predecessor and compiled-schema catalogs must match in columns, constraints, indexes, functions and privileges. Re-running the migration must refuse duplicate application through the canonical ledger.

## Verification

### Current evidence

- API typecheck passed after the new concurrent assertions.
- The restricted integration test compiled and **skipped locally** because no disposable PostgreSQL target is configured. It is not locally counted as passed.
- Existing restricted claim/receipt/uncertainty/settlement coverage was included in canonical `verify` at final head `68b39a1c`, run `49301477275`; the new concurrent assertions were added afterward and require a new run.
- No external provider, paid request, copyrighted/private source transmission, migration application or deployment was used.

### Crash-window and recovery matrix

“Existing” identifies current executable coverage, not a claim that the entire crash scenario is complete. “Migration required” means implementation cannot begin in the shared schema until WS-00 allocates/coordinates the change.

| ID    | Injection point and required assertion                                                                                                                                                         | AEF      | Current disposition                                                                                        |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | ---------------------------------------------------------------------------------------------------------- |
| CR-00 | Terminate before reservation commit. After restart, either the complete intent/reservation exists or neither exists; same-key admission is safe and no provider call occurred.                 | 08/09    | Transaction behavior exists; explicit fault-injection evidence needed.                                     |
| CR-01 | Terminate after reservation commit and before claim. A restarted eligible worker claims once; deadline/rights recheck occurs and no charge is fabricated.                                      | 07/08    | Reserved state exists; restart readback test needed.                                                       |
| CR-02 | Terminate after claim commit and before provider invocation. No automatic repeat occurs; the operation reconciles/blocks with reservation intact because submission is uncertain.              | 07/08    | Claim blocks a second dispatch; durable crash/readback disposition needed.                                 |
| CR-03 | Terminate after possible provider submission but before receipt. Preserve provider reference where known, reservation and uncertainty; block retry/reroute until authoritative reconciliation. | 06/08/09 | Synthetic uncertainty and restricted readback exist; process-crash/provider-reference evidence incomplete. |
| CR-04 | Terminate after provider receipt and before canonical artifact import. Preserve validated output/reference; prevent duplicate canonical import and late publication.                           | 07/08/16 | Requires durable artifact/run linkage and native readback.                                                 |
| CR-05 | Terminate after artifact import and before settlement. Read back the exact artifact, retain reservation, settle once and reject conflicting replay.                                            | 08/09    | Receipt/settlement primitives exist; imported-artifact crash window remains open.                          |
| CR-06 | Deliver callback/completion after lease expiry or cancellation. Stale fence cannot attach output, change terminal state, publish or settle again.                                              | 07/10/11 | Pure fencing only; migration and authenticated duplicate-delivery tests required.                          |
| CR-07 | Disconnect during streaming or cancel during remote submission. Stop local admission/publication, request supported remote cancellation and reconcile actual/unknown charge.                   | 09/10    | Open; current initial adapters are synchronous and no streaming semantics are claimed.                     |

### Budget, claim and settlement matrix

| ID    | Concurrent operation and required durable readback                                                                                                                     | AEF         | Current disposition                                                                 |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------- |
| BG-01 | Two workers claim one operation. Exactly one provider invocation and receipt; independent SQL readback confirms committed claim before work.                           | 07          | Existing restricted integration; canonical verify green at 68b39a1c.                |
| BG-02 | Same operation/digest is replayed after completion. No second provider call, artifact or canonical effect; conflicting digest fails.                                   | 07          | Existing gateway replay denial; conflicting cross-run durability remains in matrix. |
| BG-03 | Wrong configuration/revision and duplicate receipt arrive. Mutation returns false and original artifact/accounting remain unchanged.                                   | 07          | Existing SQL scenario and unit coverage.                                            |
| BG-04 | Two reservations of 60 contend for cap 100. Exactly one succeeds; reserved total is 60 and one execution row exists.                                                   | 09          | **Added in this branch; local compile/skip, CI pending.**                           |
| BG-05 | Two settlements use the same expected revision. Exactly one commits; committed/reserved amounts are 10/0 and replay cannot double charge.                              | 09          | **Added in this branch; local compile/skip, CI pending.**                           |
| BG-06 | Actual charge exceeds the cap. Actual cost is retained and subsequent reservations fail; no silent clipping.                                                           | 09          | Existing SQL scenario; concurrent follow-on admission can be expanded.              |
| BG-07 | Provider outcome is uncertain. Reservation remains and retry/reroute is denied until reconciliation.                                                                   | 06/08/09    | Existing unit and restricted integration coverage.                                  |
| BG-08 | Cancellation races claim or settlement. Only unsubmitted cancellation releases reservation; submitted/uncertain charge remains explicit.                               | 08/09/10    | Migration required for durable cancellation workflow and race tests.                |
| BG-09 | Usage is missing or estimated and actual price is unknown. Persist status explicitly; do not invent tokens/cost or settle an unsupported actual.                       | 09/16       | Typed result distinguishes usage; durable provenance/settlement migration required. |
| BG-10 | Cross-tenant reservation, dependency, claim, callback and settlement are attempted under restricted roles. Every operation denies without mutation or data disclosure. | 04/07/09/13 | Existing role/table denials; complete cross-tenant race matrix requires migration.  |

### Durable scheduling and composite matrix

| ID    | Required evidence                                                                                                                                                     | AEF      | Current disposition                                                   |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- | --------------------------------------------------------------------- |
| SC-01 | Saturate background work while interactive jobs retain reserved capacity; enforce tenant/provider/model caps and bounded backlog atomically across workers.           | 10       | Pure admission tests only; durable contention migration required.     |
| SC-02 | Expire deadlines and renew/expire leases across restart. Ready eligible work resumes; ambiguous submitted work blocks rather than repeats.                            | 07/08/10 | Migration required.                                                   |
| SC-03 | Validate missing/cyclic dependencies durably. Independent ready children execute concurrently and accepted siblings retain exact artifacts after failed-child resume. | 11       | Pure graph tests only; durable relation/recovery migration required.  |
| SC-04 | Correct a defective layer and affected descendants within bounded attempts/budget. Unaffected accepted artifacts and released versions remain unchanged.              | 11/12    | Domain correction plus durable descendant invalidation remain open.   |
| SC-05 | Complete real consumer execution and read the result through the native lesson/API path; no unauthorized publication occurs at any injection point.                   | 13/15/16 | KTP/native owner acceptance and disposable browser proof remain open. |

### Execution after allocation

1. Rebase/merge then-current main and confirm the allocated identifier and immediate frozen predecessor with WS-00.
2. Implement the logical model, forward/wrapper migration, generated schema, manifest and restricted scenario in one scoped change; never modify frozen 0066.
3. Extend the existing dispatch repository/gateway without changing consumer job semantics or creating a parallel engine.
4. Execute the matrices against isolated fresh and upgraded databases with fault injection and independent SQL readback. Record exact failures rather than skipping to green.
5. Run affected unit/restricted suites and both canonical CI jobs on the same proposed head. Live-provider and native gates remain separate and must not be inferred from synthetic database success.

## Remaining work

WS-00 must allocate/coordinate the migration before schema implementation. The new concurrent accounting assertions must execute in CI. Durable scheduling, leases, dependencies, cancellation and provenance then require implementation and the full matrix above. Separate owner approval remains necessary for live Gloo/OpenAI credentials, budget, destination and egress. KTP owns actual native lesson import/readback and release acceptance. No GAP identifier or migration number was self-assigned.

## References

[WS-00](../../../api/workstreams/WS-00.md), [execution brief](../../intake/ai-execution-foundation/EXECUTION-BRIEF.md), [AI execution contract](../../../engineering/AI-EXECUTION.md), [detailed durability plan](2026-12-14-ai-execution-durability-plan.md), [0066 evidence](2026-12-10-generation-execution-accounting-0066.md), [initial AEF evidence](2026-12-14-ai-execution-foundation.md), [draft PR #142](https://github.com/bryanhkelly/becomuna/pull/142).
