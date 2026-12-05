import test from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync,writeFileSync,rmSync,symlinkSync,chmodSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {probeS09SupabaseSettlementSigner} from "./v3-mainnet-supabase-settlement-preflight.mjs";

const endpoint="https://qmvvlkierfiogituccbo.supabase.co/functions/v1/v3-mainnet-settlement-sign";
function setup(){
 const dir=mkdtempSync(join(tmpdir(),"s09-signer-preflight-"));
 const tokenFile=join(dir,"operator-token");
 writeFileSync(tokenFile,"x".repeat(64),{mode:0o600});
 return {dir,tokenFile};
}
function fakeSigner({released=false,broken=false}={}){
 let calls=0;
 const fetcher=async(url,options)=>{
  calls++;
  assert.equal(url,endpoint);
  assert.equal(options.method,"POST");
  assert.equal(options.redirect,"error");
  assert.equal(options.body,"{}");
  assert.match(options.headers.authorization,/^Bearer /);
  if(broken)return {status:200,json:async()=>({submission_accepted:true})};
  if(options.headers.authorization!=="Bearer "+"x".repeat(64))
   return {status:401,json:async()=>({success:false,error:"Unauthorized settlement operator"})};
  return released?
   {status:422,json:async()=>({success:false,error:"Unpinned S09 Mainnet settlement request"})}:
   {status:503,json:async()=>({success:false,error:"Mainnet settlement service not released"})};
 };
 return {fetcher,count:()=>calls};
}
test("S09 signer preflight checks locked production URL and private token file",async()=>{
 const {dir,tokenFile}=setup();
 try{
  for(const bad of [endpoint.replace("https:","http:"),endpoint+"?x=1",endpoint.replace("qmvvlkierfiogituccbo","other")])
   await assert.rejects(probeS09SupabaseSettlementSigner({endpoint:bad,tokenFile}),/not pinned/);
  const link=join(dir,"token-link");symlinkSync(tokenFile,link);
  await assert.rejects(probeS09SupabaseSettlementSigner({endpoint,tokenFile:link}),/Unsafe/);
  chmodSync(tokenFile,0o644);
  await assert.rejects(probeS09SupabaseSettlementSigner({endpoint,tokenFile}),/Unsafe/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test("S09 signer preflight recognizes both release states without valid settlement",async()=>{
 const {dir,tokenFile}=setup();
 try{
  for(const released of [false,true]){
   const fake=fakeSigner({released});
   const result=await probeS09SupabaseSettlementSigner({endpoint,tokenFile,fetcher:fake.fetcher});
   assert.deepEqual(result,{
    endpointReachable:true,unauthorizedRejected:true,operatorAuthenticated:true,
    releaseState:released?"enabled":"disabled",transactionSubmitted:false
   });
   assert.equal(fake.count(),2);
  }
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test("S09 signer preflight refuses misleading success and unexpected errors",async()=>{
 const {dir,tokenFile}=setup();
 try{
  await assert.rejects(probeS09SupabaseSettlementSigner({endpoint,tokenFile,fetcher:fakeSigner({broken:true}).fetcher}),/unexpected response shape/);
  await assert.rejects(probeS09SupabaseSettlementSigner({endpoint,tokenFile,fetcher:async()=>({status:401,json:async()=>({success:false,error:"Unauthorized settlement operator"})})}),/authenticated request has unexpected response/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
