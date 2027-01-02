# AI execution contracts

Becomuna applications request registered work, not a provider or model. The AI execution foundation supplies typed job admission, centralized routing, provider adapters and execution provenance. Consuming domains retain source rights, prompts, semantic validation, human approval and release.

This document describes implemented internal contracts and migration `0074-ai-job-execution-durability`. The durable runs of 0074 have no HTTP endpoint, deployed worker or provider connection. Two interactive consumers use the same gateway, routing and provider adapters with a dispatch record of their own: Launch Studio conversations and [writing help](#writing-help).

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

Gloo retains the guarded `/ai/v2/guarded/responses` transport. OpenAI is an independent direct `/v1/responses` text adapter. Both use strict bounded response parsing, redirect denial, timeouts and normalized errors. Neither selects itself or falls back to the other.

`provider-catalog.ts` lists the platform text providers: Gloo and OpenAI (Responses), Claude (Messages), Gemini (`generateContent`), and DeepSeek, Qwen, Kimi and Hugging Face (Chat Completions). Each is one entry over a shared transport, `text-transport.ts`: one HTTPS request to a fixed address, no redirect or retry, a time limit, a bounded reply and errors that repeat nothing that was sent. A reply that was cut short or refused is a failure, and a model's reasoning is never read. A provider that leaves out its reference is refused rather than given an invented one.

Configuration environment variables alone do not register a connection, authorize a destination, reserve budget or start a worker.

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

## Writing help

`writing.help/v1` (`apps/api/src/modules/ai/writing-help-task.ts`) drafts text for a person who is writing it: a lesson plan, a program's page, a website's text, or a summary, key points, tasks or plain wording of a document they may open. `platform-assistant.ts` runs it and Launch Studio's job through the one gateway with the provider set for the server; there is no other way to a provider.

It does not use the durable runs of 0074, because admitting one needs a provider connection, a budget and a rights grant for every organization and a worker login that no environment has. Migration 0305 records each request instead: reserved, claimed with its exact operation before dispatch, then completed, failed or uncertain, never sent twice.

- **Who may ask.** Whoever may already write that text: a program author, a teacher of the class, whoever manages the site, or someone who may open the document. Documents that are evidence about a person are never among them.
- **What is sent.** The words in the form, the person's note, saved facts of the program (never its class or people) or the first 30,000 characters of a Word or plain text document. Nothing names the person or the organization unless they wrote it.
- **What is never sent.** The parts of a lesson plan for learners who need more help or are ready for more. Email addresses, telephone numbers and identity numbers are taken out. A text with the full name of a learner, applicant, enquirer or a member of their family is refused before dispatch, and the person confirms that nothing is about one. A nickname, a first name alone or a description without a name cannot be recognized; that is what the confirmation is for.
- **What comes back.** Only the fields asked for, within the length the form takes. For public text and documents, figures that were not in the input are listed to check. The draft fills a form only when the person puts it there, and is saved only with that form.
- **Limits.** One draft at a time, 40 a day for a person and 200 for an organization, at most 4,000 output tokens each. Tokens the provider reports are kept with the request; the text that was sent is not, only its digest.

## Ask

`ask.understand/v1` and `ask.answer/v1` (`apps/api/src/modules/assistant/ask-task.ts`) answer an adult's question about what they can already see in Becomuna. The first turns the question into up to five lookups and names the one action it asks for, if any. What can be looked up and done is one typed list, `ask-skills.ts`. Becomuna then reads them, and the second writes the answer from what was read. Asking changes no record; an answer may offer one action that the person does with a button. `ask-assistant.ts` runs both jobs through the one gateway with the provider and model from Ask's settings; `ask-sources.ts` joins it to the reads. Provisional migration 0316 holds the settings, conversations and one row for each request.

- **Who may ask.** Any signed-in adult, with or without an organization. A person known to be under 18 is refused. A person with no birth date on file is asked for it; it is never inferred.
- **What is read.** Only the person's own work list, calendar, My Learning and record search, each through its existing service, as that person and in their selected workspace. A read they are refused is told to the provider only as refused.
- **What is never sent.** Absence calls, absence notices, excuses, guardian confirmations and requests, check-ins with learners, attendance letters, returns from leave, message reports, student services requests, staff qualifications, and supervision duties. Each lookup's entry lists the kinds and details that may be sent, so a new kind of work or calendar entry is not sent until it is added there. Record ids are not sent, nor is who is asking.
- **Children's details.** Off until a platform administrator turns them on. While off, a record is sent only if everyone it is known to be about is the person asking or a known adult; unknown age counts as a child. Records that may be about someone unnamed, and their totals, are left out (`ask-sources.ts` holds which; a kind it does not know counts as one), and the answer is told that something is missing. Earlier turns that used children's details or name a child are left out too, and a question with a child's name on file is stopped before dispatch. Full names are found however they are typed, and so are the first names of the person's own children; anyone else's first name is found where it starts with a capital, except April, May, June, August and Will. A nickname, a misspelling, another child's lowercase first name, a surname alone, a child with no record the person's organization or family holds, and a description without a name ("my daughter") can still be sent. The person's own words are what carries them.
- **What cannot be checked.** Text that a person typed, in a question or in a title such as an appointment's, is compared only with names on file. A nickname, a first name shared with nobody on file or a description without a name can still reach the provider.
- **What comes back.** An answer may name only records that were read, returned as typed references for links, and may give only figures that were in the input. This does not prove that a figure is attached to the right thing. An answer that fails is not shown.
- **What it can offer to do.** Add an appointment to the person's own calendar, move or cancel one they made, or answer an invitation to one. The first request chooses the action from short descriptions; only that action's fields are described to the second, and any other is refused. The model only proposes, in a strict shape, and Becomuna writes the words about it. About an appointment that is already there the model's own words are dropped; beside a new one they stay only when something was read, so that they cannot claim it was done. What the person wrote is read for English words and figures.
- **A new time.** Becomuna checks that the person named a day and an hour, that a weekday they wrote fits the date, that the time is ahead, and that it exists once on that day's clock (`ask-action.ts`); otherwise the answer asks. A move keeps the day, time or length that was not said.
- **Which appointment.** For a move, cancellation or reply, the person's own appointments in the next 92 days are always read. The model names one by its key. Becomuna adds every other that fits the person's words, narrows them by a day or hour the person gave, and lists them when more than one is left (`ask-appointment.ts`). None found is said. Only the organizer is offered a move or cancellation; an invitee is offered a reply.
- **Who does it.** The person, with a button that sends the calendar's existing command with their own session. A new appointment's id comes from the question, so a repeat makes no second one. The other cards read the appointment and the people on it when they open, and again when the button is pressed; if either differs from what was shown, nothing is sent and the card says so. A move also sends the times it expects, which the server checks. A cancellation has no such check, so a change in the moment between the last read and the command is not caught. The card says what the calendar returns afterwards.
- **Whom it affects.** The card counts and names them from the calendar. An invitee who has not declined gets a notice in Becomuna of a move or cancellation. A move emails every outside guest and asks for replies again; a cancellation emails only guests whose invitation went out. Without the email service the person is told to contact guests themself. The organizer gets no message about a reply. A move can be moved back while the old time is ahead, a reply can be changed, and a cancellation cannot be undone, which the card says first. Only the one date of a repeating appointment is changed.
- **Beside an answer.** Appointments an answer names show what the person can do with each. That opens the same card without asking the AI; Move opens the calendar's own form.

### Add an entry to the list

1. Check that the command exists for this person's own use, with its checks on the server. An entry holds no conditions and no permissions, and Ask never adds a command of its own.
2. Add the entry to `ask-skills.ts`. An action has its command, `say` and `not` phrases, fields, the record to `find`, a question or default for each field that may be missing, whom it affects, button and confirmation words, the undoing command or `null`, the read that verifies it, its page, and the services it needs by what they do. A lookup has its read, `say` phrases, fields, page, and the kinds and details it may `send`. Use the contract's own field schema where both take the same value.
3. Put rules that need code in `ask-action.ts` or `ask-appointment.ts` and name them in `rules`. A new lookup is read in `ask-sources.ts`; a kind is left out while children's details are off until `namesEveryone` there says that its records name everyone they are about.
4. If the command's tag has no everyday group yet, add it to `groups`.
5. Show it in `apps/web/src/components/ask`, with the button that the person presses and the read that shows the result.
6. `ask-skills.test.ts` checks every entry against the API contract and keeps the instructions short. `ask-sent.test.ts` holds word for word what existing lookups send; change it only when sending more was approved. Try the `say` and `not` phrases with a live provider.

### Requests and settings

- **Requests.** Reserved, claimed before dispatch and then settled, never sent twice and never in a transaction. Provider, model, time, tokens and the technical reason are kept on the server; the person is told plainly what went wrong. The text sent is not kept, only its digest. Conversations stay until the person deletes them, and deleting one deletes all of that.
- **Following and stopping.** The turn records what is being done, and the person's screen reads it while they wait. They may stop a question: nothing more is read or sent for it, and an answer that still arrives is not kept. A request already sent is not recalled, so the provider may still charge for it.
- **Rating.** The person may rate an answer up or down and, for down, choose reasons and add a note. It is kept with the answer and deleted with the conversation.
- **Settings.** A platform administrator changes the provider, the models and the children's setting through the existing `platform_operator` role, with the expected version. Each version is kept with who made it, and the change is in `audit_events`. It applies from the next question.

No live provider has been called, and the starting Gloo model name is untested.

## Extension and open activation gates

Additional capabilities—embeddings, document extraction, vision, speech, transcription, media generation, evaluation and authoritative retrieval—must use distinct typed contracts and actual consumer demand. They must not be forced through text completion.

Migration 0074 adds no public API, SDK surface or UI. Disposable PostgreSQL and synthetic provider tests do not prove live provider quality/availability, primary migration, deployed worker activation or native lesson readback. Live synthetic provider calls require separate credentials, destination, budget and egress authorization. Same-revision integration CI and actual native consumer readback remain acceptance gates, not claims implied by schema or adapter tests.
