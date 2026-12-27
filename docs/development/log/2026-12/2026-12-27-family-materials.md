# Families buy materials in Discover

Date: 2026-12-27 UTC. Second step of cycle 4 of [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md). Product owner directed, December 27: "Merge and migrate, then start cycle 4", then "Continue" after the [proposal](../../intake/product-cohesion/TUTORING-MATERIALS-PROPOSAL.md).

## Meaningful changes

An organization sells a file. Its learners and families find it in Discover, pay as they do for a class, and download it from My purchases. There is no new page or menu item.

- `0219-family-materials` makes a material an offering with a file. Prices, orders, checkout, invoices, refunds and payouts are the existing ones. Lists of programs and offerings leave materials out.
- **Discover:** Materials joins the Show filter once something is for sale. An adult buys for themself; a guardian with purchase authority buys for a child. A learner under 18, or whose age is unknown, sees it and is told a parent or guardian needs to buy it. Nobody buys the same file twice for one person.
- **My purchases:** the files, whom each is for, and Download. The buyer and the child can both download it. A full refund ends that.
- **Publisher hub:** Listings sells a file, which is checked for malware first, and stops selling it. People who have it keep it. Sales and payouts names the material behind each sale and says whether it was downloaded.
- Eight operations were added. The purchase step after an order is shared between classes and materials.

## Verification

- `scenarios/family_materials.sql`: who sees, buys and downloads, and every refusal.
- `family-materials.test.ts`: upload, scan, publish, repeat, refuse an under-18, buy for a child, download as the child and the guardian, stop selling.
- Browser regression: the publisher page and its form, a guardian getting a free pack for a child, and My purchases, at 390 and 1440 pixels.

## Remaining work

- Merge and primary application of 0218 and 0219, each with the product owner's go-ahead.
- Until 0219 is applied, the new reads fail: Discover and My purchases show no materials, and Publisher hub says some records could not be loaded.
- Paid checkout was not run against the payment provider. No organization has a payout account yet; free files work without one.
- The browser run does not upload or download a file, because it has no file storage. The integration test covers both against a stand-in.
- Existing gap, not changed: a full refund of a class a guardian bought does not end the child's access. Materials are not affected.
- Tutoring, in the [next step](2026-12-27-family-tutoring.md).

## References

- [Placement map](../../intake/product-cohesion/PLACEMENT-MAP.md)
