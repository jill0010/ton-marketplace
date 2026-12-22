// Configured target and browser origin must agree. This is a routing guard,
// not identity authority; the native AAL2 token + backend P3 predicate decide.
/** @param {{enabled?:string,projectRef?:string,url?:string,origin?:string,expectedOrigin?:string,key?:string}} c */
export function w04StagingTarget(c){
 try{
  if(c.enabled!=="true"||!/^[a-z0-9]{20}$/.test(c.projectRef??"")||c.url!==`https://${c.projectRef}.supabase.co`||
    c.projectRef==="qmvvlkierfiogituccbo"||
    typeof c.origin!=="string"||c.origin!==c.expectedOrigin||new URL(c.origin).origin!==c.origin||!c.origin.startsWith("https://")||
    ["freegment.com","ton-marketplace-cvj.pages.dev","w04-staging-proof-capture.pages.dev"].some(h=>{const host=new URL(c.origin).hostname;return host===h||host.endsWith("."+h)})||
    typeof c.key!=="string"||!c.key)return null;
  if(!/^sb_publishable_[A-Za-z0-9_-]+$/.test(c.key)){
   const parts=c.key.split(".");
   if(parts.length!==3||JSON.parse(atob(parts[1].replace(/-/g,"+").replace(/_/g,"/"))).role!=="anon")return null;
  }
  return {url:c.url,key:c.key};
 }catch{return null}
}
