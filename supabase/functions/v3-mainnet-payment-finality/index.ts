// S09 payment-only scoped operator gateway. The VPS independently verifies
// both MC/shard transaction proofs via the pinned Lite Client before calling
// the 'finalize' action. This endpoint NEVER signs or broadcasts TON.
// The scoped token is NOT cryptographic proof; guard it like an operator key.
import {Address} from "npm:@ton/core@0.63.1";
import {createClient} from "npm:@supabase/supabase-js@2.118.0";

const HOST="https://qmvvlkierfiogituccbo.supabase.co";
const MARKETPLACE=Address.parse("EQCHjJeq3pV4awBXTx7eo7NxZktxybT4Gz3UkDI37Ta-QL-v").toRawString().toLowerCase();
const RAW=/^0:[0-9a-f]{64}$/;
const HASH=/^[0-9a-f]{64}$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const UINT64=18446744073709551615n;
const MAX_ROWS=5;
const MAX_BODY=4096;
const KEYS=["p_marketplace_raw","p_chain_order_id","p_chain_product_id",
 "p_payment_query_id","p_buyer_wallet_raw","p_payment_tx_hash",
 "p_inbound_message_hash","p_payment_tx_lt","p_payment_masterchain_seqno",
 "p_buyer_tx_hash","p_buyer_tx_lt"];
