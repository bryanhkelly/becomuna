-- Registrar cancellation of open admission information requests.
-- Allocate with 0085 learner requirement reconciliation.

CREATE OR REPLACE FUNCTION becomuna_auth.cancel_admission_application_information_request(
  p_session uuid, p_digest text, p_request uuid
) RETURNS TABLE (application_id uuid, request_id uuid, application_state text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
#variable_conflict use_column

DECLARE
  actor_id uuid;
  row_i admission_application_review_items%ROWTYPE;
  app applications%ROWTYPE;
  dep deployments%ROWTYPE;
BEGIN
  SELECT * INTO row_i FROM admission_application_review_items WHERE id = p_request FOR UPDATE;
  SELECT * INTO app FROM applications WHERE id = row_i.application_id;
  SELECT * INTO dep FROM deployments WHERE id = app.deployment_id;
  IF row_i.id IS NULL OR row_i.item_kind <> 'information_request'
    OR row_i.state <> 'open' OR app.id IS NULL
  THEN
    RAISE EXCEPTION 'information request is unavailable' USING ERRCODE = 'check_violation';
  END IF;
  actor_id := becomuna_auth.require_operation_actor(
    p_session, p_digest, dep.operation_id, dep.id, NULL, 'write_enrollment');
  UPDATE admission_application_review_items
  SET state = 'cancelled'
  WHERE id = row_i.id AND state = 'open';
  RETURN QUERY SELECT app.id, row_i.id, (SELECT state FROM applications WHERE id = app.id);
END $$;

REVOKE ALL ON FUNCTION becomuna_auth.cancel_admission_application_information_request(
  uuid,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION becomuna_auth.cancel_admission_application_information_request(
  uuid,text,uuid) TO becomuna_app;