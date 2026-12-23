import test from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {w04StagingTarget,w04ProofTarget} from "../../src/lib/w04-staging-target.mjs";
const projectRef="a".repeat(20),origin="https://staging.fixture.invalid",
  target={enabled:"true",projectRef,url:`https://${projectRef}.supabase.co`,origin,expectedOrigin:origin,key:"sb_publishable_fixture"};
test("W04 activation readiness: explicit Staging target and origin required, no production routing or private key",()=>{
 assert.deepEqual(w04StagingTarget(target),{url:target.url,key:target.key});
 for(const patch of [{enabled:"false"},{projectRef:undefined},{url:"https://other.supabase.co"},{origin:"https://other.fixture.invalid"},
 {origin:"http://localhost",expectedOrigin:"http://localhost"},{origin:"https://freegment.com",expectedOrigin:"https://freegment.com"},
 {origin:"https://ton-marketplace-cvj.pages.dev",expectedOrigin:"https://ton-marketplace-cvj.pages.dev"},{key:"sb_secret_fixture"},
 {key:"e30."+Buffer.from(JSON.stringify({role:"service_role"})).toString("base64url")+".sig"}])
  assert.equal(w04StagingTarget({...target,...patch}),null);
});

const admin="https://w04-staging-admin.pages.dev",capture="https://w04-staging-proof-capture.pages.dev";
const pinned={...target,origin:capture,expectedOrigin:capture};
const production="qmvvlkierfiogituccbo";
test("W04 business and capture origins are disjoint even for matching configuration",()=>{
 const approved={url:target.url,key:target.key};
 assert.deepEqual(w04StagingTarget({...target,origin:admin,expectedOrigin:admin}),approved);
 assert.deepEqual(w04ProofTarget(pinned),approved);
 for(const value of [capture,capture+".","https://sub.w04-staging-proof-capture.pages.dev",
  "https://www.freegment.com","https://freegment.com.","https://preview.ton-marketplace-cvj.pages.dev"]){
  assert.equal(w04StagingTarget({...target,origin:value,expectedOrigin:value}),null);
 }
 for(const value of [admin,origin,"https://freegment.com","https://ton-marketplace-cvj.pages.dev",
  "https://sub.w04-staging-proof-capture.pages.dev",capture+".invalid",capture+"@other.invalid",
  capture+".",capture+":443",capture+":8443",capture+"/",capture+"?next=/",capture+"#fragment",
  capture.replace("https:","http:"),undefined]){
  assert.equal(w04ProofTarget({...pinned,origin:value,expectedOrigin:value}),null);
  assert.equal(w04ProofTarget({...pinned,origin:value}),null);
  assert.equal(w04ProofTarget({...pinned,expectedOrigin:value}),null);
 }
});
test("W04 proof retains the same project and public-key checks as business routing",()=>{
 for(const patch of [{enabled:"false"},{projectRef:""},{projectRef:[projectRef]},
  {projectRef:production,url:"https://"+production+".supabase.co"},{url:target.url+".invalid"},
  {url:target.url+"/"},{url:target.url.replace("https:","http:")},{key:"sb_secret_fixture"},
  {key:"e30."+Buffer.from('{"role":"service_role"}').toString("base64url")+".sig"}]){
  assert.equal(w04ProofTarget({...pinned,...patch}),null);
  assert.equal(w04StagingTarget({...target,...patch}),null);
 }
});

