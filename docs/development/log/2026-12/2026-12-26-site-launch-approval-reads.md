# Launch approval read corrections (0184)

Date: 2026-12-26. Product owner directed: "Make the recommend updates to main and make the necessary db migrations to prod".

## Meaningful changes

- **0183** was applied to primary after the API that serves it was already live. See the [primary 0183 log](2026-12-26-primary-0183.md).
- **0184-site-launch-approval-reads.** `get_site_launch_approval` now allows a manager whose `manage_organization` assignment covers the site, including a site-scoped assignment. `list_site_launch_approvals` orders the filtered queue oldest-first before applying the limit.
- **API.** `getSiteLaunchApproval` binds a non-approver to the selected workspace. Launch approvers may still read any site.
- Coordination records now name 0183 as applied and 0184 as the next release-first migration.

## Verification

- Local disposable PostgreSQL: compiled schema load, `scenarios/site_launch_approval.sql`, `migrations:check`, `docs:check`.
- Canonical `verify` and `browser-regression` are required on the proposed main revision.

## Remaining work

- Release the API that includes the workspace-bound read, then apply 0184 to primary.
- A signed-in production request and decision still need an operator session.
- Withdrawing an approval is not offered yet.
- GitHub branch protection for `main` was reported off; enabling it needs repository administration.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [0184 migration](../../../../packages/database/schema/forward/0184-site-launch-approval-reads.sql)
