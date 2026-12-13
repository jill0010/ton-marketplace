// Conservative development-only CI routing. Unknown or mixed changes run full.
import {execFileSync} from "node:child_process";
import {readFileSync,appendFileSync} from "node:fs";
import assert from "node:assert/strict";
const allow=new Set([
 "src/pages/AdminCenterPage.tsx",
 "src/lib/language.tsx",
 "src/lib/language-context.ts",
 "src/lib/useLanguage.ts",
 "src/lib/public-language-pack.json",
 "scripts/check-public-language-pack.mjs",
 "supabase/operations/v4-admin-center-language.sql",
 "supabase/operations/v4-admin-center-language.test.sql",
 "supabase/operations/v4-admin-center.md",
]);
export function classify({eventName,ref,event,head,parent,paths}){
 if(eventName!=="push"||ref!=="refs/heads/feature/v4-unified")return "full";
 if(!event||event.created||event.deleted||event.forced||!/^([0-9a-f]{40})$/.test(event.before??"")||!/^([0-9a-f]{40})$/.test(event.after??"")||event.before!==parent||event.after!==head||!Array.isArray(paths)||!paths.length)return "full";
 return paths.every(p=>allow.has(p))?"focused":"full";
}
function selfTest(){
 const before="a".repeat(40),after="b".repeat(40);
 const x={eventName:"push",ref:"refs/heads/feature/v4-unified",event:{before,after},head:after,parent:before,paths:["src/pages/AdminCenterPage.tsx","supabase/operations/v4-admin-center-language.sql"]};
 assert.equal(classify(x),"focused");
 for(const file of ["contracts/marketplace/contracts/NFTAuctionV1.tolk","supabase/operations/v4-admin-center.sql","supabase/operations/v4-admin-center-business-bots.sql","src/lib/marketplaceV2.ts","supabase/functions/v4-ads/index.ts","package-lock.json",".github/workflows/contracts.yml", "scripts/ci-change-scope.mjs","src/pages/NewPage.tsx"])assert.equal(classify({...x,paths:[...x.paths,file]}),"full",file);
 for(const override of [{eventName:"workflow_dispatch"},{eventName:"pull_request"},{ref:"refs/heads/main"},{ref:"refs/heads/feature/v4-nft-auction"},{event:{...x.event,forced:true}},{event:{...x.event,created:true}},{parent:"c".repeat(40)},{head:"c".repeat(40)},{paths:[]},{paths:null}])assert.equal(classify({...x,...override}),"full");
 console.log("CI scope routing self-test passed");
}
selfTest();
if(!process.argv.includes("--self-test")){
 let mode="full";
 try{
  const event=JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH,"utf8"));
  const git=args=>execFileSync("git",args,{encoding:"utf8",maxBuffer:16*1024*1024});
  if(process.env.GITHUB_EVENT_NAME==="push"&&process.env.GITHUB_REF==="refs/heads/feature/v4-unified"&&/^[0-9a-f]{40}$/.test(event.before??"")&&/^[0-9a-f]{40}$/.test(event.after??"")){
   const head=git(["rev-parse","HEAD"]).trim();
   // Only a single, non-merge commit. Multi-commit or unavailable history fails closed.
   const parents=git(["show","-s","--format=%P","HEAD"]).trim().split(/\s+/);
   if(parents.length===1&&head===process.env.GITHUB_SHA&&event.before===parents[0]&&event.after===head){
    const paths=git(["diff","--name-only","--no-renames","-z",event.before,head,"--"]).split("\0").filter(Boolean);
    mode=classify({eventName:process.env.GITHUB_EVENT_NAME,ref:process.env.GITHUB_REF,event,head,parent:parents[0],paths});
   }
  }
 }catch{console.log("Unable to determine exact change scope; full suite retained.")}
 console.log("CI scope: "+mode);
 if(process.env.GITHUB_OUTPUT)appendFileSync(process.env.GITHUB_OUTPUT,"mode="+mode+"\n");
 if(process.env.GITHUB_STEP_SUMMARY)appendFileSync(process.env.GITHUB_STEP_SUMMARY,mode==="focused"?"### Focused development checks\nOnly reviewed admin UI/public language paths changed. Full chain/auction regressions are intentionally deferred; this is not release approval.\n":"### Full verification scope\nDefault safety behavior; no new scope-based test skips.\n");
}
