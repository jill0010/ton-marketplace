import {prepareStagingConnection,validateStagingIdentityLink} from "./staging-wallet-boundary.ts";
import {bindRecoverySignal,recoverFromExplicitAction} from "./recovery-signal.ts";
const ok=(v:unknown,m:string)=>{if(!v)throw Error(m)};
const policy={environment:"staging",approvedOrigin:"https://fixture.invalid",manifestUrl:"https://fixture.invalid/tonconnect-manifest.json"};
const payload="offchain-test-v1:"+"a".repeat(64);
const req={manifestUrl:policy.manifestUrl,items:[{name:"ton_addr",network:"-3"},{name:"ton_proof",payload}]};
const link=(r:unknown)=>"https://app.tonkeeper.com/ton-connect?"+new URLSearchParams({v:"2",id:"b".repeat(64),r:JSON.stringify(r)});
const rejects=(f:()=>unknown)=>{try{f();return false}catch{return true}};
Deno.test("staging connection boundary pins manifest, testnet and exact identity-only request",()=>{
 let closed=0,created=0;
 const adapter=prepareStagingConnection(payload,policy,settings=>{
  created++;ok(settings.network==="-3"&&settings.restore===false&&settings.manifestUrl===policy.manifestUrl,"factory settings");
  return {connect:()=>link(req),close:()=>{closed++}};
 });
 ok(adapter.connect()===link(req)&&created===1,"valid fixture");
 ok(rejects(()=>adapter.connect()),"reuse");adapter.close();adapter.close();ok(closed===1,"close idempotence");
 for(const bad of [{...req,manifestUrl:"https://freegment.com/freegment-tonconnect-manifest.json"},{...req,items:[{name:"ton_addr",network:"-239"},req.items[1]]},{...req,items:[...req.items,{name:"extra"}]},{...req,extra:true}])ok(rejects(()=>validateStagingIdentityLink(link(bad),payload,policy)),"unsafe link");
 ok(rejects(()=>validateStagingIdentityLink(link(req)+"&e=extra",payload,policy)),"unexpected parameter");
 ok(rejects(()=>prepareStagingConnection(payload,{...policy,environment:"production"},()=>{throw Error("not called")})),"production");
 const bad=prepareStagingConnection(payload,policy,()=>({connect:()=>link({...req,items:[]}),close:()=>{closed++}}));
 ok(rejects(()=>bad.connect())&&closed===2,"invalid link not closed");
});
Deno.test("cross-tab signal seals locally and never initiates server recovery",async()=>{
 let sealed=0,closed=0,notified=0,listener:((e:{data:unknown})=>void)|undefined;
 const channel={postMessage:(m:unknown)=>{ok(m==="R5_IDENTITY_STATE_CHANGED","unexpected signal data");notified++},addEventListener:(_e:"message",cb:(e:{data:unknown})=>void)=>{listener=cb},removeEventListener:(_e:"message",_cb:(e:{data:unknown})=>void)=>{listener=undefined},close:()=>{closed++}};
 const binding=bindRecoverySignal(channel,()=>{sealed++});
 listener?.({data:{payload:"fixture"}});ok(sealed===0,"unrecognized signal");
 listener?.({data:"R5_IDENTITY_STATE_CHANGED"});ok(sealed===1&&notified===0,"local seal");
 let reads=0,remote=0;
 const p={scope:()=>"fixture",readState:async()=>++reads===1?"pending" as const:"closed" as const,closeSession:async()=>{remote++;return {success:true,code:"R5_WALLET_SESSION_CLOSED"}},sealLocal:()=>{sealed++},exclusive:async<T>(run:()=>Promise<T>)=>run()};
 ok(await recoverFromExplicitAction(p,()=>binding.notify())==="closed"&&remote===1&&notified===1,"confirmed recovery");
 binding.dispose();binding.dispose();binding.notify();ok(closed===1&&notified===1&&!listener,"dispose");
});
