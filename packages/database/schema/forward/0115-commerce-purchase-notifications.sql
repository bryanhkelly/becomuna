-- Commerce purchase notifications (WS-COMMERCE). The buyer of a personal
-- purchase is told in the product when access is granted and when a refund is
-- confirmed by the payment provider, and by email when the Commercial
-- ("purchases") email preference is on. Payloads carry identifiers only: no
-- amounts, offering titles or payment details.

CREATE FUNCTION becomuna_auth.notify_purchase_fulfilled()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_order uuid; v_buyer uuid;
BEGIN
  IF NEW.state<>'active' OR NEW.entitlement_id IS NULL THEN
    RETURN NEW;
  END IF;
  SELECT po.id,po.buyer_person_id INTO v_order,v_buyer
  FROM public.purchase_order_lines pl JOIN public.purchase_orders po ON po.id=pl.order_id
  WHERE pl.id=NEW.line_id;
  IF v_buyer IS NULL THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.notifications(id,person_id,kind,payload,state)
  VALUES(md5('purchase-fulfilled-notification:'||NEW.id::text)::uuid,v_buyer,'workflow',
    jsonb_build_object('event','purchase.fulfilled','orderId',v_order::text,
      'fulfillmentId',NEW.id::text),'unread')
  ON CONFLICT(id) DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_purchase_fulfilled AFTER INSERT ON public.purchase_fulfillments
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_purchase_fulfilled();

CREATE FUNCTION becomuna_auth.notify_purchase_refunded()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER
SET search_path=pg_catalog,public,pg_temp AS $$
DECLARE v_order uuid; v_buyer uuid;
BEGIN
  IF NEW.state<>'settled' OR (TG_OP='UPDATE' AND OLD.state='settled') THEN
    RETURN NEW;
  END IF;
  SELECT po.id,po.buyer_person_id INTO v_order,v_buyer
  FROM public.payments p
  JOIN public.invoice_lines l ON l.invoice_id=p.invoice_id
  JOIN public.financial_obligations o ON o.id=l.obligation_id
  JOIN public.purchase_order_lines pl ON o.reference='purchase-line:'||pl.id::text
  JOIN public.purchase_orders po ON po.id=pl.order_id
    AND o.issuer_id=po.seller_organization_id AND o.payer_person_id=po.buyer_person_id
  WHERE p.id=NEW.payment_id
  LIMIT 1;
  IF v_buyer IS NULL THEN
    RETURN NEW;
  END IF;
  INSERT INTO public.notifications(id,person_id,kind,payload,state)
  VALUES(md5('purchase-refunded-notification:'||NEW.id::text)::uuid,v_buyer,'workflow',
    jsonb_build_object('event','purchase.refunded','orderId',v_order::text,
      'refundId',NEW.id::text),'unread')
  ON CONFLICT(id) DO NOTHING;
  RETURN NEW;
END $$;
CREATE TRIGGER notify_purchase_refunded AFTER INSERT OR UPDATE OF state ON public.refunds
FOR EACH ROW EXECUTE FUNCTION becomuna_auth.notify_purchase_refunded();

REVOKE ALL ON FUNCTION becomuna_auth.notify_purchase_fulfilled(),
  becomuna_auth.notify_purchase_refunded() FROM PUBLIC;

-- Purchase notifications email under the "purchases" purpose. Both
-- functions keep every earlier branch unchanged.
CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_purpose(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'conference'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN 'conference'
    WHEN p_kind='workflow' AND p_payload->>'event'='calendar.event.changed' THEN 'conference'
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'communications'
    WHEN p_kind='workflow' AND p_payload->>'event' IN ('purchase.fulfilled','purchase.refunded') THEN 'purchases'
    WHEN p_kind='workflow' AND p_payload->>'event' IN (
      'attendance.excuse.reviewed','attendance.notice.acknowledged',
      'attendance.absence.recorded','enrollment.changed') THEN 'learning'
    WHEN p_kind='academic' AND p_payload->>'source' IN (
      'report_card','learning_credential','grade') THEN 'learning'
  END
$$;

CREATE OR REPLACE FUNCTION becomuna_auth.notification_email_title(p_kind text,p_payload jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog,pg_temp AS $$
  SELECT CASE
    WHEN p_kind='reminder' AND p_payload->>'source'='conference_booking' THEN 'Conference booked'
    WHEN p_kind='reminder' AND p_payload->>'source'='calendar_reminder' THEN CASE p_payload->>'context'
      WHEN 'appointment' THEN 'Upcoming appointment'
      WHEN 'class_session' THEN 'Upcoming class session' END
    WHEN p_kind='message' AND p_payload->>'source'='private_class_message' THEN 'New message'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.fulfilled' THEN 'Purchase complete'
    WHEN p_kind='workflow' AND p_payload->>'event'='purchase.refunded' THEN 'Refund issued'
    WHEN p_kind='workflow' THEN CASE p_payload->>'event'
      WHEN 'calendar.event.changed' THEN CASE p_payload->>'context'||'.'||(p_payload->>'change')
        WHEN 'appointment.rescheduled' THEN 'Appointment rescheduled'
        WHEN 'appointment.cancelled' THEN 'Appointment cancelled'
        WHEN 'class_session.rescheduled' THEN 'Class session rescheduled'
        WHEN 'class_session.cancelled' THEN 'Class session cancelled' END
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
