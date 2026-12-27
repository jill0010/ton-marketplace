import {W04_FORMAL_REF,W04_FORMAL_URL,W04_FORMAL_ORIGIN,w04PublicAuthKey} from "./w04-unified-target.mjs";
// Runtime composition, dependency-injected for isolated tests. No env reads,
// network connections, service-role credentials or activation at import time.
const HOLD=()=>Response.json({success:false,error:"W04_NOT_ACTIVATED"},{status:503,headers:{"cache-control":"no-store","x-content-type-options":"nosniff"}});
const fail=()=>{throw Error("W04_RUNTIME_CONFIG_HOLD")};
const exactRole={upload:"w04_official_draft_backend",proof:"w04_official_proof_backend"};
export function officialNativeConfig(read,role){
  const ref=read("W04_TARGET_PROJECT_REF");
  if(!/^[a-z0-9]{20}$/.test(ref??"")||read("SUPABASE_URL")!==`https://${ref}.supabase.co`||!exactRole[role])fail();
  const host=read("W04_DB_HOST"),ca=read("W04_DB_CA_PEM");
  const direct=host===`db.${ref}.supabase.co`,session=/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.pooler\.supabase\.com$/.test(host??"");
  // Exactly the dedicated, target-bound session/direct port; never a URL
  // whose query parameters could override TLS or the database principal.
  if(!(direct||session)||read("W04_DB_PORT")!=="5432"||typeof ca!=="string"||!ca.includes("-----BEGIN CERTIFICATE-----")||ca.length>65536)fail();
  const password=read(role==="upload"?"W04_UPLOAD_DB_PASSWORD":"W04_PROOF_DB_PASSWORD");
  if(typeof password!=="string"||password.length<1||password.length>1024)fail();
  return {host,port:5432,database:"postgres",user:exactRole[role]+(session?"."+ref:""),password,ssl:{ca,rejectUnauthorized:true},max:3,connectionTimeoutMillis:4000,idleTimeoutMillis:10000,application_name:"w04-official-"+role};
}
export function prepareOfficialUploads(refreshForUpload,{parallel=4,budgetMs=90000,now=Date.now}={}){
  return async keys=>{
    if(!Array.isArray(keys)||keys.length<1||keys.length>50||new Set(keys).size!==keys.length)return false;
    let i=0,failed=false;
    const deadline=now()+budgetMs;
    async function work(){
      while(!failed&&i<keys.length){
        if(now()>=deadline){failed=true;return;}
        const key=keys[i++];
        try{const result=await refreshForUpload(key);if(result?.assetKey!==key||result?.verified!==true||now()>=deadline)failed=true;}
        catch{failed=true;}
      }
    }
    await Promise.all(Array.from({length:Math.min(keys.length,parallel)},work));
    return !failed&&i===keys.length;
  };
}
// One scoped provider attempt; no retry on unknown proof COMMIT or outage.
export function prepareOfficialPublished(refresh,{budgetMs=45000,now=Date.now}={}){
  return async item=>{
    const deadline=now()+budgetMs;
    try{
      const result=await refresh(item);
      return result?.assetKey===item.assetKey&&result?.expectedVersion===item.expectedVersion&&
        result?.operation===item.operation&&result?.verified===true&&now()<deadline;
    }catch{return false;}
  };
}
export function buildOfficialUploadService({read,Pool,composeAdmin,composeVerifier}){
  // Disabled by default, and no credential reads or pool creation while off.
  if(read("W04_OFFICIAL_UPLOAD_ENABLED")!=="true")return HOLD;
  try {
    const ref=read("W04_TARGET_PROJECT_REF"),unified=read("W04_UNIFIED_ADMIN_ENABLED")==="true";
    if(ref===W04_FORMAL_REF||unified){
      if(!unified||ref!==W04_FORMAL_REF||read("SUPABASE_URL")!==W04_FORMAL_URL)fail();
      const origins=JSON.parse(read("W04_ADMIN_ALLOWED_ORIGINS")??"null");
      if(!Array.isArray(origins)||origins.length!==1||origins[0]!==W04_FORMAL_ORIGIN)fail();
    }
    const uploadConfig=officialNativeConfig(read,"upload"),proofConfig=officialNativeConfig(read,"proof");
    if(uploadConfig.password===proofConfig.password)fail();
    const projectUrl=read("SUPABASE_URL"),publishableKey=read("W04_AUTH_PUBLISHABLE_KEY");
    const allowedOrigins=JSON.parse(read("W04_ADMIN_ALLOWED_ORIGINS")??"null");
    if(!w04PublicAuthKey(publishableKey)||!Array.isArray(allowedOrigins)||!allowedOrigins.length||allowedOrigins.length>10||
       allowedOrigins.some(o=>typeof o!=="string"||new URL(o).origin!==o||!o.startsWith("https://")))fail();
    const tonApiKey=read("W04_TON_API_KEY")??"",observerBotToken=read("W04_OBSERVER_BOT_TOKEN"),observerBotId=read("W04_OBSERVER_BOT_ID");
    // Separate native credentials; no reviewer credential is loaded by this service.
    const pool=new Pool(uploadConfig),proofPool=new Pool(proofConfig);
    // Idle clients may error asynchronously; discard through pg's pool and
    // never emit SQL, credentials or raw provider errors to the caller.
    pool.on("error",()=>{});proofPool.on("error",()=>{});
    const verifier=composeVerifier({pool:proofPool,tonApiKey,observerBotToken,observerBotId});
    return composeAdmin({projectUrl,publishableKey,pool,allowedOrigins,enabled:true,prepareUpload:prepareOfficialUploads(verifier.refreshForUpload),preparePublished:prepareOfficialPublished(verifier.refreshForPublished)});
  }catch{return HOLD;}
}


// Phase one: exact formal target, explicit read-only enable, and a single
// dedicated draft pool. The existing full upload composition remains dormant
// for isolated regression; it is not mounted by the production entry.
export function buildOfficialReadOnlyService({read,Pool,composeAdmin}){
  if(read("W04_OFFICIAL_READONLY_ENABLED")!=="true")return HOLD;
  try{
    if(read("W04_OFFICIAL_UPLOAD_ENABLED")==="true"||read("W04_UNIFIED_ADMIN_ENABLED")!=="true"||
       read("W04_TARGET_PROJECT_REF")!==W04_FORMAL_REF||read("SUPABASE_URL")!==W04_FORMAL_URL)fail();
    const allowedOrigins=JSON.parse(read("W04_ADMIN_ALLOWED_ORIGINS")??"null");
    if(!Array.isArray(allowedOrigins)||allowedOrigins.length!==1||allowedOrigins[0]!==W04_FORMAL_ORIGIN)fail();
    const publishableKey=read("W04_AUTH_PUBLISHABLE_KEY");
    if(!w04PublicAuthKey(publishableKey))fail();
    const pool=new Pool(officialNativeConfig(read,"upload"));
    pool.on("error",()=>{});
    return composeAdmin({projectUrl:W04_FORMAL_URL,publishableKey,pool,allowedOrigins,enabled:true,phaseOneOnly:true});
  }catch{return HOLD;}
}
