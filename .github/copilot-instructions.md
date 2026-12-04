# Becomuna engineering instructions

- Preserve the rebuild order: database, design system, API, then application screens.
- Becomuna owns the canonical model, generated SQL, migrations, domain rules, HTTP API, authorization, and generated SDK.
- Brentwood owns design tokens and presentation components. Consume its immutable package; never copy its source or create a parallel component library.
- The database logical model is authoritative. The compiler is the only SQL writer, and schema changes require deterministic generation plus clean-catalog verification.
- The HTTP API is the single mutation boundary. Do not create direct browser/database access, an alternate RPC API, or QA-only bypasses.
- Generate the OpenAPI document and TypeScript SDK from one source. Do not hand-edit generated contract or client artifacts.
- Do not introduce Sections, invented Class Versions, separate noncredit enrollment/gradebook architecture, or legacy compatibility layers.
- Establish authorization and tenant isolation with non-owner roles and negative cases; enabled RLS alone is not proof.
- Continue independent setup work through blocked dependencies, and mark blockers with evidence rather than silently accepting them.
- The API foundation is the only HTTP mutation boundary. Add a business operation by following `docs/api/foundation/MODULE-TEMPLATE.md`: one module, repositories that call approved database functions, and a generated SDK contract. Do not add a second client, a Brentwood import in the API or SDK, or a route for an unactivated demand-driven component.
- Protected reads and writes run in one transaction as `becomuna_api_runtime`, `SET LOCAL ROLE becomuna_app`, with the actor taken from the verified session. Do not query protected data on the pool connection.

- Follow `docs/api/phases/README.md`. Phase 02 and Phase 03 are accepted (`api-functional-baseline-v1.0` at `44751f9`); Phase 04 component alignment is next only when explicitly assigned. One integration owner works through the phases in order; no new parallel workstream wave. Historical WS-03–08 directives retain business requirements and tests, but their parallel branch instructions are superseded. WS-00 foundation implementation is complete. Primary `becomuna_v1` is through `0009`; `0010`–`0017` are isolated/CI-verified only until owner authorization, and the next unused migration id is `0018`. One serial integration owner writes to `main`; do not start new parallel workstreams or a new foundation phase. Preserve existing source and evidence; make actual changes and verify before advancing.
