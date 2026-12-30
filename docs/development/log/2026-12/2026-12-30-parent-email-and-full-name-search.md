# A teenager corrects a parent's email, and people search takes a whole name

Date: 2026-12-30. Product-owner directed: "Fix 1 and 2 in main". Base revision `dc2bacd0`.

## Meaningful changes

- **Parent's email**: before joining a program, a teenager whose parent has not agreed yet sees the address that was emailed and can change it. The new address is emailed once and the earlier one can no longer answer. After a refusal they can ask someone else. Once a parent agrees, it cannot be changed. A teenager cannot name their own address. Repeated changes are limited per request and per address, apart from the sign-up limits.
- **People search**: the People directory and people view find a person by first, last or preferred name, or a whole name with either part first ("Billy Smith", "Smith, Billy"). Extra spaces do not matter. Who a reader may see is unchanged. The site-wide search and calendar invitations already took a whole name.
- Migration `0252-parent-email-and-full-name-search`.

## Verification

- `minor-accounts.test.ts`: the correction, one email for a repeated address, the teenager's own address refused, a second request after a refusal, and refusals for an adult, for a teenager whose parent agreed and without a sign-in.
- `organization-journeys.test.ts`: six ways to type a name in both directory reads, and a wrong last name that finds nobody.
- `minor-accounts-browser-journey.mjs`: a teenager signs up with a mistyped address and corrects it, and the parent then approves.

## Limitations

- If the person at a mistyped address approves before the teenager notices, the teenager cannot remove them or name someone else.

## Remaining work

- Apply `0252` to primary after `0251-notifications-name-the-learner`, with the product owner's authorization. Until then the correction does not appear and a whole name finds nobody, as before.

## References

- [Child and teen accounts](2026-12-30-child-and-teen-accounts.md)
- [Identity and organizations](../../../product/IDENTITY-AND-ORGANIZATIONS.md)
