import {offchainCatalogChangeKey} from "./offchain-asset-selection.ts"

// The event only invalidates the current read. Never trust its payload as data.
export function observeOffchainCatalog(refresh:()=>void){
 const resume=()=>{if(document.visibilityState==="visible")refresh()}
 const changed=(event:StorageEvent)=>{if(event.key===offchainCatalogChangeKey)resume()}
 document.addEventListener("visibilitychange",resume)
 window.addEventListener("online",resume)
 window.addEventListener("storage",changed)
 return ()=>{
  document.removeEventListener("visibilitychange",resume)
  window.removeEventListener("online",resume)
  window.removeEventListener("storage",changed)
 }
}
