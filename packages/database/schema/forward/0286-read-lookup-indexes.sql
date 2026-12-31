-- 0286-read-lookup-indexes: two foreign keys that everyday reads look up by.
-- A person's calendar finds their classes by person, and a class's gradebook
-- finds its evaluations by class. Without these, both read the whole table.
-- Indexes only: no rows, functions or permissions change.

CREATE INDEX IF NOT EXISTS ix_class_enrollments_person_id
  ON public.class_enrollments (person_id);
CREATE INDEX IF NOT EXISTS ix_evaluations_class_id
  ON public.evaluations (class_id);
