# Commerce ledger retry and fulfillment recovery acceptance candidate

Baseline: `a830c3edbd74d538141056c6bc563d87e681a685` (main). Independent of payment transport PR #205; no runtime, schema, SDK or provider configuration changes.

Extend the existing API-E2E-10 disposable database scenario with simultaneous identical purchase requests, persisted single-line readback, negative duplicate provider-event and applied-evidence mutation fixtures, refusal of premature paid fulfillment with no fulfillment row, then simultaneous recovery using the same fulfillment key after complete allocation. Require identical entitlement and fulfillment IDs and exactly one persisted fulfillment. The provider evidence fixtures remain synthetic and owner-seeded; the purchase/fulfillment commands use the restricted API runtime.

Verification: source inspection only at authoring; canonical verify and browser-regression plus independent review required before main integration. Not evidence of webhook ingestion, live payment processing, cross-tenant merchant binding, migration acceptance or production readiness. No production database writes.

Follow-up: provider-event ingestion must use the existing financial evidence model and an authorized transaction boundary. Institutional purchase replay currently derives order/line identifiers from organization and request rather than deployment; review exact deployment identity and historical replay compatibility with WS-00 before changing durable contracts.
