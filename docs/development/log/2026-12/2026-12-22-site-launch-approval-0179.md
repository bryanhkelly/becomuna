# Site launch approval by platform administrators (0183, authored as 0179)

Date: 2026-12-22. Product owner directed: "build the screen", after finding that Test.01 could not place Classes without an approved operating authorization and that only the site's own organization could grant one. The owner chose platform administrators as the approvers and the screen in both Launch Studio and site settings. Work record: [LAUNCH-STUDIO](../../work/LAUNCH-STUDIO.md).

Status: **merged to main on 2026-12-25 as `0183-site-launch-approval`; registered but not applied to primary.** It was authored as `0179-site-launch-approval` on branch `verify/site-launch-approval`. That id went to `0179-site-story-consent` first, so it was renumbered when the product owner directed the merge ("if appropriate merge these"). Main's Brentwood package already contains the launch approval components, so it is kept.

## Meaningful changes

- **Migration `0183-site-launch-approval`** ([artifact](../../../../packages/database/schema/forward/0183-site-launch-approval.sql)):
  - Platform permission `approve_site_launch`, granted to `platform_operator`; nullable `qualification_decisions.note`.
  - Reads `get_site_launch_approval` (managers of the site's organization and approvers) and `list_site_launch_approvals` (approvers only).
  - Commands `request_site_launch_approval` (organization managers; a per-organization `site-launch` base qualification, one open request, replay by command id) and `decide_site_launch_approval` (approvers; approve, or decline with a required note; approval grants the operation an institutional operating authorization issued by the approver's platform organization).
  - `ws06_decide_qualification` and `ws06_grant_operating_authorization` now also require `approve_site_launch`: an organization can no longer approve itself. This changes existing commands, so the API is released before the migration reaches primary.
- **API** (OpenAPI and SDK regenerated): `GET …/sites/{siteId}/launch-approval`, `POST …/launch-approval/requests`, `GET /api/v1/platform/launch-approvals`, `POST /api/v1/platform/launch-approvals/{applicationId}/decision`.
- **Brentwood** (main `9fa08bcf`): `LaunchApprovalPanel`, `LaunchApprovalsPage`, an `approval` prop on `LaunchStudioPage` and an `approval` section on `SiteSettingsPage`, with stories and the page catalog entry `administration.launch-approvals`.
- **Web:** the Approval panel in Launch Studio (forms and assistant), the Launch approval section in site settings (organization managers ask; site-confined leaders read), and `/platform/launch-approvals` with a Launch approvals menu entry for holders of `approve_site_launch`.

## Verification

- **Database:** the artifact applied to a Neon branch of primary (173 migrations) and the new [scenario](../../../../packages/database/schema/scenarios/site_launch_approval.sql) passed there as the restricted `becomuna_app` role: requests, replay, refusal of self-approval through the new and the older commands, outsider isolation, the required decline note, the issued authorization and its audit events. The branch was deleted afterwards.
- **Code:** API and web typecheck, lint, Prettier on changed files, `contracts:check`, `sdk:check`, `architecture:check`, `docs:check`, `docs:test`, `migrations:check`, and `brentwood:check`, `brentwood:test`, `brentwood:audit`, `brentwood:pages` with the local Brentwood candidate. Web tests 371/371. API tests 375/376; the failure is the FFmpeg image derivative test, because FFmpeg is not installed on this machine.
- **Brentwood:** its checks pass except `test:size`, which main already fails.
- **Not run:** the [integration test](../../../../apps/api/tests/integration/launch-approval.test.ts) and the browser regression, which need a disposable local PostgreSQL; both run in CI.

## Remaining work

- Deploy the API and web from main, then apply `0183-site-launch-approval` to primary. It is release-first because it changes commands the API already calls: the API that knows the new rules must be live before they take effect. That API reports ready while the migration awaits application.
- Withdrawing an approval is not offered yet.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
