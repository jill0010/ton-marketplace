import {Address} from "npm:@ton/core@0.63.1";
import type {createClient} from "npm:@supabase/supabase-js@2.118.0";
import {createOrderStatusHandler} from "../marketplace-v3-mainnet-order-status/handler.ts";
import {createPurchaseIntentHandler} from "../marketplace-v3-mainnet-purchase-intent/handler.ts";
const at=1797670000000,actor="10000000-0000-4000-8000-000000000001",sid="10000000-0000-4000-8000-000000000002",wid="10000000-0000-4000-8000-000000000003",catalogId="10000000-0000-4000-8000-000000000004",orderId="10000000-0000-4000-8000-000000000005",intentId="10000000-0000-4000-8000-000000000006";
const wallet="0:"+"a".repeat(64),seller="0:"+"b".repeat(64),item="0:"+"c".repeat(64),market="EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg",marketRaw=Address.parse(market).toRawString(),pid="9007199254740993",query="9007199254740994",order="9007199254740995",price="1000000000",token="synthetic.only.token.not.real.1234";
const body={product_id:pid,marketplace_address:market,buyer_address:wallet},purchase={...body,product_uuid:catalogId,price_nano:price};
const env=(k:string)=>({SUPABASE_URL:"https://qmvvlkierfiogituccbo.supabase.co",SUPABASE_SERVICE_ROLE_KEY:"synthetic-db-key-not-real-1234",V3_MAINNET_MARKETPLACE_ADDRESS:market,TONCENTER_MAINNET_API_KEY:"synthetic-rpc-key",V3_MAINNET_TREASURY_ADDRESS:"0:"+"d".repeat(64)} as Record<string,string>)[k];
const proof={wallet_identity_id:wid,wallet_address:wallet,network:"-239",verified_at:new Date(at-1000).toISOString(),proof_expires_at:new Date(at+600000).toISOString()};
const claims={sub:actor,session_id:sid,aal:"aal1",exp:at/1000+600};
const catalog={id:catalogId,type:"username",price:"1",currency:"TON",status:"listed",delivery_mode:"escrow",listing_kind:"sale",product_metadata:{v3_mainnet_product_id:pid,v3_mainnet_marketplace_address:market},marketplace_contract_address:market,marketplace_product_id:pid,nft_item_address:item,seller_wallet_raw:seller};
const indexed={id:orderId,network_global_id:-239,marketplace_raw:marketRaw,chain_order_id:order,chain_product_id:pid,payment_query_id:query,price_nano:price,reserve_nano:"200000000",buyer_wallet_raw:wallet,seller_wallet_raw:seller,nft_item_raw:item,payment_tx_hash:"d".repeat(64),nft_delivery_tx_hash:null,payment_state:"observed",nft_delivery_state:"unverified",reserve_state:"allocated",settlement_state:"unverified",updated_at:new Date(at).toISOString()};
const linked={id:intentId,requester_id:actor,network_global_id:-239,marketplace_raw:marketRaw,chain_product_id:pid,buyer_wallet_raw:wallet,payment_query_id:query,price_nano:price,reserve_nano:"200000000",state:"observed",bound_order_id:orderId};
const prior={...linked,state:"prepared",deadline_seconds:at/1000+120};
const check=(v:unknown,m:string)=>{if(!v)throw Error(m)};
type Row=Record<string,unknown>;
function fixture(){
 const calls:string[]=[],filters:Record<string,unknown>[]=[];
 let user:Row|null={id:actor,is_anonymous:true},claim:Row={...claims},walletRows:Row[]=[{...proof}],proofReads=0;
 let data:Row|null={...indexed},links:Row[]=[{...linked}],product:Row={...catalog},previous:Row[]=[{...prior}],release=false,changeOnSecondProof:Row|null=null,changeClaimsOnSecond:Row|null=null;
 let inserts=0,signs=0,reads=0,replaceAfterInsert=false,atomicCalls=0;
 let statusCalls=0,statusError=false,statusOverride:Row|null=null,lastStatus:Row|null=null,progress:Row|null=null,receipts:Row[]=[];
 let atomicError=false,catalogError=false,atomicOverride:Row|null=null,snapshotOverride:string|null=null,lastAtomic:Row|null=null;
 const db={
  auth:{
   getUser(t:string){check(t===token,"unexpected auth token");calls.push("getUser");return Promise.resolve({data:{user},error:null})},
   getClaims(t:string){check(t===token,"unexpected claims token");calls.push("getClaims");return Promise.resolve({data:{claims:replaceAfterInsert&&inserts>0?{...claim,session_id:wid}:changeClaimsOnSecond&&proofReads>0?{...claim,...changeClaimsOnSecond}:claim},error:null})}
  },
  rpc(name:string,args:Row){
   if(name==="w03_v3_order_status_snapshot"){
    calls.push("atomicStatus");++statusCalls;lastStatus=args;
    check(args.a===actor&&args.s===sid&&args.w===wid&&args.level==="aal1"&&args.wallet===wallet,"wrong atomic status claims");
    check(args.revision===walletRows[0].verified_at&&args.expiry===walletRows[0].proof_expires_at&&args.token_exp===new Date(claims.exp*1000).toISOString(),"wrong atomic status proof");
    check(args.product===pid,"wrong atomic status product");
    return Promise.resolve({data:statusError?null:statusOverride??(data?{outcome:"found",order:data,intent:links[0],progress,receipts}:{outcome:"not_found"}),error:statusError?{code:"PGRST202"}:null});
   }
   if(name==="w03_v3_catalog_snapshot"){
    check(args.catalog===catalogId,"wrong snapshot scope");calls.push("catalogSnapshot");
    return Promise.resolve({data:catalogError?null:snapshotOverride??JSON.stringify(product),error:catalogError?{code:"PGRST202"}:null});
   }
   if(name==="w03_v3_prepare_unsigned"){
    calls.push("atomicPrepare");++atomicCalls;lastAtomic=args;
    check(args.a===actor&&args.s===sid&&args.w===wid&&args.level==="aal1"&&args.wallet===wallet,"wrong server claims");
    check(args.revision===walletRows[0].verified_at&&args.expiry===walletRows[0].proof_expires_at&&
     args.token_exp===new Date(claims.exp*1000).toISOString(),"wrong exact proof/expiry");
    check(args.catalog===catalogId&&args.market===marketRaw&&args.product===pid&&args.price===price&&
     args.expected_catalog_text===(snapshotOverride??JSON.stringify(product)),"wrong atomic catalog or amount");
    if(atomicError)return Promise.resolve({data:null,error:{code:"PGRST202"}});
    if(atomicOverride)return Promise.resolve({data:atomicOverride,error:null});
    if(previous.length)return Promise.resolve({data:{outcome:"recovered",intent_id:intentId,query_id:query,deadline_seconds:at/1000+120,maySign:false,mayBroadcast:false},error:null});
    ++inserts;
    return Promise.resolve({data:{outcome:"created",intent_id:intentId,query_id:args.query_id,deadline_seconds:args.deadline,maySign:false,mayBroadcast:false},error:null});
   }
   check(name==="get_current_ton_wallet_identity"&&args.p_auth_user_id===actor,"wrong wallet RPC");
   calls.push("walletProof");++proofReads;return Promise.resolve({data:proofReads===2&&changeOnSecondProof?[changeOnSecondProof]:walletRows,error:null})
  },
  from(table:string){
   if(statusCalls>0)throw Error("V3 status attempted legacy direct access after RPC");
   if(table==="marketplace_v3_mainnet_purchase_intents"&&atomicCalls>0)throw Error("V3 attempted legacy direct access after RPC");
   calls.push(table);const where:Row={table};filters.push(where);
   const result=()=>{
    if(table==="marketplace_v3_mainnet_orders")return {data,error:null};
    if(table==="marketplace_v3_mainnet_purchase_intents")return {data:where.bound_order_id?links:previous,error:null,count:0};
    if(table==="marketplace_v3_mainnet_settlement_progress")return {data:null,error:null};
    if(table==="marketplace_v3_mainnet_receipts")return {data:[],error:null};
    if(table==="products")return {data:product,error:null};
    throw Error("Unexpected table "+table);
   };
   const q={select(_s:string,_o?:unknown){return q},eq(k:string,v:unknown){where[k]=v;return q},gte(k:string,v:unknown){where[k]=v;return q},order(_k:string,_o:unknown){return q},limit(_n:number){return q},in(_k:string,_v:unknown[]){return q},maybeSingle(){return Promise.resolve(result())},single(){return Promise.resolve({data:{id:intentId},error:null})},insert(value:Row){++inserts;where.insert=value;return q},then(resolve:(v:unknown)=>unknown){return Promise.resolve(result()).then(resolve)}};
   return q;
  }
 };
 const client=((_url:string,_key:string)=>db) as unknown as typeof createClient;
 const fetcher=(async(input:RequestInfo|URL,init?:RequestInit)=>{
  const url=String(input);++reads;
  if(url.endsWith("/marketplace-v3-mainnet-readonly")){check((init?.headers as Row).authorization==="Bearer "+token,"gate bearer mismatch");return Response.json({success:true,network:"mainnet",checkout_enabled:release,release_scope:"public",maySign:false,mayBroadcast:false})}
  if(url==="https://toncenter.com/api/v3/runGetMethod"){
   const x=JSON.parse(String(init?.body));check(x.address===marketRaw&&x.stack[0].value===pid,"getter scope mismatch");
   const num=(v:string)=>({type:"num",value:v});
   const stack=x.method==="productStatusV2"?[num("2")]:x.method==="orderIdForProductV2"?[{type:"null"}]:x.method==="productV2"?Array.from({length:10},(_,i)=>num(i===0?pid:i===3?price:i===7?"2":"0")):null;
   check(stack,"unknown getter");return Response.json({exit_code:0,stack});
  }
  throw Error("Unexpected HTTP port "+url);
 }) as typeof fetch;
 const status=createOrderStatusHandler({env,client,now:()=>at});
 const intent=createPurchaseIntentHandler({env,client,now:()=>at,fetcher,control:async()=>{throw Error("V4 control must stay closed")},signAnchor:()=>{++signs;throw Error("No signing in fixture")}});
 return {status,intent,calls,filters,get inserts(){return inserts},get signs(){return signs},get reads(){return reads},get atomicCalls(){return atomicCalls},get statusCalls(){return statusCalls},get lastStatus(){return lastStatus},disableStatus(){statusError=true},setStatus(v:Row){statusOverride=v},setProgress(v:Row|null){progress=v},setReceipts(v:Row[]){receipts=v},get lastAtomic(){return lastAtomic},disableAtomic(){atomicError=true},disableSnapshot(){catalogError=true},setAtomic(v:Row){atomicOverride=v},setSnapshot(v:string){snapshotOverride=v},setUser(v:Row|null){user=v},setClaims(v:Row){claim=v},setProof(v:Row[]){walletRows=v},setOrder(v:Row|null){data=v},setLinks(v:Row[]){links=v},setCatalog(v:Row){product=v},setPrior(v:Row[]){previous=v},enableSyntheticRelease(){release=true},changeProof(v:Row){changeOnSecondProof=v},changeClaims(patch:Row={session_id:wid}){changeClaimsOnSecond=patch},replaceSessionAfterInsert(){replaceAfterInsert=true}};
}
function request(b:Row,auth=true,origin="http://localhost:5173"){
 return new Request("https://synthetic.invalid/edge",{method:"POST",headers:{origin,"content-type":"application/json",apikey:"synthetic-client-key-only-123456",...(auth?{authorization:"Bearer "+token}:{})},body:JSON.stringify(b)});
}
async function expect(r:Response,status:number){const b=await r.json();check(r.status===status,"HTTP "+r.status+" expected "+status+" "+JSON.stringify(b));check(r.headers.get("cache-control")==="no-store","missing no-store");return b}
Deno.test("R6 E actual status HTTP rejects unverified caller before order query",async()=>{
 for(const change of [(x:ReturnType<typeof fixture>)=>x.setUser(null),(x:ReturnType<typeof fixture>)=>x.setUser({id:actor,is_anonymous:false}),(x:ReturnType<typeof fixture>)=>x.setProof([{...proof,wallet_address:seller}]),(x:ReturnType<typeof fixture>)=>x.setProof([{...proof,proof_expires_at:new Date(at).toISOString()}]),(x:ReturnType<typeof fixture>)=>x.setClaims({...claims,session_id:null}),(x:ReturnType<typeof fixture>)=>x.setProof([proof,proof])]){
  const x=fixture();change(x);await expect(await x.status(request(body)),403);check(!x.calls.includes("marketplace_v3_mainnet_orders")&&x.statusCalls===0,"unadmitted order read");
 }
 const x=fixture();await expect(await x.status(request(body,false)),401);check(x.calls.length===0,"missing bearer reached backend");
});
Deno.test("R6 E actual status HTTP exact order and not found projection remain nonpayable",async()=>{
 const x=fixture(),b=await expect(await x.status(request(body)),200);
 check(b.found===true&&b.order_id===order&&b.product_id===pid&&b.intent_id===intentId&&b.buyer_wallet_raw===wallet&&b.marketplace_raw===marketRaw&&b.completed===false&&b.maySign===false&&b.mayBroadcast===false,"exact status projection mismatch");
 const q=x.lastStatus;check(x.statusCalls===1&&x.filters.length===0&&q?.market===marketRaw&&q?.product===pid&&q?.wallet===wallet&&q?.a===actor,"wrong atomic database scope");
 const y=fixture();y.setOrder(null);const z=await expect(await y.status(request(body)),200);check(z.found===false&&z.product_id===pid&&z.buyer_wallet_raw===wallet&&z.mayBroadcast===false,"not found projection mismatch");
});
Deno.test("R6 E actual status HTTP rejects substituted order intent and missing finalized receipts",async()=>{
 for(const patch of [{chain_product_id:"1"},{buyer_wallet_raw:seller},{chain_order_id:9007199254740996}]){
  const x=fixture();x.setOrder({...indexed,...patch});await expect(await x.status(request(body)),502);
 }
 const x=fixture();x.setLinks([{...linked,payment_query_id:"1"}]);await expect(await x.status(request(body)),502);
 const y=fixture();y.setOrder({...indexed,payment_state:"finalized",nft_delivery_state:"finalized",reserve_state:"refunded",settlement_state:"finalized",nft_delivery_tx_hash:"e".repeat(64)});await expect(await y.status(request(body)),502);
});
Deno.test("R6 E actual status HTTP suppresses result after native claim or exact proof revision changes",async()=>{
 const x=fixture();x.changeProof({...proof,proof_expires_at:new Date(at+610000).toISOString()});const a=await expect(await x.status(request(body)),403);check(a.found===undefined&&a.order_id===undefined,"revoked result leaked");
 const y=fixture();y.setOrder(null);y.changeClaims();await expect(await y.status(request(body)),403);
});
Deno.test("R6 E actual intent HTTP denies wallet substitution and preserves V3 and V4 release blocks",async()=>{
 const x=fixture();x.setProof([{...proof,wallet_address:seller}]);await expect(await x.intent(request(purchase)),409);check(x.reads===0&&x.inserts===0,"bad wallet reached checkout");
 const y=fixture();await expect(await y.intent(request(purchase)),409);check(y.reads===1&&y.inserts===0&&y.signs===0,"closed V3 gate bypassed");
 const z=fixture();await expect(await z.intent(request({...purchase,chain_version:"v4-mainnet"})),409);check(z.calls.length===0&&z.reads===0&&z.signs===0,"closed V4 binding bypassed");
});
Deno.test("R6 E actual intent HTTP rejects unsupported kinds and exact catalog substitution",async()=>{
 for(const patch of [{type:"bot"},{type:"channel"},{type:"native_gift"},{type:"gift",nft_item_address:null},{seller_wallet_raw:wallet},{price:"2"},{marketplace_product_id:"1"}]){
  const x=fixture();x.enableSyntheticRelease();x.setCatalog({...catalog,...patch});await expect(await x.intent(request(purchase)),409);check(x.reads===1&&x.inserts===0&&x.signs===0,"unsupported asset reached getter or insert");
 }
});
Deno.test("R6 E actual intent HTTP exact prior recovery and changed native admission deny before mutation",async()=>{
 const x=fixture();x.enableSyntheticRelease();const b=await expect(await x.intent(request(purchase)),200);
 check(b.intent_id===intentId&&b.query_id===query&&b.product_id===pid&&b.buyer_wallet_raw===wallet&&b.maySign===false&&b.mayBroadcast===false&&x.inserts===0&&x.signs===0,"prior intent not recovered exactly");
 const y=fixture();y.enableSyntheticRelease();y.changeClaims();await expect(await y.intent(request(purchase)),409);check(y.inserts===0&&y.signs===0,"changed native admission recovered intent");
});
Deno.test("R6 E actual intent HTTP synthetic unsigned insert exact binding and expiry recheck",async()=>{
 const x=fixture();x.enableSyntheticRelease();x.setPrior([]);const b=await expect(await x.intent(request(purchase)),200);
 const row=x.lastAtomic as Row;
 check(x.atomicCalls===1&&x.inserts===1&&x.signs===0&&row.a===actor&&row.product===pid&&row.wallet===wallet&&row.catalog===catalogId&&row.query_id===b.query_id&&row.v4_signed_payload===undefined&&!x.calls.includes("marketplace_v3_mainnet_purchase_intents")&&b.maySign===false&&b.mayBroadcast===false,"unsigned atomic insert mismatch");
 const y=fixture();y.enableSyntheticRelease();y.setPrior([]);y.changeProof({...proof,proof_expires_at:new Date(at).toISOString()});await expect(await y.intent(request(purchase)),409);check(y.inserts===0&&y.signs===0,"expired proof inserted intent");
});

