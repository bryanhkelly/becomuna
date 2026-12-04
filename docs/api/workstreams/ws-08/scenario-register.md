# WS-08 scenario register

| Scenario                                        | Result   | Evidence                                                             |
| ----------------------------------------------- | -------- | -------------------------------------------------------------------- |
| API-E2E-10 individual purchase                  | executed | `apps/api/tests/integration/commerce-lifecycle.test.ts`              |
| API-E2E-10 guardian-funded purchase             | executed | Immutable guardian/beneficiary SQL readback                          |
| API-E2E-10 institutional quantity purchase      | executed | Immutable organization buyer/beneficiary SQL readback                |
| API-E2E-10 partial payment and zero outstanding | executed | 75 + 45 against 120; exact decimal assertions                        |
| API-E2E-10 refund and full reversal             | executed | 20 + 55 + 45 reversal; balance 120 after refund; entitlement revoked |
| API-E2E-10 finance denial and allocation replay | executed | 404 concealment and stable allocation ID                             |
| WS08-01 zero-price fulfillment                  | executed | No invoice/payment/provider dependency; entitlement persisted        |
| API-E2E-11 funding lifecycle                    | blocked  | WS-00 migration/command allocation and WS-06 evidence consumer       |
| API-E2E-12 marketplace lifecycle                | blocked  | WS-03 scheduling and WS-06 evidence/task consumer                    |
| WS08-04 subscription/license lifecycle          | blocked  | Product term and consumer contract unavailable                       |

The existing 16 SQL scenarios and four database contention races pass against
the compiled schema. Provider-event replay is verified as a canonical uniqueness
precondition by idempotent allocation/reversal requests; no external webhook was
claimed.
