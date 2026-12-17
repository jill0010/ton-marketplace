import {adminNativeScope} from "../src/lib/admin-native-scope.ts";
import {sameAdminAuthority,sameAdminLoginOrigin,requireAdminContinuity,adminWalletCurrent,runBoundAdmin,runAdminWalletStep} from "../src/lib/admin-operation-scope.ts";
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

Deno.test("bound admin RPC uses refreshed same-session bearer and denies replacement",async()=>{
 const expected=scope(session())!,fresh=session(sid,"aal1",at/1000+180);let sent="";
 await runBoundAdmin(expected,async()=>fresh,()=>true,()=>at,async token=>{sent=token});
 assert(sent===fresh.access_token,"wrong bearer");
 for(const replacement of [session(other),session(sid,"aal2"),null]){
  let writes=0;await rejected(()=>runBoundAdmin(expected,async()=>replacement,()=>true,()=>at,async()=>{writes++}));assert(!writes,"replacement dispatched");
 }
});
Deno.test("bound admin RPC denies delayed result and error after revocation",async()=>{
 for(const error of [false,true]){
  let current=session();const expected=scope(current)!;let release!:()=>void,started!:()=>void;
  const ready=new Promise<void>(r=>started=r),wait=new Promise<void>(r=>release=r);
  const work=runBoundAdmin(expected,async()=>current,()=>true,()=>at,async()=>{started();await wait;if(error)throw Error("old");return true});
  await ready;current=session(other);release();await rejected(()=>work);
 }
});
const address="0:"+"a".repeat(64),nonce="b".repeat(64),text="synthetic identity-only fixture",expiry=new Date(at+60000).toISOString();
function walletFixture(){
 let current:unknown=session(),live=true,statusReads=0,signs=0,submits=0,challenges=0;
 const expected=scope(current)!;
 const d={expected,read:async()=>current,live:()=>live,now:()=>at,mode:"wallet" as const,address,allowExisting:false,
  status:async(_token:string)=>({mode:"wallet",verified:++statusReads>1,expires_at:expiry}),
  challenge:async(_token:string)=>{challenges++;return {nonce,text,wallet:address}},
  sign:async(_text:string)=>{signs++;return {synthetic:true}},
  submit:async(_token:string,_nonce:string,_result:unknown)=>{submits++;return {success:true}}};
 return {d,replace:()=>{current=session(other)},invalidate:()=>{live=false},counts:()=>[statusReads,challenges,signs,submits]};
}
Deno.test("wallet step completes only exact synthetic challenge and verified receipt",async()=>{
 const x=walletFixture();const r=await runAdminWalletStep(x.d);
 assert(r.verified&&x.counts().join(",")==="2,1,1,1","unexpected step sequence");
});
Deno.test("wallet step denies replaced session or wallet before requesting signature",async()=>{
 for(const mode of ["session","wallet"]){
  const x=walletFixture(),original=x.d.challenge;
  x.d.challenge=async token=>{const r=await original(token);if(mode==="session")x.replace();else x.invalidate();return r};
  await rejected(()=>runAdminWalletStep(x.d));assert(x.counts()[2]===0&&x.counts()[3]===0,"stale sign or submit");
 }
});
Deno.test("wallet step denies delayed signature submission after session or wallet replacement",async()=>{
 for(const mode of ["session","wallet"]){
  const x=walletFixture(),original=x.d.sign;
  x.d.sign=async value=>{const r=await original(value);if(mode==="session")x.replace();else x.invalidate();return r};
  await rejected(()=>runAdminWalletStep(x.d));assert(x.counts()[2]===1&&x.counts()[3]===0,"stale receipt submitted");
 }
});
Deno.test("wallet step denies changed mode, wrong wallet or expired receipt",async()=>{
 for(const mode of ["mode","wallet","expired"]){
  const x=walletFixture();
  if(mode==="mode")x.d.status=async()=>({mode:"observe",verified:false,expires_at:expiry});
  if(mode==="wallet")x.d.challenge=async()=>({nonce,text,wallet:"0:"+"c".repeat(64)});
  if(mode==="expired")x.d.status=async()=>({mode:"wallet",verified:true,expires_at:new Date(at).toISOString()});
  await rejected(()=>runAdminWalletStep(x.d));
  if(mode!=="expired")assert(x.counts()[2]===0,"invalid challenge signed");
 }
});
