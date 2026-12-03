# ADR-005: API contract and generated SDK

- Status: Proposed
- Context: One HTTP definition must drive validation, documentation, and client types without independently maintained duplicates.
- Decision: Use code-first Fastify JSON/OpenAPI schemas as the authoring source. Generate the canonical OpenAPI artifact deterministically from the built host, generate TypeScript SDK types with `openapi-typescript`, and fail CI on drift.
- Alternatives: Contract-first authoring with conformance generation, duplicate hand-maintained types, or a manually written client.
- Consequences: Route schemas and runtime validation remain aligned. Product endpoint additions must define stable operation IDs and standard `/api/v1` semantics before SDK generation.
