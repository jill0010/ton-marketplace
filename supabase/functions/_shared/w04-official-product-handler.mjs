// Dormant shared HTTP handler factory. No Deno.serve, exposed Supabase RPC,
// live connection, feature flag, publication, payment or permission activation.
// The only dependencies are server-configured Auth and dedicated native pool.
import {createOfficialDraftPostgresRepository} from "./w04-official-draft-postgres.mjs";

const MAX_BODY=512*1024; // permits fifty bounded descriptions, no unbounded read
const KEY=/^(?:ton:nft:(?:0|-1):[0-9a-f]{64}|telegram:(?:chat:-|user:)[1-9][0-9]{0,18})$/;
const CONTROL=/[\u0000-\u001f\u007f-\u009f]/;
const fail=code=>{throw new Error(code);};
function exact(x, keys) {
  return !!x && typeof x==="object" && !Array.isArray(x) &&
    Object.keys(x).length===keys.length && keys.every(k=>Object.hasOwn(x,k));
}
function price(p) {
  if (!exact(p,["mode","amount"])||!["fixed_gram","anchored_usdt"].includes(p.mode)||typeof p.amount!=="string")
    fail("W04_INPUT");
  const scale=p.mode==="fixed_gram"?9:6;
  const m=p.amount.match(new RegExp("^(0|[1-9][0-9]{0,9})(?:\\.([0-9]{1,"+scale+"}))?$"));
  if(!m) fail("W04_INPUT");
  const units=BigInt(m[1])*10n**BigInt(scale)+BigInt((m[2]??"").padEnd(scale,"0"));
  if(units<=0n||units>1000000000n*10n**BigInt(scale)) fail("W04_INPUT");
  return {priceMode:p.mode,priceUnits:units.toString()};
}
function commercial(m) {
  if(!exact(m,["name","description","mediaRef","price"])||typeof m.name!=="string"||m.name.length<1||m.name.length>255||
     m.name.trim()!==m.name||CONTROL.test(m.name)||typeof m.description!=="string"||m.description.length>4000||
     CONTROL.test(m.description.replace(/[\n\t]/g,""))||
     (m.mediaRef!==null&&(typeof m.mediaRef!=="string"||!/^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/.test(m.mediaRef)))) fail("W04_INPUT");
  // A mediaRef is only an opaque draft reference, never a URL to fetch or
  // evidence of media authorization. Future publication must resolve it.
  return {name:m.name,description:m.description,mediaRef:m.mediaRef,...price(m.price)};
}
const ADMISSION_KIND=["username","phone_number","gift","channel","group","bot"];
const MEDIA_TYPES=["image/png","image/jpeg","image/webp"];
const MEDIA_REF=/^sha256_[0-9a-f]{64}$/;
function validAdmissionKind(assetKey,kind) {
  return ADMISSION_KIND.includes(kind)&&(["username","phone_number","gift"].includes(kind)?assetKey.startsWith("ton:nft:0:"):kind==="bot"?assetKey.startsWith("telegram:user:"):assetKey.startsWith("telegram:chat:-"));
}
function normalize(body) {
  if(!exact(body,["action","items"])||!["save_drafts","read_drafts","reserve_listing","cancel_reservation","publish_listing","read_listings","request_admission","read_admission","submit_media"].includes(body.action)||
     !Array.isArray(body.items)||body.items.length<1||body.items.length>50) fail("W04_INPUT");
  if(["request_admission","read_admission","submit_media"].includes(body.action)){
    const action=body.action,keys=new Set();
    if(action==="submit_media"&&body.items.length!==1)fail("W04_INPUT");
    const items=body.items.map(x=>{
      if(!exact(x,action==="request_admission"?["assetKey","kind"]:action==="read_admission"?["assetKey"]:["assetKey","contentType","contentBase64"])||
         typeof x.assetKey!=="string"||!KEY.test(x.assetKey)||x.assetKey.startsWith("ton:nft:-1:")||keys.has(x.assetKey))fail("W04_INPUT");
      keys.add(x.assetKey);
      if(action==="request_admission"&&!validAdmissionKind(x.assetKey,x.kind))fail("W04_INPUT");
      if(action==="submit_media"&&(!MEDIA_TYPES.includes(x.contentType)||typeof x.contentBase64!=="string"||
         x.contentBase64.length<16||x.contentBase64.length>349528||!(/^[A-Za-z0-9+/]+={0,2}$/).test(x.contentBase64)))fail("W04_INPUT");
      return x;
    });
    return {action,items};
  }
  const isSave=body.action==="save_drafts",isRead=["read_drafts","read_listings"].includes(body.action);
  const keys=new Set();
  const items=body.items.map(x=>{
    if(!exact(x,isSave?["assetKey","expectedVersion","metadata"]:isRead?["assetKey"]:["assetKey","expectedVersion"])||
       typeof x.assetKey!=="string"||!KEY.test(x.assetKey)||keys.has(x.assetKey)||
       (!isRead&&(!Number.isSafeInteger(x.expectedVersion)||x.expectedVersion<(isSave?0:1)||x.expectedVersion>=Number.MAX_SAFE_INTEGER))) fail("W04_INPUT");
    keys.add(x.assetKey);
    if(isRead)return {assetKey:x.assetKey};
    const data={assetKey:x.assetKey,expectedVersion:x.expectedVersion};
    return isSave?{...data,metadata:commercial(x.metadata)}:data;
  });
  return {action:body.action,items};
}
async function boundedJson(request) {
  if(!/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type")??"")||!request.body) fail("W04_INPUT");
  const declared=request.headers.get("content-length");
  if(declared!==null&&(!/^[0-9]+$/.test(declared)||Number(declared)>MAX_BODY)) fail("W04_INPUT");
  const reader=request.body.getReader(),decoder=new TextDecoder("utf-8",{fatal:true});
  let total=0,text="";
  try {
    for(;;) {
      const {value,done}=await reader.read();if(done)break;
      total+=value.byteLength;if(total>MAX_BODY){await reader.cancel();fail("W04_INPUT");}
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  } catch {fail("W04_INPUT");} finally {reader.releaseLock();}
}
function confirmAck(ack, items, state) {
  if(!Array.isArray(ack)||ack.length!==items.length)fail("W04_DRAFT_DB_RESULT");
  const expected=new Map(items.map(x=>[x.assetKey,x.expectedVersion+1]));
  for(const row of ack) {
    if(!exact(row,["assetKey","version","state"])||row.state!==state||
       !expected.has(row.assetKey)||expected.get(row.assetKey)!==row.version) fail("W04_DRAFT_DB_RESULT");
    expected.delete(row.assetKey);
  }
  if(expected.size!==0)fail("W04_DRAFT_DB_RESULT");
  return ack;
}
function confirmRead(rows, items) {
  if(!Array.isArray(rows)||rows.length!==items.length)fail("W04_DRAFT_DB_RESULT");
  const keys=new Set(items.map(x=>x.assetKey));
  for(const row of rows){
    if(!exact(row,["assetKey","version","state","metadata"])||!keys.delete(row.assetKey)||
       !["missing","draft","held","listed"].includes(row.state)||
       (row.state==="missing"?(row.version!==null||row.metadata!==null):(!Number.isSafeInteger(row.version)||row.version<1)))fail("W04_DRAFT_DB_RESULT");
    if(row.metadata!==null){
      const m=row.metadata;
      if(!exact(m,["name","description","mediaRef","priceMode","priceUnits","draftVersion"])||
         typeof m.name!=="string"||typeof m.description!=="string"||(m.mediaRef!==null&&typeof m.mediaRef!=="string")||
         !["fixed_gram","anchored_usdt"].includes(m.priceMode)||typeof m.priceUnits!=="string"||!/^[1-9][0-9]{0,18}$/.test(m.priceUnits)||
         !Number.isSafeInteger(m.draftVersion)||m.draftVersion<1||m.draftVersion>row.version)fail("W04_DRAFT_DB_RESULT");
    }
  }
  if(keys.size)fail("W04_DRAFT_DB_RESULT");return rows;
}
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function confirmPublication(rows,items,read) {
  if(!Array.isArray(rows)||rows.length!==items.length)fail("W04_DRAFT_DB_RESULT");
  const expected=new Map(items.map(x=>[x.assetKey,x.expectedVersion]));
  for(const row of rows){
    if(!exact(row,read?["assetKey","version","state","productId","product"]:["assetKey","version","state","productId"])||
       !expected.has(row.assetKey))fail("W04_DRAFT_DB_RESULT");
    if(read&&row.state==="missing"){
      if(row.version!==null||row.productId!==null||row.product!==null)fail("W04_DRAFT_DB_RESULT");
    }else {
      if(!Number.isSafeInteger(row.version)||row.version<1||!UUID.test(row.productId)||
         (!read&&(row.version!==expected.get(row.assetKey)+1||row.state!=="listed"))||
         (read&&!["listed","unavailable"].includes(row.state)))fail("W04_DRAFT_DB_RESULT");
      if(read){
        const p=row.product;
        if(!exact(p,["id","type","name","description","mediaRef","priceMode","priceUnits","currency","deliveryMode","checkoutEnabled"])||
           p.id!==row.productId||!["username","phone_number","gift","channel","group"].includes(p.type)||
           typeof p.name!=="string"||typeof p.description!=="string"||(p.mediaRef!==null&&typeof p.mediaRef!=="string")||
           !["fixed_gram","anchored_usdt"].includes(p.priceMode)||typeof p.priceUnits!=="string"||!/^[1-9][0-9]{0,18}$/.test(p.priceUnits)||
           p.currency!=="GRAM"||p.deliveryMode!=="manual"||p.checkoutEnabled!==false)fail("W04_DRAFT_DB_RESULT");
      }
    }
    expected.delete(row.assetKey);
  }
  if(expected.size)fail("W04_DRAFT_DB_RESULT");return rows;
}
function confirmAdmission(rows,items,read){
  if(!Array.isArray(rows)||rows.length!==items.length)fail("W04_DRAFT_DB_RESULT");
  const keys=new Map(items.map(x=>[x.assetKey,x.kind]));
  for(const r of rows){
    if(!exact(r,read?["assetKey","kind","state","media"]:["assetKey","kind","submitted"])||!keys.has(r.assetKey))fail("W04_DRAFT_DB_RESULT");
    if(read){
      if(!["missing","pending","approved","verified","unavailable","bot_hold"].includes(r.state)||!Array.isArray(r.media)||r.media.length>3||
       (r.state==="missing"?(r.kind!==null||r.media.length!==0):!validAdmissionKind(r.assetKey,r.kind)))fail("W04_DRAFT_DB_RESULT");
      if(r.kind==="bot"&&r.state!=="bot_hold")fail("W04_DRAFT_DB_RESULT");
      const refs=new Set();
      for(const m of r.media){
        if(!exact(m,["mediaRef","contentType","state"])||!MEDIA_REF.test(m.mediaRef)||refs.has(m.mediaRef)||
           !MEDIA_TYPES.includes(m.contentType)||!["pending","approved","unavailable"].includes(m.state))fail("W04_DRAFT_DB_RESULT");
        refs.add(m.mediaRef);
      }
    }else if(r.kind!==keys.get(r.assetKey)||r.submitted!==true)fail("W04_DRAFT_DB_RESULT");
    keys.delete(r.assetKey);
  }
  if(keys.size)fail("W04_DRAFT_DB_RESULT");return rows;
}
function confirmMedia(r,item){
  if(!exact(r,["assetKey","mediaRef","submitted"])||r.assetKey!==item.assetKey||!MEDIA_REF.test(r.mediaRef)||r.submitted!==true)fail("W04_DRAFT_DB_RESULT");
  return [r];
}
function reply(status,body) {return Response.json(body,{status,headers:{"cache-control":"no-store","x-content-type-options":"nosniff"}});}
function publicError(e) {
  if(e?.message==="W04_INPUT")return reply(400,{ok:false,error:"INVALID_REQUEST"});
  if(e?.message==="W04_DRAFT_COMMIT_UNKNOWN")return reply(503,{ok:false,error:"COMMIT_UNKNOWN_HOLD"});
  if(e?.message==="W04_DRAFT_FORBIDDEN"||e?.code==="42501")return reply(403,{ok:false,error:"FORBIDDEN"});
  if(["23505","23514","40001","40P01","55P03","P0001","P0002","22003"].includes(e?.code))
    return reply(409,{ok:false,error:"DRAFT_OR_INVENTORY_CONFLICT"});
  return reply(503,{ok:false,error:"OPERATION_UNAVAILABLE_HOLD"});
}
export function createOfficialProductHandler({pool,auth}) {
  return async request=>{
    if(request.method!=="POST")return reply(405,{ok:false,error:"METHOD_NOT_ALLOWED"});
    try {
      const {action,items}=normalize(await boundedJson(request));
      const repository=createOfficialDraftPostgresRepository({pool,auth,request});
      const rows=await repository.withDraftWriteTransaction(async tx=>{
        if(await tx.authorizeOfficialDraftSave()!==true)fail("W04_DRAFT_FORBIDDEN");
        if(action==="request_admission")return confirmAdmission(await tx.requestAdmissionBatch(items),items,false);
        if(action==="read_admission")return confirmAdmission(await tx.readAdmissionBatch(items.map(x=>x.assetKey)),items,true);
        if(action==="submit_media")return confirmMedia(await tx.submitMedia(items[0]),items[0]);
        if(action==="read_drafts")return confirmRead(await tx.readCommercialBatch(items.map(x=>x.assetKey)),items);
        if(action==="read_listings")return confirmPublication(await tx.readPublicationBatch(items.map(x=>x.assetKey)),items,true);
        if(action==="publish_listing")return confirmPublication(await tx.publishBatch(items),items,false);
        const state=action==="reserve_listing"?"held":"draft";
        const ack=action==="save_drafts"?await tx.saveCommercialBatch(items):await tx.changeListingHold(items,action==="reserve_listing");
        return confirmAck(ack,items,state);
      });
      // The repository releases this ACK only after confirmed COMMIT.
      return reply(200,{ok:true,items:rows});
    } catch(e) {return publicError(e);}
  };
}

// Dormant management backend adapter, matching the existing admin success
// envelope. Mount only on a separately approved route and configured origin.
// No legacy service_role handler, public catalog or automatic mutation retry.
export function createOfficialProductAdminHandler({pool,auth,allowedOrigins=[]}) {
  const origins=new Set(allowedOrigins);
  if([...origins].some(o=>typeof o!=="string"||new URL(o).origin!==o||!o.startsWith("https://")))fail("W04_INPUT");
  const handler=createOfficialProductHandler({pool,auth});
  return async request=>{
    const origin=request.headers.get("origin");
    if(origin!==null&&!origins.has(origin))return reply(403,{success:false,error:"FORBIDDEN"});
    const headers={"cache-control":"no-store","x-content-type-options":"nosniff","vary":"Origin",
      ...(origin?{"access-control-allow-origin":origin}:{})};
    if(request.method==="OPTIONS")return new Response(null,{status:204,headers:{...headers,
      "access-control-allow-methods":"POST, OPTIONS","access-control-allow-headers":"authorization, content-type, apikey, x-client-info"}});
    const response=await handler(request),{ok,...result}=await response.json();
    return Response.json({success:ok,...result},{status:response.status,headers});
  };
}
