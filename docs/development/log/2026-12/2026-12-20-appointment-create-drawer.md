# New appointment in the calendar's create drawer

Product owner reported on 2026-12-20 that "Create event" left the calendar for a page that only said to choose an operation first. No API or database change.

## Meaningful changes

- **Drawer.** "Create event" and an empty time slot open the new appointment in the calendar's create drawer, through the `appointment` create form that Brentwood `3fe5120` added to `CalendarPage`. `/calendar/new` (with the optional `?start=`) is the calendar with that drawer open, so existing links keep working. The separate page is removed.
- **No workspace selected.** A person with several organizations chooses the organization, and the operation when there is more than one, in the drawer. The choice applies to that appointment only and does not switch the workspace.
- **Workspace headers.** The appointment, busy-time and invitee requests sent no workspace header, which the API refuses (`context_required`) for an actor with several organizations. They now name the workspace. The organization event, event series, closure, academic year and term create commands on the same page now send the selected workspace too.
- **After saving.** The drawer closes, and the calendar rereads and moves to the appointment's date.

## Verification

- Web typecheck, eslint, prettier, `brentwood:check`, `brentwood:pages`, `brentwood:audit`, `architecture:check`, `docs:check` and the web unit tests pass.
- Run in Chromium against a stubbed API with two organizations and none selected: open, missing organization, save with the chosen workspace headers, reread, fresh draft on reopening, discard prompt, `?start=` prefill and a 390px viewport.
- The browser regression opens the drawer as the learner persona; it does not save an appointment. Saving against the real API from this drawer has not been exercised.

## Remaining work

- Extend the browser regression to save an appointment, including for a person with several organizations.
- People without any organization workspace (for example a learner with no staff role) still cannot add an appointment: the command requires an operation in the actor's workspace. "Create event" no longer offers it to them.

## References

- [WS-CALENDAR](../../work/CALENDAR.md)
- Brentwood `3fe5120`: `src/components/workspace/calendar-create-forms.tsx` and the `NewAppointmentDrawer` story in `src/reference/calendar-page.stories.tsx`
