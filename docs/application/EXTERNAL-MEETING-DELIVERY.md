# External meeting delivery: current implementation and release gates

## Current activation boundary

Becomuna supports **link-only** external meeting delivery through the canonical Class, Class Session, calendar event, resource/version, virtual meeting, and organization grant contracts. It does not host real-time audio/video or use Zoom/Teams OAuth, webhooks, Meeting SDK or recording APIs.

The Class administration `Schedule a Class occurrence` form optionally accepts a Zoom, Teams or Google Meet meeting link for organization managers. It schedules the canonical Session, registers a protected resource, creates its meeting identity, and attaches the meeting to the calendar event using the generated API client. The session remains the only participation boundary. A failed downstream link association can leave the already-accepted Session intact; a retry with unchanged form values reuses its request identifiers.

The learner, staff and facilitator join controls check delivery mode, schedule window and cancelled/completed state before calling `launchClassSessionMeeting`. This is presentation gating only. The restricted database command makes the authoritative join decision, and returns a protected link only for a currently authorized actor. The browser only opens allowlisted Zoom, Teams or Google Meet hosts.

### Runtime requirements

- `RESOURCE_ACCESS_KEY_ID`, `RESOURCE_ACCESS_ENCRYPTION_KEY`, and `RESOURCE_ACCESS_FINGERPRINT_KEY` must be configured securely on the API runtime for meeting URLs containing protected query parameters. Never store or log meeting passwords in public descriptors or Class metadata.
- Link-only access does not require a Zoom/Teams provider account connection, but the meeting itself must already exist in that provider.
- Organization-wide `manage_organization` authority is currently required to register and attach a meeting. Do not grant this permission merely to unblock a teacher's meeting setup.
- Existing Class Session launch requires the calendar event to be in its scheduled interval, current enrolled learner or verified staff authority, current resource grants, and active organizational scope.

## Known gaps: do not advertise as enabled

1. **Existing Session meeting setup:** The current form attaches during new Session scheduling only. Provide the same guarded association workflow for an already-scheduled Session.
2. **Shared meeting reuse and revision:** Current creation is not find-or-create by provider meeting identity. Reusing a URL across Sessions may conflict with existing resource uniqueness. Provide a restricted lookup/reuse command and immutable version replacement, detachment, cancellation and replay. Never copy the protected URL to a Class table.
3. **Teacher-level management:** Introduce an exact Class/Session-scoped meeting-management grant and a restricted database command that checks the approved teacher/facilitator assignment. Do not use `manage_organization` as a shortcut.
4. **Availability projection:** Add a secret-free authorized `not_configured/upcoming/joinable/ended/unavailable` read tied to the real Session association. Current UI can display schedule eligibility but cannot determine ahead of time whether a meeting resource exists.
5. **Provider metadata and lifecycle:** Zoom/Teams connected-account authorization, organizer selection, meeting creation/revision, verified metadata, webhook signature verification, participant observations and recording consent/retention are not implemented.
6. **Embedded live audio/video:** Native camera, microphone, screen share and moderation need a separately selected, configured conferencing transport/SDK; a link-only adapter never implies these capabilities.
7. **Native facilitated room:** Preserve canonical room pairing, projector, device evidence and the exact Class Enrollment boundary. An external Zoom/Teams meeting should coexist with those records, not replace or infer attendance or completion.

## Next acceptance scenarios

- Organization manager schedules a Class occurrence with a newly created meeting link and independently reads back both the Session and meeting association.
- Password-protected link returns no secrets in ordinary lists, metadata, audit payloads or calendar exports.
- Authorized learner can join only in the canonical allowed time window; unrelated learner, revoked learner and cross-organization actor cannot obtain the link.
- Same Session retries after a simulated partial registration failure without duplicating a Session or meeting association.
- Same provider meeting is intentionally shared across local Sites through explicit grants; revocation blocks new Becomuna launch but does not claim to invalidate an external URL already issued.
- Teacher with a scoped Class assignment can manage the meeting without organization-wide rights only after the dedicated restricted command is added.
- Real Zoom and Teams links, provider-side access control, mobile/browser navigation and cancellation are exercised against an approved test organization.
- Run exact-main lint, formatting, typecheck, contract generation, generated SDK, database scenario and authenticated browser acceptance; do not claim production readiness from unit tests alone.

See `docs/api/phases/04-RESOURCE-MEETING-ALIGNMENT.md` for the controlling architecture and `apps/api/src/modules/resources/routes.ts` for the canonical resource commands.
