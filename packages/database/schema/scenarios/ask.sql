-- Ask: only a known adult may ask, one question at a time and nothing sent twice;
-- names of children are found; a turn from when children's details could be sent is
-- not history when they may not; settings are versioned and for platform
-- administrators only; nobody reads the tables directly. Fixtures roll back.
BEGIN;
CREATE FUNCTION pg_temp.k(n integer) RETURNS uuid LANGUAGE sql IMMUTABLE AS
  $$ SELECT ('f9400000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.same(got text, want text, why text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF got COLLATE "C" IS DISTINCT FROM want COLLATE "C" THEN RAISE EXCEPTION '%: expected "%", got "%"', why, want, got; END IF; END $$;
-- 10 an adult, 11 a child, 12 no birth date, 13 a platform administrator, 14 an adult contact, 15 the adult's child
INSERT INTO persons(id,given_name,family_name,preferred_name,status) VALUES
  (pg_temp.k(10),'Ada','Asker',NULL,'active'),(pg_temp.k(11),'Cleo','Minor',NULL,'active'),(pg_temp.k(12),'Una','Known',NULL,'active'),
  (pg_temp.k(13),'Pat','Platform',NULL,'active'),(pg_temp.k(14),'Gil','Grown',NULL,'active'),(pg_temp.k(15),'Wilhelmina','Asker','Billie','active');
INSERT INTO declared_birth_dates(person_id,birth_date) VALUES (pg_temp.k(10),'1980-01-01'),(pg_temp.k(11),current_date-3000),
  (pg_temp.k(13),'1980-01-01'),(pg_temp.k(14),'1980-01-01'),(pg_temp.k(15),current_date-3000);
INSERT INTO guardian_authorities(id,guardian_id,dependent_id,scope,verified_by,valid_from) VALUES (gen_random_uuid(),pg_temp.k(10),pg_temp.k(15),'{}',pg_temp.k(13),now()-interval '1 day');
INSERT INTO organizations(id,name,status) VALUES (pg_temp.k(1),'Asking platform','active');
INSERT INTO entity_refs(id,kind,organization_id) VALUES (pg_temp.k(61),'organization',pg_temp.k(1));
INSERT INTO role_assignments(id,person_id,role_id,scope_id,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(13),r.id,pg_temp.k(61),now()-interval '1 day' FROM roles r WHERE r.code='platform_operator';
INSERT INTO accounts(id,status) SELECT pg_temp.k(400+n),'active' FROM generate_series(10,14) n;
INSERT INTO account_person_grants(id,account_id,person_id,grant_kind,valid_from) SELECT pg_temp.k(500+n),pg_temp.k(400+n),pg_temp.k(n),'self',now()-interval '1 hour' FROM generate_series(10,14) n;
INSERT INTO auth_sessions(id,account_id,token_digest,expires_at,actor_person_id,self_grant_id,authenticated_at,last_activity_at,authentication_method)
  SELECT pg_temp.k(600+n),pg_temp.k(400+n),'fixture-ask-'||n,now()+interval '1 hour',pg_temp.k(n),pg_temp.k(500+n),now()-interval '1 minute',now(),'password' FROM generate_series(10,14) n;
INSERT INTO auth_session_contexts(id,session_id,account_id,represented_person_id,representation_grant_id,mode,grant_kind,valid_from)
  SELECT gen_random_uuid(),pg_temp.k(600+n),pg_temp.k(400+n),pg_temp.k(n),pg_temp.k(500+n),'self','self',now()-interval '1 minute' FROM generate_series(10,14) n;
CREATE FUNCTION pg_temp.am(who integer) RETURNS void LANGUAGE sql AS
  $$ SELECT set_config('becomuna.actor_person_id', pg_temp.k(who)::text, true) $$;
CREATE FUNCTION pg_temp.ask(who integer, turn integer, conversation integer, is_new boolean, words text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.am(who);
  RETURN (SELECT concat_ws(' ',r.reserved,r.provider,r.child_details) FROM becomuna_auth.reserve_ask_turn(
    pg_temp.k(600+who),'fixture-ask-'||who,pg_temp.k(turn),pg_temp.k(conversation),is_new,words) r);
EXCEPTION WHEN insufficient_privilege OR serialization_failure OR unique_violation THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.claim(turn integer, step text, provider text DEFAULT 'gloo') RETURNS text LANGUAGE sql AS $$
  SELECT becomuna_auth.claim_ask_dispatch(pg_temp.k(610),'fixture-ask-10',pg_temp.k(turn),step,'op-'||turn||step,repeat('b',64),provider,
    (SELECT t.model FROM ask_turns t WHERE t.id=pg_temp.k(turn)))::text $$;
CREATE FUNCTION pg_temp.sent(turn integer, step text) RETURNS void LANGUAGE sql AS $$
  SELECT becomuna_auth.settle_ask_dispatch(pg_temp.k(610),'fixture-ask-10',pg_temp.k(turn),step,'completed',NULL,'m',repeat('c',64),5,6) $$;
CREATE FUNCTION pg_temp.save(who integer, version integer, provider text, models jsonb, children boolean) RETURNS text LANGUAGE plpgsql AS $$
BEGIN
  PERFORM pg_temp.am(who);
  RETURN becomuna_auth.save_ask_settings(pg_temp.k(600+who),'fixture-ask-'||who,version,provider,models,children)::text;
EXCEPTION WHEN insufficient_privilege OR serialization_failure OR check_violation THEN RETURN SQLERRM; END $$;

SELECT pg_temp.same(pg_temp.ask(11,700,800,true,'Hello'),'Ask is for adults','a child');
SELECT pg_temp.same(pg_temp.ask(12,700,800,true,'Hello'),'Ask needs a birth date','no birth date');
SELECT pg_temp.same(pg_temp.ask(10,700,800,true,'What is next?'),'t gloo f','an adult with no organization');
SELECT pg_temp.same(pg_temp.ask(10,700,800,true,'What is next?'),'f gloo f','the same question again');
SELECT pg_temp.same(pg_temp.ask(10,700,800,true,'Another'),'payload conflict','the same request, other words');
SELECT pg_temp.same(pg_temp.ask(10,701,800,false,'And then?'),'Ask is already answering','a second at the same time');
SELECT pg_temp.same(pg_temp.ask(14,701,800,false,'Mine?'),'conversation not found','someone else''s conversation');
SELECT pg_temp.am(10);
SELECT pg_temp.same(pg_temp.claim(700,'answer'),'false','answered before understood');
SELECT pg_temp.same(pg_temp.claim(700,'understand','openai'),'false','not the reserved provider');
SELECT pg_temp.same(pg_temp.claim(700,'understand'),'true','sent once');
SELECT pg_temp.same(pg_temp.claim(700,'understand'),'false','never twice');
SELECT pg_temp.same(pg_temp.claim(700,'answer'),'false','the first is not settled');
SELECT pg_temp.sent(700,'understand');
SELECT pg_temp.same(pg_temp.claim(700,'answer'),'true','then the answer');
SELECT pg_temp.sent(700,'answer');
SELECT becomuna_auth.complete_ask_turn(pg_temp.k(610),'fixture-ask-10',pg_temp.k(700),'{"blocks":[]}');

-- Names of children are found; a known adult's and part of another word are not.
SELECT pg_temp.same(becomuna_auth.ask_texts_naming_a_child(pg_temp.k(610),'fixture-ask-10',
  ARRAY['How is Wilhelmina Asker?','and BILLIE''s class','Billiejean','Ada Asker','Gil Grown',NULL])::text,'{t,t,f,f,f,f}','who is named');
SELECT pg_temp.same((SELECT string_agg(x::text,',' ORDER BY x) FROM becomuna_auth.ask_known_adults(pg_temp.k(610),'fixture-ask-10',
  ARRAY[pg_temp.k(10),pg_temp.k(11),pg_temp.k(12),pg_temp.k(14),pg_temp.k(99)]) x),pg_temp.k(10)||','||pg_temp.k(14),'known adults');

-- Settings.
SELECT pg_temp.same(pg_temp.save(10,1,'gloo','{"gloo":"m"}',false),'Ask settings access denied','not an administrator');
SELECT pg_temp.same(pg_temp.save(13,1,'gemini','{"gloo":"m"}',false),'Ask settings are not valid','a provider without a model');
SELECT pg_temp.same(pg_temp.save(13,1,'gloo','{"gloo":"two words"}',false),'Ask settings are not valid','not a model');
SELECT pg_temp.same(pg_temp.save(13,1,'gemini','{"gloo":"m","gemini":"g"}',false),'2','a change');
SELECT pg_temp.same(pg_temp.save(13,1,'gemini','{"gloo":"m","gemini":"g"}',false),'2','the same change again');
SELECT pg_temp.same(pg_temp.save(13,1,'gloo','{"gloo":"m"}',false),'Ask settings revision conflict','a change to an old version');
SELECT pg_temp.same((SELECT details->'before'->>'provider'||' '||(details->'after'->>'provider') FROM audit_events
  WHERE action='ask_settings.changed' AND actor_id=pg_temp.k(13)),'gloo gemini','who changed what');
SELECT pg_temp.same((SELECT string_agg(s.provider||coalesce(s.changed_by,''),',' ORDER BY s.version) FROM becomuna_auth.read_ask_settings(pg_temp.k(613),'fixture-ask-13') s),
  'gloo,geminiPat Platform','both versions');

-- The next question uses them, and an earlier turn that may hold a child's details is not history.
SELECT pg_temp.same(pg_temp.ask(10,701,800,false,'And then?'),'t gemini f','the next question');
UPDATE ask_turns SET child_details=true WHERE id=pg_temp.k(700);
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.ask_history(pg_temp.k(610),'fixture-ask-10',pg_temp.k(701))),'0','history without children');
UPDATE ask_turns SET child_details=true WHERE id=pg_temp.k(701);
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.ask_history(pg_temp.k(610),'fixture-ask-10',pg_temp.k(701))),'1','history with children');
-- One left behind by a stopped server frees the person after six minutes and stays uncertain.
SELECT pg_temp.same(pg_temp.claim(701,'understand','gemini'),'true','sent');
UPDATE ask_turns SET created_at=now()-interval '7 minutes' WHERE id=pg_temp.k(701);
SELECT pg_temp.same(pg_temp.ask(10,702,801,true,'Again'),'t gemini f','after six minutes');
SELECT pg_temp.same((SELECT t.state||' '||d.state FROM ask_turns t JOIN ask_dispatches d ON d.turn_id=t.id WHERE t.id=pg_temp.k(701)),'uncertain uncertain','left behind');
-- Only the person who asked reads, marks or deletes.
DO $$ BEGIN PERFORM becomuna_auth.rate_ask_answer(pg_temp.k(610),'fixture-ask-10',pg_temp.k(702),'up',NULL,NULL); RAISE EXCEPTION 'rated without an answer';
  EXCEPTION WHEN check_violation THEN NULL; END $$;
