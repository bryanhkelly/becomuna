-- Unallocated candidate; existing nullability and stricter constraints retained.
ALTER TABLE public.spaces ADD CONSTRAINT spaces_capacity_minimum CHECK (capacity >= 0);
ALTER TABLE public.course_units ADD CONSTRAINT course_units_position_minimum CHECK (position >= 1);
ALTER TABLE public.lessons ADD CONSTRAINT lessons_position_minimum CHECK (position >= 1);
ALTER TABLE public.activities ADD CONSTRAINT activities_position_minimum CHECK (position >= 1);
ALTER TABLE public.offering_courses ADD CONSTRAINT offering_courses_position_minimum CHECK (position >= 1);
ALTER TABLE public.activity_assets ADD CONSTRAINT activity_assets_position_minimum CHECK (position >= 1);
ALTER TABLE public.classes ADD CONSTRAINT classes_capacity_minimum CHECK (capacity >= 0);
ALTER TABLE public.session_activities ADD CONSTRAINT session_activities_position_minimum CHECK (position >= 1);
ALTER TABLE public.submissions ADD CONSTRAINT submissions_attempt_no_minimum CHECK (attempt_no >= 1);
ALTER TABLE public.assessment_version_items ADD CONSTRAINT assessment_version_items_position_minimum CHECK (position >= 1);
ALTER TABLE public.rubric_criteria ADD CONSTRAINT rubric_criteria_position_minimum CHECK (position >= 1);
ALTER TABLE public.gradebook_items ADD CONSTRAINT gradebook_items_max_points_minimum CHECK (max_points >= 0);
ALTER TABLE public.gradebook_items ADD CONSTRAINT gradebook_items_weight_minimum CHECK (weight >= 0);
ALTER TABLE public.evaluation_revisions ADD CONSTRAINT evaluation_revisions_points_minimum CHECK (points >= 0);
ALTER TABLE public.registration_windows ADD CONSTRAINT registration_windows_capacity_minimum CHECK (capacity >= 0);
ALTER TABLE public.curriculum_pack_courses ADD CONSTRAINT curriculum_pack_courses_position_minimum CHECK (position >= 1);