Deno.test("R6 E persistent wallet reproof at unchanged expiry seals actual buyer HTTP results",async()=>{
 const persistent={...proof,proof_expires_at:"9999-12-31T23:59:59Z",verified_at:"2026-12-01T00:00:00.123456Z"};
 const next={...persistent,verified_at:"2026-12-01T00:00:00.123457Z"};
 const x=fixture();x.setProof([persistent]);x.changeProof(next);
 const a=await expect(await x.status(request(body)),403);check(a.order_id===undefined,"same-expiry reproof leaked order");
 const y=fixture();y.enableSyntheticRelease();y.setProof([persistent]);y.setPrior([]);y.changeProof(next);
 await expect(await y.intent(request(purchase)),409);check(y.inserts===0&&y.signs===0,"same-expiry reproof inserted intent");
 for(const value of [undefined,"invalid",new Date(at+1000).toISOString()]){
  const z=fixture();z.setProof([{...persistent,verified_at:value}]);await expect(await z.status(request(body)),403);
  check(!z.calls.includes("marketplace_v3_mainnet_orders")&&z.statusCalls===0,"invalid proof revision reached order query");
 }
});

Deno.test("R6 E actual intent HTTP suppresses late insert response on session replacement",async()=>{
 const x=fixture();x.enableSyntheticRelease();x.setPrior([]);x.replaceSessionAfterInsert();
 const b=await expect(await x.intent(request(purchase)),409);
 check(x.inserts===1&&x.signs===0&&b.intent_id===undefined&&b.query_id===undefined,"late insert result escaped replaced session");
});

