# Bidirectional reconciliation — institutional administration and registration

## Meaningful changes

Owner reiterated that UI/API coverage must be bidirectional. Reviewed Becomuna main 6cbbe66783c27aec0a1021bcf3dd418e25f34085, Brentwood main 58a5b910a7a43adbc476d0d4cbbb80b36a0abe46 and the generated OpenAPI (503 operations, 39 Organization at the reviewed baseline). Follow the existing ecosystem brief section 6 and API reconciliation acceptance; no competing register.

Recent registration work exposed create but omitted list and transition in the class surface. This candidate connects the existing list and pause/resume/revoke commands through the scoped SDK, displays persisted links, state and timing, uses bounded cursor reads with a truthful partial state, restricts organization commands to organization-level authority, and refetches after create and transition. It does not imply registration is open, a seat is reserved or a website has been published.

## Verification

Source audit; added lifecycle projection unit assertions. Canonical CI and real browser mutation/reload acceptance required. No new migration, API contract or SDK changes for this correction. The list is bounded, not a full institution-wide search experience.

## Remaining work

- getSite: name/kind/timezone/status displayed; operationId used for navigation, revision for lifecycle concurrency, id/organizationId/entityRefId scoped identity metadata. Editing still depends on #196 and activation.
- listSites: items/name/timezone/status/id and nextCursor used by directory; kind and organization/entity identity available in other site context; site kind is now displayed. The general settings panel now reads name, legalName and status directly through getOrganization, with explicit unavailable contact/timezone/edit states and a bounded site directory. Contact/timezone write contracts remain needed. Brentwood's exported institutional settings composition currently includes contact email and timezone; production does not consume that composition or persist those institutional fields. This is a real experience/API and presentation parity gap.
- createSpace: id/siteId/name/kind/capacity inputs exist; receipt now presents name, type, status and capacity and verifies the returned site identity, but no registered listSpaces operation, persisted facilities directory, edit or lifecycle experience. Existing SQL list_spaces is not proof of an HTTP contract.
- claimFriendlySiteIdentity/resolveFriendlySiteIdentity: identity and slugs used to verify the exact claim; current slugs not independently discoverable after reload. #196 read candidate addresses this partially.
- createManagedGoLink: code, title, classId, null siteId, dates, idempotency key consumed; response id identifies the command receipt. listManagedGoLinks: classId/siteId/kind identify exact class target; id selects transition, title/code/state/timing/revocation presented; nextCursor bounded; search query still not exposed in a general link directory. transitionManagedGoLink: action is deliberate; id/state receipt and list refetch. resolveGoLinkDestination: kind/classId/siteId/websiteId/destination shape controls safe routing; id is opaque identity, not access. Site-kind resolution remains deliberately unavailable in UI pending a canonical site destination, not accepted parity.
- #194 publication binding is a disposable candidate, not a registered public capability; Website Templates #3 still requires upstream release and public renderer activation.
- #197 self invitations remain a candidate; manual reference fallback is not complete invitation discovery.
- Require independent field-by-field dispositions and production UI/API/UI browser evidence. Existing reference reconciliation reports reverse gaps but does not enforce all dispositions. Do not call any of these slices fully reconciled until missing contracts, approved Brentwood composition and persisted round-trip evidence are resolved.

## References

- [Ecosystem integration](../../intake/ecosystem-stabilization/EXECUTION-BRIEF.md)
- [API reconciliation acceptance](../../intake/api-reconciliation/ACCEPTANCE.md)
- [SHCU scenario](../../../scenarios/03-SOUTH-HAYWARD-UNIVERSITY.md)
