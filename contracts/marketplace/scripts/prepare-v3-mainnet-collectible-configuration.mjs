// Read-only by default. --apply requires a local terminal and explicit admin
// wallet confirmation; no private key is read, no customer asset is moved.
import { Address, Cell, Dictionary, beginCell, contractAddress } from "@ton/core";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
const MARKET=Address.parse("EQBt6X8F5f6VRQQGbVEilczDXbDtuRxqstPwvdiYeRsUpaTg");
const ESCROW=Address.parse("EQCZxlBitiLE-eupUkcyz3b_IqFIHwCcZP-nasvp6On0PxnC");
const ADMIN=Address.parse("EQC51Xiy-okgW170o0wlY-Ykb1Zh4HkXQIlcItQFISnVA0C7");
const ESCROW_HASH=105601242692031745976852338211109620588103537574173828076619767140303197666499n;
const NUMBER_COLLECTION="0:0e41dc1dc3c9067ed24248580e12b3359818d83dee0304fabcf80845eafafdb2";
const NUMBER_HASH="5b092991650fbc48b3288b08acc7677b22e4c25d48458c56d2a17f23e806b6b4";
const GIFT_HASHES=new Set(["8b711e6809672c0335dc61d1da1dcc4059c973248af707bd586245085ea70b32","30dcd7d5b6fcf5968c2791e1e31ad732f2672f2986e1d6970eb03cca22d23251"]);
const args=process.argv.slice(2),apply=args.includes("--apply"),v4ReadOnly=args.includes("--v4-readonly"),paths=args.filter(x=>x!=="--apply"&&x!=="--v4-readonly");
assert(!(apply&&v4ReadOnly),"V4 reference verification never sends transactions");
assert(paths.length<=1&&paths.every(x=>!x.startsWith("-")),"Usage: node ... [reviewed-manifest.json] [--apply]");
const manifest=JSON.parse(readFileSync(paths[0]??new URL("./v3-mainnet-collectible-candidates.json",import.meta.url),"utf8"));
assert(Array.isArray(manifest)&&manifest.length>0&&manifest.length<=100,"Invalid reviewed collection manifest");
if(v4ReadOnly){
 assert(paths.length===0,"Use the reviewed official V4 reference set");
 manifest.unshift({kind:"username",collection:"0:80d78a35f955a14b679faa887ff4cd5bfc0f43b4a4eea2a7e6927f3701b273c2",reference:"0:9a01b92584248000031a91c5d8ea606328b0a59dbfe4c3df3068af18806627be",slug:"svip662"});
}
const raw=v=>Address.parse(v).toRawString();
const apiKey=process.env.TONCENTER_MAINNET_API_KEY??process.env.TONCENTER_API_KEY;
const tonApiKey=process.env.TONAPI_API_KEY;
// The public indexers enforce per-IP and per-key limits. Pace every GET,
// honor Retry-After, and retry only transient HTTP failures. No writes,
// wallet requests or validation failures are retried here.
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const nextRequestAt=new Map();
async function json(url,headers={}){
 const host=new URL(url).hostname;
 const interval=host==="tonapi.io"?3500:host==="toncenter.com"?2000:1000;
 for(let attempt=0;attempt<6;attempt++){
  const wait=Math.max(0,(nextRequestAt.get(host)??0)-Date.now());
  if(wait)await sleep(wait);
  nextRequestAt.set(host,Date.now()+interval);
  const res=await fetch(url,{headers,redirect:"error",signal:AbortSignal.timeout(20000)});
  if(res.ok)return await res.json();
  const status=res.status, retryAfter=res.headers.get("retry-after");
  await res.body?.cancel();
  if(![429,502,503,504].includes(status)||attempt===5)
   throw Error("Public RPC HTTP "+status+" at "+host+"; no collection validation was bypassed");
  const requested=retryAfter===null?0:/^\d+$/.test(retryAfter)?Number(retryAfter)*1000:Math.max(0,Date.parse(retryAfter)-Date.now());
  const delay=Math.max(interval,Math.min(60000,5000*2**attempt),Number.isFinite(requested)?requested:0);
  if(delay>120000)throw Error("Public RPC HTTP "+status+" at "+host+"; Retry-After exceeds 120 seconds, retry later");
  console.error("Public RPC HTTP "+status+" at "+host+"; retry "+(attempt+1)+"/5 in "+Math.ceil(delay/1000)+"s");
  nextRequestAt.set(host,Math.max(nextRequestAt.get(host)??0,Date.now()+delay));
 }
 throw Error("Public RPC retry limit reached");
}
async function account(address){
 const u=new URL("https://toncenter.com/api/v2/getAddressInformation");u.searchParams.set("address",raw(address));
 const p=await json(u,apiKey?{"X-API-Key":apiKey}:{});
 assert(p.ok===true&&p.result?.state==="active"&&typeof p.result.code==="string"&&typeof p.result.data==="string","Account unavailable");
 return p.result;
}
function oneBoc(v,encoding="base64"){
 const cells=Cell.fromBoc(Buffer.from(v,encoding));assert.equal(cells.length,1);return cells[0];
}
async function inspect(){
 const p=await account(ESCROW.toRawString()),code=oneBoc(p.code);
 assert.equal(BigInt("0x"+code.hash().toString("hex")),ESCROW_HASH,"Production Escrow code mismatch");
 const root=oneBoc(p.data).beginParse();
 assert(root.loadAddress().equals(ADMIN)&&root.loadAddress().equals(MARKET),"Escrow binding mismatch");
 root.loadDict(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell());root.loadDict(Dictionary.Keys.Address(),Dictionary.Values.BigUint(64));root.loadUintBig(64);root.loadDict(Dictionary.Keys.BigUint(64),Dictionary.Values.BigUint(64));
 const cb=root.loadRef().beginParse();assert(!root.remainingBits&&!root.remainingRefs);
 cb.loadDict(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell());cb.loadRef();cb.loadRef();const col=cb.loadRef().beginParse();assert(!cb.remainingBits&&!cb.remainingRefs);
 const statuses=col.loadDict(Dictionary.Keys.Address(),Dictionary.Values.Uint(8)),codes=col.loadDict(Dictionary.Keys.Address(),Dictionary.Values.Cell());assert(!col.remainingBits&&!col.remainingRefs);
 return (collection)=>{
  const k=Address.parse(collection),v=codes.get(k),status=statuses.get(k)??null;
  if(!v)return {status,kind:null,hash:null};
  const s=v.beginParse(),kind=s.loadUint(8),hash=s.loadRef().hash().toString("hex");assert(!s.remainingBits&&!s.remainingRefs);return {status,kind,hash};
 };
}
async function verifyUsername(c){
 assert(v4ReadOnly&&c.collection==="0:80d78a35f955a14b679faa887ff4cd5bfc0f43b4a4eea2a7e6927f3701b273c2"&&c.reference==="0:9a01b92584248000031a91c5d8ea606328b0a59dbfe4c3df3068af18806627be","Unpinned username reference");
 const p=await account(c.reference),code=oneBoc(p.code),hash=code.hash().toString("hex");
 assert.equal(hash,"a7a2616a4d639a076c2f67e7cce0423fd2a1c2ee550ad651c1eda16ee13bcaca","Username item code mismatch");
 const h=tonApiKey?{Authorization:"Bearer "+tonApiKey}:{};
 const getter=await json("https://tonapi.io/v2/blockchain/accounts/"+encodeURIComponent(c.reference)+"/methods/get_nft_data",h),d=getter.decoded;
 assert(getter.success===true&&getter.exit_code===0&&d?.init===true&&raw(d.collection_address)===c.collection&&String(d.index)==="97044057470478396279592320422347360703855151746146048789377035483047118367276","Username getter mismatch");
 const cfg=beginCell().storeUint(BigInt(d.index),256).storeAddress(Address.parse(c.collection)).endCell();
 assert(contractAddress(0,{code,data:beginCell().storeRef(cfg).storeBit(false).endCell()}).equals(Address.parse(c.reference)),"Username StateInit mismatch");
 return {collection:c.collection,reference:c.reference,kind:1,hash,index:String(d.index),slug:c.slug,name:"@"+c.slug};
}
async function verify(c){
 if(c?.kind==="username")return verifyUsername(c);
 assert(c&&["phone_number","gift"].includes(c.kind)&&typeof c.slug==="string");
 const collection=raw(c.collection),reference=raw(c.reference),kind=c.kind==="gift"?3:2;
 assert(Address.parse(collection).workChain===0&&Address.parse(reference).workChain===0);
 assert(kind===3?/^[a-z0-9]+-[0-9]+$/.test(c.slug):collection===NUMBER_COLLECTION&&/^888[0-9]{8}$/.test(c.slug),"Invalid official identity");
 const h=tonApiKey?{Authorization:"Bearer "+tonApiKey}:{};
 const nft=await json("https://tonapi.io/v2/nfts/"+encodeURIComponent(reference),h);
 assert(nft.verified===true&&raw(nft.address)===reference&&raw(nft.collection.address)===collection,"NFT identity mismatch");
 assert(nft.approved_by?.includes("getgems")||nft.trust==="whitelist","Unverified NFT");
 const getter=await json("https://tonapi.io/v2/blockchain/accounts/"+encodeURIComponent(reference)+"/methods/get_nft_data",h),d=getter.decoded;
 assert(getter.success===true&&getter.exit_code===0&&d?.init===true&&raw(d.collection_address)===collection&&typeof d.index==="string"&&/^\d{1,78}$/.test(d.index),"NFT getter mismatch");
 const index=BigInt(d.index);assert(index<(1n<<256n));
 const path=kind===3?"gift":"number",uri="https://nft.fragment.com/"+path+"/"+c.slug+".json";
 const content=oneBoc(d.individual_content,"hex").beginParse();assert.equal(content.loadUint(8),1);assert.equal(content.loadStringTail(),uri,"NFT canonical metadata URI mismatch");
 const p=await account(reference),code=oneBoc(p.code),hash=code.hash().toString("hex");
 assert(kind===3?GIFT_HASHES.has(hash):hash===NUMBER_HASH,"Unsupported item code");
 const cfg=beginCell().storeUint(index,256).storeAddress(Address.parse(collection)).endCell(),data=beginCell().storeRef(cfg).storeBit(false).endCell();
 assert(contractAddress(0,{code,data}).equals(Address.parse(reference)),"NFT StateInit mismatch");
 const metadata=await json(uri);assert(typeof metadata.name==="string"&&metadata.name===nft.metadata?.name,"Official metadata mismatch");
 if(kind===3){
  const series=c.slug.split("-")[0],official=await json("https://nft.fragment.com/collection/"+series+".json");
  const col=await json("https://tonapi.io/v2/nfts/collections/"+encodeURIComponent(collection),h);
  assert(raw(col.address)===collection&&col.approved_by?.includes("getgems")&&col.metadata?.name===official.name&&nft.collection.name===official.name,"Official collection metadata mismatch");
 }
 return {collection,reference,kind,hash,index:index.toString(),codeHex:code.toBoc().toString("hex"),slug:c.slug,name:metadata.name};
}
function stage(s,c){
 if(s.status===null&&s.kind===null&&s.hash===null)return 1;
 if(s.status===2&&s.kind===null&&s.hash===null)return 2;
 if(s.status===2&&s.kind===c.kind&&s.hash===c.hash)return 3;
 if(s.status===1&&s.kind===c.kind&&s.hash===c.hash)return 4;
 throw Error("Unexpected collection state: "+c.collection+"; do not overwrite or replay");
}
const verified=[];const seen=new Set();
for(const c of manifest){
 const item=await verify(c);
 assert(!seen.has(item.collection),"Duplicate collection");
 seen.add(item.collection);verified.push(item);
 console.error("Verified collection "+verified.length+"/"+manifest.length+": "+item.name);
}
if(v4ReadOnly){
 assert.deepEqual([...new Set(verified.map(c=>c.kind))].sort(),[1,2,3],"All three official asset kinds required");
 console.log(JSON.stringify({mode:"v4-reference-readonly",networkGlobalId:-239,referenceIdentityVerified:true,transferEmulationVerified:false,collectionConfigurationVerified:false,maySign:false,mayBroadcast:false,assets:verified.map(({codeHex,...item})=>item)},null,2));
 process.exit(0);
}
let snapshot=await inspect();
const plans=verified.map(c=>({assetType:c.kind===2?"phone_number":"gift",collection:c.collection,reference:c.reference,name:c.name,codeHash:c.hash,nextStep:stage(snapshot(c.collection),c)}));
console.log(JSON.stringify({mode:apply?"interactive-admin":"read-only",plans,attachedTON:plans.reduce((n,p)=>n+(4-p.nextStep)*5,0)/100},null,2));
if(!apply){console.log("Read-only plan. No transaction sent. Review the manifest before using --apply.");process.exit(0);}
assert(process.stdin.isTTY&&process.stdout.isTTY,"Interactive terminal required");
assert(!process.env.V3_COLLECTION_BATCH_CONFIRMED,"External confirmation environment prohibited");
const rl=createInterface({input:process.stdin,output:process.stdout});
const consent=await rl.question("Type CONFIGURE OFFICIAL COLLECTIONS MAINNET to request administrator signatures: ");rl.close();
if(consent!=="CONFIGURE OFFICIAL COLLECTIONS MAINNET"){console.log("Cancelled; no transaction requested.");process.exit(0);}
const cwd=fileURLToPath(new URL("../",import.meta.url));
function acton(args,env=process.env){const r=spawnSync("acton",args,{cwd,env,stdio:"inherit"});assert(!r.error&&r.status===0,"Acton stopped. Inspect persisted collection state before resuming.");}
acton(["build"]);
for(const c of verified){
 let next=stage((await inspect())(c.collection),c);
 while(next<4){
  const env={...process.env,V3_COLLECTION_BATCH_CONFIRMED:"true",V3_COLLECTION_ADDRESS:c.collection,V3_COLLECTION_REFERENCE:c.reference,V3_COLLECTION_REFERENCE_INDEX:c.index,V3_COLLECTION_KIND:String(c.kind),V3_COLLECTION_STEP:String(next),V3_COLLECTION_CODE_HEX:c.codeHex};
  acton(["script","scripts/configure-v3-mainnet-collectible-collection.tolk","--net","mainnet","--tonconnect"],env);
  let after=next;
  for(let i=0;i<5&&after===next;i++){await new Promise(r=>setTimeout(r,3000));after=stage((await inspect())(c.collection),c);}
  assert.equal(after,next+1,"Collection transaction not independently confirmed; stopped without replay");next=after;
 }
 console.log("Confirmed on-chain collection:",c.collection);
}
console.log(JSON.stringify({allCollectionsConfirmed:true,collections:verified.map(c=>({assetType:c.kind===2?"phone_number":"gift",collection:c.collection,name:c.name})),databaseAllowlistSyncRequired:true},null,2));
