BEGIN;
-- Service-role verifier has no end-user auth.uid(); bind the audit actor to the verified challenge.
CREATE OR REPLACE FUNCTION public.v4_ops_wallet_step_consume(p_actor uuid,p_session uuid,p_nonce text,p_wallet text) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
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
 INSERT INTO v4_ops_private.audit(actor,wallet,action,target,detail) VALUES(c.actor,c.wallet,'wallet_sensitive_confirmation','session',jsonb_build_object('mode',c.mode));
 RETURN true;
END $fn$;
COMMIT;
