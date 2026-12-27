# Proposal: selling tutoring and materials to families

Status: **proposed on 2026-12-27; awaiting the product owner.** Only the matching fix below is built, on a branch.

Input for [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md), cycle 4 after the [placement map](PLACEMENT-MAP.md). It was made by reading the database functions, the API and the web pages on 2026-12-27.

## What it adds

A learner or guardian can buy tutoring sessions or a digital material in Discover, pay the same way as for a class, and find it with their other purchases. The organization that sells it manages it in Publisher hub.

It is one more thing to sell in the existing shop, not a second shop. Prices, orders, checkout, invoices, refunds, disputes and payouts stay as they are. A price belongs to an offering today, so tutoring and materials become two new kinds of offering.

## Where it appears

| Person               | Page           | Change                                                                                            |
| -------------------- | -------------- | ------------------------------------------------------------------------------------------------- |
| Learner, guardian    | Discover       | Tutoring and Materials join the Show filter, each only once something is for sale                 |
| Learner, guardian    | My purchases   | Sessions left, and the material to download                                                       |
| Guardian             | My Family      | The child's tutoring sessions appear with their classes                                           |
| Site leader, finance | Publisher hub  | Listings gains tutoring and materials: create, price, stop selling. Sales already covers the rest |
| Registrar            | Work queue     | Tutoring that was bought and needs a tutor or a time                                              |
| Tutor                | Home, Calendar | Their sessions, and marking one as held                                                           |

There is no new page and no new menu item.

## Rules to approve

| Question                    | Recommendation                                                                                                                                       |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Who sells                   | Organizations. Independent tutors selling for themselves come later, if at all                                                                       |
| Who can buy                 | People who can already see that organization's programs. A guardian with purchase authority buys for a child; a learner under 18 does not buy alone  |
| Who can tutor               | Staff with a current qualification that someone else verified. For a learner under 18, also a current verified clearance, such as a background check |
| What is sold as tutoring    | A set number of sessions of a set length, such as five of 45 minutes                                                                                 |
| Choosing the tutor and time | The organization assigns the tutor and agrees the times with the family                                                                              |
| What is sold as a material  | A file to download, for the buyer's own use. Nothing is shipped                                                                                      |
| Refunds                     | Finance decides, as today. The page shows how many sessions were held or whether the file was downloaded                                             |
| Paying the tutor            | What they earned is recorded. Paying them stays outside Becomuna                                                                                     |

Marketplace curriculum is different and does not change: that is one organization licensing content from another.

## Order

1. **Matching fix.** Built. Naming someone no longer records them as a verified provider; the tutor needs a current qualification verified by another person, and a delivery is paid once at the agreed rate. The live database holds no service requests, so nothing needs correcting.
2. **Materials.** Smaller: list, price, buy, download, refund.
3. **Tutoring.** List, price, buy, assign a tutor, schedule, mark as held, refund.

Each goes through its API release first, then the database.

## Before a family can pay

On 2026-12-27 the live database had no payout account for any organization. Free items work without one. Paid ones need an organization to finish payout setup in Publisher hub.

Whether sales tax applies to tutoring or downloads depends on the place and needs an accountant. The existing tax setting treats prices as including tax.
