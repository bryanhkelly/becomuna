# ADR-003: HTTP host and runtime

- Status: Proposed
- Context: Setup needs the smallest conventional HTTP foundation with schema support, structured logging, and Node 24 compatibility.
- Decision: Use Fastify 5 on Node 24 with its typed route schemas and structured logger. Keep composition and transport adapters in the API host; domain rules remain independent.
- Alternatives: Inventing a transport framework, selecting a new worker-oriented runtime, or carrying historical framework choices without current operational constraints.
- Consequences: The host is mature and OpenAPI-capable with a small surface. Hosting and scaling remain separately undecided, and no product endpoints are introduced by this ADR.
