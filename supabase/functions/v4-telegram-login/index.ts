import {newListingPricePolicy} from "../_shared/marketplace-v4-sale-terms.ts";
import {cachedV4Rate} from "../_shared/v4-cached-rate.ts";
import {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {createRemoteJWKSet,jwtVerify} from "npm:jose@6.1.0";
import {base64url,pkceChallenge} from "./pkce.ts";
import {isPurchaseIntentAction,purchaseIntentAction} from "./purchase-intent.ts";
import {inspectPaymentEligibility} from "./payment-eligibility.ts";
import {recoverPaymentAttempts} from "./payment-attempt-recovery.ts";
import {claimPaymentFixture} from "./payment-fixture-claim.ts";
import {testWalletProofAction} from "./test-wallet-proof.ts";
import {fetchOwnAvatar} from "./avatar.ts";
import {telegramPhotoUrl} from "./photo-url.ts";
import {parseChannels,safeTelegramId,telegramRead,checkChannel,priceToNano,observeChannel} from "./offchain-channel.ts";
const origins=new Set(["https://ton-marketplace-cvj.pages.dev","https://freegment.com"]);
const issuer="https://oauth.telegram.org";
const jwks=createRemoteJWKSet(new URL(issuer+"/.well-known/jwks.json"),{timeoutDuration:8000});
const random=()=>base64url(crypto.getRandomValues(new Uint8Array(32)));

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
Deno.serve(async req=>{
 const origin=req.headers.get("origin")??"";
 if(!origins.has(origin))return new Response("Forbidden",{status:403});
 const redirect=origin+"/telegram-login";
 const headers={"Access-Control-Allow-Origin":origin,"Access-Control-Allow-Headers":"authorization,apikey,x-client-info,content-type","Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store","Vary":"Origin"};
 const reply=(status:number,body:Record<string,unknown>)=>Response.json(body,{status,headers});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers});
 if(req.method!=="POST")return reply(405,{success:false});
 let stage="configuration";
 const fail=(status:number,code:string)=>{console.warn("telegram-login",code);return reply(status,{success:false,code});};
 try{
  const clientId=Deno.env.get("V4_TELEGRAM_CLIENT_ID")??"",clientSecret=Deno.env.get("V4_TELEGRAM_CLIENT_SECRET")??"";
  if(Deno.env.get("V4_TELEGRAM_LOGIN_ENABLED")!=="true"||!/^\d+$/.test(clientId)||!clientSecret)return reply(200,{success:true,available:false});
  // R5 branch candidate only. No rollout while profile/avatar and remaining
  // business consumers still require their scoped RPCs and database cutover.
  if(Deno.env.get("V4_TELEGRAM_R5_CANDIDATE_ENABLED")!=="true")return reply(200,{success:true,available:false});
  const url=Deno.env.get("SUPABASE_URL"),secret=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")??JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS")??"{}").default;
  if(!url||!secret)return reply(503,{success:false});
  const db=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}});
  stage="session";
  const token=(req.headers.get("authorization")??"").match(/^Bearer\s+(.+)$/i)?.[1];
  if(!token)return fail(401,"SESSION_REQUIRED");
  const [user,claims]=await Promise.all([db.auth.getUser(token),db.auth.getClaims(token)]);
  const actor=user.data.user?.id,session=claims.data?.claims.session_id;
  if(user.error||claims.error||!user.data.user?.is_anonymous||!actor||claims.data?.claims.sub!==actor||typeof session!=="string"||!uuid.test(session))return fail(401,"SESSION_INVALID");
  const raw=await req.text();if(raw.length>250000)return reply(413,{success:false});
  const body=JSON.parse(raw),scope={p_actor:actor,p_session:session};
  if(raw.length>8192&&body.action!=="submit-offchain-appeal")return reply(413,{success:false});
  if(body.action==="status"){
   stage="status";
   const r=await db.from("v4_telegram_identities").select("telegram_id,username,display_name,picture_url,picture_data,verified_at,expires_at").eq("session_id",session).eq("actor",actor).gt("expires_at",new Date().toISOString()).maybeSingle();
   if(r.error)throw Error("Status unavailable");
   return reply(200,{success:true,available:true,identity:r.data});
  }
  if(body.action==="issue-offchain-test-wallet-proof"||body.action==="verify-offchain-test-wallet-proof"||body.action==="claim-offchain-payment-fixture"||body.action==="recover-offchain-payment-attempts"||body.action==="inspect-offchain-payment-eligibility"||isPurchaseIntentAction(body.action)||["my-offchain-wallet-assets","link-offchain-account","verify-offchain-channels","save-offchain-channels","list-offchain-channels","my-offchain-channels","delist-offchain-channel","my-offchain-orders","reserve-offchain-order","cancel-offchain-reservation","bind-offchain-recipient","request-offchain-delivery-cancel","offchain-testnet-offers","lock-offchain-testnet-pilot","submit-offchain-appeal","my-offchain-appeals","my-offchain-agreements","propose-offchain-agreement","vote-offchain-agreement"].includes(body.action)){
   stage="offchain";
   // Controlled pilot only. A durable per-account rate limit and persistence
   // must be added before general release. Never accept an actor ID from input.
   if(Deno.env.get("V4_OFFCHAIN_CHANNEL_PILOT_ENABLED")!=="true")return fail(503,"OFFCHAIN_NOT_RELEASED");
   const identity=await db.from("v4_telegram_identities").select("telegram_id,verified_at").eq("session_id",session).eq("actor",actor).gt("expires_at",new Date().toISOString()).maybeSingle();
   if(identity.error||!identity.data)return fail(403,"TELEGRAM_LOGIN_REQUIRED");
   const id=safeTelegramId(identity.data.telegram_id);
   const allowed=(Deno.env.get("V4_OFFCHAIN_CHANNEL_PILOT_TELEGRAM_IDS")??"").split(",").map(x=>x.trim());
   if(id===null||id<0||!allowed.includes(String(id)))return fail(403,"OFFCHAIN_PILOT_ONLY");
   const binding={p_actor:actor,p_session:session,p_id:String(id),p_verified_at:identity.data.verified_at};
   if(body.action==="issue-offchain-test-wallet-proof"||body.action==="verify-offchain-test-wallet-proof"){
    const enabled=Deno.env.get("V4_OFFCHAIN_PURCHASE_INTENT_PILOT_ENABLED")==="true"&&Deno.env.get("V4_OFFCHAIN_TEST_WALLET_PROOF_ENABLED")==="true";
    const result=await testWalletProofAction(body,binding,enabled,async(name,args)=>{const r=await db.rpc(name,args);return {data:r.data,error:r.error};});
    return reply(result.status,result.body);
   }
   if(body.action==="claim-offchain-payment-fixture"){
    const enabled=Deno.env.get("V4_OFFCHAIN_PURCHASE_INTENT_PILOT_ENABLED")==="true"&&Deno.env.get("V4_OFFCHAIN_PAYMENT_FIXTURE_CLAIM_ENABLED")==="true";
    const result=await claimPaymentFixture(body,binding,enabled,async(name,args)=>{const r=await db.rpc(name,args);return {data:r.data,error:r.error};});
    return reply(result.status,result.body);
   }
   if(body.action==="recover-offchain-payment-attempts"){
    const enabled=Deno.env.get("V4_OFFCHAIN_PURCHASE_INTENT_PILOT_ENABLED")==="true"&&Deno.env.get("V4_OFFCHAIN_ATTEMPT_RECOVERY_PILOT_ENABLED")==="true";
    const result=await recoverPaymentAttempts(body,binding,enabled,async(name,args)=>{const r=await db.rpc(name,args);return {data:r.data,error:r.error};});
    return reply(result.status,result.body);
   }
   if(body.action==="inspect-offchain-payment-eligibility"){
    const enabled=Deno.env.get("V4_OFFCHAIN_PURCHASE_INTENT_PILOT_ENABLED")==="true"&&Deno.env.get("V4_OFFCHAIN_PAYMENT_ELIGIBILITY_PILOT_ENABLED")==="true";
    const botToken=Deno.env.get("V4_TELEGRAM_BOT_TOKEN")??"";
    if(enabled&&(!/^\\d+:[A-Za-z0-9_-]+$/.test(botToken)||botToken.split(":")[0]!==clientId))return fail(503,"OFFCHAIN_BOT_NOT_CONFIGURED");
    const result=await inspectPaymentEligibility(body,binding,enabled,async(name,args)=>{const r=await db.rpc(name,args);return {data:r.data,error:r.error};},clientId,(method,params)=>telegramRead(botToken,method,params));
    return reply(result.status,result.body);
   }
   if(isPurchaseIntentAction(body.action)){
    const result=await purchaseIntentAction(body,binding,Deno.env.get("V4_OFFCHAIN_PURCHASE_INTENT_PILOT_ENABLED")==="true",async(name,args)=>{const r=await db.rpc(name,args);return {data:r.data,error:r.error};});
    return reply(result.status,result.body);
   }
   const walletAccountsEnabled=Deno.env.get("V4_OFFCHAIN_ACCOUNT_LINKS_ENABLED")==="true";
   if(body.action==="my-offchain-wallet-assets"||body.action==="link-offchain-account"){
    if(!walletAccountsEnabled)return reply(200,{success:true,available:false});
    if(body.telegram_id!==String(id))return fail(409,"TELEGRAM_LOGIN_CHANGED");
    if(typeof body.wallet!=="string"||!/^0:[0-9a-f]{64}$/.test(body.wallet))return fail(403,"OFFCHAIN_WALLET_REQUIRED");
    const args={...binding,p_wallet:body.wallet};
    if(body.action==="link-offchain-account"){
     const linked=await db.rpc("v4_offchain_link_account",args);
     if(linked.error)return fail(409,"OFFCHAIN_ACCOUNT_LINK_FAILED");
     if(linked.data!==true)return fail(409,"OFFCHAIN_ACCOUNT_ALREADY_LINKED");
    }
    const result=await db.rpc("v4_offchain_wallet_assets",args);
    if(result.error||!result.data)return fail(403,"OFFCHAIN_ACCOUNT_READ_FAILED");
    return reply(200,{success:true,available:true,wallet_assets:result.data});
   }
   if(["my-offchain-agreements","propose-offchain-agreement","vote-offchain-agreement"].includes(body.action)){
    if(typeof body.order_id!=="string"||!uuid.test(body.order_id))return fail(400,"OFFCHAIN_INVALID_ORDER");
    const base={...binding,p_order:body.order_id};
    if(body.action==="my-offchain-agreements"){const r=await db.rpc("v4_offchain_customer_agreements",base);if(r.error||!r.data)return fail(403,"OFFCHAIN_AGREEMENT_UNAVAILABLE");return reply(200,{success:true,available:true,agreements:r.data});}
    if(typeof body.request_id!=="string"||!uuid.test(body.request_id))return fail(400,"OFFCHAIN_INVALID_AGREEMENT");
    const args={...base,p_request:body.request_id};
    if(body.action==="propose-offchain-agreement"){
     if(typeof body.reason!=="string"||body.reason.trim().length<5||body.reason.length>1000||!["extend","split"].includes(body.kind)||(body.kind==="extend"?(!Number.isInteger(body.days)||body.days<1||body.days>7||body.buyer_nano!==null):(body.days!==null||typeof body.buyer_nano!=="string"||!/^(0|[1-9][0-9]{0,17})$/.test(body.buyer_nano))))return fail(400,"OFFCHAIN_INVALID_AGREEMENT");
     const r=await db.rpc("v4_offchain_propose_agreement",{...args,p_kind:body.kind,p_days:body.days,p_buyer:body.buyer_nano,p_reason:body.reason});if(r.error||r.data!==true)return fail(409,"OFFCHAIN_AGREEMENT_REJECTED");
    }else{
     if(typeof body.agreement_id!=="string"||!uuid.test(body.agreement_id)||typeof body.accept!=="boolean")return fail(400,"OFFCHAIN_INVALID_AGREEMENT");
     const r=await db.rpc("v4_offchain_vote_agreement",{...args,p_agreement:body.agreement_id,p_accept:body.accept});if(r.error||r.data!==true)return fail(409,"OFFCHAIN_AGREEMENT_REJECTED");
    }
    return reply(200,{success:true,available:true});
   }
   if(body.action==="submit-offchain-appeal"||body.action==="my-offchain-appeals"){
    if(typeof body.order_id!=="string"||!uuid.test(body.order_id))return fail(400,"OFFCHAIN_INVALID_ORDER");
    if(body.action==="submit-offchain-appeal"){
     if(typeof body.request_id!=="string"||!uuid.test(body.request_id)||typeof body.message!=="string"||body.message.trim().length<5||body.message.length>2000||(body.image!==null&&(typeof body.image!=="string"||body.image.length>240000)))return fail(400,"OFFCHAIN_INVALID_APPEAL");
     const r=await db.rpc("v4_offchain_submit_appeal",{...binding,p_order:body.order_id,p_request:body.request_id,p_message:body.message,p_image:body.image});
     if(r.error||r.data!==true)return fail(409,"OFFCHAIN_APPEAL_REJECTED");
     return reply(200,{success:true,available:true});
    }
    const r=await db.rpc("v4_offchain_customer_appeals",{...binding,p_order:body.order_id});
    if(r.error||!Array.isArray(r.data))return fail(403,"OFFCHAIN_APPEAL_UNAVAILABLE");
    return reply(200,{success:true,available:true,appeals:r.data});
   }
   if(body.action==="offchain-testnet-offers"||body.action==="lock-offchain-testnet-pilot"){
    if(Deno.env.get("V4_OFFCHAIN_TESTNET_BUSINESS_PILOT_ENABLED")!=="true")return fail(503,"OFFCHAIN_TESTNET_NOT_RELEASED");
    if(body.action==="offchain-testnet-offers"){
     const r=await db.rpc("v4_offchain_testnet_offer",{p_id:String(id)});
     if(r.error)return fail(503,"OFFCHAIN_STORAGE_UNAVAILABLE");
     return reply(200,{success:true,available:true,pilot_offers:r.data,payment_enabled:false});
    }
    if(typeof body.chat_id!=="string"||!/^-[1-9][0-9]{0,19}$/.test(body.chat_id)||typeof body.recipient!=="string"||!/^[a-z0-9_]{1,32}$/.test(body.recipient))return fail(400,"OFFCHAIN_INVALID_ORDER");
    const rate=await db.rpc("v4_offchain_claim_request",{p_id:String(id)});
    if(rate.error||rate.data!==true)return fail(429,"OFFCHAIN_RETRY_LATER");
    const p=await db.from("v4_offchain_testnet_pilot").select("chat_id,seller_id,recipient_id,recipient_username").eq("chat_id",body.chat_id).eq("buyer_id",String(id)).maybeSingle();
    if(p.error||!p.data||p.data.recipient_username!==body.recipient||!allowed.includes(p.data.seller_id)||!allowed.includes(p.data.recipient_id))return fail(403,"OFFCHAIN_PILOT_ONLY");
    const c=await db.from("v4_offchain_channels").select("chat_id,username,seller_telegram_id,revision,state,chat_type").eq("chat_id",body.chat_id).maybeSingle();
    if(c.error||!c.data||!["draft","delisted"].includes(c.data.state)||c.data.seller_telegram_id!==p.data.seller_id)return fail(409,"OFFCHAIN_LISTING_CHANGED");
    const seller=safeTelegramId(c.data.seller_telegram_id),chat=safeTelegramId(c.data.chat_id),botToken=Deno.env.get("V4_TELEGRAM_BOT_TOKEN")??"";
    if(seller===null||seller<0||chat===null||chat>=0||!/^\d+:[A-Za-z0-9_-]+$/.test(botToken)||botToken.split(":")[0]!==clientId)return fail(503,"OFFCHAIN_BOT_NOT_CONFIGURED");
    const bot=await telegramRead(botToken,"getMe",{}),botId=safeTelegramId(bot?.id);
    if(botId===null||String(botId)!==clientId||bot?.is_bot!==true)return fail(503,"OFFCHAIN_BOT_NOT_CONFIGURED");
    if(await observeChannel(chat,c.data.username,seller,botId,(method,params)=>telegramRead(botToken,method,params),c.data.chat_type)!=="verified")return fail(409,"OFFCHAIN_LISTING_CHANGED");
    const r=await db.rpc("v4_offchain_lock_testnet_pilot",{...binding,p_chat:c.data.chat_id,p_revision:c.data.revision,p_recipient:body.recipient});
    if(r.error||!r.data)return fail(409,"OFFCHAIN_PILOT_ORDER_REJECTED");
    return reply(200,{success:true,available:true,order_id:r.data,payment_enabled:false});
   }
   if(body.action==="bind-offchain-recipient"){
    if(typeof body.order_id!=="string"||!uuid.test(body.order_id))return fail(400,"OFFCHAIN_INVALID_ORDER");
    const rate=await db.rpc("v4_offchain_claim_request",{p_id:String(id)});
    if(rate.error||rate.data!==true)return fail(429,"OFFCHAIN_RETRY_LATER");
    const r=await db.rpc("v4_offchain_bind_recipient",{...binding,p_order:body.order_id});
    if(r.error||r.data!==true)return fail(409,"OFFCHAIN_RECIPIENT_NOT_VERIFIED");
    return reply(200,{success:true,available:true});
   }
   if(body.action==="request-offchain-delivery-cancel"){
    if(!/^pilot-v1:[a-f0-9]{64}$/.test(Deno.env.get("V4_OFFCHAIN_DELIVERY_PILOT_ENABLED")??"")||Deno.env.get("V4_OFFCHAIN_TESTNET_BUSINESS_PILOT_ENABLED")!=="true"||Deno.env.get("V4_OFFCHAIN_DELIVERY_NOTICE_PILOT_ENABLED")!=="true")return fail(503,"OFFCHAIN_NOT_RELEASED");
    if(typeof body.order_id!=="string"||!uuid.test(body.order_id))return fail(400,"OFFCHAIN_INVALID_ORDER");
    const r=await db.rpc("v4_offchain_request_pilot_cancel",{...binding,p_order:body.order_id});
    if(r.error||r.data!==true)return fail(409,"OFFCHAIN_CANCEL_FAILED");
    const orders=await db.rpc("v4_offchain_order_snapshot",{p_id:String(id)});
    if(orders.error)return fail(503,"OFFCHAIN_STORAGE_UNAVAILABLE");
    return reply(200,{success:true,available:true,orders:orders.data,payment_enabled:false});
   }
   if(body.action==="my-offchain-orders"||body.action==="cancel-offchain-reservation"||body.action==="reserve-offchain-order"){
    if(body.action==="cancel-offchain-reservation"){
     if(typeof body.order_id!=="string"||!uuid.test(body.order_id))return fail(400,"OFFCHAIN_INVALID_ORDER");
     const r=await db.rpc("v4_offchain_cancel_reservation",{...binding,p_order:body.order_id});
     if(r.error||r.data!==true)return fail(409,"OFFCHAIN_CANCEL_FAILED");
    }
    // 2026-12-08 accepted design: no unpaid business locks.
    // Legacy reservations remain readable/cancellable; never admit new ones,
    // even if an old environment flag or cached frontend is still enabled.
    if(body.action==="reserve-offchain-order")return fail(503,"OFFCHAIN_RESERVATIONS_DISABLED");
    const orders=await db.rpc("v4_offchain_order_snapshot",{p_id:String(id)});
    if(orders.error)return fail(503,"OFFCHAIN_STORAGE_UNAVAILABLE");
    return reply(200,{success:true,available:true,orders:orders.data,payment_enabled:false});
   }
   if(body.action==="my-offchain-channels"){
    const r=await db.rpc("v4_offchain_snapshot",{p_id:String(id)});
    if(r.error)return fail(503,"OFFCHAIN_STORAGE_UNAVAILABLE");
    const nativePolicy=walletAccountsEnabled?await db.rpc("v4_offchain_native_import_enabled"):null;
    if(nativePolicy?.error)console.warn("telegram-login OFFCHAIN_NATIVE_IMPORT_POLICY_UNAVAILABLE");
    const groupPolicy=walletAccountsEnabled?await db.rpc("v4_offchain_group_trade_enabled"):null;
    return reply(200,{success:true,available:true,assets:r.data,native_import_enabled:nativePolicy?.error==null&&nativePolicy?.data===true,group_trade_enabled:groupPolicy?.error==null&&groupPolicy?.data===true});
   }
   if(body.action==="delist-offchain-channel"){
    if(typeof body.chat_id!=="string"||!/^-[1-9][0-9]{0,19}$/.test(body.chat_id))return fail(400,"OFFCHAIN_INVALID_CHANNELS");
    const r=await db.rpc("v4_offchain_delist",{...binding,p_chat:body.chat_id});
    if(r.error)return fail(409,"OFFCHAIN_DELIST_FAILED");
    return reply(200,{success:true,available:true,assets:r.data});
   }
   const names=parseChannels(body.channels);
   if(!names)return fail(400,"OFFCHAIN_INVALID_CHANNELS");
   const listing=body.action==="list-offchain-channels";
   const saving=listing||body.action==="save-offchain-channels";
   if(saving&&walletAccountsEnabled&&(body.telegram_id!==String(id)||typeof body.wallet!=="string"||!/^0:[0-9a-f]{64}$/.test(body.wallet)))return fail(403,"OFFCHAIN_WALLET_REQUIRED");
   const prices=new Map<string,string>();
   if(listing){
    if(Deno.env.get("V4_OFFCHAIN_CHANNEL_LISTING_ENABLED")!=="true")return fail(503,"OFFCHAIN_LISTING_NOT_RELEASED");
    if(typeof body.wallet!=="string"||!/^0:[0-9a-f]{64}$/.test(body.wallet))return fail(403,"OFFCHAIN_WALLET_REQUIRED");
    if(!body.prices||typeof body.prices!=="object"||Array.isArray(body.prices))return fail(400,"OFFCHAIN_INVALID_PRICE");
    for(const name of names){const price=priceToNano(body.prices[name]);if(!price)return fail(400,"OFFCHAIN_INVALID_PRICE");prices.set(name,price)}
   }
   const rate=await db.rpc("v4_offchain_claim_request",{p_id:String(id)});
   if(rate.error)return fail(503,"OFFCHAIN_STORAGE_UNAVAILABLE");
   if(rate.data!==true)return fail(429,"OFFCHAIN_RETRY_LATER");
   const botToken=Deno.env.get("V4_TELEGRAM_BOT_TOKEN")??"";
   if(!/^\d+:[A-Za-z0-9_-]+$/.test(botToken)||botToken.split(":")[0]!==clientId)return fail(503,"OFFCHAIN_BOT_NOT_CONFIGURED");
   const bot=await telegramRead(botToken,"getMe",{});
   const botId=safeTelegramId(bot?.id);
   if(botId===null||botId<0||String(botId)!==clientId||bot?.is_bot!==true||typeof bot.username!=="string"||!/^[A-Za-z0-9_]{1,32}$/.test(bot.username))return fail(503,"OFFCHAIN_BOT_NOT_CONFIGURED");
   const groupPolicy=walletAccountsEnabled?await db.rpc("v4_offchain_group_trade_enabled"):null;
   const allowGroups=groupPolicy?.error==null&&groupPolicy?.data===true;
   const results=[];
   for(let i=0;i<names.length;i+=2){
    results.push(...await Promise.all(names.slice(i,i+2).map(name=>checkChannel(name,id,botId,(method,params)=>telegramRead(botToken,method,params),allowGroups))));
   }
   const current=await db.from("v4_telegram_identities").select("telegram_id").eq("session_id",session).eq("actor",actor).eq("telegram_id",identity.data.telegram_id).eq("verified_at",identity.data.verified_at).gt("expires_at",new Date().toISOString()).maybeSingle();
   if(current.error||!current.data)return fail(409,"TELEGRAM_LOGIN_CHANGED");
   if(saving){
    if(results.some(r=>r.status!=="verified"||!r.chat_id))return reply(200,{success:true,available:true,bot_username:bot.username,channels:results,saved:false});
    // The current channel listing API has no finite duration field. Do not
    // admit high-value indefinite listings until the duration upgrade lands.
    // Validate every row against one fresh server quote before the batch RPC.
    if(listing){
     let quote;try{quote=await cachedV4Rate()}catch{return fail(503,"OFFCHAIN_RATE_UNAVAILABLE")}
     for(const price of prices.values()){
      const policy=newListingPricePolicy({priceNano:BigInt(price),rateMicros:quote.micros,mode:"fixed",durationSeconds:0});
      if(policy)return fail(400,policy);
     }
    }
    const rows=results.map(r=>({chat_id:r.chat_id,chat_type:r.chat_type,username:r.username,title:r.title??"",price_nano:listing?prices.get(r.username):null}));
    const saved=await db.rpc(walletAccountsEnabled?"v4_offchain_save_linked":"v4_offchain_save",{...binding,p_rows:rows,p_wallet:listing||walletAccountsEnabled?body.wallet:null});
    if(saved.error){
     const code=saved.error.message;
     if(walletAccountsEnabled&&(code==="OFFCHAIN_EXISTING_PAYOUT_MISMATCH"||code==="OFFCHAIN_EXISTING_LISTING_DRAFT"))return fail(409,code);
     return fail(409,"OFFCHAIN_SAVE_FAILED");
    }
    return reply(200,{success:true,available:true,bot_username:bot.username,channels:results,assets:saved.data,saved:true});
   }
   return reply(200,{success:true,available:true,bot_username:bot.username,channels:results});
  }
  if(body.action==="refresh-avatar"){
   stage="avatar";
   const botToken=Deno.env.get("V4_TELEGRAM_BOT_TOKEN")??"";
   if(!botToken||botToken.split(":")[0]!==clientId)return fail(503,"AVATAR_BOT_NOT_CONFIGURED");
   const now=new Date().toISOString(),cutoff=new Date(Date.now()-60000).toISOString();
   // Atomic per-session cooldown; never accept a Telegram ID from request data.
   const claim=await db.from("v4_telegram_identities").update({avatar_checked_at:now}).eq("session_id",session).eq("actor",actor).gt("expires_at",now).or("avatar_checked_at.is.null,avatar_checked_at.lt."+cutoff).select("telegram_id,verified_at").maybeSingle();
   if(claim.error)return fail(503,"AVATAR_CHECK_FAILED");
   if(!claim.data)return fail(429,"AVATAR_RETRY_LATER");
   const photo=await fetchOwnAvatar(botToken,clientId,claim.data.telegram_id,fetch,code=>console.warn("telegram-login",code));
   if(!photo)return fail(404,"AVATAR_NOT_AVAILABLE");
   const saved=await db.from("v4_telegram_identities").update({picture_data:photo}).eq("session_id",session).eq("actor",actor).eq("telegram_id",claim.data.telegram_id).eq("verified_at",claim.data.verified_at).gt("expires_at",new Date().toISOString()).select("session_id").maybeSingle();
   if(saved.error||!saved.data)return fail(409,"AVATAR_SESSION_CHANGED");
   return reply(200,{success:true,available:true});
  }
  if(body.action==="logout"){
   stage="logout";
   // Bind logout to the revision observed by the initiating client. Never
   // resolve a newer identity for a delayed logout or fall back to legacy RPC.
   if(typeof body.telegram_id!=="string"||!/^[1-9][0-9]{0,19}$/.test(body.telegram_id)||typeof body.verified_at!=="string"||body.verified_at.length>64||!Number.isFinite(Date.parse(body.verified_at)))return fail(409,"LOGOUT_REVISION_REQUIRED");
   const r=await db.rpc("r5_oauth_logout",{...scope,p_id:body.telegram_id,p_verified_at:body.verified_at});
   if(r.error||r.data!==true)return fail(409,"LOGOUT_UNCONFIRMED");
   return reply(200,{success:true,available:true});
  }
  if(body.action==="start"){
   stage="start";
   const state=random(),verifier=random(),nonce=random();
   const challenge=await pkceChallenge(verifier);
   const r=await db.rpc("r5_oauth_start",{...scope,p_state:state,p_verifier:verifier,p_nonce:nonce});
   if(r.error)return fail(503,"CHALLENGE_CREATE_FAILED");
   if(r.data!==true)return fail(429,"CHALLENGE_RATE_LIMIT");
   const target=new URL(issuer+"/auth");target.search=new URLSearchParams({client_id:clientId,redirect_uri:redirect,response_type:"code",scope:"openid profile",state,nonce,code_challenge:challenge,code_challenge_method:"S256"}).toString();
   return reply(200,{success:true,available:true,url:target.href});
  }
  if(body.action==="finish"){
   stage="claim";
   if(typeof body.state!=="string"||!/^[A-Za-z0-9_-]{43}$/.test(body.state)||typeof body.code!=="string"||!body.code||body.code.length>4096)return reply(400,{success:false});
   const r=await db.rpc("r5_oauth_claim",{...scope,p_state:body.state});
   if(r.error)return fail(503,"CHALLENGE_READ_FAILED");
   if(!Array.isArray(r.data)||r.data.length!==1)return fail(403,"CHALLENGE_EXPIRED_OR_USED");
   const challenge=r.data[0];
   stage="exchange";
   const res=await fetch(issuer+"/token",{method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),headers:{"Content-Type":"application/x-www-form-urlencoded","Authorization":"Basic "+btoa(clientId+":"+clientSecret)},body:new URLSearchParams({grant_type:"authorization_code",code:body.code,redirect_uri:redirect,client_id:clientId,code_verifier:challenge.verifier})});
   if(!res.ok)return fail(502,"TELEGRAM_TOKEN_HTTP_"+res.status);
   const data=await res.json();if(typeof data.id_token!=="string"||data.id_token.length>32768)throw Error("Invalid token");
   stage="signature";
   const {payload}=await jwtVerify(data.id_token,jwks,{issuer,audience:clientId,algorithms:["RS256"],requiredClaims:["sub","iat","exp","nonce"],maxTokenAge:"5m",clockTolerance:10});
   stage="identity";
   if(payload.nonce!==challenge.nonce||typeof payload.sub!=="string"||payload.sub.length>128)return fail(403,"IDENTITY_CLAIMS_INVALID");
   const id=typeof payload.id==="number"&&Number.isSafeInteger(payload.id)?String(payload.id):typeof payload.id==="string"?payload.id:"";
   if(!/^[1-9][0-9]{0,19}$/.test(id))return fail(403,"TELEGRAM_ID_MISSING");
   const username=typeof payload.preferred_username==="string"&&/^[A-Za-z0-9_]{1,32}$/.test(payload.preferred_username)?payload.preferred_username:null;
   const name=typeof payload.name==="string"?payload.name.slice(0,200):null;
   const picture=telegramPhotoUrl(payload.picture);
   let photoType="missing";
   if(typeof payload.picture==="string"&&payload.picture){try{const u=new URL(payload.picture);photoType=u.hostname==="t.me"?"tme":u.hostname.endsWith(".telesco.pe")?"telesco":u.hostname.endsWith(".telegram-cdn.org")?"telegram_cdn":"other_host"}catch{photoType="invalid_url"}}
   console.info("telegram-login",picture?"PHOTO_CLAIM_ACCEPTED":"PHOTO_CLAIM_"+photoType.toUpperCase());
   stage="persist";
   const done=await db.rpc("r5_oauth_finish_profile",{...scope,p_state:body.state,p_id:id,p_subject:payload.sub,p_username:username,p_name:name,p_picture:picture});
   if(done.error||done.data!==true)throw Error("Login no longer valid");
   return reply(200,{success:true,available:true});
  }
  return reply(400,{success:false});
 }catch{return fail(400,"LOGIN_"+stage.toUpperCase()+"_FAILED")}
});
