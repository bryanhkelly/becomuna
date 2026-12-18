-- 0145-retire-calendar-activity-identifiers
--
-- One calendar replaced My Calendar, My Events, organization Events and the
-- School calendar; their pages and the old My Calendar controls are gone. Their
-- identifiers leave the activity registry, so no new observation can name them.
-- Stored observations keep their page and action ids: nothing references the
-- registry by key, the registration trigger checks only inserts and updates,
-- and stored observations are only ever deleted (retention, clearing and
-- erasure), never updated.

DELETE FROM public.product_activity_identifiers
WHERE (kind, page_id, identifier) IN (VALUES
  ('page', 'me.events', 'me.events'),
  ('page', 'me.calendar', 'me.calendar'),
  ('action', 'me.calendar', 'me.calendar.previous'),
  ('action', 'me.calendar', 'me.calendar.next'),
  ('action', 'me.calendar', 'me.calendar.today'),
  ('action', 'me.calendar', 'me.calendar.refresh'),
  ('action', 'me.calendar', 'me.calendar.download'),
  ('action', 'me.calendar', 'me.calendar.new-appointment'),
  ('page', 'events', 'events'),
  ('page', 'school-calendar', 'school-calendar'));
