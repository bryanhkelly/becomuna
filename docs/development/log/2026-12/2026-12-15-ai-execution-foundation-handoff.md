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

## Status

| Area                                     | Disposition                                                         |
| ---------------------------------------- | ------------------------------------------------------------------- |
| Durable schema, typed admission/dispatch | Implemented and pushed at `24bacee9`.                               |
| Same-revision canonical CI               | Both jobs green on `24bacee9` (run `49423116281`).                  |
| Worker-pull typed dispatch               | Specified by an uncommitted draft test only; no implementation.     |
| Independent review                       | None claimed.                                                       |
| Primary migration, merge, deployment     | Not performed; still needs separate explicit approval after review. |
| Live providers, native product readback  | Not executed; unchanged from the 0074 entry.                        |

## Remaining work

1. Merge current main into the branch, then rerun canonical CI on the new head.
2. Get an independent review of PR #142, then ask the owner separately for approval of the primary 0074 migration and the merge.
3. Decide whether worker-pull typed dispatch belongs in this workstream or a follow-up slice. If it is built, start from the behaviors listed above and extend `DurableGenerationDispatchStore` and the restricted commands rather than adding a parallel store.

## References

[0074 evidence entry](2026-12-14-ai-execution-durability-0074.md), [durability plan](2026-12-14-ai-execution-durability-plan.md), [AI execution contract](../../../engineering/AI-EXECUTION.md), [draft PR #142](https://github.com/bryanhkelly/becomuna/pull/142).
