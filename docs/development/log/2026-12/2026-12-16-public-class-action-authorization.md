# Candidate: authorized public class registration projection

## Meaningful changes

WS-ECOSYSTEM-STABILIZATION / SC-03-03–04. Baseline `2e579a6049bd21ce58caa449fce433a0a007a4f9`. Prepared a restricted SQL projection in `packages/database/schema/candidates/public-website-class-actions.sql`. It derives a class CTA only from the exact active hostname/publication/revision, its immutable explicit action references, the existing managed link registry, and matching organization, site, deployment, operation, published offering and open public registration window. It returns only item identity and link code, not learner records or internal class identifiers.

Proposed future revision metadata is `registrationActions: [{ itemId, classId, code }]`. This is an internal binding declaration, not the existing v1 public content contract, nor an approved v2 contract. It must be validated on authoring and publication (including item identity, class kind, duplicate and extra fields, exact class association and scoped permissions). Do not place it in an existing v1 renderer definition or expose it in legacy public/preview JSON. An unavailable link suppresses the CTA; it never grants enrollment. Site matching is deliberately conservative: deployment must have an explicit authorized website-bound site; operation-only or online-only exceptions need a separately approved rule.

## Verification

Candidate source inspection only. No numbered migration, runtime route, public DTO, renderer pin or live publication changed. The earlier PR #193 browser gate passed; its formatting correction is a separate candidate. This SQL has not run in a migrated disposable database.

## Remaining work

Coordinate migration allocation and renderer version with existing owners. Before activation, test in a disposable database under the restricted role: matching published class, changed/withdrawn revision, foreign organization, unrelated site, wrong class, unavailable offering, closed/private registration, scheduled/expired/revoked link, malformed and duplicate references, no disclosure of internal fields, and same-revision runtime projection. Validate declarations before publication; strip private binding metadata and bind only the resulting item/code records to the approved renderer with configured application origin. Verify actual browser navigation, identity and enrollment readback. Keep SHCU unchanged until separate approval.

## References

- [Work specification](../../work/ECOSYSTEM-STABILIZATION.md)
- [SC-03](../../../scenarios/03-SOUTH-HAYWARD-UNIVERSITY.md)
- [Shared renderer candidate](https://github.com/bryanhkelly/website-templates/pull/3)
- [Registration journey](https://github.com/bryanhkelly/becomuna/pull/193)
