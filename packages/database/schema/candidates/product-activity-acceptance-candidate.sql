-- Candidate acceptance only: run after canonical schema, core fixture and
-- forward migration 0108-product-activity on an approved disposable database.
BEGIN;
INSERT INTO accounts(id,status) VALUES ('b9000000-0000-4000-8000-000000000001','active');
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from)
VALUES ('b9000000-0000-4000-8000-000000000002','b9000000-0000-4000-8000-000000000001',
  '00000000-0000-4000-8000-00000000000b','self',now()-interval '2 minutes');
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,
  authenticated_at,last_activity_at,authentication_method)
VALUES ('b9000000-0000-4000-8000-000000000003','b9000000-0000-4000-8000-000000000001',
  repeat('a',64),now()+interval '1 hour','00000000-0000-4000-8000-00000000000b',
  'b9000000-0000-4000-8000-000000000002',now()-interval '1 minute',now()-interval '1 minute','password');
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
VALUES ('b9000000-0000-4000-8000-000000000004','b9000000-0000-4000-8000-000000000003',
  'b9000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-00000000000b',
  'b9000000-0000-4000-8000-000000000002','self','self',now()-interval '1 minute');
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
DO $$
DECLARE
  s constant uuid := 'b9000000-0000-4000-8000-000000000003';
  g constant uuid := 'b9000000-0000-4000-8000-000000000002';
  c constant uuid := 'b9000000-0000-4000-8000-000000000005';
  e constant uuid := 'b9000000-0000-4000-8000-000000000006';
  a uuid;
  b uuid;
BEGIN
  IF has_table_privilege(current_user,'public.product_activity_events','SELECT')
     OR has_table_privilege(current_user,'public.product_activity_events','INSERT') THEN
    RAISE EXCEPTION 'raw access granted';
  END IF;
  a := becomuna_auth.record_product_activity(s,repeat('a',64),g,c,e,'action','me.activity','me.activity.next');
  b := becomuna_auth.record_product_activity(s,repeat('a',64),g,c,e,'action','me.activity','me.activity.next');
  IF a IS NULL OR a IS DISTINCT FROM b THEN RAISE EXCEPTION 'retry was not idempotent'; END IF;
  IF (SELECT count(*) FROM becomuna_auth.read_current_product_activity(repeat('a',64),50)) <> 1
    THEN RAISE EXCEPTION 'readback did not contain exactly one event'; END IF;
  BEGIN
    PERFORM becomuna_auth.record_product_activity(s,repeat('a',64),g,c,e,'action','me.activity','me.activity.previous');
    RAISE EXCEPTION 'changed replay accepted';
  EXCEPTION WHEN unique_violation THEN NULL; END;
  BEGIN
    PERFORM becomuna_auth.record_product_activity(s,repeat('b',64),g,c,e,'action','me.activity','me.activity.next');
    RAISE EXCEPTION 'wrong credential accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM becomuna_auth.record_product_activity(s,repeat('a',64),e,c,e,'action','me.activity','me.activity.next');
    RAISE EXCEPTION 'wrong grant accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM becomuna_auth.record_product_activity(s,repeat('a',64),g,c,
      gen_random_uuid(),'page_view','restricted.surface',NULL);
    RAISE EXCEPTION 'unclassified page accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('becomuna.actor_person_id','00000000-0000-4000-8000-000000000014',true);
  BEGIN
    PERFORM * FROM becomuna_auth.read_current_product_activity(repeat('a',64),50);
    RAISE EXCEPTION 'cross-actor read accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
UPDATE auth_sessions SET revoked_at=now() WHERE id='b9000000-0000-4000-8000-000000000003';
SET LOCAL ROLE becomuna_app;
SELECT set_config('becomuna.actor_person_id','00000000-0000-4000-8000-00000000000b',true);
DO $$ BEGIN
  BEGIN
    PERFORM * FROM becomuna_auth.read_current_product_activity(repeat('a',64),50);
    RAISE EXCEPTION 'revoked session accepted';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;
