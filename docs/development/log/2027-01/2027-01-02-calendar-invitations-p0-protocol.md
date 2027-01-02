# Calendar invitations: P0 protocol foundation

Product owner directed work on all P0 calendar invitation findings, on main.

## Changes

- Reuse an occurrence UID for API calendar exports and feeds; add a scheduling
  codec for recipient-specific REQUEST, CANCEL, and bounded REPLY documents.
- Separate the event revision input from delivery attempts. Reject malformed
  and ambiguous replies, including multiple attendees and recurrence exceptions
  not supported by this slice.
- Keep private guest response tokens in the email only, not portable calendar
  files. Keep web RSVP and PUBLISH working while native delivery is unverified.
- Record the full P0 work and activation conditions in the existing
  [calendar work specification](../../work/CALENDAR.md).

## Evidence and remaining work

Baseline: `1395e1030c451ed49a2030b2e923a4c42fae78ad`. Four focused protocol tests
passed with Node 24.22.1 against temporary source copies using native TypeScript
stripping (local mirror imports adjusted to .ts). Canonical repository CI is
required separately; the local workspace cannot clone GitHub or install the
repository dependencies. No primary database migration, external email or
native reply was performed.

Pending: allocate the canonical event revision and invitation delivery
migration with the coordinator; authorize and persist inbound replies;
connect verified outbound and inbound providers; unify member and guest
delivery intent and policy; prove persisted and live client outcomes. Do not
activate native RSVP before a reply-capable organizer mailbox is verified.
