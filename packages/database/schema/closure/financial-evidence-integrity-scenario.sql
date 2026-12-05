-- Disposable fixture based on core.sql's existing synthetic USD 40 payment.
DO $test$
DECLARE p uuid:='00000000-0000-4000-8000-000000000032';
 inv uuid:='00000000-0000-4000-8000-000000000030';
 line uuid:='00000000-0000-4000-8000-000000000031';
 original uuid:='00000000-0000-4000-8000-000000000034';
 refund uuid:='040b0000-0000-4000-8000-000000000521';
 event_id uuid:='040b0000-0000-4000-8000-000000000522';
 refund_event uuid:='040b0000-0000-4000-8000-000000000523';
 refund_allocation uuid:='040b0000-0000-4000-8000-000000000524';
 actor uuid:='00000000-0000-4000-8000-00000000000c';
BEGIN
 BEGIN
 UPDATE payments SET amount=41 WHERE id=p;
 RAISE EXCEPTION 'settled payment amount changed';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'settled financial fact is immutable; record a separate correction' THEN RAISE; END IF; END;
 BEGIN
 UPDATE payment_line_allocations SET amount=39 WHERE id=original;
 RAISE EXCEPTION 'original allocation changed';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'issued evidence is immutable; append a revision' THEN RAISE; END IF; END;
 BEGIN
 INSERT INTO payment_provider_events(id,provider,provider_account,external_event_id,payment_id,verified_at,event_kind,payload_digest,state)
 VALUES(event_id,'card','foreign-account','closure-payment-event',p,now(),'payment.settled',repeat('a',64),'applied');
 RAISE EXCEPTION 'foreign provider account accepted';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'provider evidence account mismatch' THEN RAISE; END IF; END;
 INSERT INTO payment_provider_events(id,provider,provider_account,external_event_id,payment_id,verified_at,event_kind,payload_digest,state)
 VALUES(event_id,'card','harbor','closure-payment-event',p,now(),'payment.settled',repeat('a',64),'received');
 UPDATE payment_provider_events SET state='applied' WHERE id=event_id;
 BEGIN
 UPDATE payment_provider_events SET payload_digest=repeat('b',64) WHERE id=event_id;
 RAISE EXCEPTION 'applied provider evidence changed';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'applied provider evidence is immutable' THEN RAISE; END IF; END;
 INSERT INTO refunds(id,payment_id,external_id,amount,state,occurred_at) VALUES(refund,p,'closure-refund',10,'pending',now());
 UPDATE refunds SET state='settled' WHERE id=refund;
 BEGIN
 UPDATE refunds SET amount=11 WHERE id=refund;
 RAISE EXCEPTION 'settled refund changed';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'settled financial fact is immutable; record a separate correction' THEN RAISE; END IF; END;
 BEGIN
 INSERT INTO payment_provider_events(id,provider,provider_account,external_event_id,refund_id,verified_at,event_kind,payload_digest,state)
 VALUES(refund_event,'foreign-provider','harbor','closure-refund-event',refund,now(),'refund.settled',repeat('a',64),'applied');
 RAISE EXCEPTION 'foreign refund provider accepted';
 EXCEPTION WHEN check_violation THEN IF SQLERRM<>'provider evidence account mismatch' THEN RAISE; END IF; END;
 INSERT INTO payment_provider_events(id,provider,provider_account,external_event_id,refund_id,verified_at,event_kind,payload_digest,state)
 VALUES(refund_event,'card','harbor','closure-refund-event',refund,now(),'refund.settled',repeat('a',64),'applied');
 INSERT INTO payment_line_allocations(id,payment_id,refund_id,invoice_id,invoice_line_id,currency,amount,allocated_at,allocated_by,request_key)
 VALUES(refund_allocation,p,refund,inv,line,'USD',10,now(),actor,'040b0000-0000-4000-8000-000000000525');
 IF (SELECT amount FROM payment_line_allocations WHERE id=original)<>40 THEN RAISE EXCEPTION 'original payment allocation not preserved'; END IF;
 IF NOT EXISTS(SELECT 1 FROM invoice_line_balance(line) WHERE allocated=30 AND outstanding=10) THEN RAISE EXCEPTION 'refund balance mismatch'; END IF;
END $test$;
