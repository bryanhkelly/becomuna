# Calendar invitations: inbound metadata and reply ordering

Continue the calendar invitation work without institutional branding or live
inbound mailbox activation.

## Meaningful changes

- Reuse the existing Resend exact-byte authentication for email-received
  notifications and delivery receipts. An inbound event can identify only a
  single bounded calendar part at the configured mailbox, not a verified
  attendee; neither From nor To headers grant response authority.
- Parse a required, valid UTC DTSTAMP on calendar replies. Carry both client
  reply time and provider receipt time to the canonical repository boundary,
  and ignore replies implausibly later than authenticated receipt. The eventual
  database command must compare the reply with dispatch and the newest web
  or native response in the same transaction.
- Preserve the previous email and passive calendar fallback. Keep all brand
  presentation and branded sender changes with upcoming website-template work.

## Verification

The [previous delivery slice](https://github.com/bryanhkelly/becomuna/commit/d98f3e6659a1ea632aa02d430866350663388e49)
passed [quick CI](https://github.com/bryanhkelly/becomuna/actions/runs/53302709051)
and was advanced to main. Eighteen focused calendar and Resend tests passed
locally, including authenticated candidate metadata, spoofing and ambiguity
rejection, strict reply timestamps, canonical revision and neutral email.
The archived logical-model/schema check passes in UTF-8 mode. A disposable
local database was created; the compiled 0322 schema load stopped at PostgreSQL
lock capacity, so no database acceptance, primary migration or live email was
performed.

## Remaining work

Implement the durable event revision, unified participant/guest delivery intent
and atomic replay-protected RSVP command. Finish the inbound adapter only with
trustworthy mailbox and sender authentication plus bounded attachment retrieval.
Verify native MIME and calendar clients before enabling native dispatch.
Public website occurrence identity remains an unbranded contract change.

## References

- [Calendar work specification](../../work/CALENDAR.md)
- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Resend inbound webhook and attachment metadata](https://resend.com/blog/inbound-emails)
