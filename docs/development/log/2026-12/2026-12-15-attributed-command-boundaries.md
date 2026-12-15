# December 15, 2026 — Attributed command boundaries

## Meaningful changes

Source baseline: `0127b345f34bfb5a125f1ea2852e47567537a0a0`, accepted PR #157.

Reuse the existing attributed principal transaction boundary for eight commands
in Conferences, CRM and Resources. Preserve the original order of self
attribution and workspace selection, explicit organization selection, domain
checks, receipt handling and restricted database transaction. Retain
specialized command checks where the preconditions are not identical.

The existing helper now forwards optional organization and serializable
isolation inputs to the canonical transaction. Regression coverage exercises
the attribution-first failure ordering and participants without an
institutional workspace.

Five Communications campaign commands and the attributed campaign-message
read now reuse the same boundary; the seven Survey organization commands
reuse it through their existing module helper. Personal notification reads,
personal survey responses and other attribution-only operations retain
their narrower requirements. No additional permissions are introduced.

## Verification

Both canonical CI jobs passed on combined revision
`8bdb30069dad47101147c7360a60602fb2d46bfb`; PR #159 merged into main at
`5479986ba722258c380a9cc8c13fae8becaa4255`. The command
boundary changes do not modify routes, database migrations, generated contracts,
production data or deployment.

## Remaining work

Integrate with the corrected route-registry slice. Retain domain-specific
permission and receipt checks and extend the shared boundary only to commands with
equivalent preconditions. Run both canonical CI jobs on the integration revision.

## References

- [API development standards](../../../api/foundation/DEVELOPMENT-STANDARDS.md)
- [Initial consolidation](2026-12-15-architecture-consolidation-slice.md)
