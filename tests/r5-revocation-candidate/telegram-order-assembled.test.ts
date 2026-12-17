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
// Actual repository start/claim/finish SQL plus the reviewed lifecycle wrapper.
async function oauth(actor:string,session:string){
 const pair=args([actor,session],["uuid","uuid"]),state=id().replaceAll("-","")+"A".repeat(11);
 const binding=pair+","+lit(state);
 assert(await sql("select public.r5_oauth_start("+binding+",repeat('B',43),repeat('C',43))")==="t");
 assert(await sql("select count(*) from public.v4_telegram_login_claim("+binding+")")==="1");
 assert(await sql("select public.r5_oauth_finish_profile("+binding+",'12345','synthetic-subject',null,null,null)")==="t");
 const revision=await sql("select (extract(epoch from verified_at)*1000000)::bigint::text from public.r5_lookup_live_identity("+pair+")");
 assert(/^[1-9][0-9]{0,18}$/.test(revision));return revision;
}
async function provision(kind:Kind="channel",assetId?:string,action:Intent["action"]="review_listing",predate=false){
 const actor=id(),session=id();
 await sql("insert into auth.sessions(id,user_id) values("+args([session,actor],["uuid","uuid"])+")",false);
 const identityRevision=await oauth(actor,session);
 // The proof format carries integer seconds; never floor the identity's
 // microsecond timestamp into a pre-identity proof issuance. Wait for the
 // next representable database second (bounded to one second, no write retry).
 const revisionMicros=BigInt(identityRevision);
 const earliest=(revisionMicros+999999n)/1000000n;
 await sql("select pg_sleep(least(1,greatest(0,"+earliest.toString()+"-extract(epoch from clock_timestamp()))))",false);
 const time=Number(await sql("select floor(extract(epoch from clock_timestamp()))::bigint::text",false));
 if(!Number.isSafeInteger(time)||BigInt(time)<earliest)throw Error("Fixture database clock did not reach identity issuance boundary");
 const issuedAt=predate?Number(revisionMicros/1000000n)-1:time;
 const f=await fixture(kind,{actor,session,identityRevision,time,issuedAt,assetId:assetId??(kind==="channel"||kind==="group"?"-"+String(1000000000000+crypto.getRandomValues(new Uint32Array(1))[0]):kind==="bot"?String(1000000000000+crypto.getRandomValues(new Uint32Array(1))[0]):"fixture-"+id()),action});
 const i=f.i;
 await sql("insert into "+P+"orders(id,adapter,kind,asset_id,actor,session_id,revision,action,open,telegram_id,identity_revision) values("+args([i.order,"telegram",i.kind,i.assetId,i.actor,i.session,i.revision,i.action],["uuid","text","text","text","uuid","uuid","bigint","text"])+",true,"+args([i.telegramId,i.identityRevision],["text","bigint"])+")",false);
 f.ports.authority=async()=>{
  const row=await sql("select json_build_object('actor',actor,'session',session_id,'telegramId',telegram_id,'identityRevision',(extract(epoch from verified_at)*1000000)::bigint::text)::text from public.r5_lookup_live_identity("+args([i.actor,i.session],["uuid","uuid"])+")");
  // Fixture type originally infers non-null; fail closed on missing identity.
  if(!row)throw Error("OAuth identity missing");
  return JSON.parse(row) as {actor:string;session:string;telegramId:string;identityRevision:string};
 };
 let calls=0,completed=0;f.ports.reserve=async(i,d,t)=>{calls++;const accepted=await reserve(i,d,t);completed++;return accepted};
 const count=async()=>JSON.parse(await sql("select json_build_array((select count(*) from "+P+"telegram_evidence where order_id="+cast(i.order,"uuid")+"),(select count(*) from "+P+"telegram_receipts where order_id="+cast(i.order,"uuid")+"))::text",false)) as number[];
 return {...f,count,dispatches:()=>calls,completed:()=>completed};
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
 f.ports.reserve=async(i,d,t)=>{assert(await sql("select public.r5_oauth_logout("+args([i.actor,i.session,i.telegramId],["uuid","uuid","text"])+",(select verified_at from public.r5_lookup_live_identity("+args([i.actor,i.session],["uuid","uuid"])+")))")==="t");return original(i,d,t)};
 assert(!(await f.run()).accepted&&f.completed()===1);same(await f.count(),"0,0");
 const g=await provision(),next=g.ports.reserve;
 g.ports.reserve=async(i,d,t)=>{await sql("update "+P+"orders set open=false where id="+cast(i.order,"uuid"),false);return next(i,d,t)};
 assert(!(await g.run()).accepted&&g.completed()===1);same(await g.count(),"0,0");
 const h=await provision(),last=h.ports.reserve;
 h.ports.reserve=async(i,d,t)=>{await sql("delete from auth.sessions where id="+cast(i.session,"uuid"),false);return last(i,d,t)};
 assert(!(await h.run()).accepted&&h.completed()===1);same(await h.count(),"0,0");
});
Deno.test("assembled Telegram chat category collision rolls back entire evidence transaction",async()=>{
 const f=await provision("channel"),g=await provision("group",f.i.assetId);
 assert((await f.run()).accepted);assert(!(await g.run()).accepted);same(await f.count(),"1,1");same(await g.count(),"0,0");
});
Deno.test("assembled Telegram rejects forged observation before SQL and preserves private ACL",async()=>{
 const f=await provision("bot");f.replace([f.original[0],{...f.original[1],signature:new Uint8Array(64)}]);assert(!(await f.run()).accepted&&f.dispatches()===0);same(await f.count(),"0,0");
 for(const role of ["anon","authenticated","service_role"]){
  for(const table of ["orders","telegram_evidence","telegram_receipts"])assert(await sql("select has_table_privilege("+lit(role)+","+lit(P+table)+",'INSERT') or has_table_privilege("+lit(role)+","+lit(P+table)+",'UPDATE') or has_table_privilege("+lit(role)+","+lit(P+table)+",'DELETE')",false)==="f");
  for(const signature of ["admit_telegram(uuid,uuid,uuid,text,bigint,bigint,text,text,text,text,text)","admit_nft_order(uuid,uuid,uuid,uuid,uuid,integer,text,text,text,text,numeric,text)"])assert(await sql("select has_function_privilege("+lit(role)+","+lit(P+signature)+",'EXECUTE')",false)===(role==="service_role"?"t":"f"));
 }
});

