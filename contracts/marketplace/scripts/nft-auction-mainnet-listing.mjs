// Mainnet listing/custody readback. No wallet transport, signing or public
// projection. Native account state is verified, never a getter/JSON flag.
import {Cell,Address,loadAccount} from "@ton/core";
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";
import {deriveCustomerAuctionPlan} from "./nft-auction-factory.mjs";
import {verifyAuctionNftIdentity} from "./nft-auction-integration.mjs";
import {decodeAuctionStorage} from "./nft-auction-observer.mjs";
import {extractAuctionAccountLocator} from "./nft-auction-live.mjs";
import {verifyNativeAccountProof} from "./v3-testnet-account-proof-roots.mjs";
import {verifyNetworkShardDescriptor} from "./v3-testnet-mc-shard-descriptor.mjs";
import {MAINNET_CHECKPOINT,fetchCurrentMainnetEvidenceSnapshot,verifyMainnetMasterchainAnchor,mainnetMasterchainBlockTime,readMainnetTransportBoc} from "./v3-mainnet-masterchain-proof.mjs";
import {privateFile} from "./nft-auction-executor.mjs";
export const MAINNET_AUCTION_CANDIDATE_HASH="e8d1e8324b6580d0edb203d0fc400f21ece67a4a8768301f216f97bb699f2c25";
const check=(v,m)=>{if(!v)throw Error(m)};
const hex=c=>c.hash().toString("hex");
const now=()=>Math.floor(Date.now()/1000);
const digest=x=>createHash("sha256").update(JSON.stringify(x)).digest("hex");
const raw=x=>typeof x==="string"&&/^0:[a-f0-9]{64}$/.test(x);
export function decodeOfficialAuctionNft(data){
 check(data instanceof Cell&&!data.isExotic,"Ordinary NFT data required");
 const root=data.beginParse(),cfg=root.loadRef().beginParse();
 const index=cfg.loadUintBig(256).toString(),collection=cfg.loadAddress().toRawString();
 cfg.endParse();
 check(root.loadBit(),"Uninitialized NFT");
 const state=root.loadRef().beginParse();
 root.endParse();
 const owner=state.loadAddress().toRawString();
 // Only the pinned Fragment-compatible prefix is decoded. Content is
 // opaque; unrecognized storage layouts are rejected, not guessed.
 return {index,collection,owner,initialized:true};
}
export function verifyListingNft(row,policy,code,data,expectedOwner){
 const info=decodeOfficialAuctionNft(data);
 const itemHash=hex(code);
 check(info.index===row.item_index&&info.collection===row.collection_address,"NFT collection or exact index changed");
 check(policy.allowedCollections?.some(x=>x.collection_address===info.collection&&x.asset_type===row.asset_type&&x.code_hash===itemHash),"Collection/item code not pinned");
 const kind=row.asset_type==="phone_number"?"number":row.asset_type;
 const giftCollections=policy.allowedCollections.filter(x=>x.asset_type==="gift").map(x=>({collection:x.collection_address,codeHash:x.code_hash}));
 return verifyAuctionNftIdentity({...info,kind,address:row.nft_address,itemCode:code,observedCodeHash:itemHash},{giftCollections},expectedOwner);
}
export function bindListingAuction(plan,data,balance,owner){
 const s=decodeAuctionStorage(data),t=plan.terms;
 check(s.networkGlobalId===-239&&s.auctionId===plan.auctionId&&s.seller===plan.seller&&s.nft===plan.nft&&s.manager===plan.manager&&s.treasury===plan.treasury&&JSON.stringify(s.validators)===JSON.stringify(plan.validators),"Auction identity or authority changed");
 check(s.openingNano===t.openingNano&&s.buyNowNano===(t.buyNowNano??"0")&&s.minStepNano===t.minStepNano&&s.reserveNano===t.reserveNano&&s.stepBps===t.stepBps&&s.feeBps===t.feeBps&&s.duration===t.duration&&s.extension===t.extension,"Immutable auction terms changed");
 check([0,1].includes(s.state)&&s.paused&&!s.quarantined&&s.leading==="0"&&s.startedAt==="0"&&s.endsAt==="0"&&s.lockedNano==="0"&&s.bids.length===0&&s.decisionHash==="0".repeat(64)&&s.bouncedMask===0&&s.sellerAmount==="0"&&s.treasuryAmount==="0"&&s.buyerAmount==="0","Auction is not pristine paused listing");
 check(typeof balance==="bigint"&&balance>=250000000n,"Auction operational funding below 0.25 TON");
 check(owner===(s.state===0?plan.seller:plan.auction),"NFT ownership and custody callback differ");
 return {state:s.state===0?"deployed-awaiting-custody":"custody-observed-paused",custodyVerified:s.state===1};
}
function verifyAccount(snapshot,anchor,expectedAddress,expectedCodeHash){
 check(snapshot?.networkGlobalId===-239&&snapshot.account===expectedAddress,"Wrong account snapshot");
 const c=snapshot.current;
 check(c.masterchainBlock===anchor.masterchainBlock,"Different authenticated head");
 const mc=readMainnetTransportBoc(c.masterchainBoc,"listing masterchain");
 check(createHash("sha256").update(mc).digest("hex")===anchor.fileHash,"Different MC bytes");
 const accountBoc=readMainnetTransportBoc(c.accountBoc,"listing account",8*1024*1024),proof=readMainnetTransportBoc(c.accountProofBoc,"listing account proof",8*1024*1024);
 const cells=Cell.fromBoc(accountBoc);
 check(cells.length===1&&!cells[0].isExotic,"Invalid account BOC");
 const slice=cells[0].beginParse();
 check(slice.loadBit(),"Missing active account");
 const account=loadAccount(slice);slice.endParse();
 check(account.addr.toRawString()===expectedAddress&&account.storage.state.type==="active","Inactive or mismatched account");
 const {code,data}=account.storage.state.state;
 check(code instanceof Cell&&data instanceof Cell&&(!expectedCodeHash||hex(code)===expectedCodeHash),"Unexpected account code");
 const d=verifyNetworkShardDescriptor(mc,c.masterchainBlock,c.shardBlock,expectedAddress,-239);
 check(d.exactDescriptorMatched===true&&d.matchedAccount===expectedAddress,"Account shard not authenticated");
 const pin=extractAuctionAccountLocator(proof,expectedAddress);
 const verified=verifyNativeAccountProof({proof,accountBoc,networkGlobalId:-239,shardBlock:c.shardBlock,account:expectedAddress,expectedAccountHash:hex(cells[0]),expectedCodeHash:hex(code),expectedLastTransactionHash:pin.lastTransactionHash,expectedLastTransactionLt:pin.lastTransactionLt});
 check(verified.networkGlobalId===-239&&verified.account===expectedAddress&&verified.accountHash===hex(cells[0])&&verified.blockToStateRootVerified===true&&verified.shardStateToAccountDictionaryPathVerified===true&&verified.lastTransactionHash===pin.lastTransactionHash&&verified.lastTransactionLt===pin.lastTransactionLt,"Native Account proof mismatch");
 return {code,data,balance:account.storage.balance.coins,accountHash:verified.accountHash,lastTransactionHash:pin.lastTransactionHash,lastTransactionLt:pin.lastTransactionLt};
}
function authenticate(snapshot,local){
 const c=snapshot.current,bytes=readMainnetTransportBoc(c.masterchainBoc,"listing masterchain");
 const a=verifyMainnetMasterchainAnchor({...local,masterchainBlock:c.masterchainBlock,masterchainBytes:bytes});
 check(a.networkGlobalId===-239&&a.masterchainProofVerified===true,"Mainnet checkpoint verification failed");
 return {...a,fileHash:createHash("sha256").update(bytes).digest("hex"),chainTime:mainnetMasterchainBlockTime(bytes,a.masterchainBlock)};
}
function fresh(a){const t=now();check(a.chainTime<=t&&t-a.chainTime<=120,"Authenticated head expired")}
export async function observeMainnetListing(row,policy,code,mode,local){
 check(["seller","custody"].includes(mode),"Unknown listing observation mode");
 check(policy?.codeHash===MAINNET_AUCTION_CANDIDATE_HASH&&code instanceof Cell&&hex(code)===MAINNET_AUCTION_CANDIDATE_HASH,"CI-accepted candidate bytecode required");
 const {report:plan}=deriveCustomerAuctionPlan(row,policy,code);
 // Pre-authenticate a head before acquiring fresh state. This retains the
 // existing pinned checkpoint verifier's process-local immutable anchor cache.
 const warm=await fetchCurrentMainnetEvidenceSnapshot({account:plan.nft,minMasterchainSeqno:MAINNET_CHECKPOINT.seqno});
 const old=authenticate(warm,local);
 // Cache only transport responses for the single coherent acquisition.
 // Each account is independently Merkle-verified afterwards.
 const responses=new Map();
 const fetcher=async(url,opts)=>{
  const key=String(url);
  const shared=key.includes("/get_masterchain_info_ext?")||key.includes("/get_block/");
  if(!shared)return fetch(url,opts);
  if(!responses.has(key))responses.set(key,fetch(url,opts));
  const r=await responses.get(key);
  return r.clone();
 };
 const get=account=>fetchCurrentMainnetEvidenceSnapshot({account,minMasterchainSeqno:old.seqno,fetcher});
 const n=await get(plan.nft),a=mode==="custody"?await get(plan.auction):null;
 const anchor=authenticate(n,local);fresh(anchor);
 const nft=verifyAccount(n,anchor,plan.nft);
 const owner=decodeOfficialAuctionNft(nft.data).owner;
 let result,auction=null;
 if(mode==="seller"){
  verifyListingNft(row,policy,nft.code,nft.data,plan.seller);
  result={state:"seller-ownership-observed",custodyVerified:false};
 }else{
  auction=verifyAccount(a,anchor,plan.auction,plan.codeHash);
  result=bindListingAuction(plan,auction.data,auction.balance,owner);
  verifyListingNft(row,policy,nft.code,nft.data,result.custodyVerified?plan.auction:plan.seller);
 }
 fresh(anchor);
 const evidence={networkGlobalId:-239,requestId:plan.requestId,planHash:plan.planHash,auction:plan.auction,nft:plan.nft,seller:plan.seller,nftOwner:owner,masterchainBlock:anchor.masterchainBlock,observedAt:anchor.chainTime,nftAccountHash:nft.accountHash,nftLastTransactionHash:nft.lastTransactionHash,nftLastTransactionLt:nft.lastTransactionLt,auctionAccountHash:auction?.accountHash??null,auctionLastTransactionHash:auction?.lastTransactionHash??null,auctionLastTransactionLt:auction?.lastTransactionLt??null,ownershipAuthenticated:true,...result,publicVisible:false,mayDeploy:false,maySign:false,mayBroadcast:false};
 return {...evidence,evidenceHash:digest(evidence)};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const [mode,rowFile,policyFile,codeFile,...extra]=process.argv.slice(2);
 check(extra.length===0&&["seller","custody"].includes(mode)&&rowFile&&policyFile&&codeFile,"seller|custody private-request.json private-policy.json candidate.boc required");
 const row=JSON.parse(privateFile(rowFile,65536)),policy=JSON.parse(privateFile(policyFile,65536));
 const cells=Cell.fromBoc(privateFile(codeFile,1048576));
 check(cells.length===1,"Single candidate code cell required");
 check(Number.isInteger(policy.serverIndex??0)&&(policy.serverIndex??0)>=0&&(policy.serverIndex??0)<=63,"Invalid server index");
 console.log(JSON.stringify(await observeMainnetListing(row,policy,cells[0],mode,{binary:"/opt/ton-lite-client/lite-client",config:"/opt/ton-lite-client/mainnet-global.config.json",serverIndex:policy.serverIndex??0}),null,2));
}
