// F03-01 per-operation TESTNET-only evidence gate; read-only and no wallet access.
// Does not assert success solely from wallet-send acknowledgement.
import {Address,Cell,Dictionary} from '@ton/core';
import {pathToFileURL} from 'node:url';
import {F03_REFRESHED_CANDIDATES as F03_CANDIDATES} from './s08-f03-deployment-step-preflight.mjs';
import {F03_LISTING_NFT,observeF03Listing} from './s08-f03-listing-readonly-preflight.mjs';
import {normalizeV3TestnetAddress} from './verify-v3-testnet.mjs';
import {V3_TESTNET_OWNER} from './verify-v3-testnet-bindings.mjs';

const NETWORK='https://testnet.toncenter.com/api/v2';
const COLLECTION='0:010fe0bc01673c3e796bb19620f9a0d6ac1dcc86c0747ad5c8f7528eea566cdc';
const HASH='30dcd7d5b6fcf5968c2791e1e31ad732f2672f2986e1d6970eb03cca22d23251';
const EXPECTED={marketplace:'3ade8c1a651d0b26f4f65c5cd12a91233ef79b6747550d5b76f50ec334738e98',escrow:'b4672de5774209c33b39c6d20a2763749911b28484b5e3795cd8b165ea824f38',verifier:'6b58ba34fdd9b8ffbde706425f79334cc3e6956f46911a407bb84babff204b4e',coordinator:'61c4019e73d932099a7e9f1d2a6cc44769a0c67ca63f1946934186e7eb1b4a02'};
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));

