BEGIN;
-- Run after existing wallet-login, fast-session, wallet-step and wallet-only SQL.
INSERT INTO auth.sessions(id,user_id) VALUES
 ('15000000-0000-0000-0000-000000000001','25000000-0000-0000-0000-000000000001'),
 ('15000000-0000-0000-0000-000000000002','25000000-0000-0000-0000-000000000002'),
 ('15000000-0000-0000-0000-000000000003','25000000-0000-0000-0000-000000000002');
INSERT INTO v4_ops_private.members(wallet,actor,display_name,active,scopes) VALUES('0:'||repeat('e',64),'25000000-0000-0000-0000-000000000002','CI wallet-only operator',true,ARRAY['premium:read']);
UPDATE v4_ops_private.wallet_login_policy SET enabled=true,wallet_only=false;
UPDATE v4_ops_private.fast_session_policy SET enabled=true;
UPDATE v4_ops_private.wallet_step_policy SET mode='wallet';
SELECT set_config('request.jwt.claims','{"sub":"25000000-0000-0000-0000-000000000001","session_id":"15000000-0000-0000-0000-000000000001","aal":"aal1","is_anonymous":true}',true);
SET LOCAL ROLE authenticated;
SELECT set_config('ci.wallet_old',public.v4_ops_wallet_login_challenge()::text,true);
DO $t$ BEGIN IF current_setting('ci.wallet_old')::jsonb->>'wallet_only'<>'false' THEN RAISE EXCEPTION 'dormant mode failed';END IF;END $t$;
RESET ROLE;
UPDATE v4_ops_private.wallet_login_policy SET wallet_only=true;
UPDATE v4_ops_private.wallet_login_challenges SET issued_at=clock_timestamp()-interval '6 seconds';
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 BEGIN PERFORM public.v4_ops_wallet_login_context(current_setting('ci.wallet_old')::jsonb->>'payload');RAISE EXCEPTION 'old challenge upgraded';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $t$;
SELECT set_config('ci.wallet_new',public.v4_ops_wallet_login_challenge()::text,true);
DO $t$ BEGIN
 IF current_setting('ci.wallet_new')::jsonb->>'wallet_only'<>'true' THEN RAISE EXCEPTION 'wallet-only challenge missing';END IF;
 IF public.v4_ops_wallet_login_context(current_setting('ci.wallet_new')::jsonb->>'payload')->>'wallet_only'<>'true' THEN RAISE EXCEPTION 'context mismatch';END IF;
 IF has_function_privilege('authenticated','public.v4_ops_wallet_login_consume(uuid,uuid,text,text,text)','EXECUTE') OR has_function_privilege('anon','public.v4_ops_wallet_only_bind(uuid)','EXECUTE') THEN RAISE EXCEPTION 'unsafe grant';END IF;
END $t$;
RESET ROLE;
SET LOCAL ROLE service_role;
SELECT set_config('ci.wallet_ticket',public.v4_ops_wallet_login_consume('25000000-0000-0000-0000-000000000001','15000000-0000-0000-0000-000000000001',current_setting('ci.wallet_new')::jsonb->>'payload','0:'||repeat('e',64),'V4R2')::text,true);
DO $t$ BEGIN
 IF current_setting('ci.wallet_ticket')::jsonb->>'wallet_only'<>'true' THEN RAISE EXCEPTION 'ticket mode missing';END IF;
 IF public.v4_ops_wallet_login_consume('25000000-0000-0000-0000-000000000001','15000000-0000-0000-0000-000000000001',current_setting('ci.wallet_new')::jsonb->>'payload','0:'||repeat('e',64),'V4R2') IS NOT NULL THEN RAISE EXCEPTION 'proof replay';END IF;
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"25000000-0000-0000-0000-000000000002","session_id":"15000000-0000-0000-0000-000000000002","aal":"aal1","is_anonymous":false}',true);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 BEGIN PERFORM public.v4_ops_fast_session_status();RAISE EXCEPTION 'unbound native session allowed';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
 IF NOT public.v4_ops_wallet_only_bind((current_setting('ci.wallet_ticket')::jsonb->>'ticket')::uuid) THEN RAISE EXCEPTION 'valid bind rejected';END IF;
 IF public.v4_ops_fast_session_status()->>'verified'<>'true' OR public.v4_ops_fast_session_status()->>'wallet_only'<>'true' THEN RAISE EXCEPTION 'bound read failed';END IF;
 IF public.v4_ops_legacy_wallet_admission(false) OR public.v4_ops_legacy_wallet_admission(true) THEN RAISE EXCEPTION 'employee reached legacy root gate';END IF;
 IF public.v4_ops_wallet_only_bind((current_setting('ci.wallet_ticket')::jsonb->>'ticket')::uuid) THEN RAISE EXCEPTION 'ticket replay';END IF;
