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

import { readFileSync } from "node:fs";
test("historical attestor cannot collect three validator secrets or submit without explicit approval",()=>{
 const src=readFileSync(new URL("./attest-v3-testnet-reserve-refund.mjs",import.meta.url),"utf8");
 assert.doesNotMatch(src,/V3_VALIDATOR_["']|V3_VALIDATOR_0_SEED|createPrivateKey/);
 assert.match(src,/V3_INDEPENDENT_SETTLEMENT_FILE/);
 assert.match(src,/V3_TESTNET_ATTESTATION_SUBMIT_APPROVED/);
 assert.match(src,/verifierValidatorKey/);
 assert.match(src,/assembleIndependentSettlement/);
 const workflow=readFileSync(new URL("../../../.github/workflows/s07-09-existing-pair-testnet-transaction.yml",import.meta.url),"utf8");
 assert.match(workflow,/needs: retired-s07-funded-workflow/);
 assert.match(workflow,/Block completed S07-09 testnet purchase and centralized signing/);
});

 test("explicit mainnet offline domain rejects cross-network packets and default testnet assembly",()=>{
 const main=prepareIndependentSettlement({...fields,networkGlobalId:-239});
 const cell=Cell.fromBoc(Buffer.from(main.statementBoc,"base64"))[0];
 const mainPackets=[0,1,2].map(i=>signApprovedStatement(cell,main.statementHash,i,randomBytes(32).toString("hex")));
 const mainKeys=mainPackets.map(p=>p.publicKey);
 assert.throws(()=>assembleIndependentSettlement(main,mainKeys,mainPackets,1000));
 assert.throws(()=>assembleIndependentSettlement(prepared,keys,packets,1000,-239));
 assert.throws(()=>assembleIndependentSettlement(main,keys,packets,1000,-239));
 assert.throws(()=>prepareIndependentSettlement({...fields,networkGlobalId:0}));
 assert.ok(assembleIndependentSettlement(main,mainKeys,mainPackets,1000,-239));
 });

test("schema-2 verifier statement assembles exact detached 3/3 bundle offline",()=>{
 const fields2={...fields,schemaVersion:2,dispatchTemplateHash:"8".repeat(64)};
 const prepared2=prepareIndependentSettlement(fields2);
 const cell2=Cell.fromBoc(Buffer.from(prepared2.statementBoc,"base64"))[0];
 const packets2=[0,1,2].map(i=>signApprovedStatement(cell2,prepared2.statementHash,i,randomBytes(32).toString("hex")));
 const keys2=packets2.map(p=>p.publicKey);
 const result=assembleIndependentSettlement(prepared2,keys2,packets2,1000).beginParse();
 assert.equal(result.loadUint(32),0x72730503);
 assert.equal(result.loadRef().hash().toString("hex"),prepared2.statementHash);
 assert.ok(result.loadRef());
 result.endParse();
 assert.throws(()=>assembleIndependentSettlement(prepared2,keys2,packets2.slice(0,2),1000));
 assert.throws(()=>assembleIndependentSettlement(prepared2,keys2,packets2,1601));
 assert.throws(()=>assembleIndependentSettlement({...prepared2,statementHash:"0".repeat(64)},keys2,packets2,1000));
 const cross=prepareIndependentSettlement({...fields2,networkGlobalId:-239});
 assert.throws(()=>assembleIndependentSettlement(cross,keys2,packets2,1000));
});
