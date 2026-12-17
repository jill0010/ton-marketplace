import {adminNativeScope} from "../src/lib/admin-native-scope.ts";
import {sameAdminAuthority,sameAdminLoginOrigin,requireAdminContinuity,adminWalletCurrent} from "../src/lib/admin-operation-scope.ts";
const actor="11111111-1111-4111-8111-111111111111",sid="22222222-2222-4222-8222-222222222222",other="33333333-3333-4333-8333-333333333333",at=1700000000000;
const session=(id=sid,aal="aal1",exp=at/1000+60,user=actor)=>({user:{id:user,is_anonymous:false},access_token:"x."+btoa(JSON.stringify({sub:user,session_id:id,aal,exp})).replaceAll("=","")+".x"});
const scope=(s:unknown)=>adminNativeScope(s,at);
const assert=(v:unknown,m:string)=>{if(!v)throw Error(m)};
async function rejected(f:()=>Promise<unknown>){let bad=false;try{await f()}catch{bad=true}assert(bad,"stale operation accepted")}
Deno.test("admin origin permits exact valid scope or two absent sessions only",()=>{
 assert(sameAdminLoginOrigin(null,null,at),"fresh login blocked");
 assert(sameAdminLoginOrigin(session(),session(sid,"aal1",at/1000+120),at),"same session refresh blocked");
 for(const s of [null,session(other),session(sid,"aal2"),session(sid,"aal1",at/1000),session(sid,"aal1",at/1000+60,other),{access_token:"bad"}])assert(!sameAdminLoginOrigin(session(),s,at),"changed session accepted");
 assert(!sameAdminLoginOrigin({access_token:"bad"},{access_token:"bad"},at),"invalid session accepted");
});
Deno.test("admin confirmation rejects late results after generation changes",async()=>{
 let live=true,release!:(s:unknown)=>void;const wait=new Promise<unknown>(r=>release=r);
 const work=requireAdminContinuity(scope(session())!,()=>wait,()=>live,()=>at);live=false;release(session());await rejected(()=>work);
});
Deno.test("admin confirmation rejects same actor different session or lower assurance",async()=>{
 const before=scope(session(sid,"aal2"))!;
 for(const next of [session(other,"aal2"),session(sid,"aal1"),null])await rejected(()=>requireAdminContinuity(before,async()=>next,()=>true,()=>at));
 assert(sameAdminAuthority(before,await requireAdminContinuity(before,async()=>session(sid,"aal2",at/1000+120),()=>true,()=>at)),"refresh failed");
});
Deno.test("admin wallet continuity rejects disconnect and network or address switch",()=>{
 const address="0:"+"a".repeat(64);assert(adminWalletCurrent({address,chain:"-239"},address),"valid wallet");
 for(const a of [null,{address,chain:"-3"},{address:"0:"+"b".repeat(64),chain:"-239"}])assert(!adminWalletCurrent(a,address),"wallet changed");
});
Deno.test("expired native session cannot confirm old operation",async()=>{
 await rejected(()=>requireAdminContinuity(scope(session())!,async()=>session(),()=>true,()=>at+60000));
});
