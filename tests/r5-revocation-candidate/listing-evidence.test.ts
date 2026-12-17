import {Buffer} from "node:buffer";
import {listingFixturePayload,reviewListingEvidence,type ListingIntent} from "./listing-evidence.review.ts";
import {setup,assert,raw,id,now} from "./listing-evidence.fixture.ts";
Deno.test("listing fixture real Ed25519 V4/V5 and both signed observers accept only synthetic NFT intents",async()=>{
 for(const [kind,version] of [["username","V4"],["phone_number","V5"],["gift","V4"]] as const){
  const f=await setup(kind,version),ok=await f.run();assert(ok.accepted&&ok.fixtureOnly&&!ok.maySign&&!ok.mayBroadcast&&f.calls()===1);
  assert(!(await f.run()).accepted&&f.calls()===2);
 }
});
Deno.test("listing proof rejects every swapped signed intent and foreign domain before admission",async()=>{
 const f=await setup();
 for(const change of [{actor:id()},{session:id()},{request:id()},{proofId:id()},{observationId:id()},{wallet:raw("f")},{kind:"gift" as const},{item:raw("f")},{collection:raw("f")},{index:"8"},{termsHash:"f".repeat(64)},{nonce:"f".repeat(64)},{expiresAt:now+99}])assert(!(await f.run({...f.intent,...change})).accepted);
 assert(!(await f.run(f.intent,{...f.body,proof:{...f.body.proof,domain:{value:"freegment.com",lengthBytes:13}}})).accepted);
 assert(!(await f.run(f.intent,{...f.body,proof:{...f.body.proof,signature:Buffer.alloc(64).toString("base64")}})).accepted);
 assert(f.calls()===0);
});
Deno.test("listing observations reject unsigned, missing, duplicated and forged independent evidence",async()=>{
 const f=await setup(),[a,b]=f.reports;
 for(const reports of [[a],[a,a],[a,{...b,signature:new Uint8Array(64)}],[a,{...b,report:{...b.report,owner:raw("f")}}]]){f.replace(reports);assert(!(await f.run()).accepted)}
 f.replace([a,b]);assert(!(await reviewListingEvidence(f.intent,f.body,[f.pins[0],{...f.pins[1],key:f.pins[0].key}],f.policy,f.ports)).accepted);
 assert(f.calls()===0);
});
Deno.test("listing signed observations deny conflicting owner, asset, code, block and stale observations",async()=>{
 const f=await setup(),a=f.reports[0];
 for(const change of [{owner:raw("f")},{item:raw("f")},{collection:raw("f")},{index:"8"},{kind:"gift" as const},{walletKey:"f".repeat(64)},{walletCodeHash:"f".repeat(64)},{itemCodeHash:"f".repeat(64)},{blockHash:"f".repeat(64)},{observedAt:now-31},{observedAt:now+1}]){
  f.replace([a,await f.signed(1,change)]);assert(!(await f.run()).accepted);
 }
 assert(f.calls()===0);
});
Deno.test("listing rejects revoked original authority and late observation before any atomic port",async()=>{
 const f=await setup();f.ports.readReports=async()=>{f.revoke();return f.reports};assert(!(await f.run()).accepted&&f.calls()===0);
 const g=await setup();g.ports.readReports=async()=>{g.clock(now+30);return g.reports};assert(!(await g.run()).accepted&&g.calls()===0);
});
Deno.test("listing ambiguous atomic port is not retried and never grants signing or broadcast",async()=>{
 const f=await setup();let calls=0;f.ports.admit=async()=>{calls++;throw Error("ambiguous fixture outcome")};
 const r=await f.run();assert(!r.accepted&&r.fixtureOnly&&!r.maySign&&!r.mayBroadcast&&calls===1);
});

Deno.test("listing uint256 index is exact decimal text and rejects overflow, fraction, alias and JS number",async()=>{
 const max=((1n<<256n)-1n).toString(),f=await setup("gift","V5",{index:max});
 assert((await f.run()).accepted);
 for(const index of [(1n<<256n).toString(),"-1","1.5","01","1e3","9".repeat(79),Number.MAX_SAFE_INTEGER as unknown as string]){
  let denied=false;try{await listingFixturePayload({...f.intent,index})}catch{denied=true}assert(denied);
 }
 const g=await setup();assert(!(await g.run({...g.intent,index:"9007199254740993"})).accepted&&g.calls()===0);
});
Deno.test("listing evidence rejects clock rollback and snapshots proof before asynchronous authority",async()=>{
 const f=await setup();f.ports.readReports=async()=>{f.clock(now-1);return f.reports};
 assert(!(await f.run()).accepted&&f.calls()===0);
 const g=await setup();const b=structuredClone(g.body);
 g.ports.readAuthority=async()=>{b.proof.signature=Buffer.alloc(64).toString("base64");return {actor:g.intent.actor,session:g.intent.session}};
 assert((await g.run(g.intent,b)).accepted);
});
