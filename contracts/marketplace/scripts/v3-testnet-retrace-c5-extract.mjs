// S08-F03: extract the actual final TVM c5 OutList preimage from an
// official Acton testnet retrace VM log and validate its commitment against
// the EXACT archived dispatch transaction Cell. No signing or broadcasting.
import {readFileSync,writeFileSync,mkdirSync} from "node:fs";
import {resolve,join} from "node:path";
import {pathToFileURL} from "node:url";
import {Cell,Address,loadMessageRelaxed,loadTransaction,beginCell,storeMessageRelaxed} from "@ton/core";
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
 const tx=loadTransaction(transactions[0].beginParse());
 const ap=tx.description?.actionPhase;
 if(tx.description?.type!=="generic"||tx.description.aborted!==false||
    ap?.success!==true||ap.resultCode!==0||ap.totalActions!==1||ap.messagesCreated!==1||
    ap.actionListHash!==BigInt("0x"+EXPECTED_C5_COMMITMENT))
  throw Error("Authenticated dispatch action phase not a single successful refund");
 const list=roots[0].beginParse();
 const previous=list.loadRef();
 if(previous.bits.length!==0||previous.refs.length!==0||
    list.loadUint(32)!==0x0ec3c86d||list.loadUint(8)!==1)
  throw Error("Replay c5 is not the exact one-action send-mode-1 OutList");
 const template=list.loadRef();
 list.endParse();
 const send=loadMessageRelaxed(template.beginParse());
 if(send.info.type!=="internal"||send.info.dest?.toRawString().toLowerCase()!==BUYER||
    send.info.value.coins!==200000000n||send.info.bounced!==false||
    send.body.hash().toString("hex")!==BODY)
  throw Error("Replay c5 does not send the expected refund destination/amount/body");
 const actionTemplateHash=template.hash().toString("hex");
 const canonicalActionTemplate=beginCell().store(storeMessageRelaxed(send)).endCell();
 const canonicalActionHash=canonicalActionTemplate.hash().toString("hex");
 // Acton/Tolk standard library defines OutMessage as
 //   struct OutMessage { messageCell: cell }
 // Struct.toCell() serializes the cell field as a reference; .send() emits
 // the raw messageCell via SENDRAWMSG. Check the exact historical wrapper.
 const wrappedOutMessage=beginCell().storeRef(template).endCell();
 const wrappedOutMessageHash=wrappedOutMessage.hash().toString("hex");
 const outMessageStructHashMatchesStored=wrappedOutMessageHash===EXPECTED_TEMPLATE;
 const templateMatched=actionTemplateHash===EXPECTED_TEMPLATE;
 // Diagnostic only: compare the ACTUAL relaxed action to candidate relaxed
 // source encodings. Never claim on-chain binding from any candidate.
 const relaxedVariants=[];
 for(const source of [undefined,null,send.info.src]){
  try{
   const candidate=beginCell().store(storeMessageRelaxed({...send,info:{...send.info,src:source}})).endCell();
   relaxedVariants.push({source:source==null?"none":"original",hash:candidate.hash().toString("hex")});
  }catch{}
 }
 const candidateStoredHashMatch=relaxedVariants.some(x=>x.hash===EXPECTED_TEMPLATE);
 // The stored hash is produced before .send(), using refundMessage.toCell().
 // Test *only* the exact same parsed fields under valid MessageRelaxed storage
 // layouts; every candidate must preserve recipient, amount and message body.
 const serializationLayouts=[];
 for(const forceRef of [true,false]){
  try{
   const c=beginCell().store(storeMessageRelaxed(send,{forceRef})).endCell();
   serializationLayouts.push({forceRef,hash:c.hash().toString("hex")});
  }catch(e){serializationLayouts.push({forceRef,error:String(e.message)});}
 }
 const encodingOnlyStoredHashMatch=serializationLayouts.some(x=>x.hash===EXPECTED_TEMPLATE);
 // Narrow, deterministic comparison of actual MessageRelaxed send fields
 // against plausible pre-send builder fields. This is NOT proof of historical
 // toCell() serialization or authorization, even if one candidate matches.
 const preSendFieldCandidates=[];
 const sourceOptions=[{name:"none",src:null},{name:"vault",src:Address.parse("0:6b425f427f34a370685e0c855139189758871fc54a04c9e68ee562f55036eafd")}];
 for(const {name:sourceName,src} of sourceOptions){
  for(const bounce of [false,true]){
   for(const ihrDisabled of [false,true]){
    for(const bounced of [false,true]){
     for(const forceRef of [false,true]){
      try{
       const info={...send.info,src,bounce,bounced,ihrDisabled};
       const candidate=beginCell().store(storeMessageRelaxed({...send,info},{forceRef})).endCell();
       const hash=candidate.hash().toString("hex");
       if(hash===EXPECTED_TEMPLATE||hash===actionTemplateHash)
        preSendFieldCandidates.push({sourceName,bounce,bounced,ihrDisabled,forceRef,hash,
         matchesStoredTemplate:hash===EXPECTED_TEMPLATE,matchesC5Action:hash===actionTemplateHash});
      }catch{}
     }
    }
   }
  }
 }
 const reconstructedPreSendCandidateFound=preSendFieldCandidates.some(c=>c.matchesStoredTemplate);
 // The historical on-chain template is the OutMessage.toCell() wrapper;
 // the c5 send action commits to its inner MessageRelaxed. Verify BOTH.
 const strict=verifyAuthenticatedRefundActionPreimage({
  dispatchTransactionCell:transactions[0],actionListBoc:raw,
  storedTemplateHash:EXPECTED_TEMPLATE,buyer:BUYER,
  amountNano:"200000000",receiptBodyHash:BODY
 });
 if(!strict.templateActionBindingVerified||
    strict.tolkOutMessageWrapperBindingVerified!==true||
    !outMessageStructHashMatchesStored||strict.maySign!==false||strict.mayBroadcast!==false)
  throw Error("Tolk OutMessage wrapper did not match authenticated historical c5 or policy");

 return {raw,report:{
  source:"official Acton --net testnet VM final c5",
  networkGlobalId:-3,
  dispatchTransactionHash:EXPECTED_DISPATCH,
  committedActionListHash:EXPECTED_C5_COMMITMENT,
  storedTemplateHash:EXPECTED_TEMPLATE,
  actionSendTemplateHash:actionTemplateHash,
  outMessageStructHash:wrappedOutMessageHash,
  outMessageStructHashMatchesStored,
  canonicalMessageRelaxedHash:canonicalActionHash,
  canonicalMessageRelaxedMatchesStoredHash:canonicalActionHash===EXPECTED_TEMPLATE,
  diagnosticsRelaxedVariants:relaxedVariants,
  candidateStoredHashMatch,
  serializationLayouts,
  encodingOnlyStoredHashMatch,
  preSendFieldCandidates,
  reconstructedPreSendCandidateFound,
  historicalBuilderSerializationProven:false,
  exactActionAndCanonicalMessageRelaxedSameHash:canonicalActionHash===actionTemplateHash,
  actionSendTemplateMatchesStoredHash:templateMatched,
  buyer:BUYER,amountNano:"200000000",receiptBodyHash:BODY,
  c5RootHash:roots[0].hash().toString("hex"),
  c5FromHistoricalReplay:true,
  c5BytewiseMatchedAuthenticatedTransaction:true,
  exactOneSendActionVerified:true,
  templateActionBindingVerified:outMessageStructHashMatchesStored,
  tolkOutMessageWrapperBindingVerified:true,
  actionListPreimageVerified:true,
  refundDestinationAmountAndBodyVerified:true,
  strictTemplateHashMismatch:!outMessageStructHashMatchesStored,
  directMessageHashDiffersFromWrappedTemplate:!templateMatched,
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
