import {W04_FORMAL_URL,W04_FORMAL_ORIGIN} from "./w04-unified-target.mjs";
// Dormant shared HTTP handler factory. No Deno.serve, exposed Supabase RPC,
// live connection, feature flag, publication, payment or permission activation.
// The only dependencies are server-configured Auth and dedicated native pool.
import {createOfficialDraftPostgresRepository,requiresOfficialPhaseOne} from "./w04-official-draft-postgres.mjs";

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
const KINDS=["username","phone_number","gift","channel","group","bot"];
function validKind(assetKey,kind) {
  return KINDS.includes(kind)&&(["username","phone_number","gift"].includes(kind)?assetKey.startsWith("ton:nft:0:"):kind==="bot"?assetKey.startsWith("telegram:user:"):assetKey.startsWith("telegram:chat:-"));
}
function validLocator(kind,id) {
  if(typeof id!=="string")return false;
  if(kind==="username")return /^[a-z][a-z0-9_]{3,31}$/.test(id);
  if(kind==="phone_number")return /^888[0-9]{8}$/.test(id);
  if(kind==="gift")return /^[a-z][a-z0-9]{0,100}-[0-9]{1,12}$/.test(id);
  return ["channel","group"].includes(kind)&&/^@[a-z][a-z0-9_]{3,31}$/.test(id);
}
function normalize(body) {
  if(!exact(body,["action","items"])||!["upload_products","read_listings","resolve_identifiers","check_access","save_drafts","read_drafts","publish_listing","list_admin_products","change_published_listing"].includes(body.action)||
     !Array.isArray(body.items)||body.items.length>50)fail("W04_INPUT");
  // Empty, data-free readiness request; never accepts caller identity or asset keys.
  if(body.action==="check_access"){
    if(body.items.length!==0)fail("W04_INPUT");
    return {action:body.action,items:[]};
  }
  if(body.action==="list_admin_products"){
    if(body.items.length!==1)fail("W04_INPUT");
    const p=body.items[0];
    if(!exact(p,["afterKey","pageSize"])||(p.afterKey!==null&&(typeof p.afterKey!=="string"||!KEY.test(p.afterKey)))||
       !Number.isSafeInteger(p.pageSize)||p.pageSize<1||p.pageSize>50)fail("W04_INPUT");
    return {action:body.action,items:[{afterKey:p.afterKey,pageSize:p.pageSize}]};
  }
  if(body.action==="change_published_listing"){
    if(body.items.length!==1)fail("W04_INPUT");
    const x=body.items[0];
    if(!x||!["reprice","delist","renew","relist"].includes(x.operation)||
       !exact(x,x.operation==="reprice"?["assetKey","expectedVersion","operation","price"]:["assetKey","expectedVersion","operation"])||
       typeof x.assetKey!=="string"||!KEY.test(x.assetKey)||x.assetKey.startsWith("ton:nft:-1:")||
       !Number.isSafeInteger(x.expectedVersion)||x.expectedVersion<1||x.expectedVersion>=Number.MAX_SAFE_INTEGER)fail("W04_INPUT");
    if(x.assetKey.startsWith("telegram:user:"))fail("W04_BOT_HOLD");
    return {action:body.action,items:[{assetKey:x.assetKey,expectedVersion:x.expectedVersion,operation:x.operation,...(x.operation==="reprice"?price(x.price):{})}]};
  }
  if(body.items.length<1)fail("W04_INPUT");
  const read=body.action==="read_listings"||body.action==="read_drafts",draft=body.action==="save_drafts",publish=body.action==="publish_listing",keys=new Set();
  const items=body.items.map(x=>{
    if(body.action==="resolve_identifiers"){
      if(!exact(x,["kind","identifier"]))fail("W04_INPUT");
      if(x.kind==="bot")fail("W04_BOT_HOLD");
      if(!validLocator(x.kind,x.identifier))fail("W04_INPUT");
      const k=x.kind+":"+x.identifier;
      if(keys.has(k))fail("W04_INPUT");
      keys.add(k);return {kind:x.kind,identifier:x.identifier};
    }
    const withIdentifier=!read&&!publish&&x&&Object.hasOwn(x,"identifier");
    const itemKeys=read?["assetKey"]:publish?["assetKey","expectedVersion"]:
      ["assetKey","kind","metadata",...(draft?["expectedVersion"]:[]),...(withIdentifier?["identifier"]:[])];
    if(!exact(x,itemKeys)||typeof x.assetKey!=="string"||
       !KEY.test(x.assetKey)||x.assetKey.startsWith("ton:nft:-1:")||keys.has(x.assetKey))fail("W04_INPUT");
    keys.add(x.assetKey);
    if((draft||publish||body.action==="read_drafts")&&x.assetKey.startsWith("telegram:user:"))fail("W04_BOT_HOLD");
    if(read)return {assetKey:x.assetKey};
    if((draft||publish)&&(!Number.isSafeInteger(x.expectedVersion)||x.expectedVersion<(draft?0:1)||
       x.expectedVersion>Number.MAX_SAFE_INTEGER-(publish?2:1)))fail("W04_INPUT");
    if(publish)return {assetKey:x.assetKey,expectedVersion:x.expectedVersion};
    if(!validKind(x.assetKey,x.kind)||!exact(x.metadata,["description","price"])||
       typeof x.metadata.description!=="string"||x.metadata.description.length>4000||
       CONTROL.test(x.metadata.description.replace(/[\n\t]/g,"")))fail("W04_INPUT");
    if(x.kind==="bot")fail("W04_BOT_HOLD");
    if(withIdentifier&&!validLocator(x.kind,x.identifier))fail("W04_INPUT");
    return {assetKey:x.assetKey,kind:x.kind,...(draft?{expectedVersion:x.expectedVersion}:{}),...(withIdentifier?{identifier:x.identifier}:{}),metadata:{description:x.metadata.description,...price(x.metadata.price)}};
  });
  return {action:body.action,items};
}
async function resolveIdentifiers(repository,items,resolveGiftLink){
  // A short authenticated DB lease is released before any public page read.
  const rows=await repository.withDraftWriteTransaction(async tx=>{
    if(await tx.authorizeOfficialDraftSave()!==true)fail("W04_DRAFT_FORBIDDEN");
    const answer=await tx.resolveUploadIdentifiers(items);
    if(!Array.isArray(answer)||answer.length!==items.length||answer.some((r,i)=>
      !exact(r,["kind","identifier","assetKey"])||r.kind!==items[i].kind||r.identifier!==items[i].identifier||
      (r.assetKey!==null&&(typeof r.assetKey!=="string"||!KEY.test(r.assetKey)||!validKind(r.assetKey,r.kind)))))fail("W04_DRAFT_DB_RESULT");
    return answer;
  });
  if(rows.some(r=>r.assetKey===null&&(r.kind!=="gift"||typeof resolveGiftLink!=="function")))fail("W04_IDENTIFIER_HOLD");
  const missing=rows.filter(r=>r.assetKey===null);let next=0,failed=false;
  async function work(){
    while(!failed&&next<missing.length){
      const row=missing[next++];
      try{
        const key=await resolveGiftLink(row.identifier);
        if(typeof key!=="string"||!KEY.test(key)||!validKind(key,"gift"))fail("W04_IDENTIFIER_HOLD");
        row.assetKey=key;
      }catch{failed=true;}
    }
  }
  await Promise.all(Array.from({length:Math.min(4,missing.length)},work));
  if(failed||rows.some(r=>r.assetKey===null)||new Set(rows.map(r=>r.assetKey)).size!==rows.length)fail("W04_IDENTIFIER_HOLD");
  return rows;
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
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function confirmPublication(rows,items,read,publishDraft=false) {
  if(!Array.isArray(rows)||rows.length!==items.length)fail("W04_DRAFT_DB_RESULT");
  const expected=new Set(items.map(x=>x.assetKey));
  for(const row of rows){
    if(!exact(row,read?["assetKey","version","state","productId","product"]:["assetKey","version","state","productId"])||
       !expected.has(row.assetKey))fail("W04_DRAFT_DB_RESULT");
    if(read&&row.state==="missing"){
      if(row.version!==null||row.productId!==null||row.product!==null)fail("W04_DRAFT_DB_RESULT");
    }else {
      if(!Number.isSafeInteger(row.version)||row.version<1||!UUID.test(row.productId)||
         (!read&&(row.version!==(publishDraft?items.find(x=>x.assetKey===row.assetKey).expectedVersion+2:3)||row.state!=="listed"))||
         (read&&!["listed","unavailable"].includes(row.state)))fail("W04_DRAFT_DB_RESULT");
      if(read){
        const p=row.product;
        if(!exact(p,["id","type","name","description","productMetadata","priceMode","priceUnits","currency","deliveryMode","checkoutEnabled"])||
           p.id!==row.productId||!["username","phone_number","gift","channel","group"].includes(p.type)||
           typeof p.name!=="string"||typeof p.description!=="string"||(!validKind(row.assetKey,p.type))||
           !(p.type==="gift" ? (exact(p.productMetadata,["telegram_url"])&&typeof p.productMetadata.telegram_url==="string"&&/^https:\/\/t\.me\/nft\/[a-z][a-z0-9]{0,100}-[0-9]{1,12}$/.test(p.productMetadata.telegram_url)||row.state==="unavailable"&&exact(p.productMetadata,[])) : exact(p.productMetadata,[]))||
           !["fixed_gram","anchored_usdt"].includes(p.priceMode)||typeof p.priceUnits!=="string"||!/^[1-9][0-9]{0,18}$/.test(p.priceUnits)||
           p.currency!=="GRAM"||p.deliveryMode!=="manual"||p.checkoutEnabled!==false)fail("W04_DRAFT_DB_RESULT");
      }
    }
    expected.delete(row.assetKey);
  }
  if(expected.size)fail("W04_DRAFT_DB_RESULT");return rows;
}
function confirmDraftRows(rows,items,read) {
  if(!Array.isArray(rows)||rows.length!==items.length)fail("W04_DRAFT_DB_RESULT");
  const expected=new Map(items.map(x=>[x.assetKey,x]));
  for(const row of rows){
    if(!exact(row,read?["assetKey","version","state","productId","metadata"]:["assetKey","version","state"])||
       !expected.has(row.assetKey))fail("W04_DRAFT_DB_RESULT");
    const item=expected.get(row.assetKey);
    if(!read){
      if(row.state!=="draft"||row.version!==item.expectedVersion+1)fail("W04_DRAFT_DB_RESULT");
    }else if(row.state==="missing"){
      if(row.version!==null||row.productId!==null||row.metadata!==null)fail("W04_DRAFT_DB_RESULT");
    }else{
      if(!Number.isSafeInteger(row.version)||row.version<1)fail("W04_DRAFT_DB_RESULT");
      if(row.state==="published"){
        if(typeof row.productId!=="string"||!UUID.test(row.productId)||row.metadata!==null)fail("W04_DRAFT_DB_RESULT");
      }else if(row.state==="held"){
        if(row.productId!==null||row.metadata!==null)fail("W04_DRAFT_DB_RESULT");
      }else if(row.state==="draft"){
        const m=row.metadata;
        if(row.productId!==null||!exact(m,["kind","name","description","priceMode","priceUnits","productMetadata"])||
           !validKind(row.assetKey,m.kind)||m.kind==="bot"||typeof m.name!=="string"||m.name.length<1||m.name.length>255||
           typeof m.description!=="string"||m.description.length>4000||
           !["fixed_gram","anchored_usdt"].includes(m.priceMode)||typeof m.priceUnits!=="string"||!/^[1-9][0-9]{0,18}$/.test(m.priceUnits)||
           BigInt(m.priceUnits)>1000000000n*10n**BigInt(m.priceMode==="fixed_gram"?9:6)||
           !(m.kind==="gift"?exact(m.productMetadata,["telegram_url"])&&typeof m.productMetadata.telegram_url==="string"&&
             /^https:\/\/t\.me\/nft\/[a-z][a-z0-9]{0,100}-[0-9]{1,12}$/.test(m.productMetadata.telegram_url):exact(m.productMetadata,[])))
          fail("W04_DRAFT_DB_RESULT");
      }else fail("W04_DRAFT_DB_RESULT");
    }
    expected.delete(row.assetKey);
  }
  if(expected.size)fail("W04_DRAFT_DB_RESULT");
  return rows;
}
function validPriceUnits(mode,units){
  return ["fixed_gram","anchored_usdt"].includes(mode)&&typeof units==="string"&&/^[1-9][0-9]{0,18}$/.test(units)&&
    BigInt(units)<=1000000000n*10n**BigInt(mode==="fixed_gram"?9:6);
}
function confirmAdminPage(page,{afterKey,pageSize}){
  if(!exact(page,["items","nextCursor"])||!Array.isArray(page.items)||page.items.length>pageSize||
     (page.nextCursor!==null&&(typeof page.nextCursor!=="string"||!KEY.test(page.nextCursor)||
      page.items.length!==pageSize||page.nextCursor!==page.items.at(-1)?.assetKey||page.nextCursor===afterKey)))fail("W04_DRAFT_DB_RESULT");
  const seen=new Set();
  for(const r of page.items){
    if(!exact(r,["assetKey","kind","productId","version","state","name","description","priceMode","priceUnits","productMetadata","checkoutEnabled"])||
       typeof r.assetKey!=="string"||!KEY.test(r.assetKey)||!validKind(r.assetKey,r.kind)||seen.has(r.assetKey)||r.assetKey===afterKey||
       !Number.isSafeInteger(r.version)||r.version<1||!["draft","held","listed","unavailable","delisted"].includes(r.state)||r.checkoutEnabled!==false)fail("W04_DRAFT_DB_RESULT");
    seen.add(r.assetKey);
    const published=["listed","unavailable","delisted"].includes(r.state);
    if(published?typeof r.productId!=="string"||!UUID.test(r.productId):r.productId!==null)fail("W04_DRAFT_DB_RESULT");
    const incomplete=!published&&r.name===null&&r.description===null&&r.priceMode===null&&r.priceUnits===null;
    if(!incomplete&&(typeof r.name!=="string"||r.name.length<1||r.name.length>255||
       typeof r.description!=="string"||r.description.length>4000||!validPriceUnits(r.priceMode,r.priceUnits)))fail("W04_DRAFT_DB_RESULT");
    if(!(exact(r.productMetadata,[])||r.kind==="gift"&&exact(r.productMetadata,["telegram_url"])&&
      typeof r.productMetadata.telegram_url==="string"&&/^https:\/\/t\.me\/nft\/[a-z][a-z0-9]{0,100}-[0-9]{1,12}$/.test(r.productMetadata.telegram_url)))fail("W04_DRAFT_DB_RESULT");
  }
  return page;
}
async function readCurrentAdminDrafts(tx,items){
  const rows=confirmDraftRows(await tx.readAdminDrafts(items.map(x=>x.assetKey)),items,true);
  const published=rows.filter(x=>x.state==="published");
  if(!published.length)return rows;
  // Resolve the current catalogue version, not the immutable draft/hold version.
  const current=confirmPublication(await tx.readPublicationBatch(published.map(x=>x.assetKey)),published,true);
  const byKey=new Map(current.map(x=>[x.assetKey,x]));
  return rows.map(r=>{
    if(r.state!=="published")return r;
    const p=byKey.get(r.assetKey);
    if(!p||p.state==="missing"||p.productId!==r.productId||p.version<r.version)fail("W04_DRAFT_DB_RESULT");
    return {...r,version:p.version};
  });
}
async function readPublishedChange(tx,item,{preflight=false}={}){
  const [p]=confirmPublication(await tx.readPublicationBatch([item.assetKey]),[item],true);
  if(p.state==="missing"||p.version!==item.expectedVersion||
    (item.operation==="reprice"&&((!preflight&&p.state!=="listed")||(p.product.priceMode===item.priceMode&&p.product.priceUnits===item.priceUnits)))||
    (item.operation==="relist"&&p.state!=="unavailable"))fail("W04_UPLOAD_ALREADY_OCCUPIED");
  return p;
}
async function changePublished(tx,item,prior=null){
  // Read to establish expected product ID/price again. Final DB locks and
  // CAS remain decisive, including the explicit state (unavailable may be
  // delisted or an expired proof).
  const p=await readPublishedChange(tx,item);
  if(prior&&(prior.productId!==p.productId||prior.product.priceMode!==p.product.priceMode||prior.product.priceUnits!==p.product.priceUnits))
    fail("W04_UPLOAD_ALREADY_OCCUPIED");
  const ack=await tx.changePublishedListing(item);
  const mode=item.operation==="reprice"?item.priceMode:p.product.priceMode,units=item.operation==="reprice"?item.priceUnits:p.product.priceUnits;
  if(!exact(ack,["assetKey","productId","version","state","priceMode","priceUnits"])||
     ack.assetKey!==item.assetKey||ack.productId!==p.productId||ack.version!==item.expectedVersion+1||
     !(item.operation==="renew"?(ack.state==="listed"||p.state==="unavailable"&&ack.state==="delisted"):
       ack.state===(item.operation==="delist"?"delisted":"listed"))||ack.priceMode!==mode||ack.priceUnits!==units||
     !validPriceUnits(ack.priceMode,ack.priceUnits))fail("W04_DRAFT_DB_RESULT");
  return ack;
}
function reply(status,body) {return Response.json(body,{status,headers:{"cache-control":"no-store","x-content-type-options":"nosniff"}});}
function publicError(e) {
  if(e?.message==="W04_IDENTIFIER_HOLD")return reply(409,{ok:false,error:"IDENTIFIER_RESOLUTION_HOLD"});
  if(e?.message==="W04_UPLOAD_PROOF_HOLD")return reply(409,{ok:false,error:"OWNERSHIP_OR_SALE_RIGHT_HOLD"});
  if(e?.message==="W04_UPLOAD_ALREADY_OCCUPIED")return reply(409,{ok:false,error:"UPLOAD_OR_INVENTORY_CONFLICT"});
  if(e?.message==="W04_BOT_HOLD")return reply(409,{ok:false,error:"BOT_OWNERSHIP_HOLD"});
  if(e?.message==="W04_INPUT")return reply(400,{ok:false,error:"INVALID_REQUEST"});
  if(e?.message==="W04_DRAFT_COMMIT_UNKNOWN")return reply(503,{ok:false,error:"COMMIT_UNKNOWN_HOLD"});
  if(e?.message==="W04_DRAFT_FORBIDDEN"||e?.code==="42501")return reply(403,{ok:false,error:"FORBIDDEN"});
  if(["23505","23514","40001","40P01","55P03","P0001","P0002","22003"].includes(e?.code))
    return reply(409,{ok:false,error:"UPLOAD_OR_INVENTORY_CONFLICT"});
  return reply(503,{ok:false,error:"OPERATION_UNAVAILABLE_HOLD"});
}
// Action restriction only; never an authentication or authorization decision.
export function phaseOneDeniesAction(projectUrl,phaseOneOnly,action){
  return requiresOfficialPhaseOne(projectUrl,phaseOneOnly)&&action!=="check_access"&&action!=="list_admin_products";
}
export function createOfficialProductHandler({pool,auth,projectUrl,prepareUpload,preparePublished,resolveGiftLink,phaseOneOnly=false}) {
  return async request=>{
    if(request.method!=="POST")return reply(405,{ok:false,error:"METHOD_NOT_ALLOWED"});
    try {
      const {action,items}=normalize(await boundedJson(request));
      // Formal phase one remains code-pinned. The server-owned option can
      // only add the same restriction; it cannot relax the formal guard.
      if(phaseOneDeniesAction(projectUrl,phaseOneOnly,action))fail("W04_DRAFT_FORBIDDEN");
      const repository=createOfficialDraftPostgresRepository({pool,auth,request,projectUrl,phaseOneOnly});
      if(action==="check_access"){
        const result=await repository.withDraftWriteTransaction(async tx=>{
          if(await tx.authorizeOfficialDraftSave()!==true)fail("W04_DRAFT_FORBIDDEN");
          return [];
        });
        return reply(200,{ok:true,items:result});
      }
      if(action==="resolve_identifiers"){
        const resolved=await resolveIdentifiers(repository,items,resolveGiftLink);
        await repository.withDraftWriteTransaction(async tx=>{
          if(await tx.authorizeOfficialDraftSave()!==true)fail("W04_DRAFT_FORBIDDEN");
          return true;
        });
        return reply(200,{ok:true,items:resolved});
      }
      if((action==="save_drafts"||action==="publish_listing")&&prepareUpload!==undefined){
        // Do not trigger a provider check for stale/occupied or unauthorized
        // drafts. The final SQL repeats CAS, grant, proof and stock checks.
        await repository.withDraftWriteTransaction(async tx=>{
          if(await tx.authorizeOfficialDraftSave()!==true)fail("W04_DRAFT_FORBIDDEN");
          const rows=confirmDraftRows(await tx.readAdminDrafts(items.map(x=>x.assetKey)),items,true);
          if(rows.some(r=>{
            const expected=items.find(x=>x.assetKey===r.assetKey).expectedVersion;
            return expected===0?r.state!=="missing":r.state!=="draft"||r.version!==expected;
          }))fail("W04_UPLOAD_ALREADY_OCCUPIED");
        });
        if(await prepareUpload(Object.freeze(items.map(x=>x.assetKey)))!==true)fail("W04_UPLOAD_PROOF_HOLD");
      }
      if(action==="upload_products"&&prepareUpload!==undefined){
        // Authorize FIRST, verify absent listings, then release that lease
        // before any potentially slow network proof. Final authorization and
        // all business persistence are repeated under the single upload tx.
        await repository.withDraftWriteTransaction(async tx=>{
          if(await tx.authorizeOfficialDraftSave()!==true)fail("W04_DRAFT_FORBIDDEN");
          const current=confirmPublication(await tx.readPublicationBatch(items.map(x=>x.assetKey)),items,true);
          if(current.some(r=>r.state!=="missing"))fail("W04_UPLOAD_ALREADY_OCCUPIED");
          return true;
        });
        // Only immutable canonical keys from the normalized request; no
        // actor, owner, grant, proof, URL or price is forwarded.
        if(await prepareUpload(Object.freeze(items.map(x=>x.assetKey)))!==true)fail("W04_UPLOAD_PROOF_HOLD");
      }
      let prior=null;
      if(action==="change_published_listing"&&items[0].operation!=="delist"){
        const item=items[0];
        // Renew/relist always require the dedicated server provider callback.
        // Legacy injected reprice-only callers remain DB-guarded; the actual
        // mounted service always refreshes the current grant.
        if(item.operation!=="reprice"||preparePublished!==undefined){
          prior=await repository.withDraftWriteTransaction(async tx=>{
            if(await tx.authorizeOfficialDraftSave()!==true)fail("W04_DRAFT_FORBIDDEN");
            return readPublishedChange(tx,item,{preflight:true});
          });
          // No price, evidence, owner, expiry or grant passes to provider.
          // Release the root transaction before the independently scoped attempt.
          const proofItem=Object.freeze({assetKey:item.assetKey,expectedVersion:item.expectedVersion,operation:item.operation});
          try{if(typeof preparePublished!=="function"||await preparePublished(proofItem)!==true)fail("W04_UPLOAD_PROOF_HOLD");}
          catch{fail("W04_UPLOAD_PROOF_HOLD");}
        }
      }
      const rows=await repository.withDraftWriteTransaction(async tx=>{
        if(await tx.authorizeOfficialDraftSave()!==true)fail("W04_DRAFT_FORBIDDEN");
        if(action==="read_drafts")return readCurrentAdminDrafts(tx,items);
        if(action==="list_admin_products")return [confirmAdminPage(await tx.listAdminProducts(items[0].afterKey,items[0].pageSize),items[0])];
        if(action==="change_published_listing")return [await changePublished(tx,items[0],prior)];
        if(action==="save_drafts")return confirmDraftRows(await tx.saveAdminDrafts(items),items,false);
        if(action==="publish_listing")return confirmPublication(await tx.publishAdminDrafts(items),items,false,true);
        if(action==="read_listings")return confirmPublication(await tx.readPublicationBatch(items.map(x=>x.assetKey)),items,true);
        return confirmPublication(await tx.uploadAndPublishBatch(items),items,false);
      });
      // The repository releases this ACK only after confirmed COMMIT.
      return reply(200,{ok:true,items:rows});
    } catch(e) {return publicError(e);}
  };
}

// Dormant management backend adapter, matching the existing admin success
// envelope. Mount only on a separately approved route and configured origin.
// No legacy service_role handler, public catalog or automatic mutation retry.
export function createOfficialProductAdminHandler({pool,auth,projectUrl,prepareUpload,preparePublished,resolveGiftLink,allowedOrigins=[],phaseOneOnly=false}) {
  const origins=new Set(allowedOrigins);
  if([...origins].some(o=>typeof o!=="string"||new URL(o).origin!==o||!o.startsWith("https://")))fail("W04_INPUT");
  const handler=createOfficialProductHandler({pool,auth,projectUrl,prepareUpload,preparePublished,resolveGiftLink,phaseOneOnly});
  return async request=>{
    const origin=request.headers.get("origin");
    if((projectUrl===W04_FORMAL_URL&&origin!==W04_FORMAL_ORIGIN)||(origin!==null&&!origins.has(origin)))return reply(403,{success:false,error:"FORBIDDEN"});
    const headers={"cache-control":"no-store","x-content-type-options":"nosniff","vary":"Origin",
      ...(origin?{"access-control-allow-origin":origin}:{})};
    if(request.method==="OPTIONS")return new Response(null,{status:204,headers:{...headers,
      "access-control-allow-methods":"POST, OPTIONS","access-control-allow-headers":"authorization, content-type, apikey, x-client-info"}});
    const response=await handler(request),{ok,...result}=await response.json();
    return Response.json({success:ok,...result},{status:response.status,headers});
  };
}
