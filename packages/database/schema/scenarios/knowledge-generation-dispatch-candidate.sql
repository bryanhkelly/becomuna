-- Disposable-only candidate, not a numbered migration or production schema.
-- Test the transaction mechanics before shared migration allocation.
BEGIN;
CREATE TEMP TABLE generation_budget_candidate (
  id text PRIMARY KEY,
  limit_micros bigint NOT NULL CHECK (limit_micros >= 0),
  reserved_micros bigint NOT NULL DEFAULT 0 CHECK (reserved_micros >= 0),
  committed_micros bigint NOT NULL DEFAULT 0 CHECK (committed_micros >= 0)
);
CREATE TEMP TABLE generation_execution_candidate (
  operation_key text PRIMARY KEY,
  budget_id text NOT NULL REFERENCES generation_budget_candidate(id),
  request_digest text NOT NULL CHECK (request_digest ~ '^[a-f0-9]{64}$'),
  configuration_revision text NOT NULL,
  reserved_micros bigint NOT NULL CHECK (reserved_micros >= 0),
  state text NOT NULL CHECK (state IN ('reserved','submitted','uncertain','settled','cancelled')),
  revision integer NOT NULL DEFAULT 0,
  artifact_digest text CHECK (artifact_digest ~ '^[a-f0-9]{64}$'),
  actual_micros bigint CHECK (actual_micros >= 0)
);
CREATE FUNCTION pg_temp.reserve_generation(p_key text,p_budget text,p_digest text,p_config text,p_amount bigint)
RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  IF p_amount IS NULL OR p_amount < 0 THEN RETURN false; END IF;
  PERFORM 1 FROM generation_budget_candidate WHERE id=p_budget FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF EXISTS (SELECT 1 FROM generation_execution_candidate WHERE operation_key=p_key) THEN
    RETURN false;
  END IF;
  UPDATE generation_budget_candidate SET reserved_micros=reserved_micros+p_amount
  WHERE id=p_budget AND p_amount<=limit_micros-committed_micros-reserved_micros;
  IF NOT FOUND THEN RETURN false; END IF;
  INSERT INTO generation_execution_candidate(operation_key,budget_id,request_digest,configuration_revision,reserved_micros,state)
  VALUES(p_key,p_budget,p_digest,p_config,p_amount,'reserved');
  RETURN true;
END $$;
CREATE FUNCTION pg_temp.claim_generation(p_key text,p_digest text)
RETURNS SETOF generation_execution_candidate LANGUAGE sql AS $$
  UPDATE generation_execution_candidate SET state='submitted',revision=revision+1
  WHERE operation_key=p_key AND request_digest=p_digest AND state='reserved'
  RETURNING *;
$$;
CREATE FUNCTION pg_temp.record_generation(p_key text,p_digest text,p_config text,p_revision integer,p_artifact text)
RETURNS boolean LANGUAGE plpgsql AS $$
BEGIN
  UPDATE generation_execution_candidate SET
    state=CASE WHEN p_artifact IS NULL THEN 'uncertain' ELSE 'submitted' END,
    artifact_digest=p_artifact,revision=revision+1
  WHERE operation_key=p_key AND request_digest=p_digest
    AND configuration_revision=p_config AND revision=p_revision
    AND state='submitted' AND artifact_digest IS NULL;
  RETURN FOUND;
END $$;
CREATE FUNCTION pg_temp.settle_generation(p_key text,p_revision integer,p_actual bigint)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE v_budget text; v_execution generation_execution_candidate%ROWTYPE;
BEGIN
  IF p_actual IS NULL OR p_actual<0 THEN RETURN false; END IF;
  SELECT budget_id INTO v_budget FROM generation_execution_candidate WHERE operation_key=p_key;
  IF NOT FOUND THEN RETURN false; END IF;
  PERFORM 1 FROM generation_budget_candidate WHERE id=v_budget FOR UPDATE;
  SELECT * INTO v_execution FROM generation_execution_candidate WHERE operation_key=p_key FOR UPDATE;
  IF v_execution.revision<>p_revision OR v_execution.state NOT IN ('submitted','uncertain') THEN RETURN false; END IF;
  UPDATE generation_budget_candidate SET reserved_micros=reserved_micros-v_execution.reserved_micros,
    committed_micros=committed_micros+p_actual WHERE id=v_budget;
  UPDATE generation_execution_candidate SET state='settled',actual_micros=p_actual,revision=revision+1 WHERE operation_key=p_key;
  RETURN true;
END $$;
INSERT INTO generation_budget_candidate(id,limit_micros) VALUES('fixture',100);
DO $$
BEGIN
  IF NOT pg_temp.reserve_generation('one','fixture',repeat('a',64),'v1',80) THEN RAISE EXCEPTION 'reservation failed'; END IF;
  IF pg_temp.reserve_generation('two','fixture',repeat('b',64),'v1',21) THEN RAISE EXCEPTION 'budget exceeded'; END IF;
  IF (SELECT count(*) FROM pg_temp.claim_generation('one',repeat('b',64)))<>0 THEN RAISE EXCEPTION 'wrong digest'; END IF;
  IF (SELECT count(*) FROM pg_temp.claim_generation('one',repeat('a',64)))<>1 THEN RAISE EXCEPTION 'claim failed'; END IF;
  IF (SELECT count(*) FROM pg_temp.claim_generation('one',repeat('a',64)))<>0 THEN RAISE EXCEPTION 'duplicate claim'; END IF;
  IF NOT pg_temp.record_generation('one',repeat('a',64),'v1',1,NULL) THEN RAISE EXCEPTION 'uncertainty failed'; END IF;
  IF (SELECT reserved_micros FROM generation_budget_candidate WHERE id='fixture')<>80 THEN RAISE EXCEPTION 'reservation lost'; END IF;
  IF NOT pg_temp.settle_generation('one',2,110) THEN RAISE EXCEPTION 'settlement failed'; END IF;
  IF pg_temp.settle_generation('one',2,110) THEN RAISE EXCEPTION 'duplicate charge'; END IF;
  IF (SELECT committed_micros FROM generation_budget_candidate WHERE id='fixture')<>110 THEN RAISE EXCEPTION 'actual charge lost'; END IF;
  IF pg_temp.reserve_generation('three','fixture',repeat('c',64),'v1',1) THEN RAISE EXCEPTION 'overage allowed'; END IF;
END $$;
ROLLBACK;