export function validateInitialListingEvidence(r){
 if(!r||r.checksPassed!==true||r.noTransactionSent!==true||r.listingAuthorized!==false||r.transactionReady!==false)throw Error('Missing F03 verified no-transaction snapshot');
 for(const role of Object.keys(EXPECTED)){
   if(r.accounts?.[role]?.state!=='active'||r.accounts[role].codeHash!==EXPECTED[role])throw Error('Unexpected isolated contract code hash '+role);
 }
 const g=r.getters||{};
 if(g['marketplace.nextProductIdV2']!=='1'||g['marketplace.nextQueryIdV2']!=='20261203'||g['marketplace.nextOrderIdV3']!=='1')throw Error('Unexpected listing counters');
 if(g['escrow.assetEscrowIdV2']!=='null'||g['marketplace.assetProductIdV2']!=='null')throw Error('Asset reserved/escrowed');
 if(r.nft?.owner!==normalizeV3TestnetAddress(V3_TESTNET_OWNER)||r.nft?.collection!==COLLECTION||r.nft?.index!=='1')throw Error('NFT identity or owner mismatch');
 return {preflightChecked:true,transactionAuthorized:false,networkGlobalId:-3,mainnetApproved:false};
}
// Inspect the immutable collection configuration encoded in the deployed Escrow
// data cell. Do not use transaction receipt presence as proof of code/status.
export function inspectF03CollectionData(rawData,collection=COLLECTION){
 // NFTEscrowV2Storage: owner:MsgAddress, marketplace:MsgAddress,
 // records:HashmapE(64,^record), assetToEscrow:HashmapE(267,64),
 // nextEscrowId:uint64, queryToEscrow:HashmapE(64,64), callbacks:^Cell
 // CallbackStorage: depositCallbacks:HashmapE(64,^callback),
 // releaseStorage:^Cell, refundStorage:^Cell, collectionStorage:^Cell
 // CollectionStorage: collections:HashmapE(267,uint8),
 // collectionItemCodes:HashmapE(267,^itemCode).
 // Strict end-of-slice checks ensure this decoder never silently accepts
 // an incompatible code version or a shifted storage layout.
 if(typeof rawData!=='string'||!/^[A-Za-z0-9+/]+={0,2}$/.test(rawData))throw Error('Missing Escrow data BOC');
 const cells=Cell.fromBoc(Buffer.from(rawData,'base64'));
 if(cells.length!==1)throw Error('Escrow data BOC root count mismatch');
 const root=cells[0].beginParse();
 const owner=root.loadAddress(),market=root.loadAddress();
 if(!owner||!market||normalizeV3TestnetAddress(owner.toRawString())!==normalizeV3TestnetAddress('0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu')||normalizeV3TestnetAddress(market.toRawString())!==normalizeV3TestnetAddress(F03_CANDIDATES.marketplace))throw Error('Escrow root owner/marketplace mismatch');
 root.loadDict(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell());
 root.loadDict(Dictionary.Keys.Address(),Dictionary.Values.BigUint(64));
 const nextEscrowId=root.loadUintBig(64);
 root.loadDict(Dictionary.Keys.BigUint(64),Dictionary.Values.BigUint(64));
 const callbacks=root.loadRef();
 if(root.remainingBits!==0||root.remainingRefs!==0)throw Error('Escrow root layout mismatch');
 const cb=callbacks.beginParse();
 cb.loadDict(Dictionary.Keys.BigUint(64),Dictionary.Values.Cell());
 cb.loadRef();cb.loadRef();
 const collectionsCell=cb.loadRef();
 if(cb.remainingBits!==0||cb.remainingRefs!==0)throw Error('Escrow callback layout mismatch');
 const col=collectionsCell.beginParse();
 const statuses=col.loadDict(Dictionary.Keys.Address(),Dictionary.Values.Uint(8));
 const codes=col.loadDict(Dictionary.Keys.Address(),Dictionary.Values.Cell());
 if(col.remainingBits!==0||col.remainingRefs!==0)throw Error('Escrow collection layout mismatch');
 const key=Address.parse(collection);
 const status=statuses.get(key)??null;
 const value=codes.get(key);
 let itemKind=null,itemHash=null;
 if(value){
   const codeSlice=value.beginParse();
   itemKind=codeSlice.loadUint(8);
   const itemCode=codeSlice.loadRef();
   if(codeSlice.remainingBits!==0||codeSlice.remainingRefs!==0)throw Error('Escrow item code layout mismatch');
   itemHash=itemCode.hash().toString('hex');
 }
 return {owner:normalizeV3TestnetAddress(owner.toRawString()),marketplace:normalizeV3TestnetAddress(market.toRawString()),nextEscrowId:nextEscrowId.toString(),status,itemKind,itemHash,collection:normalizeV3TestnetAddress(collection),schemaVerified:true};
}
// Verify the exact collection-state sequence without minting, transferring or
// approving any transaction. These are state-machine preconditions, not signatures.
export function verifyF03CollectionStep(step,collectionEvidence){
 if(!Number.isInteger(step)||step<1||step>4)throw Error('Invalid F03 collection step');
 if(!collectionEvidence||collectionEvidence.schemaVerified!==true||collectionEvidence.nextEscrowId!=='1')throw Error('Missing valid Escrow collection storage proof');
 const {status,itemKind,itemHash}=collectionEvidence;
 if(step===1 && (status!==null||itemKind!==null||itemHash!==null))throw Error('Step 1 requires absent collection status and Item Code');
 if(step===2 && (status!==2||itemKind!==null||itemHash!==null))throw Error('Step 2 requires paused collection and no Item Code');
 if(step===3 && (status!==2||itemKind!==3||itemHash!==HASH))throw Error('Step 3 requires paused collection with exact Item Code');
 if(step===4 && (status!==1||itemKind!==3||itemHash!==HASH))throw Error('Step 4 requires enabled collection with exact Item Code');
 return {step,collectionStateVerified:true,transactionAuthorized:false};
}
// Post-operation proof: compare the observed storage to the expected state of the
// particular operation. This is separate from readiness for the NEXT operation.
// No status is inferred from a wallet submission or a successful runner exit.
export function verifyF03CollectionPostflight(step,collectionEvidence){
 if(!Number.isInteger(step)||step<1||step>3)throw Error('Invalid F03 postflight step');
 if(!collectionEvidence||collectionEvidence.schemaVerified!==true||collectionEvidence.nextEscrowId!=='1')throw Error('Missing valid Escrow collection storage proof');
 const {status,itemKind,itemHash}=collectionEvidence;
 if(step===1 && (status!==2||itemKind!==null||itemHash!==null))throw Error('Step 1 pause not observed on-chain');
 if(step===2 && (status!==2||itemKind!==3||itemHash!==HASH))throw Error('Step 2 item code not observed on-chain');
 if(step===3 && (status!==1||itemKind!==3||itemHash!==HASH))throw Error('Step 3 collection activation not observed on-chain');
 return {step,postflightObserved:true,transactionAuthorized:false,noTransactionSent:true};
}
// Shared live observation: the run verifies all pinned contracts and the exact
// Treasury-owned NFT before decoding the actual Escrow collection BOC.
// This stays read-only and does not assume a particular stage.
export async function observeF03CollectionProgress({fetcher=fetch,apiKey=process.env.TONCENTER_API_KEY??''}={}){
 const snapshot=await observeF03Listing({fetcher,apiKey});
 const baseline=validateInitialListingEvidence(snapshot);
 const url=new URL(NETWORK+'/getAddressInformation');
 url.searchParams.set('address',F03_CANDIDATES.escrow);
 const response=await fetcher(url.toString(),{redirect:'error',headers:apiKey?{'X-API-Key':apiKey}:{}});
 if(!response.ok)throw Error('Escrow storage RPC HTTP '+response.status);
 const payload=await response.json();
 if(payload.ok!==true||payload.result?.state!=='active'||typeof payload.result?.data!=='string')throw Error('Missing active Escrow data BOC');
 const decoded=inspectF03CollectionData(payload.result.data,COLLECTION);
 // Exactly one of the four possible phases may match. Unknown state is unsafe.
 const available=[1,2,3,4].filter(s=>{try{verifyF03CollectionStep(s,decoded);return true;}catch{return false;}});
 if(available.length!==1)throw Error('F03 collection state not in a recognized staged phase');
 return {collection:COLLECTION,itemCodeHash:HASH,addresses:F03_CANDIDATES,nft:F03_LISTING_NFT,
  ...baseline,collectionEvidence:decoded,availableNextStep:available[0],
  preparationOnly:true,transactionAuthorized:false,noTransactionSent:true};
}
export async function readOnlyF03ListingEvidence(step,opts={}){
 if(!Number.isInteger(step)||step<1||step>4)throw Error('Invalid F03 step');
 const current=await observeF03CollectionProgress(opts);
 const gate=verifyF03CollectionStep(step,current.collectionEvidence);
 return {...current,step,collectionStatusVerified:gate.collectionStateVerified};
}
export async function readOnlyF03CollectionPostflight(step,opts={}){
 if(!Number.isInteger(step)||step<1||step>3)throw Error('Invalid F03 postflight step');
 const current=await observeF03CollectionProgress(opts);
 const result=verifyF03CollectionPostflight(step,current.collectionEvidence);
 return {...current,step,...result,transactionAuthorized:false,noTransactionSent:true};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const arg=process.argv[2]??'progress';
  let result;
  if(arg==='progress')result=await observeF03CollectionProgress();
  else if(arg==='postflight')result=await readOnlyF03CollectionPostflight(Number(process.argv[3]));
  else result=await readOnlyF03ListingEvidence(Number(arg));
  console.log(JSON.stringify(result,null,2));
 }catch(e){console.error('F03_LISTING_STEP_EVIDENCE_BLOCKED: '+e.message);process.exitCode=1;}
}
