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
- Use the canonical calendar occurrence ID in institutional organizer
  downloads rather than the interest-event record ID. The public website
  projection still requires the occurrence ID in its contract.
- Record the full P0 work and activation conditions in the existing
  [calendar work specification](../../work/CALENDAR.md).

## Evidence and remaining work

Baseline: `1395e1030c451ed49a2030b2e923a4c42fae78ad`. Four focused protocol tests
passed with Node 24.22.1 against temporary source copies using native TypeScript
stripping (local mirror imports adjusted to .ts). Canonical repository CI is
required separately; the local workspace cannot clone GitHub or install the
repository dependencies. The API codec also passed an isolated strict TypeScript check.
The three calendar download tests passed in a temporary local mirror of the SDK
export and browser helper. No primary database migration, external email or
native reply was performed.

First protocol commit `682ddb59c5722f98a158eb1ff833dde848bb484b`:
[quick CI run 53298724345](https://github.com/bryanhkelly/becomuna/actions/runs/53298724345)
passed lint, typecheck and unit jobs. The rules job stopped at feature tracing:
`showInstructionActivityResults` and `raiseInstructionHand` have no screen
caller. These unchanged Instruction operations predate this slice; do not lower
the gate to integrate. The occurrence-identity follow-up needs its own exact CI.

Pending: allocate the canonical event revision and invitation delivery
migration with the coordinator; authorize and persist inbound replies;
connect verified outbound and inbound providers; unify member and guest
delivery intent and policy; prove persisted and live client outcomes. Do not
activate native RSVP before a reply-capable organizer mailbox is verified.
