import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { Cell } from "@ton/core";
import { prepareIndependentSettlement, assembleIndependentSettlement } from "./v3-independent-settlement.mjs";
import { signApprovedStatement } from "./v3-independent-signing.mjs";
const addr = n => "0:" + n.repeat(64);
const fields = {marketplace:addr("1"),vault:addr("2"),buyer:addr("3"),orderId:1,principal:200000000,operationId:1,queryId:1,dispatchTransactionHash:"4".repeat(64),dispatchMessageHash:5n,receiptTransactionHash:"6".repeat(64),receiptMessageHash:"7".repeat(64),masterchainSeqno:100,expiresAt:1600,epoch:1};
const prepared = prepareIndependentSettlement(fields);
const statement = Cell.fromBoc(Buffer.from(prepared.statementBoc,"base64"))[0];
const packets = [0,1,2].map(i => signApprovedStatement(statement,prepared.statementHash,i,randomBytes(32).toString("hex")));
const keys = packets.map(p => p.publicKey);
test("fixed statement and detached quorum assemble existing vault ABI offline",()=>{
 const body=assembleIndependentSettlement(prepared,keys,packets,1000).beginParse();
 assert.equal(body.loadUint(32),0x72730503);
 assert.equal(body.loadRef().hash().toString("hex"),prepared.statementHash);
 assert.ok(body.loadRef()); body.endParse();
});
test("rejects expired, changed, and incomplete proof",()=>{
 assert.throws(()=>assembleIndependentSettlement(prepared,keys,packets,1601));
 assert.throws(()=>assembleIndependentSettlement(prepared,keys,packets,699));
 assert.throws(()=>assembleIndependentSettlement({...prepared,statementHash:"00".repeat(32)},keys,packets,1000));
 assert.throws(()=>assembleIndependentSettlement(prepared,keys,packets.slice(0,2),1000));
});
