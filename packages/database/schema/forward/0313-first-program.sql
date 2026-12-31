-- 0313-first-program: what the first program needs from registration to certificate.
--
-- 1. When and where a class meets, for registration and program pages.
-- 2. The clock an award's date is read on: the school's.
-- 3. The score of a practice quiz that needs nobody to mark it.
-- 4. A certificate published after somebody finished reaches them.
-- 5. Fourteen days after the last day of a class for its learners to finish.
-- 6. The reason given for an absence, for staff who keep that attendance.
-- 7. A publisher licenses its own course without a second organization.
-- 8. The dollar, which every price needs.
-- Adds functions, one trigger and that one row, and replaces functions with
-- the same signature. No stored row changes.

-- 1. When and where a class meets ---------------------------------------------------

-- The days and times a class meets, on the clock of the place, and the places.
-- A street address is only for people who joined; others see the town, because
-- a site can be somebody's home.
CREATE FUNCTION becomuna_auth.class_meeting_facts(p_class uuid, p_joined boolean) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH class AS MATERIALIZED (
    SELECT c.id, c.delivery_mode, c.deployment_id, c.starts_at, c.ends_at, d.operation_id
    FROM classes c JOIN deployments d ON d.id = c.deployment_id WHERE c.id = p_class
  ), meeting AS MATERIALIZED (
    SELECT e.id, e.starts_at, e.ends_at FROM class_sessions s JOIN calendar_events e ON e.id = s.event_id
    WHERE s.class_id = p_class AND s.state <> 'cancelled' AND e.state <> 'cancelled'
  ), zone AS MATERIALIZED (
    SELECT coalesce((SELECT becomuna_auth.event_time_zone(m.id) FROM meeting m ORDER BY m.starts_at, m.id LIMIT 1),
      becomuna_auth.school_office_timezone(c.operation_id)) AS name FROM class c
  ), weekly AS (
    SELECT extract(isodow FROM m.starts_at AT TIME ZONE z.name)::integer AS weekday,
      to_char(m.starts_at AT TIME ZONE z.name, 'HH24:MI') AS starts, to_char(m.ends_at AT TIME ZONE z.name, 'HH24:MI') AS ends,
      count(*)::integer AS sessions, count(*) OVER ()::integer AS total
    FROM meeting m CROSS JOIN zone z GROUP BY 1, 2, 3 ORDER BY 1, 2, 3 LIMIT 7
  ), booked AS MATERIALIZED (
    SELECT DISTINCT sp.site_id FROM meeting m
    JOIN resource_reservations rr ON rr.event_id = m.id AND rr.state IN ('held', 'confirmed', 'released')
    JOIN spaces sp ON sp.id = rr.space_id AND sp.kind <> 'virtual'
  ), place AS (
    SELECT s.name, s.address FROM class c JOIN sites s ON s.kind = 'physical' AND s.status = 'active'
      AND CASE WHEN EXISTS (SELECT 1 FROM booked) THEN s.id IN (SELECT b.site_id FROM booked b)
        ELSE s.id IN (SELECT becomuna_auth.delivery_sites(c.deployment_id)) END
    WHERE c.delivery_mode NOT IN ('online_live', 'self_paced')
  )
  SELECT jsonb_build_object(
    'timeZone', z.name,
    'startsAt', coalesce((SELECT min(m.starts_at) FROM meeting m), c.starts_at),
    'endsAt', coalesce((SELECT max(m.ends_at) FROM meeting m), c.ends_at),
    'nextStartsAt', (SELECT min(m.starts_at) FROM meeting m WHERE m.ends_at > now()),
    'sessions', (SELECT count(*) FROM meeting),
    'times', coalesce((SELECT jsonb_agg(jsonb_build_object('weekday', w.weekday, 'startTime', w.starts, 'endTime', w.ends, 'sessions', w.sessions)
      ORDER BY w.weekday, w.starts, w.ends) FROM weekly w), '[]'::jsonb),
    'timesComplete', coalesce((SELECT max(w.total) <= 7 FROM weekly w), true),
    'places', coalesce((SELECT jsonb_agg(jsonb_build_object('name', p.name,
        'town', nullif(concat_ws(', ', nullif(btrim(p.address->>'city'), ''), nullif(btrim(p.address->>'region'), '')), ''),
        'address', CASE WHEN p_joined THEN nullif(concat_ws(', ', nullif(btrim(p.address->>'line1'), ''), nullif(btrim(p.address->>'line2'), ''),
          nullif(btrim(p.address->>'city'), ''), nullif(concat_ws(' ', nullif(btrim(p.address->>'region'), ''), nullif(btrim(p.address->>'postalCode'), '')), '')), '') END)
      ORDER BY p.name) FROM place p), '[]'::jsonb))
  FROM class c CROSS JOIN zone z
$$;

