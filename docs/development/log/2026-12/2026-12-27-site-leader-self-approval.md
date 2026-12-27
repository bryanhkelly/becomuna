# Site leaders approve their own work

Date: 2026-12-27. Product owner directed: a site leader's action should not need another person's approval "unless it's a platform approval or related to organizational hierarchy", then "Yes, reserve 0202 and merge to main".

## Meaningful changes

- Registered [0202-site-leader-self-approval](../../../../packages/database/schema/forward/0202-site-leader-self-approval.sql), release-first and not applied to primary. It removes the second person from website revision approval, and from class and program award approval when the approver leads the site or organization. An organization administrator can also take a credential role themselves.
- It relaxes the `credential_versions` constraint that required a different award approver. An award author who does not lead the site still cannot approve their own award.
- Unchanged: platform launch approval, permissions, tenant isolation and the record of who approved.
- The credential draft messages no longer say that an independent approver is needed.
- The credential screens offer an administrator their own drafts to publish. Until the migration is applied the database refuses that choice, so release and migration should follow closely.

## Verification

- The new [scenario](../../../../packages/database/schema/scenarios/site_leader_self_approval.sql) passes with 0202 and fails without it, on local disposable PostgreSQL 16 (CI uses 18).
- The launch journey in `launch-workflows.test.ts` now has a site leader approve the revision they made.
- The South Hayward setup rehearsal asserted the old rule, and failed `verify` on the first attempt. Its owner now approves the website, and someone who does not lead the organization is refused. The setup script says so too.
- `verify` and `browser-regression` must pass on the merged revision.

## Remaining work

- Release, then apply 0201 and 0202 to primary, in that order, each with the product owner's authorization.
- Not changed, because they are not approvals of a site leader's own work: the two-person safeguarding intake minimum, reporting disclosure review and granting oneself access to a learner's records.
- Website approval still needs an organization document as evidence.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