DO $$ BEGIN PERFORM becomuna_auth.rate_ask_answer(pg_temp.k(610),'fixture-ask-10',pg_temp.k(700),'down',ARRAY['other'],NULL); RAISE EXCEPTION 'an unknown reason';
  EXCEPTION WHEN check_violation THEN NULL; END $$;
SELECT becomuna_auth.rate_ask_answer(pg_temp.k(610),'fixture-ask-10',pg_temp.k(700),'down',ARRAY['wrong'],' Not so ');
SELECT pg_temp.am(14);
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.read_ask_conversation(pg_temp.k(614),'fixture-ask-14',pg_temp.k(800))),'0','someone else reads');
DO $$ BEGIN PERFORM becomuna_auth.delete_ask_conversation(pg_temp.k(614),'fixture-ask-14',pg_temp.k(800)); RAISE EXCEPTION 'someone else deleted it';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
SELECT pg_temp.am(10);
SELECT pg_temp.same((SELECT string_agg(coalesce(r.rating||array_to_string(r.rating_reasons,'+')||r.rating_note,'-'),',') FROM becomuna_auth.read_ask_conversation(pg_temp.k(610),'fixture-ask-10',pg_temp.k(800)) r),'downwrongNot so,-','rated down');
SELECT becomuna_auth.rate_ask_answer(pg_temp.k(610),'fixture-ask-10',pg_temp.k(700),NULL,ARRAY['wrong'],'left over');
SELECT pg_temp.same((SELECT concat(t.rating,t.rated_at,t.rating_note,cardinality(t.rating_reasons)) FROM ask_turns t WHERE t.id=pg_temp.k(700)),'0','taken back');
-- The person follows the question being answered and stops it; nothing more is sent or kept.
SELECT pg_temp.same(becomuna_auth.note_ask_stage(pg_temp.k(610),'fixture-ask-10',pg_temp.k(702),'calendar')::text,'true','still wanted');
SELECT pg_temp.same((SELECT x.turn_id||x.stage FROM becomuna_auth.current_ask_turn(pg_temp.k(610),'fixture-ask-10') x),pg_temp.k(702)||'calendar','what is being done');
SELECT pg_temp.same(becomuna_auth.stop_ask_turn(pg_temp.k(610),'fixture-ask-10',pg_temp.k(702))::text,pg_temp.k(801)::text,'stopped');
SELECT pg_temp.same(becomuna_auth.note_ask_stage(pg_temp.k(610),'fixture-ask-10',pg_temp.k(702),'writing')::text,'false','no longer wanted');
SELECT pg_temp.same(pg_temp.claim(702,'understand','gemini'),'false','nothing more is sent');
SELECT becomuna_auth.complete_ask_turn(pg_temp.k(610),'fixture-ask-10',pg_temp.k(702),'{"blocks":[]}');
SELECT pg_temp.same((SELECT t.state||coalesce(t.answer::text,'') FROM ask_turns t WHERE t.id=pg_temp.k(702)),'stopped','a late answer is not kept');
SELECT pg_temp.same((SELECT count(*)::text FROM becomuna_auth.current_ask_turn(pg_temp.k(610),'fixture-ask-10')),'0','nothing is being answered');
SELECT becomuna_auth.delete_ask_conversation(pg_temp.k(610),'fixture-ask-10',pg_temp.k(800));
SELECT pg_temp.same((SELECT count(*)::text FROM ask_turns WHERE id IN (pg_temp.k(700),pg_temp.k(701))),'0','all of it is gone');

SET LOCAL ROLE becomuna_app;
DO $$ DECLARE t text; BEGIN
  FOREACH t IN ARRAY ARRAY['ask_settings','ask_conversations','ask_turns','ask_dispatches'] LOOP
    BEGIN EXECUTE 'SELECT 1 FROM '||t; RAISE EXCEPTION '% is readable', t; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  END LOOP;
END $$;
DO $$ BEGIN PERFORM becomuna_auth.known_adult(NULL); RAISE EXCEPTION 'the age check is callable'; EXCEPTION WHEN insufficient_privilege THEN NULL; END $$;
RESET ROLE;
ROLLBACK;
