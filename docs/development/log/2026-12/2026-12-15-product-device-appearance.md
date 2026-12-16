# Product integration: device appearance

WS-ECOSYSTEM-STABILIZATION, full-page integration slice. Base Becomuna main `082bce753cdbcc0c2eebf4b877c9138bd4ddcce2`; prior account foundation PR #181 passed both canonical jobs at candidate 5275e504 (run 49700431726) and merged. Main verification and current Brentwood release acceptance remain separate.

## Meaningful changes

Connect supported theme and density choices to the actual application root using the approved Brentwood package's documented data-theme/data-density attributes. Store only these appearance choices per authenticated account on the current browser; never use the represented person as the preference owner. Switch/reset scope when the account changes. Preserve system-theme behavior. Surface storage failure without claiming success. No custom CSS, production mock command, new dependency, new API or migration.

Add tests for account isolation, malformed and unsupported values, unavailable storage and actual shell appearance/persistence on reload using the existing browser regression.

## Verification

Implementation candidate only; full exact-head verify and browser-regression required before merge. Independent acceptance and production deployment remain separate.

## Remaining work

The reference settings page also includes cross-device account preferences, regional format/timezone, comfortable density, accessibility, notification policy, privacy, data and security. The present generated SDK has no general personal preferences resource, and the pinned Brentwood artifact supports only standard/compact page density. Do not represent local appearance as persisted server account settings or add fictional success for unsupported controls. Coordinate durable preferences, canonical schema/API and generated SDK with the identity/account domain and migration allocator; complete the shared Settings composition after the approved Brentwood package is promoted. Reconcile locale/timezone across all date consumers rather than changing only provider display. Preserve OS reduced-motion behavior; a separate user preference needs canonical support. No primary migration or deployment is authorized by this change.

## References

- [Account foundation PR #181](https://github.com/bryanhkelly/becomuna/pull/181)
- [Shared Settings composition PR #59](https://github.com/bryanhkelly/brentwood/pull/59)