Deno.test("W03-B1 actual fixed-buyer HTTP denies invalid native claims and malformed wallet identity",async()=>{
 for(const patch of [{sub:wid},{aal:"aal3"},{exp:at/1000},{exp:Number.MAX_SAFE_INTEGER},{session_id:"not-a-uuid"}]){
  const x=fixture();x.setClaims({...claims,...patch});
  await expect(await x.status(request(body)),403);
  check(!x.calls.includes("marketplace_v3_mainnet_orders")&&x.statusCalls===0,"invalid claim reached order query");
 }
 const x=fixture();x.setProof([{...proof,wallet_identity_id:"not-a-uuid"}]);
 await expect(await x.status(request(body)),403);
 check(!x.calls.includes("marketplace_v3_mainnet_orders")&&x.statusCalls===0,"malformed wallet UUID reached order query");
});
Deno.test("W03-B1 actual fixed-buyer HTTP fences AAL, token expiry and wallet identity substitution",async()=>{
 for(const patch of [{aal:"aal2"},{exp:claims.exp+1},{sub:wid}]){
  const x=fixture();x.changeClaims(patch);
  const b=await expect(await x.status(request(body)),403);
  check(b.order_id===undefined&&b.intent_id===undefined,"changed native claim leaked order");
  const y=fixture();y.enableSyntheticRelease();y.setPrior([]);y.changeClaims(patch);
  const c=await expect(await y.intent(request(purchase)),409);
  check(c.intent_id===undefined&&c.query_id===undefined&&y.inserts===0&&y.signs===0,"changed native claim reached intent write");
 }
 const x=fixture();x.changeProof({...proof,wallet_identity_id:sid});
 const b=await expect(await x.status(request(body)),403);
 check(b.order_id===undefined,"substituted wallet identity leaked order");
});

