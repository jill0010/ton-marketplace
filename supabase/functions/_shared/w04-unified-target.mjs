// Route B is inert until separately approved. This is a configuration check,
// never a substitute for verified Auth and the private SQL authorization.
export const W04_FORMAL_REF="qmvvlkierfiogituccbo";
export const W04_FORMAL_URL="https://"+W04_FORMAL_REF+".supabase.co";
export const W04_FORMAL_ORIGIN="https://freegment.com";
export function w04PublicAuthKey(key){
 if(typeof key!=="string")return false;
 if(/^sb_publishable_[A-Za-z0-9_-]+$/.test(key))return true;
 try{
  const p=key.split(".");
  return p.length===3&&JSON.parse(atob(p[1].replace(/-/g,"+").replace(/_/g,"/"))).role==="anon";
 }catch{return false;}
}
export function w04UnifiedTarget({enabled,projectRef,url,origin,expectedOrigin,key}){
 if(enabled!=="true"||projectRef!==W04_FORMAL_REF||url!==W04_FORMAL_URL||
    origin!==W04_FORMAL_ORIGIN||expectedOrigin!==W04_FORMAL_ORIGIN||!w04PublicAuthKey(key))return null;
 return Object.freeze({url:W04_FORMAL_URL,key});
}
