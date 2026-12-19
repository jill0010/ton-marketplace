import {createWalletAuthScope} from "../src/lib/wallet-auth-scope.ts";
const at=1700000000000,actor="11111111-1111-4111-8111-111111111111",sid="22222222-2222-4222-8222-222222222222",other="33333333-3333-4333-8333-333333333333";
const session=(id=sid,exp=at/1000+60,anon=true,aal="aal1")=>({user:{id:actor,is_anonymous:anon},access_token:"x."+btoa(JSON.stringify({sub:actor,session_id:id,aal,exp})).replaceAll("=","")+".x"});
const check=(x:unknown,m:string)=>{if(!x)throw Error(m)};
Deno.test("wallet Auth scope keeps same-session refresh but denies same actor replacement",()=>{
 let n=0;const s=createWalletAuthScope(()=>at,()=>{n++});s.event("INITIAL_SESSION",session());
 const old=s.capture(session(),s.epoch());s.event("TOKEN_REFRESHED",session(sid,at/1000+180));check(s.current(old)&&n===0,"same scope lost");
 s.event("SIGNED_IN",session(other));check(!s.current(old)&&n===1,"old scope retained");
});
Deno.test("wallet Auth scope expiry, role changes and logout invalidate pending results",()=>{
 let now=at,n=0;const s=createWalletAuthScope(()=>now,()=>{n++});
 let old=s.capture(session(),s.epoch());now=at+60000;s.tick();check(!s.current(old)&&n===1,"expiry retained");
 s.event("TOKEN_REFRESHED",session(sid,at/1000+180));check(!s.current(old),"expired attempt reopened");
 old=s.capture(session(sid,at/1000+180),s.epoch());s.event("SIGNED_IN",session(sid,at/1000+180,false));check(!s.current(old)&&n===2,"formal role crossed");
 s.event("SIGNED_IN",session(other,at/1000+180));old=s.capture(session(other,at/1000+180),s.epoch());s.event("SIGNED_OUT",null);check(!s.current(old)&&n===3,"logout retained");
});
Deno.test("wallet Auth scope refuses delayed session capture from invalidated generation",()=>{
 const s=createWalletAuthScope(()=>at,()=>{}),epoch=s.epoch();s.event("SIGNED_OUT",null);
 let denied=false;try{s.capture(session(),epoch)}catch{denied=true}check(denied,"stale capture accepted");
});
