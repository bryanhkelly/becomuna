# Private messages for everyone, and safety alerts

Date: 2026-12-27 UTC. Product owner directed, December 27: "Yes all three items approved. Proceed". Scope: the [approved proposal](../../intake/product-cohesion/PRIVATE-MESSAGES-PROPOSAL.md).

## Meaningful changes

- Migration `0211-private-messages`: a private conversation can belong to an organization instead of a class. It uses the existing threads, messages and notifications. The database decides who may write to whom, and checks again on every message.
- New message on Messages finds people by name. People and a person's record show Message only for people the viewer may write to.
- Anyone in a conversation can report a message. A manager sees the reported message and its reason, not the conversation, and removes it or keeps it. A person can block a learner or guardian, never staff. A block also covers the older conversations tied to a class.
- Migration `0212-safety-alerts`: a learner tells the safeguarding team something privately and they write back, outside the ordinary conversations. It extends the existing safety report, so alerts also appear in the team's queue and become cases there.
- A team member who is or was the learner's guardian, or whom the alert is about, is left out of the notification, the queue, the conversation and the case. This now holds for every safety report, and those left out no longer count toward the two people a report needs.
- Safety alerts are off until an organization manager records who reviewed them, in which role and when. Until then learners see the current report form.
- The team's notification has no name or details and is always sent. A reply notifies the learner inside the app only, as "New message", because an email or push message could reach a guardian.

## Verification

- `scenarios/private_messages.sql` and `scenarios/safety_alerts.sql` pass on a fresh load of the compiled schema, under the restricted role. They cover learners under 18 and without a birth date, ended relationships, a team member who is the learner's guardian, someone the alert is about, another organization, and direct table access.
- `private-messages.test.ts` passes over HTTP: writing, blocking, reporting, the manager's decision, turning alerts on, sending one, answering it, and refusal once someone leaves the team.
- `scripts/web-browser-regression.mjs` passes in full against a seeded disposable database, with both journeys at phone and desktop widths.
- Web and SDK unit tests, type checks, lint, architecture and Brentwood checks pass. The full API suite was left to GitHub's required checks.

## Limitations

- No group conversations, attachments or email copies of messages.
- Someone who is staff in one organization and a guardian in another sees each organization's conversations only while working in that organization, as elsewhere in Becomuna.
- An alert leaves out only the staff member the learner names. If the learner names nobody, the whole team except their guardians receives it.
- The wording has not had the qualified review each organization needs before turning alerts on.

## Remaining work

- Neither migration is applied to primary. Both follow their API release and need the product owner's authorization.
- Guardians reading their child's conversations with staff.

## References

- [Approved proposal](../../intake/product-cohesion/PRIVATE-MESSAGES-PROPOSAL.md)
- [Messaging and collaboration](../../../product/MESSAGING-AND-COLLABORATION.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
