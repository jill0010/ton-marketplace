// Only public Mainnet account reads. Never sends or signs.
import {normalizeV3CodeHash,parseV3ContractCode} from "./verify-v3-testnet.mjs";
const addresses=Object.freeze({"marketplace":"EQASNvtU309pgQ_-7G-2rcRRmp9-SmKkK98HmAZukceyct4Q","escrow":"EQDbd2iWBvasKKiwvAmXba-Gfdr93_lLFU2QTs76pld1JInT","verifier":"EQCMRHifSdwTRRyvW_-HY078246rhLuojyfH4Yc-EhlfJmeK","coordinator":"EQBVSd9EkcAp6O4Omy2d_YKq1T6ByTKBZi9coLRnlKFkMTfF"});
const hashes=Object.freeze({"marketplace":"43546453274877622503210712930247395435524210497410059515358328297473840879638","escrow":"74368024799114919623452203871874306796306251703724266404376049430213246815899","verifier":"48554242493581306809943871609685410612388248846918929602271324865431812983630","coordinator":"44220659510891585772478722253445660487247566930339294759940906561629100657154","vault":"107625309043853252011306698445185137821770107715334319494179553030855435418703"});
const roles=["marketplace","escrow","verifier","coordinator"];
const stage=Number(process.argv[2]),phase=process.argv[3];
if(!Number.isInteger(stage)||stage<1||stage>7||!["before","after"].includes(phase)||process.argv.length!==4)throw Error("Expected stage 1..7 and before/after");
for(const [i,role] of roles.entries()){
 if(i)await new Promise(r=>setTimeout(r,1300));
 const u=new URL("https://toncenter.com/api/v2/getAddressInformation");
 u.searchParams.set("address",addresses[role]);
 if(process.env["UNIFIED_V4_EXPECTED_"+role.toUpperCase()+"_ADDRESS"]!==addresses[role])throw Error("Unpinned address");
 const key=process.env.TONCENTER_MAINNET_API_KEY;
 const response=await fetch(u,{headers:key?{"X-API-Key":key}:{},redirect:"error",signal:AbortSignal.timeout(20000)});
 if(!response.ok)throw Error("Mainnet read failed: "+role);
 const body=await response.json(),row=body.result;
 if(body.ok!==true||!row)throw Error("Invalid Mainnet RPC result");
 const active=i<stage-1||(i===stage-1&&phase==="after");
 const code=parseV3ContractCode(row.code);
 if(active){if(row.state!=="active"||code?.codeHash!==normalizeV3CodeHash(hashes[role]))throw Error("Live code not verified: "+role);}
 else if(!["uninitialized","uninit"].includes(row.state)||code!==null||Boolean(row.data))throw Error("Candidate account occupied: "+role);
}
console.log(JSON.stringify({networkGlobalId:-239,stage,phase,codeVerified:true,noTransactionSent:true,customerRelease:false}));
