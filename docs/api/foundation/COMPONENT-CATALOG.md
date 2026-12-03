# Component catalog

`component-registry.json` is the inventory. This page is the readable view of the same ids. `scripts/check-foundation-registry.mjs` rejects a tier that disagrees with API-FND-001.

Required components CORE-01 through CORE-09, AUTH-01 through AUTH-08, DATA-01, DATA-03, DATA-04, REL-01, REL-02, and TEST-01 through TEST-08 are verified by the unit tests, the reference-workflow test, or the architecture and contract commands.

BIZ-01 through BIZ-05 are the scheduling, capacity, revision, evidence, and money slices those workflows use. DATA-02 is implemented only as the published query parameters.

BIZ-08, versioned publication, is consumed by the programs module. Offering publication and curriculum publication pin a version that was authored and reviewed. Registration, price, and enrollment stay separate commands. Deployment binds an existing operating authorization.

Tier D records initial demand-driven classification, not a permanent prohibition. DATA-06, DATA-07, and PLAT-05 are activated by the existing WS-01 scoped tagging, affiliation, and channel-choice contracts. Other tier D components remain deferred until a business consumer exists. Activation records the workstream, reason, operation ids, implementation owner, consumers, contracts, and test evidence. Reserved route surfaces require matching activation; acceptance requires verified evidence.

AUTH-01 is verified with `verification_mode: test-issuer`. The verifier is `jose` `jwtVerify` with the configured issuer, audience, and JWKS URI. The test issuer is not a second verification path and is not a production issuer.

The shared principal in `apps/api/src/foundation/context.ts` carries the authenticated actor, the represented subject, and the resolved workspace: organization, operation, site, effective roles, and capabilities. Business services receive that workspace through `withPrincipal`. Unactivated demand-driven components stay deferred until a business API has a consumption requirement.

WS-01 organization, role, network, tag, and guardian routes live in `apps/api/src/modules/organization` and the identity module. Channel choices use `/api/v1/me/channel-choices`; this is the existing preferences contract, not a second store. DATA-05 and PLAT-06 stay deferred.

WS-02 uses shared eligibility for enrollment, reservation claims and transfers, with private authorization helpers and durable command replay. Its typed programs contracts separate publication and learner selection of adopted instructional tracks. CI covers the authenticated journeys, schema and SDK equivalence, and authorization privileges. See [WS-02 handoff](../workstreams/ws-02/HANDOFF.md).

The access checker defaults every operation to bearer authentication, except the existing exact health/session-bootstrap contracts. Verified components may register explicit operation-level exceptions in `operation_access`. See [API conventions](API-CONVENTIONS.md) for public and purpose-token requirements. This is an evidence gate, not a substitute for runtime authorization tests.
