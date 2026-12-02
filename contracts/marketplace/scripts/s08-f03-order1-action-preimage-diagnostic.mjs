// S08-F03 Order 1 only: compare exact finalized outbound Cell against
// candidate pre-action MessageRelaxed Cells. Read-only, no key or network access.
// These candidates are NOT a verified historical TVM c5 replay.
import {readFileSync} from 'node:fs';
import {beginCell,Dictionary,loadMessage,storeMessage} from '@ton/core';
import {getExactTransactionCellFromBlock} from './v3-testnet-block-inclusion.mjs';

const VAULT='0:6b425f427f34a370685e0c855139189758871fc54a04c9e68ee562f55036eafd';
const SHARD='(0,8000000000000000,106856247):CA096ED62A288639F7553BBD68AD19B911D32F7A2346CBD3AEDDA7BFE74A7648:1BC45F95DC1FE920D794089FF2090BF83D534FE25961AFD67485618041A589B9';
const TX_HASH='1dfba1bffcb5913fd11e15eed2b388ccd43deb361c259c148ba8fe2d188f42b6';
const MESSAGE_HASH='0df9760307224b1d6b470e6901de9d6f1c308d5d696d214d6617e0c3bb149c79';
const TEMPLATE_HASH='6fdcf6a6056d67f1d3596b1ae748561374a74a841d4993f9bb4e752ed45869ee';
const ACTION_HASH='793903de7581f3bd1a71c9920714ca89143d5948626ec4a5ead1374fa264b683';
const file=process.env.BLOCK_FILE;
if(!file)throw Error('BLOCK_FILE must point to authenticated historical refund shard bytes');
const {transactionCell}=getExactTransactionCellFromBlock(readFileSync(file),{
 account:VAULT,lt:'113481270000025',hash:TX_HASH,shardBlock:SHARD
});
const s=transactionCell.beginParse();
if(s.loadUint(4)!==7)throw Error('Wrong transaction tag');
s.skip(256+64+256+64+32);
const count=s.loadUint(15);
s.skip(4);
const messages=s.loadRef().beginParse();
if(messages.loadBit())messages.loadRef();
const outs=messages.loadDict(Dictionary.Keys.Uint(15),{
 parse:x=>x.loadRef(),
 serialize:()=>{throw Error('read-only raw transaction dictionary');}
});
messages.endParse();
if(outs.size!==count||count!==1)throw Error('Historical Vault transaction must have one outgoing message');
const raw=[...outs.values()][0];
if(raw.hash().toString('hex')!==MESSAGE_HASH)throw Error('Finalized message Cell mismatch');
const decoded=loadMessage(raw.beginParse());
if(decoded.info.type!=='internal'||decoded.info.dest?.toRawString().toLowerCase()!=='0:d011ec08afaf6619cabab8322502d89bc56dfb826eeb25f296aeeee8e3f8523d')
 throw Error('Unexpected finalized refund destination');
if(decoded.info.value.coins!==200000000n)throw Error('Unexpected finalized refund value');
const empty=beginCell().endCell();
const listHash=(message,mode)=>beginCell()
 .storeRef(empty).storeUint(0x0ec3c86d,32).storeUint(mode,8)
 .storeRef(message).endCell().hash().toString('hex');
const variants=[{name:'exact-finalized-message',cell:raw}];
const info=decoded.info;
for(const source of [null,info.src]) {
 for(const forceRef of [false,true]){
  const stripped={...info,src:source,ihrFee:0n,forwardFee:0n,createdLt:0n,createdAt:0};
  const cell=beginCell().store(storeMessage({...decoded,info:stripped},{forceRef})).endCell();
  variants.push({name:(source===null?'addr-none':'vault-source')+(forceRef?'-body-ref':'-default-body'),cell});
 }
}
const rows=variants.map(({name,cell})=>{
 const templateHash=cell.hash().toString('hex');
 const modes=[];
 for(let mode=0;mode<256;mode++)if(listHash(cell,mode)===ACTION_HASH)modes.push(mode);
 return {name,messageHash:templateHash,equalsArchivedVaultTemplate:templateHash===TEMPLATE_HASH,
  mode1ActionHash:listHash(cell,1),matchingActionModes:modes,
  matchesBothCommitments:templateHash===TEMPLATE_HASH&&modes.includes(1)};
});
const result={orderId:1,networkGlobalId:-3,
 authenticatedHistoricalTransactionHash:TX_HASH,finalizedMessageHash:MESSAGE_HASH,
 archivedPreSendTemplateHash:TEMPLATE_HASH,archivedActionListHash:ACTION_HASH,
 exactFinalizedCellReused:true,trialCandidateCount:rows.length,candidates:rows,
 candidateTemplateToActionMatch:rows.some(x=>x.matchesBothCommitments),
 historicalActionListPreimageVerified:false,
 cryptographicTemplateToChainBindingProven:false,
 signingBlocked:true,maySign:false,mayBroadcast:false,
 nextEvidenceNeeded:'Authenticated historical TVM c5 preimage or exact deterministic VM replay'
};
console.log(JSON.stringify(result,null,2));
