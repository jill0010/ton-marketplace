import {adminNativeScope} from "../src/lib/admin-native-scope.ts";
import {createAdsMfaController} from "../src/lib/ads-mfa-controller.ts";
const actor="11111111-1111-4111-8111-111111111111",sid="22222222-2222-4222-8222-222222222222",other="33333333-3333-4333-8333-333333333333";
const at=1700000000000;
const session=(id=sid,aal="aal1",exp=at/1000+60)=>({user:{id:actor,is_anonymous:false},access_token:"x."+btoa(JSON.stringify({sub:actor,session_id:id,aal,exp})).replaceAll("=","")+".x"});
const ok=(v:unknown,m:string)=>{if(!v)throw Error(m)};
function deferred<T>(){let resolve!:(v:T)=>void;const promise=new Promise<T>(r=>resolve=r);return {promise,resolve}}
function fixture(){
 let current:unknown=session(),now=at,level:unknown="aal1",factors=()=>Promise.resolve([{id:"factor",label:"fixture"}]),verify=async()=>{},enroll=async()=>({id:"new",image:"data:image/svg+xml;base64,fixture"});
 let blocked=false;
 const gate=createAdsMfaController({exclusive:async(live,run)=>{if(blocked||!live())throw Error("synthetic lock denied");return run()},now:()=>now,session:async()=>current,assurance:async()=>level,factors:()=>factors(),verify:()=>verify(),enroll:()=>enroll()});
 gate.start();
 return {gate,block:()=>{blocked=true},set:(s:unknown,l:unknown)=>{current=s;level=l},clock:(n:number)=>{now=n},factorPort:(f:typeof factors)=>{factors=f},verifyPort:(v:typeof verify)=>{verify=v},enrollPort:(v:typeof enroll)=>{enroll=v}};
}
Deno.test("native scope rejects malformed, expired and anonymous claims",()=>{
 ok(adminNativeScope(session(),at),"valid fixture");
 for(const s of [null,session("bad"),session(sid,"aal3"),session(sid,"aal2",at/1000),{...session(),user:{id:actor,is_anonymous:true}},{...session(),user:{id:other,is_anonymous:false}}])ok(!adminNativeScope(s,at),"invalid scope accepted");
});
Deno.test("MFA ready requires both current token and assurance, then revokes on switch or expiry",async()=>{
 const f=fixture();f.set(session(sid,"aal2"),"aal2");await f.gate.inspect();ok(f.gate.getSnapshot().ready,"ready missing");
 f.gate.authEvent("SIGNED_IN",session(other,"aal2"));ok(!f.gate.getSnapshot().ready,"same actor different session retained");
 f.set(session(other,"aal1"),"aal2");await f.gate.inspect();ok(!f.gate.getSnapshot().ready,"mismatched assurance");
 f.set(session(other,"aal2"),"aal2");await f.gate.inspect();f.clock(at+60000);f.gate.tick();ok(!f.gate.getSnapshot().ready,"expired ready");
});
Deno.test("late factor read cannot restore data or clear busy in a new session",async()=>{
 const f=fixture(),d=deferred<{id:string;label:string}[]>(),started=deferred<void>();
 f.factorPort(()=>{started.resolve();return d.promise});const work=f.gate.inspect();await started.promise;
 f.set(session(other),"aal1");f.gate.authEvent("SIGNED_IN",session(other));f.factorPort(async()=>[{id:"second",label:"new"}]);await f.gate.inspect();d.resolve([{id:"old",label:"old"}]);await work;
 ok(f.gate.getSnapshot().factor==="second","stale factor");
});
Deno.test("late verify after logout cannot reopen MFA workspace",async()=>{
 const f=fixture(),d=deferred<void>(),started=deferred<void>();
 await f.gate.inspect();f.gate.setCode("123456");f.verifyPort(()=>{started.resolve();return d.promise});
 const work=f.gate.verify();await started.promise;f.set(null,null);f.gate.authEvent("SIGNED_OUT",null);d.resolve();await work;
 ok(!f.gate.getSnapshot().ready&&!f.gate.getSnapshot().code&&!f.gate.getSnapshot().factor,"old verification restored");
});
Deno.test("enrollment QR and pending verify are sealed on unmount",async()=>{
 const f=fixture(),d=deferred<{id:string;image:string}>(),started=deferred<void>();f.factorPort(async()=>[]);await f.gate.inspect();f.enrollPort(()=>{started.resolve();return d.promise});const work=f.gate.enroll();await started.promise;f.gate.stop();d.resolve({id:"old",image:"data:image/svg+xml;base64,fixture"});await work;ok(!f.gate.getSnapshot().qr&&!f.gate.getSnapshot().factor,"stale QR");
});
Deno.test("successful verification is bound to the original session",async()=>{
 const f=fixture();await f.gate.inspect();f.gate.setCode("123456");f.verifyPort(async()=>{f.set(session(sid,"aal2"),"aal2")});await f.gate.verify();ok(f.gate.getSnapshot().ready&&!f.gate.getSnapshot().code,"valid verification lost");
 f.gate.authEvent("TOKEN_REFRESHED",session(sid,"aal1"));ok(!f.gate.getSnapshot().ready,"downgrade retained");
});

Deno.test("remote MFA invalidation seals automatic reads and stale verification",async()=>{
 const f=fixture(),d=deferred<void>(),started=deferred<void>();
 await f.gate.inspect();f.gate.setCode("123456");f.verifyPort(()=>{started.resolve();return d.promise});
 const work=f.gate.verify();await started.promise;f.gate.invalidate();f.set(session(sid,"aal2"),"aal2");d.resolve();await work;
 ok(!f.gate.authEvent("TOKEN_REFRESHED",session(sid,"aal2")),"automatic recheck scheduled");
 await f.gate.inspect();ok(!f.gate.getSnapshot().ready,"old MFA gate reopened");
 await f.gate.inspect(true);ok(f.gate.getSnapshot().ready,"explicit fresh inspection rejected");
});
Deno.test("MFA mutation lock denial does not invoke SDK write",async()=>{
 const f=fixture();let writes=0;await f.gate.inspect();f.gate.setCode("123456");f.verifyPort(async()=>{writes++});f.block();await f.gate.verify();
 ok(writes===0&&!f.gate.getSnapshot().ready&&!f.gate.getSnapshot().code,"lock denial bypassed");
});

Deno.test("expired MFA session stays sealed after same-session token refresh",async()=>{
 const f=fixture();f.set(session(sid,"aal2"),"aal2");await f.gate.inspect();
 ok(f.gate.getSnapshot().ready,"initial ready missing");
 f.clock(at+60000);f.gate.tick();
 f.set(session(sid,"aal2",at/1000+180),"aal2");
 ok(!f.gate.authEvent("TOKEN_REFRESHED",session(sid,"aal2",at/1000+180)),"expiry caused automatic recheck");
 await f.gate.inspect();ok(!f.gate.getSnapshot().ready,"expired grant restored");
 await f.gate.inspect(true);ok(f.gate.getSnapshot().ready,"fresh explicit inspection failed");
});
