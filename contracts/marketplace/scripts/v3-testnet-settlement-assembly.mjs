// S08 F03 testnet quorum verification. PURE function: no key access or broadcast.
// The response comes from a relay; authenticate all three detached signatures locally.
import {Cell,Dictionary} from "@ton/core";
import {inspectNetworkStatementBoc} from "./v3-testnet-statement-inspect.mjs";
import {assembleIndependentSettlement} from "./v3-independent-settlement.mjs";

export function assembleValidatedTestnetSettlement(response,config,now=Math.floor(Date.now()/1000)){
 return assembleValidatedNetworkSettlement(response,config,-3,now);
}
export function assembleValidatedMainnetSettlement(response,config,now=Math.floor(Date.now()/1000)){
 return assembleValidatedNetworkSettlement(response,config,-239,now);
}
function assembleValidatedNetworkSettlement(response,config,network,now){
 if(config?.networkGlobalId!==network||config?.mode!=="assemble-only")
  throw Error("Testnet-only assembly configuration required");
 if(typeof config.marketplace!=="string"||!/^0:[0-9a-f]{64}$/.test(config.marketplace)||
    !Number.isSafeInteger(config.epoch)||config.epoch<1)
  throw Error("Unpinned marketplace or verifier epoch");
 const keys=config.trustedKeys;
 if(!Array.isArray(keys)||keys.length!==3||new Set(keys).size!==3||
    keys.some(k=>typeof k!=="string"||!/^[0-9a-f]{64}$/.test(k)))
  throw Error("Three distinct pinned verifier public keys required");
 const s=inspectNetworkStatementBoc(response?.statementBoc,network,now);
 if(s.schemaVersion!==2||response.statementHash!==s.statementHash||
    s.marketplace!==config.marketplace||s.epoch!==config.epoch)
  throw Error("Settlement task not pinned to testnet marketplace and epoch");
 if(typeof response.signatureBundleBoc!=="string"||
    response.signatureBundleBoc.length>4096||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(response.signatureBundleBoc))
  throw Error("Invalid quorum BOC");
 const roots=Cell.fromBoc(Buffer.from(response.signatureBundleBoc,"base64"));
 if(roots.length!==1)throw Error("Exactly one signature bundle root required");
 const sl=roots[0].beginParse();
 const dict=sl.loadDict(Dictionary.Keys.Uint(8),Dictionary.Values.Cell());
 sl.endParse();
 if(dict.size!==3)throw Error("Exactly 3 signatures required");
 const packets=[0,1,2].map(index=>{
  const c=dict.get(index);
  if(!c)throw Error("Missing trusted signer "+index);
  const part=c.beginParse();
  const signature=part.loadBuffer(64).toString("hex");
  part.endParse();
  return {index,publicKey:keys[index],statementHash:s.statementHash,signature};
 });
 // Recompute and verify all three Ed25519 signatures, not just a relay boolean.
 const body=assembleIndependentSettlement(
   {statementBoc:response.statementBoc,statementHash:s.statementHash},keys,packets,now,network
 );
 return Object.freeze({
  networkGlobalId:network,statementHash:s.statementHash,marketplace:s.marketplace,
  vault:s.vault,orderId:s.orderId,epoch:s.epoch,expiresAt:s.expiresAt,
  bodyBoc:body.toBoc().toString("base64"),
  quorumVerified:true,mayBroadcast:false,
 });
}
