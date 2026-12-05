# Professional services UI acceptance dependencies

The administrative request screen uses the existing canonical requestProfessionalService command and selected operation/deployment context. It is not a learner-facing service.

Do not enable provider matching or completion until the backend owner resolves and verifies:

- The existing match_professional_engagement function in 0016-phase02-closure.sql can insert a synthetic-test qualification with verified state. Matching must instead require independently established, current provider qualification and authorized service offering.
- Matching must verify the provider, owner, compensation terms, and request eligibility, including replay and concurrency.
- Completion must enforce compensation terms, correct evidence authority, and prevent multiple earnings for the same delivery unless explicitly supported by the business model.
- Authorized request, engagement, provider and compensation directories are missing from the current canonical HTTP contract.
- No claim of provider payout or real settlement may be made from a synthetic earning.

Keep the existing service domain. Route the backend integrity dependencies to the relevant API/database owners rather than implementing parallel services in the application.

Funding and purchasing command screens likewise do not establish external payment or settlement. Reference-only controls require authorized discovery readers before full browser acceptance.
