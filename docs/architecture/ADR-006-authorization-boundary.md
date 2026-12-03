# ADR-006: Authorization boundary

- Status: Proposed
- Context: Database RLS depends on verified identity, represented actor/context, organization/site/resource scope, grants, and transaction-local state. The setup has no product identity provider.
- Decision: The API will verify identity separately from membership, active context, and resource permission. It will derive the actor from the verified request, assert it only inside a dedicated database transaction, and use a least-privilege `becomuna_app` role without table ownership or `BYPASSRLS`. Business commands and scoped projections remain the database boundary.
- Alternatives: Trusting client-supplied actor/context, owner-role access, authentication-derived broad organizational access, or direct browser database access.
- Consequences: IdP selection remains undecided. Future writes require authentication, authorization, and transaction scope in the API, with pooled connections explicitly cleared between requests and negative RLS evidence.
