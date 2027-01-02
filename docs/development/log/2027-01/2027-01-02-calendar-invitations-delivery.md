# Calendar invitations: neutral email and native reply boundary

Product owner directed all calendar invitation recommendations except
institutional branding, which will coincide with website-template work.

## Meaningful changes

- Upgrade the existing guest delivery renderer to equivalent text and neutral,
  accessible HTML with a single response link and an unsubscribe link.
  Cancellation and removal no longer promise that an imported PUBLISH file
  will remove an event automatically. Signup confirmations do not request
  another native RSVP.
- Allow explicit, authorized scheduling snapshots to render REQUEST and CANCEL
  with an event revision independent of delivery attempts. Keep the current
  dispatch path in PUBLISH mode until native MIME and replies are verified.
- Add a provider-independent reply boundary: match authenticated provider
  account, independently verified sender, envelope recipient, organizer and
  attendee before the atomic repository command. This is not a live endpoint
  or a persisted reply implementation.
- Preserve the existing guest dispatch worker and one-click unsubscribe path.
  No design-system overrides, branded sender, institutional logo or branded
  email template is introduced.

## Verification

Baseline: `511b3db5e1920135eb217e238f6744e82779932f`. Eleven focused tests
passed using the locally available tsx runner against the archived baseline
and changed sources, including malformed or unauthenticated reply rejection,
native revision and method selection, HTML escaping, and passive fallback.
The existing full guest email suite could not load the workspace's external
Fastify dependency locally; canonical CI is required for the complete suite.
No external email, primary migration or live response occurred.

## Remaining work

Allocate and register the canonical migration; persist event revisions, delivery
snapshot version and native recipient bindings. Implement the atomic reply
command and replay ordering, unify participant and guest delivery intent, and
expose occurrence identity on the public website contract. Establish the
inbound provider mailbox and independently authenticated sender evidence and
verify actual delivered MIME and Outlook, Gmail and Apple Calendar outcomes.
Branding is intentionally deferred. Do not activate native scheduling until
its transport and durable persistence are ready.

## References

- [Calendar work specification](../../work/CALENDAR.md)
- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
