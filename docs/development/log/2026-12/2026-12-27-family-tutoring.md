# Families buy tutoring in Discover

Date: 2026-12-27 UTC. Third step of cycle 4 of [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md), after [materials](2026-12-27-family-materials.md). Product owner directed, December 27: "Merge and migrate, then start cycle 4", then "Continue" after the [proposal](../../intake/product-cohesion/TUTORING-MATERIALS-PROPOSAL.md).

## Meaningful changes

An organization sells a set number of tutoring sessions. A family buys them in Discover, the organization assigns a verified tutor and the times, and the sessions are on everyone's calendar. There is no new page or menu item.

- `0220-family-tutoring` makes a tutoring package an offering with a number and length of sessions. Prices, orders, checkout, invoices, refunds and payouts are the existing ones.
- **Discover:** Tutoring joins the Show filter once some is for sale. Who may buy is the same as for materials: an adult, or a guardian with purchase authority, never a learner under 18 alone.
- **Work queue:** staff who enroll learners see tutoring that needs a tutor, a time or a confirmation, and do all three in a drawer there. Only a person with a current qualification someone else verified is offered as tutor. A learner under 18, or whose age is unknown, also needs a tutor with a verified clearance.
- **Calendar:** a session is on the calendars of the tutor, the learner and the guardian who bought it. It cannot overlap what the tutor or the learner already has. A cancelled session is given back.
- **Tutor:** a finished session is in their Work queue and on Home, and is marked as held on its calendar page. Someone else confirms it, and that records what the tutor earned. Paying them stays outside Becomuna.
- **My purchases and My Family:** sessions left, the tutor and the next time.
- **Publisher hub:** Listings sells tutoring and stops selling it. Sales and payouts shows how many sessions of each sale were held. A refund cancels the sessions still ahead.
- Materials and class purchases now send the chosen workspace with every request, which people with several workspaces need.

## Verification

- `scenarios/family_tutoring.sql`: who sells, buys, arranges, tutors and confirms, every refusal, a refund and a change of tutor.
- `family-tutoring.test.ts`: publish, repeat, refuse an under-18, buy for a child, refuse a tutor without a clearance, assign, plan, cancel, hold, confirm, stop selling.
- Browser regression: a guardian getting free tutoring for a child, the registrar arranging it, the tutor marking it as held, and the registrar confirming it, at 390 and 1440 pixels.

## Remaining work

- Merge and primary application of 0218, 0219 and 0220, each with the product owner's go-ahead.
- Until 0220 is applied, the new reads fail: staff see that some Work queue lists could not be checked, and Publisher hub says some records could not be loaded.
- Paid checkout was not run against the payment provider. No organization has a payout account yet.
- Whether a session the learner missed counts as held is not decided. Today a person decides: marking it as held uses it, cancelling it gives it back.

## References

- [Proposal](../../intake/product-cohesion/TUTORING-MATERIALS-PROPOSAL.md)
- [Placement map](../../intake/product-cohesion/PLACEMENT-MAP.md)
