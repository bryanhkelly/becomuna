# Launch Studio — shared AI provider integration addendum

**Revision 5 companion · 2026-12-15.** Launch Studio consumes shared Becomuna Intelligence; it does not own provider adapters, routing or job registries. Implement provider work under **WS-AI-EXECUTION-FOUNDATION** and recover **Gloo** from `bryanhkelly/seed` only through reconciled adapter code in the shared execution module.

## Capability map (many jobs → few registrations)

| Launch capability                                                     | Shared contracts (recover before adding)                                                             |
| --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| Institutional discovery, document analysis, source ingestion          | Foundation envelope + Files; K2P source extraction where shared                                      |
| Conversational reasoning, targeted revision, quality evaluation       | `launch.proposal/v1` successor admitted under 0074; `intelligence-task.ts`, `intelligence-source.ts` |
| Brand, website IA, website authoring, marketing copy, image proposals | Typed proposal envelope (#148); canonical website binding seam                                       |
| Program, curriculum, recruitment, admissions, operational readiness   | Domain owner commands; proposals only until human apply                                              |

Do not register eighteen parallel job types when one generalized structured-output contract suffices.

## Gloo and routing

- Recover authentication, clients, normalization and tests from **seed** and Becomuna integration tests (`knowledge-generation-dispatch`, `launch-ai-persistence`); reconcile with current runtime configuration.
- **Capability-based routing** stays in shared execution: job purpose, modality, structured output, budget, workspace policy, availability.
- Gloo is preferred only when eligible; not a hard dependency of Launch Studio screens.
- **Fixture providers** prove durable persistence and routing; **live Gloo** is a separate attestation when credentials and spend are authorized.

## Security (summary)

Server-side credentials; explicit snapshot authorization per job (one source grant ≠ entire brief); structured output validation; human approval before native domain commands; no provider calls from the browser.

## Acceptance split

| Tier                      | Requirement                                                                                                    |
| ------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Product-complete (M4–M6)  | Scenarios B–F with deterministic test providers through durable execution; manual path with providers disabled |
| Live-provider attestation | Real Gloo (or authorized alternate) execution, usage accounting, owner-signed evidence                         |

Outstanding live-provider preconditions must be listed explicitly; they do not block M3 manual website acceptance.
