import {runBoundAnonymous} from "../src/lib/anonymous-operation-scope.ts";
const at=1700000000000,actor="11111111-1111-4111-8111-111111111111",sid="22222222-2222-4222-8222-222222222222",other="33333333-3333-4333-8333-333333333333";
const session=(id=sid,expires=at/1000+60,anon=true,aal="aal1")=>({user:{id:actor,is_anonymous:anon},access_token:"x."+btoa(JSON.stringify({sub:actor,session_id:id,exp:expires,aal})).replaceAll("=","")+".x"});
const check=(v:unknown,m:string)=>{if(!v)throw Error(m)};
async function denied(fn:()=>Promise<unknown>){let failure=false;try{await fn()}catch{failure=true}check(failure,"unexpected result")}
Deno.test("Scoped anonymous operation refuses replacement before dispatch",async()=>{
 let writes=0;await denied(()=>runBoundAnonymous(session(),async()=>session(other),()=>true,()=>at,async()=>{writes++;return true}));check(writes===0,"replacement dispatched");
});
Deno.test("Scoped anonymous operation uses exact checked same-session refreshed bearer",async()=>{
 const before=session(),fresh=session(sid,at/1000+180);let sent="";
 const result=await runBoundAnonymous(before,async()=>fresh,()=>true,()=>at,async token=>{sent=token;return "synthetic"});
 check(result==="synthetic"&&sent===fresh.access_token&&sent!==before.access_token,"wrong bearer");
});
Deno.test("Scoped anonymous operation rejects delayed response after replacement or local cancellation",async()=>{
 for(const changed of ["session","generation"]){
  let latest=session(),live=true,release!:(v:string)=>void,started!:()=>void;
  const ready=new Promise<void>(r=>started=r);
  const work=runBoundAnonymous(latest,async()=>latest,()=>live,()=>at,()=>{started();return new Promise<string>(r=>release=r)});
  await ready;if(changed==="session")latest=session(other);else live=false;release("old");await denied(()=>work);
 }
});
Deno.test("Scoped anonymous operation refuses expired, formal and changed AAL sessions",async()=>{
 for(const invalid of [session(sid,at/1000),session(sid,at/1000+60,false),session(sid,at/1000+60,true,"aal2")]){
  let writes=0;await denied(()=>runBoundAnonymous(session(),async()=>invalid,()=>true,()=>at,async()=>{writes++}));check(writes===0,"invalid session dispatched");
 }
});
