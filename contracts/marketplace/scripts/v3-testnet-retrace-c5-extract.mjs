// S08-F03: extract the actual final TVM c5 OutList preimage from an
// official Acton testnet retrace VM log and validate its commitment against
// the EXACT archived dispatch transaction Cell. No signing or broadcasting.
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {Cell} from "@ton/core";
import {verifyAuthenticatedRefundActionPreimage} from "./v3-testnet-action-preimage-proof.mjs";
const EXPECTED_DISPATCH="1dfba1bffcb5913fd11e15eed2b388ccd43deb361c259c148ba8fe2d188f42b6";
const EXPECTED_C5_COMMITMENT="793903de7581f3bd1a71c9920714ca89143d5948626ec4a5ead1374fa264b683";
const EXPECTED_TEMPLATE="6fdcf6a6056d67f1d3596b1ae748561374a74a841d4993f9bb4e752ed45869ee";
const BUYER="0:d011ec08afaf6619cabab8322502d89bc56dfb826eeb25f296aeeee8e3f8523d";
const BODY="d6d7f40763d381bb3aaf550bcec00dd42bbd3baed8aed47f893f4059b7085413";
const SHA=/^[0-9a-f]{64}$/i;
export function verifyReplayC5Log(vmLog,dispatchTransactionBoc){
 if(typeof vmLog!=="string"||vmLog.length<1||vmLog.length>2*1024*1024)
  throw Error("Missing bounded historical VM replay log");
 if(!Buffer.isBuffer(dispatchTransactionBoc)||dispatchTransactionBoc.length<1||dispatchTransactionBoc.length>100000)
  throw Error("Missing bounded historical dispatch transaction BOC");
 const matches=[...vmLog.matchAll(/^final c5:\s*C\{([0-9a-f]+)\}\s*$/gim)];
 if(matches.length!==1||matches[0][1].length%2!==0)
  throw Error("Expected exactly one full final c5 BOC in VM log");
 const raw=Buffer.from(matches[0][1],"hex");
 if(raw.length>131072)throw Error("Unbounded final c5 BOC");
 const roots=Cell.fromBoc(raw);
 if(roots.length!==1)throw Error("Invalid final c5 root count");
 if(roots[0].hash().toString("hex")!==EXPECTED_C5_COMMITMENT)
  throw Error("Replayed c5 does not match historically committed action_list_hash");
 const transactions=Cell.fromBoc(dispatchTransactionBoc);
 if(transactions.length!==1||transactions[0].hash().toString("hex")!==EXPECTED_DISPATCH)
  throw Error("Historical dispatch transaction BOC hash mismatch");
 const proof=verifyAuthenticatedRefundActionPreimage({
  dispatchTransactionCell:transactions[0],actionListBoc:raw,
  storedTemplateHash:EXPECTED_TEMPLATE,buyer:BUYER,
  amountNano:"200000000",receiptBodyHash:BODY
 });
 if(proof.committedActionListHash!==EXPECTED_C5_COMMITMENT||
    proof.dispatchTransactionHash!==EXPECTED_DISPATCH||
    proof.actionListPreimageVerified!==true||
    proof.templateActionBindingVerified!==true||proof.maySign!==false)
  throw Error("Untrusted authenticated replay c5 result");
 return {raw,report:{
  source:"official Acton --net testnet VM final c5",
  networkGlobalId:-3,
  dispatchTransactionHash:EXPECTED_DISPATCH,
  committedActionListHash:EXPECTED_C5_COMMITMENT,
  templateHash:EXPECTED_TEMPLATE,
  buyer:BUYER,amountNano:"200000000",receiptBodyHash:BODY,
  c5RootHash:roots[0].hash().toString("hex"),
  c5FromHistoricalReplay:true,
  c5BytewiseMatchedAuthenticatedTransaction:true,
  exactOneSendActionVerified:true,
  templateActionBindingVerified:true,
  actionListPreimageVerified:true,
  // Action causality evidence alone does not authorize remote signers.
  independentlyReviewedSignerCustody:false,
  signerPolicyApproved:false,maySign:false,mayBroadcast:false
 }};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
 const [vmLogFile,transactionFile,outputDirectory]=process.argv.slice(2);
 if(!vmLogFile||!transactionFile||!outputDirectory)
  throw Error("Usage: node v3-testnet-retrace-c5-extract.mjs <vm.log> <refund-transaction.boc> <output-dir>");
 const {raw,report}=verifyReplayC5Log(readFileSync(resolve(vmLogFile),"utf8"),readFileSync(resolve(transactionFile)));
 const dir=resolve(outputDirectory);mkdirSync(dir,{recursive:true});
 writeFileSync(join(dir,"verified-c5.boc"),raw);
 writeFileSync(join(dir,"retrace-c5-verification.json"),JSON.stringify(report,null,2)+"\n");
 console.log(JSON.stringify(report,null,2));
}
