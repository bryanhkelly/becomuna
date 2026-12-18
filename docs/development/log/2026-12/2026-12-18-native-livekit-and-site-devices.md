# December 18, 2026 — Native LiveKit video and site device registration

WS-REALTIME ([#212](https://github.com/bryanhkelly/becomuna/issues/212)) and WS-CLASSROOM-CONNECT, owner-directed ("fully implement livekit and device reg"). Base: main `98785d7a` (through `0131-curriculum-purchase-readback`). Ids `0132` and `0133` were allocated on the `verify/allocate-0132-0133` branch before registration.

## Meaningful changes

### Native LiveKit video (migration `0132-native-livekit-media`)

The migration is additive and adds three forward-owned tables to the logical model. It is guarded on the `0131-curriculum-purchase-readback` ledger row.

- **Promoted from candidates.** The native media candidates move into the forward artifact, and the candidate, staging and model-delta files are removed:
  - room instances and participant connections;
  - `authorize_native_class_session_media_join`, with the shared meeting eligibility resolver now also used by the external meeting launch;
  - signed provider observations;
  - the `becomuna_realtime_worker` role, which can only execute observation recording.
- **New commands.**
  - Organization activation, revocation and readback of the single hosted native connection. `manage_organization` is required. Revoking closes every room and ends every connection.
  - Class Session provisioning and detach. The actor must be session staff, hold a current Class staff assignment or have `manage_delivery`. An online session keeps one current meeting: provisioning is refused while an external meeting is attached and reuses the session's open native room.
  - A meeting status read. It reports the meeting kind and whether the actor can join or manage, and conceals the kind from anyone who can do neither.
- **API.** All routes are registered whether or not hosting is configured, so OpenAPI stays stable. Unconfigured routes answer 503 or report the organization as not configured.
  - `GET /api/v1/class-sessions/{occurrenceId}/meeting`
  - `POST .../native-media` and `POST .../native-media/detach`
  - `GET`, `PUT /api/v1/organizations/{organizationId}/native-media` and `POST .../native-media/revoke`
  - The existing join route.
  - The LiveKit receipt webhook `POST /api/v1/provider-callbacks/livekit`. It is authenticated by the dedicated `livekitWebhookSignature` scheme and registered as a purpose-token access exception under BIZ-01.
- **Hosting binding.** The hosting binding is one LiveKit project bound to one organization and provider connection (`LIVEKIT_URL`, `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET`, `LIVEKIT_OWNER_ORGANIZATION_ID`, `LIVEKIT_PROVIDER_CONNECTION_ID`).
  - Receipts additionally need `BECOMUNA_LIVEKIT_RECEIPTS_ENABLED=1`, `LIVEKIT_RECEIPT_DATABASE_URL`, `LIVEKIT_RECEIPT_DATABASE_NAME` and a `becomuna_realtime_worker_runtime` login role.
  - Join tokens are never stored or logged.
- **Web.**
  - `ClassSessionMeeting` replaces the external launch button on the facilitator session page and the learner schedule. It reads the status, then shows the native room (`NativeMediaRoom`), the external launch, or Add/Remove online video for managers.
  - Organization settings gain an Online video panel for activation and revocation.

### Site device registration (migration `0133-site-device-administration`)

The migration is function and permission only, and is guarded on the `0132-native-livekit-media` ledger row.

- **Permission.** The new `manage_devices` permission is granted to organization administrators and site leaders. Site-scoped leaders manage only their own site.
- **Commands.**
  - Registration now requires a well-formed device key digest.
  - Device listing.
  - Suspend, reactivate and retire. Suspending or retiring ends open connections, and retirement is final.
  - Site device policy revisions. These use an expected revision, are idempotent by policy id, and validate idle timeout and categories.
- **Key proof at pairing.** Pairing a registered device now goes through `instruction_pair_registered_device`, which verifies the device key digest. The API sends the SHA-256 of the presented key; a copied device id alone no longer pairs. The old pairing grant remains until this API is released.
- **API.**
  - `GET /api/v1/sites/{siteId}/devices`
  - `POST .../devices/{deviceId}/state`
  - `GET` and `PUT /api/v1/sites/{siteId}/device-policy`
  - `pairInstructionDevice` requires `deviceKey`.
- **Web.**
  - Site settings gain Classroom devices for `manage_devices` holders. Registering "this device" stores its id and a random key only in that browser.
  - Classroom Connect's registered mode uses the stored registration instead of a typed device id.

## Verification

All checks ran against local disposable PostgreSQL 18.

- **Database checks.**
  - `compile_schema.py --check` and `npm run db:verify` passed (model `bce8c884c02d`).
  - `npm run migrations:check` passed (133 migrations).
  - `npm run db:scenarios` passed. Coverage:
    - `native_meeting_join.sql` covers activation, provisioning, join, observations, revocation, reactivation and detach.
    - `site_device_administration.sql` covers cross-site and wrong-organization refusal, policy revisions, the state lifecycle, wrong-key pairing and denied direct table reads.
  - `npm run db:migration-equivalence` passed.
- **HTTP integration tests.**
  - `instruction-delivery` passed 2/2. It now covers listing, state changes, policy revisions (a stale revision gives 409), wrong-key pairing (404) and a canonical policy revision replacing a direct-table fixture.
  - `reference-workflows` passed 18/18, including the new REF-07N native online video flow. That flow covers:
    - refusal before activation (422);
    - activation and idempotency;
    - provisioning replay;
    - the learner's status and join credential, using a synthetic binding;
    - that the token is absent from audit;
    - a signed participant-joined callback recorded by the restricted worker login (204), and a tampered body refused (401);
    - detach, and revocation closing every connection.
- **Unit tests and static checks.**
  - API unit tests passed 335/335; web tests passed 236/236.
  - API and web typecheck, eslint, `architecture:check` and `brentwood:check` passed.
  - OpenAPI and SDK were regenerated and are current.
  - `foundation:accept` and `smoke` passed. The first CI `verify` run failed at `foundation:accept` because the receipt webhook was not declared as an access exception; this revision fixes that.
- **Browser regression.** `npm run test:browser` passed locally on the production build, with migrations through 0133 and the synthetic ecosystem: 10 personas, 51 destinations and 167 persona-route checks. It does not yet exercise the new screens.

## Remaining work

- `0132` (with its prerequisite `0131`) was applied to primary on the owner's instruction; see [Primary application of 0131 and 0132](2026-12-18-primary-0131-0132.md). `0133` was applied by a separate owner-authorized session at 08:53 UTC. The old pairing grant is still in place, so the deployed API keeps working; key proof is enforced once the API release sends it and that grant is revoked.
- A real LiveKit project has not been exercised. The hosting secrets above go through approved secret configuration, never GitHub or chat.
- Neither feature is browser-exercised yet. The staff Class workspace list and the calendar still use the external launch button only.
- Once the API is released, revoke the direct `instruction_pair_device` grant from `becomuna_app`.

## References

- `packages/database/schema/forward/0132-native-livekit-media.sql`
- `packages/database/schema/forward/0133-site-device-administration.sql`
- `apps/api/src/modules/resources/native-media-routes.ts`, `native-media-service.ts`
- `apps/api/src/modules/instruction/routes.ts`
- `apps/web/src/components/class-session-meeting.tsx`, `organization-native-media-panel.tsx`, `site-device-administration.tsx`
- [LiveKit allocation ledger](../../../../packages/database/schema/closure/livekit-migration-allocation.md)
- [WS-CLASSROOM-CONNECT work record](../../work/CLASSROOM-CONNECT.md)
- [Classroom Connect product domain](../../../product/CLASSROOM-CONNECT.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
