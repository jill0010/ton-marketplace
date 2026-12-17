import test from "node:test";
import assert from "node:assert/strict";
import {pages,features,canPause,featureEffective,parseMiniAppAdminState,validReason} from "./mini-app-admin-policy.mjs";
const raw=()=>({mode:"root",version:"a".repeat(32),updatedAt:"2026-12-18T00:00:00Z",pages:[...pages],features:Object.fromEntries(features.map(k=>[k,true])),recent:[]});
test("complete server state is validated and only approved projection fields survive",()=>{
 const x=raw();x.wallet="private";x.features.foreign=true;x.recent=[{id:"10",target:"feature:invite",created_at:x.updatedAt,reason:"CI pause only",actor:"private"}];
 const s=parseMiniAppAdminState(x);assert.equal(s.mode,"root");assert.equal(s.wallet,undefined);assert.equal(s.features.foreign,undefined);assert.equal(s.recent[0].actor,undefined);
 for(const bad of [{...x,mode:"open"},{...x,version:"forged"},{...x,pages:["assets","assets"]},{...x,features:{wallet:true}},{...x,recent:[{id:"1",target:"enable:public",created_at:x.updatedAt,reason:"CI bad"}]}])assert.throws(()=>parseMiniAppAdminState(bad));
});
test("only root pilot supports narrowing, not restoration, audience expansion, or last page removal",()=>{
 const s=parseMiniAppAdminState(raw());assert.equal(canPause(s,"all"),true);assert.equal(canPause(s,"feature:invite"),true);assert.equal(canPause(s,"page:assets"),true);
 for(const mode of ["disabled","verified","public"])assert.equal(canPause({...s,mode},"all"),false);
 assert.equal(canPause(s,"enable:public"),false);assert.equal(canPause({...s,pages:["assets"]},"page:assets"),false);assert.equal(canPause({...s,features:{...s.features,invite:false}},"feature:invite"),false);
});
test("wallet dependency is shown as blocked without modifying stored asset flag",()=>{
 const s=parseMiniAppAdminState(raw());s.features.wallet=false;assert.equal(featureEffective(s,"assets"),false);assert.equal(s.features.assets,true);assert.equal(featureEffective(s,"support"),true);assert.equal(featureEffective({...s,mode:"disabled"},"support"),false);
});
test("reasons must be nonempty and never include markup or URLs",()=>{
 assert.equal(validReason("暂停测试"),false);assert.equal(validReason("邀请模块验收暂停"),true);assert.equal(validReason("valid reason"),true);
 for(const x of ["https://example.test","abc<def>","test\nreason","a".repeat(301),null])assert.equal(validReason(x),false);
});
