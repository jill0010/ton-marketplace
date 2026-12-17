BEGIN;
-- Read-only Mini App adapter over the existing Bot/website referral identity.
-- No referral creation, capture, campaign activation, rewards or payouts.
ALTER TABLE v4_ops_private.customer_mini_app_release ADD COLUMN invite_share_enabled boolean NOT NULL DEFAULT false;
CREATE FUNCTION public.v4_ops_customer_mini_app_invite(p_id text,p_page text,p_expires bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE policy v4_ops_private.customer_mini_app_release; t timestamptz:=clock_timestamp(); bucket timestamptz:=date_trunc('minute',t); referral_code text; own_wallet text; deadline timestamptz; campaign_deadline timestamptz; until_epoch bigint; captured text;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,15}$' OR p_page IS NULL OR p_page NOT IN ('marketplace','auctions','assets','orders','store')
 OR p_expires IS NULL OR p_expires<=extract(epoch from t) OR p_expires>extract(epoch from t)+930 THEN RETURN '{"rejected":true}'::jsonb;END IF;
 SELECT * INTO policy FROM v4_ops_private.customer_mini_app_release WHERE singleton FOR SHARE;
 IF NOT FOUND OR policy.mode<>'root' OR NOT policy.invite_share_enabled THEN RETURN '{"disabled":true}'::jsonb;END IF;
 IF NOT p_page=ANY(policy.pages) OR public.v4_ops_customer_poll_context(p_id) IS NULL THEN RETURN '{"denied":true}'::jsonb;END IF;
 INSERT INTO v4_ops_private.customer_mini_app_limits AS l(telegram_id,window_at,requests) VALUES(p_id,bucket,1)
 ON CONFLICT(telegram_id) DO UPDATE SET window_at=excluded.window_at,requests=CASE WHEN l.window_at=excluded.window_at THEN l.requests+1 ELSE 1 END
 WHERE l.window_at<excluded.window_at OR (l.window_at=excluded.window_at AND l.requests<30);
 IF NOT FOUND THEN RETURN '{"limited":true}'::jsonb;END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('growth-bot-read:'||p_id,0));
 IF p_expires<=extract(epoch from clock_timestamp()) THEN RETURN '{"rejected":true}'::jsonb;END IF;
 referral_code:=public.v4_ops_customer_invite(p_id);
 IF referral_code IS NULL OR referral_code !~ '^[a-f0-9]{32}$' THEN RETURN '{"ready":true,"invite":null}'::jsonb;END IF;
 -- Bound the UI lease to the actual existing grant, website Telegram identity,
 -- mainnet wallet proof, campaign expiry and signed Mini App launch.
 SELECT max(c.ends_at) INTO campaign_deadline FROM v4_ops_private.growth_campaigns c
 WHERE c.state='active' AND c.beneficiary='inviter' AND c.event_kind<>'premium_paid'
 AND c.starts_at<=clock_timestamp() AND c.ends_at>clock_timestamp();
 IF campaign_deadline IS NULL OR NOT EXISTS(SELECT 1 FROM v4_ops_private.growth_policy WHERE singleton AND capture_enabled) THEN RETURN '{"ready":true,"invite":null}'::jsonb;END IF;
 SELECT r.wallet,least(g.expires_at,ti.expires_at,p.proof_expires_at,campaign_deadline,clock_timestamp()+interval '30 seconds',to_timestamp(p_expires))
 INTO own_wallet,deadline
 FROM v4_ops_private.growth_referrers r JOIN v4_ops_private.growth_bot_read_grants g USING(telegram_id,wallet)
 JOIN auth.sessions s ON s.id=g.session_id AND s.user_id=g.actor
 JOIN public.v4_telegram_identities ti ON ti.session_id=s.id AND ti.actor=s.user_id AND ti.telegram_id=g.telegram_id
 CROSS JOIN LATERAL public.get_current_ton_wallet_identity(g.actor) p
 WHERE r.telegram_id=p_id AND r.code=referral_code AND g.expires_at>clock_timestamp()
 AND ti.verified_at<=clock_timestamp() AND ti.expires_at>clock_timestamp()
 AND p.wallet_address=g.wallet AND p.network='-239' AND p.verified_at<=clock_timestamp() AND p.proof_expires_at>clock_timestamp()
 LIMIT 1;
 IF NOT FOUND OR deadline IS NULL THEN RETURN '{"ready":true,"invite":null}'::jsonb;END IF;
 until_epoch:=floor(extract(epoch from deadline))::bigint;
 IF until_epoch<=extract(epoch from clock_timestamp()) THEN RETURN '{"ready":true,"invite":null}'::jsonb;END IF;
 SELECT count(*)::text INTO captured FROM v4_ops_private.growth_attributions a WHERE a.inviter_wallet=own_wallet;
 RETURN jsonb_build_object('ready',true,'invite',jsonb_build_object('code',referral_code,'captured',captured,'validUntil',until_epoch));
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app_invite(text,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_invite(text,text,bigint) TO service_role;
COMMIT;
