-- Transactional in-app intents, not email/SMS delivery claims.
-- No grades, award titles, learner names, or verification tokens in notification payloads.
CREATE FUNCTION becomuna_auth.notify_achievement_change(
 p_person uuid,p_operation uuid,p_record uuid,p_source text,p_event text,p_guardian_purpose text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE recipient uuid; v_notification_id uuid; v_payload jsonb;
BEGIN
 IF p_source IS NULL OR p_event IS NULL OR p_guardian_purpose IS NULL OR p_source NOT IN ('report_card','learning_credential') OR p_event NOT IN ('published','corrected','issued','reissued','revoked')
 OR p_guardian_purpose NOT IN ('academic_records','credentials') OR p_person IS NULL OR p_operation IS NULL OR p_record IS NULL THEN
   RAISE EXCEPTION 'invalid achievement notification' USING ERRCODE='check_violation';
 END IF;
 FOR recipient IN
   SELECT p_person
   UNION
   SELECT ga.guardian_id FROM public.guardian_authorities ga
   WHERE ga.dependent_id=p_person AND ga.revoked_at IS NULL AND ga.valid_from<=transaction_timestamp()
     AND (ga.valid_to IS NULL OR ga.valid_to>transaction_timestamp())
     AND ga.scope @> jsonb_build_object(p_guardian_purpose,true)
     AND EXISTS (
       SELECT 1 FROM public.role_assignments ra
       JOIN public.roles r ON r.id=ra.role_id AND r.code='guardian'
       JOIN public.role_permissions rp ON rp.role_id=r.id
       JOIN public.permissions perm ON perm.id=rp.permission_id AND perm.code='guardian_relationship'
       WHERE ra.person_id=ga.guardian_id AND ra.revoked_at IS NULL
         AND ra.valid_from<=transaction_timestamp()
         AND (ra.valid_to IS NULL OR ra.valid_to>transaction_timestamp())
         AND becomuna_auth.scope_matches(ra.scope_id,p_operation,NULL,NULL)
     )
 LOOP
   v_notification_id:=md5('achievement-notification:'||p_source||':'||p_event||':'||p_record::text||':'||recipient::text)::uuid;
   v_payload:=jsonb_build_object('source',p_source,'event',p_event,'family',recipient<>p_person);
   INSERT INTO public.notifications(id,person_id,kind,payload,state)
   VALUES(v_notification_id,recipient,'academic',v_payload,'unread')
   ON CONFLICT(id) DO NOTHING;
   IF NOT EXISTS(SELECT 1 FROM public.notifications n WHERE n.id=v_notification_id
      AND n.person_id=recipient AND n.kind='academic' AND n.payload=v_payload) THEN
     RAISE EXCEPTION 'achievement notification conflict' USING ERRCODE='unique_violation';
   END IF;
 END LOOP;
 INSERT INTO public.domain_events(id,event_kind,aggregate_type,aggregate_id,occurred_at,payload)
 VALUES(md5('achievement-event:'||p_source||':'||p_event||':'||p_record::text)::uuid,
   p_source||'.'||p_event,p_source,p_record,transaction_timestamp(),
   jsonb_build_object('operationId',p_operation))
 ON CONFLICT(id) DO NOTHING;
END $$;

CREATE FUNCTION becomuna_auth.notify_official_grade_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE subject_id uuid;
BEGIN
 IF NEW.is_current AND NEW.finalized_at<=clock_timestamp() THEN
   SELECT person_id INTO STRICT subject_id FROM public.academic_student_records WHERE id=NEW.student_record_id;
   PERFORM becomuna_auth.notify_achievement_change(subject_id,NEW.operation_id,NEW.id,'report_card',
     CASE WHEN NEW.supersedes_id IS NULL THEN 'published' ELSE 'corrected' END,'academic_records');
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER notify_official_grade_change AFTER INSERT ON public.official_academic_grades
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_official_grade_change();

CREATE FUNCTION becomuna_auth.notify_typed_award_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE operation_id uuid; kind text; event_name text;
BEGIN
 SELECT v.award_kind,d.operation_id INTO kind,operation_id
 FROM public.credential_versions v LEFT JOIN public.classes c ON c.id=v.award_class_id
 JOIN public.deployments d ON d.id=coalesce(v.award_deployment_id,c.deployment_id) WHERE v.id=NEW.credential_version_id;
 IF kind IS NULL OR operation_id IS NULL THEN RETURN NEW; END IF;
 IF TG_OP='INSERT' THEN
   event_name:=CASE WHEN NEW.supersedes_id IS NULL THEN 'issued' ELSE 'reissued' END;
 ELSIF OLD.revoked_at IS NULL AND NEW.revoked_at IS NOT NULL THEN
   event_name:='revoked';
 ELSE RETURN NEW;
 END IF;
 PERFORM becomuna_auth.notify_achievement_change(NEW.person_id,operation_id,NEW.id,
   'learning_credential',event_name,'credentials');
 RETURN NEW;
END $$;
-- Deferrable trigger ensures an issuance and its evidence pins commit together.
CREATE CONSTRAINT TRIGGER notify_typed_award_change AFTER INSERT OR UPDATE ON public.credential_issuances
DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_typed_award_change();
REVOKE ALL ON FUNCTION becomuna_auth.notify_achievement_change(uuid,uuid,uuid,text,text,text),
 becomuna_auth.notify_official_grade_change(),becomuna_auth.notify_typed_award_change()
FROM PUBLIC,becomuna_app;
