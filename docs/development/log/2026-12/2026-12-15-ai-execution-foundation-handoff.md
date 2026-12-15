# December 15, 2026 — AI execution foundation handoff after interrupted session

## Revision

WS-AI-EXECUTION-FOUNDATION, draft PR #142, branch `work/ws-ai-execution-foundation`.

Closed-out head: `24bacee9c16145d12f53313343aa98f3431e226e` ("Correct migration equivalence formatting"). It contains the durable typed execution implementation `b4681667f695f4a7fda1dba50087779e06000ccd` and the LF model-hash correction `bcf680f7`. This entry is documentation only; no source, schema, migration or generated artifact changed.

The implementing session ended abruptly on December 14 because it ran out of tokens. This entry records where that work stops, so the next owner does not have to reconstruct it.

## Meaningful changes

Documentation only. This entry records the closed-out head and its CI result, and it describes the abandoned draft below. The 0074 evidence entry gets a forward link to this entry.

## Verification

Canonical run `49423116281` on `24bacee9c16145d12f53313343aa98f3431e226e`:

| Job                  | Conclusion | Completed (UTC)      |
| -------------------- | ---------- | -------------------- |
| `verify`             | success    | 2026-12-15T00:12:54Z |
| `browser-regression` | success    | 2026-12-14T23:52:51Z |

This satisfies the "same-revision CI" gate left open in the [0074 evidence entry](2026-12-14-ai-execution-durability-0074.md). It replaces the failed `verify` result of run `49401297307` on `0a6f51e9`. Main has moved two documentation commits ahead of this head since then, so integration still needs a fresh merge of main and green CI on that resulting head.

## Abandoned in-progress work

After pushing `24bacee9`, the session started a next slice in a separate local clone and stopped before writing any implementation. All other modified files in that clone were byte-identical (ignoring CR/LF) to the pushed branch. The only new artifact was an untracked draft test, `apps/api/tests/typed-job-dispatch.test.ts`. It was **not** committed, because it targets an API that does not exist:

- `dispatchNextAiJob(environment, authority, { id, leaseSeconds })` exported from `job-gateway.ts`.
- `TypedGenerationDispatchStore`, `TypedGenerationClaim`, and `TypedGenerationReceipt` from `generation-dispatch.ts`. Unlike the existing `DurableGenerationDispatchStore`, these have worker-scoped `claim(workerId)`, separate `begin(claim)`, and `accept(claim, validationDigest)` steps.
- `AiJobExecutionEnvironment.typedDispatchStore` and `AiJobExecutionEnvironment.inputAssets.read(assetId)`.

The draft specified these behaviors for a worker-pull typed dispatch path:

1. A worker claims the next admitted operation and rebuilds its input from the stored input asset. Dispatch is refused with `invalid_job_input` when the asset bytes no longer match the admitted `inputDigest`.
2. Expired authority fails with `authority_expired` before `begin` or provider egress.
3. Events happen in a fixed order: asset read, then `begin` (fenced by `runRevision`), then the provider call. Receipt and acceptance are separate fenced writes, and acceptance records `semanticDigest('ai-job-validation/v1', [requestDigest, artifactDigest], { output })`.
4. A stale `begin` (denied fence) makes no provider call. A provider failure after `begin` marks the attempt uncertain, records no receipt, and fails with a reconciliation error.
5. A second claim with nothing queued returns `null`.

Today the durable path is exercised through exact-operation `dispatchDurableGeneration` and the integration test `apps/api/tests/integration/ai-execution-durable-runtime.test.ts`. Items 2, 4 and 5 are already covered there at the operation level. Items 1 and 3 (input reconstruction from assets and an explicit `begin` step in TypeScript) are new. They belong to the open lifecycle work that the 0074 entry lists as not yet exposed through high-level TypeScript APIs.

## Integration review

On December 15 the owner directed that the work be finished and merged to main. Current main (`cc788f7d`, two intake documents) was merged into the branch without conflict. Migration number 0074 remains unallocated on main.

Local checks after that merge: `docs:check`, `docs:test`, `sdk:prepare`, `typecheck`, `lint`, `architecture:check` and `foundation:check` passed. `npm test --workspace @becomuna/api` reported 215 tests, 214 passed and 1 failed. The failure is the known FFmpeg-dependent media test, because `ffmpeg` is not installed on this host; canonical CI installs it.

Review was done by an agent independent of the implementing session. It covered the job gateway, durable dispatch, the shared Responses provider and the 0074 forward migration. It found no blocking defects:

- The Gloo adapter now delegates to `responses-provider.ts`. That adapter keeps the response-size cap, `redirect: 'error'`, bounded timeout (at most 120 seconds), refusal and incomplete handling, request limits and API-key validation.
- All 32 `SECURITY DEFINER` functions in 0074 set `search_path`. Row-level security is enabled on the new and extended tables, and table and function privileges are revoked from `PUBLIC`, `becomuna_app` and `becomuna_generation_worker` except for the explicit worker grants.
- Authority expiry is checked at admission. For durable execution, the restricted claim and begin commands also refuse expired executions (`expires_at > statement_timestamp()`).
- Design note, not a blocker: if output validation fails after a provider response, the durable path marks the attempt `transport_unknown` and blocks blind retry. That is conservative and safe. A distinct "responded but rejected" disposition would let a corrected retry proceed without manual reconciliation, and it belongs with the open lifecycle commands.

## Status

| Area                                     | Disposition                                                                          |
| ---------------------------------------- | ------------------------------------------------------------------------------------ |
| Durable schema, typed admission/dispatch | Implemented.                                                                         |
| Same-revision canonical CI               | Required on the integration head; recorded on PR #142.                               |
| Independent review                       | Completed as above; no blocking defects.                                             |
| Merge to main                            | Owner-directed on December 15, after both canonical jobs pass on the same head.      |
| Primary `becomuna_v1` 0074 application   | Not performed. Merging does not migrate any environment; it needs separate approval. |
| Deployment and worker activation         | Not performed.                                                                       |
| Worker-pull typed dispatch               | Specified by an uncommitted draft test only; no implementation.                      |
| Live providers, native product readback  | Not executed; unchanged from the 0074 entry.                                         |

## Remaining work

1. Apply 0074 to primary `becomuna_v1` with the existing runner, after separate owner approval, and verify primary readback.
2. Live-provider execution (credentials, budget, destination and egress approval) and actual native lesson/product readback.
3. Expose the remaining lifecycle commands (reroute, cancellation, settlement, artifact attachment, expiry/reconciliation, and a responded-but-rejected disposition) through the TypeScript store.
4. Decide whether worker-pull typed dispatch belongs here or in a follow-up slice. If it is built, extend `DurableGenerationDispatchStore` and the restricted commands rather than adding a parallel store.
5. Reconcile PR #145 (provider toolkit amendment, AEF-17 to AEF-26) against the merged baseline.

## References

[0074 evidence entry](2026-12-14-ai-execution-durability-0074.md), [durability plan](2026-12-14-ai-execution-durability-plan.md), [AI execution contract](../../../engineering/AI-EXECUTION.md), [draft PR #142](https://github.com/bryanhkelly/becomuna/pull/142).
