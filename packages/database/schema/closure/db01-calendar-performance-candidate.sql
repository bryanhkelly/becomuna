-- DB-11 measured calendar range/pagination optimization; unallocated.
CREATE INDEX IF NOT EXISTS ix_calendar_events_calendar_start_id ON public.calendar_events (calendar_id, starts_at, id);
