# AI execution contracts

Becomuna applications request registered work, not a provider or model. The AI execution foundation supplies typed job admission, centralized routing, provider adapters and execution provenance. Consuming domains retain source rights, prompts, semantic validation, human approval and release.

This document describes implemented internal contracts and migration `0074-ai-job-execution-durability`. It does not activate an HTTP endpoint, deployed worker, provider connection, external egress or production service.

## Job registration and consumers

`apps/api/src/ai-execution.ts` is the composition root. It registers these immutable, runtime-validated definitions without crossing module ownership boundaries:

| Job                       | Owning domain        | Existing domain contract                                     | Output profile        |
| ------------------------- | -------------------- | ------------------------------------------------------------ | --------------------- |
| `knowledge.enrichment/v1` | Content Intelligence | `prepareKnowledgeTask` and `validateKnowledgeTaskOutput`     | `knowledge/v1`        |
| `instruction.design/v1`   | Instruction          | `prepareInstructionTask` and `validateInstructionTaskOutput` | `instruction-spec/v1` |

The job registry rejects duplicate or malformed definitions. Definitions bind the input schema, capability requirements, execution lane, required permission, correction bound and domain-owned preparation/validation. Unknown versions and invalid input fail before reservation or provider execution.

Caller submissions contain only type, version, typed input, a scoped idempotency key and an optional quality preference. Provider, model, connection, credential, endpoint and tool-grant fields are explicitly rejected. Verified actor, organization, represented subject, purpose, grant revision, destinations, regions and effective permissions remain separate trusted context. Domain rights are revalidated during admission and are never forwarded as adapter metadata.

## Capability and provider registration

The initial capability is synchronous structured text generation. Each provider registration pins provider, connection, account, requested and accepted actual models, adapter/configuration revisions, HTTPS endpoint, approved destination and regions, tenant scope, activation, credentials, health and supported profiles/limits.

Migration 0074 makes `generation_provider_models` and the existing `provider_connections` record the canonical routing configuration. `createDurableCanonicalTextProviderRegistry` reads the restricted `becomuna_auth.read_generation_provider_models` projection and constructs the same immutable provider registry used by the gateway. The projection exposes whether credentials are configured but never returns the credential reference. Adapter and fixed endpoint identities are checked before registration.

Gloo retains the guarded `/ai/v2/guarded/responses` transport. OpenAI is an independent direct `/v1/responses` text adapter. Both use strict bounded response parsing, redirect denial, timeouts and normalized errors. Neither selects itself or falls back to the other. Configuration environment variables alone do not register a connection, authorize a destination, reserve budget or start a worker.

Adapters receive job type/version, owner, execution mode, operation/request identities, attempt, immutable requirements and the pinned route. Only the domain request is mapped to the provider protocol. Internal actor, tenant, rights and tool authority are not transmitted.

## Routing

Routing first excludes candidates with stable reason codes for platform or institutional policy, tenant connection, activation, credentials, health, capability, output profile/mode/limits, destination and region. Unknown eligibility is denial.

Eligible candidates use a versioned per-job provider order, numeric preference and stable provider/connection/model tie-break. Applications cannot supply an override. The admitted route is pinned before reservation. Dispatch rechecks the same provider/connection/model and compares the durable configuration revision before egress.

A definitive failed operation may be explicitly rerouted through a new authorized operation with a new reservation and linked reason. An uncertain prior operation cannot be rerouted or blindly repeated. The restricted reroute command is persistent database machinery; the current high-level TypeScript durable store does not yet expose typed reroute.

## Durable work, attempts and accounting

Migration 0074 extends the canonical 0066 boundary rather than adding another queue, registry or ledger:

- `generation_runs` holds logical typed work, scheduling, lease/fencing, cancellation and accepted-output identity.
- `generation_executions` remains the one-use reservation/accounting entity and retains immutable route evidence for each initial operation or explicit reroute.
- `generation_execution_attempts` retains every claim, lease generation, provider reference, actual model, price revision, usage status and output receipt.
- `generation_run_dependencies` stores exact accepted-output prerequisites without taking ownership of domain recipe graphs.
- `generation_provider_models` stores tenant/model policy and capacity; `production_candidates.attempt_id` binds native candidates to exact accepted attempts.

All operational tables are organization scoped and inaccessible for direct application/worker table writes. Restricted functions enforce tenant, rights, capacity, dependency, revision and lease predicates. Historical executions receive explicit `legacy_fixture` runs; the upgrade does not infer typed definitions, provider evidence, settlement, approval or publication.

## Admission, dispatch and recovery

`prepareAiJobAdmission` validates authority and input, prepares the domain task and returns the exact operation key, request digest, route and configuration revision. With a trusted durable authority and `durableStore`, it derives deterministic run/execution identities and calls `admit_generation_run`, which atomically writes the run, dependencies, execution and reservation. Replaying the same admission preserves its identity; conflicting operation reuse is denied.

`createDurableGenerationDispatchRepository` uses separate application and restricted worker transactions. Exact-operation claiming prevents an unrelated queued run from being consumed. Claim, `begin_generation_attempt` and lease renewal commit before provider invocation; no network call occurs in a database transaction. The returned fence binds run, execution, attempt, worker, lease generation and revisions. Receipt recording persists provider reference, actual model, price revision, usage and artifact digest before machine acceptance.

The current high-level TypeScript durable path implements admission, claim/begin/renew, receipt, uncertainty and machine acceptance. Reroute, cancellation, settlement, artifact attachment and expiry/reconciliation remain restricted SQL commands but are not all exposed through that TypeScript store. No deployed scheduler or recovery daemon is activated by this slice.

Without `durableStore`, the existing `dispatchGeneration` and `createGenerationDispatchRepository` path remains unchanged for legacy consumers. Both paths fail closed: provider failure, validation failure or receipt-write failure requires reconciliation rather than fabricated success. A persisted receipt survives worker restart and cannot be blindly claimed again.

The gateway result distinguishes reserved and actual cost. Actual cost remains `null` until canonical settlement. Provider-reported token usage is marked actual only when returned by the provider; missing usage is not estimated or invented. Existing budget reservation/settlement functions remain the ledger authority.

## Validation, provenance and release

Provider identity and actual model are checked against the pinned registration. Domain validation runs before receipt recording. Accepted machine output still returns `approved: false` and `readyForRelease: false`; neither provider output nor machine validation grants editorial or publication authority.

Routine telemetry contains safe operation/request identities, job and route versions, provider/model/reference, reservation and duration. It excludes prompts, source text, credentials and tenant/domain rights context.

Existing Knowledge-to-Product evaluation and bounded repair remain domain-owned. Composite-job contracts validate dependencies and cycles, fence stale lease completion, expose independent ready children and preserve accepted siblings during failed-child resume. Execution-admission contracts enforce deadlines, backpressure, tenant/provider caps and reserved interactive capacity. The pure contracts are not a substitute for the restricted durable command tests.

## Extension and open activation gates

Additional capabilities—embeddings, document extraction, vision, speech, transcription, media generation, evaluation and authoritative retrieval—must use distinct typed contracts and actual consumer demand. They must not be forced through text completion.

Migration 0074 adds no public API, SDK surface or UI. Disposable PostgreSQL and synthetic provider tests do not prove live provider quality/availability, primary migration, deployed worker activation or native lesson readback. Live synthetic provider calls require separate credentials, destination, budget and egress authorization. Same-revision integration CI and actual native consumer readback remain acceptance gates, not claims implied by schema or adapter tests.
