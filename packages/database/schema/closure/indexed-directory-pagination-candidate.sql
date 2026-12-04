-- Apply after indexed-directory-search-candidate.sql. Reuses the existing scoped directory, catalog and personal Class authorization rules.
CREATE INDEX shared_search_person_name_idx ON public.persons USING gin
 (to_tsvector('simple'::regconfig, given_name || ' ' || family_name || ' ' || coalesce(preferred_name,'')));

CREATE INDEX shared_search_program_title_idx ON public.programs USING gin (to_tsvector('simple'::regconfig,title));

CREATE INDEX shared_search_class_title_idx ON public.classes USING gin (to_tsvector('simple'::regconfig,title));

CREATE OR REPLACE FUNCTION becomuna_auth.search_directory_page(
 p_session uuid, p_digest text, p_organization uuid, p_query text,
 p_limit integer DEFAULT 50, p_after_rank integer DEFAULT NULL,
 p_after_kind text DEFAULT NULL, p_after_id uuid DEFAULT NULL
) RETURNS TABLE(kind text,id uuid,title text,relevance integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE q tsquery; v_query text; v_actor uuid;
BEGIN
 v_actor:=becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_directory(p_organization);
 v_query:=btrim(p_query);
 IF v_query IS NULL OR length(v_query) NOT BETWEEN 2 AND 80
    OR v_query ~ '[[:cntrl:]]' OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 101
    OR num_nonnulls(p_after_rank,p_after_kind,p_after_id) NOT IN (0,3)
    OR p_after_rank<0 OR p_after_kind NOT IN ('operation','site','tag','person','program','class') THEN
   RAISE EXCEPTION 'invalid directory search page' USING ERRCODE='22023';
 END IF;
 q:=plainto_tsquery('simple'::regconfig,v_query);
 IF numnode(q)=0 THEN RETURN; END IF;
 RETURN QUERY
 WITH visible AS (
   SELECT 'operation'::text AS resource_kind,o.id AS resource_id,o.name AS resource_title,
     ts_rank(to_tsvector('simple'::regconfig,o.name),q) AS rank
   FROM public.operations o
   JOIN public.entity_refs r ON r.operation_id=o.id AND r.kind='operation'
   WHERE o.operator_id=p_organization AND to_tsvector('simple'::regconfig,o.name) @@ q
     AND becomuna_auth.actor_reads_scope(r.id)
   UNION ALL
   SELECT 'site',s.id,s.name,ts_rank(to_tsvector('simple'::regconfig,s.name),q)
   FROM public.sites s
   JOIN public.entity_refs r ON r.site_id=s.id AND r.kind='site'
   WHERE s.owner_id=p_organization AND to_tsvector('simple'::regconfig,s.name) @@ q
     AND becomuna_auth.actor_reads_scope(r.id)
   UNION ALL
   SELECT 'tag',t.id,t.label,ts_rank(to_tsvector('simple'::regconfig,t.label),q)
   FROM public.tags t
   WHERE t.owner_id=p_organization AND to_tsvector('simple'::regconfig,t.label) @@ q
   UNION ALL
   SELECT 'person',p.id,p.given_name || ' ' || p.family_name,
     ts_rank(to_tsvector('simple'::regconfig,p.given_name || ' ' || p.family_name || ' ' || coalesce(p.preferred_name,'')),q)
   FROM public.persons p
   WHERE to_tsvector('simple'::regconfig,p.given_name || ' ' || p.family_name || ' ' || coalesce(p.preferred_name,'')) @@ q
     AND EXISTS (SELECT 1 FROM public.role_assignments ra WHERE ra.person_id=p.id
       AND becomuna_auth.organization_of_ref(ra.scope_id)=p_organization
       AND becomuna_auth.actor_reads_scope(ra.scope_id) AND ra.revoked_at IS NULL
       AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now()))
   UNION ALL
   SELECT 'program',p.id,p.title,ts_rank(to_tsvector('simple'::regconfig,p.title),q)
   FROM public.programs p
   WHERE p.publisher_id=p_organization AND to_tsvector('simple'::regconfig,p.title) @@ q
     AND (EXISTS(SELECT 1 FROM public.operations o WHERE o.operator_id=p.publisher_id
       AND (becomuna_auth.has_role_permission(o.id,NULL,NULL,'read_catalog')
         OR becomuna_auth.has_role_permission(o.id,NULL,NULL,'write_catalog')))
       OR EXISTS(SELECT 1 FROM public.offerings off JOIN public.offering_versions ov ON ov.offering_id=off.id
         JOIN public.deployments d ON d.offering_version_id=ov.id JOIN public.enrollments e ON e.deployment_id=d.id
         WHERE off.program_id=p.id AND e.person_id=v_actor AND e.state IN ('pending','active','completed','withdrawn')))
   UNION ALL
   SELECT 'class',c.id,c.title,ts_rank(to_tsvector('simple'::regconfig,c.title),q)
   FROM public.classes c JOIN public.deployments d ON d.id=c.deployment_id
   JOIN public.operations o ON o.id=d.operation_id
   WHERE o.operator_id=p_organization AND to_tsvector('simple'::regconfig,c.title) @@ q
     AND (EXISTS(SELECT 1 FROM public.class_enrollments ce WHERE ce.class_id=c.id AND ce.person_id=v_actor)
       OR EXISTS(SELECT 1 FROM public.class_staff_assignments ca WHERE ca.class_id=c.id AND ca.person_id=v_actor
         AND ca.valid_from<=now() AND (ca.valid_to IS NULL OR ca.valid_to>now()))
       OR EXISTS(SELECT 1 FROM public.class_sessions cs JOIN public.session_staff ss ON ss.session_id=cs.id
         WHERE cs.class_id=c.id AND ss.person_id=v_actor))
 ), ranked AS (
   SELECT DISTINCT v.resource_kind,v.resource_id,v.resource_title,
     round(v.rank::numeric*1000000)::integer
       + CASE WHEN lower(v.resource_title)=lower(v_query) THEN 1000000 ELSE 0 END AS score
   FROM visible v
 )
 SELECT r.resource_kind,r.resource_id,r.resource_title,r.score
 FROM ranked r
 WHERE p_after_rank IS NULL OR r.score<p_after_rank
    OR (r.score=p_after_rank AND (r.resource_kind,r.resource_id)>(p_after_kind,p_after_id))
 ORDER BY r.score DESC,r.resource_kind,r.resource_id LIMIT p_limit;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.search_directory_page(uuid,text,uuid,text,integer,integer,text,uuid) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION becomuna_auth.search_directory_page(uuid,text,uuid,text,integer,integer,text,uuid) TO becomuna_app;