type Json=Record<string,unknown>;
function fail(status:number,message:string){
 return Response.json({success:false,error:message},
  {status,headers:{"cache-control":"no-store"}});
}
function done(data:Json){
 return Response.json({success:true,networkGlobalId:-239,
  maySign:false,mayBroadcast:false,...data},
  {headers:{"cache-control":"no-store"}});
}
function obj(input:unknown):Json {
 if(input===null||typeof input!=="object"||Array.isArray(input))
  throw Error("Invalid S09 body object");
 return input as Json;
}
function only(input:Json,keys:string[]){
 if(Object.keys(input).sort().join(",")!==[...keys].sort().join(","))
  throw Error("Unexpected S09 request keys");
}
function num(input:unknown,max=UINT64):string {
 if(typeof input!=="string"||!/^[1-9][0-9]{0,19}$/.test(input)||
  BigInt(input)>max)throw Error("Invalid S09 decimal identifier");
 return input;
}
async function constantToken(input:string|null,expected:string|undefined){
 if(!input||!expected||input.length<48||expected.length<48||
  input.length>256||expected.length>256)return false;
 const enc=new TextEncoder();
 const [aa,bb]=await Promise.all([input,expected].map(v=>crypto.subtle.digest("SHA-256",enc.encode(v))));
 const a=new Uint8Array(aa),b=new Uint8Array(bb);
 let wrong=0;for(let i=0;i<a.length;i++)wrong|=a[i]^b[i];
 return wrong===0;
}
function database(){
 const rawUrl=Deno.env.get("SUPABASE_URL")?.trim()??"";
 let parsedUrl:URL;
 try{parsedUrl=new URL(rawUrl);}catch{
  console.error("S09 database configuration rejected: invalid SUPABASE_URL");
  throw Error("S09 internal database unavailable");
 }
 if(parsedUrl.origin!==HOST||parsedUrl.username||parsedUrl.password||
    parsedUrl.search||parsedUrl.hash||!(parsedUrl.pathname===""||parsedUrl.pathname==="/")){
  console.error("S09 database configuration rejected: unexpected SUPABASE_URL origin");
  throw Error("S09 internal database unavailable");
 }

 // Hosted Edge Functions expose new secret keys as a JSON dictionary
 // (normally {"default":"sb_secret_..."}). Keep the legacy service-role
 // variable as a backwards-compatible fallback for projects not migrated yet.
 let key="";
 const secretKeysRaw=Deno.env.get("SUPABASE_SECRET_KEYS");
 if(secretKeysRaw){
  try{
   const parsed:unknown=JSON.parse(secretKeysRaw);
   if(parsed!==null&&typeof parsed==="object"&&!Array.isArray(parsed)){
    const candidate=(parsed as Record<string,unknown>).default;
    if(typeof candidate==="string")key=candidate.trim();
   }
  }catch{
   console.error("S09 database configuration notice: SUPABASE_SECRET_KEYS is not valid JSON");
  }
 }
 if(!key)key=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")?.trim()??"";
 if(key.length<20||key.length>512){
  console.error("S09 database configuration rejected: no usable default secret or legacy service-role key");
  throw Error("S09 internal database unavailable");
 }
 return createClient(parsedUrl.origin,key,{auth:{persistSession:false,autoRefreshToken:false}});
}
type Db=ReturnType<typeof database>;
const SELECT_ORDER="id,network_global_id,marketplace_raw,chain_order_id,chain_product_id,payment_query_id,buyer_wallet_raw,price_nano,reserve_nano,payment_state,payment_tx_hash";
const SELECT_RECEIPT="account_raw,tx_hash,message_hash,lt,query_id,amount_nano,tx_success,recipient_finalized";
async function readOrders(db:Db,orderId?:string){
 let query=db.from("marketplace_v3_mainnet_orders").select(SELECT_ORDER)
  .eq("network_global_id",-239).eq("marketplace_raw",MARKETPLACE)
  .eq("payment_state","observed");
 if(orderId)query=query.eq("id",orderId);
 else query=query.order("updated_at",{ascending:true}).limit(MAX_ROWS);
 const {data,error}=await query;
 if(error||!Array.isArray(data)||data.length>MAX_ROWS||
    (orderId&&data.length!==1))throw Error("Observed Mainnet order query declined");
 for(const row of data){
  if(!UUID.test(row.id??"")||row.network_global_id!==-239||
     row.marketplace_raw!==MARKETPLACE||!RAW.test(row.buyer_wallet_raw??"")||
     !HASH.test(row.payment_tx_hash??"")||row.payment_state!=="observed")
   throw Error("Observed Mainnet order has conflicting identity");
 }
 return data;
}
async function readReceipt(db:Db,id:string){
 const {data,error}=await db.from("marketplace_v3_mainnet_receipts")
  .select(SELECT_RECEIPT).eq("order_id",id)
  .eq("evidence_kind","payment_inbound").limit(MAX_ROWS);
 if(error||!Array.isArray(data)||data.length!==1)
  throw Error("Exact Mainnet payment inbound receipt unavailable");
 const r=data[0];
 if(r.tx_success!==true||r.recipient_finalized!==false||
    !HASH.test(r.message_hash??""))
  throw Error("Receipt is not a successful observed payment");
 return r;
}
function bind(claim:Json,order:Json,receipt:Json){
 only(claim,KEYS);
 if(claim.p_marketplace_raw!==MARKETPLACE||
    claim.p_marketplace_raw!==order.marketplace_raw||
    claim.p_buyer_wallet_raw!==order.buyer_wallet_raw||
    claim.p_payment_tx_hash!==order.payment_tx_hash||
    claim.p_inbound_message_hash!==receipt.message_hash||
    !HASH.test(String(claim.p_buyer_tx_hash??""))||
    claim.p_buyer_tx_hash===claim.p_payment_tx_hash||
    num(claim.p_chain_order_id)!==String(order.chain_order_id)||
    num(claim.p_chain_product_id)!==String(order.chain_product_id)||
    num(claim.p_payment_query_id)!==String(order.payment_query_id)||
    num(claim.p_payment_query_id)!==String(receipt.query_id)||
    num(claim.p_payment_tx_lt)!==String(receipt.lt))
  throw Error("S09 exact indexed payment identity mismatch");
 num(claim.p_buyer_tx_lt);
 const mc=claim.p_payment_masterchain_seqno;
 if(typeof mc!=="number"||!Number.isSafeInteger(mc)||mc<=0||mc>4294967295)
  throw Error("Mainnet payment checkpoint invalid");
 if(String(order.reserve_nano)!=="200000000"||
    BigInt(String(receipt.amount_nano))!==
    BigInt(String(order.price_nano))+200000000n||
    receipt.account_raw!==MARKETPLACE||
    receipt.tx_hash!==order.payment_tx_hash)
  throw Error("Unbound observed payment amount or recipient");
}
export async function handleS09PaymentGateway(req:Request){
 if(req.headers.has("origin"))return fail(403,"Server-only S09 endpoint");
 if(req.method!=="POST")return fail(405,"POST required");
 const token=Deno.env.get("V3_MAINNET_PAYMENT_FINALITY_TOKEN");
 if(!await constantToken(req.headers.get("x-v3-payment-finality-token"),token))
  return fail(403,"Scoped Mainnet operator token required");
 const declared=Number(req.headers.get("content-length")??"0");
 if(!Number.isSafeInteger(declared)||declared>MAX_BODY)
  return fail(413,"S09 request size exceeds bound");
 try{
  const raw=await req.text();
  if(raw.length>MAX_BODY)return fail(413,"Oversized S09 request");
  const body=obj(JSON.parse(raw));
  const action=body.action;
  if(action!=="list"&&action!=="get"&&action!=="finalize")
   return fail(422,"Unsupported Mainnet finality action");
  only(body,action==="list"?["action"]:action==="get"?
   ["action","order_id"]:["action","order_id","claim"]);
  if(action!=="list"&&!UUID.test(String(body.order_id??"")))
   return fail(422,"Invalid S09 order UUID");
  const db=database();
  if(action==="list")return done({orders:await readOrders(db)});
  const orders=await readOrders(db,String(body.order_id));
  const order=orders[0],receipt=await readReceipt(db,String(body.order_id));
  if(action==="get")return done({orders,receipt});
  const claim=obj(body.claim);
  bind(claim,order,receipt);
  // Privileged DB writes are scoped to a pinned existing order. The API
  // does not take arbitrary SQL filters, table names or other update fields.
  const {data,error}=await db.rpc("mainnet_s09_finalize_verified_payment",claim);
  if(error||data!==true)return fail(409,"S09 payment-only database transaction declined");
  return done({paymentFinalized:true,orderId:String(body.order_id)});
 }catch(error){
  console.error("S09 scoped payment request rejected",error instanceof Error?error.message:"invalid request");
  return fail(409,"S09 observed payment not eligible");
 }
}
Deno.serve(handleS09PaymentGateway);