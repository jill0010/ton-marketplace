// S08-F03-01: Validate byte-exact archived TVM inputs, and extract Code/Data.
// This module never executes a transaction and never produces signatures.
import {Cell,Address,beginCell,loadMessage,loadTransaction,storeStateInit} from "@ton/core";
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {resolve,join} from "node:path";

const VAULT="0:6b425f427f34a370685e0c855139189758871fc54a04c9e68ee562f55036eafd";
const FIRST_HASH="ec101eb28776def4a15d00eb8a2a17c955056f95efaa36744777716520f6ff3c";
const REFUND_HASH="1dfba1bffcb5913fd11e15eed2b388ccd43deb361c259c148ba8fe2d188f42b6";
const ACTION_HASH="793903de7581f3bd1a71c9920714ca89143d5948626ec4a5ead1374fa264b683";
const EXPECTED_OLD="fc1bc0f4761228f094cac3b57efd9773689cf16c901ffd74ddbc4c209bcc8121";
const hex=c=>c.hash().toString("hex");
const fileHash=b=>createHash("sha256").update(b).digest("hex");
function loadBoc(dir,name) {
 const bytes=readFileSync(join(dir,name+".boc"));
 if(bytes.length<1||bytes.length>4*1024*1024)throw Error("Unbounded input "+name);
 const cells=Cell.fromBoc(bytes);
 if(cells.length!==1)throw Error("Expected one root in "+name);
 return {bytes,cell:cells[0]};
}
function rawInbound(txCell) {
 const s=txCell.beginParse();
 if(s.loadUint(4)!==7)throw Error("Not a transaction Cell");
 s.skip(256+64+256+64+32+15+4);
 const messages=s.loadRef().beginParse();
 if(!messages.loadBit())throw Error("Transaction lacks inbound Message");
 return messages.loadRef();
}
const checked=(condition,reason)=>{if(!condition)throw Error(reason);};
export function verifyReplayInputArchive(dir,{outputDirectory=null}={}){
 const names=["creation-message","creation-state-init","creation-transaction","refund-message","refund-transaction","initial-account"];
 const archive=Object.fromEntries(names.map(name=>[name,loadBoc(dir,name)]));
 const creationCell=archive["creation-transaction"].cell;
 const refundCell=archive["refund-transaction"].cell;
 const ct=loadTransaction(creationCell.beginParse()),rt=loadTransaction(refundCell.beginParse());
 checked(hex(creationCell)===FIRST_HASH&&hex(refundCell)===REFUND_HASH,"Historical transaction Cell hash mismatch");
 checked(ct.address===BigInt("0x"+VAULT.slice(2))&&rt.address===ct.address,"Wrong Vault account identity");
 checked(ct.lt===113481270000007n&&rt.lt===113481270000025n,"Wrong historical transaction LT");
 checked(ct.prevTransactionLt===0n&&ct.prevTransactionHash===0n&&
         rt.prevTransactionLt===ct.lt&&rt.prevTransactionHash===BigInt("0x"+FIRST_HASH),"Incorrect transaction ancestry");
 checked(ct.oldStatus==="non-existing"&&ct.endStatus==="active"&&
         rt.oldStatus==="active","Wrong historical activation boundary");
 checked(ct.description.type==="generic"&&ct.description.aborted===false&&
         rt.description.type==="generic"&&rt.description.aborted===false&&
         rt.description.actionPhase?.success===true,"Wrong execution phases");
 checked(ct.stateUpdate.newHash.equals(rt.stateUpdate.oldHash)&&
         rt.stateUpdate.oldHash.toString("hex")===EXPECTED_OLD,"Account hash continuity mismatch");
 checked(rawInbound(creationCell).hash().equals(archive["creation-message"].cell.hash())&&
         rawInbound(refundCell).hash().equals(archive["refund-message"].cell.hash()),"Raw input Message Cell not in authenticated transaction");
 const firstMessage=loadMessage(archive["creation-message"].cell.beginParse());
 const refundMessage=loadMessage(archive["refund-message"].cell.beginParse());
 checked(firstMessage.info.type==="internal"&&refundMessage.info.type==="internal"&&
         firstMessage.info.dest?.toRawString().toLowerCase()===VAULT&&
         refundMessage.info.dest?.toRawString().toLowerCase()===VAULT,"Wrong inbound destination");
 checked(firstMessage.init?.code instanceof Cell&&firstMessage.init?.data instanceof Cell,"Missing creation Code/Data");
 const init=beginCell().store(storeStateInit(firstMessage.init)).endCell();
 checked(hex(init)===hex(archive["creation-state-init"].cell)&&
         hex(init)===Address.parse(VAULT).hash.toString("hex"),"StateInit mismatch");
 checked(hex(archive["initial-account"].cell)===ct.stateUpdate.oldHash.toString("hex"),"Invalid empty Account prestate");
 checked(rt.description.actionPhase.actionListHash.toString(16).padStart(64,"0")===ACTION_HASH,"Wrong historical c5 commitment");
 const code=firstMessage.init.code,data=firstMessage.init.data;
 const report={
  networkGlobalId:-3,vault:VAULT,creationTransactionHash:FIRST_HASH,refundTransactionHash:REFUND_HASH,
  creationTransactionLt:ct.lt.toString(),refundTransactionLt:rt.lt.toString(),
  firstTransactionIsActivation:true,initialAccountHash:ct.stateUpdate.oldHash.toString("hex"),
  afterCreationAccountHash:hex(archive["initial-account"].cell)===EXPECTED_OLD?null:ct.stateUpdate.newHash.toString("hex"),
  beforeRefundAccountHash:rt.stateUpdate.oldHash.toString("hex"),
  creationMessageHash:hex(archive["creation-message"].cell),refundInboundMessageHash:hex(archive["refund-message"].cell),
  stateInitHash:hex(init),codeHash:hex(code),dataHash:hex(data),
  creationNow:ct.now,refundNow:rt.now,
  creationTotalFeesNano:ct.totalFees.coins.toString(),refundTotalFeesNano:rt.totalFees.coins.toString(),
  creationInboundValueNano:firstMessage.info.value.coins.toString(),
  refundInboundValueNano:refundMessage.info.value.coins.toString(),
  creationComputeType:ct.description.computePhase.type,refundComputeType:rt.description.computePhase.type,
  committedRefundActionListHash:ACTION_HASH,
  codeDataExtracted:true,archivedTransactionInputsMatched:true,
  preRefundAccountCellReconstructed:false,emulatorExecutionPerformed:false,
  emulatorStateHashMatched:false,c5PreimageRecovered:false,
  maySign:false,mayBroadcast:false
 };
 if(outputDirectory!==null){
  mkdirSync(outputDirectory,{recursive:true});
  writeFileSync(join(outputDirectory,"creation-code.boc"),code.toBoc());
  writeFileSync(join(outputDirectory,"creation-data.boc"),data.toBoc());
  writeFileSync(join(outputDirectory,"replay-input-manifest.json"),JSON.stringify(report,null,2)+"\n");
 }
 return report;
}
if(process.argv[1]&&import.meta.url===new URL("file://"+resolve(process.argv[1])).href){
 const dir=resolve(process.argv[2]??"");
 const out=resolve(process.argv[3]??"");
 if(!process.argv[2]||!process.argv[3])throw Error("Usage: node v3-testnet-replay-input-validate.mjs <archive-dir> <output-dir>");
 console.log(JSON.stringify(verifyReplayInputArchive(dir,{outputDirectory:out}),null,2));
}
