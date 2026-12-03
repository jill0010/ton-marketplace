// F03 isolated Treasury-seller listing: live TESTNET observation only.
// Never opens wallets, reads mnemonic, signs, or broadcasts a transaction.
import {Address,Cell,beginCell} from '@ton/core';
import {pathToFileURL} from 'node:url';
import {F03_REFRESHED_CANDIDATES as F03_CANDIDATES} from './s08-f03-deployment-step-preflight.mjs';
import {validateF03Candidates} from './s08-f03-testnet-account-preflight.mjs';
import {normalizeV3TestnetAddress,parseV3ContractCode} from './verify-v3-testnet.mjs';
import {decodeV3IntegerGetter} from './verify-v3-production-testnet-bindings.mjs';
import {decodeAddressGetter,V3_TESTNET_OWNER,V3_TESTNET_TREASURY} from './verify-v3-testnet-bindings.mjs';

export const F03_LISTING_NFT='0:24ef755d50c766fc7f5160b3557e31da1007c30be7d59b6b386dcfd7ebaf5764';
const ENDPOINT='https://testnet.toncenter.com/api/v2';
const DELAY=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function request(url,opts,fetcher){
  for(let i=0;i<5;i++){
    const r=await fetcher(url,{...opts,redirect:'error',signal:AbortSignal.timeout(20000)});
    if([429,500,502,503,504].includes(r.status)&&i<4){await DELAY(Math.min(1500*2**i,12000));continue;}
    if(!r.ok)throw Error('Testnet RPC HTTP '+r.status);
    const j=await r.json();
    if(j.ok!==true||!j.result)throw Error('Invalid Testnet RPC response');
    return j.result;
  }
  throw Error('RPC retry exhausted');
}
export function checkF03ListingSnapshot(s){
  validateF03Candidates(s.addresses,F03_CANDIDATES);
  for(const role of ['marketplace','escrow','verifier','coordinator']){
    if(s.accounts?.[role]?.state!=='active'||!s.accounts[role].codeHash)throw Error('Contract not active with code: '+role);
  }
  const keys={
    marketplaceOwner:['marketplace','ownerV2',V3_TESTNET_OWNER],
    marketplaceEscrow:['marketplace','escrowV2',s.addresses.escrow],
    marketplaceTreasury:['marketplace','treasuryV2',V3_TESTNET_TREASURY],
    marketplaceCoordinator:['marketplace','marketplaceReserveCoordinatorV3',s.addresses.coordinator],
    escrowOwner:['escrow','owner',V3_TESTNET_OWNER],
    escrowMarketplace:['escrow','marketplace',s.addresses.marketplace],
    coordinatorOwner:['coordinator','reserveCoordinatorOwnerV3',V3_TESTNET_OWNER],
    coordinatorMarketplace:['coordinator','reserveCoordinatorMarketplaceV3',s.addresses.marketplace],
    coordinatorVerifier:['coordinator','reserveCoordinatorVerifierV3',s.addresses.verifier],
    verifierMarketplace:['verifier','verifierMarketplace',s.addresses.marketplace],
  };
  for(const [label,[role,method,expected]] of Object.entries(keys)){
    if(s.getters?.[role+'.'+method]!==normalizeV3TestnetAddress(expected))throw Error('Binding mismatch: '+label);
  }
  for(const [name,expected] of Object.entries({
    'marketplace.escrowConfiguredV2':-1n,
    'marketplace.treasuryConfiguredV2':-1n,
    'marketplace.marketplaceReserveCoordinatorConfiguredV3':-1n,
    'marketplace.nextProductIdV2':1n,
    'marketplace.nextOrderIdV3':1n,
    'marketplace.nextQueryIdV2':20261203n,
    'verifier.verifierThreshold':3n,
    'verifier.verifierNetwork':-3n,
    'verifier.verifierEpoch':1n,
  })){
    if(s.getters?.[name]!==expected.toString())throw Error('Listing precondition mismatch: '+name);
  }
  if(s.nft?.initialized!==-1n||s.nft.index!==1n)throw Error('NFT identity mismatch');
  if(s.nft.owner!==normalizeV3TestnetAddress(V3_TESTNET_OWNER))throw Error('Treasury is not NFT owner');
  if(s.nft.collection===s.nft.owner||!s.nft.collection)throw Error('NFT collection invalid');
  if(s.getters?.['escrow.assetEscrowIdV2']!=='null')throw Error('NFT already escrowed');
  if(s.getters?.['marketplace.assetProductIdV2']!=='null')throw Error('NFT already listed');
  return {checksPassed:true,listingAuthorized:false,transactionReady:false,noTransactionSent:true,mainnetApproved:false};
}
export async function observeF03Listing({fetcher=fetch,apiKey=process.env.TONCENTER_API_KEY??''}={}){
  const headers={'Content-Type':'application/json',...(apiKey?{'X-API-Key':apiKey}:{})};
  const addresses=F03_CANDIDATES;
  const accounts={},getters={};
  for(const [role,address] of Object.entries(addresses)){
    const url=new URL(ENDPOINT+'/getAddressInformation');url.searchParams.set('address',address);
    const result=await request(url.toString(),{method:'GET',headers},fetcher);
    const parsed=parseV3ContractCode(result.code);
    accounts[role]={state:result.state,codeHash:parsed?.codeHash??null};
    await DELAY(850);
  }
  async function getter(role,method,stack=[]){
    const address=role==='nft'?F03_LISTING_NFT:addresses[role];
    const result=await request(ENDPOINT+'/runGetMethod',{method:'POST',headers,body:JSON.stringify({address,method,stack})},fetcher);
    await DELAY(850);
    if(result.exit_code!==0||!Array.isArray(result.stack))throw Error('Getter failed '+role+'.'+method);
    return result.stack;
  }
  const addressMethods={
    marketplace:['ownerV2','escrowV2','treasuryV2','marketplaceReserveCoordinatorV3'],
    escrow:['owner','marketplace'],
    coordinator:['reserveCoordinatorOwnerV3','reserveCoordinatorMarketplaceV3','reserveCoordinatorVerifierV3'],
    verifier:['verifierMarketplace'],
  };
  for(const [role,methods] of Object.entries(addressMethods))for(const method of methods){
    getters[role+'.'+method]=decodeAddressGetter(await getter(role,method));
  }
  const numericMethods={
    marketplace:['escrowConfiguredV2','treasuryConfiguredV2','marketplaceReserveCoordinatorConfiguredV3','nextProductIdV2','nextOrderIdV3','nextQueryIdV2'],
    verifier:['verifierThreshold','verifierNetwork','verifierEpoch'],
  };
  for(const [role,methods] of Object.entries(numericMethods))for(const method of methods){
    getters[role+'.'+method]=decodeV3IntegerGetter(await getter(role,method)).toString();
  }
  const nftData=await getter('nft','get_nft_data');
  if(nftData.length!==5)throw Error('NFT getter length mismatch');
  function decodeStackAddress(entry){
    if(!entry||!['cell','slice'].includes(entry[0])||typeof entry[1]?.bytes!=='string')throw Error('NFT getter address malformed');
    const cells=Cell.fromBoc(Buffer.from(entry[1].bytes,'base64'));
    if(cells.length!==1)throw Error('NFT getter address cell malformed');
    const addr=cells[0].beginParse().loadAddress();
    if(!addr)throw Error('NFT getter address null');
    return normalizeV3TestnetAddress(addr.toRawString());
  }
  const nft={initialized:decodeV3IntegerGetter([nftData[0]]),index:decodeV3IntegerGetter([nftData[1]]),collection:decodeStackAddress(nftData[2]),owner:decodeStackAddress(nftData[3])};
  // TON Center v2 accepts a serialized TVM slice holding the NFT address.
  // Encode a canonical 267-bit address slice rather than passing a textual value.
  const addressSlice=beginCell().storeAddress(Address.parse(F03_LISTING_NFT)).endCell().toBoc().toString('base64');
  for(const [role,method] of [['escrow','assetEscrowIdV2'],['marketplace','assetProductIdV2']]){
    const stack=await getter(role,method,[['tvm.Slice',addressSlice]]);
    if(stack.length!==1)throw Error('Optional asset ID result malformed: '+role+'.'+method);
    const [kind,value]=stack[0];
    // TON Center v2 may serialize an absent TVM value as ["null", null]
    // or ["tvm.Null", null] depending on endpoint/provider version.
    // TON Center may wrap an absent optional TVM value as an empty list.
    // Accept only an exactly empty list, never a nonempty list or extra stack entries.
    if((kind==='null'||kind==='tvm.Null') && value===null){getters[role+'.'+method]='null';continue;}
    if(kind==='list' && Array.isArray(value?.elements) && value.elements.length===0){getters[role+'.'+method]='null';continue;}
    if(kind!=='num')throw Error('Unexpected optional asset ID type: '+role+'.'+method+' ('+String(kind)+')');
    const id=decodeV3IntegerGetter(stack);
    // TON nullable uint64 is typically encoded with null as a null stack item;
    // never assume numeric zero is safe or unused.
    getters[role+'.'+method]=id.toString();
  }
  const result=checkF03ListingSnapshot({addresses,accounts,getters,nft});
  return {networkGlobalId:-3,accounts,nft:{initialized:nft.initialized.toString(),index:nft.index.toString(),collection:nft.collection,owner:nft.owner},getters,...result};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  try{console.log(JSON.stringify(await observeF03Listing(),null,2));}
  catch(e){console.error('F03_ISOLATED_LISTING_PREFLIGHT_BLOCKED: '+e.message);process.exitCode=1;}
}
