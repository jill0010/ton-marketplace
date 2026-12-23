// Configured target and browser origin must agree. This is a routing guard,
// not identity authority; the native AAL2 token + backend P3 predicate decide.
const proofHost="w04-staging-proof-capture.pages.dev";
const proofOrigin="https://"+proofHost;

/** @typedef {{enabled?:string,projectRef?:string,url?:string,origin?:string,expectedOrigin?:string,key?:string}} TargetConfig */
/** @param {TargetConfig} c */
function stagingProject(c){
 try{
  if(c.enabled!=="true"||typeof c.projectRef!=="string"||!/^[a-z0-9]{20}$/.test(c.projectRef)||c.url!==`https://${c.projectRef}.supabase.co`||
    c.projectRef==="qmvvlkierfiogituccbo"||
    typeof c.key!=="string"||!c.key)return null;
  if(!/^sb_publishable_[A-Za-z0-9_-]+$/.test(c.key)){
   const parts=c.key.split(".");
   if(parts.length!==3||JSON.parse(atob(parts[1].replace(/-/g,"+").replace(/_/g,"/"))).role!=="anon")return null;
  }
  return {url:c.url,key:c.key};
 }catch{return null}
}

// Business callers must never accept the capture host, even if configured.
/** @param {TargetConfig} c */
export function w04StagingTarget(c){
 try{
  if(typeof c.origin!=="string"||c.origin!==c.expectedOrigin)return null;
  const {origin,protocol,hostname}=new URL(c.origin);
  if(origin!==c.origin||protocol!=="https:"||hostname.endsWith(".")||
    ["freegment.com","ton-marketplace-cvj.pages.dev",proofHost].some(h=>hostname===h||hostname.endsWith("."+h)))return null;
  return stagingProject(c);
 }catch{return null}
}

// Private proof verification only. Both the actual and signed origins are pinned.
/** @param {TargetConfig} c */
export function w04ProofTarget(c){
 if(c?.origin!==proofOrigin||c.expectedOrigin!==proofOrigin)return null;
 return stagingProject(c);
}
