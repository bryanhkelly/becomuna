-- 0202: a safety report tells the people who must review it.
--
-- Until now a report waited in the safeguarding list until someone opened it.
-- Each person who may review reports for the operation now gets a notification
-- when one arrives, in the emergency class: always in the app, by email and on
-- subscribed browsers, whatever their quiet hours. It carries no name, category
-- or words from the report, only that there is one. The reporter and the person
-- the report is about are never told this way, even if they hold the
-- permission. When a report is taken up as a case, the notice is archived for
-- everyone who had it. Who may read a report is unchanged.

-- The people the intake readiness check counts, without the reporter and the
-- subject.
CREATE FUNCTION becomuna_auth.safeguarding_report_reviewers(
  p_operation uuid,p_reporter uuid,p_subject uuid
) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
  SELECT DISTINCT pe.id
  FROM public.entity_refs ref
  JOIN public.role_assignments ra ON becomuna_auth.scope_covers(ra.scope_id,ref.id)
  JOIN public.role_permissions rp ON rp.role_id=ra.role_id
  JOIN public.permissions perm ON perm.id=rp.permission_id AND perm.code='write_safeguarding'
  JOIN public.persons pe ON pe.id=ra.person_id AND pe.status='active'
  WHERE ref.kind='operation' AND ref.operation_id=p_operation
    AND ra.revoked_at IS NULL AND ra.valid_from<=now() AND (ra.valid_to IS NULL OR ra.valid_to>now())
    AND pe.id IS DISTINCT FROM p_reporter AND pe.id IS DISTINCT FROM p_subject
    AND EXISTS(SELECT 1 FROM public.account_person_grants g JOIN public.accounts a ON a.id=g.account_id
      WHERE g.person_id=pe.id AND g.grant_kind='self' AND g.revoked_at IS NULL
        AND g.valid_from<=now() AND (g.valid_to IS NULL OR g.valid_to>now()) AND a.status='active')
$$;

-- The report matters more than the notice: a failure here is logged and the
-- report is still kept.
CREATE FUNCTION becomuna_auth.notify_safeguarding_report_received()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_recipient uuid;
BEGIN
  FOR v_recipient IN
    SELECT becomuna_auth.safeguarding_report_reviewers(
      NEW.operation_id,NEW.reporter_id,(NEW.report->>'subjectId')::uuid)
  LOOP
    INSERT INTO public.notifications(id,person_id,kind,payload,state)
    VALUES(md5('safeguarding-report:'||NEW.id::text||':'||v_recipient::text)::uuid,v_recipient,'safety',
      jsonb_build_object('source','safeguarding_report','reportId',NEW.id::text,
        'operationId',NEW.operation_id::text),'unread')
    ON CONFLICT (id) DO NOTHING;
  END LOOP;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'safeguarding report % was kept, but its notice failed: %',NEW.id,SQLSTATE;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_safeguarding_report_received AFTER INSERT ON public.safeguarding_reports
FOR EACH ROW WHEN (NEW.case_id IS NULL)
EXECUTE FUNCTION becomuna_auth.notify_safeguarding_report_received();

CREATE FUNCTION becomuna_auth.archive_safeguarding_report_notice()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog,public,pg_temp AS $$
BEGIN
  UPDATE public.notifications n SET state='archived'
  WHERE n.kind='safety' AND n.payload->>'source'='safeguarding_report'
    AND n.payload->>'reportId'=NEW.id::text AND n.state<>'archived';
  RETURN NEW;
END $$;
CREATE TRIGGER archive_safeguarding_report_notice AFTER UPDATE OF case_id ON public.safeguarding_reports
FOR EACH ROW WHEN (OLD.case_id IS NULL AND NEW.case_id IS NOT NULL)
EXECUTE FUNCTION becomuna_auth.archive_safeguarding_report_notice();

REVOKE ALL ON FUNCTION becomuna_auth.safeguarding_report_reviewers(uuid,uuid,uuid),
  becomuna_auth.notify_safeguarding_report_received(),
  becomuna_auth.archive_safeguarding_report_notice() FROM PUBLIC;

