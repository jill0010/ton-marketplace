// Assemble pinned historical Order 1 evidence. TESTNET only; no signing or send.
import {readFileSync,writeFileSync,realpathSync} from "node:fs";
import {resolve} from "node:path";
import {Address,Cell} from "@ton/core";
import {getExactTransactionCellFromBlock} from "./v3-testnet-block-inclusion.mjs";
import {deriveTestnetReviewCandidate,prepareTestnetReviewTask} from "./v3-testnet-settlement-task-generator.mjs";
import {verifyLocalAutomaticReview} from "./v3-testnet-auto-approval-policy.mjs";
import {verifyVaultPostStateAtAuthenticatedTransaction} from "./v3-testnet-vault-account-proof.mjs";
const [manifestPath,output]=process.argv.slice(2);
if(!manifestPath||!output)throw Error("Usage: node s08-f03-order1-build-bundles.mjs <local-enrollment.json> <output.json>");
const enrollment=JSON.parse(readFileSync(manifestPath,"utf8"));
if(enrollment.networkGlobalId!==-3||!Array.isArray(enrollment.roles)||enrollment.roles.length!==4)throw Error("Four enrolled TESTNET roles required");
const expected={schemaVersion:2,networkGlobalId:-3,marketplace:Address.parse("kQDhzn6Lm4cFkA10zFpLKlQkKKYr9eUnaXdxOM0DawbSTiEM").toRawString(),
 vault:"0:6b425f427f34a370685e0c855139189758871fc54a04c9e68ee562f55036eafd",
 buyer:"0:d011ec08afaf6619cabab8322502d89bc56dfb826eeb25f296aeeee8e3f8523d",
 orderId:"1",principal:"200000000",operationId:"1",queryId:"1",epoch:1,minMasterchainSeqno:101666015,
 dispatchTemplateHash:"6fdcf6a6056d67f1d3596b1ae748561374a74a841d4993f9bb4e752ed45869ee",
 dispatchTransactionHash:"1dfba1bffcb5913fd11e15eed2b388ccd43deb361c259c148ba8fe2d188f42b6",
 dispatchMessageHash:"0df9760307224b1d6b470e6901de9d6f1c308d5d696d214d6617e0c3bb149c79",
 receiptTransactionHash:"6037d5a92e7d2c001ae8fcf53e86b783953235d7dccce529c1771ae0a50b7347",
 receiptMessageHash:"d6d7f40763d381bb3aaf550bcec00dd42bbd3baed8aed47f893f4059b7085413"};
const anchor={masterchainSeqno:101666015,masterchainRootHash:"676a5be3aad1fe0335dff8fdf1f3093f27600d873f0b6cfa74b1b7d04e744576",masterchainFileHash:"f6aaa80d06330cd35de96a1513db2459dc544da6092fb6583440c9395a40d32d",shardBlock:"(0,8000000000000000,106856247):CA096ED62A288639F7553BBD68AD19B911D32F7A2346CBD3AEDDA7BFE74A7648:1BC45F95DC1FE920D794089FF2090BF83D534FE25961AFD67485618041A589B9"};
const evidence={networkGlobalId:-3,testnetOnly:true,dispatch:{...anchor,lt:"113481270000025"},receipt:{...anchor,lt:"113481270000027"}};
const bundles=enrollment.roles.map((r,i)=>{
 const signerIndex=i===3?0:i;
 const path=k=>realpathSync(resolve(r[k]));
 const binary=path("binary"),config=path("config"),blockFile=path("blockFile"),actionListFile=path("actionListFile"),accountBocFile=path("accountBocFile");
 const policy={...r.policy,...expected,version:1,mode:"testnet-proof-review-only",signerIndex,principalNano:expected.principal};
 if(r.policy?.networkGlobalId!==-3||r.policy?.marketplace!==expected.marketplace||r.policy?.vault!==expected.vault||r.policy?.signerIndex!==signerIndex)throw Error("Enrollment identity mismatch");
 const local={binary,config,serverIndex:r.serverIndex??0};
 return {policy,evidence,localProof:{...local,dispatchBlockFile:blockFile,receiptBlockFile:blockFile,actionListFile},
 vaultProof:{policy,expectedCodeHash:r.expectedCodeHash,proof:{...anchor,transactionHash:expected.dispatchTransactionHash,transactionLt:evidence.dispatch.lt},local:{...local,blockFile,accountBocFile}}};
});
const signerBundles=bundles.slice(0,3),settlementBundle=bundles[3];
// Historical read-only checks do not issue signatures or enqueue a task.
// Each check gets a fresh unsigned statement over the same pinned facts.
// Never reuse a statement after a slow archival network query.
function freshHistoricalStatement(){
 const fields=deriveTestnetReviewCandidate({expected,signerBundles});
 return prepareTestnetReviewTask({fields,expected}).statementBoc;
}
for(const b of bundles){
 const review=verifyLocalAutomaticReview({statementBoc:freshHistoricalStatement(),...b,signerIndex:b.policy.signerIndex});
 const state=verifyVaultPostStateAtAuthenticatedTransaction({statementBoc:freshHistoricalStatement(),...b.vaultProof});
 if(!review.cryptographicEvidenceVerified||!state.storageMatched)throw Error("Proof rejected");
}
writeFileSync(output,JSON.stringify({expected,signerBundles,settlementBundle},null,2)+"\n",{flag:"wx",mode:0o600});
console.log("TESTNET_ORDER1_BUNDLES_VERIFIED; fresh state verification remains mandatory at staging");
