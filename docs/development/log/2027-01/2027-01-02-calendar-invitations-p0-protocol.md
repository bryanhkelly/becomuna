# Calendar invitations: P0 protocol foundation

Product owner directed work on all P0 calendar invitation findings, on main.

## Meaningful changes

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

## Verification

Baseline: `1395e1030c451ed49a2030b2e923a4c42fae78ad`. Four focused protocol tests
passed with Node 24.22.1 against temporary source copies using native TypeScript
stripping (local mirror imports adjusted to .ts). Canonical repository CI is
required separately; the local workspace cannot clone GitHub or install the
repository dependencies. The API codec also passed an isolated strict
TypeScript check; the three local calendar download tests passed against a
mirror of the browser helper and SDK export. No primary database migration,
external email or native reply was performed.

The [first quick CI run](https://github.com/bryanhkelly/becomuna/actions/runs/53298724345)
passed lint, typecheck, and unit jobs, but feature tracing identified two
existing Instruction operations without screen callers. After reconciling
main, the [next quick CI run](https://github.com/bryanhkelly/becomuna/actions/runs/53299291629)
passed feature tracing and stopped at the development log heading check.
This follow-up fixes the headings and tightens scheduling mailbox validation.

## Remaining work

Allocate the canonical event revision and invitation delivery
migration with the coordinator; authorize and persist inbound replies;
connect verified outbound and inbound providers; unify member and guest
delivery intent and policy; prove persisted and live client outcomes. Do not
activate native RSVP before a reply-capable organizer mailbox is verified.

Concurrent main advanced to `4de8a6389d18a5396ff5f24ec27b0ad03b1542b2`; its learner and teacher class room
components now call the two missing Instruction operations. The changed paths
do not overlap this calendar slice. Integrate the refreshed main and require
a new same-revision CI result before fast-forwarding main.

## References

- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Calendar work specification](../../work/CALENDAR.md)
