import test from "node:test";
import assert from "node:assert/strict";
import {randomBytes} from "node:crypto";
import {Cell} from "@ton/core";
import {buildV3SettlementStatement} from "./v3-settlement-statement.mjs";
import {signApprovedStatement,aggregateQuorum} from "./v3-independent-signing.mjs";
import {assembleValidatedTestnetSettlement} from "./v3-testnet-settlement-assembly.mjs";

const now=1796100000,marketplace="0:"+"11".repeat(32);
const fields={
 schemaVersion:2,networkGlobalId:-3,marketplace,
 vault:"0:"+"22".repeat(32),buyer:"0:"+"33".repeat(32),
 orderId:2,principal:"200000000",operationId:1,queryId:1,
 dispatchTransactionHash:"44".repeat(32),dispatchMessageHash:"55".repeat(32),
 dispatchTemplateHash:"88".repeat(32),receiptTransactionHash:"66".repeat(32),
 receiptMessageHash:"77".repeat(32),masterchainSeqno:100,
 expiresAt:now+300,epoch:1
};
const statement=buildV3SettlementStatement(fields),hash=statement.hash().toString("hex");
const packets=[0,1,2].map(index=>signApprovedStatement(statement,hash,index,randomBytes(32).toString("hex")));
const keys=packets.map(p=>p.publicKey);
const config={networkGlobalId:-3,mode:"assemble-only",marketplace,epoch:1,trustedKeys:keys};
const response={statementBoc:statement.toBoc().toString("base64"),
 statementHash:hash,
 signatureBundleBoc:aggregateQuorum(statement,keys,packets).toBoc().toString("base64")};

test("authenticated 3/3 assembles the exact Vault submit opcode without broadcast",()=>{
 const r=assembleValidatedTestnetSettlement(response,config,now);
 assert.equal(r.statementHash,hash);
 assert.equal(r.quorumVerified,true);
 assert.equal(r.mayBroadcast,false);
 assert.equal(r.networkGlobalId,-3);
 const body=Cell.fromBoc(Buffer.from(r.bodyBoc,"base64"));
 assert.equal(body.length,1);
 const slice=body[0].beginParse();
 assert.equal(slice.loadUint(32),0x72730503);
 assert.equal(slice.loadRef().hash().toString("hex"),hash);
 assert.ok(slice.loadRef());
 slice.endParse();
});
test("rejects malicious relay, wrong marketplace, signer order or epoch",()=>{
 assert.throws(()=>assembleValidatedTestnetSettlement({...response,statementHash:"00".repeat(32)},config,now));
 assert.throws(()=>assembleValidatedTestnetSettlement(response,{...config,marketplace:"0:"+"aa".repeat(32)},now));
 assert.throws(()=>assembleValidatedTestnetSettlement(response,{...config,epoch:2},now));
 assert.throws(()=>assembleValidatedTestnetSettlement(response,{...config,trustedKeys:[keys[1],keys[0],keys[2]]},now));
 assert.throws(()=>assembleValidatedTestnetSettlement(response,{...config,networkGlobalId:-239},now));
 assert.throws(()=>assembleValidatedTestnetSettlement(response,config,now+301));
});
test("rejects incomplete or forged detached quorum",()=>{
 const missing=aggregateQuorum(statement,keys,packets);
 const other=buildV3SettlementStatement({...fields,orderId:3});
 const forged=packets.map((p,i)=>i===0?{...p,signature:signApprovedStatement(other,other.hash().toString("hex"),0,randomBytes(32).toString("hex")).signature}:p);
 assert.throws(()=>aggregateQuorum(statement,keys,forged));
 assert.throws(()=>assembleValidatedTestnetSettlement({...response,signatureBundleBoc:"!!!"},config,now));
 assert.throws(()=>assembleValidatedTestnetSettlement({...response,signatureBundleBoc:missing.toBoc().toString("base64")}, {...config,trustedKeys:[keys[0],keys[0],keys[2]]},now));
});
