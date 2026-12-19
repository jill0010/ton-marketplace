// Non-deployed frontend integration candidate. Adapter is connection-only.
import {payloadPattern,revokeAction} from "./server.ts";
export type State="idle"|"issuing"|"connecting"|"verifying"|"verified"|"revoking"|"revoked"|"revocation_unconfirmed";
type Adapter={close:()=>void};
type Ports={
 currentBinding:()=>string|null;
 issue:(signal?:AbortSignal)=>Promise<string>;
 connect:(payload:string,onResult:(ok:boolean)=>void)=>Adapter;
 revoke:(body:{action:typeof revokeAction;payload:string},signal?:AbortSignal)=>Promise<{success:boolean;code:string}>;
 onState:(s:State)=>void;
 timeoutMs?:number;
};
function bounded<T>(run:(signal:AbortSignal)=>Promise<T>,ms:number):Promise<T>{
 const ctl=new AbortController();let timer:ReturnType<typeof setTimeout>;
 const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{reject(Error('R5 timeout'));ctl.abort()},ms)});
 return Promise.race([Promise.resolve().then(()=>run(ctl.signal)),timeout]).finally(()=>clearTimeout(timer));
}
export function createRevocationController(p:Ports){
 const ms=p.timeoutMs??10000;if(!Number.isSafeInteger(ms)||ms<1||ms>30000)throw Error('Invalid timeout');
 let state:State="idle",generation=0;
 let active:{binding:string;payload?:string;adapter?:Adapter;cancelled:boolean;issueDone:Promise<void>;cleanup?:Promise<boolean>}|null=null;
 const emit=(s:State)=>{state=s;p.onState(s)};
 async function disconnect():Promise<boolean>{
  const a=active;
  if(!a)return state!=="revocation_unconfirmed";
  if(a.cleanup)return a.cleanup;
  a.cancelled=true;generation++;
  a.cleanup=Promise.resolve().then(async()=>{
   await a.issueDone;
   if(!a.payload||p.currentBinding()!==a.binding){emit("revocation_unconfirmed");return false}
   try{
    const payload=a.payload;
    const r=await bounded(signal=>p.revoke({action:revokeAction,payload},signal),ms);
    if(p.currentBinding()!==a.binding)throw Error('Identity changed');
    if(r.success!==true||r.code!=="R5_REVOKED")throw Error("Unconfirmed");
    active=null;emit("revoked");return true;
   }catch{emit("revocation_unconfirmed");return false}
  });
  emit('revoking');
  try{a.adapter?.close()}catch{/* local authority stays cleared */}
  const ok=await a.cleanup;
  if(!ok)a.cleanup=undefined;
  return ok;
 }
 async function start(){
  if(active||state==="revocation_unconfirmed")throw Error("Existing attempt must be resolved");
  const binding=p.currentBinding();if(!binding)throw Error("Identity required");
  const id=++generation;
  const a:{binding:string;payload?:string;adapter?:Adapter;cancelled:boolean;issueDone:Promise<void>;cleanup?:Promise<boolean>}={binding,cancelled:false,issueDone:Promise.resolve()};
  active=a;
  a.issueDone=(async()=>{const payload=await bounded(signal=>p.issue(signal),ms);if(!payloadPattern.test(payload))throw Error("Invalid challenge");a.payload=payload})().catch(()=>{});
  emit('issuing');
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
