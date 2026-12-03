# Component catalog

`component-registry.json` is the inventory. This page is the readable view of the same ids. `scripts/check-foundation-registry.mjs` rejects a tier that disagrees with API-FND-001.

Required components CORE-01 through CORE-09, AUTH-01 through AUTH-08, DATA-01, DATA-03, DATA-04, REL-01, REL-02, and TEST-01 through TEST-08 are verified by the unit tests, the reference-workflow test, or the architecture and contract commands.

BIZ-01 through BIZ-05 are the scheduling, capacity, revision, evidence, and money slices those workflows use. DATA-02 is implemented only as the published query parameters.

BIZ-08, versioned publication, is consumed by the programs module. Offering publication and curriculum publication pin a version that was authored and reviewed. Registration, price, and enrollment stay separate commands. Deployment binds an existing operating authorization.

DATA-05 through DATA-07, BIZ-06, BIZ-07, and PLAT-01 through PLAT-06 stay deferred. They have no routes. The acceptance check fails if OpenAPI grows a tasks, notifications, files, search, preferences, or geography path.

AUTH-01 is verified with `verification_mode: test-issuer`. The verifier is `jose` `jwtVerify` with the configured issuer, audience, and JWKS URI. The test issuer is not a second verification path and is not a production issuer.

The shared principal in `apps/api/src/foundation/context.ts` carries the authenticated actor, the represented subject, and the resolved workspace: organization, operation, site, effective roles, and capabilities. Business services receive that workspace through `withPrincipal`. Twelve demand-driven components stay deferred until a business API has a consumption requirement.

WS-01 organization, role, network, tag, and guardian routes live in `apps/api/src/modules/organization` and the identity module. Channel choices use `/api/v1/me/channel-choices`, so the deferred preferences path stays absent. DATA-05, PLAT-05, and PLAT-06 stay deferred.

WS-02 uses shared eligibility for enrollment, reservation claims and transfers, with private authorization helpers and durable command replay. Its typed programs contracts separate publication and learner selection of adopted instructional tracks. CI covers the authenticated journeys, schema and SDK equivalence, and authorization privileges. See [WS-02 handoff](../workstreams/ws-02/HANDOFF.md).
