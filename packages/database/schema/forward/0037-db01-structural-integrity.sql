-- DB-01 structural integrity. Apply through the canonical migration runner.
LOCK TABLE public.calendar_events, public.work_task_dependencies, public.class_enrollments, public.study_groups, public.study_group_members, public.study_group_sessions, public.study_group_attendance IN SHARE ROW EXCLUSIVE MODE;
DO $preflight$
BEGIN
 IF EXISTS (SELECT 1 FROM public.calendar_events WHERE ends_at<=starts_at)
 OR EXISTS (SELECT 1 FROM public.work_task_dependencies WHERE task_id=prerequisite_id)
 OR EXISTS (SELECT 1 FROM public.study_group_members m JOIN public.study_groups g ON g.id=m.group_id JOIN public.class_enrollments e ON e.id=m.class_enrollment_id WHERE g.class_id<>e.class_id)
 OR EXISTS (SELECT 1 FROM public.study_group_attendance a JOIN public.study_group_members m ON m.id=a.member_id JOIN public.study_group_sessions s ON s.id=a.session_id WHERE m.group_id<>s.group_id)
 THEN RAISE EXCEPTION 'DB-01 existing integrity violations require explicit correction' USING ERRCODE='23514'; END IF;
END $preflight$;
ALTER TABLE public.study_group_members ADD COLUMN IF NOT EXISTS class_id uuid;
ALTER TABLE public.study_group_attendance ADD COLUMN IF NOT EXISTS group_id uuid;
UPDATE public.study_group_members m SET class_id=g.class_id FROM public.study_groups g WHERE m.group_id=g.id AND m.class_id IS NULL;
UPDATE public.study_group_attendance a SET group_id=s.group_id FROM public.study_group_sessions s WHERE a.session_id=s.id AND a.group_id IS NULL;
ALTER TABLE public.study_group_members ALTER COLUMN class_id SET NOT NULL;
ALTER TABLE public.study_group_attendance ALTER COLUMN group_id SET NOT NULL;
DO $constraints$
BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.calendar_events'::regclass AND conname='calendar_events_positive_interval') THEN
  ALTER TABLE public.calendar_events ADD CONSTRAINT calendar_events_positive_interval CHECK (ends_at>starts_at);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.work_task_dependencies'::regclass AND conname='work_task_dependencies_distinct_tasks') THEN
  ALTER TABLE public.work_task_dependencies ADD CONSTRAINT work_task_dependencies_distinct_tasks CHECK (task_id<>prerequisite_id);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.study_groups'::regclass AND conname='study_groups_id_class_id_key') THEN
  ALTER TABLE public.study_groups ADD CONSTRAINT study_groups_id_class_id_key UNIQUE (id,class_id);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.study_group_members'::regclass AND conname='study_group_members_id_group_id_key') THEN
  ALTER TABLE public.study_group_members ADD CONSTRAINT study_group_members_id_group_id_key UNIQUE (id,group_id);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.study_group_sessions'::regclass AND conname='study_group_sessions_id_group_id_key') THEN
  ALTER TABLE public.study_group_sessions ADD CONSTRAINT study_group_sessions_id_group_id_key UNIQUE (id,group_id);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.study_group_members'::regclass AND conname='study_group_members_group_class') THEN
  ALTER TABLE public.study_group_members ADD CONSTRAINT study_group_members_group_class FOREIGN KEY (group_id,class_id) REFERENCES public.study_groups(id,class_id);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.study_group_members'::regclass AND conname='study_group_members_enrollment_class') THEN
  ALTER TABLE public.study_group_members ADD CONSTRAINT study_group_members_enrollment_class FOREIGN KEY (class_enrollment_id,class_id) REFERENCES public.class_enrollments(id,class_id);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.study_group_attendance'::regclass AND conname='study_group_attendance_session_group') THEN
  ALTER TABLE public.study_group_attendance ADD CONSTRAINT study_group_attendance_session_group FOREIGN KEY (session_id,group_id) REFERENCES public.study_group_sessions(id,group_id);
 END IF;
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='public.study_group_attendance'::regclass AND conname='study_group_attendance_member_group') THEN
  ALTER TABLE public.study_group_attendance ADD CONSTRAINT study_group_attendance_member_group FOREIGN KEY (member_id,group_id) REFERENCES public.study_group_members(id,group_id);
 END IF;
END $constraints$;
CREATE FUNCTION becomuna_auth.db01_pin_study_member_class() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.class_id IS NULL THEN SELECT g.class_id INTO NEW.class_id FROM public.study_groups g WHERE g.id=NEW.group_id; END IF;
 RETURN NEW;
END $$;
CREATE FUNCTION becomuna_auth.db01_pin_study_attendance_group() RETURNS trigger LANGUAGE plpgsql SECURITY INVOKER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
 IF NEW.group_id IS NULL THEN SELECT s.group_id INTO NEW.group_id FROM public.study_group_sessions s WHERE s.id=NEW.session_id; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION becomuna_auth.db01_pin_study_member_class(),becomuna_auth.db01_pin_study_attendance_group() FROM PUBLIC,becomuna_app;
DO $acl$
BEGIN
 IF to_regrole('becomuna_api_runtime') IS NOT NULL THEN
  REVOKE ALL ON FUNCTION becomuna_auth.db01_pin_study_member_class(),becomuna_auth.db01_pin_study_attendance_group() FROM becomuna_api_runtime;
 END IF;
END $acl$;
CREATE TRIGGER study_group_members_pin_class BEFORE INSERT OR UPDATE ON public.study_group_members FOR EACH ROW EXECUTE FUNCTION becomuna_auth.db01_pin_study_member_class();
CREATE TRIGGER study_group_attendance_pin_group BEFORE INSERT OR UPDATE ON public.study_group_attendance FOR EACH ROW EXECUTE FUNCTION becomuna_auth.db01_pin_study_attendance_group();

-- Measured calendar range and pagination index.
CREATE INDEX IF NOT EXISTS ix_calendar_events_calendar_start_id ON public.calendar_events (calendar_id, starts_at, id);
