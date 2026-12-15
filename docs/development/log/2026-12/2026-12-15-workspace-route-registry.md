# December 15, 2026 — Workspace route registry

## Meaningful changes

Source baseline: `0127b345f34bfb5a125f1ea2852e47567537a0a0` (verified PR #157 merge).

Recovered the four-file staged route and navigation extraction from the
same accepted source tree. All 91 authenticated route entries, guard kinds,
lazy page loaders, legacy redirects and the fallback are preserved. The
root shell retains public routes, authentication, context switching and
scope remount behavior. Navigation uses the existing capability and role
rules; it does not grant server permissions.

Updated the existing institutional and role invitation regressions to
follow the owning route registry, and extended the source inventory to
read literal route entries alongside the remaining root JSX. Added
representative matching, guard and deep-link tests.

## Verification

Combined route and command revision `8bdb30069dad47101147c7360a60602fb2d46bfb`
passed both canonical CI jobs in [run 49533540459](https://github.com/bryanhkelly/becomuna/actions/runs/49533540459).
Owner-authorized PR #159 merged into main at
`5479986ba722258c380a9cc8c13fae8becaa4255`. No API,
database, Brentwood artifact, production deployment or migration changes.

Prior revision `b4523d52` passed authenticated browser regression,
architecture, formatting, type checking, database scenarios and migration
equivalence. The new route test failed during module evaluation because
production configuration requires VITE_API_BASE_URL. The correction reads
the actual literal route registry using the TypeScript AST and exercises
React Router matching without evaluating application configuration. Existing
assertions and production configuration checks remain intact.

## Remaining work

Indexed learning lookup work remains coordinated in issue #158.

## References

- [Web application composition](../../../engineering/WEB-APPLICATION-COMPOSITION.md)
- [Prior accepted consolidation](2026-12-15-architecture-consolidation-slice.md)
