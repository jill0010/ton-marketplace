// Review-only browser coordinator. Server state is authoritative; locks only coordinate honest tabs.
import {createRecoveryPage,type PageState} from "./recovery-page.ts";
type Base=Parameters<typeof createRecoveryPage>[0];
type Ports=Base&{
 exclusive:<T>(run:()=>Promise<T>)=>Promise<T>;
 serverState:()=>Promise<"ready"|"pending"|"closed"|"unavailable">;
};
export function createCrossTabPage(p:Ports){
 let sealed=false;
 let state:PageState="idle";
 const emit=(s:PageState)=>{state=sealed?"recovery_required":s;p.onState(state)};
 const page=createRecoveryPage({...p,currentScope:()=>sealed?null:p.currentScope(),onState:emit});
 async function start(){
  return p.exclusive(async()=>{
   if(sealed)throw Error("Page sealed; reopen after verified recovery");
   let status: string;
   try{status=await p.serverState()}catch{status="unavailable"}
   if(sealed)throw Error("Page sealed during status lookup");
   if(status!=="ready"){emit(status==="closed"?"recovery_closed":"recovery_required");throw Error("Server recovery required")}
   await page.start();
  });
 }
 // When another tab changes shared recovery state, synchronously seal local callbacks.
 // A sealed page cannot be reused; fresh controller required after recovery.
 function externalChange(){sealed=true;page.continuityCheck();emit("recovery_required")}
 return {start,disconnect:()=>p.exclusive(()=>page.disconnect()),recover:()=>p.exclusive(()=>page.recover()),externalChange,state:()=>sealed?"recovery_required":state};
}
// No fallback to an unlocked start if browser lock support is absent.
// Structural interface avoids requiring the DOM Web Locks declarations in Deno CI.
type BrowserLockManager={request<T>(name:string,options:{mode:"exclusive"},callback:()=>Promise<T>):Promise<T>};
export function browserExclusive<T>(run:()=>Promise<T>,navigatorLike:unknown=globalThis.navigator):Promise<T>{
 const manager=(navigatorLike as {locks?:BrowserLockManager}|null|undefined)?.locks;
 if(!manager||typeof manager.request!=="function")return Promise.reject(Error("Browser coordination unavailable"));
 return manager.request("r5-wallet-identity-only",{mode:"exclusive"},run);
}
