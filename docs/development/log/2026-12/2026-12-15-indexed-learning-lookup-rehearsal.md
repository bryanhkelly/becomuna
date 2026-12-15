# December 15, 2026 — Indexed learning lookups

## Meaningful changes

Integration baseline: `522a87833838748b7f95a29d72c79660d346eb7d` (accepted PR #160).
Owner-directed continuation of issue #158. Proposed reservation
`0075-indexed-learning-lookups` communicated in issue #119, subject to
shared coordination. Add two exact-ID restricted learning projections, using
existing assignment, recipient, submission and staff indexes. Replace nested
pagination in assignment submission, grading and grade readback with one
restricted query each. Preserve response shapes, command attribution,
workspace checks and idempotency. No new public API or logical-model changes.

Generated the function-only forward artifact, predecessor-guarded wrapper,
manifest entry and compiled schema using the compiler's existing sorted
forward-fragment composition. Frozen prior migrations are unchanged. The
canonical compiler check and fresh/upgrade equivalence must pass.

## Verification

The installed-function scenario retains full-row parity with the original
pagination, large recipient collection, future publication, revoked staff,
unknown record, unrelated actor and execution ACL checks. API unit tests
assert exact query count, class binding and denied/absent semantics.
All new checks are pending CI; no primary installation of this proposal.

## Remaining work

Confirm the proposed migration allocation against other WS-00 requests.
Require exact-head canonical verify and browser-regression success, including
installed scenario and migration equivalence, before merge. After acceptance,
apply the immutable artifact with the existing migration ledger and target
guardrails and verify primary readback. Independent acceptance and performance
plan evidence remain separate.

## References

- [Migration coordination](https://github.com/bryanhkelly/becomuna/issues/119)
- [Lookup requirements](https://github.com/bryanhkelly/becomuna/issues/158)
- [Initial consolidation](2026-12-15-architecture-consolidation-slice.md)
