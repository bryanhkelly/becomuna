# Messages: one inbox, class channels and a safeguarding mailbox

The product owner approved the redesign and directed: "Make the changes in Brentwood and implement in the app". Work is on `claude/blissful-mayer-vfiuah` in both repositories and is not on main.

## Meaningful changes

- `/messages` renders the new Brentwood `MessagesPage` with real conversations, classes, announcements and safety alerts. Every place on the page is an address, and links from classes, People and notifications still open.
- The API lists each conversation with the other person, the last message and the reader's own marks. It adds classes, announcements across classes, reading a whole conversation, Follow up and Mark as unread.
- Class staff without a site display name are named to their class, where they had shown as Participant. Learners without one still show as Participant.
- The safeguarding team's alerts appear as a mailbox over the existing alert and case commands. Taking one up is the existing triage.
- The Brentwood pin moves to `4f9339a1`, a local pack of the matching branch. It carries the four Brentwood main commits after `d33499f3` as well.

## Verification

Databases for these runs came from a scratch copy that registers the message inbox migration as `0239`, because the canonical manifest cannot hold it yet.

- Complete local browser regression, before merging main at `33210de0`: 10 personas, 41 destinations, 193 checks. It now covers sending, Follow up, person details, blocking, reporting, and an alert that stays closed until opened and is taken up before a reply.
- API integration suite: 107 tests, 106 passed. The program requirement rehearsal needs the compiled database CI creates earlier, and passed on a server that has it. The suite ran before the staff-name change; `private-messages.test.ts`, which covers that change, passed after it.
- API unit tests 429, web unit tests 578, and the child conversations database scenario pass. Lint, format, types, contracts, SDK, architecture, documentation, migration and Brentwood checks pass.

## Remaining work

- `0240-message-inbox` is registered after `0239-graduation-and-official-records`. The product owner put it ahead of safety staff messages, now `0241`. It is release first, because `0239` is and both travel in the same API release. The product owner directed the merge on December 28 while the API could not deploy: `/messages` fails on the live site until that release is out and both migrations are applied.
- The Brentwood branch needs its own CI, visual review and merge before its archive is a verified candidate.
- A guardian's version of the page is not designed. The wording around safety alerts needs a qualified safeguarding review.

## References

- [Messaging and collaboration](../../../product/MESSAGING-AND-COLLABORATION.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Brentwood dependency evidence](../../../setup/brentwood-dependency.md)
