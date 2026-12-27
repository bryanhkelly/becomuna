# Proposal: private messages for everyone, and safety alerts

Status: **approved by the product owner on 2026-12-27** ("Yes all three items approved. Proceed"). Built ([log](../../log/2026-12/2026-12-27-private-messages-and-safety-alerts.md)). On the primary database since 2026-12-27 ([log](../../log/2026-12/2026-12-27-primary-0211-0212.md)).

Input for [WS-PRODUCT-COHESION](../../work/PRODUCT-COHESION.md), cycle 2 after the [placement map](PLACEMENT-MAP.md), whose decisions it follows. It was made by reading the messaging and safeguarding database functions on 2026-12-27.

## What exists

- **Private messages** belong to one active class. They work between its learners, its teachers and registrar, and the learners' guardians. When the class ends, the conversation can no longer be opened.
- **Safety reports** already refuse to open unless at least two people hold the safeguarding role and one of them is neither the reporter nor the person concerned. The team is not told when one arrives, nobody can reply, and every member of the team can open the queue.

## Migration A: private messages

A conversation can also belong to the organization instead of a class. It uses the existing threads, messages, read receipts and notifications; no second message system. Class conversations keep working as they do.

| Person           | May start a conversation with                                                                              |
| ---------------- | ---------------------------------------------------------------------------------------------------------- |
| Staff            | Staff in the same organization, and the learners and guardians their role covers                           |
| Guardian         | Their child, and staff who work with their child                                                           |
| Adult learner    | Staff who work with them, their own guardians, and adult learners in the same active class or study group  |
| Learner under 18 | Staff who work with them, and their guardians. Never another learner, including an adult in the same class |

Rules:

- **Covers** means the person's role reaches the learner: a teacher's class, a facilitator's assigned sessions, a site leader's site, a registrar's or manager's operation or organization.
- **An unknown birth date counts as under 18.** The person is not told why; the other learner is simply not offered.
- **Each message is checked again.** If the relationship ends, both can still read what was said, but neither can send. Today the conversation disappears.
- **Anyone can report a message,** and can stop another learner or guardian from messaging them. Nobody can block staff.
- **Notifications** say only that there is a new message, never who or what.

The New message button on Messages lists the people someone may write to, by name. People shows Message only for them.

## Migration B: safety alerts

It extends the safety report; the wording and rules are the [placement map](PLACEMENT-MAP.md#safety-alert)'s.

| Part            | Change                                                                                                     |
| --------------- | ---------------------------------------------------------------------------------------------------------- |
| Telling them    | Every member of the safeguarding team is notified at once, without names or details                        |
| Who is left out | A team member who is that child's guardian, or whom the alert is about, is not notified and cannot open it |
| Replies         | A private conversation on the report, between the child and the team, kept out of the ordinary list        |
| Guardians       | No access, and nothing in their notifications, activity or email                                           |
| Coverage        | The existing rule of two members, one of them independent, also counts those left out                      |

**It ships switched off.** Each organization turns it on only after someone qualified has reviewed mandatory reporting and guardians' rights to records for it. Until then children see the current report form. The build does not wait for that review.

## Guardians reading their child's conversations

This stays in cycle 3, so a child has the private way to reach staff first. Conversations started before cycle 3 stay closed to guardians, because they began without the notice.

Built as cycle 3 ([log](../../log/2026-12/2026-12-27-guardians-read-child-messages.md)), not yet on main or the primary database:

| Part          | Rule                                                                                                                               |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| Which ones    | New private messages between staff and a learner under 18, started from Messages or from a class. Staff cannot leave a child's out |
| Who can read  | A guardian with current authority over the child's instruction, learning, enrollment or custody                                    |
| How long      | Until the authority ends or the child is 18. Leaving the school does not close them, because the child can still read them too     |
| What they do  | Read and report a message. They cannot reply, are not notified, and nothing is marked as read                                      |
| What both see | "Guardians can read this conversation", when choosing the person and in the conversation                                           |
| Where         | Messages with staff, on the child's page in My Family                                                                              |
| Not included  | The child's messages with a guardian, including a guardian who also works there; safety alerts, of which there is no sign          |

An unknown birth date counts as under 18, as it does for who may write to whom.

## Order

| Migration           | Changes                                              | Order                                |
| ------------------- | ---------------------------------------------------- | ------------------------------------ |
| A. Private messages | Adds a conversation kind; changes the inbox's rules  | API release first, then the database |
| B. Safety alerts    | Adds replies and notices; narrows who opens a report | API release first, then the database |

These are 0211 and 0212.

## How it is accepted

- Two teachers, a site leader and a guardian, and two adult classmates exchange messages found by name.
- A learner under 18, or one without a birth date, cannot message another learner, and another learner cannot message them. This is tested directly on the API, not only on screen.
- Another organization, an ended role and a revoked guardian are refused, tested with restricted database roles.
- A team member who is the child's guardian cannot find, open or be notified of the child's alert.

## Limits

- No group conversations, attachments, or email copies of messages.
- An organization with one safeguarding member cannot turn safety alerts on.
