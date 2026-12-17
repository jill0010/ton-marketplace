BEGIN;
-- Isolated, root-only identity candidate. Existing release mode and page policy
-- remain authoritative. No website auth identity, funds, asset or order writes.
ALTER TABLE v4_ops_private.customer_mini_app_release ADD COLUMN wallet_identity_enabled boolean NOT NULL DEFAULT false;
CREATE TABLE v4_ops_private.customer_mini_app_wallet(
 telegram_id text PRIMARY KEY CHECK(telegram_id ~ '^[1-9][0-9]{0,15}$'),
 session_hash text NOT NULL CHECK(session_hash ~ '^[0-9a-f]{64}$'),
 challenge text CHECK(challenge ~ '^mini-app-v1:[0-9a-f]{64}$'),
 issued_at timestamptz,
 challenge_expires_at timestamptz,
 wallet_raw text CHECK(wallet_raw ~ '^0:[0-9a-f]{64}$'),
 proof_expires_at timestamptz,
 ads_granted boolean NOT NULL DEFAULT false,
 CHECK((wallet_raw IS NULL)=(proof_expires_at IS NULL)),
 CHECK(NOT ads_granted OR wallet_raw IS NOT NULL),
 CHECK((challenge IS NULL)=(challenge_expires_at IS NULL)),
 CHECK((challenge IS NULL)=(issued_at IS NULL))
);
ALTER TABLE v4_ops_private.customer_mini_app_wallet ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON v4_ops_private.customer_mini_app_wallet FROM PUBLIC,anon,authenticated,service_role;
CREATE FUNCTION public.v4_ops_customer_mini_app_wallet(p_id text,p_page text,p_session text,p_expires bigint,p_action text,p_payload text,p_wallet text,p_timestamp bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $fn$
DECLARE policy v4_ops_private.customer_mini_app_release; v v4_ops_private.customer_mini_app_wallet;
 t timestamptz:=clock_timestamp(); expiry timestamptz; bucket timestamptz:=date_trunc('minute',t); projection jsonb; ads jsonb;
BEGIN
 IF p_id IS NULL OR p_id !~ '^[1-9][0-9]{0,15}$' OR p_session IS NULL OR p_session !~ '^[0-9a-f]{64}$'
 OR p_page IS NULL OR p_page NOT IN ('marketplace','assets','orders','auctions','store')
 OR p_action IS NULL OR p_action NOT IN ('status','issue','preverify','verify','unlink','ads_grant','ads_revoke','ads_read')
 OR p_expires IS NULL OR p_expires<=extract(epoch from t) OR p_expires>extract(epoch from t)+930
 OR (p_action IN ('issue','preverify','verify') AND (p_payload IS NULL OR p_payload !~ '^mini-app-v1:[0-9a-f]{64}$'))
 OR (p_action NOT IN ('issue','preverify','verify') AND p_payload IS NOT NULL)
 OR (p_action='verify' AND (p_wallet IS NULL OR p_wallet !~ '^0:[0-9a-f]{64}$' OR p_timestamp IS NULL OR p_timestamp<extract(epoch from t)-120 OR p_timestamp>extract(epoch from t)+5))
 OR (p_action<>'verify' AND (p_wallet IS NOT NULL OR p_timestamp IS NOT NULL))
 THEN RETURN '{"rejected":true}'::jsonb;END IF;
 expiry:=to_timestamp(p_expires);
 SELECT * INTO policy FROM v4_ops_private.customer_mini_app_release WHERE singleton FOR SHARE;
 IF NOT FOUND OR policy.mode<>'root' OR NOT policy.wallet_identity_enabled THEN RETURN '{"disabled":true}'::jsonb;END IF;
 IF NOT p_page=ANY(policy.pages) OR public.v4_ops_customer_poll_context(p_id) IS NULL THEN RETURN '{"denied":true}'::jsonb;END IF;
 INSERT INTO v4_ops_private.customer_mini_app_limits AS l(telegram_id,window_at,requests) VALUES(p_id,bucket,1)
 ON CONFLICT(telegram_id) DO UPDATE SET window_at=excluded.window_at,requests=CASE WHEN l.window_at=excluded.window_at THEN l.requests+1 ELSE 1 END
 WHERE l.window_at<excluded.window_at OR (l.window_at=excluded.window_at AND l.requests<30);
 IF NOT FOUND THEN RETURN '{"limited":true}'::jsonb;END IF;
 -- One row per Telegram sender. A new challenge atomically revokes the old
 -- proof and Ads grant. Replaying a consumed proof or changing session fails.
 IF p_action='issue' THEN
  INSERT INTO v4_ops_private.customer_mini_app_wallet(telegram_id,session_hash,challenge,issued_at,challenge_expires_at)
  VALUES(p_id,p_session,p_payload,t,least(expiry,t+interval '120 seconds'))
  ON CONFLICT(telegram_id) DO UPDATE SET session_hash=excluded.session_hash,challenge=excluded.challenge,issued_at=excluded.issued_at,
    challenge_expires_at=excluded.challenge_expires_at,wallet_raw=NULL,proof_expires_at=NULL,ads_granted=false;
  RETURN jsonb_build_object('ready',true,'verified',false,'adsAuthorized',false,'payload',p_payload);
 END IF;
 SELECT * INTO v FROM v4_ops_private.customer_mini_app_wallet WHERE telegram_id=p_id AND session_hash=p_session FOR UPDATE;
 IF p_action='preverify' THEN
  IF NOT FOUND OR v.challenge IS DISTINCT FROM p_payload OR v.challenge_expires_at<=t THEN RETURN '{"rejected":true}'::jsonb;END IF;
  RETURN '{"proofAllowed":true}'::jsonb;
 ELSIF p_action='verify' THEN
  IF NOT FOUND OR v.challenge IS DISTINCT FROM p_payload OR v.challenge_expires_at<=t OR to_timestamp(p_timestamp)<v.issued_at-interval '5 seconds'
  THEN RETURN '{"rejected":true}'::jsonb;END IF;
  UPDATE v4_ops_private.customer_mini_app_wallet SET challenge=NULL,issued_at=NULL,challenge_expires_at=NULL,
   wallet_raw=p_wallet,proof_expires_at=least(expiry,t+interval '600 seconds'),ads_granted=false WHERE telegram_id=p_id RETURNING * INTO v;
 ELSIF p_action='unlink' THEN
  DELETE FROM v4_ops_private.customer_mini_app_wallet WHERE telegram_id=p_id AND session_hash=p_session;
  RETURN '{"ready":true,"verified":false,"adsAuthorized":false}'::jsonb;
 ELSIF NOT FOUND OR v.wallet_raw IS NULL OR v.proof_expires_at<=t OR expiry<=t THEN
  RETURN '{"ready":true,"verified":false,"adsAuthorized":false}'::jsonb;
 ELSIF p_action IN ('ads_grant','ads_revoke') THEN
  UPDATE v4_ops_private.customer_mini_app_wallet SET ads_granted=(p_action='ads_grant') WHERE telegram_id=p_id RETURNING * INTO v;
 END IF;
 projection:=jsonb_build_object('ready',true,'verified',true,'wallet',v.wallet_raw,'proofExpiresAt',floor(extract(epoch from least(v.proof_expires_at,expiry)))::bigint,'adsAuthorized',v.ads_granted);
 IF p_action='ads_read' AND v.ads_granted THEN
  -- Same production columns and 30-day window as ads_customer_snapshot.
  -- Only own wallet's amounts, bounded campaign titles/status and metrics.
  -- No ledger, URL, other actor, media, charge IDs, mutations or website JWT.
  SELECT jsonb_build_object(
   'paidNano',coalesce((SELECT a.paid_nano::text FROM public.ads_accounts a WHERE a.wallet_raw=v.wallet_raw),'0'),
   'giftNano',coalesce((SELECT a.gift_nano::text FROM public.ads_accounts a WHERE a.wallet_raw=v.wallet_raw),'0'),
   'couponNano',coalesce((SELECT sum(c.remaining_nano)::text FROM public.ads_coupons c WHERE c.wallet_raw=v.wallet_raw AND c.expires_at>t),'0'),
   'impressions',coalesce((SELECT sum(d.impressions)::text FROM public.ads_daily_stats d JOIN public.ads_campaigns c ON c.id=d.campaign_id WHERE c.wallet_raw=v.wallet_raw AND d.day>=current_date-30),'0'),
   'clicks',coalesce((SELECT sum(d.valid_clicks)::text FROM public.ads_daily_stats d JOIN public.ads_campaigns c ON c.id=d.campaign_id WHERE c.wallet_raw=v.wallet_raw AND d.day>=current_date-30),'0'),
   'spendNano',coalesce((SELECT sum(d.spend_nano)::text FROM public.ads_daily_stats d JOIN public.ads_campaigns c ON c.id=d.campaign_id WHERE c.wallet_raw=v.wallet_raw AND d.day>=current_date-30),'0'),
   'campaigns',coalesce((SELECT jsonb_agg(jsonb_build_object('title',left(c.title,200),'status',c.status) ORDER BY c.created_at DESC,c.id) FROM (SELECT id,title,status,created_at FROM public.ads_campaigns WHERE wallet_raw=v.wallet_raw ORDER BY created_at DESC,id LIMIT 20)c),'[]'::jsonb),
   'more',EXISTS(SELECT 1 FROM public.ads_campaigns c WHERE c.wallet_raw=v.wallet_raw OFFSET 20 LIMIT 1)
  ) INTO ads;
  projection:=projection||jsonb_build_object('ads',ads);
 END IF;
 RETURN projection;
END $fn$;
REVOKE ALL ON FUNCTION public.v4_ops_customer_mini_app_wallet(text,text,text,bigint,text,text,text,bigint) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.v4_ops_customer_mini_app_wallet(text,text,text,bigint,text,text,text,bigint) TO service_role;
COMMIT;
