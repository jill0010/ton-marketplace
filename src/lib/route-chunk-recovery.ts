// Recover route module loading failures before a route mounts, not business errors.
export function isRouteChunkFailure(value:unknown):boolean{
 const message=value instanceof Error?value.message:typeof value==="string"?value:"";
 return /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|loading chunk [\w-]+ failed|unable to preload css/i.test(message);
}
type ReloadStorage={getItem(key:string):string|null;setItem(key:string,value:string):void;removeItem(key:string):void};
type RouteRuntime={href:()=>string;storage:()=>ReloadStorage;online:()=>boolean;reload:()=>void};
const marker="freegment:route-chunk-recovery:v2";
function recoverableLocation(href:string):boolean{
 try{
  const u=new URL(href);
  // Never reload an OAuth callback, login, reset, or recipient handoff.
  return /^https?:$/.test(u.protocol)&&!/^\/(?:telegram-login|admin\/(?:login|reset-password)|channels\/recipient)(?:\/|$)/.test(u.pathname)&&!u.hash&&![...u.searchParams.keys()].some(k=>/^(?:code|state|token|token_hash|access_token|refresh_token|error|error_description|recovery)$/i.test(k));
 }catch{return false;}
}
export function claimRouteChunkReload(error:unknown,href:string,storage:ReloadStorage):boolean{
 if(!isRouteChunkFailure(error)||!recoverableLocation(href))return false;
 try{if(storage.getItem(marker)!==null)return false;storage.setItem(marker,"1");return true;}catch{return false;}
}
export async function loadRouteWithRecovery<T>(load:()=>Promise<T>,runtime:RouteRuntime):Promise<T>{
 const href=runtime.href();
 try{
  const result=await load();
  // A successful import of the still-current route permits a future recovery.
  try{if(runtime.href()===href&&recoverableLocation(href))runtime.storage().removeItem(marker)}catch{}
  return result;
 }catch(error){
  // Never reload a different route after a late rejection. No local wallet or
  // pending listing storage is changed. If storage fails, require manual retry.
  try{if(runtime.href()===href&&runtime.online()&&claimRouteChunkReload(error,href,runtime.storage()))runtime.reload()}catch{}
  throw error;
 }
}
