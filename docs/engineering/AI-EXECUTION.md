# AI execution contracts

Becomuna applications request registered work, not a provider or model. The AI execution foundation supplies typed job admission, centralized routing, provider adapters and execution provenance. Consuming domains retain source rights, prompts, semantic validation, human approval and release.

This document describes implemented internal contracts. It does not activate an HTTP endpoint, worker, provider connection, external egress or production service.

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

Gloo retains the guarded `/ai/v2/guarded/responses` transport. OpenAI is an independent direct `/v1/responses` text adapter. Both use strict bounded response parsing, redirect denial, timeouts and normalized errors. Neither selects itself or falls back to the other. Configuration environment variables alone do not register a connection, authorize a destination, reserve budget or start a worker.

Adapters receive job type/version, owner, execution mode, operation/request identities, attempt, immutable requirements and the pinned route. Only the domain request is mapped to the provider protocol. Internal actor, tenant, rights and tool authority are not transmitted.

## Routing

Routing first excludes candidates with stable reason codes for platform or institutional policy, tenant connection, activation, credentials, health, capability, output profile/mode/limits, destination and region. Unknown eligibility is denial.

Eligible candidates use a versioned per-job provider order, numeric preference and stable provider/connection/model tie-break. Applications cannot supply an override. The admitted route is pinned before reservation. Dispatch rechecks the same provider/connection/model and compares the durable configuration revision before egress.

A definitive failed operation may be explicitly rerouted through a new authorized operation with a new reservation and linked reason. An uncertain prior operation cannot be rerouted or blindly repeated.

## Admission, dispatch and accounting

`prepareAiJobAdmission` validates authority and input, prepares the domain task and returns the exact operation key, request digest, route and configuration revision. The trusted composition root uses that snapshot to create the canonical durable reservation before calling `executeAdmittedAiJob`.

Execution reuses `dispatchGeneration`, `createGenerationDispatchRepository`, migration `0066` generation budgets/executions and the restricted generation-worker role. Claim commits before provider invocation; no network call occurs in a database transaction. Receipt comparison binds operation, request, configuration, revision and artifact digest. Duplicate claims and stale receipts fail. Provider failure, validation failure or receipt-write failure leaves an explicit reconciliation requirement rather than fabricated success.

The gateway result distinguishes reserved and actual cost. Actual cost remains `null` until canonical settlement. Provider-reported token usage is marked actual only when returned by the provider; missing usage is not estimated or invented. Existing budget reservation/settlement functions remain the ledger authority.

## Validation, provenance and release

Provider identity and actual model are checked against the pinned registration. Domain validation runs before receipt recording. Accepted machine output still returns `approved: false` and `readyForRelease: false`; neither provider output nor machine validation grants editorial or publication authority.

Routine telemetry contains safe operation/request identities, job and route versions, provider/model/reference, reservation and duration. It excludes prompts, source text, credentials and tenant/domain rights context.

Existing Knowledge-to-Product evaluation and bounded repair remain domain-owned. Composite-job contracts validate dependencies and cycles, fence stale lease completion, expose independent ready children and preserve accepted siblings during failed-child resume. Execution-admission contracts enforce deadlines, backpressure, tenant/provider caps and reserved interactive capacity. These pure contracts are not a second durable queue or workflow engine.

## Extension and open activation gates

Additional capabilities—embeddings, document extraction, vision, speech, transcription, media generation, evaluation and authoritative retrieval—must use distinct typed contracts and actual consumer demand. They must not be forced through text completion.

The initial implementation adds no migration, public API, SDK surface, UI, live-provider proof or deployment. Full durable queue/lease/cancellation/dependency persistence and streaming disconnect semantics require WS-00 allocation and isolated database verification. Live synthetic provider calls require separate credentials, destination, budget and egress authorization. Native lesson readback and same-revision integration CI remain acceptance gates, not claims implied by these contracts.
