// Strict testnet statement inspection shared by signer and relay.
// This decoder does NOT prove transaction inclusion or finality.
import {Cell} from "@ton/core";
const HEX=/^[0-9a-f]{64}$/;
export function inspectTestnetStatementBoc(boc,now=Math.floor(Date.now()/1000)) {
 return inspectNetworkStatementBoc(boc,-3,now);
}
// Explicit network pin; existing testnet callers remain strictly isolated.
export function inspectNetworkStatementBoc(boc,expectedNetworkGlobalId,now=Math.floor(Date.now()/1000)) {
 if(![-3,-239].includes(expectedNetworkGlobalId)) throw Error("Unsupported settlement network");
 if(typeof boc!=="string"||boc.length>8192||!/^[A-Za-z0-9+/]+={0,2}$/.test(boc)) throw Error("Invalid statement BOC");
 const cells=Cell.fromBoc(Buffer.from(boc,"base64"));
 if(cells.length!==1) throw Error("One root cell required");
 const cell=cells[0],s=cell.beginParse();
 if(s.loadUint(32)!==0x56523301) throw Error("Statement domain mismatch");
 const schemaVersion=s.loadUint(16);
 if(schemaVersion!==1 && schemaVersion!==2) throw Error("Unknown settlement schema");
 if(s.loadInt(32)!==expectedNetworkGlobalId) throw Error("Statement network mismatch");
 const identity=s.loadRef().beginParse(),operation=s.loadRef().beginParse(),dispatch=s.loadRef().beginParse(),result=s.loadRef().beginParse();s.endParse();
 const marketplace=identity.loadAddress(),vault=identity.loadAddress(),buyer=identity.loadAddress();
 const orderId=identity.loadUintBig(64),principal=identity.loadCoins();identity.endParse();
 const operationId=operation.loadUintBig(64),queryId=operation.loadUintBig(64);operation.endParse();
 const dispatchTransactionHash=dispatch.loadUintBig(256).toString(16).padStart(64,"0"),dispatchMessageHash=dispatch.loadUintBig(256).toString(16).padStart(64,"0");const dispatchTemplateHash=schemaVersion===2?dispatch.loadUintBig(256).toString(16).padStart(64,"0"):null;dispatch.endParse();
 const outcome=result.loadUint(8),receiptTransactionHash=result.loadUintBig(256).toString(16).padStart(64,"0"),receiptMessageHash=result.loadUintBig(256).toString(16).padStart(64,"0");
 const settledAmount=result.loadCoins(),masterchainSeqno=result.loadUint(32),expiresAt=result.loadUintBig(64),epoch=result.loadUint(32);result.endParse();
 if(outcome!==1||principal<=0n||principal!==settledAmount||!orderId||!operationId||!queryId||!masterchainSeqno||!epoch||!marketplace||!vault||!buyer||[dispatchTransactionHash,dispatchMessageHash,receiptTransactionHash,receiptMessageHash].some(v=>!HEX.test(v)||/^0+$/.test(v)))throw Error("Invalid settlement result");
 if(schemaVersion===2 && (!dispatchTemplateHash || /^0+$/.test(dispatchTemplateHash)))throw Error("Missing template hash commitment");
 if(expiresAt<=BigInt(now)||expiresAt>BigInt(now)+900n) throw Error("Statement outside short testnet validity window");
 return {cell,schemaVersion,dispatchTemplateHash,statementHash:cell.hash().toString("hex"),networkGlobalId:expectedNetworkGlobalId,marketplace:marketplace.toRawString(),vault:vault.toRawString(),buyer:buyer.toRawString(),orderId:orderId.toString(),principal:principal.toString(),operationId:operationId.toString(),queryId:queryId.toString(),dispatchTransactionHash,dispatchMessageHash,receiptTransactionHash,receiptMessageHash,settledAmount:settledAmount.toString(),masterchainSeqno,expiresAt:expiresAt.toString(),epoch};
}
export function assertApprovedStatement(statement,approval,index,now=Math.floor(Date.now()/1000)){
 if(statement.schemaVersion!==1 && statement.schemaVersion!==2)throw Error("Unsupported settlement schema");
 if(statement.schemaVersion===2 && (typeof statement.dispatchTemplateHash!=="string" || approval?.dispatchTemplateHash!==statement.dispatchTemplateHash))throw Error("Missing template hash approval");
 if(approval?.signerIndex!==index||approval.networkGlobalId!==-3||approval.independentlyVerified!==true||typeof approval.evidenceReference!=="string"||approval.evidenceReference.length<8||approval.statementHash!==statement.statementHash)throw Error("Missing independent signer approval");
 for(const k of ["marketplace","vault","buyer","orderId","principal","operationId","queryId","dispatchTransactionHash","dispatchMessageHash","receiptTransactionHash","receiptMessageHash","settledAmount","masterchainSeqno","expiresAt","epoch"]){
  if(String(approval[k])!==String(statement[k]))throw Error("Approved "+k+" does not match statement");
 }
 if(!Number.isSafeInteger(now)||BigInt(statement.expiresAt)<=BigInt(now))throw Error("Expired statement");
 return true;
}
