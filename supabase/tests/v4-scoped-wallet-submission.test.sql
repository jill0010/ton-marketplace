-- Fixture uses only local CI PostgreSQL, never production.
DO $$ BEGIN
 IF NOT public.mainnet_s09_claim_wallet_submission('0:b9d578b2fa89205b5ef4a34c2563e6246f5661e0791740895c22d4052129d503','1',repeat('a',64),'0:'||repeat('1',64),10) THEN RAISE EXCEPTION 'legacy claim failed'; END IF;
END $$;
\ir ../operations/v4-scoped-wallet-submission.sql
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM public.mainnet_s09_settlement_attempts WHERE marketplace_raw='0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5' AND order_id='1') THEN RAISE EXCEPTION 'lost legacy history'; END IF;
 IF public.mainnet_claim_scoped_wallet_submission('0:b9d578b2fa89205b5ef4a34c2563e6246f5661e0791740895c22d4052129d503','0:cc3972b1f2910d4e03dfb0a249e6c13d08fc4cb32affb6b490b86cf635d8889f','1',repeat('b',64),'0:'||repeat('2',64),10,'0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5','1',repeat('a',64)) THEN RAISE EXCEPTION 'accepted unchanged seqno'; END IF;
 IF NOT public.mainnet_claim_scoped_wallet_submission('0:b9d578b2fa89205b5ef4a34c2563e6246f5661e0791740895c22d4052129d503','0:cc3972b1f2910d4e03dfb0a249e6c13d08fc4cb32affb6b490b86cf635d8889f','1',repeat('b',64),'0:'||repeat('2',64),11,'0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5','1',repeat('a',64)) THEN RAISE EXCEPTION 'cross-version claim failed'; END IF;
 IF public.mainnet_s09_claim_wallet_submission('0:b9d578b2fa89205b5ef4a34c2563e6246f5661e0791740895c22d4052129d503','2',repeat('c',64),'0:'||repeat('3',64),12,'1',repeat('b',64)) THEN RAISE EXCEPTION 'legacy rotated V4 slot'; END IF;
 IF public.mainnet_claim_scoped_wallet_submission('0:b9d578b2fa89205b5ef4a34c2563e6246f5661e0791740895c22d4052129d503','0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5','1',repeat('c',64),'0:'||repeat('3',64),12,'0:cc3972b1f2910d4e03dfb0a249e6c13d08fc4cb32affb6b490b86cf635d8889f','1',repeat('b',64)) THEN RAISE EXCEPTION 'duplicate V3 order'; END IF;
 IF (SELECT count(*) FROM public.mainnet_s09_settlement_attempts)<>2 THEN RAISE EXCEPTION 'wrong attempt count'; END IF;
 IF NOT public.mainnet_claim_scoped_wallet_submission('0:b9d578b2fa89205b5ef4a34c2563e6246f5661e0791740895c22d4052129d503','0:6de97f05e5fe954504066d512295ccc35db0edb91c6ab2d3f0bdd898791b14a5','2',repeat('c',64),'0:'||repeat('3',64),12,'0:cc3972b1f2910d4e03dfb0a249e6c13d08fc4cb32affb6b490b86cf635d8889f','1',repeat('b',64)) THEN RAISE EXCEPTION 'V3 resume failed'; END IF;
 IF has_function_privilege('anon','public.mainnet_claim_scoped_wallet_submission(text,text,text,text,text,bigint,text,text,text)','execute') THEN RAISE EXCEPTION 'anonymous execution'; END IF;
END $$;
