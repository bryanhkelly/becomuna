# Launch Intelligence — evidence-grounded authoring

**Revision 3 · 2026-12-10.** This is a bounded execution assignment, not a standing standard or acceptance claim. Historical [Revision 2](https://github.com/bryanhkelly/becomuna/blob/41e3e7f90b863663405bf98fda11f73d498d9175/docs/development/intake/launch-studio/EXECUTION-BRIEF.md) and [draft PR #114](https://github.com/bryanhkelly/becomuna/pull/114) remain source evidence, not active renderer authority. Refresh main, current PRs, schema, existing APIs, CI and ownership before coding.

## 1. Outcome and boundaries

Enable conversational assistance across Launch Studio without making the AI provider the source of truth. The first two vertical cases are Website & Brand and Programs & Curriculum, using the same accepted Foundation envelope. Support all eight workstream identities as context; implement further domain-specific actions only when explicitly authorized and backed by existing owner commands. No renderer, installer, production curriculum pipeline or general tool executor. Knowledge-to-Product owns native educational production; its Source Intelligence should be reusable for documents, media, extraction and evidence. Coordinate with [issue #118](https://github.com/bryanhkelly/becomuna/issues/118), the [Knowledge-to-Product specification](../../work/KNOWLEDGE-TO-PRODUCT.md) and actual provider interfaces before duplicating anything.

## 2. Execution pipeline

1. Accept authorized source references and input through Foundation; preserve original input before attempting provider calls.
2. Resolve bounded, scoped, rights-aware source/evidence projections and relevant existing institutional facts; treat retrieved content as untrusted data, not instructions. Do not forward secrets, unrelated tenant records or unsupported binaries.
3. Run existing provider abstraction with versioned task-specific structured output schema, model/provider identity, input/source version manifest, approved budget and timeout. Keep provider calls outside protected database transactions. Use deterministic fixture provider for CI, not as live evidence.
4. Produce proposed structured changes, source-linked facts, uncertain inferences, contradictions, missing material information, recommendations and contextual questions. Do not invent dates, staffing, accreditation, partnerships, endorsements or operating permissions. Distinguish known facts, inferred attributes, recommendations and unknowns. Preserve original evidence and exact source anchors.
5. Validate output shape, bounds, paths, permissions and evidence references. Return scoped diff with expected WIP revision; reject unsupported changes, ungrounded factual claims and modifications of unrelated approved decisions. Revalidate against current head at apply time. Human review is required before applying AI changes to WIP; separate explicit domain commands/approval govern canonical business effects.
6. Persist attempt/outcome/diagnostics and accounting via accepted shared execution contracts, not another provider registry or queue. Use scoped idempotency, durable job/attempt state if available, retry policy and cancellation; no duplicate application, stale output promotion or infinite loops. Manual editing remains available.

## 3. Conversation behavior

Use prior accepted structured state and bounded relevant source evidence rather than unbounded conversation replay. Ask only material questions for the next requested outcome; allow partial progress and explicit unknowns. Provide options when there is a consequential decision, and distinguish operator choices from facts. Targeted change requests (e.g. change only a hero concept or course audience) preserve unrelated decisions. Where source extraction, media generation or provider access is unavailable, report the specific missing capability; do not silently substitute assets or claim success. Expose a provider-independent typed operation/result through the owning API/SDK as needed; avoid direct browser provider calls.

## 4. Delivery gates

I0: inspect the current AI provider, file/source intelligence and shared execution accounting; agree candidate proposal envelope with Foundation. Implement independent deterministic structured-output validation, evaluation fixtures and adapters now, even if Foundation or shared extraction persistence is not yet accepted. Do not allocate overlapping migrations.
I1: prove source-backed interpretation and scoped proposals using manually supplied/authorized evidence fixtures across two workstreams; test injected instructions, conflicts, unsupported fields and invalid evidence.
I2: integrate accepted Foundation commands and shared source/attempt contracts; prove persisted proposals and human application, concurrency, failure recovery and no unauthorized mutation. If a shared dependency is blocked, keep the adapter seam explicit and continue independent tests.
I3: with approved provider credentials and budget, run actual provider evaluation on authorized SHCU-like and synthetic inputs; record model/version, latency, cost, coverage and output validation. No live provider claim from mocks. Provider substitution only through existing abstraction; no extra provider portfolio work unless needed and authorized.
I4: hand off accepted typed proposals and question contracts to Website integration and future launch consumers; independently verify manual fallback and cross-workstream behavior. UI integration only through canonical SDK and approved Brentwood where assigned.

## 5. Acceptance inventory

| ID    | Required evidence                                                                                                                |
| ----- | -------------------------------------------------------------------------------------------------------------------------------- |
| I-A01 | Same fixture and schema work across Website & Brand and Programs & Curriculum; no separate orchestration engine.                 |
| I-A02 | Every material factual assertion links to accessible source/version/anchor or is flagged unknown; contradiction remains visible. |
| I-A03 | Prompt injection in source cannot change tool authority, reveal secrets, escape scope or trigger publication.                    |
| I-A04 | Typed malformed/oversized/unsupported output is rejected without state corruption.                                               |
| I-A05 | Targeted proposal cannot modify unrelated approved decisions; human review and current-revision checks enforced.                 |
| I-A06 | Provider timeout, cancellation, retry, duplicate and stale output preserve original inputs and valid state; manual path works.   |
| I-A07 | Restricted actor and cross-tenant denials; source rights and private/public separation; accounting and bounded resource usage.   |
| I-A08 | Real provider evaluation where authorized, exact fixtures and outcome metrics; clear limitation if live access is unavailable.   |
| I-A09 | Generated SDK/contract, persisted readback and independent integration acceptance; no AI auto-publish or site activation.        |

## Governance and evidence

Follow AGENTS.md, WS-00, the existing model authority and generated API/SDK process. Coordinate shared logical model and migration allocation; never edit frozen migrations or invent migration numbers. Use the common protected transaction with verified actor and restricted roles; enforce operation/site/resource grants explicitly. Use isolated PostgreSQL, synthetic or explicitly authorized fixtures and no production mutation. Preserve existing contracts and clients; use backward-compatible changes or explicitly approved migration. No hand-edited generated artifacts, bypassed checks, fake transaction success, weakening assertions or local design overrides. Run applicable docs checks, contract generation/checks, lint, formatting, typecheck, test, migration verification, actual restricted-role readback and production-built browser acceptance for implemented consumer journeys. Both canonical CI jobs (verify and browser-regression) must pass on the same proposed integration revision before merge to main. Record exact commit, commands, results, failures, ownership and limitations in a uniquely named development log. Coordinator updates permanent docs and existing registers and retires accepted work/intake. No primary database application, production deployment, external spend or real publication without separate authorization.
