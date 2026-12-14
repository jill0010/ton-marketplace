// Render an atomic upgrade of the existing Admin Center. No network or deployment.
import {readFileSync} from "node:fs";
const root=new URL("../supabase/operations/",import.meta.url);
const files=["v4-admin-center-growth.sql","v4-admin-center-growth-rewards.sql","v4-admin-center-growth-credit.sql","v4-admin-center-growth-notices.sql","v4-admin-center-growth-reversals.sql","v4-admin-center-growth-payout.sql"];
const parts=files.map(file=>{
 const sql=readFileSync(new URL(file,root),"utf8").trim();
 if(!sql.startsWith("BEGIN;")||!sql.endsWith("COMMIT;"))throw Error("Unexpected transaction wrapper: "+file);
 const inner=sql.slice(6,-7).trim();
 if(/^\s*(BEGIN|COMMIT|ROLLBACK);\s*$/im.test(inner))throw Error("Nested transaction: "+file);
 return "-- "+file+"\n"+inner;
});
const guard=`DO $install$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['growth_policy','growth_campaigns','growth_referrers','growth_attributions','growth_reward_claims','growth_reward_audit','growth_credit_policy','growth_credits','growth_withdrawals','growth_withdrawal_audit','growth_ton_freezes','growth_notice_policy','growth_ads_spends','growth_reversals','growth_payout_policy','growth_payouts'] LOOP
  IF to_regclass('v4_ops_private.'||t) IS NOT NULL THEN RAISE EXCEPTION 'GROWTH_ALREADY_OR_PARTIALLY_INSTALLED: %',t;END IF;
 END LOOP;
 IF to_regclass('v4_ops_private.customer_bot_outbox') IS NULL OR to_regclass('v4_ops_private.attention_sources') IS NULL
 OR to_regclass('public.ads_charges') IS NULL OR to_regclass('v4_ops_private.bot_expected_ids') IS NULL OR to_regprocedure('v4_ops_private.member_for_session()') IS NULL
 OR to_regprocedure('public.ads_grant_credit(uuid,text,text,bigint,timestamp with time zone,uuid,text)') IS NULL
 OR to_regprocedure('public.v4_premium_has_verified_receipt(uuid)') IS NULL THEN RAISE EXCEPTION 'GROWTH_PREREQUISITES_MISSING';END IF;
 -- Parse and resolve the actual source columns against the target schema.
 PERFORM i.buyer_wallet,i.created_at,o.completed_at,o.status,r.verified_at,f.state,x.state FROM public.v4_premium_stablecoin_invoices i
 JOIN public.premium_orders o ON o.id=i.id JOIN public.v4_premium_stablecoin_receipts r ON r.invoice_id=i.id
 LEFT JOIN public.v4_premium_fast_receipts f ON f.invoice_id=i.id LEFT JOIN public.v4_premium_refunds x ON x.order_id=i.id LIMIT 0;
 PERFORM d.wallet_raw,d.created_at,d.paid_at,d.tx_hash,d.message_hash,d.buyer_tx_hash,d.masterchain_seqno,d.amount_nano,d.actor,l.request_id,l.kind,l.amount_nano,l.actor,l.wallet_raw
 FROM public.ads_deposits d JOIN public.ads_ledger l ON l.request_id=d.id LIMIT 0;
END $install$;`;
const verify=`DO $verify$ BEGIN
 IF (SELECT capture_enabled FROM v4_ops_private.growth_policy WHERE singleton)
 OR EXISTS(SELECT 1 FROM v4_ops_private.growth_credit_policy WHERE ads_enabled OR ton_enabled OR withdrawal_enabled OR discovery_enabled)
 OR EXISTS(SELECT 1 FROM v4_ops_private.growth_notice_policy WHERE enabled)
 OR EXISTS(SELECT 1 FROM v4_ops_private.growth_payout_policy WHERE enabled OR source_wallet IS NOT NULL OR verifier_hash IS NOT NULL)
 OR EXISTS(SELECT 1 FROM v4_ops_private.growth_payouts)
 OR EXISTS(SELECT 1 FROM v4_ops_private.growth_credits)
 OR EXISTS(SELECT 1 FROM v4_ops_private.growth_withdrawals)
 OR has_function_privilege('authenticated','public.v4_growth_discovery_tick()','EXECUTE')
 OR has_function_privilege('authenticated','public.v4_growth_notice_tick()','EXECUTE')
 OR has_function_privilege('authenticated','public.v4_growth_post_reviewed_credit(uuid)','EXECUTE')
 THEN RAISE EXCEPTION 'GROWTH_INITIAL_GATES_UNSAFE';END IF;
END $verify$;`;
process.stdout.write("BEGIN;\nSET LOCAL lock_timeout='5s';\n"+guard+"\n"+parts.join("\n\n")+"\n"+verify+"\nCOMMIT;\n");
