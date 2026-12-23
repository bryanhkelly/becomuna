-- 0181: Site Story (WS-06).
-- A site's purpose and story in its own words, written in Launch Studio's
-- site section. It is private working material: the website studio suggests
-- it as copy only while the site's Site Story consent (0179) permits reuse,
-- and only an editor applying it and an approved publication make it public.
-- A person who manages the site reads and saves it; saving the same story
-- again changes nothing, and each change is audited.

CREATE TABLE public.site_stories (
  site_id uuid PRIMARY KEY REFERENCES public.sites(id),
  story text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_by uuid NOT NULL REFERENCES public.persons(id),
  CONSTRAINT site_stories_story_check CHECK (story = btrim(story) AND length(story) BETWEEN 1 AND 2000)
);
REVOKE ALL ON public.site_stories FROM PUBLIC, becomuna_app;

CREATE OR REPLACE FUNCTION becomuna_auth.ws06_site_story(
  p_organization uuid, p_operation uuid, p_site uuid
) RETURNS TABLE(story text, updated_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
BEGIN
  PERFORM becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  RETURN QUERY SELECT s.story,s.updated_at FROM site_stories s WHERE s.site_id=p_site;
END $$;

-- p_story null or blank removes the story.
CREATE OR REPLACE FUNCTION becomuna_auth.ws06_set_site_story(
  p_session uuid, p_digest text, p_organization uuid, p_operation uuid,
  p_site uuid, p_story text
) RETURNS TABLE(story text, updated_at timestamptz)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO public, pg_temp
AS $$
#variable_conflict use_column
DECLARE
  actor uuid; target uuid; next_story text := NULLIF(btrim(p_story),'');
  prior site_stories%ROWTYPE;
BEGIN
  actor := becomuna_auth.require_command_actor(p_session,p_digest);
  target := becomuna_auth.ws06_launch_scope(p_organization,p_operation,p_site);
  IF next_story IS NOT NULL AND length(next_story)>2000 THEN
    RAISE EXCEPTION 'invalid site story' USING ERRCODE='23514';
  END IF;
  SELECT * INTO prior FROM site_stories s WHERE s.site_id=p_site FOR UPDATE;
  IF next_story IS NOT DISTINCT FROM prior.story THEN
    RETURN QUERY SELECT prior.story,prior.updated_at;
    RETURN;
  END IF;
  IF next_story IS NULL THEN
    DELETE FROM site_stories s WHERE s.site_id=p_site;
  ELSE
    INSERT INTO site_stories AS s(site_id,story,updated_at,updated_by)
    VALUES(p_site,next_story,clock_timestamp(),actor)
    ON CONFLICT (site_id) DO UPDATE
      SET story=EXCLUDED.story,updated_at=EXCLUDED.updated_at,updated_by=EXCLUDED.updated_by;
  END IF;
  PERFORM becomuna_auth.ws06_record_event(
    p_session,target,'site_story.saved','site',p_site,
    jsonb_build_object('removed',next_story IS NULL,'length',coalesce(length(next_story),0))
  );
  RETURN QUERY SELECT s.story,s.updated_at FROM site_stories s WHERE s.site_id=p_site;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.ws06_site_story(uuid,uuid,uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION becomuna_auth.ws06_set_site_story(uuid,text,uuid,uuid,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_site_story(uuid,uuid,uuid) TO becomuna_app;
GRANT EXECUTE ON FUNCTION becomuna_auth.ws06_set_site_story(uuid,text,uuid,uuid,uuid,text) TO becomuna_app;
