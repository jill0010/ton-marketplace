import test from "node:test";
import assert from "node:assert/strict";
import {pages,features,canPause,featureEffective,parseMiniAppAdminState,validReason,parseMiniAppMetrics,metricEvents} from "./mini-app-admin-policy.mjs";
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

test("metrics projection is fixed and rejects forged dates, event keys and counts",()=>{
 const raw={enabled:true,from:"2026-12-12",through:"2026-12-18",counts:{page_read:"2",share_eligible:"1"}};
 const x=parseMiniAppMetrics({...raw,telegram_id:"private"});
 assert.equal(x.counts.page_read,"2");assert.equal(x.counts.search,"0");assert.equal(x.telegram_id,undefined);
 assert.equal(Object.keys(x.counts).length,metricEvents.length);
 for(const bad of [{...raw,from:"2026-02-30"},{...raw,through:"2026-12-19"},{...raw,counts:{secret:"1"}},{...raw,counts:{page_read:"0"}},{...raw,counts:{page_read:2}},{...raw,counts:{page_read:"7000000000001"}}])assert.throws(()=>parseMiniAppMetrics(bad));
});
