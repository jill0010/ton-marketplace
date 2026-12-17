// Synthetic PostgreSQL only. Uses the existing restricted psql harness.
import {fixture,assert,id} from "./telegram-asset-authority.fixture.ts";
import type {Intent,Kind} from "./telegram-asset-authority.review.ts";
function guard(){
 if(Deno.env.get("PGHOST")!=="127.0.0.1"||Deno.env.get("PGDATABASE")!=="r5_lab"||Deno.env.get("PGUSER")!=="r5_lab"||Deno.env.get("PGPORT")!=="5432"||Deno.env.get("PGSERVICE")||Deno.env.get("PGSERVICEFILE")||Deno.env.get("PGHOSTADDR"))throw Error("Not isolated lab");
}
// All SQL expressions are fixed in the test; scalar values encoded as hex UTF-8, never SQL syntax.
const lit=(v:unknown)=>v===null?"null":"convert_from(decode('"+Array.from(new TextEncoder().encode(String(v)),b=>b.toString(16).padStart(2,"0")).join("")+"','hex'),'UTF8')";
async function sql(q:string,service=true){
 guard();
 const r=await new Deno.Command("psql",{args:["-X","-qAt","-v","ON_ERROR_STOP=1","-c",(service?"set role service_role; ":"")+q],stdout:"piped",stderr:"piped"}).output();
 if(!r.success)throw Error("Synthetic SQL failed");
 return new TextDecoder().decode(r.stdout).trim();
}


