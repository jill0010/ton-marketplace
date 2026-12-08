// Read-only exact V4 collection-state progression for the first disposable fixture.
import {Address,Cell,Dictionary} from '@ton/core';
import {normalizeV3TestnetAddress} from './verify-v3-testnet.mjs';
const COLLECTION='0:010fe0bc01673c3e796bb19620f9a0d6ac1dcc86c0747ad5c8f7528eea566cdc';
const MARKET='kQC_fux1UcmzjV4L58gX3gCQuFK2XOA88AZeb-ApjP3rgtiU';
const ESCROW='kQCchTpT7uts2FkjxXNOasOmzu9tpgTjWol2jiHQgOHsY_oK';
const HASH='30dcd7d5b6fcf5968c2791e1e31ad732f2672f2986e1d6970eb03cca22d23251';
export function inspectV4CollectionData(rawData,collection=COLLECTION){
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
 if(!owner||!market||normalizeV3TestnetAddress(owner.toRawString())!==normalizeV3TestnetAddress('0QDQEewIr69mGcq6uDIlAtibxW37gm7rJfKWru7o4_hSPbzu')||normalizeV3TestnetAddress(market.toRawString())!==normalizeV3TestnetAddress(MARKET))throw Error('Escrow root owner/marketplace mismatch');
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
 const hasPrices=col.loadBit();
 if(hasPrices)throw Error("Unexpected pending single-approval prices");
 if(col.loadBit())throw Error("Unexpected quarantined NFT");
 if(col.loadBit())throw Error("Escrow intake paused");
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

const phase=Number(process.argv[2]);
if(![1,2,3,4].includes(phase)||process.env.UNIFIED_V4_TESTNET_LISTING_APPROVED!=='true'||process.env.UNIFIED_V4_F03_NETWORK_GLOBAL_ID!=='-3'||process.env.GITHUB_REF!=='refs/heads/feature/v4-unified'||process.env.GITHUB_RUN_ATTEMPT!=='1')throw Error('Invalid testnet listing preflight');
const url=new URL('https://testnet.toncenter.com/api/v2/getAddressInformation');
url.searchParams.set('address',ESCROW);
const res=await fetch(url,{headers:{'X-API-Key':process.env.TONCENTER_API_KEY},redirect:'error',signal:AbortSignal.timeout(20000)});
if(!res.ok)throw Error('Escrow RPC unavailable');
const body=await res.json();
if(body.ok!==true||body.result?.state!=='active')throw Error('Escrow not active');
const row=inspectV4CollectionData(body.result.data);
const target=[[null,null,null],[2,null,null],[2,3,HASH],[1,3,HASH]][phase-1];
if(row.nextEscrowId!=='1'||row.status!==target[0]||row.itemKind!==target[1]||row.itemHash!==target[2])throw Error('Unexpected collection phase '+phase);
console.log(JSON.stringify({phase,collection:COLLECTION,verified:true,noTransactionSent:true,mainnetApproved:false}));
