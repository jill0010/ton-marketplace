// Review-only same-origin notification. Contains no session ID, address, proof or credential.
import {recoverMissingJournal} from "./server-recovery.ts";
type Channel={postMessage:(message:unknown)=>void;addEventListener:(event:"message",cb:(e:{data:unknown})=>void)=>void;removeEventListener:(event:"message",cb:(e:{data:unknown})=>void)=>void;close:()=>void};
const notice="R5_IDENTITY_STATE_CHANGED";
export function bindRecoverySignal(channel:Channel,sealLocal:()=>void){
 let disposed=false;
 const receive=(event:{data:unknown})=>{if(!disposed&&event.data===notice)sealLocal()};
 channel.addEventListener("message",receive);
 return {notify(){if(!disposed)channel.postMessage(notice)},dispose(){if(disposed)return;disposed=true;channel.removeEventListener("message",receive);channel.close()}};
}
type Ports=Parameters<typeof recoverMissingJournal>[0];
// Only an explicit local recovery action invokes the server. Notifications never authorize RPCs.
// The trusted scope must come from current auth, not the sealed controller or signal.
export async function recoverFromExplicitAction(p:Ports,notify:()=>void){
 const outcome=await recoverMissingJournal(p);
 if(outcome==="closed"){try{notify()}catch{/* server closure already confirmed */}}
 return outcome;
}
