import {reviewTelegramFixture,type Kind,type Observation} from "./telegram-asset-authority.review.ts";
import {fixture,assert,now,id} from "./telegram-asset-authority.fixture.ts";
Deno.test("Telegram fixture separates native gift, channel, group and bot evidence and never transfers",async()=>{
 for(const kind of ["native_gift","channel","group","bot"] as const){const f=await fixture(kind),r=await f.run();assert(r.accepted&&r.fixtureOnly&&!r.mayTransfer&&!r.maySign&&!r.mayBroadcast);assert(!(await f.run()).accepted&&f.calls()===2)}
});
Deno.test("Telegram intent rejects actor/session/order/action/revision and cross-asset substitutions",async()=>{
 const f=await fixture();
 for(const change of [{actor:id()},{session:id()},{order:id()},{action:"review_delivery" as const},{identityRevision:"2"},{revision:"2"},{kind:"group" as const},{assetId:"-100123456788"},{telegramId:"12346"},{nonce:"c".repeat(64)}])assert(!(await f.run({...f.i,...change})).accepted);
 for(const kind of ["username","phone_number","gift"]){assert(!(await f.run({...f.i,kind:kind as Kind})).accepted)}
 assert(f.calls()===0);
});
Deno.test("Telegram observer cannot substitute administrator, token possession, public metadata or unsupported capability",async()=>{
 for(const kind of ["native_gift","channel","group","bot"] as const){
  const f=await fixture(kind);
  for(const delta of [{ownerEvidence:"administrator" as const},{ownerEvidence:"token_only" as const},{ownerEvidence:"public_metadata" as const},{capability:"unsupported" as const},{ownerId:"999"},{assetId:"another"},{anchor:"c".repeat(64)},{observedAt:now-31}]){
   f.replace([f.original[0],await f.signed(1,delta)]);assert(!(await f.run()).accepted);
  }
  assert(f.calls()===0);
 }
});
Deno.test("Telegram observer requires two distinct keys, signatures and matching platform type",async()=>{
 const f=await fixture("group"),[a,b]=f.original;
 for(const r of [[a],[a,a],[a,{...b,signature:new Uint8Array(64)}],[a,await f.signed(1,{platformType:"channel"})]]){f.replace(r);assert(!(await f.run()).accepted)}
 f.replace([a,b]);assert(!(await reviewTelegramFixture(f.i,[f.pins[0],{...f.pins[1],key:f.pins[0].key}],f.ports)).accepted&&f.calls()===0);
});
Deno.test("Telegram observer rejects revoked identity, expired observation and ambiguous write without retry",async()=>{
 const f=await fixture();f.ports.read=async()=>{f.revoke();return f.original};assert(!(await f.run()).accepted&&f.calls()===0);
 const g=await fixture();g.ports.read=async()=>{g.time(now+30);return g.original};assert(!(await g.run()).accepted&&g.calls()===0);
 const h=await fixture();let calls=0;h.ports.reserve=async()=>{calls++;throw Error("ambiguous")};assert(!(await h.run()).accepted&&calls===1);
});
