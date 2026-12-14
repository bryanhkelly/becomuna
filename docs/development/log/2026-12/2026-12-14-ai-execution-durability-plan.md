# December 14, 2026 — Durable AI execution schema and command plan

## Meaningful changes

### Status and authorization

The owner approved the required durability work and explicitly authorized necessary tables and columns: “ok. but if we need tables or columns do it. do this the right way.” This authorized the canonical design and scoped implementation after WS-00 allocation. A later owner instruction conditionally authorized migration, merge and continuation only after complete acceptance; primary application, deployment, worker activation, live paid provider calls and secret transfer remain distinct recorded actions.

This plan was originally prepared at branch head `a10f6446d46036c22ebbc9b738bad7fa18bc6200`, when main was `89ad139aa6838851008db037e7d91dbaacf631ae` and no identifier had been allocated. WS-00 subsequently allocated **0074-ai-job-execution-durability** in issue #119 comment `7711672828`. The implementation is reconciled through registered predecessor 0073 at main `b167bea19c2138c1504378536ce08bcf4125d51d`; local implementation base is `579a0018d3de9337bbc8117493f261fb98e27286`.

Frozen 0066, 0067 and 0071–0073 remain unchanged. No generated artifact was hand-edited. Primary `becomuna_v1`, production roles, provider activation and external egress remain separately recorded gates. Current implementation and disposable verification are recorded in the [0074 integration record](../../../../packages/database/schema/closure/ai-job-execution-durability-integration.md).

## Design decision

Extend the canonical 0066/0067 boundary rather than introduce another queue, workflow engine, provider account registry or budget ledger.

- `generation_runs` is the durable logical job and scheduling entity. It is not a second queue service: its restricted commands are the queue machinery for the existing generation execution boundary.
- `generation_executions` remains the one-use reservation/accounting entity. An initial operation or an explicitly authorized reroute has its own execution row, operation key, rights snapshot and reservation.
- `generation_execution_attempts` preserves each lease/dispatch history and provider evidence. A lease renewal does not erase prior evidence; a reroute does not overwrite the prior operation.
- `generation_run_dependencies` is the narrow durable dependency relation. Domain recipes still own graph semantics, correction policy, prompts, rubrics, approval and release.
- `generation_provider_models` extends the canonical provider connection with tenant/model routing and capacity configuration. `provider_connections` remains the only account/credential-reference boundary. The TypeScript provider registry becomes a projection of these canonical records, not a competing registry.
- `production_candidates` remains the KTP native candidate/evaluation boundary. It receives an exact attempt link for typed generated output; no duplicate artifact ledger is introduced.

Machine acceptance, canonical Files attachment, KTP candidate evaluation, native draft acceptance, human approval and release remain distinct.

## Canonical persistence

All new tables are organization scoped, have RLS enabled with no direct table policy bypass, and use organization-composite foreign keys where a relationship crosses tenants. Empty identifiers, malformed digests and unbounded numeric values are rejected. Text reason codes use bounded safe-code formats, not free-form provider errors. No prompt, response text, credential, access envelope or arbitrary tool grant is stored in these operational records.

### 1. New `generation_runs`