-- For whoever may open the registration of the class. Its learners can study and
-- hand in work until finishBy, see 5.
CREATE FUNCTION becomuna_auth.class_meetings(p_class uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT becomuna_auth.class_meeting_facts(r.class_id, EXISTS (SELECT 1 FROM class_enrollments ce
      WHERE ce.class_id = r.class_id AND ce.person_id = becomuna_auth.actor() AND ce.state IN ('pending', 'active')))
    || jsonb_build_object('finishBy', (SELECT least(c.ends_at, d.ends_at) + interval '14 days'
      FROM classes c JOIN deployments d ON d.id = c.deployment_id WHERE c.id = r.class_id))
  FROM becomuna_auth.class_registration(p_class) r WHERE becomuna_auth.actor() IS NOT NULL
$$;

-- For whoever may open the offering, for the classes listed there.
CREATE FUNCTION becomuna_auth.deployment_class_meetings(p_deployment uuid) RETURNS TABLE (class_id uuid, meetings jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT c.id, becomuna_auth.class_meeting_facts(c.id, false)
  FROM becomuna_auth.deployment_classes(p_deployment) c WHERE becomuna_auth.actor() IS NOT NULL
$$;

-- For anyone: the classes people can join, or apply for, from a program's live
-- public page. No person, seat count or street address.
CREATE FUNCTION becomuna_auth.public_program_classes(p_program uuid)
RETURNS TABLE (deployment_id uuid, class_id uuid, title text, delivery_mode text, meetings jsonb, total integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH listed AS MATERIALIZED (
    SELECT p.deployment_id, c.id, c.title, c.delivery_mode, c.starts_at,
      row_number() OVER (PARTITION BY p.deployment_id ORDER BY c.starts_at NULLS LAST, c.title, c.id) AS place,
      count(*) OVER (PARTITION BY p.deployment_id)::integer AS total
    FROM becomuna_auth.program_public_deployments(p_program) p
    JOIN classes c ON c.deployment_id = p.deployment_id AND c.state = 'active' AND (c.ends_at IS NULL OR c.ends_at > now())
    WHERE EXISTS (SELECT 1 FROM registration_windows w WHERE w.class_id = c.id AND w.state = 'open'
      AND (w.audience = 'open' OR (w.audience = 'invited' AND EXISTS (SELECT 1 FROM deployments d
        JOIN offering_versions ov ON ov.id = d.offering_version_id
        JOIN program_version_settings s ON s.program_version_id = ov.program_version_id AND s.admission = 'application'
        WHERE d.id = p.deployment_id))))
  )
  SELECT l.deployment_id, l.id, l.title, l.delivery_mode, becomuna_auth.class_meeting_facts(l.id, false), l.total
  FROM listed l WHERE l.place <= 10 ORDER BY l.deployment_id, l.place
$$;

-- 2. The clock an award's date is read on -------------------------------------------

-- The place of the class or program, or else the organization that gave it.
CREATE FUNCTION becomuna_auth.award_version_time_zone(p_version uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT coalesce(becomuna_auth.school_office_timezone(d.operation_id), org.settings_timezone, 'UTC')
  FROM credential_versions v JOIN credential_definitions f ON f.id = v.definition_id
  LEFT JOIN organizations org ON org.id = f.issuer_id
  LEFT JOIN classes c ON c.id = v.award_class_id
  LEFT JOIN deployments d ON d.id = coalesce(v.award_deployment_id, c.deployment_id)
  WHERE v.id = p_version
$$;

-- A time zone and nothing else: for signed-in people, or for whoever holds the
-- award's own code.
CREATE FUNCTION becomuna_auth.award_time_zones(p_issuances uuid[], p_code text DEFAULT NULL)
RETURNS TABLE (issuance_id uuid, time_zone text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT i.id, becomuna_auth.award_version_time_zone(i.credential_version_id) FROM credential_issuances i
  WHERE CASE WHEN p_code IS NULL THEN becomuna_auth.actor() IS NOT NULL AND i.id = ANY (p_issuances[1:500])
    ELSE i.verification_code = p_code END
$$;

-- An award with an end date is good until that day ends at the school.
CREATE OR REPLACE FUNCTION becomuna_auth.set_award_expiry()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
DECLARE ver public.credential_versions%ROWTYPE; zone text:=becomuna_auth.award_version_time_zone(NEW.credential_version_id);
BEGIN
  SELECT * INTO ver FROM public.credential_versions WHERE id=NEW.credential_version_id;
  IF ver.valid_months IS NOT NULL THEN
    NEW.expires_at:=((NEW.issued_at AT TIME ZONE zone)+make_interval(months=>ver.valid_months)) AT TIME ZONE zone;
  ELSIF ver.expires_on IS NOT NULL THEN
    NEW.expires_at:=(ver.expires_on+time '23:59:59') AT TIME ZONE zone;
    IF NEW.expires_at<=NEW.issued_at THEN
      RAISE EXCEPTION 'award end date has passed' USING ERRCODE='check_violation';
    END IF;
  END IF;
  RETURN NEW;
END $function$;

-- 3. Practice quizzes ----------------------------------------------------------------

-- A practice quiz whose questions all have an answer key shows its score as soon
-- as it is handed in. Nothing is stored: a result a teacher finalizes replaces it.
CREATE OR REPLACE FUNCTION becomuna_auth.my_assessment_results(p_class uuid)
 RETURNS TABLE(attempt_id uuid, title text, purpose text, points numeric, max_points numeric, released_at timestamp with time zone, questions jsonb)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
  WITH released AS (
    SELECT graded.assessment_result_id AS result_id,graded.released_at
      FROM class_enrollments ce
      JOIN evaluations e ON e.class_enrollment_id=ce.id
      JOIN gradebook_items i ON i.id=e.item_id AND i.removed_at IS NULL
      CROSS JOIN LATERAL (SELECT x.assessment_result_id,x.released_at FROM evaluation_revisions x
        WHERE x.evaluation_id=e.id AND x.released_at<=now() ORDER BY x.revision DESC LIMIT 1) graded
     WHERE ce.class_id=p_class AND ce.person_id=becomuna_auth.actor() AND graded.assessment_result_id IS NOT NULL
    UNION ALL
    SELECT latest.id,coalesce(review.decided_at,latest.finalized_at)
      FROM class_enrollments ce
      JOIN assessment_attempts a ON a.class_enrollment_id=ce.id AND a.purpose='formative' AND a.state='evaluated'
      JOIN assessment_administrations ad ON ad.id=a.administration_id
      CROSS JOIN LATERAL (SELECT r.id,r.finalized_at FROM assessment_results r
        WHERE r.attempt_id=a.id ORDER BY r.revision DESC LIMIT 1) latest
      LEFT JOIN LATERAL (SELECT w.decision,w.decided_at FROM assessment_result_reviews w
        WHERE w.result_id=latest.id ORDER BY w.decided_at DESC,w.id DESC LIMIT 1) review ON true
     WHERE ce.class_id=p_class AND ce.person_id=becomuna_auth.actor()
       AND CASE WHEN review.decision IS NULL THEN NOT ad.requires_result_review ELSE review.decision='accepted' END
  ), practice AS MATERIALIZED (
    -- Handed in, and every question has an answer key: nobody has to mark it.
    SELECT a.id,a.administration_id,a.submitted_at
      FROM class_enrollments ce
      JOIN assessment_attempts a ON a.class_enrollment_id=ce.id AND a.purpose='formative' AND a.state='submitted'
      JOIN assessment_administrations ad ON ad.id=a.administration_id AND NOT ad.requires_result_review
     WHERE ce.class_id=p_class AND ce.person_id=becomuna_auth.actor()
     ORDER BY a.submitted_at DESC,a.id LIMIT 100
  ), marked AS (
    SELECT p.id AS attempt_id,ai.position,iv.prompt,answered.response,ai.max_points,k.scoring_key,
           CASE WHEN coalesce(btrim(k.scoring_key->>'answer'),'')<>'' AND question.kind IN ('numeric','single_choice','multiple_choice')
                  AND coalesce(answered.response->'value','null'::jsonb) IN ('null'::jsonb,'""'::jsonb,'[]'::jsonb) THEN 0
                ELSE becomuna_auth.keyed_points(question.kind,iv.prompt,k.scoring_key,answered.response,ai.max_points) END AS points
      FROM practice p
      JOIN assessment_attempt_items ai ON ai.attempt_id=p.id
      JOIN item_versions iv ON iv.id=ai.item_version_id
      JOIN assessment_items question ON question.id=iv.item_id
      LEFT JOIN item_secure_keys k ON k.item_version_id=iv.id
      LEFT JOIN LATERAL (SELECT r.response FROM assessment_responses r
        WHERE r.attempt_item_id=ai.id AND r.attempt_id=p.id ORDER BY r.revision DESC LIMIT 1) answered ON true
  )
  SELECT * FROM (
  SELECT a.id,s.title,a.purpose,r.points,r.max_points,released.released_at,
         (SELECT jsonb_agg(jsonb_build_object('position',ai.position,'prompt',iv.prompt,
              'response',answered.response,'points',scored.points::text,'maxPoints',ai.max_points::text,
              'explanation',k.scoring_key->>'explanation') ORDER BY ai.position)
            FROM assessment_result_score_pins pin
            JOIN assessment_attempt_items ai ON ai.id=pin.attempt_item_id
            JOIN item_versions iv ON iv.id=ai.item_version_id
            JOIN assessment_item_scores scored ON scored.id=pin.item_score_id
            JOIN assessment_responses answered ON answered.id=scored.response_id
            LEFT JOIN item_secure_keys k ON k.item_version_id=iv.id
           WHERE pin.result_id=r.id)
    FROM released
    JOIN assessment_results r ON r.id=released.result_id
    JOIN assessment_attempts a ON a.id=r.attempt_id AND a.state<>'voided'
    JOIN assessment_administrations ad ON ad.id=a.administration_id
    JOIN assessment_versions v ON v.id=ad.assessment_version_id
    JOIN assessments s ON s.id=v.assessment_id
  UNION ALL
  SELECT p.id,s.title,'formative'::text,sum(m.points),sum(m.max_points),p.submitted_at,
         jsonb_agg(jsonb_build_object('position',m.position,'prompt',m.prompt,'response',m.response,
           'points',m.points::text,'maxPoints',m.max_points::text,'explanation',m.scoring_key->>'explanation') ORDER BY m.position)
    FROM practice p JOIN marked m ON m.attempt_id=p.id
    JOIN assessment_administrations ad ON ad.id=p.administration_id
    JOIN assessment_versions v ON v.id=ad.assessment_version_id
    JOIN assessments s ON s.id=v.assessment_id
   GROUP BY p.id,s.title,p.submitted_at HAVING count(*)=count(m.points)
  ) shown(attempt_id,title,purpose,points,max_points,released_at,questions)
   ORDER BY shown.released_at DESC,shown.attempt_id LIMIT 100
$function$;

-- 4. A certificate published after somebody finished -------------------------------

-- Everyone who already completed what the award asks for gets it when it is
-- published, by the same rules as those who complete it later. Who has it, or
-- had it taken back, is left alone.
CREATE FUNCTION becomuna_auth.issue_awards_when_published() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog, public, pg_temp AS $$
DECLARE placement uuid;
BEGIN
  FOR placement IN
    SELECT DISTINCT ON (CASE WHEN NEW.award_deployment_id IS NULL THEN ce.id ELSE ce.enrollment_id END) ce.id
    FROM public.class_enrollments ce
    WHERE (ce.class_id=NEW.award_class_id OR ce.deployment_id=NEW.award_deployment_id)
      AND CASE WHEN NEW.requires_completion THEN EXISTS (SELECT 1 FROM public.class_outcomes o
          WHERE o.class_enrollment_id=ce.id AND o.kind='completion' AND o.is_current AND o.completion_policy_version_id IS NOT NULL)
        ELSE EXISTS (SELECT 1 FROM public.verified_learning_time t
          WHERE t.class_enrollment_id=ce.id AND t.is_current AND t.decision='verified') END
    ORDER BY CASE WHEN NEW.award_deployment_id IS NULL THEN ce.id ELSE ce.enrollment_id END,ce.id
  LOOP
    BEGIN
      PERFORM becomuna_auth.issue_earned_award(NEW.id,placement);
    EXCEPTION WHEN check_violation THEN
      INSERT INTO public.audit_events(id,actor_id,action,object_type,object_id,occurred_at,details)
      VALUES(gen_random_uuid(),NEW.award_approver_id,'credential.issue_skipped','credential_version',NEW.id,now(),
        jsonb_build_object('reason',SQLERRM,'classEnrollmentId',placement));
    END;
  END LOOP;
  RETURN NULL;
END $$;
CREATE TRIGGER award_publication_issues_earned AFTER UPDATE OF state ON public.credential_versions
FOR EACH ROW WHEN (OLD.state='draft' AND NEW.state='published' AND NEW.issues_automatically AND NEW.award_kind IS NOT NULL)
EXECUTE FUNCTION becomuna_auth.issue_awards_when_published();

-- 5. Days to finish after the last one ----------------------------------------------

-- Learners study, take quizzes that are still open and write for fourteen days
-- after a class ends, as long as staff have not closed it.
CREATE FUNCTION becomuna_auth.class_open_to_finish(p_class uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM classes c JOIN deployments d ON d.id = c.deployment_id
    WHERE c.id = p_class AND c.state = 'active' AND d.state = 'active'
      AND (c.starts_at IS NULL OR c.starts_at <= now()) AND (c.ends_at IS NULL OR c.ends_at + interval '14 days' > now())
      AND (d.starts_at IS NULL OR d.starts_at <= now()) AND (d.ends_at IS NULL OR d.ends_at + interval '14 days' > now()))
$$;

-- Messages and discussions stay open for those days in classes of adults. With a
-- learner under 18 they close on the last day, as before.
CREATE FUNCTION becomuna_auth.class_open_to_write(p_class uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  SELECT CASE
    WHEN NOT becomuna_auth.class_open_to_finish(p_class) THEN false
    WHEN EXISTS (SELECT 1 FROM classes c JOIN deployments d ON d.id = c.deployment_id WHERE c.id = p_class
      AND (c.ends_at IS NULL OR c.ends_at > now()) AND (d.ends_at IS NULL OR d.ends_at > now())) THEN true
    ELSE NOT EXISTS (SELECT 1 FROM class_enrollments ce WHERE ce.class_id = p_class
      AND ce.state IN ('pending', 'active', 'completed') AND becomuna_auth.credential_recipient_minor(ce.person_id))
  END
$$;
CREATE OR REPLACE FUNCTION becomuna_auth.require_active_study_enrollment(p_session uuid, p_digest text, p_enrollment uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE actor_id uuid;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 IF NOT EXISTS(
   SELECT 1 FROM class_enrollments ce
   JOIN classes c ON c.id=ce.class_id JOIN deployments d ON d.id=ce.deployment_id
   JOIN enrollments e ON e.id=ce.enrollment_id
   WHERE ce.id=p_enrollment AND ce.person_id=actor_id AND ce.state='active'
     AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
     AND c.state='active' AND d.state='active' AND e.state='active'
     AND becomuna_auth.class_open_to_finish(c.id)
     AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
 ) THEN RAISE EXCEPTION 'study enrollment not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN actor_id;
END $function$;
CREATE OR REPLACE FUNCTION becomuna_auth.start_fixed_assessment(p_session uuid, p_digest text, p_admin uuid, p_enrollment uuid, p_attempt uuid, p_grant uuid DEFAULT NULL::uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE actor_id uuid; ce class_enrollments%ROWTYPE; ad assessment_administrations%ROWTYPE; av assessment_versions%ROWTYPE; next_attempt integer;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 SELECT * INTO ce FROM class_enrollments WHERE id=p_enrollment FOR UPDATE;
 SELECT * INTO ad FROM assessment_administrations WHERE id=p_admin FOR SHARE;
 SELECT * INTO av FROM assessment_versions WHERE id=ad.assessment_version_id;
 IF ce.person_id IS DISTINCT FROM actor_id OR ce.state<>'active' OR ce.class_id IS DISTINCT FROM ad.class_id
 THEN RAISE EXCEPTION 'assessment enrollment not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF EXISTS(SELECT 1 FROM assessment_attempts WHERE id=p_attempt AND administration_id=ad.id AND class_enrollment_id=ce.id AND access_grant_id IS NOT DISTINCT FROM p_grant) THEN RETURN p_attempt; END IF;
 IF NOT EXISTS(SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id JOIN enrollments e ON e.id=ce.enrollment_id
 WHERE c.id=ce.class_id AND c.state='active' AND d.state='active' AND e.state='active'
 AND becomuna_auth.class_open_to_finish(c.id)
 AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now()))
 OR ad.state<>'open' OR ad.opens_at>now() OR (ad.closes_at IS NOT NULL AND ad.closes_at<=now()) OR av.state<>'published'
 OR ad.track_policy_id IS NOT NULL OR ad.course_unit_id IS NOT NULL
 OR EXISTS(SELECT 1 FROM assessment_form_groups WHERE assessment_version_id=av.id)
 OR NOT EXISTS(SELECT 1 FROM assessment_version_items WHERE assessment_version_id=av.id)
 OR EXISTS(SELECT 1 FROM assessment_version_items vi JOIN item_versions iv ON iv.id=vi.item_version_id WHERE vi.assessment_version_id=av.id AND (iv.state<>'published' OR iv.max_points<0))
 THEN RAISE EXCEPTION 'fixed-form assessment unavailable' USING ERRCODE='check_violation'; END IF;
 IF ad.requires_access_grant<>(p_grant IS NOT NULL) OR (p_grant IS NOT NULL AND NOT EXISTS(
 SELECT 1 FROM assessment_access_grants ag WHERE ag.id=p_grant AND ag.administration_id=ad.id AND ag.class_enrollment_id=ce.id
 AND ag.revoked_at IS NULL AND ag.valid_from<=now() AND ag.valid_to>now()))
 THEN RAISE EXCEPTION 'assessment access grant required' USING ERRCODE='insufficient_privilege'; END IF;
 SELECT COALESCE(max(attempt_no),0)+1 INTO next_attempt FROM assessment_attempts WHERE administration_id=ad.id AND class_enrollment_id=ce.id;
 IF av.configuration ? 'max_attempts' AND next_attempt>(av.configuration->>'max_attempts')::integer
 THEN RAISE EXCEPTION 'assessment attempt limit reached' USING ERRCODE='check_violation'; END IF;
 INSERT INTO assessment_attempts(id,administration_id,class_enrollment_id,attempt_no,state,started_at,class_id,purpose,requires_access_grant,access_grant_id)
 VALUES(p_attempt,ad.id,ce.id,next_attempt,'started',clock_timestamp(),ce.class_id,ad.purpose,ad.requires_access_grant,p_grant);
 INSERT INTO assessment_attempt_items(id,attempt_id,item_version_id,position,max_points,version_item_id)
 SELECT gen_random_uuid(),p_attempt,iv.id,vi.position,iv.max_points,vi.id FROM assessment_version_items vi
 JOIN item_versions iv ON iv.id=vi.item_version_id WHERE vi.assessment_version_id=av.id;
 RETURN p_attempt;
END $function$;
CREATE OR REPLACE FUNCTION becomuna_auth.my_fixed_assessment_items(p_session uuid, p_digest text, p_attempt uuid, p_limit integer DEFAULT 50, p_after uuid DEFAULT NULL::uuid)
 RETURNS TABLE(item_id uuid, item_position integer, max_points numeric, prompt jsonb, response_revision integer, response jsonb)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE actor_id uuid; after_position integer;
BEGIN
 actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
 IF NOT EXISTS(
  SELECT 1 FROM assessment_attempts a
  JOIN class_enrollments ce ON ce.id=a.class_enrollment_id
  JOIN assessment_administrations ad ON ad.id=a.administration_id
  JOIN classes c ON c.id=ce.class_id
  JOIN deployments d ON d.id=ce.deployment_id
  JOIN enrollments e ON e.id=ce.enrollment_id
  WHERE a.id=p_attempt AND ce.person_id=actor_id AND ce.state='active'
    AND a.state='started' AND c.state='active' AND d.state='active' AND e.state='active'
    AND becomuna_auth.class_open_to_finish(c.id)
    AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
    AND ad.state='open' AND ad.opens_at<=now() AND (ad.closes_at IS NULL OR ad.closes_at>now())
    AND (NOT a.requires_access_grant OR EXISTS(
      SELECT 1 FROM assessment_access_grants g
      WHERE g.id=a.access_grant_id AND g.administration_id=ad.id
        AND g.class_enrollment_id=ce.id AND g.revoked_at IS NULL
        AND g.valid_from<=now() AND g.valid_to>now()
    ))
 ) THEN RAISE EXCEPTION 'assessment attempt not authorized' USING ERRCODE='insufficient_privilege'; END IF;
 IF p_after IS NOT NULL THEN
  SELECT ai.position INTO after_position FROM assessment_attempt_items ai
  WHERE ai.attempt_id=p_attempt AND ai.id=p_after;
  IF NOT FOUND THEN RAISE EXCEPTION 'assessment cursor not found' USING ERRCODE='no_data_found'; END IF;
 END IF;
 RETURN QUERY
  SELECT ai.id,ai.position,ai.max_points,iv.prompt,COALESCE(r.revision,0),r.response
  FROM assessment_attempt_items ai
  JOIN item_versions iv ON iv.id=ai.item_version_id
  LEFT JOIN LATERAL(
    SELECT ar.revision,ar.response FROM assessment_responses ar
    WHERE ar.attempt_id=p_attempt AND ar.attempt_item_id=ai.id
    ORDER BY ar.revision DESC LIMIT 1
  ) r ON true
  WHERE ai.attempt_id=p_attempt AND (p_after IS NULL OR ai.position>after_position)
  ORDER BY ai.position LIMIT LEAST(GREATEST(COALESCE(p_limit,50),1),101);
END $function$;
CREATE OR REPLACE FUNCTION becomuna_auth.class_message_active(p_class uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
 SELECT EXISTS(SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id
  JOIN operations o ON o.id=d.operation_id WHERE c.id=p_class AND c.state='active'
  AND d.state='active' AND o.status='active'
  AND becomuna_auth.class_open_to_write(c.id))
$function$;
CREATE OR REPLACE FUNCTION becomuna_auth.class_discussion_actor(p_session uuid, p_digest text, p_class uuid)
 RETURNS uuid
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
DECLARE actor_id uuid:=becomuna_auth.class_message_actor(p_session,p_digest,p_class);
BEGIN
 IF NOT becomuna_auth.class_discussion_teacher(p_class,actor_id) AND NOT EXISTS(
  SELECT 1 FROM class_enrollments ce JOIN enrollments e ON e.id=ce.enrollment_id
  WHERE ce.class_id=p_class AND ce.person_id=actor_id AND ce.state='active'
   AND ce.starts_at<=now() AND (ce.ends_at IS NULL OR ce.ends_at>now())
   AND e.state='active' AND e.starts_at<=now() AND (e.ends_at IS NULL OR e.ends_at>now())
 ) THEN RAISE EXCEPTION 'class discussion unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 IF NOT EXISTS(SELECT 1 FROM classes c JOIN deployments d ON d.id=c.deployment_id WHERE c.id=p_class
  AND c.state='active' AND d.state='active'
  AND becomuna_auth.class_open_to_write(c.id))
 THEN RAISE EXCEPTION 'class discussion unavailable' USING ERRCODE='insufficient_privilege'; END IF;
 RETURN actor_id;
END $function$;

-- 6. Reasons for an absence -----------------------------------------------------------

-- The reason is kept with the audit record. Only staff who may read or correct
-- the attendance of that learner in that session get it, not the learner or
-- family: it was written for the office.
CREATE FUNCTION becomuna_auth.session_absence_reasons(p_revisions uuid[]) RETURNS TABLE (revision_id uuid, reason text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public, pg_temp AS $$
  WITH named AS MATERIALIZED (
    SELECT a.id, sp.session_id, s.event_id, ce.id AS enrollment_id, ce.person_id, ce.operation_id, ce.deployment_id, ce.class_id
    FROM session_attendance a JOIN session_participants sp ON sp.id = a.participant_id
    JOIN class_sessions s ON s.id = sp.session_id JOIN class_enrollments ce ON ce.id = sp.class_enrollment_id
    WHERE a.id = ANY (p_revisions[1:200]) AND a.state IN ('absent', 'excused')
  )
  SELECT n.id, e.details->>'explanation' FROM named n
  JOIN audit_events e ON e.id = md5('session-attendance-verification:' || n.id::text)::uuid AND e.object_id = n.id
  WHERE becomuna_auth.require_workspace_operation(n.operation_id) = n.operation_id
    AND n.person_id <> becomuna_auth.actor() AND nullif(btrim(e.details->>'explanation'), '') IS NOT NULL
    AND (becomuna_auth.takes_session_attendance(n.session_id, n.enrollment_id)
      OR becomuna_auth.effective_grant(n.person_id, n.operation_id, n.deployment_id, n.class_id, 'read_attendance')
      OR becomuna_auth.has_role_permission(n.operation_id, n.deployment_id, n.class_id, 'write_attendance')
      OR EXISTS (SELECT 1 FROM resource_reservations rr JOIN spaces sp ON sp.id = rr.space_id
        WHERE rr.event_id = n.event_id AND rr.state IN ('confirmed', 'released')
          AND becomuna_auth.site_attendance_authorized(n.operation_id, sp.site_id, n.deployment_id, n.class_id, n.person_id, 'read_attendance')))
$$;

-- 7. A publisher offers its own course --------------------------------------------

-- An organization that owns a course can license it to others itself, for free.
-- It needed another organization to distribute it. A paid listing still does,
-- because the payouts divide each sale between a supplier and a distributor.
CREATE OR REPLACE FUNCTION becomuna_auth.propose_curriculum_distribution(p_session uuid, p_digest text, p_supplier uuid, p_distributor uuid, p_course_version uuid, p_offering_version uuid, p_price uuid, p_agreement uuid, p_mandate_end timestamp with time zone, p_license_end timestamp with time zone, p_revenue_agreement uuid)
 RETURNS TABLE(agreement_id uuid, state text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'pg_catalog', 'public', 'pg_temp'
AS $function$
#variable_conflict use_column
DECLARE
  actor_id uuid;
  da distribution_agreements%ROWTYPE;
  pr prices%ROWTYPE; terms_new jsonb; share_bps integer; manifest uuid;
  own boolean:=p_supplier=p_distributor;
BEGIN
  actor_id:=becomuna_auth.require_command_actor(p_session,p_digest);
  PERFORM becomuna_auth.require_marketplace_workspace(p_supplier);
  PERFORM becomuna_auth.require_curriculum_seller(p_supplier);
  IF p_supplier IS NULL OR p_distributor IS NULL
    OR p_agreement IS NULL THEN
    RAISE EXCEPTION 'invalid supplier or distributor' USING ERRCODE='check_violation';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('curriculum-mandate/'||p_agreement::text,0));
  SELECT * INTO da FROM distribution_agreements WHERE id=p_agreement FOR UPDATE;
  IF FOUND THEN
    IF da.offering_version_id IS DISTINCT FROM p_offering_version
      OR da.distributor_id IS DISTINCT FROM p_distributor OR da.valid_to IS DISTINCT FROM p_mandate_end
      OR da.curriculum_proposed_by IS DISTINCT FROM actor_id OR NOT da.terms @> jsonb_build_object(
        'supplierId',p_supplier,'courseVersionId',p_course_version,'priceId',p_price,
        'licenseValidTo',p_license_end,'revenueShareAgreementId',p_revenue_agreement) THEN
      RAISE EXCEPTION 'mandate payload conflict' USING ERRCODE='unique_violation';
    END IF;
    RETURN QUERY SELECT da.id,da.state;
    RETURN;
  END IF;
  IF (p_mandate_end IS NOT NULL AND p_mandate_end<=now())
    OR (p_license_end IS NOT NULL AND p_license_end<=now())
    OR (p_mandate_end IS NOT NULL AND (p_license_end IS NULL OR p_license_end>p_mandate_end))
    OR NOT EXISTS (SELECT 1 FROM organizations WHERE id=p_distributor AND status='active') THEN
    RAISE EXCEPTION 'invalid mandate validity' USING ERRCODE='check_violation';
  END IF;
  PERFORM cv.id FROM course_versions cv WHERE cv.id=p_course_version FOR SHARE;
  PERFORM ov.id FROM offering_versions ov WHERE ov.id=p_offering_version FOR SHARE;
  SELECT * INTO pr FROM prices WHERE id=p_price FOR SHARE;
  IF NOT becomuna_auth.curriculum_wholesale_product(p_course_version,p_offering_version,p_price,p_supplier) THEN
    RAISE EXCEPTION 'supplier product unavailable' USING ERRCODE='check_violation';
  END IF;
  IF own AND (pr.amount<>0 OR p_revenue_agreement IS NOT NULL) THEN
    RAISE EXCEPTION 'an own listing must be free' USING ERRCODE='check_violation';
  END IF;
  IF p_revenue_agreement IS NOT NULL THEN
    PERFORM r.id FROM revenue_share_agreements r JOIN relationships rel ON rel.id=r.relationship_id WHERE r.id=p_revenue_agreement FOR SHARE OF r,rel;
    share_bps:=becomuna_auth.curriculum_revenue_share_rate(p_revenue_agreement,p_supplier,p_distributor);
  END IF;
  IF (pr.amount>0 AND share_bps IS NULL) OR (p_revenue_agreement IS NOT NULL AND share_bps IS NULL) THEN
    RAISE EXCEPTION 'explicit supplier revenue-share terms required' USING ERRCODE='check_violation';
  END IF;
  terms_new:=jsonb_build_object('kind','curriculum_distribution_v1',
    'offeringVersionId',p_offering_version,'courseVersionId',p_course_version,
    'supplierId',p_supplier,'distributorId',p_distributor,'usage','organization_instruction',
    'audience','all_active_organizations','licenseValidTo',p_license_end,
    'priceId',pr.id,'unitAmount',pr.amount,'currency',pr.currency,
    'revenueShareAgreementId',p_revenue_agreement,'supplierShareBps',share_bps);
  INSERT INTO distribution_agreements(id,offering_version_id,distributor_id,valid_from,valid_to,terms,state,curriculum_proposed_by)
    VALUES(p_agreement,p_offering_version,p_distributor,now(),p_mandate_end,terms_new,'draft',actor_id);
  IF NOT own THEN
    RETURN QUERY SELECT p_agreement,'draft'::text;
    RETURN;
  END IF;
  -- Nobody else has to agree. By offering the course the publisher lets its
  -- files go with the license, which it may still end for each file.
  SELECT m.id INTO manifest FROM content_manifests m WHERE m.course_version_id=p_course_version AND m.published_at<=now()
    ORDER BY m.published_at DESC,m.id DESC LIMIT 1;
  IF EXISTS(SELECT 1 FROM content_manifest_items i JOIN assets a ON a.id=i.asset_id WHERE i.manifest_id=manifest AND (
    a.owner_id<>p_supplier OR NOT EXISTS(SELECT 1 FROM asset_rights_grants g WHERE g.asset_id=a.id AND g.grantee_id=p_supplier
      AND g.purpose='instruction' AND g.revoked_at IS NULL AND g.valid_from<=now() AND (g.valid_to IS NULL OR g.valid_to>now())))) THEN
    RAISE EXCEPTION 'asset distribution rights unavailable' USING ERRCODE='check_violation';
  END IF;
  INSERT INTO asset_rights_grants(id,asset_id,grantee_id,purpose,valid_from)
  SELECT gen_random_uuid(),x.asset_id,p_supplier,'distribution',now()
  FROM (SELECT DISTINCT i.asset_id FROM content_manifest_items i WHERE i.manifest_id=manifest) x
  WHERE NOT EXISTS(SELECT 1 FROM asset_rights_grants g WHERE g.asset_id=x.asset_id AND g.grantee_id=p_supplier
    AND g.purpose='distribution' AND g.revoked_at IS NULL AND (g.valid_to IS NULL OR g.valid_to>now()));
  UPDATE distribution_agreements SET state='active',curriculum_accepted_by=actor_id,curriculum_accepted_at=now()
    WHERE id=p_agreement;
  RETURN QUERY SELECT p_agreement,'active'::text;
END $function$;

-- 8. Prices are in dollars -----------------------------------------------------------
-- A price names a currency, and nothing that builds a database added one, so on
-- a database without test data no price could be set, not even a free one.
INSERT INTO currencies(id,code,minor_units)
VALUES ('f1000000-0000-4000-8000-000000000090','USD',2)
ON CONFLICT (code) DO NOTHING;

-- Privileges ------------------------------------------------------------------------

REVOKE ALL ON FUNCTION
  becomuna_auth.class_meeting_facts(uuid, boolean),
  becomuna_auth.award_version_time_zone(uuid),
  becomuna_auth.issue_awards_when_published(),
  becomuna_auth.class_open_to_finish(uuid),
  becomuna_auth.class_open_to_write(uuid)
FROM PUBLIC, becomuna_app;
REVOKE ALL ON FUNCTION
  becomuna_auth.class_meetings(uuid),
  becomuna_auth.deployment_class_meetings(uuid),
  becomuna_auth.public_program_classes(uuid),
  becomuna_auth.award_time_zones(uuid[], text),
  becomuna_auth.session_absence_reasons(uuid[])
FROM PUBLIC;
GRANT EXECUTE ON FUNCTION
  becomuna_auth.class_meetings(uuid),
  becomuna_auth.deployment_class_meetings(uuid),
  becomuna_auth.public_program_classes(uuid),
  becomuna_auth.award_time_zones(uuid[], text),
  becomuna_auth.session_absence_reasons(uuid[])
TO becomuna_app;
