import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {validateReceipt} from "./channel-testnet-pilot-reconcile.mjs";
const report=JSON.parse(readFileSync(new URL("../evidence/channel-testnet-real-pilot-3910f03d-receipts.json",import.meta.url)));
const signed={statementHash:report.statementHash},lock={orderId:report.orderId,vault:report.vault,networkGlobalId:-3,statementHash:report.statementHash,submittedOrUnknown:true};
test("exact accepted receipt can be reconciled, never another dispatch",()=>{
 assert.equal(validateReceipt(report,signed,lock).evidenceHash,report.evidenceHash);
 assert.throws(()=>validateReceipt({...report,recipientReceiptsVerified:false},signed,lock));
 assert.throws(()=>validateReceipt(report,signed,null));
 assert.throws(()=>validateReceipt(report,signed,{...lock,statementHash:"0".repeat(64)}));
});
