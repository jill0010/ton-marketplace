// Disposable CI PostgreSQL only, using existing loopback psql harness.
// No production endpoint, secrets, network fetch, payment or transaction payload.
import {setup,assert,raw,id} from "./listing-evidence.fixture.ts";
import type {ListingIntent} from "./listing-evidence.review.ts";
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

const P="r5_listing_review.";
type Rows=Readonly<{proof:Readonly<Record<string,unknown>>;observation:Readonly<Record<string,unknown>>}>;
const proofColumns=["id","request_id","actor","session_id","network","wallet","kind","item","collection","item_index","terms_hash","verified_at","expires_at"];
const proofTypes=["uuid","uuid","uuid","uuid","integer","text","text","text","text","numeric","text","timestamptz","timestamptz"];
const obsColumns=["id","proof_id","network","owner_wallet","kind","item","collection","item_index","observed_at","evidence_hash","collection_verified","ownership_verified"];
const obsTypes=["uuid","uuid","integer","text","text","text","text","numeric","timestamptz","text","boolean","boolean"];
function insert(table:string,columns:string[],types:string[],row:Readonly<Record<string,unknown>>){
 if(Object.keys(row).length!==columns.length||columns.some(k=>!Object.hasOwn(row,k)))throw Error("Unexpected evidence shape");
 return "with i as (insert into "+P+table+"("+columns.join(",")+") values("+columns.map((k,n)=>lit(row[k])+"::"+types[n]).join(",")+") on conflict do nothing returning 1) select exists(select 1 from i) as inserted";
}
function admitCall(i:ListingIntent){
 return "r5_asset_order_review.admit_nft_order(" +[i.request,i.actor,i.session,i.proofId,i.observationId,i.network,i.wallet,i.kind,i.item,i.collection,i.index,i.termsHash].map((v,n)=>lit(v)+"::"+["uuid","uuid","uuid","uuid","uuid","integer","text","text","text","text","numeric","text"][n]).join(",")+")";
}
async function assemble(rows:Rows,i:ListingIntent){
 guard();
 // Owner is a fixture-only verified-row writer, NOT the runtime application role.
 // Keep both inserts and actual service-role admission in one transaction.
 // Any denial rolls back the entire transaction; no automatic retry.
 const script=["begin;",insert("proofs",proofColumns,proofTypes,rows.proof)+" \\gset",
 "\\if :inserted",insert("observations",obsColumns,obsTypes,rows.observation)+" \\gset",
 "\\if :inserted","set local role service_role;","select "+admitCall(i)+" as accepted \\gset",
 "\\if :accepted","commit;","\\echo t","\\else","rollback;","\\echo f","\\endif",
 "\\else","rollback;","\\echo f","\\endif","\\else","rollback;","\\echo f","\\endif"].join("\n")+"\n";
 const child=new Deno.Command("psql",{args:["-X","-qAt","-v","ON_ERROR_STOP=1"],stdin:"piped",stdout:"piped",stderr:"piped"}).spawn();
 const writer=child.stdin.getWriter();await writer.write(new TextEncoder().encode(script));await writer.close();
 const r=await child.output();if(!r.success)throw Error("Fixture assembly SQL failure: "+new TextDecoder().decode(r.stderr));
 const out=new TextDecoder().decode(r.stdout).trim();if(out!=="t"&&out!=="f")throw Error("Unexpected SQL response");
 return out==="t";
}
async function fixture(kind:ListingIntent["kind"]="username",index="7",item=raw("b").slice(0,2)+id().replaceAll("-","")+id().replaceAll("-","")){
 const f=await setup(kind,kind==="phone_number"?"V5":"V4",{time:Math.floor(Date.now()/1000),index,item});
 const i=f.intent;
 await sql("insert into auth.sessions(id,user_id) values("+lit(i.session)+"::uuid,"+lit(i.actor)+"::uuid)",false);
 await sql("insert into r5_asset_order_review.orders(id,adapter,kind,asset_id,actor,session_id,revision,action,open,wallet,collection,item_index,terms_hash) values("+[i.request,"nft",i.kind,i.item,i.actor,i.session].map((v,n)=>lit(v)+"::"+["uuid","text","text","text","uuid","uuid"][n]).join(",")+",1,'review_listing',true,"+[i.wallet,i.collection,i.index,i.termsHash].map((v,n)=>lit(v)+"::"+["text","text","numeric","text"][n]).join(",")+")",false);
 let calls=0;
 f.ports.admit=async rows=>{calls++;return assemble(rows,i)};
 const count=async()=>JSON.parse(await sql("select json_build_array((select count(*) from "+P+"proofs where request_id="+lit(i.request)+"::uuid),(select count(*) from "+P+"observations where proof_id="+lit(i.proofId)+"::uuid),(select count(*) from "+P+"admissions where request_id="+lit(i.request)+"::uuid))::text",false)) as number[];
 const exact=()=>sql("select item_index::text from "+P+"admissions where request_id="+lit(i.request)+"::uuid",false);
 return {...f,count,exact,dispatches:()=>calls};
}
const same=(v:number[],expected:string)=>assert(v.join(",")===expected);
Deno.test("assembled signed NFT evidence reaches real SQL once with exact uint256 text",async()=>{
 for(const [kind,index] of [["username","9007199254740993"],["phone_number","18446744073709551616"],["gift",((1n<<256n)-1n).toString()]] as const){
  const f=await fixture(kind,index),r=await f.run();assert(r.accepted&&r.fixtureOnly&&!r.maySign&&!r.mayBroadcast);
  same(await f.count(),"1,1,1");assert(await f.exact()===index);
  assert(!(await f.run()).accepted);same(await f.count(),"1,1,1");assert(f.dispatches()===2);
 }
});
Deno.test("assembled signed evidence rejects same physical asset across classes and rolls back rows",async()=>{
 const f=await fixture();assert((await f.run()).accepted);
 const g=await fixture("gift","7",f.intent.item);assert(!(await g.run()).accepted&&g.dispatches()===1);
 same(await f.count(),"1,1,1");same(await g.count(),"0,0,0");
});
Deno.test("assembled native revoke between crypto check and SQL denies and rolls back evidence",async()=>{
 const f=await fixture();const original=f.ports.admit;
 f.ports.admit=async rows=>{await sql("delete from auth.sessions where id="+lit(f.intent.session)+"::uuid",false);return original(rows)};
 assert(!(await f.run()).accepted&&f.dispatches()===1);same(await f.count(),"0,0,0");
});
Deno.test("assembled rejects forged signature before SQL and fractional or overflowing SQL index",async()=>{
 const f=await fixture();f.replace([f.reports[0],{...f.reports[1],signature:new Uint8Array(64)}]);
 assert(!(await f.run()).accepted&&f.dispatches()===0);same(await f.count(),"0,0,0");
 // Actual table CHECK, not just JS validation. Rollback-only direct synthetic inserts.
 const p=f.intent;
 for(const value of ["1.5","-1",(1n<<256n).toString(),"NaN","Infinity"]){
  const check="do $$begin begin insert into "+P+"proofs(id,request_id,actor,session_id,network,wallet,kind,item,collection,item_index,terms_hash,verified_at,expires_at) values("+[p.proofId,p.request,p.actor,p.session,p.network,p.wallet,p.kind,p.item,p.collection,value,p.termsHash].map((v,n)=>lit(v)+"::"+["uuid","uuid","uuid","uuid","integer","text","text","text","text","numeric","text"][n]).join(",")+",clock_timestamp(),clock_timestamp()+interval '1 minute');raise exception 'invalid index accepted';exception when check_violation then null;end;end$$";
  await sql(check,false);
 }
 same(await f.count(),"0,0,0");
});

