# Service matching requires a verified provider

Date: 2026-12-27 UTC. First step of cycle 4 of [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md). Product owner directed, December 27: "Merge and migrate, then start cycle 4".

## Meaningful changes

`0218-verified-service-providers` replaces two functions; the API contract does not change.

- `match_professional_engagement` no longer writes a verified "synthetic-test" qualification for whoever is named. The provider needs a role in the operating organization and a current qualification verified by someone else. Repeating a match returns it; before, it was refused.
- `complete_professional_engagement` accepts only quantity times the agreed rate, once for each engagement, and not from the provider.

It is release-first, because existing commands behave differently.

## Verification

`phase02-closure.test.ts` matches without a qualification, with an unverified, an expired and a self-verified one, and expects each to be refused; then matches, repeats, overpays, completes, repeats and tries to pay twice. A read of the primary database found no qualifications, requests, engagements or earnings.

## Remaining work

- Merge and primary application, each with the product owner's go-ahead.
- No screen uses matching yet. Selling follows the [proposal](../../intake/product-cohesion/TUTORING-MATERIALS-PROPOSAL.md) once approved.
- Evidence attached to a delivery is not checked.

## References

- [Placement map](../../intake/product-cohesion/PLACEMENT-MAP.md)
