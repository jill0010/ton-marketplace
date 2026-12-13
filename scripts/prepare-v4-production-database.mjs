// Emit an atomic *fresh, dormant* production database installation. No connection.
import {readFileSync} from "node:fs";
const root=new URL("../supabase/operations/",import.meta.url);
const files=["v4-admin-controls.sql","v4-signed-rate.sql","v4-nft-auctions.sql","v4-nft-auctions-broadcast.sql","v4-nft-auctions-testnet-pilot.sql","v4-nft-auctions-customer-alerts.sql","v4-nft-auctions-pilot-review.sql","v4-data-foundation.sql","v4-data-foundation-identity.sql","v4-data-foundation-ledger.sql","v4-data-foundation-rates.sql","v4-admin-center.sql","v4-admin-center-sources.sql","v4-admin-center-business-bots.sql","v4-admin-center-language.sql","v4-admin-center-layout.sql","v4-admin-center-translation-bots.sql","v4-admin-center-workspace.sql","v4-admin-center-formal-mfa.sql","v4-admin-center-session-ux.sql","v4-admin-center-bot-identity.sql","v4-admin-center-customer-dispatch.sql","v4-admin-center-customer-poll.sql"];
const deferred=[
  {
    "file": "v4-data-foundation.sql",
    "from": "DROP TRIGGER IF EXISTS v4_admit_manual_listing ON public.products;",
    "to": "FOR EACH ROW EXECUTE FUNCTION v4_data_internal.admit_manual_listing();"
  },
  {
    "file": "v4-data-foundation-identity.sql",
    "from": "DROP TRIGGER IF EXISTS v4_guard_nft_listing ON public.products;",
    "to": "FOR EACH ROW EXECUTE FUNCTION v4_data_internal.guard_nft_listing();"
  },
  {
    "file": "v4-data-foundation-rates.sql",
    "from": "DROP TRIGGER IF EXISTS v4_capture_channel_rate ON public.v4_offchain_channels;",
    "to": "FOR EACH ROW EXECUTE FUNCTION v4_data_internal.capture_listing_rate();"
  }
];
const guard="DO $stage$\nDECLARE name text;\nBEGIN\n IF to_regnamespace('v4_ops_private') IS NOT NULL OR to_regnamespace('v4_data_internal') IS NOT NULL THEN RAISE EXCEPTION 'Existing V4 staged schema; inspect rather than overwrite'; END IF;\n FOREACH name IN ARRAY ARRAY['public.v4_admin_controls','public.v4_admin_control_audit','public.v4_spot_rate_cache','public.v4_nft_auctions','public.v4_nft_auction_drafts','public.v4_nft_auction_bids','public.v4_auction_listing_requests','public.v4_manual_listing_versions','public.v4_listing_rate_snapshots','public.v4_nft_listing_conflicts','public.v4_trade_order_ledger'] LOOP\n IF to_regclass(name) IS NOT NULL THEN RAISE EXCEPTION 'Existing relation: %',name; END IF;\n END LOOP;\n IF EXISTS(SELECT 1 FROM public.products WHERE product_metadata->>'chain_version'='v4-mainnet') THEN RAISE EXCEPTION 'Existing V4 mainnet product; coordinated upgrade required'; END IF;\n IF EXISTS(SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid IN ('public.products'::regclass,'public.v4_offchain_channels'::regclass) AND tgname IN ('v4_admit_manual_listing','v4_guard_nft_listing','v4_capture_channel_rate')) THEN RAISE EXCEPTION 'Existing listing trigger; coordinated upgrade required'; END IF;\nEND $stage$;";
const end="-- Keep new paths closed; do not affect legacy orders or existing products.\nUPDATE public.v4_admin_controls SET paused=ARRAY['checkout','listing','negotiation']::text[] WHERE id=1;\nUPDATE public.v4_auction_business_settings SET drafts_enabled=false WHERE id=1;\nDO $stage$\nBEGIN\n IF (SELECT count(*) FROM public.v4_admin_controls WHERE id=1 AND paused @> ARRAY['checkout','listing','negotiation']::text[])<>1\n OR (SELECT count(*) FROM public.v4_auction_business_settings WHERE id=1 AND NOT drafts_enabled)<>1\n OR EXISTS(SELECT 1 FROM public.v4_spot_rate_cache)\n OR EXISTS(SELECT 1 FROM public.v4_nft_auctions)\n OR EXISTS(SELECT 1 FROM v4_ops_private.members)\n OR EXISTS(SELECT 1 FROM v4_ops_private.root_config WHERE activated)\n OR EXISTS(SELECT 1 FROM v4_ops_private.bot_policy WHERE internal_enabled OR staff_ads_reject)\n OR EXISTS(SELECT 1 FROM v4_ops_private.translation_policy WHERE enabled)\n OR EXISTS(SELECT 1 FROM public.v4_nft_auction_broadcast_settings WHERE enabled)\n OR EXISTS(SELECT 1 FROM pg_catalog.pg_trigger WHERE tgname IN ('v4_admit_manual_listing','v4_guard_nft_listing','v4_capture_channel_rate'))\n THEN RAISE EXCEPTION 'Staged release safety invariant failed';END IF;\nEND $stage$;";
function body(file){
 const sql=readFileSync(new URL(file,root),"utf8").trim();
 const start=sql.match(/^(?:--[^\n]*\n\s*)*begin;\s*/i);
 const finish=sql.match(/commit;\s*$/i);
 if(!start||!finish||finish.index<start[0].length)throw Error("Unexpected transaction wrapper "+file);
 let result=sql.slice(start[0].length,finish.index).trim();
 if(/^\s*(begin|commit|rollback);\s*$/im.test(result))throw Error("Nested transaction "+file);
 for(const d of deferred.filter(d=>d.file===file)){
  const i=result.indexOf(d.from),j=result.indexOf(d.to,i);
  if(i<0||j<i||result.indexOf(d.from,i+1)!==-1)throw Error("Deferred trigger anchor changed "+file);
  result=result.slice(0,i)+"-- Existing-table trigger deferred until coordinated rate readiness.\n"+result.slice(j+d.to.length);
 }
 return "-- "+file+"\n"+result;
}
const preflight=readFileSync(new URL("v4-admin-center-preflight.sql",root),"utf8").trim().replace(/;\s*$/,"");
const adminGuard="DO $install$ DECLARE readiness record; BEGIN SELECT * INTO readiness FROM ("+preflight+") q; IF readiness.ready_for_fresh_admin_schema IS DISTINCT FROM true THEN RAISE EXCEPTION 'ADMIN_INSTALL_BLOCKED: %',readiness.blockers; END IF; END $install$;";
const foundation=files.slice(0,11).map(body),admin=files.slice(11).map(body);
process.stdout.write("BEGIN;\nSET LOCAL lock_timeout='5s';\n"+guard+"\n"+foundation.join("\n\n")+"\n"+adminGuard+"\n"+admin.join("\n\n")+"\n"+end+"\nCOMMIT;\n");
