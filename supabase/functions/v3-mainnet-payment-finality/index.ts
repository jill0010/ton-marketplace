// S09 payment-only scoped operator gateway. The VPS independently verifies
// both MC/shard transaction proofs via the pinned Lite Client before calling
// the 'finalize' action. This endpoint NEVER signs or broadcasts TON.
// The scoped token is NOT cryptographic proof; guard it like an operator key.
import {Address} from "npm:@ton/core@0.63.1";
import {createClient} from "npm:@supabase/supabase-js@2.118.0";

const HOST="https://qmvvlkierfiogituccbo.supabase.co";
const MARKETPLACE=Address.parse("EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg").toRawString().toLowerCase();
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
async function readOrders(db:Db,marketplace:string,orderId?:string){
 let query=db.from("marketplace_v3_mainnet_orders").select(SELECT_ORDER)
  .eq("network_global_id",-239).eq("marketplace_raw",marketplace)
  .eq("payment_state","observed");
 if(orderId)query=query.eq("id",orderId);
 else query=query.order("updated_at",{ascending:true}).limit(MAX_ROWS);
 const {data,error}=await query;
 if(error||!Array.isArray(data)||data.length>MAX_ROWS||
    (orderId&&data.length!==1))throw Error("Observed Mainnet order query declined");
 for(const row of data){
  if(!UUID.test(row.id??"")||row.network_global_id!==-239||
     row.marketplace_raw!==marketplace||!RAW.test(row.buyer_wallet_raw??"")||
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
function bind(claim:Json,order:Json,receipt:Json,marketplace:string){
 only(claim,KEYS);
 if(claim.p_marketplace_raw!==marketplace||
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
    receipt.account_raw!==marketplace||
    receipt.tx_hash!==order.payment_tx_hash)
  throw Error("Unbound observed payment amount or recipient");
}
// Only an existing independently finalized payment with an observed,
 // exact Vault submission can enter the completed-order proof continuation.
async function completedCandidates(db:Db,marketplace:string,v4:boolean,id?:string){
 let query=db.from("marketplace_v3_mainnet_orders")
  .select(SELECT_ORDER+",seller_wallet_raw,nft_item_raw,escrow_raw,nft_delivery_state,reserve_state,settlement_state")
  .eq("network_global_id",-239).eq("marketplace_raw",marketplace)
  .eq("payment_state","finalized").eq("settlement_state","observed")
  .in("nft_delivery_state",["unverified","observed"]);
 if(id)query=query.eq("id",id);
 else query=query.order("updated_at",{ascending:true}).limit(MAX_ROWS);
 const {data:rows,error}=await query;
 if(error||!Array.isArray(rows)||rows.length>MAX_ROWS||(id&&rows.length!==1))
  throw Error("Mainnet completed-order candidates unavailable");
 const result=[];
 for(const row of rows){
  // supabase-js type inference is generic here; validate the actual row.
  const r=row as unknown as Record<string,unknown>;
  const chainOrderId=num(String(r.chain_order_id));
  if(r.network_global_id!==-239||r.marketplace_raw!==marketplace||
     !UUID.test(String(r.id))||![r.buyer_wallet_raw,r.seller_wallet_raw,r.nft_item_raw,r.escrow_raw]
       .every(x=>RAW.test(String(x)))||!HASH.test(String(r.payment_tx_hash))||
     String(r.reserve_nano)!=="200000000"||
     !/^[1-9][0-9]{0,35}$/.test(String(r.price_nano)))
   throw Error("Invalid completed Mainnet indexed order");
  const {data:p,error:pe}=await db.from("marketplace_v3_mainnet_settlement_progress")
   .select("statement_hash,vault_raw,stage").eq("network_global_id",-239)
   .eq("marketplace_raw",marketplace).eq("chain_order_id",chainOrderId).maybeSingle();
  const attemptQuery=db.from(v4?"mainnet_v4_settlement_attempts":"mainnet_s09_settlement_attempts").select("statement_hash,vault_raw");
  const {data:a,error:ae}=await (v4?attemptQuery.eq("network_global_id",-239).eq("marketplace_raw",marketplace).eq("chain_order_id",chainOrderId):attemptQuery.eq("order_id",chainOrderId)).maybeSingle();
  const {data:receipts,error:re}=await db.from("marketplace_v3_mainnet_receipts")
   .select(SELECT_RECEIPT).eq("order_id",String(r.id)).eq("evidence_kind","payment_inbound").limit(2);
  if(pe||ae||re)throw Error("Mainnet completed-order evidence lookup failed");
  if(!p||p.stage!=="vault_observed_unfinalized"||!a||
     a.statement_hash!==p.statement_hash||a.vault_raw!==p.vault_raw||
     !HASH.test(p.statement_hash)||!RAW.test(p.vault_raw)||
     !receipts||receipts.length!==1||receipts[0].recipient_finalized!==true||
     receipts[0].tx_success!==true||receipts[0].tx_hash!==r.payment_tx_hash||
     receipts[0].account_raw!==marketplace||!HASH.test(receipts[0].message_hash))
   throw Error("Mainnet completed-order exact receipt/attempt binding unavailable");
  result.push({id:String(r.id),networkGlobalId:-239,marketplace:marketplace,
   buyer:String(r.buyer_wallet_raw),seller:String(r.seller_wallet_raw),nft:String(r.nft_item_raw),
   escrow:String(r.escrow_raw),vault:p.vault_raw,statementHash:p.statement_hash,
   orderId:chainOrderId,productId:num(String(r.chain_product_id)),queryId:num(String(r.payment_query_id)),
   priceNano:String(r.price_nano),reserveNano:"200000000",paymentTxHash:String(r.payment_tx_hash),
   inboundMessageHash:receipts[0].message_hash});
 }
 return result;
}

export async function handleS09PaymentGateway(req:Request){
 if(req.headers.has("origin"))return fail(403,"Server-only S09 endpoint");
 if(req.method!=="POST")return fail(405,"POST required");
 const v4=req.headers.has("x-v4-payment-finality-token");
 if(v4&&(req.headers.has("x-v3-payment-finality-token")||Deno.env.get("V4_FINALITY_RELEASE_APPROVED")!=="true"))return fail(403,"V4 finality not released");
 const token=Deno.env.get(v4?"V4_MAINNET_PAYMENT_FINALITY_TOKEN":"V3_MAINNET_PAYMENT_FINALITY_TOKEN");
 if(v4&&token===Deno.env.get("V3_MAINNET_PAYMENT_FINALITY_TOKEN"))return fail(403,"Distinct V4 token required");
 if(!await constantToken(req.headers.get(v4?"x-v4-payment-finality-token":"x-v3-payment-finality-token"),token))
  return fail(403,"Scoped Mainnet operator token required");
 const declared=Number(req.headers.get("content-length")??"0");
 if(!Number.isSafeInteger(declared)||declared>MAX_BODY)
  return fail(413,"S09 request size exceeds bound");
 try{
  const raw=await req.text();
  if(raw.length>MAX_BODY)return fail(413,"Oversized S09 request");
  const body=obj(JSON.parse(raw));
  const action=body.action;
  const marketplace=v4?Address.parse(Deno.env.get("V4_MAINNET_MARKETPLACE_ADDRESS")??"").toRawString():MARKETPLACE;
  if(v4&&(!RAW.test(marketplace)||marketplace===MARKETPLACE||marketplace==="0:99c65062b622c4f9eba9524732cf76ff22a1481f009c64ffa76acbe9e8e9f43f"))return fail(503,"V4 deployment not pinned");
  const v4Completion=v4&&(action==="completed_candidates"||action==="finalize_completed");
  if(v4Completion&&Deno.env.get("V4_COMPLETED_ORDER_FINALITY_APPROVED")!=="true")return fail(403,"V4 completed-order persistence not released");
  const treasury=v4Completion?Address.parse(Deno.env.get("V4_MAINNET_TREASURY_ADDRESS")??"").toRawString():null;
  const codeHash=v4Completion?Deno.env.get("V4_MAINNET_MARKETPLACE_CODE_HASH"):null;
  if(v4Completion&&(!RAW.test(treasury??"")||!HASH.test(codeHash??"")))return fail(503,"V4 completion deployment not pinned");
  const respond=(data:Json)=>done(v4?{...data,chainVersion:"v4",marketplace}:data);
  if(action!=="list"&&action!=="get"&&action!=="finalize"&&
     action!=="completed_candidates"&&action!=="finalize_completed")
   return fail(422,"Unsupported Mainnet finality action");
  only(body,action==="list"||action==="completed_candidates"?["action"]:action==="get"?
   ["action","order_id"]:["action","order_id","claim"]);
  if(action!=="list"&&action!=="completed_candidates"&&!UUID.test(String(body.order_id??"")))
   return fail(422,"Invalid S09 order UUID");
  const db=database();
  if(action==="list")return respond({orders:await readOrders(db,marketplace)});
  if(action==="completed_candidates")return respond({orders:await completedCandidates(db,marketplace,v4)});
  if(action==="finalize_completed"){
   const expected=(await completedCandidates(db,marketplace,v4,String(body.order_id)))[0];
   const claim=obj(body.claim);only(claim,v4?["statement_hash","receipts","fee_snapshot","marketplace_code_hash"]:["statement_hash","receipts"]);
   const snapshot=v4?obj(claim.fee_snapshot):null;
   if(snapshot){
    only(snapshot,["feeBps","platformFeeNano","sellerProceedsNano","sellerOperation","platformOperation","sellerQuery","platformQuery","platformReceiptRequired"]);
    const rate=snapshot.feeBps;
    if(typeof rate!=="number"||!Number.isInteger(rate)||rate<0||rate>500||claim.marketplace_code_hash!==codeHash)throw Error("Invalid V4 fee proof binding");
    const gross=BigInt(expected.priceNano),fee=gross*BigInt(rate)/10000n;
    if(snapshot.platformFeeNano!==fee.toString()||snapshot.sellerProceedsNano!==(gross-fee).toString()||snapshot.platformReceiptRequired!==(fee>0n))throw Error("Invalid V4 fee split");
    num(snapshot.sellerOperation);num(snapshot.platformOperation);num(snapshot.sellerQuery);num(snapshot.platformQuery);
    if(snapshot.sellerOperation===snapshot.platformOperation||snapshot.sellerQuery===snapshot.platformQuery)throw Error("Reused V4 payout identity");
   }
   if(claim.statement_hash!==expected.statementHash||!Array.isArray(claim.receipts)||claim.receipts.length!==(snapshot?(snapshot.platformReceiptRequired?5:4):5))
    throw Error("Mainnet completed-order claim identity mismatch");
   for(const entry of claim.receipts){
    const item=obj(entry);
    only(item,["evidence_kind","account_raw","tx_hash","message_hash","lt","query_id","amount_nano","block_seqno"]);
    if(!RAW.test(String(item.account_raw))||!HASH.test(String(item.tx_hash))||
       !HASH.test(String(item.message_hash))||!Number.isSafeInteger(item.block_seqno)||
       Number(item.block_seqno)<1||Number(item.block_seqno)>4294967295)
     throw Error("Invalid completed Mainnet receipt identity");
    num(item.lt);num(item.query_id);
    if(item.amount_nano!==null&&
       (typeof item.amount_nano!=="string"||!/^[1-9][0-9]{0,35}$/.test(item.amount_nano)))
     throw Error("Invalid completed Mainnet receipt amount");
   }
   // Scoped native verifier reports are not spend authorizations. The
   // atomic RPC repeats identity, phase, amount and immutable receipt CAS.
   const {data,error}=await db.rpc(v4?"mainnet_v4_finalize_verified_completed_order":"mainnet_s09_finalize_verified_completed_order",{
    p_order_id:expected.id,p_marketplace_raw:marketplace,p_statement_hash:expected.statementHash,
    p_receipts:claim.receipts,...(snapshot?{p_fee_snapshot:snapshot,p_treasury_raw:treasury,p_code_hash:codeHash}:{})
   });
   if(error||data!==true)return fail(409,"Mainnet completed-order finality database transaction declined");
   return respond({orderCompleted:true,orderId:expected.id});
  }
  const orders=await readOrders(db,marketplace,String(body.order_id));
  const order=orders[0],receipt=await readReceipt(db,String(body.order_id));
  if(action==="get")return respond({orders,receipt});
  const claim=obj(body.claim);
  bind(claim,order,receipt,marketplace);
  // Privileged DB writes are scoped to a pinned existing order. The API
  // does not take arbitrary SQL filters, table names or other update fields.
  const {data,error}=await db.rpc("mainnet_s09_finalize_verified_payment",claim);
  if(error||data!==true)return fail(409,"S09 payment-only database transaction declined");
  return respond({paymentFinalized:true,orderId:String(body.order_id)});
 }catch(error){
  console.error("S09 scoped payment request rejected",error instanceof Error?error.message:"invalid request");
  return fail(409,"S09 observed payment not eligible");
 }
}
Deno.serve(handleS09PaymentGateway);