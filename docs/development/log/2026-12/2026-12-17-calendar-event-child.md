# One calendar event keeps one child

## Meaningful changes

Implementation `3b6383d504cea6fece8971bc097f9429baa6ff45`. `0095-calendar-event-child` gives `class_sessions.event_id` and `interest_events.event_id` the same unique key `study_group_sessions.event_id` already has. The account calendar looked those children up with a scalar subquery, so a second child aborted the whole read. The migration refuses to add the key when a duplicate is already stored. `my_calendar_range` also takes one child id in `id` order, so that lookup cannot raise a cardinality error. The command paths already create one child per event. No API change.

## Verification

`python3 packages/database/schema/compile_schema.py --check` matches the compiled schema to the logical model. `npm run status:repo` accepts `0095-calendar-event-child` as the next manifest row. On disposable Postgres 16, the compiled schema passed the scenario suite, including the second-child rejection in `sessions.sql`. The numbered chain applied `0095-calendar-event-child`. The classroom-media tail of the runner needs the CI database password and was not finished on this machine.

## Remaining work

Primary application of `0095-calendar-event-child` needs separate owner authorization. Room exclusion remains on the reserve command. Conferences and supervision stay on the workspace calendar read.

## References

- [Scheduling and calendar](../../../product/SCHEDULING-AND-CALENDAR.md)
- [Calendar event child migration](../../../../packages/database/schema/forward/0095-calendar-event-child.sql)
- [Development coordination](../../README.md)
