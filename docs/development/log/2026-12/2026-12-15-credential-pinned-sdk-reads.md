# December 15, 2026 — Credential-pinned SDK reads

## Meaningful changes

Original source baseline: `0127b345f34bfb5a125f1ea2852e47567537a0a0`.
Integration baseline: `5479986ba722258c380a9cc8c13fae8becaa4255` (accepted PR #159).
Reuse the learning loader's credential pinning and before/after request
checks across all seven composite SDK read loaders. Stop issuing follow-on
requests after logout or credential replacement. Preserve response shapes,
existing messages and device-pairing command behavior.

## Verification

Added twenty-one regression tests covering changed and absent credentials
and explicit caller scope changes under the same credential.
The source is staged, not yet tested or accepted. No database, deployment or
production changes.

## Remaining work

Run both canonical CI jobs on the proposed integration revision.
Clients may provide a live `scopeKey` callback to the composite read
boundary for same-token workspace changes. A static or omitted callback
cannot detect such changes. Continue using the existing session scope and
cancellation lifecycle; this is an additive SDK contract, not a web adapter
cutover or server authorization rule.

## References

- [Web composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Initial consolidation](2026-12-15-architecture-consolidation-slice.md)
