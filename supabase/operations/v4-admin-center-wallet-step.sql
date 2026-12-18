BEGIN;
-- Additive, dormant candidate. Existing native AAL2 is still required.
-- "observe" verifies real signatures without changing any operation gate.
-- "wallet" replaces only the recent-TOTP check in the existing fast workspace.
CREATE TABLE v4_ops_private.wallet_step_policy(singleton boolean PRIMARY KEY DEFAULT true CHECK(singleton),mode text NOT NULL DEFAULT 'disabled' CHECK(mode IN ('disabled','observe','wallet')));
INSERT INTO v4_ops_private.wallet_step_policy DEFAULT VALUES;
CREATE TABLE v4_ops_private.wallet_step_challenges(
 session_id uuid PRIMARY KEY, actor uuid NOT NULL,wallet text NOT NULL,revision bigint NOT NULL,nonce text NOT NULL UNIQUE CHECK(nonce ~ '^[0-9a-f]{64}$'),
 issued_at timestamptz NOT NULL,expires_at timestamptz NOT NULL,mode text NOT NULL CHECK(mode IN ('observe','wallet')));
CREATE TABLE v4_ops_private.wallet_step_receipts(
 session_id uuid PRIMARY KEY,actor uuid NOT NULL,wallet text NOT NULL,revision bigint NOT NULL,verified_at timestamptz NOT NULL,mode text NOT NULL CHECK(mode IN ('observe','wallet')));
