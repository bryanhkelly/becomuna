# Account session administration candidate

Owner-directed WS-SESSION-ACTIVITY-MANAGEMENT continuation from main `15744d29`. This slice is independent of product activity collection and uses the existing canonical authentication sessions and representation contexts.

## Meaningful changes

- Account-owned, keyset-paginated active session inventory with current-session indicator, authentication method, authentication and expiration timestamps, last **recorded** activity, and managed/shared device indicators. No token digest, connection IP, represented person's identity, or invented device metadata is returned.
- Account-scoped remote session revocation, serialized against context changes and competing revocations. Only an active self context can administer its own account; cross-account and delegated requests cannot manage another account's sessions. The existing revocation trigger closes the target session context and active study intervals.
- Idempotent revocation with one consequential audit row, distinct from browser-observed activity. The existing current-session sign-out endpoint remains authoritative for the requesting session.
- Candidate HTTP GET /api/v1/auth/sessions and DELETE /api/v1/auth/sessions/:sessionId using the identity repository/service/route boundaries with no-store responses.
- Restricted-role disposable integration coverage for pagination, missing and invalid authorization, cross-account rejection, idempotent remote revocation, canonical context closure, delegated denial and competing revocations.

## Verification

Local Fastify request-validation test passed and API source typechecking and focused lint were executed. The real PostgreSQL integration test requires an approved disposable target with psql and has not run locally.

## Remaining work

No active migration, production API registration, generated SDK or settings stock data was added; those require the [WS-00 allocation](https://github.com/bryanhkelly/becomuna/issues/119) and exact-revision verification. The existing session list must not be described as a device fingerprint: the database only identifies explicitly registered devices. Sign-out-all and real Settings readback remain dependent work.

## References

- [WS-00 foundation](../../../api/workstreams/WS-00.md)
- [API development standards](../../../api/foundation/DEVELOPMENT-STANDARDS.md)