-- Notification vocabulary (the SDK vocabulary must agree). As 0173 with the
-- safety report added. It has no email purpose because it cannot be turned off.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_class(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event' IN (
      'account.sign_in.new_device','account.sessions.revoked_by_administrator')
      THEN 'security'
    WHEN p_kind='academic' AND p_payload->>'source'='grade' THEN
      CASE WHEN p_payload->>'event'='missing' THEN 'action_required' ELSE 'activity' END
    WHEN p_kind='academic' AND p_payload->>'source' IN ('report_card','learning_credential')
      THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'transactional'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'action_required'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN 'action_required'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'activity'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'activity'
    WHEN p_kind='safety' AND p_payload->>'source'='organization_alert' THEN 'emergency'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' THEN 'emergency'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN 'action_required'
      WHEN 'attendance.absence.recorded' THEN 'action_required'
      WHEN 'attendance.excuse.reviewed' THEN 'transactional'
      WHEN 'attendance.notice.acknowledged' THEN 'transactional'
      WHEN 'enrollment.changed' THEN 'transactional'
      WHEN 'purchase.fulfilled' THEN 'transactional'
      WHEN 'purchase.refunded' THEN 'transactional'
      WHEN 'admission.application.submitted' THEN 'action_required'
      WHEN 'admission.decided' THEN 'transactional'
      WHEN 'admission.offer.responded' THEN 'action_required'
      WHEN 'admission.offer.changed' THEN 'transactional'
      WHEN 'admission.information.requested' THEN 'action_required'
      WHEN 'requirement.changed' THEN 'transactional'
      WHEN 'assessment.scorer.appointed' THEN 'action_required'
      WHEN 'assessment.access.granted' THEN 'action_required'
      END
  END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='other' AND p_payload->>'event'='account.sign_in.new_device' THEN 'New sign-in to your account'
    WHEN p_kind='other' AND p_payload->>'event'='account.sessions.revoked_by_administrator' THEN 'Signed out by an administrator'
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN CASE p_payload->>'context'
      WHEN 'appointment' THEN 'Upcoming appointment'
      WHEN 'class_session' THEN 'Upcoming class session'
      WHEN 'organization_event' THEN 'Upcoming event' END
    WHEN p_kind='reminder' AND p_payload->>'source'='assignment_due' THEN 'Assignment due tomorrow'
    WHEN p_kind='reminder' AND p_payload->>'source'='site_compliance' THEN CASE p_payload->>'stage'
      WHEN 'expiring' THEN 'Site document expiring soon'
      WHEN 'expired' THEN 'Site document expired' END
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'New message'
    WHEN p_kind='announcement' AND p_payload->>'source'='class_announcement' THEN 'New class announcement'
    WHEN p_kind='safety' AND p_payload->>'source'='organization_alert' THEN 'Urgent notice'
    WHEN p_kind='safety' AND p_payload->>'source'='safeguarding_report' THEN 'New safety report to review'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.fulfilled' THEN 'Purchase complete'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.refunded' THEN 'Refund issued'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN CASE p_payload->>'context'||'.'||(p_payload->>'change')
        WHEN 'appointment.rescheduled' THEN 'Appointment rescheduled'
        WHEN 'appointment.cancelled' THEN 'Appointment cancelled'
        WHEN 'class_session.rescheduled' THEN 'Class session rescheduled'
        WHEN 'class_session.cancelled' THEN 'Class session cancelled'
        WHEN 'organization_event.rescheduled' THEN 'Event rescheduled'
        WHEN 'organization_event.cancelled' THEN 'Event cancelled'
        WHEN 'organization_event.invited' THEN 'Event invitation' END
      WHEN 'attendance.excuse.reviewed' THEN CASE p_payload->>'decision'
        WHEN 'approved' THEN 'Absence excuse approved'
        WHEN 'denied' THEN 'Absence excuse declined' END
      WHEN 'attendance.notice.acknowledged' THEN 'Absence notice acknowledged'
      WHEN 'attendance.absence.recorded' THEN 'Absence recorded'
      WHEN 'enrollment.changed' THEN CASE p_payload->>'state'
        WHEN 'active' THEN 'Enrollment confirmed'
        WHEN 'withdrawn' THEN 'Enrollment withdrawn'
        WHEN 'transferred' THEN 'Enrollment transferred'
        WHEN 'completed' THEN 'Enrollment completed'
        WHEN 'cancelled' THEN 'Enrollment cancelled' END
      WHEN 'admission.application.submitted' THEN 'New application to review'
      WHEN 'admission.decided' THEN 'Admission decision'
      WHEN 'admission.offer.responded' THEN CASE p_payload->>'state'
        WHEN 'accepted' THEN 'Admission offer accepted'
        WHEN 'declined' THEN 'Admission offer declined' END
      WHEN 'admission.offer.changed' THEN CASE p_payload->>'state'
        WHEN 'expired' THEN 'Admission offer expired'
        WHEN 'withdrawn' THEN 'Admission offer withdrawn' END
      WHEN 'admission.information.requested' THEN 'More information needed for an application'
      WHEN 'requirement.changed' THEN CASE p_payload->>'state'
        WHEN 'satisfied' THEN 'Program requirement met'
        WHEN 'waived' THEN 'Program requirement waived'
        WHEN 'cancelled' THEN 'Program requirement removed'
        WHEN 'expired' THEN 'Program requirement expired' END
      WHEN 'assessment.scorer.appointed' THEN 'You were asked to score an assessment'
      WHEN 'assessment.access.granted' THEN 'An assessment is open to you'
      END
    WHEN p_kind='academic' THEN CASE p_payload->>'source'
      WHEN 'report_card' THEN CASE p_payload->>'event'
        WHEN 'published' THEN 'Report card published'
        WHEN 'corrected' THEN 'Report card corrected' END
      WHEN 'learning_credential' THEN CASE p_payload->>'event'
        WHEN 'issued' THEN 'Credential issued'
        WHEN 'reissued' THEN 'Credential replaced'
        WHEN 'revoked' THEN 'Credential revoked' END
      WHEN 'grade' THEN CASE p_payload->>'event'
        WHEN 'feedback' THEN 'New feedback'
        WHEN 'missing' THEN 'Missing work'
        WHEN 'corrected' THEN 'Grade updated'
        WHEN 'released' THEN CASE WHEN p_payload->>'hasFeedback'='true'
          THEN 'Grade and feedback released' ELSE 'Grade released' END
        END
      END
  END
$$;