END $t$;
RESET ROLE;
DO $t$ BEGIN
 PERFORM v4_ops_private.member_for_basic_session();
 BEGIN PERFORM v4_ops_private.member_for_session();RAISE EXCEPTION 'sensitive gate bypass';EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'ADMIN_RECENT_WALLET_SIGNATURE_REQUIRED' THEN RAISE;END IF;END;
END $t$;
SELECT set_config('request.jwt.claims','{"sub":"25000000-0000-0000-0000-000000000002","session_id":"15000000-0000-0000-0000-000000000003","aal":"aal1","is_anonymous":false}',true);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 IF public.v4_ops_wallet_only_bind((current_setting('ci.wallet_ticket')::jsonb->>'ticket')::uuid) THEN RAISE EXCEPTION 'other session replay';END IF;
 BEGIN PERFORM public.v4_ops_fast_session_status();RAISE EXCEPTION 'other session admitted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claims','{"sub":"25000000-0000-0000-0000-000000000002","session_id":"15000000-0000-0000-0000-000000000002","aal":"aal1","is_anonymous":false}',true);
UPDATE v4_ops_private.members SET revision=revision+1 WHERE wallet='0:'||repeat('e',64);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 BEGIN PERFORM public.v4_ops_fast_session_status();RAISE EXCEPTION 'revoked member admitted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $t$;
RESET ROLE;
UPDATE v4_ops_private.members SET revision=revision-1 WHERE wallet='0:'||repeat('e',64);
UPDATE v4_ops_private.wallet_login_policy SET wallet_only=false;
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 BEGIN PERFORM public.v4_ops_fast_session_status();RAISE EXCEPTION 'disabled mode admitted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $t$;
RESET ROLE;
-- Employee authenticated in the genuine wallet-only flow; reject even read.
UPDATE v4_ops_private.wallet_login_policy SET wallet_only=true;
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 IF public.v4_ops_fast_session_status()->>'verified' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'employee fixture not admitted';END IF;
 BEGIN PERFORM public.v4_ops_customer_mini_app_admin_state();RAISE EXCEPTION 'employee read';EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'ROOT_REQUIRED' THEN RAISE;END IF;END;
 BEGIN PERFORM public.v4_ops_customer_mini_app_metric_summary();RAISE EXCEPTION 'employee metric read';EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'ROOT_REQUIRED' THEN RAISE;END IF;END;
 -- Direct private lookup must be denied as the actual authenticated role.
 BEGIN PERFORM v4_ops_private.customer_mini_app_admin_projection(NULL);RAISE EXCEPTION 'private projection callable';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $t$;
RESET ROLE;
-- Resolve private names as the test owner; inspect effective privileges of each API role.
DO $t$ BEGIN
 IF has_function_privilege('anon','public.v4_ops_customer_mini_app_metric_summary()','execute')
 OR has_function_privilege('service_role','public.v4_ops_customer_mini_app_metric_summary()','execute')
 OR has_function_privilege('authenticated','public.v4_ops_customer_mini_app_metric_record(text)','execute')
 OR has_table_privilege('service_role','v4_ops_private.customer_mini_app_metrics','select,insert,update,delete')
 OR has_table_privilege('authenticated','v4_ops_private.customer_mini_app_metric_policy','select,insert,update,delete')
 OR NOT has_function_privilege('service_role','public.v4_ops_customer_mini_app_metric_record(text)','execute')
 THEN RAISE EXCEPTION 'unsafe metric grants';END IF;
 IF has_function_privilege('anon','public.v4_ops_customer_mini_app_admin_state()','execute') OR has_function_privilege('service_role','public.v4_ops_customer_mini_app_admin_pause(text,text,text)','execute') OR has_function_privilege('authenticated','v4_ops_private.customer_mini_app_admin_projection(v4_ops_private.customer_mini_app_release)','execute') THEN RAISE EXCEPTION 'unsafe admin grant';END IF;
