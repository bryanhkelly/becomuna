-- What the API cannot show about curriculum plans: which helpers stay internal,
-- and which files and activities may hold each planned kind. Reads only. The
-- commands themselves are proven through the API in
-- apps/api/tests/integration/curriculum-plan-import.test.ts and
-- curriculum-plan-usage.test.ts.
\set ON_ERROR_STOP on
DO $scenario$
BEGIN
  IF has_function_privilege('becomuna_app','becomuna_auth.require_curriculum_managed_assets(uuid,jsonb)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.curriculum_plan_placements(uuid,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.curriculum_plan_release_state(uuid,uuid,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.require_curriculum_plan_publisher(uuid,text,uuid,uuid)','EXECUTE')
    OR has_function_privilege('becomuna_app','becomuna_auth.guard_curriculum_plan_scaffold_release()','EXECUTE')
    OR has_table_privilege('becomuna_app','curriculum_imports','INSERT') THEN
    RAISE EXCEPTION 'internal curriculum helper or table exposed';
  END IF;
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    WHERE p.pronamespace='becomuna_auth'::regnamespace
      AND p.proname IN ('scaffold_curriculum_plan','review_curriculum_plan_course',
        'read_curriculum_plan_release','read_curriculum_plan_file','discard_curriculum_plan_import')
      AND has_function_privilege('public',p.oid,'EXECUTE')
  ) OR (
    SELECT count(DISTINCT p.proname) FROM pg_proc p
    WHERE p.pronamespace='becomuna_auth'::regnamespace
      AND p.proname IN ('scaffold_curriculum_plan','review_curriculum_plan_course',
        'read_curriculum_plan_release','read_curriculum_plan_file','discard_curriculum_plan_import')
  )<>5 THEN
    RAISE EXCEPTION 'curriculum command exposed to everyone or renamed';
  END IF;
  IF becomuna_auth.curriculum_plan_kind_loadable('guide') IS NOT TRUE
    OR becomuna_auth.curriculum_plan_content_type_allowed('guide','application/pdf') IS NOT TRUE
    OR becomuna_auth.curriculum_plan_content_type_allowed('reading','application/pdf') IS NOT TRUE
    OR becomuna_auth.curriculum_plan_placement_accepts('reading','guide') IS NOT TRUE
    OR becomuna_auth.curriculum_plan_placement_accepts('reading','presentation') IS NOT FALSE THEN
    RAISE EXCEPTION 'content kind rules mismatch';
  END IF;
END $scenario$;
