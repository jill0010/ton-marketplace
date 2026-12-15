// A failed Vite lazy import may refer to an asset removed by a newer deploy.
export function isRouteChunkFailure(value:unknown):boolean{
 const message=value instanceof Error?value.message:typeof value==="string"?value:"";
 return /failed to fetch dynamically imported module|importing a module script failed|error loading dynamically imported module|loading chunk [\w-]+ failed|unable to preload css/i.test(message);
}
type ReloadStorage=Pick<Storage,"getItem"|"setItem"|"removeItem">;
const marker="freegment:assets-chunk-recovery";
export function claimAssetsChunkReload(error:unknown,pathname:string,storage:ReloadStorage):boolean{
 if(pathname!=="/assets"||!isRouteChunkFailure(error))return false;
 try{if(storage.getItem(marker)!==null)return false;storage.setItem(marker,"1");return true;}catch{return false;}
}
export async function loadAssetsRoute<T>(load:()=>Promise<T>):Promise<T>{
 try{
  const result=await load();
  try{window.sessionStorage.removeItem(marker)}catch{/* optional storage */}
  return result;
 }catch(error){
  // Only before the Assets route mounts; never reload an already mounted
  // wallet transaction or erase pending listing records.
  try{if(navigator.onLine!==false&&claimAssetsChunkReload(error,window.location.pathname,window.sessionStorage))window.location.reload()}catch{/* retain error boundary */}
  throw error;
 }
}
