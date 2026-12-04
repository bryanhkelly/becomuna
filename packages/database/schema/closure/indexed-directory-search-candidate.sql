-- Unallocated indexed directory search candidate. Existing scope predicates remain authoritative.
CREATE INDEX shared_search_operation_name_idx ON public.operations USING gin (to_tsvector('simple'::regconfig,name));

CREATE INDEX shared_search_site_name_idx ON public.sites USING gin (to_tsvector('simple'::regconfig,name));

CREATE INDEX shared_search_tag_label_idx ON public.tags USING gin (to_tsvector('simple'::regconfig,label));

CREATE OR REPLACE FUNCTION becomuna_auth.search_directory(
 p_session uuid, p_digest text, p_organization uuid, p_query text,
 p_limit integer DEFAULT 50
) RETURNS TABLE(kind text,id uuid,title text,relevance real)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE q tsquery;
BEGIN
 PERFORM becomuna_auth.require_command_actor(p_session,p_digest);
 PERFORM becomuna_auth.require_directory(p_organization);
 IF p_query IS NULL OR length(btrim(p_query)) NOT BETWEEN 2 AND 80
    OR p_query ~ '[[:cntrl:]]' OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN
   RAISE EXCEPTION 'invalid search query' USING ERRCODE='22023';
 END IF;
 q := plainto_tsquery('simple'::regconfig,p_query);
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
 )
 SELECT DISTINCT v.resource_kind,v.resource_id,v.resource_title,v.rank
 FROM visible v ORDER BY v.rank DESC,v.resource_kind,v.resource_id LIMIT p_limit;
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.search_directory(uuid,text,uuid,text,integer) FROM PUBLIC;

GRANT EXECUTE ON FUNCTION becomuna_auth.search_directory(uuid,text,uuid,text,integer) TO becomuna_app;
