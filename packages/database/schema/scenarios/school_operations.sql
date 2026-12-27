-- 0194: anonymous website inquiries are bounded and replay-safe, and no 0194
-- function or table is reachable except through the application role.
-- Disposable synthetic fixture; every write is rolled back.
DO $$
DECLARE
  org uuid; staff uuid; op uuid;
  site uuid := gen_random_uuid(); rev uuid := gen_random_uuid(); form uuid := gen_random_uuid();
  ver uuid := gen_random_uuid(); draft uuid := gen_random_uuid(); inquiry uuid := gen_random_uuid();
  host text := 'inquiry-' || replace(gen_random_uuid()::text, '-', '') || '.example.test';
  yr uuid := gen_random_uuid(); n integer;
BEGIN
  SELECT o.id, o.operator_id INTO op, org FROM public.operations o WHERE o.status = 'active' ORDER BY o.id LIMIT 1;
  SELECT p.id INTO staff FROM public.persons p ORDER BY p.id LIMIT 1;
  IF org IS NULL OR staff IS NULL THEN RAISE EXCEPTION 'missing fixture'; END IF;

  -- Privileges: nothing for PUBLIC, and tables only through the functions.
  SELECT count(*) INTO n FROM pg_proc p JOIN pg_namespace s ON s.oid = p.pronamespace
    WHERE s.nspname = 'becomuna_auth' AND has_function_privilege('public', p.oid, 'EXECUTE');
  IF n <> 0 THEN RAISE EXCEPTION '% functions are open to PUBLIC', n; END IF;
  SELECT count(*) INTO n FROM unnest(ARRAY[
    'course_change_requests', 'records_transfer_requests', 'credential_releases',
    'credential_release_access', 'guardian_health_updates', 'diploma_revocations',
    'account_favorite_sites', 'site_contact_shares'
  ]) t WHERE has_table_privilege('becomuna_app', 'public.' || t, 'SELECT, INSERT, UPDATE, DELETE');
  IF n <> 0 THEN RAISE EXCEPTION '% school operations tables are open to the application', n; END IF;

  BEGIN
    INSERT INTO public.websites(id, owner_id, name, status) VALUES (site, org, 'Synthetic inquiry site', 'active');
    INSERT INTO public.website_domains(id, website_id, hostname, state) VALUES (gen_random_uuid(), site, host, 'active');
    INSERT INTO public.website_forms(id, website_id, kind, configuration, state) VALUES (form, site, 'inquiry', '{}', 'active');
    INSERT INTO public.website_form_versions(id, form_id, revision, configuration, state)
      VALUES (ver, form, 1, '{}', 'published'), (draft, form, 2, '{}', 'draft');

    -- An unpublished website offers no form and accepts nothing.
    IF EXISTS (SELECT 1 FROM becomuna_auth.list_public_website_inquiry_forms(host)) THEN
      RAISE EXCEPTION 'unpublished website listed a form';
    END IF;
    BEGIN
      PERFORM becomuna_auth.submit_public_website_inquiry(inquiry, host, form, ver, 'Ana', 'ana@example.test', 'Hello');
      RAISE EXCEPTION 'unpublished website accepted an inquiry';
    EXCEPTION WHEN check_violation THEN NULL; END;

    INSERT INTO public.website_revisions(id, website_id, revision, template_version_id, brand_version_id, content, state)
      SELECT rev, site, 1, t.id, b.id, '{}', 'published'
      FROM (SELECT id FROM public.website_template_versions ORDER BY id LIMIT 1) t,
           (SELECT id FROM public.brand_versions ORDER BY id LIMIT 1) b;
    IF NOT FOUND THEN RAISE EXCEPTION 'missing website design fixture'; END IF;
    INSERT INTO public.website_publications(id, website_id, website_revision_id, published_by, published_at)
      VALUES (gen_random_uuid(), site, rev, staff, now());
    -- This site has no launch approval, so publishing closed its connected domain.
    UPDATE public.website_domains SET state='active' WHERE website_id=site;
    IF (SELECT version_id FROM becomuna_auth.list_public_website_inquiry_forms(upper(host))) IS DISTINCT FROM ver THEN
      RAISE EXCEPTION 'published form is not the one listed';
    END IF;

    PERFORM becomuna_auth.submit_public_website_inquiry(inquiry, host, form, ver, 'Ana', 'Ana@example.test', 'Hello');
    PERFORM becomuna_auth.submit_public_website_inquiry(inquiry, host, form, ver, 'Ana', 'Ana@example.test', 'Hello');
    IF (SELECT count(*) FROM public.website_form_submissions WHERE form_id = form) <> 1 THEN
      RAISE EXCEPTION 'replayed inquiry was recorded twice';
    END IF;
    BEGIN
      PERFORM becomuna_auth.submit_public_website_inquiry(inquiry, host, form, ver, 'Ana', 'ana@example.test', 'Changed');
      RAISE EXCEPTION 'changed replay accepted';
    EXCEPTION WHEN unique_violation THEN NULL; END;
    BEGIN
      PERFORM becomuna_auth.submit_public_website_inquiry(gen_random_uuid(), host, form, draft, 'Ana', 'ana@example.test', 'Hello');
      RAISE EXCEPTION 'draft form version accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    BEGIN
      PERFORM becomuna_auth.submit_public_website_inquiry(gen_random_uuid(), host, form, ver, 'Ana', 'ana@example.test', repeat('x', 4001));
      RAISE EXCEPTION 'oversized inquiry accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;

    FOR i IN 2..30 LOOP
      PERFORM becomuna_auth.submit_public_website_inquiry(gen_random_uuid(), host, form, ver, 'Ana', 'ana@example.test', 'Hello ' || i);
    END LOOP;
    BEGIN
      PERFORM becomuna_auth.submit_public_website_inquiry(gen_random_uuid(), host, form, ver, 'Ana', 'ana@example.test', 'One too many');
      RAISE EXCEPTION 'inquiry limit not enforced';
    EXCEPTION WHEN check_violation THEN NULL; END;
    IF (SELECT count(*) FROM public.prospects WHERE owner_id = org AND contact_value = 'ana@example.test') <> 1 THEN
      RAISE EXCEPTION 'one person became several prospects';
    END IF;

    -- Existing and new school years start as drafts; unknown states are refused.
    INSERT INTO public.academic_years(id, operation_id, name, starts_on, ends_on)
      VALUES (yr, op, 'Synthetic year', DATE '2031-08-01', DATE '2032-06-01');
    IF (SELECT state FROM public.academic_years WHERE id = yr) <> 'draft' THEN
      RAISE EXCEPTION 'new school year is not a draft';
    END IF;
    BEGIN
      UPDATE public.academic_years SET state = 'unknown' WHERE id = yr;
      RAISE EXCEPTION 'unknown school year state accepted';
    EXCEPTION WHEN check_violation THEN NULL; END;
    RAISE EXCEPTION 'rollback fixture' USING ERRCODE='P1234';
  EXCEPTION WHEN SQLSTATE 'P1234' THEN NULL; END;
END $$;
