import test from "node:test"
import assert from "node:assert/strict"
import {WalletProofFlow} from "../src/mini-app/wallet-proof-flow.ts"

const challenge=i=>"mini-app-v1:"+i.toString(16).padStart(64,"0")
const address="0:"+"a".repeat(64)
const ctx={endpoint:"https://example.invalid",apiKey:"fixture",initData:"fixture",expiresAt:1800000900,page:"marketplace"}
const response=(over={})=>({walletActions:true,action:"issue",verified:false,adsAuthorized:false,expiresAt:ctx.expiresAt,...over})
const wallet=(payload)=>({account:{chain:"-239",address,walletStateInit:"fixture",publicKey:"b".repeat(64)},connectItems:payload?{tonProof:{proof:{timestamp:1800000000,domain:{lengthBytes:13,value:"freegment.com"},payload,signature:"fixture"}}}:undefined})
const flush=()=>new Promise(resolve=>setImmediate(resolve))
function deferred(){let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}}
function fixture(over={}){
 let now=1800000000000,current=null,count=0
 const events=[],proofs=[]
 const state={get wallet(){return current},set wallet(w){current=w},advance(ms){now+=ms},events,proofs}
 const flow=new WalletProofFlow({
  now:()=>now,wallet:()=>current,disconnect:async()=>{current=null;events.push("disconnected")},
  issue:async c=>{assert.equal(c,ctx);return response({payload:challenge(++count)})},
  verify:async(c,p)=>{assert.equal(c,ctx);proofs.push(p);return response({action:"verify",verified:true,wallet:address,proofExpiresAt:1800000600})},
  status:async()=>response({action:"status"}),unlink:async()=>{events.push("unlink");return response({action:"unlink"})},
  setChallenge:p=>events.push(p.payload),open:async()=>{events.push("opened")},
  reset:success=>events.push(success?"success":"reset"),phase:p=>events.push(p),result:p=>events.push(p.verified?"verified":"unverified"),failure:()=>events.push("failure"),
  ...over
 })
 return {flow,state,events,proofs}
}
test("raw SDK proof succeeds without wallet metadata, modal callback, or UI connection callback",async()=>{
 const {flow,state,events,proofs}=fixture()
 state.wallet=wallet()
 await flow.start(ctx)
 assert.equal(flow.phase,"waiting");assert.ok(events.includes("disconnected"))
 state.wallet=wallet(challenge(1))
 flow.tick();flow.observe(state.wallet);flow.returned()
 await flush()
 assert.equal(flow.phase,"idle");assert.equal(proofs.length,1)
 assert.equal(proofs[0].proof.payload,challenge(1));assert.ok(events.includes("verified"));assert.ok(events.includes("success"))
})
test("foreground grace is bounded and unlocks even if no callback ever arrives",async()=>{
 const {flow,state,events}=fixture()
 await flow.start(ctx);flow.returned()
 state.advance(24000);flow.returned();assert.equal(flow.phase,"waiting")
 state.advance(1001);flow.tick()
 assert.equal(flow.phase,"idle");assert.ok(events.includes("failure"));assert.ok(events.includes("reset"))
 await flow.start(ctx);assert.equal(flow.phase,"waiting");assert.ok(events.includes(challenge(2)))
})
test("a chooser without a return event expires before server challenge TTL",async()=>{
 const {flow,state,events}=fixture()
 await flow.start(ctx);state.advance(115001);flow.tick()
 assert.equal(flow.phase,"idle");assert.ok(events.includes("failure"))
})
test("a delayed issue response after preparation timeout cannot open the chooser",async()=>{
 const issue=deferred(),{flow,state,events}=fixture({issue:()=>issue.promise})
 const start=flow.start(ctx);state.advance(30001);flow.tick();assert.equal(flow.phase,"idle")
 issue.resolve(response({payload:challenge(1)}));await start
 assert.ok(!events.includes("opened"));assert.ok(!events.includes(challenge(1)))
})
test("cancel releases attempt, late proof cannot verify or consume a new challenge",async()=>{
 const {flow,state,events,proofs}=fixture()
 await flow.start(ctx);flow.cancel();assert.equal(flow.phase,"idle");assert.ok(!events.includes("failure"))
 flow.observe(wallet(challenge(1)));assert.equal(proofs.length,0)
 await flow.start(ctx)
 flow.observe(wallet(challenge(1)));assert.equal(flow.phase,"waiting");assert.equal(proofs.length,0)
 state.wallet=wallet(challenge(2));flow.observe(state.wallet);await flush()
 assert.equal(proofs.length,1);assert.equal(proofs[0].proof.payload,challenge(2));assert.equal(flow.phase,"idle")
})
test("wallet without requested proof remains unverified and can retry",async()=>{
 const {flow,state,events,proofs}=fixture()
 await flow.start(ctx);state.wallet=wallet();flow.observe(state.wallet)
 assert.equal(flow.phase,"idle");assert.equal(proofs.length,0);assert.ok(events.includes("failure"));assert.ok(!events.includes("verified"))
})
test("server rejection never produces a verified status",async()=>{
 const {flow,state,events}=fixture({verify:async()=>response({action:"verify"})})
 await flow.start(ctx);state.wallet=wallet(challenge(1));flow.observe(state.wallet);await flush()
 assert.equal(flow.phase,"idle");assert.ok(events.includes("failure"));assert.ok(!events.includes("verified"))
})
test("lost verification response consults server status once without replay",async()=>{
 let calls=0,reads=0
 const {flow,state,events}=fixture({verify:async()=>{calls++;throw Error("timeout")},status:async()=>{reads++;return response({action:"status",verified:true,wallet:address,proofExpiresAt:1800000600})}})
 await flow.start(ctx);state.wallet=wallet(challenge(1));flow.observe(state.wallet);flow.tick();await flush()
 assert.equal(calls,1);assert.equal(reads,1);assert.ok(events.includes("verified"));assert.equal(flow.phase,"idle")
})
test("disconnect during proof verification revokes the verified result instead of displaying it",async()=>{
 const verify=deferred(),{flow,state,events}=fixture({verify:()=>verify.promise})
 await flow.start(ctx);state.wallet=wallet(challenge(1));flow.observe(state.wallet)
 state.wallet=null;flow.observe(null);verify.resolve(response({action:"verify",verified:true,wallet:address,proofExpiresAt:1800000600}));await flush()
 assert.ok(events.includes("unlink"));assert.ok(!events.includes("verified"));assert.equal(flow.phase,"idle")
})
test("disposing ignores a late callback and does not reopen the chooser",async()=>{
 const issue=deferred(),{flow,events}=fixture({issue:()=>issue.promise})
 const start=flow.start(ctx);flow.dispose();issue.resolve(response({payload:challenge(1)}));await start
 assert.equal(flow.phase,"idle");assert.ok(!events.includes("opened"))
})

