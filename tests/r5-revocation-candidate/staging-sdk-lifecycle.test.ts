import {createStagingLifecycle} from "./staging-sdk-lifecycle.ts";
import type {R5WalletState} from "../../src/lib/offchain-device-session.ts";
const ok=(v:unknown,m:string)=>{if(!v)throw Error(m)};
const payload="offchain-test-v1:"+"a".repeat(64),policy={environment:"staging",approvedOrigin:"https://fixture.invalid",manifestUrl:"https://fixture.invalid/tonconnect-manifest.json"};
const link="https://app.tonkeeper.com/ton-connect?"+new URLSearchParams({v:"2",id:"b".repeat(64),r:JSON.stringify({manifestUrl:policy.manifestUrl,items:[{name:"ton_addr",network:"-3"},{name:"ton_proof",payload}]})});
const wallet={account:{chain:"-3",address:"0:"+"c".repeat(64),walletStateInit:"synthetic"},connectItems:{tonProof:{proof:{payload,timestamp:1700000000,signature:"synthetic",domain:{value:"fixture.invalid"}}}}};
function harness(verify:()=>Promise<boolean>=async()=>true,syncFailure=false){
 let current:unknown=wallet,now=1700000000,observe!:(w:unknown)=>void,tick!:()=>void,off=0,stops=0,timers=0;
 const states:R5WalletState[]=[];let store!:Parameters<Parameters<typeof createStagingLifecycle>[0]["createDriver"]>[1];
 const page=createStagingLifecycle({policy,payload,verify,onState:s=>states.push(s),now:()=>now,schedule:f=>{tick=f;return ()=>{timers++}},createDriver:(_,s)=>{store=s;return {current:()=>current,subscribe:(cb,fail)=>{observe=cb;if(syncFailure)fail();return ()=>{off++}},connect:()=>link,stop:()=>{stops++}}}});
 return {page,store,states,observe:(v:unknown)=>{current=v;observe(v)},tick:(n:number)=>{now+=n;tick()},counts:()=>[off,stops,timers]};
}
Deno.test("SDK lifecycle closes storage, callback and timer on disconnect during verification",async()=>{
 let resolve!:(v:boolean)=>void;
 const h=harness(()=>new Promise(r=>resolve=r));await h.store.setItem("fixture","value");
 ok(h.page.connect()===link,"link");h.observe(wallet);ok(h.page.state()==="verifying","verifying");
 h.page.close();resolve(true);await Promise.resolve();await Promise.resolve();h.observe(wallet);
 await h.store.setItem("fixture","late");ok(await h.store.getItem("fixture")===null,"storage restored");
 ok(h.page.state()==="disconnected"&&h.counts().join(",")==="1,1,1"&&!h.states.includes("testnet_connected"),"late callback");
});
Deno.test("SDK lifecycle connection and display expiry use separate deadlines",async()=>{
 const a=harness();a.page.connect();a.tick(110);ok(a.page.state()==="expired"&&a.counts().join(",")==="1,1,1","connection expiry");
 const b=harness();b.page.connect();b.observe(wallet);await Promise.resolve();await Promise.resolve();ok(b.page.state()==="testnet_connected","verified");
 b.tick(239);ok(b.page.state()==="testnet_connected","early expiry");b.tick(1);ok(b.page.state()==="expired","display expiry");
});
Deno.test("SDK lifecycle rejects mainnet and handles synchronous subscribe failure",()=>{
 const h=harness();h.page.connect();h.observe({...wallet,account:{...wallet.account,chain:"-239"}});ok(h.page.state()==="failed"&&h.counts().join(",")==="1,1,1","mainnet");
 const b=harness(undefined,true);let rejected=false;try{b.page.connect()}catch{rejected=true}ok(rejected&&b.page.state()==="failed"&&b.counts().join(",")==="1,1,0","sync failure cleanup");
});
