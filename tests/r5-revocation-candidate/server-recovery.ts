// Review-only server-first recovery for missing browser journal. No wallet material persisted.
type State="ready"|"pending"|"closed"|"unavailable";
type Ports={
 scope:()=>string|null;
 readState:(signal:AbortSignal)=>Promise<State>;
 closeSession:(signal:AbortSignal)=>Promise<{success:boolean;code:string}>;
 sealLocal:()=>void;
 exclusive:<T>(run:()=>Promise<T>)=>Promise<T>;
 timeoutMs?:number;
};
async function bound<T>(fn:(signal:AbortSignal)=>Promise<T>,ms:number):Promise<T>{
 const c=new AbortController();let timer:ReturnType<typeof setTimeout>|undefined;
 try{return await Promise.race([Promise.resolve().then(()=>fn(c.signal)),new Promise<never>((_,reject)=>{timer=setTimeout(()=>{reject(Error("timeout"));c.abort()},ms)})])}
 finally{clearTimeout(timer)}
}
export async function recoverMissingJournal(p:Ports):Promise<"closed"|"unconfirmed"|"no_pending">{
 try{
  p.sealLocal();
  const scope=p.scope(),ms=p.timeoutMs??10000;
  if(!scope||!Number.isSafeInteger(ms)||ms<1||ms>30000)return "unconfirmed";
  return await p.exclusive(async()=>{
   if(p.scope()!==scope)return "unconfirmed";
   const state=await bound(p.readState,ms);
   if(p.scope()!==scope)return "unconfirmed";
   if(state==="closed")return "closed";
   if(state==="ready")return "no_pending";
   if(state!=="pending")return "unconfirmed";
   const ack=await bound(p.closeSession,ms);
   if(p.scope()!==scope||ack.success!==true||ack.code!=="R5_WALLET_SESSION_CLOSED")return "unconfirmed";
   // Require an independent read of the committed closed state.
   const after=await bound(p.readState,ms);
   return p.scope()===scope&&after==="closed"?"closed":"unconfirmed";
  });
 }catch{return "unconfirmed"}
}
