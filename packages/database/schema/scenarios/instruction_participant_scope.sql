-- 0064: a session participant resolves to exactly one workspace scope,
-- whether its session has no delivery run (live or onsite attendance) or
-- several runs. Builds on core.sql and facilitated_integrity.sql.
BEGIN;
INSERT INTO calendar_events(id,calendar_id,title,kind,starts_at,ends_at,state)
VALUES('00000000-0000-4000-8000-0000000016a1','00000000-0000-4000-8000-000000000090','Run-less live session',
  'instruction','2026-06-09 16:00:00+00','2026-06-09 17:00:00+00','scheduled');
INSERT INTO class_sessions(id,class_id,delivery_mode,event_id,state,actual_start)
VALUES('00000000-0000-4000-8000-0000000016a2','00000000-0000-4000-8000-000000000010','online_live',
  '00000000-0000-4000-8000-0000000016a1','in_progress','2026-06-09 16:00:00+00');
INSERT INTO session_participants(id,session_id,class_enrollment_id)
VALUES('00000000-0000-4000-8000-0000000016a3','00000000-0000-4000-8000-0000000016a2',
  '00000000-0000-4000-8000-000000000012');
DO $$
DECLARE v_count integer; v_operation uuid;
BEGIN
  SELECT count(*), min(operation_id::text)::uuid INTO v_count, v_operation
  FROM becomuna_auth.instruction_resource_scope('participant','00000000-0000-4000-8000-0000000016a3');
  IF EXISTS(SELECT 1 FROM session_delivery_runs WHERE session_id='00000000-0000-4000-8000-0000000016a2') THEN
    RAISE EXCEPTION 'fixture session unexpectedly has a delivery run';
  END IF;
  IF v_count<>1 OR v_operation IS DISTINCT FROM '00000000-0000-4000-8000-000000000004' THEN
    RAISE EXCEPTION 'run-less participant scope: % rows, operation %', v_count, v_operation;
  END IF;
END $$;
INSERT INTO session_delivery_runs(id,session_id,delivery_mode,facilitator_id,state,started_at,ended_at)
VALUES('00000000-0000-4000-8000-0000000016a0','00000000-0000-4000-8000-00000000130d','facilitated',
  '00000000-0000-4000-8000-00000000000c','ended','2026-06-06 12:10:00+00','2026-06-06 12:20:00+00');
DO $$
BEGIN
  IF (SELECT count(*) FROM session_delivery_runs WHERE session_id='00000000-0000-4000-8000-00000000130d')<2 THEN
    RAISE EXCEPTION 'fixture session needs several delivery runs';
  END IF;
  IF (SELECT count(*) FROM becomuna_auth.instruction_resource_scope('participant','00000000-0000-4000-8000-000000001310'))<>1 THEN
    RAISE EXCEPTION 'multi-run participant scope is not exactly one row';
  END IF;
  IF EXISTS(SELECT 1 FROM becomuna_auth.instruction_resource_scope('participant','00000000-0000-4000-8000-0000000016ff')) THEN
    RAISE EXCEPTION 'unknown participant resolved a scope';
  END IF;
END $$;
ROLLBACK;
