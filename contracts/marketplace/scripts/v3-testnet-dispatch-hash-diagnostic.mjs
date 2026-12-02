// Testnet-only diagnostics for the pre-send Vault message hash versus
// authenticated on-chain refund Message hash. No signatures or transactions.
import {Address,beginCell,storeMessage} from '@ton/core';
const vault=Address.parse('0:6b425f427f34a370685e0c855139189758871fc54a04c9e68ee562f55036eafd');
const buyer=Address.parse('0:d011ec08afaf6619cabab8322502d89bc56dfb826eeb25f296aeeee8e3f8523d');
const stored='6fdcf6a6056d67f1d3596b1ae748561374a74a841d4993f9bb4e752ed45869ee';
const onchain='0df9760307224b1d6b470e6901de9d6f1c308d5d696d214d6617e0c3bb149c79';
const body=beginCell().storeUint(0x72730506,32).storeUint(1,64).storeUint(1,64).storeUint(1,64).storeCoins(200000000n).endCell();
const bodyHash=body.hash().toString('hex');
if(bodyHash!=='d6d7f40763d381bb3aaf550bcec00dd42bbd3baed8aed47f893f4059b7085413')throw Error('Actual refund body mismatch');
const fixtures=[];
for(const source of [null,vault]){
 for(const bounce of [true,false]){
  for(const ihrDisabled of [true,false]){
   for(const value of [200000000n,0n]){
    for(const bodyAsRef of [true,false]){
     // All message action templates use zeroed time, lt and fees before action phase.
     const info={type:'internal',ihrDisabled,bounce,bounced:false,src:source,dest:buyer,value:{coins:value},ihrFee:0n,forwardFee:0n,createdLt:0n,createdAt:0};
     const msg={info,body};
     const cell=beginCell().store(storeMessage(msg,{forceRef:bodyAsRef})).endCell();
     fixtures.push({source:source===null?'addr_none':'vault',bounce,ihrDisabled,value:String(value),bodyAsRef,hash:cell.hash().toString('hex')});
    }
   }
  }
 }
}
// Tolk's createMessage(...).toCell() can use a different pre-action TL-B
// envelope than @ton/core's storeMessage. These 32 combinations are a
// diagnostic sample, not exhaustive proof of a missing template.
// Additional serialized-message identity checks are intentionally confined
// to this offline diagnostic; a full Message Cell hash changes whenever the
// action phase fills source address, created_lt, created_at, or forwarding fee.
const hits=fixtures.filter(v=>v.hash===stored||v.hash===onchain);
const identicalHashes=stored===onchain;
const reconstructionUnresolved=!hits.some(v=>v.hash===stored);

const outcome={storedHash:stored,actualFullMessageHash:onchain,bodyHash,matchedPreSendTemplates:hits,matchesStoredPreSendTemplate:hits.some(v=>v.hash===stored),matchesActualFullMessageTemplate:hits.some(v=>v.hash===onchain),testedTemplateCount:fixtures.length,identicalHashes,reconstructionUnresolved,unprovenMessagesStillSeparated:true,authenticatedActionListEvidence:false,cryptographicTemplateToChainBindingProven:false,maySign:false,mayBroadcast:false,reason:'UNPROVEN_PRE_SEND_TO_ONCHAIN_MESSAGE_HASH_BINDING'};
console.log(JSON.stringify(outcome,null,2));
// This is a diagnostic, not a successful binding assertion. A mismatch is
// actionable evidence of missing template-layout coverage, not permission to
// sign, broadcast or declare the template/chain mapping proven.
if (!outcome.matchesStoredPreSendTemplate) {
  console.error('F03_TEMPLATE_RECONSTRUCTION_UNRESOLVED: true');
  console.error('F03_01_AND_S09_REMAIN_BLOCKED: true');
}
