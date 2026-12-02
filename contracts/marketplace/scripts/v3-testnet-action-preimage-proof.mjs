// S08-F03: Verify an ACTUAL historical TVM c5 OutList preimage against
// the action_list_hash committed in an already authenticated dispatch TX.
// This is NOT a c5 reconstruction, RPC claim, wallet approval, or signing gate.
import {Cell,beginCell,loadMessageRelaxed,loadTransaction} from "@ton/core";
import {assertExactRefundMessageCells} from "./v3-testnet-refund-message-binding.mjs";
const HASH=/^[0-9a-f]{64}$/i;
const RAW=/^0:[0-9a-f]{64}$/i;
const SEND_MSG=0x0ec3c86d;
function checkedHash(v,name){
 if(typeof v!=="string"||!HASH.test(v)||/^0{64}$/i.test(v))throw Error("Invalid "+name);
 return v.toLowerCase();
}
export function verifyAuthenticatedRefundActionPreimage({
 dispatchTransactionCell,actionListBoc,storedTemplateHash,buyer,amountNano,receiptBodyHash,
 expectedSendMode=1
}){
 if(!(dispatchTransactionCell instanceof Cell))throw Error("Authenticated dispatch transaction Cell required");
 const templateHash=checkedHash(storedTemplateHash,"stored template hash");
 const bodyHash=checkedHash(receiptBodyHash,"refund body hash");
 if(typeof buyer!=="string"||!RAW.test(buyer)||!/^[1-9][0-9]*$/.test(String(amountNano)))
  throw Error("Invalid refund destination or amount");
 if(expectedSendMode!==1)throw Error("Only Vault PAY_FEES_SEPARATELY mode 1 is supported");
 if(!Buffer.isBuffer(actionListBoc)||actionListBoc.length<1||actionListBoc.length>131072)
  throw Error("Missing bounded historical c5 BOC");
 const roots=Cell.fromBoc(actionListBoc);
 if(roots.length!==1)throw Error("Exactly one c5 root required");
 const tx=loadTransaction(dispatchTransactionCell.beginParse());
 const phase=tx.description;
 if(phase.type!=="generic"||phase.aborted!==false||phase.actionPhase?.success!==true||
    phase.actionPhase.resultCode!==0||phase.actionPhase.totalActions!==1||
    phase.actionPhase.messagesCreated!==1)
  throw Error("Authenticated dispatch must record exactly one successful send action");
 const committed=phase.actionPhase.actionListHash;
 if(typeof committed!=="bigint"||committed<=0n||committed>=(1n<<256n))
  throw Error("Missing authenticated action-list commitment");
 const actionHash=roots[0].hash().toString("hex");
 if(actionHash!==committed.toString(16).padStart(64,"0"))
  throw Error("Historical c5 preimage does not match finalized action-list hash");
 // OutList 1 = prev:^(OutList 0) followed by an OutAction.
 // Do not accept unsupported actions, extra bits, refs, or multi-action lists.
 const s=roots[0].beginParse();
 const previous=s.loadRef();
 if(previous.bits.length!==0||previous.refs.length!==0)
  throw Error("Not the expected single-action OutList");
 if(s.loadUint(32)!==SEND_MSG||s.loadUint(8)!==expectedSendMode)
  throw Error("Unexpected historical send action or mode");
 const rawTemplate=s.loadRef();
 s.endParse();
 // In Acton/Tolk OutMessage is: struct OutMessage { messageCell: cell }.
 // refundMessage.toCell() serializes the OutMessage wrapper as a Cell
 // containing one reference to the underlying MessageRelaxed cell.
 // OutMessage.send() (SENDRAWMSG) passes that inner Cell directly into c5.
 // Thus the authenticated pre-send template is the WRAPPER hash, not the
 // raw send action's message hash. Never replace the archived stored hash.
 const rawMessageHash=rawTemplate.hash().toString("hex");
 const wrapped=beginCell().storeRef(rawTemplate).endCell();
 if(wrapped.hash().toString("hex")!==templateHash)
  throw Error("Actual c5 MessageRelaxed wrapped as Tolk OutMessage does not match stored pre-send template");
 const message=loadMessageRelaxed(rawTemplate.beginParse());
 if(message.info.type!=="internal"||message.info.dest?.toRawString().toLowerCase()!==buyer.toLowerCase()||
    message.info.value.coins!==BigInt(amountNano)||
    message.body.hash().toString("hex")!==bodyHash||
    message.info.bounced!==false)
  throw Error("Actual c5 send action not bound to expected refund");
 return {
  dispatchTransactionHash:dispatchTransactionCell.hash().toString("hex"),
  committedActionListHash:actionHash,storedTemplateHash:templateHash,
  c5MessageCellHash:rawMessageHash,
  reconstructedOutMessageCellHash:wrapped.hash().toString("hex"),
  tolkOutMessageWrapperBindingVerified:true,
  refundBodyHash:bodyHash,actionListPreimageVerified:true,
  exactOneSendActionVerified:true,templateActionBindingVerified:true,
  // An authenticated c5 preimage is one required input, not final authorization.
  independentSignerApproved:false,maySign:false,mayBroadcast:false
 };
}

// Join the committed single c5 send action to the unique exact outbound/inbound
// message using the SAME dispatch transaction Cell. This is a read-only proof
// component; callers must separately authenticate both transaction inclusions.
export function verifyRefundActionToChainBinding({dispatchTransactionCell,receiptTransactionCell,actionListBoc,storedTemplateHash,source,buyer,amountNano,receiptBodyHash,actualMessageHash}) {
 const action=verifyAuthenticatedRefundActionPreimage({dispatchTransactionCell,actionListBoc,storedTemplateHash,buyer,amountNano,receiptBodyHash});
 const wire=assertExactRefundMessageCells(dispatchTransactionCell,receiptTransactionCell,{source,recipient:buyer,amountNano,messageHash:actualMessageHash,receiptBodyHash});
 if(action.dispatchTransactionHash!==wire.dispatchTransactionHash||action.committedActionListHash!==wire.dispatchActionListHash||action.refundBodyHash!==wire.recipientMessageBodyHash||wire.dispatchActionCount!==1||wire.dispatchMessagesCreated!==1)
  throw Error("Historical c5 and exact chain message commitments disagree");
 return {...action,...wire,actionListPreimageVerified:true,templateToExactMessageBindingVerified:true,authenticatedHistoricalFinality:false,independentSignerApproved:false,maySign:false,mayBroadcast:false};
}
