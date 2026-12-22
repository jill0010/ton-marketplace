// Server-only, dormant verifier; the scope comes from the separate approved
// sale-right record, never from the administrator's HTTP request. No fallback
// to cached NFT ownership lookups, Bot Token or wallet address alone.
// Gift presentation is derived from the exact verified NFT, not user media.
import {telemintItemIndex} from "./admin-live-collectible.ts";
import {telegramRead,observeChannel,safeTelegramId} from "../v4-telegram-login/offchain-channel.ts";
const raw=/^0:[0-9a-f]{64}$/;
const fail=()=>{throw new Error("W04_OWNERSHIP_HOLD");};
const key=/^(ton:nft:0:[0-9a-f]{64}|telegram:(chat:-|user:)[1-9][0-9]{0,18})$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function number(entry) {
  if(!Array.isArray(entry)||entry.length!==2||entry[0]!=="num"||typeof entry[1]!=="string"||
     !/^(?:-?[0-9]+|-?0x[0-9a-f]+)$/i.test(entry[1])||entry[1].length>80)fail();
  return entry[1].startsWith("-0x")?-BigInt(entry[1].slice(1)):BigInt(entry[1]);
}
function address(entry,decodeAddress) {
  if(!Array.isArray(entry)||entry.length!==2||!["cell","slice"].includes(entry[0]))fail();
  const boc=typeof entry[1]==="string"?entry[1]:entry[1]?.bytes;
  if(typeof boc!=="string"||boc.length>2048||!boc.length)fail();
  const value=decodeAddress(boc);
  if(typeof value!=="string"||!raw.test(value)||/^0:0{64}$/.test(value))fail();
  return value;
}
export function createOfficialOwnershipReader({decodeAddress,tonApiKey="",observerBotToken,observerBotId,fetcher=fetch}) {
  const get=async (asset,method,stack)=>{
    const response=await fetcher("https://toncenter.com/api/v2/runGetMethod",{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(4000),
      headers:{"content-type":"application/json",...(tonApiKey?{"X-API-Key":tonApiKey}:{})},
      body:JSON.stringify({address:asset,method,stack}),
    });
    if(!response.ok)fail();
    const data=await response.json();
    if(data?.ok!==true||data.result?.exit_code!==0||!Array.isArray(data.result.stack))fail();
    return data.result.stack;
  };
  async function giftPresentation(item,collection,owner,index){
    const url=new URL("https://toncenter.com/api/v3/nft/items");
    url.searchParams.set("address",item);url.searchParams.set("limit","1");url.searchParams.set("offset","0");
    const r=await fetcher(url.href,{redirect:"error",signal:AbortSignal.timeout(4000),headers:tonApiKey?{"X-API-Key":tonApiKey}:{}});
    if(!r.ok)fail();
    const data=await r.json(),rows=data?.nft_items;
    if(!Array.isArray(rows)||rows.length!==1)fail();
    const n=rows[0],idx=n?.index;
    if(n?.address?.toLowerCase()!==item||n.collection_address?.toLowerCase()!==collection||n.owner_address?.toLowerCase()!==owner||
       n.init!==true||!(typeof idx==="string"&&/^(0|[1-9][0-9]*)$/.test(idx)||Number.isSafeInteger(idx)&&idx>=0)||String(idx)!==index)fail();
    const rawNames=[n.content?.name];
    const entries=Object.entries(data.metadata??{}).filter(([k])=>k.toLowerCase()===item);
    if(entries.length>1)fail();
    const tokens=entries[0]?.[1]?.token_info;
    if(tokens!==undefined){if(!Array.isArray(tokens)||tokens.length!==1)fail();rawNames.push(tokens[0]?.name);}
    const names=rawNames.filter(v=>v!==undefined&&v!==null);
    if(!names.length||names.some(v=>typeof v!=="string"||v!==names[0]))fail();
    const name=names[0],match=name.match(/^([A-Za-z][A-Za-z0-9 '’\-]{0,100}) #([0-9]{1,12})$/);
    if(!match||match[1].trim()!==match[1])fail();
    const giftSlug=match[1].replace(/[^A-Za-z0-9]/g,"").toLowerCase()+"-"+match[2];
    return {giftSlug,giftTitle:name};
  }
  return async scope=>{
    try {
      if(!scope||typeof scope.assetKey!=="string"||!key.test(scope.assetKey)||!uuid.test(scope.grantId)||!uuid.test(scope.verificationId)||!uuid.test(scope.attemptId))fail();
      if(["username","phone_number","gift"].includes(scope.kind)){
        const item=scope.assetKey.slice(8),collection=scope.collectionAddress,owner=scope.ownerSubject;
        if(!raw.test(item)||!raw.test(collection)||!raw.test(owner)||scope.publicHandle!==null||typeof decodeAddress!=="function")fail();
        const readItem=async ()=>{
          const data=await get(item,"get_nft_data",[]);
          if(data.length!==5||number(data[0])!==-1n||address(data[2],decodeAddress)!==collection||address(data[3],decodeAddress)!==owner)fail();
          const i=number(data[1]);if(i<0n||i>=2n**256n)fail();return i.toString();
        };
        const index=await readItem();
        if(scope.kind!=="gift"){
          if(typeof scope.identifier!=="string"||!(scope.kind==="username"?/^[a-z][a-z0-9_]{3,31}$/:/^888[0-9]{8}$/).test(scope.identifier)||
             await telemintItemIndex(scope.identifier)!==index)fail();
        }else if(scope.identifier!==null)fail();
        const cb=await get(collection,"get_nft_address_by_index",[["num",index]]);
        if(cb.length!==1||address(cb[0],decodeAddress)!==item)fail();
        const presentation=scope.kind==="gift"?await giftPresentation(item,collection,owner,index):{};
        if(await readItem()!==index)fail();
        // Timestamp the completed final ownership observation, not the
        // instant before the first provider read. The DB still compares it
        // strictly to the attempt start, expiry and current grant.
        return {scope,source:"ton_chain_direct",observedAt:new Date().toISOString(),...presentation};
      }
      if(!["channel","group"].includes(scope.kind)||scope.collectionAddress!==null||scope.identifier!==null||
         !/^@[a-z][a-z0-9_]{3,31}$/.test(scope.publicHandle)||!scope.assetKey.startsWith("telegram:chat:-")||
         typeof observerBotToken!=="string"||!/^\d+:[A-Za-z0-9_-]+$/.test(observerBotToken))fail();
      const botId=safeTelegramId(observerBotId),owner=safeTelegramId(scope.ownerSubject),chat=safeTelegramId(scope.assetKey.slice(14));
      if(!botId||botId<=0||!owner||owner<=0||!chat||chat>=0||owner===botId)fail();
      const bot=await telegramRead(observerBotToken,"getMe",{},fetcher);
      if(bot?.is_bot!==true||safeTelegramId(bot.id)!==botId)fail();
      const read=(method,body)=>telegramRead(observerBotToken,method,body,fetcher);
      if(await observeChannel(chat,scope.publicHandle.slice(1),owner,botId,read,scope.kind==="channel"?"channel":"supergroup")!=="verified")fail();
      return {scope,source:"telegram_creator",observedAt:new Date().toISOString()};
    }catch{fail();}
  };
}
// The verifier login is separate from the admin draft login and has only
// the reviewed private proof functions. No user JWT, service_role or root login.
export function createOfficialProofRepository({pool}) {
  async function call(sql,params) {
    const db=await pool.connect();let begun=false,committing=false,discard=false;
    try {
      await db.query("BEGIN ISOLATION LEVEL READ COMMITTED");begun=true;
      const p=await db.query(`SELECT session_user='w04_official_proof_backend'
        AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolinherit)
        AND pg_catalog.pg_has_role(session_user,'w04_official_proof_caller','MEMBER')
        AND NOT pg_catalog.pg_has_role(session_user,'w04_official_draft_caller','MEMBER')
        AND NOT EXISTS(SELECT 1 FROM pg_catalog.pg_roles r WHERE r.rolname='w04_official_review_caller'
          AND pg_catalog.pg_has_role(session_user,r.oid,'MEMBER')) AS value
        FROM pg_catalog.pg_roles WHERE rolname=session_user`);
      if(p.rows?.length!==1||p.rows[0].value!==true)fail();
      await db.query("SET LOCAL statement_timeout = '10s'");
      await db.query("SET LOCAL lock_timeout = '3s'");
      await db.query("SET LOCAL idle_in_transaction_session_timeout = '10s'");
      await db.query("SET LOCAL ROLE w04_official_proof_caller");
      const r=await db.query(sql,params);
      if(r.rows?.length!==1)fail();
      committing=true;
      if((await db.query("COMMIT")).command!=="COMMIT")fail();
      return r.rows[0].value;
    } catch {
      if(committing||!begun)discard=true;
      else try{await db.query("ROLLBACK");}catch{discard=true;}
      fail();
    } finally{db.release(discard);}
  }
  return Object.freeze({
    scope:assetKey=>call("SELECT w04_official_private.proof_scope($1::text) AS value",[assetKey]),
    uploadScope:assetKey=>call("SELECT w04_official_private.proof_scope_for_upload($1::text) AS value",[assetKey]),
    record:observation=>call("SELECT w04_official_private.record_ownership($1::jsonb) AS value",[JSON.stringify(observation)]),
    publishedOperationScope:(assetKey,expectedVersion,operation)=>call(
      "SELECT w04_official_private.published_operation_proof_scope($1::text,$2::bigint,$3::text) AS value",[assetKey,expectedVersion,operation]),
    recordPublished:observation=>call("SELECT w04_official_private.record_published_ownership($1::jsonb) AS value",[JSON.stringify(observation)]),
  });
}
export async function refreshOfficialOwnership(assetKey,{repository,observe,forUpload=false}){
  if(typeof assetKey!=="string"||!key.test(assetKey))fail();
  const scope=await (forUpload?repository.uploadScope(assetKey):repository.scope(assetKey));
  if(scope?.assetKey!==assetKey)fail();
  const verified=await observe(scope);
  if(verified?.scope!==scope||await repository.record(verified)!==true)fail();
  return {assetKey,verified:true}; // never expose provider/owner/review data
}


// Only a server-selected DB route may pick the observation writer. Provider
// failure/revocation/stale version is HOLD, never a fallback to original grant.
export async function refreshPublishedOwnership({assetKey,expectedVersion,operation},{repository,observe}){
  if(typeof assetKey!=="string"||!key.test(assetKey)||assetKey.startsWith("telegram:user:")||
     !Number.isSafeInteger(expectedVersion)||expectedVersion<1||expectedVersion>=Number.MAX_SAFE_INTEGER||
     !["reprice","renew","relist"].includes(operation))fail();
  const envelope=await repository.publishedOperationScope(assetKey,expectedVersion,operation);
  if(!envelope||Object.keys(envelope).length!==2||
     !["initial","published"].includes(envelope.route)||envelope.route==="initial"&&operation!=="reprice"||
     envelope.scope?.assetKey!==assetKey)fail();
  const scope=envelope.scope,verified=await observe(scope);
  if(verified?.scope!==scope)fail();
  const recorded=envelope.route==="initial"?await repository.record(verified):await repository.recordPublished(verified);
  if(recorded!==true)fail();
  return {assetKey,expectedVersion,operation,verified:true};
}