END $t$;
-- Isolated root fixture; no real user, permission or production changes.
UPDATE v4_ops_private.wallet_login_policy SET wallet_only=true;
UPDATE v4_ops_private.members SET is_root=false WHERE is_root;
UPDATE v4_ops_private.members SET is_root=true WHERE wallet='0:'||repeat('e',64);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 IF NOT public.v4_ops_legacy_wallet_admission(false) THEN RAISE EXCEPTION 'valid root read rejected';END IF;
 IF public.v4_ops_legacy_wallet_admission(true) THEN RAISE EXCEPTION 'missing sensitive signature admitted';END IF;
END $t$;
DO $t$ DECLARE s jsonb:=public.v4_ops_customer_mini_app_admin_state();BEGIN
 IF s->>'mode' IS DISTINCT FROM 'root' AND s->>'mode' IS DISTINCT FROM 'disabled' THEN RAISE EXCEPTION 'unexpected pilot state';END IF;
 BEGIN PERFORM public.v4_ops_customer_mini_app_admin_pause(s->>'version','all','CI no signature');RAISE EXCEPTION 'unsigned pause';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $t$;
SELECT set_config('ci.root_step',public.v4_ops_wallet_step_challenge()->>'nonce',true);
RESET ROLE;
SELECT set_config('ci.step_user_claims',current_setting('request.jwt.claims'),true);
SELECT set_config('request.jwt.claims','{"role":"service_role"}',true);
SET LOCAL ROLE service_role;
DO $t$ BEGIN
 IF NOT public.v4_ops_wallet_step_consume('25000000-0000-0000-0000-000000000002','15000000-0000-0000-0000-000000000002',current_setting('ci.root_step'),'0:'||repeat('e',64)) THEN RAISE EXCEPTION 'root signature fixture rejected';END IF;
END $t$;
RESET ROLE;
SELECT set_config('request.jwt.claims',current_setting('ci.step_user_claims'),true);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 IF NOT public.v4_ops_legacy_wallet_admission(true) THEN RAISE EXCEPTION 'valid root signature rejected';END IF;
END $t$;
RESET ROLE;

UPDATE v4_ops_private.customer_mini_app_release SET mode='root',pages=ARRAY['marketplace','assets','orders','auctions','store'],
 wallet_identity_enabled=true,asset_management_enabled=true,subscriptions_enabled=true,support_enabled=true,
 language_settings_enabled=true,public_share_enabled=true,invite_share_enabled=true WHERE singleton;
SET LOCAL ROLE service_role;
DO $t$ BEGIN
 IF public.v4_ops_customer_mini_app_metric_record('page_read') THEN RAISE EXCEPTION 'metric default not disabled';END IF;
 BEGIN PERFORM public.v4_ops_customer_mini_app_metric_record('wallet:private');RAISE EXCEPTION 'invalid metric accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MINI_APP_METRIC_INVALID' THEN RAISE;END IF;END;
END $t$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_metric_policy SET enabled=true WHERE singleton;
INSERT INTO v4_ops_private.customer_mini_app_metrics(day,event,requests) VALUES((clock_timestamp() AT TIME ZONE 'UTC')::date-30,'page_read',99),((clock_timestamp() AT TIME ZONE 'UTC')::date-8,'page_read',99);
SET LOCAL ROLE service_role;
DO $t$ BEGIN
 IF NOT public.v4_ops_customer_mini_app_metric_record('page_read') OR NOT public.v4_ops_customer_mini_app_metric_record('page_read') OR NOT public.v4_ops_customer_mini_app_metric_record('share_eligible') THEN RAISE EXCEPTION 'metric record failed';END IF;
