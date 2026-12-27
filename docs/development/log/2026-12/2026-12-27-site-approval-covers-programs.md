# One launch approval covers every program

Date: 2026-12-27. Product owner directed: "Yes, reserve 0203 and build both", for offering a program without an approval reference and for optional website evidence.

## Meaningful changes

- Registered [0203-site-approval-covers-programs](../../../../packages/database/schema/forward/0203-site-approval-covers-programs.sql), release-first and not applied to primary.
- An institutional authorization, which launch approval grants, covers every deployment of its operation and is no longer used up by the first. This includes ones the first deployment already used. Offering a program, placing a class, the deployment record and the learner participation check agree on it.
- "Offer this program" no longer asks for an approval reference. `authorizationId` stays optional in the API. A site without a current approval is told to ask for one.
- Placing a class in a program that relies on the site's approval needs that approval to still stand. An authorization bound to one program works as before.
- Website approval accepts no evidence, as its form already said.

## Verification

- Local disposable PostgreSQL 16 (CI uses 18): the new [scenario](../../../../packages/database/schema/scenarios/site_approval_covers_programs.sql) passes with 0203 and fails without it. It covers three programs under one approval, another tenant, a lapsed approval, a single-program authorization and website evidence.
- The launch journey offers a program without naming an approval.

## Limitations

- The release must reach the live API before the migration. Until the migration is applied, "Offer this program" is refused as needing an approval.
- Website addresses still stay pending, and families still need an invitation to register.

## Remaining work

- Release, then apply 0202 and 0203 to primary, in that order, with the product owner's authorization.
- Click through "Offer this program" in a browser.

## References

- [Launch and publication](../../../product/LAUNCH-AND-PUBLICATION.md)
