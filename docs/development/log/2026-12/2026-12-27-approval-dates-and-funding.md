# Launch approval can end, and funding is shown

Date: 2026-12-27 UTC. Cycle 6 of [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md). Product owner directed, December 27: "start cycle 6 once cycle 5 is live", then "Yes" to the proposal as written, including closing a site's web address when its approval ends. There is no new page or menu item.

## Meaningful changes

- **Launch approval has a last day.** An administrator may set one when approving. The site's leaders are told 30 days before and when it ends, and can ask again while it is still in force.
- **Launch approval can be withdrawn** with a reason the site's leaders see. The site's web address closes and it cannot add programs or classes. Classes already running continue.
- **Documents while deciding.** The approver sees the site's documents, opens stored copies, and sees which recommended ones are missing.
- **Subscriptions cannot be started.** The command and its route are gone, because nothing bills them, and program setup no longer offers that price. Cancelling one stays.
- **Funding is shown.** An award counts money, sessions, classes or credits, chosen from a list. Learners see what is left in Purchases & receipts, and guardians there and on the child's page in My Family. Checkout does not take it yet.
- **Repaired:** approving a site whose website was already published left its web address closed. No production site was affected.
- Brentwood `d33499f3` extends the launch approval pages for this, and is the new pin. It is on Brentwood main, with the product owner's permission.

## Verification

- `scenarios/site_launch_approval.sql` and every other scenario in order.
- `launch-approval.test.ts` and `phase02-closure.test.ts`; the API, SDK and web unit suites.
- Browser regression: a leader asks, an administrator approves until a day and withdraws, and the leader reads why; a guardian sees a child's funding. This part ran locally at 390 and 1440 pixels. The whole regression runs in CI.

## Remaining work

- `0222-approval-dates-and-funding` is release-first and follows `0221-replay-and-policy-owner`, which is on primary. Not applied to primary.
- An address closes by date at the next regular reminder pass, not at midnight.
- Programs carry no site. In an operation with several sites, new programs and classes stay open while any of them is approved. No production operation has several sites.

## References

- [Placement map](../../intake/product-cohesion/PLACEMENT-MAP.md)
- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