Deno.test("W03-B3 V3 missing or denied atomic RPC never falls back to direct intent reads/writes",async()=>{
 for(const fault of [(x:ReturnType<typeof fixture>)=>x.disableAtomic(),(x:ReturnType<typeof fixture>)=>x.setAtomic({outcome:"denied",maySign:false,mayBroadcast:false})]){
  const x=fixture();x.enableSyntheticRelease();x.setPrior([]);fault(x);
  const b=await expect(await x.intent(request(purchase)),409);
  check(x.atomicCalls===1&&x.inserts===0&&x.signs===0&&b.intent_id===undefined&&b.query_id===undefined&&
   !x.calls.includes("marketplace_v3_mainnet_purchase_intents"),"RPC failure bypassed atomic boundary");
 }
 const y=fixture();y.enableSyntheticRelease();y.disableSnapshot();
 await expect(await y.intent(request(purchase)),409);
 check(y.atomicCalls===0&&y.inserts===0&&!y.calls.includes("products"),"snapshot failure fell back to Data API");
});
Deno.test("W03-B3 exact opaque snapshot retains big integers, microsecond proof and native claims",async()=>{
 const x=fixture();x.enableSyntheticRelease();x.setPrior([]);
 const exact=JSON.stringify(catalog).replace('"product_metadata":{','"product_metadata":{"precision_probe":18446744073709551615,');
 x.setSnapshot(exact);x.setProof([{...proof,verified_at:"2026-12-01T00:00:00.123456Z"}]);
 const b=await expect(await x.intent(request(purchase)),200);
 check(x.atomicCalls===1&&x.lastAtomic?.expected_catalog_text===exact&&x.lastAtomic?.revision==="2026-12-01T00:00:00.123456Z"&&b.product_id===pid,"opaque snapshot precision loss");
 const y=fixture();y.enableSyntheticRelease();y.setSnapshot(JSON.stringify({...catalog,marketplace_product_id:Number(pid)}));
 await expect(await y.intent(request(purchase)),409);
 check(y.atomicCalls===0,"unsafe numeric ID reached writer");
});
Deno.test("W03-B3 malformed, unsafe or mismatched atomic output cannot expose any intent",async()=>{
 const ok={outcome:"recovered",intent_id:intentId,query_id:query,deadline_seconds:at/1000+120,maySign:false,mayBroadcast:false};
 for(const patch of [{maySign:true},{mayBroadcast:true},{intent_id:"not-uuid"},{query_id:9007199254740992},
   {query_id:"18446744073709551616"},{deadline_seconds:at/1000+30},{outcome:"created"},{signed_payload:"forbidden"},{outcome:"unknown"}]){
  const x=fixture();x.enableSyntheticRelease();x.setAtomic({...ok,...patch});
  const b=await expect(await x.intent(request(purchase)),409);
  check(b.intent_id===undefined&&b.query_id===undefined&&x.signs===0&&!x.calls.includes("marketplace_v3_mainnet_purchase_intents"),"malformed RPC response leaked payment intent");
 }
});

