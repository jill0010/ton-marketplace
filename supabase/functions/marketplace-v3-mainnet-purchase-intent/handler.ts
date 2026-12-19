type AnchorQuote={network:-3|-239;marketplace:string;buyer:string;productId:bigint;anchorMicros:bigint;listingExpiry:number;rateMicros:bigint;observedAt:number;feeBps:number;queryId:bigint;deadline:number};
// S09 single Mainnet checkout integration. Persist only an unsigned purchase
// intent, never a chain order or proof. The browser receives an immutable
// query ID and deadline; TON Connect is the only payment transport.
import {Address} from "npm:@ton/core@0.63.1";
import {fixedBuyerAdmissionKey} from "../_shared/fixed-buyer-wallet.ts";
import { getV4MainnetBinding, v4MainnetReleaseReady } from "../_shared/marketplace-v4-release.ts";

import type {createClient} from "npm:@supabase/supabase-js@2.118.0";
// Local strict parser keeps this function independently deployable.
function extractV3TestnetGetterStack(input:unknown,maxEntries=8):Array<Record<string,unknown>>{
 if(!input||typeof input!=="object"||Array.isArray(input))throw Error("Invalid getter response");
 const root=input as Record<string,unknown>;
 const data=root.result&&typeof root.result==="object"&&!Array.isArray(root.result)?
  root.result as Record<string,unknown>:root;
 if(root.ok===false||root.success===false||data.ok===false||data.success===false||
    data.exit_code!==0||!Array.isArray(data.stack)||data.stack.length>maxEntries)
  throw Error("Mainnet getter failed");
 const entries:Array<Record<string,unknown>>=[];
 for(const value of data.stack){
  if(!value||typeof value!=="object"||Array.isArray(value))throw Error("Invalid stack");
  const entry=value as Record<string,unknown>;
  if(!["num","null","cell","slice","tuple","list"].includes(String(entry.type)))
   throw Error("Invalid stack type");
  entries.push(entry);
 }
 return entries;
}

