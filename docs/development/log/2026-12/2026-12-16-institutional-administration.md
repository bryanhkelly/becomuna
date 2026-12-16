# Institutional administration integration

## Meaningful changes

[WS-INSTITUTIONAL-ADMINISTRATION-CLOSURE](../../work/INSTITUTIONAL-ADMINISTRATION-CLOSURE.md) follows #198 and #199. Reconciled the [WS-00 allocation](https://github.com/bryanhkelly/becomuna/issues/119#issuecomment-7779086022) with main 224a313. Migration 0094 installs the site profile and self-role discovery functions from #196 and #197. Removed candidate DDL overlays so the restricted scenarios run against installed grants.

The organization module exposes getSiteProfile, updateSiteProfile and listMyPendingRoleInvitations via generated contracts. Standard site settings use revision-checked name and time zone changes and show existing route names. Launch entry derives its operation from the canonical site. The people page generates internal IDs, lists invitations, supports withdrawal and links to the shared account acceptance page. Discovery is restricted to personal context. The one-time invitation code is only available from issuance and must never appear in the directory or logs.

## Verification

Local PostgreSQL 18 fresh installation, upgrade, compiled catalog equivalence, schema application and scenario suite passed through 0094. Generated SDK and OpenAPI checks and 136 application tests passed. The initial discovery browser case found no pending roles because synthetic bootstrap accepts them all. Preserve that replay test and exercise a separate new invitation. Browser verification, canonical CI, deployment and independent acceptance are separate gates.

## Remaining work

The same workstream owns organization contact and default editing, structured site address and contact editing, facility edits and lifecycle, delegated command review, website branding and domain verification, registration publication binding, and remaining field and persisted workflow evidence. Staff identity binding requires trusted provider handling. Never solicit raw identity tokens on a product form. Guardian authority requires separate scope review. The last read-only primary comparison matched all 91 recorded versions and checksums. No production migration or SHCU publication is claimed.

## References

- [Work specification](../../work/INSTITUTIONAL-ADMINISTRATION-CLOSURE.md)
- [Facilities](2026-12-16-facilities-readback.md)
