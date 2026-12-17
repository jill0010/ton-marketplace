// Non-deployed frontend integration candidate. Adapter is connection-only.
import {payloadPattern,revokeAction} from "./server.ts";
export type State="idle"|"issuing"|"connecting"|"verifying"|"verified"|"revoking"|"revoked"|"revocation_unconfirmed";
type Adapter={close:()=>void};
type Ports={
 currentBinding:()=>string|null;
 issue:()=>Promise<string>;
 connect:(payload:string,onResult:(ok:boolean)=>void)=>Adapter;
 revoke:(body:{action:typeof revokeAction;payload:string})=>Promise<{success:boolean;code:string}>;
 onState:(s:State)=>void;
};
export function createRevocationController(p:Ports){
 let state:State="idle",generation=0;
 let active:{binding:string;payload?:string;adapter?:Adapter;cancelled:boolean;issueDone:Promise<void>;cleanup?:Promise<boolean>}|null=null;
 const emit=(s:State)=>{state=s;p.onState(s)};
 async function disconnect():Promise<boolean>{
  const a=active;
  if(!a)return state!=="revocation_unconfirmed";
  if(a.cleanup)return a.cleanup;
  a.cancelled=true;generation++;emit("revoking");
  try{a.adapter?.close()}catch{/* local authority stays cleared */}
  a.cleanup=(async()=>{
   await a.issueDone;
   if(!a.payload||p.currentBinding()!==a.binding){emit("revocation_unconfirmed");return false}
   try{
    const r=await p.revoke({action:revokeAction,payload:a.payload});
    if(r.success!==true||r.code!=="R5_REVOKED")throw Error("Unconfirmed");
    active=null;emit("revoked");return true;
   }catch{emit("revocation_unconfirmed");return false}
  })();
  const ok=await a.cleanup;
  if(!ok)a.cleanup=undefined;
  return ok;
 }
 async function start(){
  if(active||state==="revocation_unconfirmed")throw Error("Existing attempt must be resolved");
  const binding=p.currentBinding();if(!binding)throw Error("Identity required");
  const id=++generation;
  const a:{binding:string;payload?:string;adapter?:Adapter;cancelled:boolean;issueDone:Promise<void>;cleanup?:Promise<boolean>}={binding,cancelled:false,issueDone:Promise.resolve()};
  active=a;emit("issuing");
  a.issueDone=(async()=>{const payload=await p.issue();if(!payloadPattern.test(payload))throw Error("Invalid challenge");a.payload=payload})().catch(()=>{});
  await a.issueDone;
  if(a.cancelled)return;
  if(!a.payload||p.currentBinding()!==binding){await disconnect();return}
  emit("connecting");
  try{
   const adapter=p.connect(a.payload,(ok)=>{
    if(active!==a||a.cancelled||id!==generation)return;
    if(!ok||p.currentBinding()!==binding){void disconnect();return}
    if(state==="connecting"||state==="verifying")emit("verified");
   });
   a.adapter=adapter;
   if(a.cancelled){try{adapter.close()}catch{/* sealed */}}
  }catch{await disconnect()}
 }
 function continuityCheck(){if(active&&p.currentBinding()!==active.binding)void disconnect()}
 return {start,disconnect,continuityCheck,state:()=>state};
}
