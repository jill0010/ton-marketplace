// F03-01 per-operation TESTNET-only evidence gate; read-only and no wallet access.
// Does not assert success solely from wallet-send acknowledgement.
import {Cell} from '@ton/core';
import {pathToFileURL} from 'node:url';
import {F03_CANDIDATES} from './s08-f03-testnet-account-preflight.mjs';
import {F03_LISTING_NFT,observeF03Listing} from './s08-f03-listing-readonly-preflight.mjs';
import {normalizeV3TestnetAddress} from './verify-v3-testnet.mjs';
import {V3_TESTNET_TREASURY} from './verify-v3-testnet-bindings.mjs';

const NETWORK='https://testnet.toncenter.com/api/v2';
const COLLECTION='0:010fe0bc01673c3e796bb19620f9a0d6ac1dcc86c0747ad5c8f7528eea566cdc';
const HASH='30dcd7d5b6fcf5968c2791e1e31ad732f2672f2986e1d6970eb03cca22d23251';
const EXPECTED={marketplace:'3ade8c1a651d0b26f4f65c5cd12a91233ef79b6747550d5b76f50ec334738e98',escrow:'b4672de5774209c33b39c6d20a2763749911b28484b5e3795cd8b165ea824f38',verifier:'b4cb9b874527773aa7d8f909879cf4721440ba631b8bbb5ca7b56bc979a6786b',coordinator:'61c4019e73d932099a7e9f1d2a6cc44769a0c67ca63f1946934186e7eb1b4a02'};
const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));

export function validateInitialListingEvidence(r){
 if(!r||r.checksPassed!==true||r.noTransactionSent!==true||r.listingAuthorized!==false||r.transactionReady!==false)throw Error('Missing F03 verified no-transaction snapshot');
 for(const role of Object.keys(EXPECTED)){
   if(r.accounts?.[role]?.state!=='active'||r.accounts[role].codeHash!==EXPECTED[role])throw Error('Unexpected isolated contract code hash '+role);
 }
 const g=r.getters||{};
 if(g['marketplace.nextProductIdV2']!=='1'||g['marketplace.nextQueryIdV2']!=='20261201'||g['marketplace.nextOrderIdV3']!=='1')throw Error('Unexpected listing counters');
 if(g['escrow.assetEscrowIdV2']!=='null'||g['marketplace.assetProductIdV2']!=='null')throw Error('Asset reserved/escrowed');
 if(r.nft?.owner!==normalizeV3TestnetAddress(V3_TESTNET_TREASURY)||r.nft?.collection!==COLLECTION||r.nft?.index!=='1')throw Error('NFT identity or owner mismatch');
 return {preflightChecked:true,transactionAuthorized:false,networkGlobalId:-3,mainnetApproved:false};
}
// Inspect the immutable collection configuration encoded in the deployed Escrow
// data cell. Do not use transaction receipt presence as proof of code/status.
export function inspectF03CollectionData(_rawData,_collection){
 // A proven schema decoder is required before accepting a configuration stage.
 // No status getter exists in NFTEscrowV2; unknown storage must fail closed.
 throw Error('ESCROW_COLLECTION_STATE_DECODER_NOT_YET_VALIDATED');
}
export async function readOnlyF03ListingEvidence(step,{fetcher=fetch,apiKey=process.env.TONCENTER_API_KEY??''}={}){
 if(!Number.isInteger(step)||step<1||step>4)throw Error('Invalid F03 step');
 if(step!==1)throw Error('Later steps blocked until collection storage evidence decoder is validated');
 const snapshot=await observeF03Listing({fetcher,apiKey});
 const result=validateInitialListingEvidence(snapshot);
 return {step,collection:COLLECTION,itemCodeHash:HASH,addresses:F03_CANDIDATES,nft:F03_LISTING_NFT,...result,
  collectionStatusVerified:false,preparationOnly:true,transactionAuthorized:false,noTransactionSent:true};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{const s=Number(process.argv[2]??'1');console.log(JSON.stringify(await readOnlyF03ListingEvidence(s),null,2));}
 catch(e){console.error('F03_LISTING_STEP_EVIDENCE_BLOCKED: '+e.message);process.exitCode=1;}
}
