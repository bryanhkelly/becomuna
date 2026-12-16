# Self-service role invitations

## Meaningful changes

Owner-directed ecosystem integration. An authenticated person may have pending role invitations even when they cannot select an organization. The existing account page requires a manually supplied assignment reference, and the organization directory is not an appropriate self-discovery boundary. This candidate lists only the authenticated actor's own pending role assignments, using the existing active self-session check, canonical role/scope records and keyset pagination. Accept through the existing acceptRoleAssignment command; never accept automatically. No new role, table, credential or parallel invitation model.

## Verification

A disposable registered SQL scenario exercises an actor with no workspace role, own pending roles and pagination, rejection of mismatched sessions and digests, foreign invitation acceptance denial, and acceptance followed by pending-list and workspace readback. Initial canonical run 49770813822 failed at workspace readback: accept_role_assignment records clock_timestamp(), while actor_workspaces uses transaction now(). The same long-running rollback transaction could not see the newly effective permission. The correction uses a dedicated disposable catalog, commits the real acceptance, verifies workspace authority and pending-list readback in a fresh transaction, then drops only that disposable catalog. The assertion is retained, not bypassed. Exact-head rerun is required; the candidate is not yet an installed migration or API. No production writes.

## Remaining work

Coordinate shared migration allocation with WS-00 and promote the verified function through the normal compiler and ledger. Extend the organization module with a self-scoped paged GET and generated SDK, and expose pending invitations through the existing account role invitation page; present organization, role and scope, deliberate acceptance, independent reload and empty/error states. Retain manual reference as fallback until the discovery workflow is deployed. Prove represented-context denial and browser acceptance without a selected organization. Do not put real invitation identifiers in source or fixture data.

## References

- [Ecosystem integration](../../intake/ecosystem-stabilization/EXECUTION-BRIEF.md)
- [SHCU scenario](../../../scenarios/03-SOUTH-HAYWARD-UNIVERSITY.md)
