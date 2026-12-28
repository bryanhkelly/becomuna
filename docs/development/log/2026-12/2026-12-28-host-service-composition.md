# Candidate host service composition and candidate package readback

## Meaningful changes

- Compose host page delivery, inquiry issuance/receipt and public media authorization with the actual Launch and SIS service factories, without selecting a renderer from tenant input or registering an HTTP route. Use the existing canonical SQL functions for current publication, event/offer projection, forms and submission receipt.
- Resolve the currently authorized immutable media inventory directly on an image request rather than running offering and event queries for every asset. Resolve publication only for inquiry token checks. The source snapshot and operational page projection still use one read-only serializable transaction.
- Rehearse the new Brentwood exact GitHub revision `685dcf1dc4a7c9af9f2cb102610af624edd1b791` without changing the existing pin. The local archive has 604 entries, 1,342,647 bytes and SHA-256 `5bce96449b0d14c35fba64b97e5bf9f3416fd29a7dd4f9df674603dcee481e21`. Its extracted declarations and page export contract satisfy the actual Becomuna consumer. This is local rehearsal, not CI artifact provenance.

## Verification

- Ten focused host tests passed, including exact 1.24.0 offline render and the actual service composition at its SQL boundary. Verify same submission command identity on retry, rejection after republication, authorized media binding, rejection of an unauthorized asset without signing, and isolated public media authorization read. Synthetic SQL responses are used solely in the focused boundary test; production persistence and HTTP operation are not claimed.
- Brentwood exact candidate build and consumer declaration/page export check passed. Its whole, domain and analytics size gates remain red: 194.1/150, 94.1/68, and 72.8/63 kB initial gzip respectively. No thresholds or approved production pins changed.
- Preserved the concurrent Becomuna main revision `4fe0e9ffaf91d975452cf94fff18d8cff98d414b`.

## Remaining work

- Independent acceptance of the exact upstream renderer and exact installed-contract binder, host-owned geometry and semantic placement, scoped preview transport, trusted origin/rate/body/content-type controls, browser and persisted receipt/media acceptance and exact CI release are still required before host route registration. No new migrations or production activation.
- Remaining Brentwood size and visual/provenance gates need to pass before package promotion.

## References

- [Candidate composition root](../../../../apps/api/src/website-host-candidate.ts)
- [Canonical boundary test](../../../../apps/api/tests/website-host-candidate.test.ts)
- [Host delivery](../../../../apps/api/src/modules/launch/host-page-delivery.ts)
- [Prior host delivery rehearsal](2026-12-28-host-page-delivery-rehearsal.md)
- [Brentwood candidate consumer check](../../../../scripts/check-brentwood-candidate.mjs)