END $t$;
RESET ROLE;
DO $t$ BEGIN
 IF EXISTS(SELECT 1 FROM v4_ops_private.customer_mini_app_metrics WHERE day<(clock_timestamp() AT TIME ZONE 'UTC')::date-29) THEN RAISE EXCEPTION 'metric retention failed';END IF;
END $t$;
SET LOCAL ROLE authenticated;
DO $t$ DECLARE s jsonb:=public.v4_ops_customer_mini_app_metric_summary();BEGIN
 IF s->>'enabled' IS DISTINCT FROM 'true' OR s->'counts'->>'page_read' IS DISTINCT FROM '2' OR s->'counts'->>'share_eligible' IS DISTINCT FROM '1' OR s->'counts' ? 'wallet' OR s ? 'telegram_id' THEN RAISE EXCEPTION 'root metric projection failed';END IF;
END $t$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_metric_policy SET enabled=false WHERE singleton;
SET LOCAL ROLE service_role;
DO $t$ BEGIN
 IF public.v4_ops_customer_mini_app_metric_record('page_read') THEN RAISE EXCEPTION 'metric disabled still incremented';END IF;
END $t$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $t$ DECLARE s jsonb; changed jsonb; BEGIN
 s:=public.v4_ops_customer_mini_app_admin_state();
 IF s->>'mode' IS DISTINCT FROM 'root' OR jsonb_array_length(s->'pages')<>5 OR s->'features'->>'invite' IS DISTINCT FROM 'true'
 OR s ? 'reason' OR s ? 'wallet' OR s ? 'telegram_id' THEN RAISE EXCEPTION 'bad projection';END IF;
 BEGIN PERFORM public.v4_ops_customer_mini_app_admin_pause(s->>'version','enable:public','CI forbidden');RAISE EXCEPTION 'expansion accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MINI_APP_PAUSE_INVALID' THEN RAISE;END IF;END;
 BEGIN PERFORM public.v4_ops_customer_mini_app_admin_pause(s->>'version','feature:invite','bad');RAISE EXCEPTION 'invalid reason accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MINI_APP_PAUSE_INVALID' THEN RAISE;END IF;END;
 changed:=public.v4_ops_customer_mini_app_admin_pause(s->>'version','feature:invite','CI pause invitations');
 IF changed->'features'->>'invite' IS DISTINCT FROM 'false' OR ((changed->'features')-'invite') IS DISTINCT FROM ((s->'features')-'invite') OR changed->'pages' IS DISTINCT FROM s->'pages' OR changed->>'mode' IS DISTINCT FROM 'root' OR changed->'recent'->0->>'target' IS DISTINCT FROM 'feature:invite' THEN RAISE EXCEPTION 'independent feature/audit';END IF;
 BEGIN PERFORM public.v4_ops_customer_mini_app_admin_pause(s->>'version','feature:support','CI stale version');RAISE EXCEPTION 'stale accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MINI_APP_POLICY_CHANGED' THEN RAISE;END IF;END;
 BEGIN PERFORM public.v4_ops_customer_mini_app_admin_pause(changed->>'version','feature:invite','CI duplicate pause');RAISE EXCEPTION 'duplicate accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MINI_APP_ALREADY_PAUSED' THEN RAISE;END IF;END;
END $t$;
RESET ROLE;
SET LOCAL ROLE service_role;
DO $t$ DECLARE exp bigint:=floor(extract(epoch FROM clock_timestamp()))::bigint+600;BEGIN
 IF public.v4_ops_customer_mini_app_invite('444446','assets',exp)<>'{"disabled":true}'::jsonb THEN RAISE EXCEPTION 'feature still accessible';END IF;