const HOST="https://qmvvlkierfiogituccbo.supabase.co";
const MAINNET=Address.parse("EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg");
const S09_RELIST_PRODUCT_UUID="68174374-e52e-46d3-9a71-e1c4180498d9";
const S09_RELIST_NFT=Address.parse("EQCaAbklhCSAAAMakcXY6mBjKLClnb_kw98waK8YgGYnvp76");
const MAX_UINT64=18446744073709551615n;
const ORIGINS=new Set(["https://ton-marketplace-cvj.pages.dev", "https://freegment.com","http://localhost:5173"]);
function allowedOrigin(input:string){
 if(ORIGINS.has(input))return true;
 try {
  const u=new URL(input),suffix=".ton-marketplace-cvj.pages.dev";
  const sub=u.hostname.endsWith(suffix)?u.hostname.slice(0,-suffix.length):"";
  return u.protocol==="https:"&&u.port===""&&u.username===""&&u.password===""&&
   u.pathname==="/"&&/^[a-z0-9-]+$/.test(sub);
 } catch{return false;}
}
function headers(origin:string){return {
 "Access-Control-Allow-Origin":origin,
 "Access-Control-Allow-Headers":"authorization,apikey,x-client-info,content-type",
 "Access-Control-Allow-Methods":"POST,OPTIONS","Cache-Control":"no-store","Vary":"Origin"
};}
function reply(origin:string,code:number,body:Record<string,unknown>){
 return Response.json(body,{status:code,headers:headers(origin)});
}
function decimal(input:unknown,max=MAX_UINT64):string{
 if(typeof input!=="string"||!/^[1-9][0-9]{0,19}$/.test(input)||BigInt(input)>max)
  throw Error("Invalid unsigned Mainnet integer");
 return BigInt(input).toString(10);
}
function rawAccount(input:unknown):string{
 if(typeof input!=="string"||input.length>128)throw Error("Invalid buyer account");
 const address=Address.parse(input);
 if(address.workChain!==0||address.equals(MAINNET))throw Error("Wrong buyer network");
 return address.toRawString().toLowerCase();
}
function nanos(price:unknown):bigint{
 if(typeof price!=="string"&&typeof price!=="number")throw Error("Invalid catalog price");
 const value=String(price);
 if(!/^(0|[1-9][0-9]*)(?:\.[0-9]{1,9})?$/.test(value))throw Error("Invalid TON precision");
 const [whole,frac=""]=value.split(".");
 return BigInt(whole)*1000000000n+BigInt((frac+"000000000").slice(0,9));
}
function database(env:(key:string)=>string|undefined,client:typeof createClient){
 const url=env("SUPABASE_URL")??"";
 const parsed=new URL(url);
 if(parsed.origin!==HOST||parsed.username||parsed.password||parsed.search||parsed.hash||
    !["","/"].includes(parsed.pathname))throw Error("Invalid production Supabase origin");
 let secret="";
 try{
  const keys=JSON.parse(env("SUPABASE_SECRET_KEYS")??"null");
  if(keys&&typeof keys.default==="string")secret=keys.default.trim();
 }catch{/* legacy compatibility below */}
 if(!secret)secret=env("SUPABASE_SERVICE_ROLE_KEY")??"";
 if(secret.length<20||secret.length>512)throw Error("Server database key unavailable");
 return client(parsed.origin,secret,{auth:{persistSession:false,autoRefreshToken:false}});
}
async function getter(fetcher:typeof fetch,apiKey:string,method:string,id:string){
 const res=await fetcher("https://toncenter.com/api/v3/runGetMethod",{
  method:"POST",headers:{"content-type":"application/json","x-api-key":apiKey},
  body:JSON.stringify({address:MAINNET.toRawString(),method,
   stack:[{type:"num",value:id}]}),redirect:"error",signal:AbortSignal.timeout(9000)
 });
 if(!res.ok)throw Error("Mainnet listing getter unavailable");
 const payload:unknown=await res.json();
 return extractV3TestnetGetterStack(payload as Record<string,unknown>,11);
}
function number(value:unknown):bigint{
 const item=value as {type?:unknown;value?:unknown};
 if(item?.type!=="num"||typeof item.value!=="string"||
    !/^(?:-?[0-9]+|-?0x[0-9a-f]+)$/i.test(item.value))throw Error("Invalid chain numeric field");
 return item.value.startsWith("-0x")?-BigInt(item.value.slice(1)):BigInt(item.value);
}
function activeProduct(stack:Record<string,unknown>[],id:string,price:bigint):boolean{
 const nested=stack.length===1?stack[0] as {type?:unknown;items?:unknown}:null;
 const fields=stack.length===10||stack.length===11?stack.slice(0,10):
  nested?.type==="tuple"&&Array.isArray(nested.items)?nested.items:null;
 return !!fields&&fields.length===10&&number(fields[0])===BigInt(id)&&
  number(fields[3])===price&&number(fields[7])===2n;
}
function randomQueryId():string{
 // 52 random bits: collision-resistant while preserving exact numeric JSON
 // round trips through PostgREST and JavaScript (under MAX_SAFE_INTEGER).
 const bytes=new Uint8Array(7);crypto.getRandomValues(bytes);bytes[0]&=0x0f;
 let value=0n;for(const b of bytes)value=(value<<8n)|BigInt(b);
 return (value+1n).toString(10);
}
export function createPurchaseIntentHandler(ports:{
 env:(key:string)=>string|undefined;client:typeof createClient;now:()=>number;fetcher:typeof fetch;
 control:(op:"checkout",kind?:unknown,item?:unknown,anchored?:boolean)=>Promise<boolean>;
 signAnchor:(q:AnchorQuote,seed:Uint8Array,key:bigint,now:number)=>{price:bigint;payload:string};
}){
 const {env,client,now,fetcher,control,signAnchor}=ports;
 return async(req:Request):Promise<Response>=>{
 const origin=req.headers.get("origin")??"";
 if(!allowedOrigin(origin))return new Response("Forbidden",{status:403});
 if(req.method==="OPTIONS")return new Response(null,{status:204,headers:headers(origin)});
 if(req.method!=="POST")return reply(origin,405,{success:false,error:"POST required"});
 const len=Number(req.headers.get("content-length")??"0");
 if(!Number.isSafeInteger(len)||len>2048)return reply(origin,413,{success:false});
 try{
  const raw=await req.text();
  if(raw.length>2048)throw Error("Purchase request too large");
  const body:unknown=JSON.parse(raw);
  if(!body||typeof body!=="object"||Array.isArray(body))throw Error("Invalid input");
  const x=body as Record<string,unknown>;
  const v4=x.chain_version==="v4-mainnet";
  const fields=["buyer_address","marketplace_address","price_nano","product_id","product_uuid",...(v4?["chain_version"]:[])];
  if(Object.keys(x).sort().join(",")!==fields.sort().join(","))
   throw Error("Unexpected purchase input");
  const productId=decimal(x.product_id);
  if(typeof x.product_uuid!=="string"||
     !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x.product_uuid))
   throw Error("Invalid catalog product");
  const binding=v4?getV4MainnetBinding():null;
  if(v4&&(!binding||!v4MainnetReleaseReady(k=>env(k))))
   throw Error("V4 Mainnet checkout not approved");
  const marketplace=v4?Address.parse(binding!.marketplace):MAINNET;
  if(typeof x.marketplace_address!=="string"||x.marketplace_address.length>128||
     !Address.parse(x.marketplace_address).equals(marketplace))
   throw Error("Unpinned Mainnet contract");
  const buyer=rawAccount(x.buyer_address);
  if(Address.parse(buyer).equals(marketplace))throw Error("Wrong buyer account");
  const catalogPrice=BigInt(decimal(x.price_nano,(1n<<120n)-1n));
  let price=catalogPrice,anchorQuote:Omit<AnchorQuote,"queryId"|"deadline">|null=null,quoteKey=0n;
  // Reuse the existing operator-controlled public/single-order release gate.
  // No new payment flag is introduced by this endpoint.
  const userBearer=req.headers.get("authorization")??"";
  const clientKey=req.headers.get("apikey")??"";
  if(!/^Bearer [A-Za-z0-9._-]{20,4096}$/.test(userBearer)||clientKey.length<20||
     clientKey.length>512)throw Error("Buyer session required");
  const db=database(env,client);
  const {data:userResult,error:userError}=await db.auth.getUser(userBearer.slice(7));
  if(userError||!userResult.user?.id||userResult.user.is_anonymous!==true)throw Error("Invalid buyer session");
  const actor=userResult.user.id;
  let observedAdmission:string|null=null;
  async function requireBuyer(){
   const {data:u,error:ue}=await db.auth.getUser(userBearer.slice(7));
   if(ue||u.user?.id!==actor)throw Error("Buyer session changed");
   const {data:c,error:ce}=await db.auth.getClaims(userBearer.slice(7));
   if(ce||!c?.claims)throw Error("Buyer native claims unavailable");
   const {data:proof,error:pe}=await db.rpc("get_current_ton_wallet_identity",{p_auth_user_id:actor});
   const key=pe?null:fixedBuyerAdmissionKey(u.user,c.claims,proof,buyer,x=>Address.parse(x).toRawString().toLowerCase(),now());
   if(!key||observedAdmission!==null&&key!==observedAdmission)throw Error("Fresh exact buyer wallet and native claims required");
   observedAdmission=key;
   return key;
  }
  await requireBuyer();
  let release:Record<string,unknown>={release_scope:"v4"};
  if(!v4){
  const scopeBody=productId==="1"?{method:"checkoutReleaseStatus",product_id:"1"}:
   {method:"checkoutReleaseStatus"};
  const gate=await fetcher(HOST+"/functions/v1/marketplace-v3-mainnet-readonly",{
   method:"POST",headers:{"content-type":"application/json",origin,
    authorization:userBearer,apikey:clientKey},body:JSON.stringify(scopeBody),
   redirect:"error",signal:AbortSignal.timeout(12000)
  });
  if(!gate.ok)throw Error("Mainnet release gate unavailable");
  release=await gate.json() as Record<string,unknown>;
  if(release.success!==true||release.network!=="mainnet"||
     release.checkout_enabled!==true||release.maySign!==false||
     release.mayBroadcast!==false||
     !["public","s09_single_order"].includes(String(release.release_scope))||
     (release.release_scope==="s09_single_order"&&productId!=="1"))
   throw Error("Mainnet checkout not approved");
  }
  // V3 uses an opaque database JSON-text snapshot. Price and uint64 product
  // identity are represented as decimal text; never reconstruct the snapshot
  // from JavaScript numbers. V4 keeps its separately gated existing path.
  let catalogSnapshot:string|null=null;
  let catalog;
  if(v4){
   const {data,error}=await db.from("products")
    .select("id,type,price,currency,status,delivery_mode,listing_kind,product_metadata,marketplace_contract_address,marketplace_product_id,nft_item_address,seller_wallet_raw")
    .eq("id",x.product_uuid).maybeSingle();
   if(error||!data)throw Error("Catalog listing unavailable");
   catalog=data;
  }else{
   const {data,error}=await db.rpc("w03_v3_catalog_snapshot",{catalog:x.product_uuid});
   if(error||typeof data!=="string"||new TextEncoder().encode(data).length>65536)
    throw Error("Atomic V3 catalog snapshot unavailable");
   catalogSnapshot=data;
   catalog=JSON.parse(data);
   if(!catalog||typeof catalog!=="object"||Array.isArray(catalog)||
      catalog.id!==x.product_uuid.toLowerCase()||typeof catalog.price!=="string"||
      (catalog.marketplace_product_id!==null&&typeof catalog.marketplace_product_id!=="string"))
    throw Error("Invalid exact V3 catalog snapshot");
  }
  if(!catalog||catalog.status!=="listed"||catalog.currency!=="TON"||
     catalog.delivery_mode!=="escrow"||catalog.listing_kind==="auction"||
     !["username","number","gift"].includes(catalog.type)||typeof catalog.nft_item_address!=="string"||typeof catalog.seller_wallet_raw!=="string"||
     Address.parse(catalog.nft_item_address).workChain!==0||Address.parse(catalog.seller_wallet_raw).workChain!==0||Address.parse(catalog.seller_wallet_raw).equals(Address.parse(buyer))||
     (v4?catalog.product_metadata?.chain_version!=="v4-mainnet":
      catalog.product_metadata?.chain_version==="v4-mainnet"||catalog.product_metadata?.v4_mainnet_product_id!=null)||
     String(catalog.product_metadata?.[v4?"v4_mainnet_product_id":"v3_mainnet_product_id"]??"")!==productId||
     typeof catalog.product_metadata?.[v4?"v4_mainnet_marketplace_address":"v3_mainnet_marketplace_address"]!=="string"||
     !Address.parse(catalog.product_metadata[v4?"v4_mainnet_marketplace_address":"v3_mainnet_marketplace_address"]).equals(marketplace)||
     (catalog.marketplace_contract_address&&
      !Address.parse(catalog.marketplace_contract_address).equals(marketplace))||
     (catalog.marketplace_product_id!=null&&String(catalog.marketplace_product_id)!==productId)||
     nanos(catalog.price)!==price)
   throw Error("Catalog listing and signed purchase amount differ");
  if(release.release_scope==="s09_single_order"&&(
    price!==10000000n||x.product_uuid!==S09_RELIST_PRODUCT_UUID||
    typeof catalog.nft_item_address!=="string"||!Address.parse(catalog.nft_item_address).equals(S09_RELIST_NFT)||
    typeof catalog.marketplace_contract_address!=="string"||!Address.parse(catalog.marketplace_contract_address).equals(MAINNET)||
    String(catalog.marketplace_product_id)!=="1"))
   throw Error("Single-order replacement listing identity mismatch");
  if(v4){
   await requireBuyer();
   if(typeof catalog.nft_item_address!=="string"||typeof catalog.seller_wallet_raw!=="string"||
      !catalog.marketplace_contract_address||String(catalog.marketplace_product_id)!==productId||
      Address.parse(catalog.seller_wallet_raw).equals(Address.parse(buyer))||
      Address.parse(binding!.escrow).equals(Address.parse(buyer)))throw Error("Invalid V4 buyer or catalog identity");
   const verified=await fetcher(HOST+"/functions/v1/marketplace-v2-state",{
    method:"POST",headers:{"content-type":"application/json",origin,authorization:userBearer,apikey:clientKey},
    body:JSON.stringify({action:"v4-checkout-quote",network_global_id:-239,marketplace_address:marketplace.toRawString(),
      product_id:productId,item_address:catalog.nft_item_address,seller_address:catalog.seller_wallet_raw,price_nano:price.toString()}),
    redirect:"error",signal:AbortSignal.timeout(30000)
   });
   if(!verified.ok)throw Error("V4 quote unavailable");
   const q=await verified.json();
   if(q.success!==true||q.quote_verified!==true||q.chain_version!=="v4-mainnet"||q.network_global_id!==-239||
      q.maySign!==false||q.mayBroadcast!==false||q.checkout_enabled!==false||q.product_id!==productId||
      !Address.parse(q.marketplace_address).equals(marketplace)||
      !Address.parse(q.nft_item_address).equals(Address.parse(catalog.nft_item_address))||
      !Address.parse(q.seller_address).equals(Address.parse(catalog.seller_wallet_raw))||
      q.catalog_price_nano!==catalogPrice.toString()||q.reserve_nano!=="200000000"||typeof q.price_nano!=="string"||! /^[1-9][0-9]{0,19}$/.test(q.price_nano)||q.total_nano!==(BigInt(q.price_nano)+200000000n).toString())
    throw Error("V4 quote mismatch");
   if(String(catalog.product_metadata?.v4_anchor_micros??"0")!==q.anchor_micros)throw Error("Anchor metadata mismatch");
   price=BigInt(q.price_nano);
   if(q.anchor_micros!=="0"){
    quoteKey=BigInt(q.quote_key);
    anchorQuote={network:-239,marketplace:marketplace.toRawString(),buyer,productId:BigInt(productId),anchorMicros:BigInt(q.anchor_micros),listingExpiry:q.listing_expiry,rateMicros:BigInt(q.rate_micros),observedAt:q.rate_observed_at,feeBps:q.fee_bps};
   }else if(price!==catalogPrice)throw Error("Fixed price mismatch");
   // No wallet authorization is returned. A persisted intent is only an
   // immutable correlation record for an independently observed payment.
  }else{
  const key=env("TONCENTER_MAINNET_API_KEY");
  if(!key)throw Error("Mainnet RPC credentials unavailable");
  const [status,order,product]=await Promise.all([
   getter(fetcher,key,"productStatusV2",productId),getter(fetcher,key,"orderIdForProductV2",productId),
   getter(fetcher,key,"productV2",productId)
  ]);
  if(status.length!==1||number(status[0])!==2n||
     !(order.length===1&&(order[0]?.type==="null"||
       (order[0]?.type==="list"&&Array.isArray(order[0].value)&&order[0].value.length===0)))||
     !activeProduct(product,productId,price))
   throw Error("Mainnet product no longer eligible");
  }
  // Only the trusted bearer/claims and exact observed proof revision go into
  // the database admission transaction. No browser-provided session/expiry.
  // If the RPC is missing, denied or inconsistent, fail closed: never fall
  // back to the legacy select/count/insert sequence for V3.
  if(!v4){
   if(catalogSnapshot===null)throw Error("Missing atomic V3 catalog");
   const admission=await requireBuyer();
   const [a,s,level,exp,wallet,w,revision,expiry]=JSON.parse(admission) as
    [string,string,"aal1"|"aal2",number,string,string,string,string];
   const queryId=randomQueryId(),deadline=Math.floor(now()/1000)+300;
   const {data:atomic,error:atomicError}=await db.rpc("w03_v3_prepare_unsigned",{
    a,s,level,token_exp:new Date(exp*1000).toISOString(),w,wallet,revision,expiry,
    catalog:x.product_uuid,market:marketplace.toRawString().toLowerCase(),product:productId,
    price:price.toString(),query_id:queryId,deadline,expected_catalog_text:catalogSnapshot,
   });
   if(atomicError||!atomic||typeof atomic!=="object"||Array.isArray(atomic)||
      Object.keys(atomic).sort().join(",")!=="deadline_seconds,intent_id,mayBroadcast,maySign,outcome,query_id"||
      !["created","recovered"].includes(atomic.outcome)||
      atomic.maySign!==false||atomic.mayBroadcast!==false||
      typeof atomic.intent_id!=="string"||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(atomic.intent_id)||
      !Number.isSafeInteger(atomic.deadline_seconds)||atomic.deadline_seconds>0xffffffff||
      (atomic.outcome==="created"&&(atomic.query_id!==queryId||atomic.deadline_seconds!==deadline)))
    throw Error("Atomic V3 intent denied or unavailable");
   const returnedQuery=decimal(atomic.query_id);
   // Response fence is still required: authority may change immediately
   // AFTER an otherwise valid database commit. Do not delete a committed row
   // nor return its query ID to a now-invalid caller.
   await requireBuyer();
   if(atomic.deadline_seconds<=Math.floor(now()/1000)+30)
    throw Error("Atomic V3 intent expired before response");
   return reply(origin,200,{success:true,network:"mainnet",intent_id:atomic.intent_id,
    product_id:productId,marketplace_raw:marketplace.toRawString().toLowerCase(),
    buyer_wallet_raw:buyer,price_nano:price.toString(),reserve_nano:"200000000",
    query_id:returnedQuery,deadline_seconds:atomic.deadline_seconds,maySign:false,mayBroadcast:false});
  }
  // Existing V4 signed/unsigned route remains behind its own release gate.
  // It is outside the W03-B3 V3 atomic write candidate.
  // Return a still-valid earlier intent for the SAME authenticated buyer
  // and wallet; never create a second unpaid query ID on refresh/double click.
  // A recent expired/observed attempt remains uncertain until chain review,
  // so it must NOT silently become a new payment request.
  const {data:prior,error:priorError}=await db
   .from("marketplace_v3_mainnet_purchase_intents")
   .select("id,marketplace_raw,chain_product_id,buyer_wallet_raw,price_nano,reserve_nano,payment_query_id,deadline_seconds,state")
   .eq("requester_id",userResult.user.id).eq("catalog_product_id",x.product_uuid)
   .eq("buyer_wallet_raw",buyer)
   .gte("created_at",new Date(now()-600000).toISOString())
   .order("created_at",{ascending:false}).limit(2);
  if(priorError)throw Error("Existing purchase attempt lookup unavailable");
  if(v4&&!await control("checkout",catalog.type==="number"?"phone_number":catalog.type,Address.parse(catalog.nft_item_address).toRawString().toLowerCase(),String(catalog.product_metadata?.v4_anchor_micros??"0")!=="0"))throw Error("V4 checkout paused or control unavailable");
  if(prior?.length){
   if(anchorQuote)throw Error("Existing signed purchase attempt requires review; do not pay twice");
   const previous=prior[0];
   if(prior.length!==1||
      String(previous.chain_product_id)!==productId||
      previous.marketplace_raw!==marketplace.toRawString().toLowerCase()||
      String(previous.price_nano)!==price.toString()||
      String(previous.reserve_nano)!=="200000000"||
      previous.state!=="prepared"||
      !Number.isSafeInteger(previous.deadline_seconds)||
      previous.deadline_seconds<=Math.floor(now()/1000)+30)
    throw Error("Previous Mainnet purchase attempt needs chain review; do not pay twice");
   await requireBuyer();
   return reply(origin,200,{success:true,network:"mainnet",...(v4?{chain_version:"v4-mainnet",checkout_enabled:false}:{}),intent_id:previous.id,
    product_id:productId,marketplace_raw:previous.marketplace_raw,
    buyer_wallet_raw:buyer,price_nano:price.toString(),reserve_nano:"200000000",
    query_id:String(previous.payment_query_id),
    deadline_seconds:previous.deadline_seconds,maySign:false,mayBroadcast:false});
  }
  // Do not reserve the listing in the catalog; other buyers' unsigned
  // requests cannot block it. A real on-chain purchase wins the order.
  const {count,error:recentError}=await db.from("marketplace_v3_mainnet_purchase_intents")
   .select("id",{count:"exact",head:true}).eq("requester_id",userResult.user.id)
   .gte("created_at",new Date(now()-600000).toISOString());
  if(recentError||count===null||count>=5)throw Error("Purchase request rate limit");
  const deadline=anchorQuote?Math.min(anchorQuote.observedAt+90,anchorQuote.listingExpiry===0?0xffffffff:anchorQuote.listingExpiry-1,Math.floor(now()/1000)+60):Math.floor(now()/1000)+300;
  for(let attempt=0;attempt<3;attempt++){
  if(v4&&!await control("checkout",catalog.type==="number"?"phone_number":catalog.type,Address.parse(catalog.nft_item_address).toRawString().toLowerCase(),String(catalog.product_metadata?.v4_anchor_micros??"0")!=="0"))throw Error("V4 checkout paused or control unavailable");
   const queryId=randomQueryId();
   let signedPayload:string|undefined;
   if(anchorQuote){
    await requireBuyer();
    const secret=env("V4_QUOTE_SIGNING_SEED_HEX");
    if(!secret||!/^[0-9a-f]{64}$/i.test(secret))throw Error("Quote signer unavailable");
    const seed=Uint8Array.from(secret.match(/../g)!,x=>parseInt(x,16));
    const signed=signAnchor({...anchorQuote,queryId:BigInt(queryId),deadline},seed,quoteKey,Math.floor(now()/1000));
    if(signed.price!==price)throw Error("Signed price mismatch");signedPayload=signed.payload;
   }
   await requireBuyer();
   const {data,error}=await db.from("marketplace_v3_mainnet_purchase_intents").insert({
    catalog_product_id:x.product_uuid,requester_id:userResult.user.id,network_global_id:-239,
    marketplace_raw:marketplace.toRawString().toLowerCase(),chain_product_id:productId,
    buyer_wallet_raw:buyer,price_nano:price.toString(),reserve_nano:"200000000",
    payment_query_id:queryId,deadline_seconds:deadline,state:"prepared",...(signedPayload?{v4_signed_payload:signedPayload}:{})
   }).select("id").single();
   if(error?.code==="23505")continue;
   if(error||!data)throw Error("Unable to persist Mainnet purchase intent");
   // The insert may have waited for database locks. Never return an intent
   // to a session whose observed authority changed during that wait. Keep
   // the existing row for conservative recovery; this is not atomic admission.
   await requireBuyer();
   return reply(origin,200,{success:true,network:"mainnet",...(v4?{chain_version:"v4-mainnet",checkout_enabled:false}:{}),intent_id:data.id,
    product_id:productId,marketplace_raw:marketplace.toRawString().toLowerCase(),
    buyer_wallet_raw:buyer,price_nano:price.toString(),reserve_nano:"200000000",
    query_id:queryId,deadline_seconds:deadline,...(signedPayload?{signed_payload:signedPayload}:{}),maySign:false,mayBroadcast:false});
  }
  throw Error("Mainnet intent query ID collision");
 }catch(error){
  console.error("S09 Mainnet checkout intent refused",
   error instanceof Error?error.message:"Invalid request");
  return reply(origin,409,{success:false,error:"Mainnet checkout intent unavailable or not approved"});
 }
 };
}
