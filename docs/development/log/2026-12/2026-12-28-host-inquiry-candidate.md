# Website 1.24 operational host handoff candidate

The owner authorized preparation and coordination of exact Website Templates and Brentwood candidates on December 28, without unreviewed production activation.

## Meaningful changes

- The host inquiry bridge binds a size-limited signed HTML submission token to the current public hostname, publication, form/version and idempotency key. It rejects cross-site, expired, malformed, duplicated-field, tampered and republished submissions before handing off to the existing SIS public inquiry command. It does not use a separate persistence path or authorize enrollment.
- The public media reader matches the current authorized asset ID and digest, uses the existing trusted signer, rejects redirects/non-raster responses, verifies exact sizes and bytes, and prepares no-store/nosniff headers. The schedule projection maps actual authorized public events (not enrollment dates) to dated reference items without overwriting authored identities.
- The exact Website Templates 1.24.0 release (upstream `13e43c175f7b908ef6447a1557a7688fa847f69f`, manifest `eccd22d10a08a552e9d093def8c8b889a039edd5af799ffe859349383ab7b094`) passed Becomuna's unmodified offline consumer rehearsal of 418 SHCU cases. Existing deployment and renderer pin remain unchanged.

## Verification

- Five focused tests passed, including two media/schedule tests. Three host inquiry tests pass for the handoff, same-key retry, expiry, publication replacement, cross-host replay, included addresses, tampering and duplicate form fields. Tests exercise the command boundary with synthetic data; no production HTTP, database or persisted replay acceptance is claimed.
- The Becomuna candidate check confirms Brentwood's exact 967336c declarations and page exports work against the current app. Build and local pack succeeded; the whole, domain and analytics bundle size gates remain red. No CI candidate provenance or visual approval is claimed.

## Remaining work

- The host route is deliberately not registered: the approved renderer has not changed. Bind the inquiry bridge, media reader and schedule projection to the canonical public publication resolver, SIS service and public event query at approved host route activation. Derive actual image dimensions and approved page/role/alt bindings from the authorized asset and authored placement before rendering. The host must enforce content-type/body/rate controls, no-store HTML, appropriate security headers, and publish-only form actions. Verify actual persisted receipts, media authorization, schedule, preview and public rendering before release.
- Independent renderer and Brentwood acceptance, exact CI, and migration trust before production adoption. No new database migration in this slice.

## References

- [Host inquiry bridge](../../../../apps/api/src/modules/launch/host-inquiry-bridge.ts)
- [Public media reader](../../../../apps/api/src/modules/launch/host-media-delivery.ts)
- [Schedule projection](../../../../apps/api/src/modules/launch/host-schedule-projection.ts)
- [Focused media and schedule tests](../../../../apps/api/tests/host-website-projection.test.ts)
- [Focused inquiry tests](../../../../apps/api/tests/host-inquiry-bridge.test.ts)
- [Renderer rehearsal](../../../../packages/website-renderer/rehearse-reference-bundle.mjs)
