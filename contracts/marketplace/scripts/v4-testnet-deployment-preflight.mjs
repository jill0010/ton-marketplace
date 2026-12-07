// V4 deployment and binding: verify every account on Testnet before each send.
import {normalizeV3CodeHash,parseV3ContractCode} from "./verify-v3-testnet.mjs";
const candidates=Object.freeze({"marketplace":"kQAGjU9Ph1ab1YRNRmu-ZTCIX40n_YPe8usswef6mhzFce55","escrow":"kQAwqV4Sz2aQDF7hReUqZLDdkYxvgfQTqJRE-90N2cWEdMy6","verifier":"kQA5HMEbWHAE5p8BDdu8cRjgO0dYtqiIOIUtOXpF7pLHFXGp","coordinator":"kQBRGeMBkaTFP3qcJbufaxg840Gzo2ej0AwtaIihwZV2Ot1V"});
const hashes=Object.freeze({"marketplace":"85032858847867841211633308494016036045263974892589714519416274480235848446424","escrow":"98175818622006578276451009174446851780771951248594488212446087593388137291919","verifier":"48554242493581306809943871609685410612388248846918929602271324865431812983630","coordinator":"44220659510891585772478722253445660487247566930339294759940906561629100657154"});
const roles=Object.keys(candidates);
const [role,phase]=process.argv.slice(2);
if(process.env.GITHUB_REF!=="refs/heads/main"||process.env.GITHUB_RUN_ATTEMPT!=="1"||
   process.env.V4_TESTNET_CANDIDATE_NONCE!=="20261207"||process.env.V4_F03_NETWORK_GLOBAL_ID!=="-3"||
   !/^\d+$/.test(process.env.GITHUB_RUN_ID??""))
  throw Error("Unapproved V4 testnet context");
const i=roles.indexOf(role);
if(i<0||!["before","after"].includes(phase))throw Error("Invalid stage");
const deploy=process.env.V4_TESTNET_DEPLOY_APPROVED==="true";
const bind=process.env.V4_TESTNET_BIND_APPROVED==="true";
const list=process.env.V4_TESTNET_LISTING_APPROVED==="true";
const purchase=process.env.V4_TESTNET_PURCHASE_APPROVED==="true";
if(Number(deploy)+Number(bind)+Number(list)+Number(purchase)!==1||(!deploy&&(role!=="coordinator"||phase!=="after")))throw Error("Only one approved operation; binding/listing require all-active preflight");
if(!process.env.TONCENTER_API_KEY)throw Error("Missing testnet RPC key");
for(const [j,name] of roles.entries()){
  if(j)await new Promise(r=>setTimeout(r,1300));
  const address=candidates[name];
  if(process.env["V4_PINNED_"+name.toUpperCase()+"_ADDRESS"]!==address)throw Error("Address mismatch "+name);
  if(normalizeV3CodeHash(process.env["V4_EXPECTED_"+name.toUpperCase()+"_CODE_HASH"])!==normalizeV3CodeHash(hashes[name]))throw Error("Compiled hash differs from CI "+name);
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