test("wrong-network proof cannot dispatch verify",async()=>{
 const {flow,state,proofs,events}=fixture();await flow.start(ctx)
 state.wallet=wallet(challenge(1));state.wallet.account.chain="-3";flow.observe(state.wallet);await flush()
 assert.equal(proofs.length,0);assert.ok(events.includes("failure"))
})
test("expired identity never dispatches a proof or publishes a late verification",async()=>{
 const verify=deferred(),{flow,state,events}=fixture({verify:()=>verify.promise})
 await flow.start(ctx);state.wallet=wallet(challenge(1));flow.observe(state.wallet)
 state.advance(900001);verify.resolve(response({action:"verify",verified:true,wallet:address,proofExpiresAt:1800000600}));await flush()
 assert.ok(!events.includes("verified"));assert.equal(flow.phase,"idle")
 await flow.start(ctx);assert.equal(flow.phase,"idle")
})
test("server snapshot cannot extend signed launch expiry",async()=>{
 const {flow,state,events}=fixture({verify:async()=>response({action:"verify",verified:true,wallet:address,expiresAt:ctx.expiresAt+1,proofExpiresAt:1800000600})})
 await flow.start(ctx);state.wallet=wallet(challenge(1));flow.observe(state.wallet);await flush()
 assert.ok(!events.includes("verified"));assert.ok(events.includes("failure"))
})
