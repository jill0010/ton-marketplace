import {PREMIUM_STABLECOIN_ROUTES} from "../_shared/v4-premium-stablecoin-routes.ts";
import {discoverTonInvoice,verifyTonInvoice,probeTonRoute} from "../_shared/v4-premium-ton-proof.ts";
import {discoverTronInvoice,verifyTronInvoice,probeTronRoute} from "../_shared/v4-premium-tron-proof.ts";
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {discoverEvmInvoice,verifyEvmInvoice,probeEvmRoute} from "../_shared/v4-premium-evm-proof.ts";
import {notifyPremiumPayment} from "../_shared/v4-premium-payment-notification.ts";
async function equal(a:string|null,b:string|undefined){
 if(!a||!b||a.length<48||b.length<48||a.length>256||b.length>256)return false;
 const enc=new TextEncoder(),[x,y]=await Promise.all([a,b].map(v=>crypto.subtle.digest("SHA-256",enc.encode(v))));
 const aa=new Uint8Array(x),bb=new Uint8Array(y);let d=0;for(let j=0;j<aa.length;j++)d|=aa[j]^bb[j];return d===0;
}
Deno.serve(async req=>{
 const reply=(status:number,body:Record<string,unknown>)=>Response.json(body,{status,headers:{"cache-control":"no-store"}});
 try{
  if(req.method!=="POST"||req.headers.has("origin")||!await equal(req.headers.get("x-v4-premium-observer-token"),Deno.env.get("V4_PREMIUM_OBSERVER_TOKEN")))return reply(403,{success:false});
  // Explicit authenticated read-only probe; available only while checkout and scanner are disabled.
  const probe=req.headers.get("x-v4-premium-preflight");
  if(probe!==null){
   if(Deno.env.get("V4_PREMIUM_STABLECOIN_RELEASED")==="true"||Deno.env.get("V4_PREMIUM_AUTO_SCAN_ENABLED")==="true")return reply(409,{success:false,error:"Disable release before preflight"});
   if(probe==="BOT"){
    const token=Deno.env.get("TELEGRAM_BOT_TOKEN"),chatId=Deno.env.get("TELEGRAM_ADMIN_CHAT_ID");
    const notificationEnabled=Deno.env.get("V4_PREMIUM_PAID_BOT_ENABLED")==="true";
    if(!token||!chatId)return reply(503,{success:false,botConfigured:false,notificationEnabled,readOnly:true,mayBroadcast:false});
    try{
     const [me,chat]=await Promise.all(["getMe","getChat"].map(method=>fetch("https://api.telegram.org/bot"+token+"/"+method,{method:"POST",redirect:"error",headers:{"content-type":"application/json"},body:JSON.stringify(method==="getChat"?{chat_id:chatId}:{}),signal:AbortSignal.timeout(8000)}).then(r=>r.json())));
     const botIdentityMatches=me.ok===true&&me.result?.username?.toLowerCase()==="nfttzbot";
     const chatAccessible=chat.ok===true&&String(chat.result?.id)===String(chatId);
     return reply(botIdentityMatches&&chatAccessible?200:503,{success:botIdentityMatches&&chatAccessible,botConfigured:true,botIdentityMatches,chatAccessible,notificationEnabled,readOnly:true,mayBroadcast:false});
    }catch{return reply(503,{success:false,botConfigured:true,readOnly:true,mayBroadcast:false})}
   }
   const route=PREMIUM_STABLECOIN_ROUTES.find(r=>r.currency+"_"+r.network===probe);
   if(!route)return reply(400,{success:false,error:"Unknown preflight route"});
   const candidate={token:route.token_identifier,decimals:route.decimals},pair=req.headers.get("x-v4-premium-probe-pair")??"configured";
   const allowedPairs=probe==="USDC_Base"?["configured","primary_alternative","secondary_alternative","primary_blockpi","primary_alchemy_public"]:probe==="USDT_BSC"?["configured","primary_alternative","secondary_alternative"]:["configured"];
   if(!allowedPairs.includes(pair))return reply(400,{success:false,error:"Unsupported probe pair"});
   const result=route.network==="TON"?await probeTonRoute(route.receiver):route.network==="TRX"?await probeTronRoute(route.receiver):await probeEvmRoute(route.network,route.receiver,candidate.token,candidate.decimals,pair);
   return reply(result.ok?200:503,{success:result.ok,route:probe,...result,readOnly:true,mayBroadcast:false});
  }
  if(Deno.env.get("V4_PREMIUM_AUTO_SCAN_ENABLED")!=="true")return reply(503,{success:false,error:"Observer not released"});
  const url=Deno.env.get("SUPABASE_URL"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  if(!url||!secret)return reply(503,{success:false});
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:pending,error}=await db.rpc("v4_claim_premium_evm_scan");
  if(error)return reply(503,{success:false});
  const i=Array.isArray(pending)?pending[0]:pending;
  let confirmed=false,scanError=false;
  if(i?.id){
   let candidates:string[]=[],failure='scan_unresolved',nextBlock:string|null=null,complete=false;
   try{
    const tron=i.network==="TRX",ton=i.network==="TON";
    const route=PREMIUM_STABLECOIN_ROUTES.find(r=>r.currency===i.currency&&r.network===i.network);
    if(!route||i.token_identifier!==route.token_identifier||i.receiver!==route.receiver)throw Error("Invoice route binding mismatch");
    if(Deno.env.get(ton?"V4_PREMIUM_TON_VERIFY_ENABLED":tron?"V4_PREMIUM_TRON_VERIFY_ENABLED":"V4_PREMIUM_EVM_VERIFY_ENABLED")!=="true")throw Error("Network observer disabled");
    let hashes:string[];
    if(ton||tron) hashes=ton?await discoverTonInvoice(i):await discoverTronInvoice(i);
    else {
     const progress=i.scan_complete===true?{hashes:[],nextBlock:i.next_scan_block??null,complete:true}:await discoverEvmInvoice(i,i.next_scan_block??null);
     hashes=progress.hashes;nextBlock=progress.nextBlock;complete=progress.complete;
    }
    candidates=hashes;
    const matches=[];
    // If a candidate cannot be resolved, retry rather than silently accepting a different one.
    for(const hash of hashes)matches.push(ton?await verifyTonInvoice(i,hash):tron?await verifyTronInvoice(i,hash):await verifyEvmInvoice(i,hash));
    if(matches.length===1){
     failure='reconciliation_failed';
     const p=matches[0],{data,error}=await db.rpc(ton?"v4_promote_premium_ton_payment":tron?"v4_promote_premium_tron_payment":"v4_promote_premium_evm_payment",{p_invoice_id:i.id,p_event_id:p.eventId,p_evidence:p});
     if(error||data!==i.id)throw Error("Reconciliation failed");
     confirmed=true;
    }else if(matches.length>1){failure='multiple_candidates';throw Error("Multiple candidate payments; review required")}
    else if(Date.parse(i.expires_at)<Date.now()-86400000){failure="expired_unresolved";const {error}=await db.rpc("v4_record_premium_payment_exception",{p_invoice_id:i.id,p_lease_id:i.lease_id,p_reason:failure,p_hashes:[]});if(error)throw Error("Diagnostic unavailable")}
   }catch(cause){
    if(i.network==="TON"){
     const m=cause instanceof Error?cause.message:"";
     const known=/^(?:TON provider disagreement|Reconciliation failed|Invoice route binding mismatch|Network observer disabled|Multiple candidate payments; review required|Invalid TON invoice|Invalid history|Unstable pagination|Ambiguous TON history|TON history pagination limit|TON (?:runGetMethod|transactions|masterchainInfo|blocks) (?:HTTP [1-5][0-9]{2}|transport failure|invalid JSON))$/;
     console.warn("Premium TON scan failure stage="+failure+" reason="+(known.test(m)?m:"receipt verification failed"));
    }
    scanError=true;
    const {error:diagnosticError}=await db.rpc("v4_record_premium_payment_exception",{p_invoice_id:i.id,p_lease_id:i.lease_id,p_reason:failure,p_hashes:candidates.slice(0,20)});
    if(diagnosticError)console.error("Unable to persist Premium scan diagnostic");
   }
   const {data:finished,error:finishError}=await db.rpc("v4_finish_premium_free_scan",{p_invoice_id:i.id,p_lease_id:i.lease_id,p_failed:scanError,p_next_block:!scanError&&!candidates.length?nextBlock:null,p_complete:!scanError&&!candidates.length&&complete});
   if(finishError||finished!==true)scanError=true;
  }
  // Independent retry of confirmed but unnotified orders.
  const {data:notifications}=await db.rpc("v4_pending_premium_paid_notifications");
  let notified=0;
  for(const row of (Array.isArray(notifications)?notifications:[]).slice(0,3))if(await notifyPremiumPayment(db,row.order_id))notified++;
  return reply(scanError?503:200,{success:!scanError,scanned:!!i?.id,confirmed,notified,mayBroadcast:false});
 }catch{return reply(503,{success:false,mayBroadcast:false})}
});