Deno.test("assembled actual OAuth identity expires or changes revision before SQL; closed guard cannot authorize",async()=>{
 for(const mode of ["expiry","revision","guard"]){
  const f=await provision(),original=f.ports.reserve;
  f.ports.reserve=async(i,d,t)=>{
   const sid=cast(i.session,"uuid");
   if(mode==="expiry")await sql("update public.v4_telegram_identities set expires_at=clock_timestamp()-interval '1 second' where session_id="+sid,false);
   else if(mode==="revision")await sql("update public.v4_telegram_identities set verified_at=verified_at+interval '1 microsecond' where session_id="+sid,false);
   else await sql("update v4_channel_admin_private.r5_session_guard set closed_at=clock_timestamp() where session_id="+sid,false);
   return original(i,d,t);
  };
  assert(!(await f.run()).accepted&&f.completed()===1);same(await f.count(),"0,0");
 }
});

Deno.test("assembled signed pre-identity evidence is rejected by actual SQL without tolerance",async()=>{
 const f=await provision("channel",undefined,"review_listing",true);
 assert(BigInt(f.i.issuedAt)*1000000n<BigInt(f.i.identityRevision));
 const r=await f.run();
 assert(!r.accepted&&f.dispatches()===1&&f.completed()===1);
 same(await f.count(),"0,0");
});