Deno.test("W03-B3-Read V3 RPC denial, absence, malformed projection or other requester never leaks identifiers",async()=>{
 for(const [change,code] of [
  [(x:ReturnType<typeof fixture>)=>x.disableStatus(),502],
  [(x:ReturnType<typeof fixture>)=>x.setStatus({outcome:"denied"}),403],
  [(x:ReturnType<typeof fixture>)=>x.setStatus({outcome:"not_found",order_id:order}),502],
  [(x:ReturnType<typeof fixture>)=>x.setStatus({outcome:"found",order:indexed,intent:{...linked,requester_id:sid},progress:null,receipts:[]}),502],
  [(x:ReturnType<typeof fixture>)=>x.setStatus({outcome:"found",order:indexed,intent:linked,progress:null,receipts:Array(33).fill({})}),502],
 ] as const){
  const x=fixture();change(x);const b=await expect(await x.status(request(body)),code);
  check(x.statusCalls===1&&x.filters.length===0&&b.order_id===undefined&&b.intent_id===undefined&&b.found===undefined,"failure leaked or fell back");
 }
});
Deno.test("W03-B3-Read historical V3 contract is exact, not current namespace or arbitrary address",async()=>{
 const old="EQCHjJeq3pV4awBXTx7eo7NxZktxybT4Gz3UkDI37Ta-QL-v",raw=Address.parse(old).toRawString();
 const x=fixture();x.setOrder({...indexed,marketplace_raw:raw});x.setLinks([{...linked,marketplace_raw:raw}]);
 const b=await expect(await x.status(request({...body,marketplace_address:old})),200);
 check(b.found===true&&b.marketplace_raw===raw&&x.lastStatus?.market===raw&&x.filters.length===0,"history namespace not exact");
 const y=fixture();y.setOrder({...indexed,marketplace_raw:raw});
 await expect(await y.status(request(body)),502);
 const z=fixture();await expect(await z.status(request({...body,marketplace_address:seller})),404);
 check(z.statusCalls===0,"arbitrary namespace queried");
});
Deno.test("W03-B3-Read exact progress and five independently finalized receipts remain mandatory",async()=>{
 const progress={network_global_id:-239,marketplace_raw:marketRaw,chain_order_id:order,stage:"vault_observed_unfinalized",statement_hash:"a".repeat(64),observed_at:new Date(at).toISOString()};
 const x=fixture();x.setOrder({...indexed,settlement_state:"observed"});x.setProgress(progress);
 const b=await expect(await x.status(request(body)),200);
 check(b.completed===false&&b.settlement_progress==="vault_observed_unfinalized","unfinalized progress incorrectly completed");
 const y=fixture();y.setOrder({...indexed,settlement_state:"observed"});y.setProgress({...progress,chain_order_id:"1"});
 await expect(await y.status(request(body)),502);
 const z=fixture();z.setOrder({...indexed,settlement_state:"observed"});await expect(await z.status(request(body)),502);
});

