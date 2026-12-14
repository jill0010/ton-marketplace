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
