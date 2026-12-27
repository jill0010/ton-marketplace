// Candidate composition only. No Deno.serve, provisioned login, live feature
// flag or implicit environment lookup. Existing admin handler is not modified.
import {createOfficialProductAdminHandler} from "./w04-official-product-handler.mjs";
import {createOfficialProofRepository,createOfficialOwnershipReader,refreshOfficialOwnership,refreshPublishedOwnership} from "./w04-official-ownership.mjs";
export const OFFICIAL_ADMIN_FUNCTION="w04-official-product-admin";
const KEY=/^(?:ton:nft:0:[0-9a-f]{64}|telegram:(?:chat:-|user:)[1-9][0-9]{0,18})$/;
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const REF=/^[A-Za-z0-9_-]{1,128}$/;
const fail=code=>{throw new Error(code??"W04_REVIEW_HOLD");};
const exact=(v,keys)=>v&&typeof v==="object"&&!Array.isArray(v)&&Object.keys(v).length===keys.length&&keys.every(k=>Object.hasOwn(v,k));
function textMatch(re,v){return typeof v==="string"&&re.test(v);}
function checkKey(key){if(!textMatch(KEY,key))fail();return key;}
function checkUUID(id){if(!textMatch(UUID,id))fail();return id;}
function checkRef(ref){if(!textMatch(REF,ref))fail();return ref;}
function checkTime(s){if(typeof s!=="string"||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?Z$/.test(s)||!Number.isFinite(Date.parse(s)))fail();return s;}
function checkResult(row,keys,match){if(!exact(row,keys)||!match(row))fail();return row;}
export function createOfficialReviewRepository({pool}){
  async function call(sql,params,validate){
    const db=await pool.connect();let begun=false,committing=false,discard=false;
    try{
      await db.query("BEGIN ISOLATION LEVEL READ COMMITTED");begun=true;
      const p=await db.query(`SELECT session_user='w04_official_review_backend'
        AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb OR rolreplication OR rolinherit)
        AND pg_catalog.pg_has_role(session_user,'w04_official_review_caller','MEMBER')
        AND NOT pg_catalog.pg_has_role(session_user,'w04_official_draft_caller','MEMBER')
        AND NOT pg_catalog.pg_has_role(session_user,'w04_official_proof_caller','MEMBER') AS value
        FROM pg_catalog.pg_roles WHERE rolname=session_user`);
      if(p.rows?.length!==1||p.rows[0].value!==true)fail();
      await db.query("SET LOCAL statement_timeout = '10s'");
      await db.query("SET LOCAL lock_timeout = '3s'");
      await db.query("SET LOCAL idle_in_transaction_session_timeout = '10s'");
      await db.query("SET LOCAL ROLE w04_official_review_caller");
      const r=await db.query(sql,params);
      if(r.rows?.length!==1)fail();
      const answer=validate(r.rows[0].value);
      committing=true;
      if((await db.query("COMMIT")).command!=="COMMIT")fail();
      return answer;
    }catch{
      if(committing||!begun)discard=true;
      else try{await db.query("ROLLBACK");}catch{discard=true;}
      fail(committing?"W04_REVIEW_COMMIT_UNKNOWN_HOLD":"W04_REVIEW_HOLD");
    }finally{db.release(discard);}
  }
  const trueAck=r=>{if(r!==true)fail();return true;};
  return Object.freeze({
    // Private reviewed artifact, not a browser payload or authority in itself.
    approveAdmission(decision){
      if(!exact(decision,["assetKey","kind","publicHandle","ownerSubject","collectionAddress","identifier","ownerReviewRef","saleReviewRef","expiresAt"]))fail();
      const k=checkKey(decision.assetKey);checkRef(decision.ownerReviewRef);checkRef(decision.saleReviewRef);checkTime(decision.expiresAt);
      if(decision.ownerReviewRef===decision.saleReviewRef||decision.kind==="bot")fail();
      return call("SELECT w04_official_private.approve_admission($1::jsonb) AS value",[JSON.stringify(decision)],
        r=>checkResult(r,["assetKey","grantId","state"],x=>x.assetKey===k&&textMatch(UUID,x.grantId)&&x.state==="approved"));
    },
    approvePublishedSaleRight(decision){
      if(!exact(decision,["assetKey","expectedVersion","ownerReviewRef","saleReviewRef","expiresAt"]))fail();
      const k=checkKey(decision.assetKey);checkRef(decision.ownerReviewRef);checkRef(decision.saleReviewRef);checkTime(decision.expiresAt);
      if(k.startsWith("telegram:user:")||decision.ownerReviewRef===decision.saleReviewRef||
         !Number.isSafeInteger(decision.expectedVersion)||decision.expectedVersion<1||decision.expectedVersion>=Number.MAX_SAFE_INTEGER)fail();
      return call("SELECT w04_official_private.approve_published_sale_right($1::jsonb) AS value",[JSON.stringify(decision)],
        r=>checkResult(r,["assetKey","grantId","state"],x=>x.assetKey===k&&textMatch(UUID,x.grantId)&&x.state==="approved"));
    },
    revokePublishedSaleRight(k,grantId,reasonRef){return call("SELECT w04_official_private.revoke_published_sale_right($1::text,$2::uuid,$3::text) AS value",[checkKey(k),checkUUID(grantId),checkRef(reasonRef)],trueAck);},
    readStatus(k){
      checkKey(k);return call("SELECT w04_official_private.read_review_status($1::text) AS value",[k],
       r=>checkResult(r,["assetKey","kind","scope","revoked"],x=>x.assetKey===k&&typeof x.revoked==="boolean"));
    },
    revokeAdmission(k,grantId,reasonRef){return call("SELECT w04_official_private.revoke_admission($1::text,$2::uuid,$3::text) AS value",[checkKey(k),checkUUID(grantId),checkRef(reasonRef)],trueAck);},
  });
}
// Separate deployment-owned composition. Browser cannot call proof/review;
// prepareUpload is an optional trusted server callback, not an HTTP action.
// Explicit enabled option is false by default; no repo environment flag set.
/** @param {{pool?:any,auth?:any,projectUrl?:string,allowedOrigins?:string[],prepareUpload?:(keys:readonly string[])=>Promise<boolean>,preparePublished?:(item:Readonly<{assetKey:string,expectedVersion:number,operation:string}>)=>Promise<boolean>,resolveGiftLink?:(slug:string)=>Promise<string>,enabled?:boolean,phaseOneOnly?:boolean}} [options] */
export function createOfficialAdminRuntime({pool,auth,projectUrl,allowedOrigins,prepareUpload,preparePublished,resolveGiftLink,enabled=false,phaseOneOnly=false}={}){
  const close=(status,error)=>Response.json({success:false,error},{status,headers:{"cache-control":"no-store","x-content-type-options":"nosniff"}});
  if(enabled!==true)return async()=>close(503,"W04_NOT_ACTIVATED");
  if(!pool||!auth||typeof projectUrl!=="string"||!Array.isArray(allowedOrigins)||!allowedOrigins.length)fail("W04_RUNTIME_CONFIG_HOLD");
  const handler=createOfficialProductAdminHandler({pool,auth,projectUrl,allowedOrigins,prepareUpload,preparePublished,resolveGiftLink,phaseOneOnly});
  return async request=>{
    const u=new URL(request.url);
    if(![("/"+OFFICIAL_ADMIN_FUNCTION),("/functions/v1/"+OFFICIAL_ADMIN_FUNCTION)].includes(u.pathname)||u.search)return close(404,"NOT_FOUND");
    return handler(request);
  };
}
// Private verifier composition; HTTP cannot select proof operations or submit evidence.
export function createOfficialVerifierRuntime({pool,decodeAddress,tonApiKey,observerBotToken,observerBotId,fetcher}){
  const repository=createOfficialProofRepository({pool});
  const observe=createOfficialOwnershipReader({decodeAddress,tonApiKey,observerBotToken,observerBotId,fetcher});
  return Object.freeze({
    refresh:assetKey=>refreshOfficialOwnership(assetKey,{repository,observe}),
    refreshForUpload:assetKey=>refreshOfficialOwnership(assetKey,{repository,observe,forUpload:true}),
    refreshForPublished:item=>refreshPublishedOwnership(item,{repository,observe}),
  });
}