const P="r5_asset_order_review.";
const cast=(v:unknown,t:string)=>lit(v)+"::"+t;
const args=(values:unknown[],types:string[])=>values.map((v,n)=>cast(v,types[n])).join(",");
const types=["uuid","uuid","uuid","text","bigint","bigint","text","text","text","text","text"];
const call=(i:Intent,digest:string)=>P+"admit_telegram("+args([i.order,i.actor,i.session,i.telegramId,i.identityRevision,i.revision,i.action,i.kind,i.assetId,i.nonce,digest],types)+")";
const iso=(t:number)=>new Date(t*1000).toISOString();
async function reserve(i:Intent,digest:string,observedAt:number,target=i){
 guard();
 const values=args([i.nonce,i.order,i.actor,i.session,i.telegramId,i.identityRevision,i.revision,i.action,i.kind,i.assetId,digest,iso(i.issuedAt),iso(i.expiresAt),iso(observedAt)],["text","uuid","uuid","uuid","text","bigint","bigint","text","text","text","text","timestamptz","timestamptz","timestamptz"]);
 const script=["begin;","with x as (insert into "+P+"telegram_evidence(nonce,order_id,actor,session_id,telegram_id,identity_revision,order_revision,action,kind,asset_id,evidence_hash,issued_at,expires_at,observed_at) values("+values+") on conflict do nothing returning 1) select exists(select 1 from x) as inserted \\gset",
 "\\if :inserted","set local role service_role;","select "+call(target,digest)+" as accepted \\gset",
 "\\if :accepted","commit;","\\echo t","\\else","rollback;","\\echo f","\\endif","\\else","rollback;","\\echo f","\\endif"].join("\n")+"\n";
 const child=new Deno.Command("psql",{args:["-X","-qAt","-v","ON_ERROR_STOP=1"],stdin:"piped",stdout:"piped",stderr:"piped"}).spawn();
 const writer=child.stdin.getWriter();await writer.write(new TextEncoder().encode(script));await writer.close();
 const r=await child.output();if(!r.success)throw Error("Fixture SQL failed: "+new TextDecoder().decode(r.stderr));
 const out=new TextDecoder().decode(r.stdout).trim();if(out!=="t"&&out!=="f")throw Error("Unexpected response");return out==="t";
}
async function provision(kind:Kind="channel",assetId?:string,action:Intent["action"]="review_listing"){
 const f=await fixture(kind,{time:Math.floor(Date.now()/1000),assetId:assetId??(kind==="channel"||kind==="group"?"-"+String(1000000000000+crypto.getRandomValues(new Uint32Array(1))[0]):kind==="bot"?String(1000000000000+crypto.getRandomValues(new Uint32Array(1))[0]):"fixture-"+id()),action});
 const i=f.i;
 await sql("insert into auth.sessions(id,user_id) values("+args([i.session,i.actor],["uuid","uuid"])+");insert into "+P+"identities values("+args([i.session,i.actor,i.telegramId,i.identityRevision],["uuid","uuid","text","bigint"])+",true,clock_timestamp()+interval '10 minutes');insert into "+P+"orders(id,adapter,kind,asset_id,actor,session_id,revision,action,open,telegram_id,identity_revision) values("+args([i.order,"telegram",i.kind,i.assetId,i.actor,i.session,i.revision,i.action],["uuid","text","text","text","uuid","uuid","bigint","text"])+",true,"+args([i.telegramId,i.identityRevision],["text","bigint"])+")",false);
 let calls=0;f.ports.reserve=async(i,d,t)=>{calls++;return reserve(i,d,t)};
 const count=async()=>JSON.parse(await sql("select json_build_array((select count(*) from "+P+"telegram_evidence where order_id="+cast(i.order,"uuid")+"),(select count(*) from "+P+"telegram_receipts where order_id="+cast(i.order,"uuid")+"))::text",false)) as number[];
 return {...f,count,dispatches:()=>calls};
}
const same=(x:number[],v:string)=>assert(x.join(",")===v);
Deno.test("assembled Telegram evidence verifies all four native representations in real SQL once",async()=>{
 for(const kind of ["native_gift","channel","group","bot"] as const){const f=await provision(kind),r=await f.run();assert(r.accepted&&r.fixtureOnly&&!r.mayTransfer&&!r.maySign&&!r.mayBroadcast);same(await f.count(),"1,1");assert(!(await f.run()).accepted);same(await f.count(),"1,1")}
});
Deno.test("assembled Telegram SQL rejects substituted parent, order revision, action and adapter",async()=>{
 const f=await provision(),g=await provision("group");
 f.ports.reserve=(i,d,t)=>reserve(i,d,t,{...i,order:g.i.order});assert(!(await f.run()).accepted);same(await f.count(),"0,0");same(await g.count(),"0,0");
 f.ports.reserve=(i,d,t)=>reserve(i,d,t,{...i,revision:"2"});assert(!(await f.run()).accepted);
 f.ports.reserve=(i,d,t)=>reserve(i,d,t,{...i,action:"review_delivery"});assert(!(await f.run()).accepted);same(await f.count(),"0,0");
 // Actual NFT wrapper refuses this Telegram parent, irrespective of claimed NFT proof.
 const nft=P+"admit_nft_order("+args([f.i.order,f.i.actor,f.i.session,id(),id(),-239,"0:"+"a".repeat(64),"gift","0:"+"b".repeat(64),"0:"+"c".repeat(64),"7","d".repeat(64)],["uuid","uuid","uuid","uuid","uuid","integer","text","text","text","text","numeric","text"])+")";
 assert(await sql("select "+nft)==="f");
});
Deno.test("assembled Telegram SQL rejects identity revocation and closed parent after crypto verification",async()=>{
 const f=await provision(),original=f.ports.reserve;
 f.ports.reserve=async(i,d,t)=>{await sql("update "+P+"identities set active=false,revision=2 where session_id="+cast(i.session,"uuid"),false);return original(i,d,t)};
 assert(!(await f.run()).accepted);same(await f.count(),"0,0");
 const g=await provision(),next=g.ports.reserve;
 g.ports.reserve=async(i,d,t)=>{await sql("update "+P+"orders set open=false where id="+cast(i.order,"uuid"),false);return next(i,d,t)};
 assert(!(await g.run()).accepted);same(await g.count(),"0,0");
 const h=await provision(),last=h.ports.reserve;
 h.ports.reserve=async(i,d,t)=>{await sql("delete from auth.sessions where id="+cast(i.session,"uuid"),false);return last(i,d,t)};
 assert(!(await h.run()).accepted);same(await h.count(),"0,0");
});
Deno.test("assembled Telegram chat category collision rolls back entire evidence transaction",async()=>{
 const f=await provision("channel"),g=await provision("group",f.i.assetId);
 assert((await f.run()).accepted);assert(!(await g.run()).accepted);same(await f.count(),"1,1");same(await g.count(),"0,0");
});
Deno.test("assembled Telegram rejects forged observation before SQL and preserves private ACL",async()=>{
 const f=await provision("bot");f.replace([f.original[0],{...f.original[1],signature:new Uint8Array(64)}]);assert(!(await f.run()).accepted&&f.dispatches()===0);same(await f.count(),"0,0");
 for(const role of ["anon","authenticated","service_role"]){
  for(const table of ["identities","orders","telegram_evidence","telegram_receipts"])assert(await sql("select has_table_privilege("+lit(role)+","+lit(P+table)+",'INSERT') or has_table_privilege("+lit(role)+","+lit(P+table)+",'UPDATE') or has_table_privilege("+lit(role)+","+lit(P+table)+",'DELETE')",false)==="f");
  for(const signature of ["admit_telegram(uuid,uuid,uuid,text,bigint,bigint,text,text,text,text,text)","admit_nft_order(uuid,uuid,uuid,uuid,uuid,integer,text,text,text,text,numeric,text)"])assert(await sql("select has_function_privilege("+lit(role)+","+lit(P+signature)+",'EXECUTE')",false)===(role==="service_role"?"t":"f"));
 }
});
