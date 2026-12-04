# WS-08 scenario register

| Scenario                                        | Result   | Evidence                                                                                                                                            |
| ----------------------------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| API-E2E-10 individual purchase                  | executed | `apps/api/tests/integration/commerce-lifecycle.test.ts`                                                                                             |
| API-E2E-10 guardian-funded purchase             | executed | Immutable guardian/beneficiary SQL readback                                                                                                         |
| API-E2E-10 institutional quantity purchase      | executed | Immutable organization buyer/beneficiary SQL readback                                                                                               |
| API-E2E-10 partial payment and zero outstanding | executed | 75 + 45 against 120; exact decimal assertions                                                                                                       |
| API-E2E-10 refund and full reversal             | executed | 20 + 55 + 45 reversal; balance 120 after refund; entitlement revoked                                                                                |
| API-E2E-10 finance denial and allocation replay | executed | 404 concealment and stable allocation ID                                                                                                            |
| WS08-01 zero-price fulfillment                  | executed | No invoice/payment/provider dependency; entitlement persisted                                                                                       |
| API-E2E-11 funding lifecycle                    | executed | `phase02-closure.test.ts`; opportunity, application, award, claim and disbursement with SQL readback (`0016-phase02-closure`)                       |
| API-E2E-12 marketplace lifecycle                | executed | `phase02-closure.test.ts`; request, match and completion with SQL readback; no WS-03 session or WS-06 task is consumed by this internal path        |
| WS08-04 subscription/license lifecycle          | executed | `phase02-closure.test.ts`; subscription issue/cancel and content-license issue only; renewal, expiry and course-rights consumer are not implemented |

The existing 16 SQL scenarios and four database contention races pass against
the compiled schema. Provider-event replay is verified as a canonical uniqueness
precondition by idempotent allocation/reversal requests; no external webhook was
claimed.

## Phase 03 reconciliation

Revision `909cc11`, exact-head [verify 47300476087](https://github.com/bryanhkelly/becomuna/actions/runs/47300476087). `commerce-lifecycle.test.ts` (migration `0010-commerce`) and `phase02-closure.test.ts` (migration `0016-phase02-closure`, with `0017-claim-consent-bind` applied) run in `npm run test:integration` on the PostgreSQL 18 service. They use the generated SDK, the production session verifier with the synthetic test issuer, and independent SQL readback. All money movement is synthetic ledger data; no real charge, refund or payout was made and no provider webhook was claimed.

Not asserted through HTTP in the committed suites: `listMyEntitlements`, `getMyBenefitBalance` and `reserveOrReleaseLearnerBenefit`. Invoice void/reissue (`ws-08-CAP-012`) remains blocked on an approved invoice policy.

The funding and marketplace rows above were `blocked` in the branch-era register; they are marked `executed` only for the internal durable ledger path proven by `phase02-closure.test.ts`.
