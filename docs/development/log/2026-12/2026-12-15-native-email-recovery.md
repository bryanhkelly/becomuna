# Native email recovery for APP-00

## Meaningful changes

WS-ECOSYSTEM-STABILIZATION, owner-directed sign-in recovery. Baselines were Becomuna `fadffc099cc5e8d87811d6ee8a7c9ddaecb4fd45`, Brentwood `58a5b910a7a43adbc476d0d4cbbb80b36a0abe46`, Website Templates `0936c8099f23cd44eef2a5049927ee310dbff0a4` and SHCU `00f91302d62c77b309428242d49b9ebfae97afad`. Candidate 0091 extends native access using existing challenges. The API owns delivery, exchange, rotation and session revocation. The existing web entry uses the approved Brentwood controls and generated SDK. Partner previews and release pins remain unchanged.

## Verification

Disposable PostgreSQL 18.7, compiled catalog and restricted runtime tested with synthetic data. Verified invalidated, expired, wrong-purpose and replayed proofs, concurrent redemption, rate limiting, unverified contact, old session revocation, stale password race and new password login. Local Chromium exercised mobile reset and desktop OTP against the production web build and real API with captured mail transport. Both restored the signed-in workspace on reload. Added regression cases to the WS-01 journey.

## Remaining work

Coordinate the migration number and rehearse upgrades. Require independent review, both canonical jobs, deployment approval and live email verification. No production mutations. The published Brentwood pin still lacks the full account composition. Reconcile it after approved upstream promotion. SHCU handoff remains pending site activation.

## References

- [APP-00](../../../application/APP-00-AUTHENTICATION-CONTRACT.md)
- [Work specification](../../work/ECOSYSTEM-STABILIZATION.md)
