import {trustedSdkVerifier,makeSdkVerifier} from "./sdk-auth.ts";
import {registerVerifiedLogin,closeThenLogout} from "./lifecycle.ts";
import {createRecoveryPage,fingerprintBinding} from "./recovery-page.ts";
const ok=(x:unknown,m:string)=>{if(!x)throw Error(m)};
const a="00000000-0000-4000-8000-000000000001",s="00000000-0000-4000-8000-000000000002";
const claims={sub:a,session_id:s,iss:"https://fixture.invalid/auth/v1",role:"authenticated",exp:1700000060,aud:"authenticated"};
const b={p_actor:a,p_session:s,p_id:"123",p_verified_at:"2023-11-14T22:13:00Z"};
const token="fixture.fixture.fixture",payload="offchain-test-v1:"+"a".repeat(64);
Deno.test("SDK verifier delegates to trusted getClaims and getUser using exact JWT",async()=>{
 const calls:string[]=[];
 const auth={getClaims:async(j:string)=>{calls.push("claims:"+j);return {data:{claims},error:null}},getUser:async(j:string)=>{calls.push("user:"+j);return {data:{user:{id:a}},error:null}}};
 ok((await trustedSdkVerifier(auth)(token))?.session_id===s,"trusted claims missing");
 ok(calls.join(",")==="claims:"+token+",user:"+token,"token mismatch");
 ok(await trustedSdkVerifier({...auth,getClaims:async()=>({data:null,error:true})})(token)===null,"invalid claims");
 ok(await trustedSdkVerifier({...auth,getUser:async()=>({data:{user:{id:s}},error:null})})(token)===null,"wrong authenticated user");
 let denied=false;try{makeSdkVerifier({environment:"production",projectUrl:"https://fixture.invalid",approvedStagingUrl:"https://fixture.invalid",publishableKey:"sb_publishable_fixture"})}catch{denied=true}ok(denied,"production adapter");
});
Deno.test("verified login registration and close-before-logout reject uncertain outcomes",async()=>{
 const calls:string[]=[];
 const p={resolveCurrentVerifiedIdentity:async()=>b,rpc:async(n:string,args:Record<string,unknown>)=>{ok(args.p_session===s,"scope");calls.push(n);return {data:true,error:null}},finishTelegramLogout:async()=>{calls.push("delete-exact-revision");return true}};
 ok(await registerVerifiedLogin(p),"register");
 ok(await closeThenLogout(p)==="closed","logout");
 ok(calls.join(",")==="r5_register_verified_wallet_session,r5_close_wallet_session,delete-exact-revision","order");
 ok(await closeThenLogout({...p,rpc:async()=>({data:false,error:null})})==="unconfirmed","false close");
 ok(calls.length===3,"unsafe identity removal");
});
Deno.test("journal survives reload without storing proof and recovery closes only original scope",async()=>{
 const m=new Map<string,string>(),journal={getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v)},removeItem:(k:string)=>{m.delete(k)}};
 let scope=await fingerprintBinding("synthetic A"),closed=0,issued=0;
 const p={currentScope:()=>scope,journal,issue:async()=>{issued++;return payload},connect:()=>({close(){}}),revoke:async()=>({success:true,code:"R5_REVOKED"}),closeWalletSession:async()=>{closed++;return {success:true,code:"R5_WALLET_SESSION_CLOSED"}},onState:()=>{}};
 const page=createRecoveryPage(p);await page.start();
 ok(issued===1&&page.state()==="connecting","start");
 ok(!JSON.stringify([...m]).includes(payload)&&!JSON.stringify([...m]).includes("synthetic A"),"sensitive journal");
 const reload=createRecoveryPage(p);
 ok(reload.state()==="recovery_required","restored state");
 let blocked=false;try{await reload.start()}catch{blocked=true}ok(blocked&&issued===1,"unsafe reconnect");
 const old=scope;scope=await fingerprintBinding("synthetic B");
 ok(!await reload.recover()&&closed===0,"cross-scope recovery");
 scope=old;ok(await reload.recover()&&closed===1&&reload.state()==="recovery_closed","close confirmation");
 ok(createRecoveryPage(p).state()==="recovery_closed","closed marker lost");
});
Deno.test("storage write failure blocks issuance; confirmed revoke clears journal",async()=>{
 let issued=0;const m=new Map<string,string>(),journal={getItem:(k:string)=>m.get(k)??null,setItem:(k:string,v:string)=>{m.set(k,v)},removeItem:(k:string)=>{m.delete(k)}};
 const scope=await fingerprintBinding("synthetic");
 const p={currentScope:()=>scope,journal,issue:async()=>{issued++;return payload},connect:()=>({close(){}}),revoke:async()=>({success:true,code:"R5_REVOKED"}),closeWalletSession:async()=>({success:false,code:"R5_UNAVAILABLE"}),onState:()=>{}};
 const bad=createRecoveryPage({...p,journal:{...journal,setItem:()=>{throw Error("storage unavailable")}}});
 try{await bad.start()}catch{/* expected */}ok(issued===0,"issue without marker");
 const page=createRecoveryPage(p);await page.start();ok(await page.disconnect()&&m.size===0,"ack did not clear");
});
