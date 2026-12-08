// V4 deployment and binding: verify every account on Testnet before each send.
import {normalizeV3CodeHash,parseV3ContractCode} from "./verify-v3-testnet.mjs";
const candidates=Object.freeze({"marketplace":"kQC_fux1UcmzjV4L58gX3gCQuFK2XOA88AZeb-ApjP3rgtiU","escrow":"kQCchTpT7uts2FkjxXNOasOmzu9tpgTjWol2jiHQgOHsY_oK","verifier":"kQAhIYR2ett6hX0OxA7Nps2SFYvOhLa0HQGOMXlspwu-E8eA","coordinator":"kQCclyqDG5nrCV4aDWS3CFbK5zCzd5eangiMZERXCEv1ZKC4"});
const hashes=Object.freeze({"marketplace":"43546453274877622503210712930247395435524210497410059515358328297473840879638","escrow":"74368024799114919623452203871874306796306251703724266404376049430213246815899","verifier":"48554242493581306809943871609685410612388248846918929602271324865431812983630","coordinator":"44220659510891585772478722253445660487247566930339294759940906561629100657154"});
const roles=Object.keys(candidates);
const [role,phase]=process.argv.slice(2);
if(process.env.GITHUB_REF!=="refs/heads/feature/v4-unified"||process.env.GITHUB_RUN_ATTEMPT!=="1"||
   process.env.UNIFIED_V4_TESTNET_CANDIDATE_NONCE!=="2026120802"||process.env.UNIFIED_V4_F03_NETWORK_GLOBAL_ID!=="-3"||
   !/^\d+$/.test(process.env.GITHUB_RUN_ID??""))
  throw Error("Unapproved V4 testnet context");
const i=roles.indexOf(role);
if(i<0||!["before","after"].includes(phase))throw Error("Invalid stage");
const deploy=process.env.UNIFIED_V4_TESTNET_DEPLOY_APPROVED==="true";
const bind=process.env.UNIFIED_V4_TESTNET_BIND_APPROVED==="true";
const list=process.env.UNIFIED_V4_TESTNET_LISTING_APPROVED==="true";
const purchase=process.env.UNIFIED_V4_TESTNET_PURCHASE_APPROVED==="true";
if(Number(deploy)+Number(bind)+Number(list)+Number(purchase)!==1||(!deploy&&(role!=="coordinator"||phase!=="after")))throw Error("Only one approved operation; binding/listing require all-active preflight");
if(!process.env.TONCENTER_API_KEY)throw Error("Missing testnet RPC key");
for(const [j,name] of roles.entries()){
  if(j)await new Promise(r=>setTimeout(r,1300));
  const address=candidates[name];
  if(process.env["UNIFIED_V4_PINNED_"+name.toUpperCase()+"_ADDRESS"]!==address)throw Error("Address mismatch "+name);
  if(normalizeV3CodeHash(process.env["UNIFIED_V4_EXPECTED_"+name.toUpperCase()+"_CODE_HASH"])!==normalizeV3CodeHash(hashes[name]))throw Error("Compiled hash differs from CI "+name);
  const url=new URL("https://testnet.toncenter.com/api/v2/getAddressInformation");
  url.searchParams.set("address",address);
  const res=await fetch(url,{headers:{"X-API-Key":process.env.TONCENTER_API_KEY},redirect:"error",signal:AbortSignal.timeout(20000)});
  if(!res.ok)throw Error("Testnet RPC unavailable "+name);
  const body=await res.json();
  if(body.ok!==true||!body.result)throw Error("Malformed Testnet response "+name);
  const row=body.result, code=parseV3ContractCode(row.code);
  const active=j<i||(phase==="after"&&j===i);
  if(active){
    if(row.state!=="active"||code?.codeHash!==normalizeV3CodeHash(hashes[name]))throw Error("Live code not verified "+name);
  }else if(row.state!=="uninitialized"||code!==null||Boolean(row.data)){
    throw Error("Candidate account occupied "+name);
  }
}
console.log(JSON.stringify({stage:role,phase,networkGlobalId:-3,verified:true,noTransactionSent:true,mainnetApproved:false}));
