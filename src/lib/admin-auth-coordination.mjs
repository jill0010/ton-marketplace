// Cooperative same-origin coordination only; not a server authorization or SDK CAS.
const LOCK="freegment-admin-auth-mutation-v1",CHANNEL="freegment-admin-auth-invalidation-v1",SIGNAL="invalidate";
export function createAdminAuthCoordinator(locks,channel){
 if(!locks||typeof locks.request!=="function"||!channel||typeof channel.postMessage!=="function")throw Error("Admin browser coordination unavailable");
 const listeners=new Set();
 let closed=false;
 const receive=event=>{if(!closed&&event.data===SIGNAL)for(const fn of listeners){try{fn()}catch{/* notification never grants authority */}}};
 channel.addEventListener("message",receive);
 return {
  subscribe(fn){if(closed)throw Error("Coordinator closed");listeners.add(fn);return ()=>{listeners.delete(fn)}},
  async exclusive(live,run){
   if(closed||!live())throw Error("Admin operation invalidated");
   return locks.request(LOCK,{mode:"exclusive",ifAvailable:true},async lock=>{
    if(!lock||closed||!live())throw Error("Another admin operation is active or cancelled");
    channel.postMessage(SIGNAL);
    try{return await run()}finally{channel.postMessage(SIGNAL)}
   });
  },
  close(){closed=true;listeners.clear();channel.removeEventListener("message",receive);channel.close()}
 };
}
let browser;
function coordinator(){
 if(!browser){
  if(!globalThis.isSecureContext||!globalThis.navigator?.locks||typeof globalThis.BroadcastChannel!=="function")throw Error("Admin browser coordination unavailable");
  browser=createAdminAuthCoordinator(globalThis.navigator.locks,new BroadcastChannel(CHANNEL));
 }
 return browser;
}
export function subscribeAdminInvalidation(fn){return coordinator().subscribe(fn)}
export function exclusiveAdminAuth(live,run){return coordinator().exclusive(live,run)}