| Column                                                                          | Contract                                                                                                                                    |
| ------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`                                                                            | UUID primary key; initial run identity is stable across reroutes.                                                                           |
| `created_at`                                                                    | `timestamptz`, default `clock_timestamp()`.                                                                                                 |
| `organization_id`                                                               | Required organization FK.                                                                                                                   |
| `actor_id`                                                                      | Required verified actor/person FK; never adapter metadata.                                                                                  |
| `parent_run_id`                                                                 | Nullable same-organization run FK; rejects self-parenting.                                                                                  |
| `contract_kind`                                                                 | `typed` or `legacy_fixture`; historical rows never acquire an inferred job type.                                                            |
| `job_type`, `job_version`                                                       | Required only for `typed`; bounded registered identifiers.                                                                                  |
| `input_digest`, `contract_digest`, `authorization_digest`                       | Required SHA-256 digests for typed runs; all three remain null for legacy rows.                                                             |
| `policy_revision`                                                               | Required bounded policy identity for typed runs.                                                                                            |
| `execution_mode`                                                                | `synchronous`, `asynchronous` or `streaming`; legacy rows use `synchronous` only as an explicit legacy contract marker.                     |
| `lane`                                                                          | Existing eight execution lanes; no table or queue is created per lane.                                                                      |
| `priority`                                                                      | Integer from -1000 through 1000; stable ordering is priority, deadline, creation time and ID.                                               |
| `ready_at`, `deadline_at`                                                       | Queue eligibility and optional hard deadline; these do not reuse authorization `expires_at`.                                                |
| `maximum_attempts`                                                              | Integer from 1 through 100; claims and reroutes share this bound.                                                                           |
| `work_state`                                                                    | `queued`, `leased`, `submitted`, `reconciling`, `validating`, `accepted`, `failed`, `blocked` or `cancelled`.                               |
| `revision`                                                                      | Run mutation token, independent of execution accounting `revision`.                                                                         |
| `lease_owner`, `lease_generation`, `lease_expires_at`                           | Owner/fence/expiry; generation starts at zero and never resets across attempts or reroutes. Owner and expiry are both present or both null. |
| `cancellation_requested_at`, `cancellation_requested_by`, `cancellation_reason` | Durable cancellation request and safe reason code.                                                                                          |
| `cancelled_at`                                                                  | Local cancellation completion; does not assert remote cancellation or charge reversal.                                                      |
| `output_digest`                                                                 | Exact accepted machine-output digest, when available.                                                                                       |
| `artifact_asset_id`, `artifact_attached_at`                                     | Nullable canonical Files asset and attachment time; the restricted attach command verifies owner and asset digest.                          |
| `accepted_at`, `finished_at`, `disposition_code`                                | Machine acceptance, terminal/disposition timestamps and safe reason code. Acceptance is not editorial approval.                             |

Constraints and indexes:

- Unique `(id, organization_id)` supports tenant-scoped run/execution/dependency FKs.
- Typed rows require all typed identity/policy fields; legacy rows require all of them to be null. The database cannot infer a legacy job definition.
- `accepted` requires `output_digest` and `accepted_at`; Files attachment additionally requires both artifact fields. A cancelled or terminal run has no live lease.
- Index ready work on `(lane, priority, deadline_at, created_at, id)` with a partial predicate for queued work; index `(organization_id, work_state)` and `(lease_expires_at)` where a lease exists.
- Parent/dependency acceptance never publishes output and never changes a released domain object.

### 2. Extend `generation_executions`

Retain every existing accounting column and state. Add:

| Column                                     | Contract                                                                                                                        |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| `run_id`                                   | Required run FK after backfill; unique with organization for composite relationships.                                           |
| `route_sequence`                           | Zero for the initial operation, strictly increasing for each explicit reroute; unique `(run_id, route_sequence)`.               |
| `reroute_of_execution_id`                  | Null for route zero; otherwise the immediately prior execution in the same run, never self.                                     |
| `reroute_reason`                           | Required safe reason code for a reroute, null otherwise.                                                                        |
| `provider_id`                              | Immutable selected provider snapshot; nullable only for legacy rows.                                                            |
| `requested_model`                          | Requested alias, separate from actual returned model in attempts.                                                               |
| `adapter_version`, `route_policy_revision` | Immutable route evidence for typed operations.                                                                                  |
| `route_evidence`                           | Safe JSON object containing selected/excluded reason codes and configuration identity only; no tenant rights context or prompt. |

Add unique `(id, organization_id)` and `(id, run_id, organization_id)` for composite FKs. Add indexes on `(run_id, route_sequence)` and `(organization_id, state)`. Existing `state`, `revision`, `reserved_micros`, `actual_micros`, `artifact_digest`, `expires_at` and `revoked_at` retain their meanings. A run lease fence is never substituted for the accounting revision.

### 3. New `generation_execution_attempts`

| Column group      | Fields and invariants                                                                                                                                                                                                              |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Identity          | `id`, `created_at`, `organization_id`, `run_id`, `execution_id`, `attempt_number`, `lease_generation`, `worker_id`.                                                                                                                |
| Fencing           | `started_at`, `lease_expires_at`, `ended_at`; unique `(run_id, attempt_number)` and `(run_id, lease_generation)`. At most one open attempt per run.                                                                                |
| Progress          | `state`: `claimed`, `submitted`, `reconciling`, `receipted`, `accepted`, `failed`, `cancelled` or `superseded`; `failure_code` is a safe code only.                                                                                |
| Route evidence    | Immutable provider, requested model, adapter version and configuration revision copied from the admitted execution.                                                                                                                |
| Provider evidence | `provider_reference`, `actual_model`, `price_revision`, `submitted_at`, `receipted_at`; unknown evidence remains null.                                                                                                             |
| Usage             | `usage_status` = `unknown`, `estimated` or `actual`; nullable `input_tokens`, `output_tokens`, `total_tokens`. Unknown has no token values; known usage requires all three nonnegative safe integers and `total = input + output`. |
| Output            | Nullable `artifact_digest`; when present it must equal the execution receipt and, after acceptance, the run output digest.                                                                                                         |

The `(execution_id, run_id, organization_id)` composite FK prevents cross-run evidence. Provider references are unique within an execution when present. Restricted commands may append evidence and renew/close the attempt, but cannot rewrite its identity, route, attempt number or lease generation. Once actual model, reference, usage or receipt evidence is recorded, a conflicting replay fails without mutation.

### 4. New `generation_run_dependencies`

Columns: `id`, `created_at`, `organization_id`, `run_id`, `depends_on_run_id`, `required_output_digest`.

- Primary key `id`; unique `(run_id, depends_on_run_id)` and `(id, organization_id)`.
- Both run relationships use `(run_id, organization_id)` composite FKs. Self-dependency and malformed digest are rejected.
- Rows are immutable. Dependencies are supplied in full when a new run is admitted and must reference already committed runs. Existing runs cannot acquire a new incoming or outgoing edge through a later unrestricted mutation.
- This construction prevents concurrent A→B/B→A insertion: a dependency target must already exist and dependency edges cannot be added to that target afterward. The admission command still performs a recursive cycle check as defense in depth and locks referenced runs in UUID order.
- A dependent becomes ready only when every dependency is machine accepted and its output digest equals `required_output_digest`. Missing, failed, cancelled, blocked or digest-mismatched dependencies never permit egress.

### 5. New `generation_provider_models` and connection policy

`generation_provider_models` columns:

- Identity: `id`, `created_at`, `organization_id`, `connection_id`, `requested_model`, `accepted_actual_models`, `adapter_version`, `configuration_revision`.
- Eligibility: `capability` (`text.generate` in this slice), `output_profiles`, `execution_modes`, `destination`, `regions`, `platform_approved`, `active`, `health_state`, `health_checked_at`.
- Limits/ranking: `maximum_output_tokens`, `maximum_context_characters`, `model_concurrency_limit`, `preference`, `price_revision`.
- Unique `(connection_id, requested_model)` and `(id, organization_id)`; composite FK `(connection_id, organization_id)` to the canonical owner connection. Arrays are bounded, duplicate-free and use known modes/profiles. `active` requires platform approval, current healthy evidence, HTTPS destination and a bounded configuration revision. The table contains no credential or secret value.

Extend `provider_connections` only where account-level persistence is necessary:

- Allow `gloo` and `openai` in the existing provider check. This expands no role grant, creates no connection and activates no egress.
- Add nullable `generation_policy_revision`, `generation_concurrency_limit`, `generation_interactive_reserved` and `generation_backlog_limit` with nonnegative/safe-bound checks. Reserved interactive capacity cannot exceed the connection limit.

Initial tenant-wide limits come from the versioned execution policy and are snapshotted on every run; tenant active/backlog counts are computed under that organization’s budget lock. Connection and model limits are persisted at their canonical scope. No dynamic count is stored in TypeScript memory.

### 6. Extend `production_candidates` at the native boundary

Add nullable `attempt_id` with a composite FK to `(attempt_id, execution_id, organization_id)`. Add a partial unique key on `(attempt_id, artifact_asset_id)` where `attempt_id` is present. Historical authored/legacy candidates retain a null attempt.

For a typed generated candidate, `record_production_candidate` must require the exact attempt and verify:

1. attempt, execution, run, requirement and candidate share the organization;
2. the run is machine accepted with the same output digest;
3. the attached canonical run artifact is the candidate artifact and has the same digest;
4. existing primary-source lineage and evaluation predicates remain unchanged.

This makes post-receipt import replay idempotent without allowing a late attempt to attach to an accepted run. It does not accept a candidate for draft, approve a lesson or publish anything.

## Restricted command contract

Every function is `SECURITY DEFINER` with `SET search_path = public,pg_temp`, explicit input validation and safe domain events. Execute is revoked from PUBLIC by default. New tables have all privileges revoked from PUBLIC, `becomuna_app`, `becomuna_generation_worker` and runtime login roles. Only the named application/worker commands receive execute grants. Provider configuration and activation remain owner-controlled in this slice.

### Admission and provider policy

- `configure_generation_provider_model`: owner-only; validates the canonical connection and normalized policy. Platform approval/activation requires the separate trusted owner command and does not create credentials.
- `admit_generation_run`: application command with verified session/digest, organization permission, typed definition/contract digests, complete dependency set, pinned route and source/rights snapshot. It locks referenced runs and capacity/budget records, validates destination and deadline, then inserts run, dependencies, execution and reservation atomically.
- `reroute_generation_run`: application command with explicit authorization, expected run revision and a new operation key. It requires a definitive failed prior attempt and reconciled/settled prior accounting. Submitted, reconciling or uncertain work blocks reroute. It creates a new execution/reservation in the same run with incremented route sequence; lease generation never resets.
- Existing `reserve_generation_fixture` remains owner-only and creates only `legacy_fixture` runs. Its synthetic-native eligibility is not broadened to Gloo or OpenAI.

### Claim, dispatch and recovery

- `claim_generation_run(worker, requested limit, bounded lease duration)`: selects queued/ready typed runs using `FOR UPDATE SKIP LOCKED`, stable priority/deadline/ID order and a bounded candidate loop. It rechecks deadline, cancellation, rights, provider eligibility and all dependency digests; locks the run, connection, model and tenant budget; derives live tenant/connection/model counts from durable rows; reserves interactive capacity; inserts the attempt; increments run lease generation; and commits before returning dispatch context.
- `begin_generation_attempt(run, attempt, worker, generation, run revision)`: compares the complete fence and transitions execution accounting `reserved → submitted` plus attempt `claimed → submitted` before egress. The worker must not invoke a provider until this command commits. Therefore a crash after claim but before begin is safely requeueable; a crash after begin is ambiguous and blocks blind repeat.
- `renew_generation_run_lease`: compares run ID, attempt ID, worker, lease generation and run revision; extends only a live, noncancelled, deadline-valid attempt. Renewal never changes accounting state or provider evidence.
- `record_generation_attempt_receipt`: full fence plus operation/request/configuration identity, provider reference, actual model, usage/price evidence and artifact digest. Identical replay is idempotent; conflicting replay fails. It preserves evidence even if the process dies immediately afterward.
- `record_generation_attempt_uncertainty`: full fence and any known provider reference; accounting becomes `uncertain`, run becomes `reconciling`/`blocked`, reservation remains and no retry/reroute is admitted.
- `accept_generation_run_output`: full fence and domain validation digest; requires a matching receipt and transitions to machine `accepted` exactly once. It grants no editorial or release authority.
- `attach_generation_run_artifact`: application command with verified actor and full fence/output identity; validates canonical Files owner/digest and attaches the existing asset. It cannot change output content or attach after cancellation/stale fencing.
- `expire_or_recover_generation_run`: a claimed-but-not-started attempt may be marked superseded and safely requeued within attempt/deadline policy. Any attempt that passed `begin_generation_attempt` becomes reconciling/blocked instead of being repeated. Deadline/cancellation cleanup releases a reservation only when accounting is still reserved.
- `reconcile_generation_attempt`: trusted recovery only; authoritative provider lookup evidence may record the original receipt or definitive failure. Unsupported lookup or unknown outcome remains blocked. No speculative alternate provider call is permitted.

### Cancellation and settlement

- `request_generation_run_cancellation`: application command; sets the durable request under the expected run revision and prevents new local admission/attachment. It does not claim that remote work stopped.
- `complete_generation_run_cancellation`: full fence where a lease exists. If accounting is reserved, it releases exactly that reservation and records zero actual cost atomically. If submitted/uncertain, local work becomes cancelled while the reservation remains for provider reconciliation; supported remote cancellation is a separate adapter action outside the DB transaction.
- `settle_generation_execution`: locks the run then budget/execution in the canonical order, compares accounting revision and authoritative usage/price basis, releases the exact reservation once and records actual cost without clipping. Unknown cost cannot become zero or an invented estimate. A cancelled local run may still settle a real provider charge.
- Legacy fixture settlement remains owner-only and cannot settle typed runs. Typed settlement is exposed only through the new restricted canonical billing/worker command, not through table writes.

## Locking, capacity and state rules

Canonical lock order for new typed commands is:

1. existing dependency/run rows in UUID order;
2. provider connection, then provider model;
3. organization generation budget;
4. execution;
5. attempt and dependency inserts.

Admission uses the same order for referenced runs; the new run is not visible before commit. Claim uses `SKIP LOCKED` only for candidate runs and then takes capacity/budget locks in this order. Settlement and cancellation also lock the run before the budget, so they cannot invert the claim/admission order. Legacy 0066 fixture functions remain isolated from typed runs.

Tenant active count is derived under the organization budget lock. Connection/model active counts are derived under their respective locks. Active means a nonterminal run with a live lease; expired ambiguous work blocks recovery but does not consume a live worker slot. Backlog is the durable queued/leased/submitted/reconciling/validating count for the same scope. All counts and admission changes occur in one transaction. No network call occurs while any of these locks is held.

Only `interactive` work consumes the reserved interactive slots; all other lanes are bounded by `connection limit - interactive reserved`. Per-tenant and per-model limits still apply. Stable ordering plus organization/connection locks provides deterministic admission; it does not promise a production SLA.

A stale worker cannot renew, begin, record uncertainty/receipt, accept, attach, cancel or settle using an old fence. Execution accounting revision is additionally required for settlement. Cancellation and late callback races leave one of two explicit outcomes: accepted before cancellation with exact output retained, or cancelled with no late attachment; neither can overwrite the other without the required fence/revision.

## Conservative historical upgrade

Perform one transactional backfill after adding nullable structural columns:

1. Create one `legacy_fixture` run per existing execution with `run.id = execution.id`, the same organization/actor and no inferred job/contract/policy identity.
2. Set `generation_executions.run_id = id`, `route_sequence = 0`, and leave typed route/provider/model fields null. Then make run identity required and add constraints.
3. Backfill zero lease generation, zero fabricated attempts, bounded default lane/priority and no queue deadline. Do not manufacture attempt/provider/usage/price records.
4. Reserved legacy work remains available only to the explicitly compatible legacy fixture path. New typed ready selection excludes every legacy row.
5. Historical `submitted` without a receipt becomes blocked; `uncertain` becomes reconciling/blocked. Neither becomes retryable. Receipted output becomes validating with its exact digest, not automatically native-approved or published. Cancelled accounting remains cancelled.
6. Preserve existing artifact/accounting amounts and production candidate lineage. Do not infer `artifact_asset_id` from candidates, settle unknown charges, approve output, import native content or trigger retries.

The old claim/receipt functions must be replaced compatibly or guarded so they can operate only on legacy synthetic fixture runs. They must never claim a typed run or bypass its full lease fence. Existing frozen files remain historical artifacts; compatible function replacements belong only in the allocated forward migration and generated schema.

## Verification

### Required matrix after allocation

The existing CR/BG/SC definitions remain authoritative. The allocated implementation must add these persisted assertions, not merely repeat pure TypeScript tests.

| Matrix      | Required new durable evidence                                                                                                                                                                                                                 |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CR-00       | Disconnect uncommitted typed admission: no run, dependencies, execution, attempt, event or reservation survives.                                                                                                                              |
| CR-01       | Restart after committed admission: one ready claim; dependency, rights, deadline and capacity are rechecked.                                                                                                                                  |
| CR-02       | Crash after claim/before begin requeues only after lease expiry; crash after begin/before invocation blocks with reservation intact and no second provider call.                                                                              |
| CR-03       | Crash after possible submission preserves attempt reference/evidence and uncertainty; restart, reroute and alternate provider remain denied.                                                                                                  |
| CR-04       | Crash after receipt/acceptance and before Files/KTP import retains exact attempt/output identity; restart import is idempotent and stale/late output cannot attach.                                                                           |
| CR-05       | Crash after canonical artifact/candidate import and before settlement preserves native readback and reservation; one settlement commits and conflicting replay fails.                                                                         |
| CR-06       | Expired lease, duplicate callback and cancellation races cannot change terminal output, attach an asset, create another candidate or settle twice.                                                                                            |
| CR-07       | Streaming disconnect records cancellation and actual/unknown accounting; partial text is never accepted output. If no streaming adapter is activated, prove the durable contract with an injected transport and label live streaming blocked. |
| BG-01/02/03 | Competing workers, same-key submissions, stale fences and duplicate/conflicting receipts produce one eligible dispatch/effect and exact durable readback.                                                                                     |
| BG-04/05/06 | Existing 60/100 and duplicate-settlement tests remain; add typed-run contention, follow-on admission after actual overrun and exact budget/run/attempt readback.                                                                              |
| BG-07/08/09 | Uncertainty retains reservations; cancellation versus claim/settlement follows the accounting boundary; actual/estimated/unknown usage and unknown price never fabricate cost.                                                                |
| BG-10       | Foreign-organization run, dependency, model, claim, callback, Files asset, candidate and settlement attempts deny under restricted roles without disclosure or mutation.                                                                      |
| SC-01       | Concurrent background/interactive admission across workers proves reserved capacity, tenant/connection/model caps, fairness order and bounded backlog.                                                                                        |
| SC-02       | Lease renewal/expiry, deadline and restart tests distinguish safe pre-dispatch requeue from ambiguous post-begin blocking.                                                                                                                    |
| SC-03       | Missing/self/cross-tenant/concurrent-cycle dependency attempts fail; independent ready children claim concurrently and accepted siblings retain exact artifacts after failed-child resume.                                                    |
| SC-04       | Bounded correction/reroute invalidates only affected descendants through new domain-owned runs; unaffected accepted and released artifacts remain unchanged.                                                                                  |
| SC-05       | The named consumer reads the exact accepted artifact through its native API; machine acceptance/import creates no approval or publication.                                                                                                    |

Also prove unknown provider/model, inactive/unhealthy/unapproved destination, expired rights, connection/model mismatch, actual-model mismatch, malformed usage, replay with changed provider reference and direct table/function ACL denial.

## Fresh, upgrade and catalog equivalence

After WS-00 allocation, reconcile then-current main and use the actual immediate manifest predecessor. Implement the logical model, forward wrapper/artifact, generated schema, manifest and restricted scenario through the canonical compiler in one scoped change.

On approved disposable PostgreSQL 18 targets:

1. Install the compiled fresh schema and apply the historical upgrade path from the actual predecessor.
2. If 0071–0073 are still absent from main, record local gap-sequence evidence separately and keep final canonical verification blocked rather than renumbering or branch stacking.
3. Compare fresh and upgraded catalogs for columns/defaults/nullability, checks, unique/exclusion constraints, FKs, indexes, RLS, function volatility/search paths/signatures, triggers and privileges.
4. Read back every table grant and function ACL for PUBLIC, application, worker and runtime roles. Verify fixed search paths and no role membership bypass.
5. Run the canonical migration-equivalence check and verify duplicate application is refused by the ledger/checksum wrapper.
6. Execute the restricted scenarios and independent owner SQL readback, then both canonical CI jobs on the same final proposed revision.

No successful disposable result is evidence of primary application, live provider quality/availability, deployed worker activation or native production release.

### Historical preallocation model rehearsal

The [0074 implementation and verification record](../../../../packages/database/schema/closure/ai-job-execution-durability-integration.md) supersedes the allocation status while retaining this rehearsal history. At reconciled main `dcd2a8b8a37b0a2e4ef6adad25007dcc061d877e` (registered 0071 and 0072), six static delta tests passed and the canonical compiler generated and checked a 51,190-line staged schema. The staged model/schema SHA-256 values were `0b8e07ee119155cea101e43a855caa9803b9babf707c25f17dff2b181f25466e` and `c9fb31eeaaf6531cd40ef9505a3f04f6450d57021f5c87221c54cb01031193e8`. The complete staged schema applied with `ON_ERROR_STOP=1` on isolated PostgreSQL 18.7, and the bounded verifier matched seven affected table definitions, 149 columns, 101 named constraints and two partial unique indexes with no direct application/worker privileges on the four new tables. Those were preallocation results only.

After allocation, the final canonical implementation passed seven static tests, fresh install, historical upgrade, duplicate-application refusal, full catalog/RLS/function/ACL equivalence, the restricted scenario and real typed worker race/restart tests. The final model hash is `be07957d34773def6257e1be785ded4aa232ae77e562e12e750ddcfc7760f73a`; do not promote the historical staged hashes.

## Remaining work

### Current implementation and remaining acceptance

1. **Complete:** WS-00 allocated 0074; the model, guarded forward migration/wrapper, generated schema, manifest, provider projection and restricted commands are implemented without modifying frozen predecessors.
2. **Complete:** The existing typed gateway and provider registry retain both consumer contracts. The durable TypeScript path covers admission, exact-operation claim/begin/renew, receipt, uncertainty and machine acceptance; the legacy path remains compatible.
3. **Complete on disposable PostgreSQL 18.7:** restricted lifecycle/crash/capacity/dependency/provenance/native-lineage SQL scenarios, historical upgrade, fresh/compiled/upgraded catalog equivalence, and competing real-worker/restart integration tests.
4. **Still required for integration:** final full local checks, exact proposed revision, and both `verify` and `browser-regression` jobs on that same revision. Any failure must be recorded rather than hidden by test selection.
5. **Still separate activation/product gates:** live Gloo/OpenAI credentials/budget/destination/egress and paid calls, actual native lesson readback, primary application, deployment and worker activation. Reroute, cancellation, settlement, attachment and recovery remain SQL commands unless and until high-level TypeScript APIs are explicitly added and tested.

The immediate integration action is to finish same-revision acceptance. Only then may the owner's conditional “migrate, merge and continue” authorization be evaluated. Disposable synthetic success is not live-provider, production, deployment or independent-review evidence.

## References

[WS-00 allocation request](2026-12-14-ai-execution-ws-00-request.md), [execution brief](../../intake/ai-execution-foundation/EXECUTION-BRIEF.md), [AI execution contract](../../../engineering/AI-EXECUTION.md), [0066 accounting evidence](2026-12-10-generation-execution-accounting-0066.md), [crash-window evidence](2026-12-14-ai-execution-crash-windows.md), [draft PR #142](https://github.com/bryanhkelly/becomuna/pull/142).
