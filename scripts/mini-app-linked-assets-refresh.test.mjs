import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {LinkedAssetRefresh} from "../src/mini-app/linked-assets-refresh.ts";
const base=1800000000000;
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const ready=(over={})=>({state:"ready",expiresAt:base/1000+900,proofExpiresAt:base/1000+600,...over});
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}}
function fixture(request=()=>Promise.resolve(ready())){
 let now=base,id=0,latest=null,reads=0,expired=0,error=false;
 const timers=new Map(),signals=[],published=[];
 const lease=new LinkedAssetRefresh({
  now:()=>now,schedule:(cb,ms)=>{timers.set(++id,{cb,at:now+ms});return id},cancel:x=>timers.delete(x),
  request:s=>{reads++;signals.push(s);return request(s,reads)},publish:p=>{latest=p;published.push(p)},
  busy:()=>{},error:v=>{error=v},expired:()=>expired++
 });
 const advance=async ms=>{
  const end=now+ms;
  while(true){const due=[...timers.entries()].filter(([,t])=>t.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];if(!due)break;
   now=due[1].at;timers.delete(due[0]);due[1].cb();await flush();
  }now=end;await flush();
 };
 return {lease,advance,signals,published,get latest(){return latest},get reads(){return reads},get expired(){return expired},get error(){return error}}
}
test("explicit first read then refresh before 30s without blanking the visible snapshot",async()=>{
 const f=fixture();await f.advance(40000);assert.equal(f.reads,0);
 f.lease.start();await flush();assert.equal(f.reads,1);assert.equal(f.latest.state,"ready");
 await f.advance(61000);assert.equal(f.reads,4);assert.equal(f.latest.state,"ready");assert.ok(f.published.every(Boolean));assert.ok(f.lease.fresh());
});
test("a slow refresh does not extend the 30 second snapshot; fresh server response restores it",async()=>{
 const pending=deferred();const f=fixture((_s,n)=>n===1?Promise.resolve(ready()):pending.promise);
 f.lease.start();await flush();await f.advance(20000);assert.equal(f.reads,2);assert.equal(f.latest.state,"ready");
 await f.advance(10000);assert.equal(f.latest,null);assert.equal(f.lease.fresh(),false);
 pending.resolve(ready());await flush();assert.equal(f.latest.state,"ready");assert.ok(f.lease.fresh());
});
test("proof expiry stops automatic read and cannot be renewed by timer",async()=>{
 const f=fixture(()=>Promise.resolve(ready({proofExpiresAt:base/1000+35})));
 f.lease.start();await flush();await f.advance(35000);assert.equal(f.reads,2);assert.equal(f.latest,null);assert.equal(f.expired,1);
 await f.advance(60000);assert.equal(f.reads,2);assert.equal(f.lease.fresh(),false);
});
test("short Telegram launch expiry wins over proof and read lease",async()=>{
 const f=fixture(()=>Promise.resolve(ready({expiresAt:base/1000+12,proofExpiresAt:base/1000+12})));
 f.lease.start();await flush();await f.advance(12000);assert.equal(f.latest,null);assert.equal(f.expired,1);assert.equal(f.reads,1);
});
test("background clears before resume and rejects stale pending response",async()=>{
 const p=deferred();const f=fixture((_s,n)=>n===1?p.promise:Promise.resolve(ready()));
 f.lease.start();await flush();f.lease.pause();assert.equal(f.latest,null);assert.ok(f.signals[0].aborted);
 await f.advance(100000);assert.equal(f.reads,1);p.resolve(ready());await flush();assert.equal(f.latest,null);
 f.lease.resume();await flush();assert.equal(f.reads,2);assert.equal(f.latest.state,"ready");
 f.lease.pause();assert.equal(f.latest,null);f.lease.resume();await flush();assert.equal(f.reads,3);
});
test("server revocation clears snapshot and automatic polling stops",async()=>{
 const f=fixture((_s,n)=>Promise.resolve(n===1?ready():{state:"verify",expiresAt:base/1000+900}));
 f.lease.start();await flush();await f.advance(20000);assert.equal(f.latest.state,"verify");assert.equal(f.lease.fresh(),false);
 await f.advance(90000);assert.equal(f.reads,2);
});
test("refresh failure immediately clears stale data and stops; manual retry still works",async()=>{
 const f=fixture((_s,n)=>n===2?Promise.reject(Error("unavailable")):Promise.resolve(ready()));
 f.lease.start();await flush();await f.advance(20000);assert.equal(f.latest,null);assert.ok(f.error);
 await f.advance(50000);assert.equal(f.reads,2);f.lease.start();await flush();assert.equal(f.latest.state,"ready");assert.equal(f.error,false);
});
test("explicit stop invalidates data and in-flight reads, including a delayed verification-era response",async()=>{
 const p=deferred();const f=fixture(()=>p.promise);f.lease.start();await flush();f.lease.stop();assert.ok(f.signals[0].aborted);
 p.resolve(ready());await flush();assert.equal(f.latest,null);f.lease.resume();await f.advance(60000);assert.equal(f.reads,1);
});
test("UI uses the authenticated status and exact unlink request, not a restored transport; private view unmounts first",()=>{
 const source=readFileSync(new URL("../src/mini-app/main.tsx",import.meta.url),"utf8");
 assert.match(source,/walletRequest\(\{endpoint,apiKey:key,initData:init\.current,expiresAt:launchExpiry,page\},"status"\)/);
 assert.match(source,/const drawerVerified=walletIsVerified\(walletMenuStatus\)/);
 assert.match(source,/setAccountPanel\(null\);setDetail\(null\)[\s\S]*?walletRequest\(\{endpoint,apiKey:key,initData:init\.current,expiresAt:launchExpiry,page\},"unlink"\)/);
 assert.match(source,/drawerVerified&&accountPanel\?\.view!=="wallet"[\s\S]*?t\("disconnectWallet"\)/);
 const assets=readFileSync(new URL("../src/mini-app/linked-assets.tsx",import.meta.url),"utf8");
 assert.match(assets,/p\.accounts\?\.find\(a=>sameAccount\(a,old\)\)/);
 assert.match(assets,/t\("allAccounts"\)/);
 assert.doesNotMatch(assets,/localStorage|sessionStorage|signData|sendTransaction/);
});
