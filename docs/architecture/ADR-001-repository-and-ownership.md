# ADR-001: Repository and ownership boundaries

- Status: Proposed
- Context: Becomuna is a clean rebuild, but the database and design foundations originate in independently governed repositories.
- Decision: Use one npm monorepo with Becomuna as the canonical owner of model authority after acceptance, API/domain behavior, contracts, SDK, and application code. Consume Brentwood one-way as an immutable package. Keep CAN OS read-only.
- Alternatives: Monolithic multi-project copy, runtime submodules, synchronized database repositories, or copied design source.
- Consequences: Ownership is explicit and dependency direction is enforceable. Source cutover requires explicit evidence; independent provenance must be refreshed before updates.
