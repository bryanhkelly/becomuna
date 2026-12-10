# December 10, 2026 — React Router security update

## Scope and ownership

Maintenance found while working on WS-KNOWLEDGE-TO-PRODUCT. No product behavior change is intended.

## Meaningful changes

- `react-router-dom` 7.13.1 to 7.18.7 in the web application. `npm run security:audit` failed on main with two high-severity entries, one for `react-router` and one for its dependent `react-router-dom`. Most listed advisories concern server rendering or RSC modes; several concern client navigation and route matching.
- Generated OpenAPI and SDK files are checked out with LF endings. On Windows, `contracts:check` compared CRLF files with LF output and always reported drift.

## Verification

Local: `security:audit`, `sdk:prepare`, web build, typecheck, lint and 115 web tests passed. Browser regression runs in CI.

## Remaining work

- KaTeX, through `@openmaic/generation`, retains a low-severity advisory below the audit threshold.
- `security:audit` is not part of the CI workflow, so new advisories are not reported automatically.

## References

- [Build and release guidance](../../../setup/BUILD-RELEASE-DEPLOYMENT.md).
