-- Catalog and expression regression, not authenticated business acceptance.
DO $$
DECLARE t text; expr text; v integer; accepted boolean; checked integer:=0;
BEGIN
 FOREACH t IN ARRAY ARRAY['relationship_agreements','program_versions','offering_versions','course_versions','competency_versions','assignment_revisions','submission_revisions','item_versions','assessment_versions','assessment_responses','assessment_item_scores','assessment_results','grading_scale_versions','grading_policy_versions','rubric_versions','evaluation_revisions','graduation_requirements','brand_versions','website_template_versions','website_revisions','requirement_versions','revenue_share_agreements','attribution_rules','document_versions','instructional_track_versions','curriculum_pack_versions','curriculum_supplement_revisions','academic_framework_versions','survey_versions','qualification_versions','marketing_package_releases','funding_budget_versions','website_form_versions','completion_policy_versions'] LOOP
  SELECT pg_get_expr(c.conbin,c.conrelid) INTO STRICT expr FROM pg_constraint c WHERE c.conrelid=format('public.%I',t)::regclass AND c.conname=t||'_positive_revision' AND c.convalidated;
  FOREACH v IN ARRAY ARRAY[-1,0,1,2] LOOP
   EXECUTE format('SELECT (%s) FROM (SELECT $1::integer AS revision) s',expr) INTO accepted USING v;
   IF accepted IS DISTINCT FROM (v>=1) THEN RAISE EXCEPTION 'unexpected check result: % %',t,v; END IF;
   checked:=checked+1;
  END LOOP;
 END LOOP;
 IF checked<>136 THEN RAISE EXCEPTION 'incomplete test'; END IF;
END $$;
