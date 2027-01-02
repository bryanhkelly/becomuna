# Ask can offer an appointment

A person can write "schedule a private meeting Monday Jan 11 at 9am for 1 hour" to Ask. Ask shows what it understood, and the appointment is added only when they press "Add appointment". This is the first thing Ask can help do, and the product owner approved exactly this.

## Meaningful changes

- **The model only proposes.** The answer may carry one strictly checked proposal. Becomuna works out the time, asks for what is missing or does not fit, and writes the words about it. Answering creates nothing.
- **The person adds it.** The button uses the calendar's existing command with the person's own session, so its access checks, validation and audit apply. The id comes from the question: pressing twice or trying again makes one appointment.
- **The calendar says whether it was added.** A reopened conversation reads the appointment by its id, and shows it as on the calendar, as cancelled, or as not known.
- **Change details** opens the new appointment form with the title, start and length. They travel in the browser's history state, so the title is not in the address.
- **What it cannot do is said.** Inviting people, repeating, linking, changing and cancelling are named, with Calendar as the place to do them.
- No migration: the stored answer is a JSON object that accepts the added field. Earlier answers read as having no action.

## Verification

- `ask-action.test.ts`: a good request, a missing day or time, a guessed one, a weekday that does not fit, a past time, an invitee, skipped and repeated clock times and malformed proposals.
- `ask.test.ts` through the API as the restricted role: answering creates no calendar event, two simultaneous additions make one, and a stranger cannot read it.
- `ask.test.tsx`: adding, a lost connection, an added, cancelled or unknown appointment, a past time and the prefilled form.
- In Chromium against a local production build, the real API and a disposable database, with a stand-in for the AI provider: a double press sent one request and made one event, which the calendar beside it showed at once; a reopened conversation no longer offered it; and the form saved a changed title under the same id.

## Remaining work

- No live provider has answered with a proposal.
- A day or hour is recognized from English words and figures, so a request in another language may be asked again.
- A repeating series saved through Change details is not recognized by the card, which still offers the single appointment.

## References

- [AI execution contracts](../../../engineering/AI-EXECUTION.md#ask)
- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Ask: the API](../2026-12/2026-12-31-ask-api.md)
