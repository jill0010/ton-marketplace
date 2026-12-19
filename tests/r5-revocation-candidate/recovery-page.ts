// Candidate page integration. No SDK restore, token, challenge, signature or address persisted.
import {createRevocationController,type State} from "./client.ts";
type CorePorts=Parameters<typeof createRevocationController>[0];
type Journal={getItem:(k:string)=>string|null;setItem:(k:string,v:string)=>void;removeItem:(k:string)=>void};
const key="r5-wallet-recovery-v1";
type Marker={scope:string;phase:"pending"|"closed"};
const validScope=(s:unknown):s is string=>typeof s==="string"&&/^[a-f0-9]{64}$/.test(s);
function read(j:Journal):Marker|null{
 const raw=j.getItem(key);if(raw===null)return null;
 const x=JSON.parse(raw);
 if(!x||Object.keys(x).length!==2||!validScope(x.scope)||!["pending","closed"].includes(x.phase))throw Error("Invalid recovery marker");
 return x;
}
export async function fingerprintBinding(binding:string):Promise<string>{
 const h=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(binding));
 return Array.from(new Uint8Array(h),v=>v.toString(16).padStart(2,"0")).join("");
}
export type PageState=State|"recovery_required"|"recovery_closed";
type Ports=Omit<CorePorts,"currentBinding"|"onState">&{
 // Opaque SHA-256 of local actor/session/Telegram/identity revision continuity tuple.
 currentScope:()=>string|null;journal:Journal;
 closeWalletSession:(signal:AbortSignal)=>Promise<{success:boolean;code:string}>;
 onState:(state:PageState)=>void;
};
export function createRecoveryPage(p:Ports){
 let state:PageState="idle",scope:string|null=null,recovering=false;
 const emit=(s:PageState)=>{state=s;p.onState(s)};
 function marker(m:Marker){p.journal.setItem(key,JSON.stringify(m));const got=read(p.journal);if(got?.scope!==m.scope||got.phase!==m.phase)throw Error("Journal write failed")}
 function assess(){
  try{
   const m=read(p.journal),s=p.currentScope();
   if(!validScope(s)){emit("recovery_required");return false}
   if(m?.phase==="pending"){emit("recovery_required");return false}
   if(m?.phase==="closed"&&m.scope===s){emit("recovery_closed");return false}
   return true;
  }catch{emit("recovery_required");return false}
 }
 const core=createRevocationController({...p,currentBinding:p.currentScope,onState:s=>{
  if(s==="revoked"){
   try{
    const m=read(p.journal);
    if(!scope||p.currentScope()!==scope||m?.scope!==scope||m.phase!=="pending")throw Error("Journal mismatch");
    p.journal.removeItem(key);if(read(p.journal)!==null)throw Error("Journal clear failed");
   }catch{emit("recovery_required");return}
  }
  emit(s);
 }});
 async function start(){
  if(recovering||!["idle","revoked","recovery_closed"].includes(state)||!assess())throw Error("Recovery required");
  const s=p.currentScope();if(!validScope(s))throw Error("Identity required");
  scope=s;
  try{marker({scope:s,phase:"pending"})}catch{emit("recovery_required");throw Error("Recovery journal unavailable")}
  try{await core.start()}catch{emit("recovery_required")}
 }
 async function recover(){
  // Reload recovery never restores verified UI or guesses a challenge ID.
  if(recovering||!["idle","revocation_unconfirmed","recovery_required"].includes(state))return false;
  recovering=true;const ctl=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
  try{
   const m=read(p.journal);if(!m||m.phase!=="pending"||p.currentScope()!==m.scope){emit("recovery_required");return false}
   emit("recovery_required");
   const timeout=new Promise<never>((_,reject)=>{timer=setTimeout(()=>{reject(Error("Timeout"));ctl.abort()},p.timeoutMs??10000)});
   const r=await Promise.race([p.closeWalletSession(ctl.signal),timeout]);
   if(r.success!==true||r.code!=="R5_WALLET_SESSION_CLOSED"||p.currentScope()!==m.scope)return false;
   marker({scope:m.scope,phase:"closed"});emit("recovery_closed");return true;
  }catch{emit("recovery_required");return false}finally{if(timer!==undefined)clearTimeout(timer);recovering=false}
 }
 assess();
 return {start,disconnect:()=>core.disconnect(),recover,continuityCheck:()=>core.continuityCheck(),state:()=>state};
}
