# Site leaders approve their own work

Date: 2026-12-27. Product owner directed: a site leader's action should not need another person's approval "unless it's a platform approval or related to organizational hierarchy".

## Meaningful changes

- Added an unregistered [candidate](../../../../packages/database/schema/candidates/site-leader-self-approval.sql). It removes the second person from website revision approval, and from class and program award approval when the approver leads the site or organization. An organization administrator can also take a credential role themselves.
- It relaxes the `credential_versions` constraint that required a different award approver. An award author who does not lead the site still cannot approve their own award.
- Unchanged: platform launch approval, permissions, tenant isolation and the record of who approved.
- The credential draft messages no longer say that an independent approver is needed.
- The credential screens offer an administrator their own drafts to publish. Until the migration is applied the database refuses that choice, so release and migration should follow closely.

## Verification

- Local disposable PostgreSQL 16 (CI uses 18): the new [scenario](../../../../packages/database/schema/candidates/site-leader-self-approval-scenario.sql) passes with the candidate and fails without it.
- The 90 listed SQL scenarios give the same result with and without the candidate. Six fail in both, in this environment, and were not investigated.

## Remaining work

- Allocate a migration id on main, then register the candidate, its logical model constraint and its scenario. It is release-first.
- With registration, change the launch journey in `launch-workflows.test.ts`, which asserts that self-review is refused.
- Not changed, because they are not approvals of a site leader's own work: the two-person safeguarding intake minimum, reporting disclosure review and granting oneself access to a learner's records.
- Website approval still needs an organization document as evidence.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
