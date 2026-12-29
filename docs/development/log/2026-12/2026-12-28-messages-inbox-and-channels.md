# Messages: one inbox, class channels and a safeguarding mailbox

The product owner approved the redesign and directed: "Make the changes in Brentwood and implement in the app". The original implementation was on `claude/blissful-mayer-vfiuah` in both repositories. It has since merged to both main branches and the API release carries it.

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

- Confirm the authenticated Messages experience on the deployed site. Both dependencies (0239 and 0240) are now applied after the verified API release; see [primary application evidence](2026-12-28-primary-0240-message-inbox.md).
- Brentwood Messages is merged; independent exact archive promotion and visual review remain outstanding.
- A guardian's version followed on [December 29](2026-12-29-guardian-messages-and-page-review.md). The wording around safety alerts needs a qualified safeguarding review.

## References

- [Messaging and collaboration](../../../product/MESSAGING-AND-COLLABORATION.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
- [Brentwood dependency evidence](../../../setup/brentwood-dependency.md)
