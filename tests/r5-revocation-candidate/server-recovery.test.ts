import {recoverMissingJournal} from "./server-recovery.ts";
const ok=(v:unknown,m:string)=>{if(!v)throw Error(m)};
Deno.test("server-first missing journal recovery requires same binding and confirmed closed state",async()=>{
 let sealed=0,reads=0,closes=0,scope="fixture";
 const p={scope:()=>scope,readState:async()=>++reads===1?"pending" as const:"closed" as const,closeSession:async()=>{closes++;return {success:true,code:"R5_WALLET_SESSION_CLOSED"}},sealLocal:()=>{sealed++},exclusive:async<T>(run:()=>Promise<T>)=>run()};
 ok(await recoverMissingJournal(p)==="closed"&&reads===2&&closes===1&&sealed===1,"recovery");
 reads=0;ok(await recoverMissingJournal({...p,closeSession:async()=>{scope="new";return {success:true,code:"R5_WALLET_SESSION_CLOSED"}}})==="unconfirmed","scope change");
 scope="fixture";ok(await recoverMissingJournal({...p,readState:async()=>"pending"})==="unconfirmed","missing committed closure");
});
Deno.test("server-first recovery does not close ready session and fails closed on timeout",async()=>{
 let closes=0,aborted=false;
 const p={scope:()=>"fixture",readState:async()=>"ready" as const,closeSession:async()=>{closes++;return {success:true,code:"R5_WALLET_SESSION_CLOSED"}},sealLocal:()=>{},exclusive:async<T>(run:()=>Promise<T>)=>run(),timeoutMs:20};
 ok(await recoverMissingJournal(p)==="no_pending"&&closes===0,"ready");
 ok(await recoverMissingJournal({...p,readState:signal=>{signal.addEventListener("abort",()=>{aborted=true});return new Promise(()=>{})}})==="unconfirmed"&&aborted&&closes===0,"timeout");
});