ALTER TABLE v4_ops_private.wallet_step_policy ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.wallet_step_challenges ENABLE ROW LEVEL SECURITY;
ALTER TABLE v4_ops_private.wallet_step_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.wallet_step_policy,v4_ops_private.wallet_step_challenges,v4_ops_private.wallet_step_receipts FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION v4_ops_private.wallet_step_text(p_nonce text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path='' AS $fn$
 SELECT 'Freegment Admin Center - verify sensitive operations (5 minutes). No transfer. / 验证后台敏感操作（5分钟），不转账。 Challenge: '||p_nonce
$fn$;
CREATE FUNCTION public.v4_ops_wallet_step_status() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid;m v4_ops_private.members;mode_now text; until_at timestamptz;
BEGIN
 sid:=v4_ops_private.formal_session();
 m:=v4_ops_private.member_for_basic_session();
 SELECT mode INTO mode_now FROM v4_ops_private.wallet_step_policy WHERE singleton;
 IF NOT EXISTS(SELECT 1 FROM v4_ops_private.fast_sessions f WHERE f.session_id=sid AND f.actor=auth.uid() AND f.wallet=m.wallet AND f.revision=m.revision) THEN mode_now:='disabled';END IF;
 SELECT verified_at+interval '5 minutes' INTO until_at FROM v4_ops_private.wallet_step_receipts r WHERE r.session_id=sid AND r.actor=auth.uid() AND r.wallet=m.wallet AND r.revision=m.revision AND r.mode=mode_now AND r.verified_at BETWEEN clock_timestamp()-interval '5 minutes' AND clock_timestamp();
 RETURN jsonb_build_object('mode',mode_now,'verified',mode_now<>'disabled' AND until_at IS NOT NULL,'expires_at',until_at);
END $fn$;
CREATE FUNCTION public.v4_ops_wallet_step_challenge() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid;m v4_ops_private.members;n text;t timestamptz;mode_now text;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 sid:=v4_ops_private.formal_session();m:=v4_ops_private.member_for_basic_session();
 SELECT mode INTO mode_now FROM v4_ops_private.wallet_step_policy WHERE singleton;
 IF mode_now='disabled' OR NOT EXISTS(SELECT 1 FROM v4_ops_private.fast_sessions f WHERE f.session_id=sid AND f.actor=auth.uid() AND f.wallet=m.wallet AND f.revision=m.revision) THEN RAISE EXCEPTION 'ADMIN_WALLET_STEP_DISABLED' USING ERRCODE='42501';END IF;
 IF EXISTS(SELECT 1 FROM v4_ops_private.wallet_step_challenges WHERE session_id=sid AND issued_at>clock_timestamp()-interval '5 seconds') THEN RAISE EXCEPTION 'ADMIN_WALLET_STEP_RATE_LIMIT';END IF;
 DELETE FROM v4_ops_private.wallet_step_challenges WHERE expires_at<=clock_timestamp();
 DELETE FROM v4_ops_private.wallet_step_receipts WHERE verified_at<=clock_timestamp()-interval '5 minutes' OR session_id=sid;
 n:=replace(gen_random_uuid()::text,'-','')||replace(gen_random_uuid()::text,'-','');t:=clock_timestamp();
 INSERT INTO v4_ops_private.wallet_step_challenges(session_id,actor,wallet,revision,nonce,issued_at,expires_at,mode) VALUES(sid,auth.uid(),m.wallet,m.revision,n,t,t+interval '3 minutes',mode_now)
 ON CONFLICT(session_id) DO UPDATE SET actor=excluded.actor,wallet=excluded.wallet,revision=excluded.revision,nonce=excluded.nonce,issued_at=excluded.issued_at,expires_at=excluded.expires_at,mode=excluded.mode;
 RETURN jsonb_build_object('nonce',n,'wallet',m.wallet,'text',v4_ops_private.wallet_step_text(n));
END $fn$;
CREATE FUNCTION public.v4_ops_wallet_step_context(p_nonce text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE sid uuid;m v4_ops_private.members;c v4_ops_private.wallet_step_challenges;
BEGIN
 sid:=v4_ops_private.formal_session();m:=v4_ops_private.member_for_basic_session();
 IF (SELECT mode FROM v4_ops_private.wallet_step_policy WHERE singleton)='disabled' THEN RAISE EXCEPTION 'ADMIN_WALLET_STEP_DISABLED' USING ERRCODE='42501';END IF;
 SELECT * INTO c FROM v4_ops_private.wallet_step_challenges WHERE session_id=sid AND actor=auth.uid() AND wallet=m.wallet AND revision=m.revision AND nonce=p_nonce AND expires_at>clock_timestamp() AND mode=(SELECT mode FROM v4_ops_private.wallet_step_policy WHERE singleton);
 IF NOT FOUND THEN RAISE EXCEPTION 'ADMIN_WALLET_STEP_INVALID' USING ERRCODE='42501';END IF;
 RETURN jsonb_build_object('actor',c.actor,'session',c.session_id,'wallet',c.wallet,'text',v4_ops_private.wallet_step_text(c.nonce),'issued_at',floor(extract(epoch FROM c.issued_at)));
END $fn$;
CREATE FUNCTION public.v4_ops_wallet_step_consume(p_actor uuid,p_session uuid,p_nonce text,p_wallet text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE c v4_ops_private.wallet_step_challenges;
BEGIN
 PERFORM pg_advisory_xact_lock(481027);
 PERFORM 1 FROM auth.sessions a WHERE a.id=p_session AND a.user_id=p_actor FOR SHARE;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM auth.sessions a WHERE a.id=p_session AND a.user_id=p_actor AND (a.not_after IS NULL OR a.not_after>clock_timestamp())) THEN RETURN false;END IF;
 PERFORM 1 FROM v4_ops_private.wallet_step_policy WHERE singleton AND mode IN ('observe','wallet') FOR SHARE;
 IF NOT FOUND THEN RETURN false;END IF;
 PERFORM 1 FROM v4_ops_private.fast_session_policy WHERE singleton AND enabled FOR SHARE;
 IF NOT FOUND THEN RETURN false;END IF;
 DELETE FROM v4_ops_private.wallet_step_challenges WHERE session_id=p_session AND actor=p_actor AND nonce=p_nonce AND wallet=p_wallet AND expires_at>clock_timestamp() AND mode=(SELECT mode FROM v4_ops_private.wallet_step_policy WHERE singleton) RETURNING * INTO c;
 IF NOT FOUND THEN RETURN false;END IF;
 PERFORM 1 FROM v4_ops_private.fast_sessions f JOIN v4_ops_private.sessions s ON s.session_id=f.session_id AND s.actor=f.actor AND s.wallet=f.wallet AND s.revision=f.revision JOIN v4_ops_private.members m ON m.wallet=f.wallet AND m.actor=f.actor AND m.revision=f.revision WHERE f.session_id=c.session_id AND f.actor=c.actor AND f.wallet=c.wallet AND f.revision=c.revision AND m.active FOR SHARE OF f,s,m;
 IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM auth.sessions a JOIN v4_ops_private.fast_sessions f ON f.session_id=a.id AND f.actor=a.user_id JOIN v4_ops_private.sessions s ON s.session_id=f.session_id AND s.actor=f.actor AND s.wallet=f.wallet AND s.revision=f.revision JOIN v4_ops_private.members m ON m.wallet=f.wallet AND m.actor=f.actor AND m.revision=f.revision WHERE a.id=c.session_id AND a.user_id=c.actor AND (a.not_after IS NULL OR a.not_after>clock_timestamp()) AND f.wallet=c.wallet AND f.revision=c.revision AND f.hard_expires_at>clock_timestamp() AND f.last_active_at+interval '30 minutes'>clock_timestamp() AND m.active AND (m.expires_at IS NULL OR m.expires_at>clock_timestamp()) AND c.expires_at>clock_timestamp()) THEN RETURN false;END IF;
 INSERT INTO v4_ops_private.wallet_step_receipts(session_id,actor,wallet,revision,verified_at,mode) VALUES(c.session_id,c.actor,c.wallet,c.revision,clock_timestamp(),c.mode) ON CONFLICT(session_id) DO UPDATE SET actor=excluded.actor,wallet=excluded.wallet,revision=excluded.revision,verified_at=excluded.verified_at,mode=excluded.mode;
 PERFORM v4_ops_private.log(c.wallet,'wallet_sensitive_confirmation','session');
 RETURN true;
END $fn$;
CREATE OR REPLACE FUNCTION v4_ops_private.member_for_session() RETURNS v4_ops_private.members
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $fn$
DECLARE m v4_ops_private.members;sid uuid;mode_now text;
BEGIN
 m:=v4_ops_private.member_for_basic_session();sid:=v4_ops_private.formal_session();
 IF EXISTS(SELECT 1 FROM v4_ops_private.fast_sessions WHERE session_id=sid) THEN
  SELECT mode INTO mode_now FROM v4_ops_private.wallet_step_policy WHERE singleton FOR SHARE;
  IF mode_now='wallet' THEN
   PERFORM 1 FROM v4_ops_private.wallet_step_receipts r WHERE r.session_id=sid AND r.actor=auth.uid() AND r.wallet=m.wallet AND r.revision=m.revision AND r.mode='wallet' FOR SHARE;
   IF NOT FOUND OR NOT EXISTS(SELECT 1 FROM v4_ops_private.wallet_step_receipts r WHERE r.session_id=sid AND r.actor=auth.uid() AND r.wallet=m.wallet AND r.revision=m.revision AND r.mode='wallet' AND r.verified_at BETWEEN clock_timestamp()-interval '5 minutes' AND clock_timestamp()) THEN RAISE EXCEPTION 'ADMIN_RECENT_WALLET_SIGNATURE_REQUIRED' USING ERRCODE='42501';END IF;
  ELSIF NOT v4_ops_private.recent_native_totp() THEN RAISE EXCEPTION 'ADMIN_RECENT_MFA_REQUIRED' USING ERRCODE='42501';END IF;
 END IF;
 -- Recheck expiry after waiting for the independent confirmation receipt.
 IF v4_ops_private.formal_session() IS DISTINCT FROM sid THEN RAISE EXCEPTION 'ADMIN_SESSION_INVALID' USING ERRCODE='42501';END IF;
 RETURN m;
END $fn$;
REVOKE ALL ON FUNCTION v4_ops_private.wallet_step_text(text),public.v4_ops_wallet_step_status(),public.v4_ops_wallet_step_challenge(),public.v4_ops_wallet_step_context(text),public.v4_ops_wallet_step_consume(uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_wallet_step_status(),public.v4_ops_wallet_step_challenge(),public.v4_ops_wallet_step_context(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.v4_ops_wallet_step_consume(uuid,uuid,text,text) TO service_role;
COMMIT;