END $t$;
RESET ROLE;
SET LOCAL ROLE authenticated;
DO $t$ DECLARE changed jsonb:=public.v4_ops_customer_mini_app_admin_state(); BEGIN
 changed:=public.v4_ops_customer_mini_app_admin_pause(changed->>'version','page:auctions','CI pause one page');
 IF (changed->'pages') ? 'auctions' OR jsonb_array_length(changed->'pages')<>4 OR changed->'features'->>'support' IS DISTINCT FROM 'true' THEN RAISE EXCEPTION 'page independence';END IF;
 changed:=public.v4_ops_customer_mini_app_admin_pause(changed->>'version','all','CI global pause');
 IF changed->>'mode' IS DISTINCT FROM 'disabled' OR jsonb_array_length(changed->'pages')<>4 OR changed->'features'->>'support' IS DISTINCT FROM 'true' OR jsonb_array_length(changed->'recent')<>3 THEN RAISE EXCEPTION 'global pause';END IF;
 BEGIN PERFORM public.v4_ops_customer_mini_app_admin_pause(changed->>'version','feature:support','CI disabled mode');RAISE EXCEPTION 'nonroot mode accepted';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MINI_APP_ROOT_PILOT_REQUIRED' THEN RAISE;END IF;END;
END $t$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_metric_policy SET enabled=true WHERE singleton;
SET LOCAL ROLE service_role;
DO $t$ DECLARE exp bigint:=floor(extract(epoch FROM clock_timestamp()))::bigint+600;BEGIN
 IF public.v4_ops_customer_mini_app_metric_record('page_read') THEN RAISE EXCEPTION 'metric global pause failed';END IF;
 IF public.v4_ops_customer_mini_app_release('444446','assets',0)<>'{"disabled":true}'::jsonb OR public.v4_ops_customer_mini_app_invite('444446','assets',exp)<>'{"disabled":true}'::jsonb THEN RAISE EXCEPTION 'runtime still accessible';END IF;
END $t$;
RESET ROLE;
UPDATE v4_ops_private.customer_mini_app_release SET mode='root',pages=ARRAY['assets'] WHERE singleton;
SET LOCAL ROLE authenticated;
DO $t$ DECLARE s jsonb:=public.v4_ops_customer_mini_app_admin_state();BEGIN
 BEGIN PERFORM public.v4_ops_customer_mini_app_admin_pause(s->>'version','page:assets','CI last page');RAISE EXCEPTION 'last page removed';EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'MINI_APP_LAST_PAGE' THEN RAISE;END IF;END;
END $t$;
RESET ROLE;
-- Even a current signature does not let an employee execute root-only controls.
UPDATE v4_ops_private.members SET is_root=false WHERE wallet='0:'||repeat('e',64);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 BEGIN PERFORM public.v4_ops_customer_mini_app_admin_pause(repeat('a',32),'all','CI signed employee');RAISE EXCEPTION 'signed employee pause';EXCEPTION WHEN insufficient_privilege THEN IF SQLERRM<>'ROOT_REQUIRED' THEN RAISE;END IF;END;
END $t$;
RESET ROLE;
UPDATE v4_ops_private.members SET is_root=true WHERE wallet='0:'||repeat('e',64);
UPDATE v4_ops_private.wallet_step_receipts SET verified_at=clock_timestamp()-interval '6 minutes' WHERE session_id='15000000-0000-0000-0000-000000000002';
SET LOCAL ROLE authenticated;
DO $t$ DECLARE s jsonb:=public.v4_ops_customer_mini_app_admin_state();BEGIN
 BEGIN PERFORM public.v4_ops_customer_mini_app_admin_pause(s->>'version','all','CI stale signature');RAISE EXCEPTION 'expired signature accepted';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $t$;
RESET ROLE;
UPDATE v4_ops_private.members SET revision=revision+1 WHERE wallet='0:'||repeat('e',64);
SET LOCAL ROLE authenticated;
DO $t$ BEGIN
 BEGIN PERFORM public.v4_ops_customer_mini_app_admin_state();RAISE EXCEPTION 'revoked root read';EXCEPTION WHEN insufficient_privilege THEN NULL;END;
END $t$;
RESET ROLE;
ROLLBACK;
