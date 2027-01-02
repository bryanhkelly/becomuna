# Ask can move, cancel and answer appointments

What Ask can look up and do is now one list in code. With it, a person can ask to move or cancel an appointment they made, or to answer an invitation, and does it with their own button. The product owner approved the list and these three actions, and nothing further.

## Meaningful changes

- **One list.** `ask-skills.ts` holds the four lookups and the actions as typed entries: what people say, the command, the fields, what is asked or chosen when one is missing, whom it affects, and what may go to the AI provider. Entries hold no conditions or permissions.
- **What is sent is unchanged** for the existing lookups, apart from the instructions. The protection of children's details stays in code, and a kind that is new to the list is kept back until the code allows it.
- **Still two requests for each question.** The first also names the action; the second is told only about that one.
- **Move, cancel and reply.** Becomuna finds the appointment in the person's own calendar, lists them when several fit, and never picks one. Answering changes nothing. The card shows who is invited and whether they will be told, reads everything again when the button is pressed, and stops when something changed.
- **Buttons beside an answer.** Appointments an answer names can be moved, cancelled or answered from there without another AI request. More than three keep their buttons in a menu, and more than five are shown on request.
- **The calendar page** opens an appointment in its form, with a proposed time, from the browser's history state.
- `GET /api/v1/me/ask` also lists the actions, with their button words and the services that are not set up. No migration: earlier answers read as having no such actions.

## Verification

- `ask-skills.test.ts`: every entry against the API contract, a question or default for each field that may be missing, no provider names, and the length of the instructions.
- `ask-sent.test.ts`: everything sent for the four lookups, recorded from the code before this change and compared word for word.
- `ask-appointment.test.ts` and `ask-appointments.test.ts`, the second through the API as the restricted role: answering changes no event; a new time that is missing, past or the same; two that fit; someone else's appointment; an invitee; a double press; and a stale move, which the server refuses.
- `ask-children.test.ts`: with children's details off, an appointment that names a child is neither sent nor offered.
- `ask.test.tsx`: the cards, a lost connection, a change in the meantime, moving back, replies, and the buttons beside an answer.
- In Chromium against a local production build, the real API and a disposable database, with a stand-in for the AI provider: a move and back, a cancellation after choosing between two, a reply and a changed one, a change in the meantime, the calendar form, and the phone width. The invitee's notices of both moves were in the database.

## Phrases to try with a live provider

| Ask should offer  | Say                                                                                                         | Should not offer it                                            |
| ----------------- | ----------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| A new appointment | "Schedule a private meeting Monday at 9am for 1 hour"; "Put the dentist on my calendar for January 12 at 2" | "What is on my calendar on Monday?"; "When is my next class?"  |
| A move            | "Move my dentist appointment to Thursday at 3"; "Push the budget meeting back to 4pm"                       | "When is my dentist appointment?"; "Move me to another class"  |
| A cancellation    | "Cancel my dentist appointment"; "Call off Friday’s budget meeting"                                         | "Was my appointment cancelled?"; "Cancel my registration"      |
| A reply           | "Accept the invitation to the budget meeting"; "Say I can’t make it to the planning meeting on Friday"      | "Who is coming to my meeting?"; "Accept the seat in the class" |

Try also: "Cancel the dentist" with two of them, then "the one on January 14"; "Cancel every tutoring appointment"; and "Move the dentist to Thursday and tell Ana".

## Remaining work

- No live provider has chosen or proposed any of these.
- Release the API before the web: the new screens read fields an older API does not send.
- The cancellation command takes no expected version. The card reads the appointment immediately before it, which leaves a moment in which a change is not noticed.
- Appointments more than 92 days ahead are not found, and a very full calendar is read only in part, which the answer says.
- While children's details are off, Ask says it could not find an appointment that names a child. It is changed in Calendar.
- Switching a single action on or off is not part of this; it needs a database change.

## References

- [AI execution contracts](../../../engineering/AI-EXECUTION.md#ask)
- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Ask can offer an appointment](2027-01-02-ask-adds-appointments.md)
