# Product activity persistence candidate

Owner assignment: WS-SESSION-ACTIVITY-MANAGEMENT, cross-repository Becomuna / Brentwood / Website Templates. Baseline main 7ae87531fe621276e7e08f73f3639cc18a65fc75; independent of SDK metadata PR #201.

## Meaningful changes

The two SQL files are unallocated executable candidates, not part of the compiled model, active migrations, production schema, registered scenarios or API. WS-00 owns migration allocation, logical model reconciliation, generated schema and registry integration. Do not apply to primary. The candidate records authenticated page/action observations, derives actor and represented subject from the verified session, rejects changed replay, denies raw application table access and provides limited current-session self readback. It deliberately cannot extend authentication or managed-device idle time. No free-form payload, raw URL, form values, or client-supplied identity is stored.

## Remaining work

Before activation: validate semantic identifiers against a governed registry; add authorized workspace attribution (never infer tenant from represented subject), privacy/retention and erasure policies, bounded batch ingestion and rate limits, safe handling of scope changes, actor-wide paginated readback, and negative/concurrent tests for context rotation and revoked writes. Anonymous visitor attribution and institutional reporting require independent explicit consent and scope contracts. No educational or audit decisions may use this observational stream as authoritative evidence.

## Verification

Candidate test procedure: on an approved disposable PostgreSQL 18 target, load canonical schema and core scenario fixtures, then execute product-activity-candidate.sql and product-activity-acceptance-candidate.sql using psql with ON_ERROR_STOP=1. Restricted application role checks cover exact retries, differing payloads, invalid credentials, wrong grant, cross-actor reads, revoked sessions and readback. This procedure has not yet been executed. No migration number is claimed. Current baseline includes migration 0092; refresh manifest and coordinate WS-00 before allocation.

## References

- [WS-00 foundation](../../../api/workstreams/WS-00.md)
- [PR #203](https://github.com/bryanhkelly/becomuna/pull/203)
