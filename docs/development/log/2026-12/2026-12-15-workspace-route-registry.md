# December 15, 2026 — Workspace route registry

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

Verification of this slice is pending on its own exact revision. No API,
database, Brentwood artifact, production deployment or migration changes.
Indexed learning lookup work remains coordinated in issue #158.