test("W04 capture still requires native identity, fresh MFA and the original proof verifier",async t=>{
 // CI's offline job has no SDK or generated wallet module. Keep the actual adapter
 // and evidence checks, replacing only the two external dependencies for this test.
 const adapter=new URL("../../scripts/w04-activation/target-auth.mjs",import.meta.url);
 const evidence=new URL("./evidence.mjs",adapter);
 const stub="data:text/javascript,"+encodeURIComponent(`
  export const fixture={};
  export const createClient=(...args)=>fixture.create(...args);
  export const verifyActivationTonProof=(...args)=>fixture.rejectProof(...args);
 `);
 const {fixture}=await import(stub);
 const hooks=registerHooks({resolve(specifier,context,next){
  if((context.parentURL===adapter.href&&specifier==="@supabase/supabase-js")||
     (context.parentURL===evidence.href&&specifier==="./proof.generated.ts"))return {url:stub,shortCircuit:true};
  return next(specifier,context);
 }});
 let verify;
 try{({verifyTargetActivationEvidence:verify}=await import(adapter.href))}finally{hooks.deregister()}
 const now=Math.floor(Date.now()/1000),actor="00000000-0000-4000-8000-000000000001",sessionId=actor.slice(0,-1)+"2";
 const intent={scope:"W04_TARGET_ROOT_ACTIVATION",targetRef:projectRef,origin:capture,actor,sessionId,
  wallet:"0:"+"1".repeat(64),nonce:"2".repeat(64),permitId:"3".repeat(64),issuedAt:now-5,expiresAt:now+120};
 const request={targetRef:projectRef,url:target.url,publishableKey:target.key,origin:capture,token:"inert",intent,proof:{}};
 const claims={sub:actor,session_id:sessionId,role:"authenticated",aal:"aal2",is_anonymous:false,
  amr:[{method:"totp",timestamp:now}],exp:now+120};
 const calls=[];
 let current=claims,user,options;
 fixture.create=(url,key,config)=>{
  assert.equal(url,target.url);assert.equal(key,target.key);
  options=config;calls.push("client");
  return {auth:{
   async getUser(token){assert.equal(token,request.token);calls.push("user");return {data:{user:{id:actor,is_anonymous:false,...user}}}},
   async getClaims(token){assert.equal(token,request.token);calls.push("claims");return {data:{claims:current}}},
   async dispose(){calls.push("dispose")}
  }};
 };
 fixture.rejectProof=async(proof,domain)=>{
  assert.equal(proof,request.proof);assert.equal(domain,new URL(capture).hostname);
  calls.push("invalid proof");throw Error("INVALID_FIXTURE");
 };
 for(const patch of [{origin:admin,intent:{...intent,origin:admin}},{origin:admin},{intent:{...intent,origin:admin}},
  {intent:{...intent,targetRef:"b".repeat(20)}},{url:target.url+".invalid"},{intent:null}]){
  await assert.rejects(verify({...request,...patch}),/W04_ACTIVATION_TARGET_HOLD/);
 }
 assert.deepEqual(calls,[]);
 for(const {account,...patch} of [{account:{id:sessionId}},{account:{is_anonymous:true}},
  {sub:sessionId},{session_id:actor},{role:"anon"},{is_anonymous:true},{aal:"aal1"},
  {amr:[]},{amr:[{method:"totp",timestamp:now-360}]},{exp:now-1}]){
  user=account;current={...claims,...patch};
  await assert.rejects(verify(request),/W04_ACTIVATION_EVIDENCE_HOLD/);
  assert.deepEqual(calls.splice(0),["client","user","claims","dispose"]);
 }
 user=undefined;current=claims;
 await assert.rejects(verify(request),/W04_ACTIVATION_EVIDENCE_HOLD/);
 assert.deepEqual(calls,["client","user","claims","invalid proof","dispose"]);
 assert.deepEqual(options.auth,{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false});
 const transport=t.mock.method(globalThis,"fetch",async()=>{throw Error("REDIRECT_REJECTED")});
 await assert.rejects(options.global.fetch("https://other.invalid/auth/v1/user"),/W04_ACTIVATION_TARGET_HOLD/);
 await assert.rejects(options.global.fetch(target.url+"/rest/v1/user"),/W04_ACTIVATION_TARGET_HOLD/);
 await assert.rejects(options.global.fetch(new Request(target.url+"/auth/v1/user"),{redirect:"follow"}),/REDIRECT_REJECTED/);
 assert.equal(transport.mock.callCount(),1);
 assert.equal(transport.mock.calls[0].arguments[1].redirect,"error");
});