Deno.test("W03-B3-Read completed snapshot uses exact receipt hashes, amounts and finality; never grants spend authority",async()=>{
 const final={...indexed,payment_state:"finalized",nft_delivery_state:"finalized",reserve_state:"refunded",settlement_state:"finalized",nft_delivery_tx_hash:"e".repeat(64)};
 const kinds=["payment_inbound","nft_delivery","reserve_refund_receipt","seller_payout","platform_payout"];
 const accounts=[marketRaw,item,wallet,seller,"0:"+"d".repeat(64)];
 const rows=kinds.map((evidence_kind,i)=>({evidence_kind,account_raw:accounts[i],tx_hash:["d","e","a","b","c"][i].repeat(64),message_hash:"f".repeat(64),lt:"9007199254740993",amount_nano:evidence_kind==="reserve_refund_receipt"?"200000000":"1",tx_success:true,recipient_finalized:true,block_seqno:1}));
 const x=fixture();x.setOrder(final);x.setReceipts(rows);
 const b=await expect(await x.status(request(body)),200);
 check(b.completed===true&&b.maySign===false&&b.mayBroadcast===false&&x.filters.length===0&&b.receipts===undefined&&b.requester_id===undefined,"valid finality response mismatch");
 for(const bad of [rows.slice(1),[...rows,rows[0]],rows.map((r,i)=>i===2?{...r,amount_nano:"200000001"}:r),rows.map((r,i)=>i===0?{...r,tx_hash:"0".repeat(64)}:r),rows.map((r,i)=>i===4?{...r,recipient_finalized:false}:r)]){
  const y=fixture();y.setOrder(final);y.setReceipts(bad);const r=await expect(await y.status(request(body)),502);
  check(r.completed===undefined&&r.order_id===undefined&&y.filters.length===0,"incomplete evidence leaked completion");
 }
});
