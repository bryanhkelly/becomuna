# WS-CURRICULUM-INGESTION — initial execution brief

Owner-directed start: December 15, 2026. Integration target main. Coordinate shared state and migration allocation with WS-00 and current Knowledge-to-Product, curriculum marketplace, AI execution and Launch Studio owners. Do not restart those assignments.

## Outcome

Deliver external curriculum-as-code ingestion with independent plan and content uploads, private full-breadth scaffolding, incremental asset fulfillment, versioned native delivery and independent approval. No requirement to generate a curriculum inside Becomuna.

## Slices

1. Reconcile native tables, restrictions, routes, SDK and current acceptance. First independent slice: strict versioned plan validation, stable keys, course composition and delivery requirement reference integrity; no protected writes or new endpoint.
2. Reconcile canonical blueprint/import/export and native production draft import with issue #118. Implement validate/preview, idempotent scaffold, persisted native mappings and readback; coordinate migration if proven necessary. Use existing scoped commands; no parallel model.
3. Fulfill planned assets using Files and candidate lineage; validate bytes, digest, rights and expected revision. Preserve manual changes; return conflict and partial failure reports; support retry.
4. Resolve shared lesson reuse, immutable release pins and delivery readiness; implement independent review and separate release using existing governance. Preserve class adoption and learner records.
5. Integrate Brentwood Studio via canonical contracts: inventory, import preview, course composition, delivery readiness, review, errors and author/teacher/learner visibility. No design overrides or fake transaction success.
6. Export round-trip and prove end-to-end acceptance in an isolated runtime, then coordinate independent review and both canonical CI jobs.

## Acceptance fixture

Use a synthetic multi-course package first. Authorized From Fragmentation to Flourishing planning target: six courses (one introductory masterclass, eight-session foundations, four-session family, church, leadership and facilitator courses), eight shared modules, 24 core lessons, 25 session definitions, five native delivery modes plus instructional patterns, and a variable asset inventory. Specialized courses are proposed, not approved. Keep original proprietary documents and generated content out of Git and external providers until rights are established. Do not hardcode TTM counts or terminology into the platform. Reflection remains private; no clinical credential or treatment claims.

## Acceptance gates

- Validate without writes; reject unknown schema, missing/duplicate/dangling keys, invalid delivery modes and inconsistent required assets.
- Scaffold complete draft portfolio from plan-only package, replay same digest without duplicates, reject conflicting replay and cross-tenant writes.
- Upload one asset, fulfill exact planned identity, read back actual bytes and source lineage; replays safe, wrong type/digest/rights denied. Unrelated draft/approved content unchanged.
- Required and optional assets differ by delivery mode. Incomplete drafts hidden from learner and registration; release only after independent authorization. Prior class pins remain stable.
- Prove approved course through adoption, enrollment, learner activity, assessment and completion. Test native and external production paths; no live spend, primary migration or deployment without separate authority.

First slice is validation only; no claim of import or release acceptance.
