import test from "node:test";
import assert from "node:assert/strict";
import {createOfficialDraftPostgresRepository,createOfficialDraftsAtomically,persistOfficialDraftEdits} from "../../supabase/functions/_shared/w04-official-draft-postgres.mjs";
const projectUrl="https://abcdefghijklmnopqrst.supabase.co";
const actor="11111111-1111-4111-8111-111111111111", sid="22222222-2222-4222-8222-222222222222";
const identity={kind:"username",nftItemAddress:"0:"+"a".repeat(64)},key="ton:nft:"+identity.nftItemAddress;
const evidence={identity,verificationRef:"verification",saleRightRef:"sale"};
const draft={source:"official",state:"draft",identity:{kind:"username",key},verificationRef:"verification",saleRightRef:"sale"};
function fixture({existing=false,ack,claims={},commit="COMMIT",errorAt,deny=false,principal=true}={}) {
  const calls=[],releases=[];
  const user={id:actor,is_anonymous:false};
  const auth={getUser:async token=>{assert.equal(token,"synthetic");return {data:{user}};},getClaims:async()=>({data:{claims:{iss:projectUrl+"/auth/v1",aud:"authenticated",amr:[{method:"totp",timestamp:Math.floor(Date.now()/1000)}],sub:actor,session_id:sid,aal:"aal2",role:"authenticated",is_anonymous:false,exp:Math.floor(Date.now()/1000)+600,...claims}}})};
  const db={async query(sql,params=[]){
    calls.push([sql,params]);
    if(errorAt&&sql.includes(errorAt))throw Error("fixture failure");
    if(sql.includes("FROM pg_catalog.pg_roles"))return {rows:[{value:principal}]};
    if(sql.includes(".authorize()"))return {rows:[{value:!deny}]};
    if(sql.includes(".snapshot("))return {rows:[{value:{verifiedEvidence:[evidence],currentRecords:existing?[{evidence,version:1,source:"official",state:"draft",identityValid:true,saleRightValid:true}]:[],blockedIdentities:[]}}]};
    if(sql.includes(".write_batch("))return {rows:[{value:ack??[{key,previousVersion:existing?1:0,version:existing?2:1}]}]};
    if(sql==="COMMIT")return {command:commit};
    return {rows:[]};
  },release(discard){releases.push(discard);}};
  const request=new Request("https://fixture.invalid",{headers:{authorization:"Bearer synthetic"}});
  return {repo:createOfficialDraftPostgresRepository({pool:{connect:async()=>db},auth,request,projectUrl}),calls,releases};
}
test("initial save uses DB evidence and commits only after acknowledgement",async()=>{
  const f=fixture();
  assert.deepEqual(await createOfficialDraftsAtomically([identity],f.repo),[{draft,version:1}]);
  assert.equal(f.calls[0][0],"BEGIN ISOLATION LEVEL READ COMMITTED");
  assert.equal(f.calls.at(-1)[0],"COMMIT");
  assert.deepEqual(f.releases,[false]);
  const setup=f.calls.find(([q])=>q.includes("set_config"));
  assert.equal(JSON.parse(setup[1][0]).sub,actor);
  const write=f.calls.find(([q])=>q.includes(".write_batch"));
  assert.deepEqual(JSON.parse(write[1][0]),[{draft,expectedVersion:0,version:1}]);
});
test("existing draft uses #76 port exact CAS",async()=>{
  const f=fixture({existing:true});
  assert.deepEqual(await persistOfficialDraftEdits([{draft,expectedVersion:1}],f.repo),[{draft,version:2}]);
  assert.equal(f.calls.at(-1)[0],"COMMIT");
});
test("wrong actor or unverified role fails before connection",async()=>{
  for(const claims of [{sub:sid},{role:"service_role"},{is_anonymous:true},{exp:0}]){
    const f=fixture({claims});await assert.rejects(createOfficialDraftsAtomically([identity],f.repo),/FORBIDDEN/);assert.equal(f.calls.length,0);
  }
});
test("bad ACK, DB error, existing initial record and denial all roll back",async()=>{
  for(const opts of [{ack:[]},{errorAt:".write_batch("},{existing:true},{deny:true}]){
    const f=fixture(opts);await assert.rejects(createOfficialDraftsAtomically([identity],f.repo));
    assert.equal(f.calls.at(-1)[0],"ROLLBACK");assert.equal(f.calls.some(([q])=>q==="COMMIT"),false);
  }
});
test("unknown COMMIT is never retried; connection discarded",async()=>{
  const f=fixture({commit:"ROLLBACK"});await assert.rejects(createOfficialDraftsAtomically([identity],f.repo),/COMMIT_UNKNOWN/);
  assert.deepEqual(f.releases,[true]);assert.equal(f.calls.filter(([q])=>q==="COMMIT").length,1);
});
test("duplicate within batch rejected before DB lease",async()=>{
  const f=fixture();await assert.rejects(createOfficialDraftsAtomically([identity,{...identity,kind:"gift"}],f.repo),/DUPLICATE/);assert.equal(f.calls.length,0);
});

test("superuser or wrong database principal rejected before claims binding",async()=>{
  const f=fixture({principal:false});await assert.rejects(createOfficialDraftsAtomically([identity],f.repo),/DB_PRINCIPAL/);
  assert.equal(f.calls.at(-1)[0],"ROLLBACK");assert.equal(f.calls.some(([q])=>q.includes("set_config")),false);
});
