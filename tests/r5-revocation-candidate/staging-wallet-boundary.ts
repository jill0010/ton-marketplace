// Review-only connection boundary; no SDK import, listener, network access or production entrypoint.
// Host must construct isolated SDK storage and implement the existing proof-only state machine.
type Policy={environment:string;approvedOrigin:string;manifestUrl:string};
const payloadPattern=/^offchain-test-v1:[0-9a-f]{64}$/;
export function assertStagingManifest(p:Policy){
 const u=new URL(p.approvedOrigin);
 if(p.environment!=="staging"||u.protocol!=="https:"||u.origin!==p.approvedOrigin||["freegment.com","www.freegment.com"].includes(u.hostname))throw Error("Staging origin required");
 if(p.manifestUrl!==u.origin+"/tonconnect-manifest.json")throw Error("Pinned staging manifest required");
}
export function validateStagingIdentityLink(link:string,payload:string,p:Policy){
 assertStagingManifest(p);
 if(!payloadPattern.test(payload)||typeof link!=="string"||link.length>8192)throw Error("Invalid proof-only request");
 const u=new URL(link);
 if(u.origin!=="https://app.tonkeeper.com"||!["/ton-connect","/ton-connect/"].includes(u.pathname)||u.username||u.password||u.hash)throw Error("Unexpected wallet link");
 const keys:string[]=[];u.searchParams.forEach((_v,k)=>keys.push(k));
 if(keys.length!==3||!["v","id","r"].every(k=>u.searchParams.getAll(k).length===1)||u.searchParams.get("v")!=="2"||!/^[0-9a-f]{64}$/.test(u.searchParams.get("id")??""))throw Error("Unexpected connection parameters");
 const r=JSON.parse(u.searchParams.get("r")??"");
 if(!r||typeof r!=="object"||Array.isArray(r)||Object.keys(r).length!==2||r.manifestUrl!==p.manifestUrl||!Array.isArray(r.items)||r.items.length!==2)throw Error("Unexpected connection request");
 const addr=r.items.find((x:unknown)=>x&&typeof x==="object"&&(x as {name?:unknown}).name==="ton_addr");
 const proof=r.items.find((x:unknown)=>x&&typeof x==="object"&&(x as {name?:unknown}).name==="ton_proof");
 if(!addr||!proof||Object.keys(addr).some(k=>!["name","network"].includes(k))||addr.network!=="-3"||Object.keys(proof).length!==2||proof.payload!==payload)throw Error("Testnet identity only");
 return link;
}
type Session={connect:()=>string;close:()=>void};
type Factory=(settings:{manifestUrl:string;network:"-3";payload:string;restore:false})=>Session;
// Explicitly injected trusted factory. No method to sign or send transactions is returned.
export function prepareStagingConnection(payload:string,p:Policy,factory:Factory){
 assertStagingManifest(p);if(!payloadPattern.test(payload))throw Error("Invalid challenge");
 const session=factory({manifestUrl:p.manifestUrl,network:"-3",payload,restore:false});
 let closed=false,started=false;
 const close=()=>{if(closed)return;closed=true;try{session.close()}catch{/* local authority sealed */}};
 return {connect(){
  if(closed||started)throw Error("Attempt closed");
  started=true;
  try{return validateStagingIdentityLink(session.connect(),payload,p)}catch(e){close();throw e}
 },close};
}