Deno.test("assembled NFT order wrapper permits only signed first-listing parent and denies Telegram adapter",async()=>{
 for(const kind of ["username","phone_number","gift"] as const){
  const f=await fixture(kind,"7");assert((await f.run()).accepted);same(await f.count(),"1,1,1");
  const g=await fixture(kind,"7");await sql("update r5_asset_order_review.orders set action='review_delivery',revision=2 where id="+lit(g.intent.request)+"::uuid",false);
  assert(!(await g.run()).accepted);same(await g.count(),"0,0,0");
  const i=f.intent,other=id(),digest="a".repeat(64);
  const call="r5_asset_order_review.admit_telegram("+[i.request,i.actor,i.session,"12345","1","1","review_listing","channel","-100123456789",other.replaceAll("-","")+other.replaceAll("-",""),digest].map((v,n)=>lit(v)+"::"+["uuid","uuid","uuid","text","bigint","bigint","text","text","text","text","text"][n]).join(",")+")";
  assert(await sql("select "+call)==="f");
 }
});

Deno.test("assembled NFT denies direct primitive grant and absent parent without consuming signed evidence",async()=>{
 const sig="r5_listing_review.admit(uuid,uuid,uuid,uuid,uuid,integer,text,text,text,text,numeric,text)";
 for(const role of ["anon","authenticated","service_role"]){
  assert(await sql("select has_function_privilege("+lit(role)+","+lit(sig)+",'EXECUTE')",false)==="f");
  assert(await sql("select has_schema_privilege("+lit(role)+",'r5_listing_review','USAGE')",false)==="f");
 }
 const f=await fixture();
 await sql("delete from r5_asset_order_review.orders where id="+lit(f.intent.request)+"::uuid",false);
 assert(!(await f.run()).accepted&&f.dispatches()===1);same(await f.count(),"0,0,0");
});
