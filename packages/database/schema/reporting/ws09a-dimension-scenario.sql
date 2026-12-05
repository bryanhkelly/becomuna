-- Real synthetic ecosystem dimensions: overlapping geography is classified, never authorization.
DO $dimensions$
DECLARE
 v_owner constant uuid:='10000000-0000-4000-8000-000000000013';
 v_other constant uuid:='10000000-0000-4000-8000-000000000099';
 v_site constant uuid:='10000000-0000-4000-8000-000000002001';
 v_site_scope constant uuid:='10000001-0000-4000-8000-000000002001';
 v_actor constant uuid:='10000000-0000-4000-8000-000000001007';
 v_network uuid:=gen_random_uuid(); v_network_ref uuid:=gen_random_uuid(); v_tag uuid:=gen_random_uuid();
 v_type uuid:=gen_random_uuid(); v_rel uuid:=gen_random_uuid(); v_area uuid:=gen_random_uuid();
 v_version uuid:=gen_random_uuid(); v_old_area uuid:=gen_random_uuid(); v_old_version uuid:=gen_random_uuid();
 v_from timestamptz:='2026-01-01T00:00Z'; v_to timestamptz:='2027-01-01T00:00Z';
BEGIN
 INSERT INTO public.networks(id,owner_id,name,status) VALUES(v_network,v_owner,'Synthetic WS09A learning network','active');
 INSERT INTO public.entity_refs(id,network_id,kind) VALUES(v_network_ref,v_network,'network');
 INSERT INTO public.relationship_types(id,code,source_kind,target_kind) VALUES(v_type,'ws09a_site_network','site','network');
 INSERT INTO public.relationships(id,source_id,target_id,type_id,state,proposed_by,accepted_by,valid_from)
 VALUES(v_rel,v_site_scope,v_network_ref,v_type,'accepted',v_actor,v_actor,now()-interval '1 day');
 INSERT INTO public.tags(id,owner_id,label) VALUES(v_tag,v_owner,'WS09A community cohort');
 INSERT INTO public.entity_tags(id,entity_id,tag_id) VALUES(gen_random_uuid(),v_site_scope,v_tag);
 INSERT INTO public.geographic_areas(id,code,kind,name) VALUES(v_area,'WS09A-GEO-A','city','Fictional City'),(v_old_area,'WS09A-GEO-B','city','Historical City');
 INSERT INTO public.geographic_area_versions(id,area_id,source,vintage,name,valid_from,valid_to)
 VALUES(v_version,v_area,'synthetic','2026','Fictional City',current_date-2,NULL),
 (v_old_version,v_old_area,'synthetic','2025','Historical City',current_date-10,current_date-2);
 INSERT INTO public.site_geographic_assignments(id,site_id,area_id,area_version_id,valid_from,valid_to)
 VALUES(gen_random_uuid(),v_site,v_area,v_version,now()-interval '1 day',NULL),
 (gen_random_uuid(),v_site,v_old_area,v_old_version,now()-interval '9 days',now()-interval '2 days');
 IF (SELECT value FROM becomuna_reporting.owner_aggregate(v_owner,v_from,v_to,p_area=>v_area,p_tag=>v_tag,p_network=>v_network,p_relationship=>v_rel) WHERE metric_code='sites_created_still_active') IS DISTINCT FROM 1::numeric THEN RAISE EXCEPTION 'geography, tag, network and affiliation filter failed'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_reporting.owner_aggregate(v_owner,v_from,v_to,p_area=>v_old_area)) THEN RAISE EXCEPTION 'expired geography accepted'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_reporting.owner_aggregate(v_other,v_from,v_to,p_tag=>v_tag,p_network=>v_network)) THEN RAISE EXCEPTION 'classification granted tenant access'; END IF;
 IF EXISTS(SELECT 1 FROM becomuna_reporting.owner_aggregate(v_owner,v_from,v_to,p_site=>gen_random_uuid())) THEN RAISE EXCEPTION 'unknown site accepted'; END IF;
END
$dimensions$;
