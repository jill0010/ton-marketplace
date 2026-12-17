import {createMarketplaceWalletLogin,type ConnectionWallet} from "../src/lib/marketplace-wallet-login.ts";
function assert(v:unknown,m:string){if(!v)throw Error(m)}
const wallet:ConnectionWallet={account:{address:"0:"+"a".repeat(64),chain:"-239",walletStateInit:"state"},connectItems:{tonProof:{proof:{payload:"a".repeat(64)}}}};
const result={success:true,verified:true,address:wallet.account.address,network:"-239",walletVersion:"V4R2"};
function fixture(initial:ConnectionWallet|null=null){
 let current=initial,verified=false,checks=0,restores=0;const calls:string[]=[];
 const login=createMarketplaceWalletLogin({wallet:()=>current,challenge:async()=>{calls.push("challenge");return "a".repeat(64)},parameters:p=>{calls.push(p?"proof-ready":"clear")},open:async()=>{calls.push("modal")},disconnect:async()=>{calls.push("disconnect");current=null},verify:async()=>{checks++;return result},restore:async()=>{restores++;return result},publish:s=>{verified=!!s.walletVerification}});
 return {login,calls,setWallet:(w:ConnectionWallet|null)=>{current=w},get verified(){return verified},get checks(){return checks},get restores(){return restores}};
}
Deno.test("first scan sends server proof directly without restoring or polling",async()=>{
 const f=fixture();await f.login.start();await f.login.connect();
 assert(f.calls.join(",")==="challenge,proof-ready,modal","unexpected steps");
 await f.login.onWallet(null);
 f.setWallet(wallet);await f.login.onWallet(wallet);
 assert(f.verified&&f.checks===1&&f.restores===0,"not atomically verified");
 await f.login.disconnect();assert(!f.verified,"logout retained identity");
});
Deno.test("restored wallet uses server status and does not replay stored proof",async()=>{
 const f=fixture(wallet);await f.login.onWallet(wallet);await f.login.start();
 assert(f.verified&&f.restores===1&&f.checks===0,"restored proof replay");
});
Deno.test("missing proof and wrong network cannot become verified",async()=>{
 for(const w of [{...wallet,connectItems:undefined},{...wallet,account:{...wallet.account,chain:"-3"}}]){
  const f=fixture();await f.login.start();await f.login.connect();f.setWallet(w);await f.login.onWallet(w);
  assert(!f.verified&&f.checks===0&&f.calls.includes("disconnect"),"unverified login");
 }
});

Deno.test("Auth invalidation seals old marketplace restore and prevents automatic reopen",async()=>{
 let current:ConnectionWallet|null=wallet,resolve!:(v:unknown)=>void,verified=false,restores=0;
 const login=createMarketplaceWalletLogin({wallet:()=>current,challenge:async()=>"a".repeat(64),parameters:()=>{},open:async()=>{},disconnect:async()=>{current=null},verify:async()=>result,restore:()=>{restores++;return new Promise(r=>resolve=r)},publish:s=>{verified=!!s.walletVerification}});
 const work=login.start();login.invalidate();resolve(result);await work;await login.onWallet(wallet);
 assert(!verified&&restores===1,"stale restore reopened");
 await login.connect();current=wallet;await login.onWallet(wallet);assert(verified,"explicit new connection unavailable");
});
Deno.test("wallet switch during verification clears old attempt without disconnecting replacement",async()=>{
 let current:ConnectionWallet|null=null,resolve!:(v:unknown)=>void,verified=false,verifying=false,cleared=0,disconnects=0;
 const login=createMarketplaceWalletLogin({wallet:()=>current,challenge:async()=>"a".repeat(64),parameters:p=>{if(!p)cleared++},open:async()=>{},disconnect:async()=>{disconnects++;current=null},verify:()=>new Promise(r=>resolve=r),restore:async()=>result,publish:s=>{verified=!!s.walletVerification;verifying=s.verifying}});
 await login.start();await login.connect();current=wallet;const work=login.onWallet(wallet);
 current={...wallet,account:{...wallet.account,address:"0:"+"b".repeat(64)}};await login.onWallet(current);resolve(result);await work;
 assert(!verified&&!verifying&&cleared===1&&disconnects===0,"old wallet result or cleanup crossed scope");
});
