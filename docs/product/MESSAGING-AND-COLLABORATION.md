# Messaging and collaboration

This is the permanent business-domain entry point. Requirements below are not a declaration of complete production acceptance. Inspect the linked implementation, generated contract and evidence for the assigned revision.

## Purpose

Enable authorized internal collaboration and separate external communication delivery.

## Actors

Learners, guardians, instructors, group members, moderators and communications operators.

## Capabilities

Threads, replies, read state, contextual Class/lesson/Study Group correspondence, notifications, campaign intent and surveys.

## Business rules

One message engine. Study Groups own membership and lifecycle, not separate message storage. Explicit recipients and dynamic membership are distinct. Organization access alone does not authorize correspondence. Staff write to staff of the same organization and to the learners and guardians their role covers; guardians to their child and the child's staff; adult learners to their staff, guardians and adult classmates. A learner under 18, or with no birth date on file, never writes privately with another learner. When the relationship ends, both can read and neither can send. Anyone can report a message; staff cannot be blocked. Notifications name nobody. Notification intent is not provider delivery. Optional notification email and digests carry a one-click unsubscribe link to a public page as well as the unsubscribe headers.

### Messages page

One page, [`MessagesPage`](../../apps/web/src/pages/internal-messages-page.tsx), with the same conversations seen two ways.

- **Mailboxes** are Inbox, Unread, Follow up, Sent and Announcements. A message only its author has written stays in Sent until someone answers. Opening a conversation reads it; Follow up and Mark as unread are private to the reader.
- **Classes** are channels with Discussion and Announcements. A class discussion is a post, and its replies are a thread beside it. Readers do not make folders or tags; the class tag comes from the conversation.
- **Who can read it** is said above every reply and before a new message is sent, and the button names them.
- **What it is about.** A private conversation can be started from an assignment, an application, an invoice or a conference, and then says so. The usual rules about who may write to whom come first; the other person must also belong to the record. Its name and link show only to a reader who can open it at that moment, guardians included. The record is chosen once, when the conversation starts. An application lists its conversations and takes a new message or a reply on the spot. From submission, enrollment staff and the applicant may write to each other about it, before any enrollment; for an applicant under 18 it is the guardian who may handle enrollment. A draft or a withdrawn application opens nothing.
- **Files.** In a private conversation between two adults, a message can carry up to five files: PDF, PNG, JPEG or WebP, up to 25 MB each. Each is checked for malware before the message is sent. Only the two of them open it, and it closes when the message is hidden. An adult is a member of staff or someone whose recorded birth date says so; nobody adds a file where either may be under 18 or where the conversation is about a child, and files close if a corrected birth date shows a child. Whoever reviews a reported message reads its text, not its files. Migration `0315-documents-and-course-versions` brings this (not applied to primary); until then no conversation takes files.
- **Names** open the person or class over the page. Class staff are named to their class. A learner without a site display name stays a participant to classmates.
- **Safety** appears only to the safeguarding team, above Inbox, with a count. Rows name nobody until opened, and someone takes an alert up before replying. It is another way into the same alerts and cases, and never part of the inbox, its search or a class. Learners always have Get help; staff report a concern from the conversation's menu.
- **Your children** appears for a guardian whose current authority covers a child's learning. It opens what staff and that child write to each other, until the child is 18. The guardian reads and reports, never replies, and marks nothing read for the child. Their own messages with staff stay in Inbox. My Family opens the same conversations.

### Announcements

Whoever manages an organization announces to all of it, to one site, one program or one class; whoever manages one site announces to that site. A class's teachers announce to their class.

- **Who receives it** is everyone, the learners and their guardians, or the staff of the place. A class announcement always goes to its learners and their guardians. The number of people is shown before it is sent, and nobody hears twice.
- **At a site** the learners are those whose class uses a room there or, when no room is booked, whose program that site delivers. Staff are those with a role for that site, and whoever works in its classes. An urgent alert to a site reaches the same learners.
- **When.** Now, or at a set time within a year. The audience is decided when it goes out, so later joiners are told and those who left are not. It can be cancelled until then, and withdrawn afterwards; an email already sent stays sent.
- **Delivery report.** It counts who was told, who opened it, and what became of each email and push, only from the delivery records. "Sent" means that the mail service took it, not that it arrived. It lists the people with their email and push, but never says which person opened it.
- People read them in Messages, under Announcements. Announcements are updates: email goes only to people who turned it on.

### Message templates

Staff can start an announcement or a message from a template. Managers of the organization keep the shared ones, and everyone on staff can keep their own, which nobody else sees. A template is only text and never changes who may write to whom.

### Follow-up

Each person is reminded once, in the app and by their own email and push choices: two to seven days before a class starts, three days after a registrar's request for information went unanswered, and three days before an admission offer ends. The guardian who handles enrollment is told too.

## Lifecycle

Create authorized context/thread, send/reply, read, moderate or close; campaign consent/suppression and provider evidence follow their own lifecycle.

## Authorization

Current context membership, private participants and purpose-bound guardian authority; preserve confidential survey identity.

## Dependencies

Identity, instruction, programs, study groups and reporting.

## Implementation

- [communications module](../../apps/api/src/modules/communications)
- [study-groups module](../../apps/api/src/modules/study-groups)
- [crm module](../../apps/api/src/modules/crm)
- [surveys module](../../apps/api/src/modules/surveys)
- [WS-07 detailed consumer contract](../api/workstreams/ws-07/consumer-contract.md)
- [Generated OpenAPI](../../packages/contracts/openapi/openapi.json) and [SDK](../../packages/sdk).

## Acceptance

Start with [communications-journeys integration scenarios](../../apps/api/tests/integration/communications-journeys.test.ts), the [business scenario index](../scenarios/README.md) and relevant canonical database scenarios. Verify actual business outcomes, denied operations, persisted readback, replay/corrections and applicable browser workflows. Use the existing capability registry for evidence status.

## Limitations

Reconcile #84 and verify COM scenarios with independent fixtures; external provider acceptance is separate. Review [active development state](../development/STATE.json) before assigning work.
