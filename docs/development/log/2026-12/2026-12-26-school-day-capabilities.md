# Curriculum content kinds and organization event registration

Date: 2026-12-26. Product owner directed: "Do 3", the school-day holes from the capability review: courses could load only readings and videos, and people could not register for a published organization event.

## Meaningful changes

- **0185-curriculum-plan-content-kinds.** Content loading, plan readback and release readiness accept guides, presentations, assessments, images, audio, transcripts, captions, activities and other files when the planned activity can hold that kind and the stored type matches. Reading and video loading is unchanged. A guide placed in a reading activity is loadable.
- **0186-organization-event-registration.** A signed-in person registers for, and cancels, a published public or members event. The registration is stored as a calendar registrant and as an interest-event registration. Members of the operation see a published members event before they register. Registrants see the event on their calendar. Organizers list registrants. Invited events still use invitations. Release-first, because the calendar read changes.
- **API and screens.** Registration read, register, cancel and organizer list. The public event page offers registration. My Calendar offers registration for a members event and cancellation after registering. The organization event page lists registrants. The curriculum loader accepts the new file types.
- Coordination records name 0185 and 0186 as registered and not applied to primary. Next manifest id is 0187.

## Verification

- Disposable PostgreSQL `becomuna_test_schoolday`: compiled schema load, `scenarios/curriculum_plan_content_kinds.sql` and `scenarios/organization_event_registration.sql`.
- `db:verify`, `migrations:check`, `docs:check`, `docs:test`, OpenAPI and SDK checks, web and API typecheck, lint of the changed TypeScript, and the web unit suite (392 tests, including curriculum plan import).
- Canonical `verify` and `browser-regression` have not run on this revision. A signed-in browser registration was not exercised here.

## Remaining work

- 0184, 0185 and 0186 are not on main and not on primary. 0184 and 0186 are release-first.
- The coordinator still commits each Allocated entry to main before the migration is registered there.
- Admissions pathway screens, attendance mutation evidence and reporting acceptance were named with these holes. Conditional offer and program progress screens already exist. Teacher session attendance already records and corrects in the browser regression. Facilitated-run and advance-notice attendance evidence, and reporting acceptance, remain open.
- A signed-in production registration has not been exercised.

## References

- [Curriculum Studio](../../../product/CURRICULUM-STUDIO.md)
- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Primary migration sequence](../../../api/phases/PRIMARY-MIGRATION-SEQUENCE.md)
