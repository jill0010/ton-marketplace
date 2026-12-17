import {readOnlyAdminHttp} from "./admin-read-only.ts";
const assert=(v:unknown,m:string)=>{if(!v)throw Error(m)};
const req=(origin="http://localhost:5173",token="Bearer synthetic.token")=>new Request("http://fixture.invalid",{method:"POST",headers:{origin,authorization:token}});
function fixture(){
 const calls:string[]=[];let allowed=true,bound=true,nft="synthetic-item",escrowId="7";
 const ports={
  authorize:async(token:string)=>{calls.push("authorize");assert(token==="synthetic.token","wrong token");return allowed},
  binding:()=>{calls.push("binding");return bound?{id:"synthetic"}:null},
  snapshot:async(_b:{id:string})=>{calls.push("snapshot");return {purchase:1}},
  canonicalItem:(item:string)=>{if(!["synthetic-item","other-item"].includes(item))throw Error("bad item");return item},
  custody:async(_b:{id:string},_item:string)=>{calls.push("custody");return {record:{escrowId,status:9,productId:"0",seller:"synthetic-seller",nft,custodyVerified:true,returnEligible:true},quarantinedSeller:null,observedEscrowId:"7"}}
 };
 return {ports,calls,deny:()=>{allowed=false},unbind:()=>{bound=false},mismatch:()=>{nft="other-item"},wrongId:()=>{escrowId="8"}};
}
Deno.test("admin HTTP rejects all prepare actions before any observation or identity port",async()=>{
 for(const action of ["v4-admin-chain-prepare","v4-admin-custody-prepare","v4-admin-rate-prepare","v4-admin-unknown"]){
  const f=fixture(),r=await readOnlyAdminHttp(req(),{action},f.ports),data=await r.json();
  assert(r.status===403&&data.mayBroadcast===false&&f.calls.length===0,"prepare reached ports");
 }
});
Deno.test("admin HTTP rejects foreign origin missing bearer and invalid item before ports",async()=>{
 for(const [request,body,status] of [[req("http://foreign.invalid"),{action:"v4-admin-chain-state"},403],[req(undefined,""),{action:"v4-admin-chain-state"},401],[req(),{action:"v4-admin-custody",item:"invalid"},400]] as const){
  const f=fixture(),r=await readOnlyAdminHttp(request,body,f.ports);assert(r.status===status&&f.calls.length===0,"bad request reached ports");
 }
});
Deno.test("admin HTTP denies unauthorized identity and unavailable immutable binding",async()=>{
 const f=fixture();f.deny();let r=await readOnlyAdminHttp(req(),{action:"v4-admin-chain-state"},f.ports);assert(r.status===403&&f.calls.join(",")==="authorize","identity bypass");
 const g=fixture();g.unbind();r=await readOnlyAdminHttp(req(),{action:"v4-admin-chain-state"},g.ports);assert(r.status===503&&g.calls.join(",")==="authorize,binding","unbound observation");
});
Deno.test("admin HTTP state and exact NFT observations are read-only and mismatches denied",async()=>{
 const f=fixture(),r=await readOnlyAdminHttp(req(),{action:"v4-admin-chain-state"},f.ports),d=await r.json();assert(r.ok&&d.mayBroadcast===false&&d.state.purchase===1&&f.calls.join(",")==="authorize,binding,snapshot","state failure");
 const g=fixture(),body={action:"v4-admin-custody",item:"synthetic-item"},ok=await readOnlyAdminHttp(req(),body,g.ports),x=await ok.json();assert(ok.ok&&x.record.nft===body.item&&x.mayBroadcast===false&&g.calls.join(",")==="authorize,binding,snapshot,custody","custody failure");
 for(const mode of ["nft","escrow"]){const h=fixture();if(mode==="nft")h.mismatch();else h.wrongId();const bad=await readOnlyAdminHttp(req(),body,h.ports);assert(bad.status===409&&(await bad.json()).mayBroadcast===false,"mismatch accepted")}
});
